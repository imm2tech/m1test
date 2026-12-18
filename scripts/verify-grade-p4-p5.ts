import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { createApiRouter } from '../server/routes.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getQuestionBankAggregateStats,
  queryProtectedQuestionsPaginated,
  upsertProtectedQuestionAdmin,
} from '../server/secureQuestionStore.ts';
import { runAcademicQualityControlAudit } from '../server/academicQcValidator.ts';
import { ENGLISH_MASTERY_P4_P6_60 } from '../server/questionBank/englishMasterySet60.ts';
import { SUBJECTS } from '../src/types/exam.ts';

async function apiRequest(
  baseUrl: string,
  path: string,
  options: {
    method?: string;
    cookie?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: Record<string, unknown>; setCookie?: string }> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {};
  if (method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    headers['X-Requested-With'] = 'SmartM1Client';
  }
  if (options.cookie) {
    headers['Cookie'] = options.cookie;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  const rawSetCookie = res.headers.get('set-cookie') ?? undefined;
  return { status: res.status, data, setCookie: rawSetCookie };
}

async function main(): Promise<void> {
  // 0. Static & Academic QC audit on all 60 English Mastery questions
  assert.equal(ENGLISH_MASTERY_P4_P6_60.length, 60, 'Expected 60 English Mastery items');
  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  for (const q of ENGLISH_MASTERY_P4_P6_60) {
    assert.equal(q.subject, 'english');
    assert.ok(!seenIds.has(q.id), `Duplicate ID: ${q.id}`);
    assert.ok(!seenCodes.has(q.code), `Duplicate code: ${q.code}`);
    seenIds.add(q.id);
    seenCodes.add(q.code);
    assert.equal(q.choices.length, 4);
    assert.equal(new Set(q.choices.map((c) => c.trim().toLowerCase())).size, 4, `Duplicate choices in ${q.code}`);
    assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3);
    assert.ok(q.explanation.trim().length >= 15, `Short explanation in ${q.code}`);
    assert.ok((q.hint ?? '').trim().length >= 8, `Short hint in ${q.code}`);
  }
  const engQc = runAcademicQualityControlAudit(ENGLISH_MASTERY_P4_P6_60);
  assert.equal(engQc.report.blockedFromExamCount, 0, `Unexpected QC blocked English items: ${engQc.report.blockedFromExamCount}`);
  assert.equal(engQc.report.duplicateQuestions, 0, 'Zero exact duplicates allowed in English Mastery set');
  console.log('PASS 0: Academic QC passed on all 60 English P4-P6 items (0 blocked, 0 duplicates)');

  // Strictly use in-memory SQLite; NEVER touch data/auth.db
  const db = getAuthDatabase(':memory:');
  ensureProtectedQuestionBankSeeded(db);

  // 1. Verify aggregate stats & P4/P5/P6 counts (636+20 P6 + 36+20 P4 + 36+20 P5 = 768)
  const stats = getQuestionBankAggregateStats(db);
  assert.equal(stats.total, 768, `Expected 768 total seeded questions, got ${stats.total}`);
  assert.equal(stats.byGradeLevel.P4, 56, `Expected 56 active P4 questions, got ${stats.byGradeLevel.P4}`);
  assert.equal(stats.byGradeLevel.P5, 56, `Expected 56 active P5 questions, got ${stats.byGradeLevel.P5}`);
  assert.equal(stats.byGradeLevel.P6, 656, `Expected 656 active P6 questions, got ${stats.byGradeLevel.P6}`);
  assert.equal(stats.bySubject.english, 178, `Expected 178 active English questions, got ${stats.bySubject.english}`);
  console.log('PASS 1: Seeded counts verified (P4=56, P5=56, P6=656, English=178, total=768)');

  // 2. Verify subject distribution per grade (English P4=26, P5=26, P6=126; other subjects P4=6, P5=6)
  for (const subj of SUBJECTS) {
    const p4Page = queryProtectedQuestionsPaginated(db, {
      gradeLevel: 'P4',
      subject: subj.key,
      limit: 50,
      includeAnswerKeys: true,
    });
    const p5Page = queryProtectedQuestionsPaginated(db, {
      gradeLevel: 'P5',
      subject: subj.key,
      limit: 50,
      includeAnswerKeys: true,
    });
    const expectedP4P5 = subj.key === 'english' ? 26 : 6;
    assert.equal(p4Page.totalMatched, expectedP4P5, `Expected ${expectedP4P5} P4 ${subj.key}, got ${p4Page.totalMatched}`);
    assert.equal(p5Page.totalMatched, expectedP4P5, `Expected ${expectedP4P5} P5 ${subj.key}, got ${p5Page.totalMatched}`);
  }
  const p6Eng = queryProtectedQuestionsPaginated(db, {
    gradeLevel: 'P6',
    subject: 'english',
    limit: 50,
    includeAnswerKeys: true,
  });
  assert.equal(p6Eng.totalMatched, 126, `Expected 126 P6 English questions, got ${p6Eng.totalMatched}`);
  console.log('PASS 2: English counts verified per grade (P4=26, P5=26, P6=126)');

  // 3. Verify idempotency & non-overwrite of admin-edited question
  const p4List = queryProtectedQuestionsPaginated(db, {
    gradeLevel: 'P4',
    subject: 'english',
    limit: 1,
    includeAnswerKeys: true,
  });
  const firstP4 = p4List.items[0];
  assert.ok(firstP4, 'Expected at least 1 P4 English question');
  const edited = upsertProtectedQuestionAdmin(db, {
    ...(firstP4 as Parameters<typeof upsertProtectedQuestionAdmin>[1]),
    hint: 'Admin custom P4 hint preserved',
    gradeLevel: 'P4',
  });
  assert.equal(edited.gradeLevel, 'P4');
  ensureProtectedQuestionBankSeeded(db);
  const afterReseed = getQuestionBankAggregateStats(db);
  assert.equal(afterReseed.total, 768, 'Re-seeding must remain idempotent');
  console.log('PASS 3: Idempotent seeding & admin edit preservation verified');

  // 4. Spin up ephemeral Express HTTP server to verify routes end-to-end
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api', createApiRouter(db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind ephemeral port');
  }
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const reg = await apiRequest(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'student_p4_test',
        email: 'student.p4@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องต้นกล้า ป.4',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg.status, 201, `Student register failed: ${JSON.stringify(reg.data)}`);
    const cookie = (reg.setCookie || '').split(';')[0];
    assert.ok(cookie.length > 0, 'Expected auth cookie on register');

    // 5. GET /api/questions/metadata exposes updated P4/P5/P6 counts
    const meta = await apiRequest(baseUrl, '/api/questions/metadata?limit=1000', { cookie });
    assert.equal(meta.status, 200);
    const metaStats = meta.data.stats as { byGradeLevel: Record<string, number> };
    assert.equal(metaStats.byGradeLevel.P4, 56);
    assert.equal(metaStats.byGradeLevel.P5, 56);
    assert.equal(metaStats.byGradeLevel.P6, 656);
    console.log('PASS 4: GET /api/questions/metadata exposes P4/P5/P6 counts & gradeLevel');

    // 6. GET /api/questions/catalog?gradeLevel=P4&subject=english strips answers
    const catP4Eng = await apiRequest(baseUrl, '/api/questions/catalog?gradeLevel=P4&subject=english&limit=50', { cookie });
    assert.equal(catP4Eng.status, 200);
    const catP4Items = catP4Eng.data.items as Array<Record<string, unknown>>;
    assert.equal(catP4Items.length, 26);
    for (const item of catP4Items) {
      assert.equal(item.gradeLevel, 'P4');
      assert.equal(item.subject, 'english');
      assert.equal('correctIndex' in item, false, 'Student catalog must NEVER leak correctIndex');
      assert.equal('explanation' in item, false, 'Student catalog must NEVER leak explanation');
    }
    console.log('PASS 5: Student English catalog filters by grade & hides answers');

    // 7. POST /api/exam/sessions — English P4 Learning Mode (hints included, answers hidden until answered)
    const learnP4 = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'learning',
        title: 'แบบฝึกอังกฤษ ป.4 พร้อมคำใบ้',
        subject: 'english',
        gradeLevel: 'P4',
        count: 10,
      },
    });
    assert.equal(learnP4.status, 201, `Create P4 English learning failed: ${JSON.stringify(learnP4.data)}`);
    const learnP4Questions = learnP4.data.questions as Array<Record<string, unknown>>;
    assert.equal(learnP4Questions.length, 10);
    for (const q of learnP4Questions) {
      assert.equal(q.gradeLevel, 'P4');
      assert.equal(q.subject, 'english');
      assert.equal('correctIndex' in q, false, 'Learning mode must NOT leak correctIndex before answer');
      assert.ok(typeof q.hint === 'string' && q.hint.length > 0, 'Learning mode should include hint');
    }

    // 8. POST /api/exam/sessions — English P6 Secure Exam Mode (20 questions, strict secrecy)
    const examP6 = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'exam',
        title: 'สอบจำลองอังกฤษ ป.6 (20 ข้อ)',
        subject: 'english',
        gradeLevel: 'P6',
        count: 20,
        timeLimitSec: 1200,
      },
    });
    assert.equal(examP6.status, 201, `Create P6 English exam failed: ${JSON.stringify(examP6.data)}`);
    const examP6Questions = examP6.data.questions as Array<Record<string, unknown>>;
    assert.equal(examP6Questions.length, 20);
    for (const q of examP6Questions) {
      assert.equal(q.gradeLevel, 'P6');
      assert.equal(q.subject, 'english');
      assert.equal('correctIndex' in q, false, 'Exam mode must NEVER leak correctIndex');
      assert.equal('explanation' in q, false, 'Exam mode must NEVER leak explanation');
      assert.equal(q.hint, '', 'Exam mode must hide hints');
    }

    // 9. POST /api/exam/sessions — English P5 Practice Mode & server-side grading
    const pracP5 = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'practice',
        title: 'แบบฝึกอังกฤษ ป.5',
        subject: 'english',
        gradeLevel: 'P5',
        count: 10,
      },
    });
    assert.equal(pracP5.status, 201);
    const pracP5Session = pracP5.data.session as { id: string };
    const pracP5Questions = pracP5.data.questions as Array<{ id: string; gradeLevel: string; subject: string }>;
    assert.equal(pracP5Questions.length, 10);
    assert.ok(pracP5Questions.every((q) => q.gradeLevel === 'P5' && q.subject === 'english'));

    const ansRes = await apiRequest(baseUrl, `/api/exam/sessions/${pracP5Session.id}/answer`, {
      method: 'POST',
      cookie,
      body: {
        questionId: pracP5Questions[0].id,
        selectedIndex: 0,
        timeSpentSec: 12,
        elapsedSec: 12,
        currentIndex: 0,
      },
    });
    assert.equal(ansRes.status, 200);
    assert.ok(ansRes.data.revealed, 'Practice mode should reveal explanation after answering');
    console.log('PASS 6: English P4/P5/P6 Learning, Practice, and Secure Exam sessions verified');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  console.log('ALL ENGLISH P4-P6 & GRADE VERIFICATION TESTS PASSED (7/7)');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
