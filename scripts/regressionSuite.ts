import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { getAuthDatabase, resetSingletonDbForTests } from '../server/db.ts';
import { SESSION_COOKIE_NAME, createApiRouter } from '../server/routes.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getOrComputeAcademicQcReport,
  getProtectedQuestionsByIds,
  getQuestionBankAggregateStats,
} from '../server/secureQuestionStore.ts';
import { sha256Hex } from '../server/authCrypto.ts';

interface TestResult {
  name: string;
  ok: boolean;
  ms: number;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  PASS  ${name} (${Date.now() - t0}ms)`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, ms: Date.now() - t0, error: msg });
    console.error(`  FAIL  ${name}: ${msg}`);
  }
}

function seedTestUserWithSession(
  db: ReturnType<typeof getAuthDatabase>,
  opts: {
    id: string;
    username: string;
    email: string;
    role: 'STUDENT' | 'PARENT' | 'SUPER_ADMIN';
    gradeLevel?: 'P4' | 'P5' | 'P6';
  }
): string {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const rawToken = `tok_${crypto.randomBytes(16).toString('hex')}`;
  const tokenHash = sha256Hex(rawToken);
  const academicYear = new Date().getFullYear() + 543;

  db.prepare(
    `INSERT OR REPLACE INTO users (id, username, email, display_name, password_hash, password_salt, role, status, grade_level, grade_academic_year, grade_locked, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'test_hash', 'test_salt', ?, 'ACTIVE', ?, ?, 1, ?, ?)`
  ).run(
    opts.id,
    opts.username,
    opts.email,
    opts.username,
    opts.role,
    opts.gradeLevel ?? null,
    opts.gradeLevel ? academicYear : null,
    now,
    now
  );

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(`sess_${crypto.randomBytes(8).toString('hex')}`, opts.id, tokenHash, expiresAt, now, now);

  return rawToken;
}

async function main(): Promise<void> {
  console.log('\n[1/2] Running Native Node.js v22 ESM Server & Bank Regression Suite...');
  resetSingletonDbForTests();
  const db = getAuthDatabase(':memory:');
  ensureProtectedQuestionBankSeeded(db);

  await runTest('Question Bank has >= 4,000 active questions across all 6 subjects & P4–P6', () => {
    const stats = getQuestionBankAggregateStats(db);
    assert.ok(
      stats.activeCount >= 4000,
      `Expected >= 4000 active questions, got ${stats.activeCount}`
    );
    for (const subj of ['math', 'science', 'english', 'thai', 'social', 'aptitude'] as const) {
      assert.ok((stats.bySubject[subj] ?? 0) > 100, `Subject ${subj} count too low`);
    }
    for (const grade of ['P4', 'P5', 'P6'] as const) {
      assert.ok((stats.byGradeLevel[grade] ?? 0) > 500, `Grade ${grade} count too low`);
    }
  });

  await runTest('Academic QC report passes with 100% APPROVED, 0 REJECTED, 0 duplicates', () => {
    const qc = getOrComputeAcademicQcReport(db, true);
    assert.equal(qc.byStatus.REJECTED, 0, `Expected 0 rejected, got ${qc.byStatus.REJECTED}`);
    assert.equal(
      qc.byStatus.REVIEW_REQUIRED,
      0,
      `Expected 0 review_required, got ${qc.byStatus.REVIEW_REQUIRED}`
    );
    assert.equal(qc.duplicateQuestions, 0, `Expected 0 duplicates, got ${qc.duplicateQuestions}`);
    assert.equal(qc.blockedFromExamCount, 0, `Expected 0 blocked, got ${qc.blockedFromExamCount}`);
    assert.equal(qc.approvedForExamCount, qc.totalQuestions, 'Not all questions are approved');
  });

  await runTest('All 4,000 illustrations have 0 empty payloads, 0 answer leaks, and cover visual subjects', () => {
    const allIds = (
      db.prepare('SELECT id FROM protected_questions WHERE active = 1').all() as Array<{ id: string }>
    ).map((r) => r.id);
    const qs = Array.from(getProtectedQuestionsByIds(db, allIds).values());
    let emptyDataCount = 0;
    let leakCount = 0;
    let mathScienceMissing = 0;
    let aptitudeWithIll = 0;
    let socialWithIll = 0;
    let englishWithIll = 0;

    for (const q of qs) {
      const hasIll = q.illustration_type && q.illustration_type !== 'none' && Boolean(q.illustration_data);
      if (q.illustration_type && q.illustration_type !== 'none' && !q.illustration_data) {
        emptyDataCount += 1;
      }
      if ((q.subject === 'math' || q.subject === 'science') && !hasIll) {
        mathScienceMissing += 1;
      }
      if (q.subject === 'aptitude' && hasIll) aptitudeWithIll += 1;
      if (q.subject === 'social' && hasIll) socialWithIll += 1;
      if (q.subject === 'english' && hasIll) englishWithIll += 1;

      if (
        hasIll &&
        q.illustration_type !== 'english_scene' &&
        q.illustration_type !== 'thai_reading' &&
        q.illustration_type !== 'chart_table'
      ) {
        const ans = (q.choices?.[q.correctIndex] || '').trim();
        if (ans.length >= 4 && !q.question.includes(ans) && JSON.stringify(q.illustration_data).includes(ans)) {
          leakCount += 1;
        }
      }
    }

    assert.equal(emptyDataCount, 0, `Found ${emptyDataCount} illustrations with empty payload`);
    assert.equal(mathScienceMissing, 0, `Found ${mathScienceMissing} math/science questions missing illustrations`);
    assert.equal(leakCount, 0, `Found ${leakCount} illustrations leaking exact answer`);
    assert.ok(aptitudeWithIll >= 150, `Expected >= 150 illustrated aptitude items, got ${aptitudeWithIll}`);
    assert.ok(socialWithIll >= 25, `Expected >= 25 illustrated social items, got ${socialWithIll}`);
    assert.ok(englishWithIll >= 55, `Expected >= 55 illustrated english items, got ${englishWithIll}`);
  });

  // Boot an ephemeral Express server on port 0 for API & security smoke tests
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter(db));

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const studentToken = seedTestUserWithSession(db, {
      id: 'reg_student_1',
      username: 'reg_student',
      email: 'reg_student@example.com',
      role: 'STUDENT',
    });
    const parentToken = seedTestUserWithSession(db, {
      id: 'reg_parent_1',
      username: 'reg_parent',
      email: 'reg_parent@example.com',
      role: 'PARENT',
    });
    const adminToken = seedTestUserWithSession(db, {
      id: 'reg_admin_1',
      username: 'reg_admin',
      email: 'reg_admin@example.com',
      role: 'SUPER_ADMIN',
    });

    await runTest('CSRF guard blocks POST /api/printable-exam/generate without X-Requested-With (403)', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: 'general_5subj', count: 20, includeAnswerKey: true }),
      });
      assert.equal(res.status, 403);
    });

    await runTest('Unauthenticated POST /api/printable-exam/generate returns 401', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
        },
        body: JSON.stringify({ preset: 'general_5subj', count: 20, includeAnswerKey: true }),
      });
      assert.equal(res.status, 401);
    });

    await runTest('STUDENT printable exam strips answer keys for uncompleted questions', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({
          preset: 'general_5subj',
          gradeLevel: 'P6',
          count: 25,
          includeAnswerKey: true,
        }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        ok: boolean;
        totalQuestions: number;
        answerKeyIncluded: boolean;
        answerKeyAuthorized: boolean;
        questions: Array<{ correctIndex?: number; explanation?: string }>;
      };
      assert.equal(data.ok, true);
      assert.equal(data.totalQuestions, 25);
      assert.equal(data.answerKeyIncluded, false);
      assert.equal(data.answerKeyAuthorized, false);
      assert.ok(
        data.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'Answer keys leaked to student printable sheet!'
      );
    });

    await runTest('PARENT printable exam includes verified answer key & explanations', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Authorization: `Bearer ${parentToken}`,
        },
        body: JSON.stringify({
          preset: 'gifted_smte',
          gradeLevel: 'P6',
          count: 20,
          includeAnswerKey: true,
        }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        ok: boolean;
        totalQuestions: number;
        answerKeyIncluded: boolean;
        answerKeyAuthorized: boolean;
        questions: Array<{ correctIndex?: number; explanation?: string }>;
      };
      assert.equal(data.ok, true);
      assert.equal(data.totalQuestions, 20);
      assert.equal(data.answerKeyIncluded, true);
      assert.equal(data.answerKeyAuthorized, true);
      assert.ok(
        data.questions.every(
          (q) =>
            typeof q.correctIndex === 'number' &&
            q.correctIndex >= 0 &&
            q.correctIndex <= 3 &&
            typeof q.explanation === 'string' &&
            q.explanation.length > 0
        ),
        'Parent printable sheet missing valid answer key/explanation'
      );
    });

    await runTest('SUPER_ADMIN GET /api/admin/command/export-csv returns valid CSV', async () => {
      const res = await fetch(`${baseUrl}/api/admin/command/export-csv`, {
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
      });
      assert.equal(res.status, 200);
      const ct = res.headers.get('content-type') || '';
      assert.ok(ct.includes('text/csv'), `Expected text/csv, got ${ct}`);
      const csv = await res.text();
      assert.ok(csv.length > 20 && csv.includes(','), 'Expected non-empty CSV output');
    });

    await runTest('Autopilot Homework API blocks unauth/student & missing CSRF, allows SUPER_ADMIN update', async () => {
      const unauthRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`);
      assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401');

      const studentRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
      });
      assert.equal(studentRes.status, 403, 'Student must not access admin autopilot config');

      const noCsrfRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({ enabled: true, targetQuestions: 12 }),
      });
      assert.equal(noCsrfRes.status, 403, 'PUT without X-Requested-With CSRF header must be blocked');

      const putRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({
          enabled: true,
          targetQuestions: 12,
          targetMinAccuracyPct: 75,
          rewardCoins: 60,
        }),
      });
      assert.equal(putRes.status, 200);
      const updated = (await putRes.json()) as {
        ok: boolean;
        config: {
          enabled: boolean;
          targetQuestions: number;
          targetMinAccuracyPct: number;
          rewardCoins: number;
        };
      };
      assert.equal(updated.ok, true);
      assert.equal(updated.config.enabled, true);
      assert.equal(updated.config.targetQuestions, 12);
      assert.equal(updated.config.targetMinAccuracyPct, 75);
      assert.equal(updated.config.rewardCoins, 60);

      const getRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
      });
      assert.equal(getRes.status, 200);
      const fetched = (await getRes.json()) as {
        config: { targetQuestions: number; rewardCoins: number };
      };
      assert.equal(fetched.config.targetQuestions, 12);
      assert.equal(fetched.config.rewardCoins, 60);
    });

    await runTest('GET /api/health reports bankReady=true and >= 4,000 active questions', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        ok: boolean;
        bankReady: boolean;
        activeQuestions: number;
        uptimeSec: number;
      };
      assert.equal(data.ok, true);
      assert.equal(data.bankReady, true);
      assert.ok(data.activeQuestions >= 4000, `Expected >= 4000 activeQuestions, got ${data.activeQuestions}`);
      assert.ok(typeof data.uptimeSec === 'number' && data.uptimeSec >= 0);
    });

    await runTest('Extra Fun Lab draw enforces auth/CSRF & returns zero overlapping questions across consecutive draws', async () => {
      const unauth = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(unauth.status, 401);

      const noCsrf = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(noCsrf.status, 403);

      const draw1Res = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(draw1Res.status, 200);
      const d1 = (await draw1Res.json()) as { ok: boolean; questions: Array<{ id: string; question: string; choices: string[] }> };
      assert.equal(d1.ok, true);
      assert.equal(d1.questions.length, 8);
      assert.ok(d1.questions.every((q) => q.question.length > 0 && q.choices.length === 4));

      const draw2Res = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(draw2Res.status, 200);
      const d2 = (await draw2Res.json()) as { ok: boolean; questions: Array<{ id: string }> };
      const ids1 = new Set(d1.questions.map((q) => q.id));
      const overlap = d2.questions.filter((q) => ids1.has(q.id));
      assert.equal(overlap.length, 0, 'Consecutive Fun Lab draws must not repeat seen questions');

      // Mistake Fixer hydrate: must block unseen ID for STUDENT, allow seen ID from draw1
      const unseenProbeRes = await fetch(`${baseUrl}/api/learning-suite/mistake-fixer/hydrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ entries: [{ questionId: 'q-mat-001', wrongCount: 2 }] }),
      });
      assert.equal(unseenProbeRes.status, 200);
      const unseenProbe = (await unseenProbeRes.json()) as { items: Array<{ questionId: string }> };
      assert.equal(unseenProbe.items.length, 0, 'STUDENT must not hydrate answer keys for unseen questions');

      const seenProbeRes = await fetch(`${baseUrl}/api/learning-suite/mistake-fixer/hydrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ entries: [{ questionId: d1.questions[0].id, wrongCount: 3 }] }),
      });
      assert.equal(seenProbeRes.status, 200);
      const seenProbe = (await seenProbeRes.json()) as { items: Array<{ questionId: string; wrongCount: number }> };
      assert.equal(seenProbe.items.length, 1);
      assert.equal(seenProbe.items[0].questionId, d1.questions[0].id);
      assert.equal(seenProbe.items[0].wrongCount, 3);
    });

    await runTest('Sprint 30 M.1 & O-NET campaign enforces auth/CSRF, draws real O-NET & boss sets, and persists stars', async () => {
      const unauth = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(unauth.status, 401);

      const noCsrf = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(noCsrf.status, 403);

      // Day 2 = O-NET Thai
      const day2Res = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(day2Res.status, 200);
      const day2 = (await day2Res.json()) as {
        ok: boolean;
        questions: Array<{ id: string; sourceTag: string; choices: string[] }>;
      };
      assert.equal(day2.ok, true);
      assert.equal(day2.questions.length, 8);
      assert.ok(day2.questions.every((q) => q.sourceTag === 'O-NET ป.6' && q.choices.length === 4));

      // Day 7 = Mixed Boss (12 questions: 50% O-NET + 50% M.1)
      const day7Res = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ day: 7 }),
      });
      assert.equal(day7Res.status, 200);
      const day7 = (await day7Res.json()) as {
        ok: boolean;
        questions: Array<{ id: string; sourceTag: string }>;
      };
      assert.equal(day7.questions.length, 12);
      const onetInBoss = day7.questions.filter((q) => q.sourceTag === 'O-NET ป.6').length;
      const m1InBoss = day7.questions.filter((q) => q.sourceTag === 'สอบเข้า ม.1').length;
      assert.ok(onetInBoss >= 4 && m1InBoss >= 4, `Expected mixed O-NET + M.1 in boss day, got ${onetInBoss}/${m1InBoss}`);

      // Save Day 2 result and verify persistence via GET progress
      const saveRes = await fetch(`${baseUrl}/api/learning-suite/sprint30/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ day: 2, score: 7, total: 8, elapsedSec: 185, trapsSpotted: 2 }),
      });
      assert.equal(saveRes.status, 200);
      const saved = (await saveRes.json()) as { record: { stars: number; bestScore: number } };
      assert.equal(saved.record.stars, 3);
      assert.equal(saved.record.bestScore, 7);

      const progRes = await fetch(`${baseUrl}/api/learning-suite/sprint30/progress`, {
        method: 'GET',
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
      });
      assert.equal(progRes.status, 200);
      const prog = (await progRes.json()) as { records: Record<string, { stars: number; bestScore: number }> };
      assert.equal(prog.records['2']?.stars, 3);
      assert.equal(prog.records['2']?.bestScore, 7);
    });

    await runTest('Homework enforces grade-level separation (P4/P5/P6) and 2-chance checking without attempt-1 answer leaks', async () => {
      const p4Token = seedTestUserWithSession(db, {
        id: 'reg_student_p4',
        username: 'reg_student_p4',
        email: 'reg_student_p4@example.com',
        role: 'STUDENT',
        gradeLevel: 'P4',
      });

      const createRes = await fetch(`${baseUrl}/api/admin/assignments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({
          title: 'การบ้านทดสอบ ป.4 (ตอบได้ 2 ครั้ง)',
          subject: 'math',
          topic: '',
          targetGradeLevel: 'P4',
          maxAttemptsPerQuestion: 2,
          targetQuestions: 4,
          targetMinAccuracyPct: 75,
          rewardCoins: 30,
          dueAt: '',
          targetStudentIds: [],
          noteTh: 'ทดสอบแยกระดับชั้น ป.4',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        ok: boolean;
        assignment: { id: string; targetGradeLevel: string; maxAttemptsPerQuestion: number };
      };
      assert.equal(created.ok, true);
      assert.equal(created.assignment.targetGradeLevel, 'P4');
      assert.equal(created.assignment.maxAttemptsPerQuestion, 2);
      const hwId = created.assignment.id;

      try {
        // P6 student must not see P4-only assignment and must be blocked (403)
        const p6MeRes = await fetch(`${baseUrl}/api/learning-suite/me`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        });
        assert.equal(p6MeRes.status, 200);
        const p6Me = (await p6MeRes.json()) as { assignments: Array<{ id: string }> };
        assert.ok(!p6Me.assignments.some((a) => a.id === hwId), 'P6 student should not see P4 assignment');

        const p6DrawRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/questions`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        });
        assert.equal(p6DrawRes.status, 403);

        // P4 student sees assignment and receives strictly P4 questions
        const p4MeRes = await fetch(`${baseUrl}/api/learning-suite/me`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${p4Token}` },
        });
        assert.equal(p4MeRes.status, 200);
        const p4Me = (await p4MeRes.json()) as {
          studentGradeLevel: string;
          assignments: Array<{ id: string; targetGradeLevel: string; maxAttemptsPerQuestion: number }>;
        };
        assert.equal(p4Me.studentGradeLevel, 'P4');
        const foundHw = p4Me.assignments.find((a) => a.id === hwId);
        assert.ok(foundHw, 'P4 student must see P4 assignment');
        assert.equal(foundHw.maxAttemptsPerQuestion, 2);

        const drawRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/questions`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${p4Token}` },
        });
        assert.equal(drawRes.status, 200);
        const drawn = (await drawRes.json()) as {
          ok: boolean;
          effectiveGradeLevel: string;
          maxAttemptsPerQuestion: number;
          questions: Array<{ id: string; gradeLevel: string; choices: string[] }>;
        };
        assert.equal(drawn.ok, true);
        assert.equal(drawn.effectiveGradeLevel, 'P4');
        assert.equal(drawn.maxAttemptsPerQuestion, 2);
        assert.equal(drawn.questions.length, 4);
        assert.ok(drawn.questions.every((q) => q.gradeLevel === 'P4'));

        // Verify 2-chance /check behavior on Q0 (wrong attempt 1 -> correct attempt 2)
        const bank = getProtectedQuestionsByIds(db, drawn.questions.map((q) => q.id));
        const q0 = bank.get(drawn.questions[0].id)!;
        const wrongChoice0 = (q0.correctIndex + 1) % 4;

        const attempt1Res = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({ questionId: q0.id, selectedIndex: wrongChoice0 }),
        });
        assert.equal(attempt1Res.status, 200);
        const att1 = (await attempt1Res.json()) as {
          isCorrect: boolean;
          canRetry: boolean;
          attemptNumber: number;
          attemptsRemaining: number;
          correctIndex?: number;
          explanation?: string;
        };
        assert.equal(att1.isCorrect, false);
        assert.equal(att1.canRetry, true);
        assert.equal(att1.attemptNumber, 1);
        assert.equal(att1.attemptsRemaining, 1);
        assert.equal(att1.correctIndex, undefined, 'Attempt 1 must not leak correctIndex');
        assert.equal(att1.explanation, undefined, 'Attempt 1 must not leak explanation');

        // Re-submitting the same eliminated choice must be rejected with 400
        const dupRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({ questionId: q0.id, selectedIndex: wrongChoice0 }),
        });
        assert.equal(dupRes.status, 400);

        // Attempt 2 with correct choice reveals answer and locks
        const attempt2Res = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({ questionId: q0.id, selectedIndex: q0.correctIndex }),
        });
        assert.equal(attempt2Res.status, 200);
        const att2 = (await attempt2Res.json()) as {
          isCorrect: boolean;
          canRetry: boolean;
          attemptNumber: number;
          attemptsRemaining: number;
          correctIndex?: number;
        };
        assert.equal(att2.isCorrect, true);
        assert.equal(att2.canRetry, false);
        assert.equal(att2.attemptNumber, 2);
        assert.equal(att2.attemptsRemaining, 0);
        assert.equal(att2.correctIndex, q0.correctIndex);

        // Verify Q1 wrong twice reveals answer on attempt 2
        const q1 = bank.get(drawn.questions[1].id)!;
        const q1WrongA = (q1.correctIndex + 1) % 4;
        const q1WrongB = (q1.correctIndex + 2) % 4;
        const q1Att1 = (await (
          await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'SmartM1Client',
              Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
            },
            body: JSON.stringify({ questionId: q1.id, selectedIndex: q1WrongA }),
          })
        ).json()) as { canRetry: boolean; correctIndex?: number };
        assert.equal(q1Att1.canRetry, true);
        assert.equal(q1Att1.correctIndex, undefined);

        const q1Att2 = (await (
          await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'SmartM1Client',
              Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
            },
            body: JSON.stringify({ questionId: q1.id, selectedIndex: q1WrongB }),
          })
        ).json()) as { isCorrect: boolean; canRetry: boolean; correctIndex?: number };
        assert.equal(q1Att2.isCorrect, false);
        assert.equal(q1Att2.canRetry, false);
        assert.equal(q1Att2.correctIndex, q1.correctIndex);

        // Submit final answers (3/4 correct = 75% -> passed)
        const submitRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/submit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({
            answers: drawn.questions.map((q, idx) => {
              const rec = bank.get(q.id)!;
              return {
                questionId: q.id,
                selectedIndex: idx === 1 ? q1WrongB : rec.correctIndex,
              };
            }),
          }),
        });
        assert.equal(submitRes.status, 200);
        const sub = (await submitRes.json()) as { score: number; totalQuestions: number; passed: boolean };
        assert.equal(sub.score, 3);
        assert.equal(sub.totalQuestions, 4);
        assert.equal(sub.passed, true);
      } finally {
        // Archive test assignment so local test DB stays clean
        await fetch(`${baseUrl}/api/admin/assignments/${hwId}`, {
          method: 'DELETE',
          headers: {
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
          },
        });
      }
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetSingletonDbForTests();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(
    `Server Regression Summary: ${results.length - failed.length}/${results.length} passed.`
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

void main();
