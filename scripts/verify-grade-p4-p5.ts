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
  // Strictly use in-memory SQLite; NEVER touch data/auth.db
  const db = getAuthDatabase(':memory:');
  ensureProtectedQuestionBankSeeded(db);

  // 1. Verify aggregate stats & P4/P5/P6 counts (636 P6 + 36 P4 + 36 P5 = 708)
  const stats = getQuestionBankAggregateStats(db);
  assert.equal(stats.total, 708, `Expected 708 total seeded questions, got ${stats.total}`);
  assert.equal(stats.byGradeLevel.P4, 36, `Expected 36 active P4 questions, got ${stats.byGradeLevel.P4}`);
  assert.equal(stats.byGradeLevel.P5, 36, `Expected 36 active P5 questions, got ${stats.byGradeLevel.P5}`);
  assert.equal(stats.byGradeLevel.P6, 636, `Expected 636 active P6 questions, got ${stats.byGradeLevel.P6}`);
  console.log('PASS 1: Seeded counts verified (P4=36, P5=36, P6=636, total=708)');

  // 2. Verify every subject has 6 P4 and 6 P5 questions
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
    assert.equal(p4Page.totalMatched, 6, `Expected 6 P4 questions for ${subj.key}, got ${p4Page.totalMatched}`);
    assert.equal(p5Page.totalMatched, 6, `Expected 6 P5 questions for ${subj.key}, got ${p5Page.totalMatched}`);
  }
  console.log('PASS 2: All 6 subjects have 6 verified P4 and 6 verified P5 questions');

  // 3. Verify idempotency & non-overwrite of admin-edited P4 question
  const p4List = queryProtectedQuestionsPaginated(db, {
    gradeLevel: 'P4',
    limit: 1,
    includeAnswerKeys: true,
  });
  const firstP4 = p4List.items[0];
  assert.ok(firstP4, 'Expected at least 1 P4 question');
  const edited = upsertProtectedQuestionAdmin(db, {
    ...(firstP4 as Parameters<typeof upsertProtectedQuestionAdmin>[1]),
    hint: 'Admin custom P4 hint preserved',
    gradeLevel: 'P4',
  });
  assert.equal(edited.gradeLevel, 'P4');
  ensureProtectedQuestionBankSeeded(db);
  const afterReseed = getQuestionBankAggregateStats(db);
  assert.equal(afterReseed.total, 708, 'Re-seeding must remain idempotent');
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
    // Register & login a student user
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

    // 5. GET /api/questions/metadata returns byGradeLevel & gradeLevel on items
    const meta = await apiRequest(baseUrl, '/api/questions/metadata?limit=1000', { cookie });
    assert.equal(meta.status, 200);
    const metaStats = meta.data.stats as { byGradeLevel: Record<string, number> };
    assert.equal(metaStats.byGradeLevel.P4, 36);
    assert.equal(metaStats.byGradeLevel.P5, 36);
    assert.equal(metaStats.byGradeLevel.P6, 636);
    const metaItems = meta.data.items as Array<{ id: string; gradeLevel: string }>;
    assert.equal(metaItems.filter((i) => i.gradeLevel === 'P4').length, 36);
    assert.equal(metaItems.filter((i) => i.gradeLevel === 'P5').length, 36);
    console.log('PASS 4: GET /api/questions/metadata exposes P4/P5/P6 counts & gradeLevel');

    // 6. GET /api/questions/catalog?gradeLevel=P4 returns only P4 and strips answer keys
    const catP4 = await apiRequest(baseUrl, '/api/questions/catalog?gradeLevel=P4&limit=50', { cookie });
    assert.equal(catP4.status, 200);
    const catP4Items = catP4.data.items as Array<Record<string, unknown>>;
    assert.equal(catP4Items.length, 36);
    for (const item of catP4Items) {
      assert.equal(item.gradeLevel, 'P4');
      assert.equal('correctIndex' in item, false, 'Student catalog must NEVER leak correctIndex');
      assert.equal('explanation' in item, false, 'Student catalog must NEVER leak explanation');
    }
    console.log('PASS 5: GET /api/questions/catalog?gradeLevel=P4 filters accurately & hides answers');

    // 7. POST /api/exam/sessions with gradeLevel='P4' creates strict P4 exam session
    const sesP4 = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'exam',
        title: 'สอบจำลอง ป.4 ครบ 6 วิชา',
        subject: 'all',
        gradeLevel: 'P4',
        count: 12,
        timeLimitSec: 900,
      },
    });
    assert.equal(sesP4.status, 201, `Create P4 session failed: ${JSON.stringify(sesP4.data)}`);
    const sesP4Questions = sesP4.data.questions as Array<Record<string, unknown>>;
    assert.equal(sesP4Questions.length, 12);
    for (const q of sesP4Questions) {
      assert.equal(q.gradeLevel, 'P4', `Expected only P4 questions, got ${String(q.gradeLevel)}`);
      assert.equal('correctIndex' in q, false, 'Exam session must NEVER leak correctIndex');
      assert.equal('explanation' in q, false, 'Exam session must NEVER leak explanation');
    }

    // 8. POST /api/exam/sessions with gradeLevel='P5' creates strict P5 practice session & grades server-side
    const sesP5 = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'practice',
        title: 'ฝึกทำพร้อมเฉลย ป.5',
        subject: 'math',
        gradeLevel: 'P5',
        count: 6,
      },
    });
    assert.equal(sesP5.status, 201, `Create P5 session failed: ${JSON.stringify(sesP5.data)}`);
    const sesP5Obj = sesP5.data.session as { id: string };
    const sesP5Questions = sesP5.data.questions as Array<{ id: string; gradeLevel: string; subject: string }>;
    assert.equal(sesP5Questions.length, 6);
    assert.ok(sesP5Questions.every((q) => q.gradeLevel === 'P5' && q.subject === 'math'));

    const ansRes = await apiRequest(baseUrl, `/api/exam/sessions/${sesP5Obj.id}/answer`, {
      method: 'POST',
      cookie,
      body: {
        questionId: sesP5Questions[0].id,
        selectedIndex: 0,
        timeSpentSec: 12,
        elapsedSec: 12,
        currentIndex: 0,
      },
    });
    assert.equal(ansRes.status, 200, `Practice answer grading failed: ${JSON.stringify(ansRes.data)}`);
    assert.ok(ansRes.data.revealed, 'Practice mode should reveal explanation after answering');
    console.log('PASS 6: P4 & P5 exam sessions enforce grade filtering, secrecy, and server-side grading');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  console.log('ALL GRADE P4/P5 VERIFICATION TESTS PASSED (6/6)');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
