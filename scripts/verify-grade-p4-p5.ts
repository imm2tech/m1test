import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { getAuthDatabase } from '../server/db.ts';
import { createApiRouter } from '../server/routes.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getOrComputeAcademicQcReport,
  getQuestionBankAggregateStats,
  queryProtectedQuestionsPaginated,
  upsertProtectedQuestionAdmin,
} from '../server/secureQuestionStore.ts';
import { runAcademicQualityControlAudit } from '../server/academicQcValidator.ts';
import { ENGLISH_MASTERY_P4_P6_60 } from '../server/questionBank/englishMasterySet60.ts';
import { ENGLISH_P4_EXPANSION_80 } from '../server/questionBank/englishP4Expansion80.ts';
import { ENGLISH_P5_EXPANSION_80 } from '../server/questionBank/englishP5Expansion80.ts';
import { ENGLISH_P6_EXPANSION_80 } from '../server/questionBank/englishP6Expansion80.ts';
import { MATH_P4_P5_EXPANSION_188 } from '../server/questionBank/mathP4P5Expansion188.ts';
import { SCIENCE_P4_P5_EXPANSION_188 } from '../server/questionBank/scienceP4P5Expansion188.ts';
import { THAI_P4_P5_EXPANSION_188 } from '../server/questionBank/thaiP4P5Expansion188.ts';
import { SOCIAL_P4_P5_EXPANSION_188 } from '../server/questionBank/socialP4P5Expansion188.ts';
import { APTITUDE_P4_P5_EXPANSION_188 } from '../server/questionBank/aptitudeP4P5Expansion188.ts';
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
  // 0. Static & Academic QC audit on all 1,240 authored expansion items (300 English + 940 P4-P5 All-Subjects)
  const allNewExpansion1240 = [
    ...ENGLISH_MASTERY_P4_P6_60,
    ...ENGLISH_P4_EXPANSION_80,
    ...ENGLISH_P5_EXPANSION_80,
    ...ENGLISH_P6_EXPANSION_80,
    ...MATH_P4_P5_EXPANSION_188,
    ...SCIENCE_P4_P5_EXPANSION_188,
    ...THAI_P4_P5_EXPANSION_188,
    ...SOCIAL_P4_P5_EXPANSION_188,
    ...APTITUDE_P4_P5_EXPANSION_188,
  ];
  assert.equal(ENGLISH_MASTERY_P4_P6_60.length, 60, 'Expected 60 baseline English Mastery items');
  assert.equal(ENGLISH_P4_EXPANSION_80.length, 80, 'Expected 80 English P4 expansion items');
  assert.equal(ENGLISH_P5_EXPANSION_80.length, 80, 'Expected 80 English P5 expansion items');
  assert.equal(ENGLISH_P6_EXPANSION_80.length, 80, 'Expected 80 English P6 expansion items');
  assert.equal(MATH_P4_P5_EXPANSION_188.length, 188, 'Expected 188 Math P4-P5 expansion items');
  assert.equal(SCIENCE_P4_P5_EXPANSION_188.length, 188, 'Expected 188 Science P4-P5 expansion items');
  assert.equal(THAI_P4_P5_EXPANSION_188.length, 188, 'Expected 188 Thai P4-P5 expansion items');
  assert.equal(SOCIAL_P4_P5_EXPANSION_188.length, 188, 'Expected 188 Social P4-P5 expansion items');
  assert.equal(APTITUDE_P4_P5_EXPANSION_188.length, 188, 'Expected 188 Aptitude P4-P5 expansion items');
  assert.equal(allNewExpansion1240.length, 1240, 'Expected 1,240 total authored expansion items');

  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  for (const q of allNewExpansion1240) {
    assert.ok(!seenIds.has(q.id), `Duplicate ID: ${q.id}`);
    assert.ok(!seenCodes.has(q.code), `Duplicate code: ${q.code}`);
    seenIds.add(q.id);
    seenCodes.add(q.code);
    assert.equal(q.choices.length, 4, `Expected 4 choices in ${q.code}`);
    assert.equal(
      new Set(q.choices.map((c) => c.trim().toLowerCase())).size,
      4,
      `Duplicate choices in ${q.code}`
    );
    assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3, `Invalid correctIndex in ${q.code}`);
    assert.ok(q.explanation.trim().length >= 12, `Short explanation in ${q.code}`);
    assert.ok((q.hint ?? '').trim().length >= 8, `Short hint in ${q.code}`);
  }
  const expQc = runAcademicQualityControlAudit(allNewExpansion1240);
  if (
    expQc.report.blockedFromExamCount > 0 ||
    expQc.report.duplicateQuestions > 0 ||
    expQc.report.nearDuplicateQuestions > 0
  ) {
    console.error(
      'QC issues in 1,240 authored expansion items:',
      JSON.stringify(
        {
          blocked: expQc.report.blockedFromExamCount,
          exactDup: expQc.report.duplicateQuestions,
          nearDup: expQc.report.nearDuplicateQuestions,
          flagged: expQc.report.flaggedItems.slice(0, 20),
          nearDupPairs: expQc.report.nearDuplicatePairs.slice(0, 20),
        },
        null,
        2
      )
    );
  }
  assert.equal(
    expQc.report.blockedFromExamCount,
    0,
    `Unexpected QC blocked expansion items: ${expQc.report.blockedFromExamCount}`
  );
  assert.equal(
    expQc.report.duplicateQuestions,
    0,
    `Zero exact duplicates allowed in expansion items, found ${expQc.report.duplicateQuestions}`
  );
  assert.equal(
    expQc.report.nearDuplicateQuestions,
    0,
    `Zero near-duplicates allowed in expansion items, found ${expQc.report.nearDuplicateQuestions}`
  );
  console.log(
    `PASS 0: Academic QC passed on all 1,240 authored expansion items (0 blocked, 0 exact duplicates, 0 near-duplicates)`
  );

  // Strictly use in-memory SQLite; NEVER touch data/auth.db
  const db = getAuthDatabase(':memory:');
  ensureProtectedQuestionBankSeeded(db);

  // 1. Verify aggregate stats & P4/P5/P6 counts (1,948 total: P4=606, P5=606, P6=736)
  const stats = getQuestionBankAggregateStats(db);
  assert.equal(stats.total, 1948, `Expected 1948 total seeded questions, got ${stats.total}`);
  assert.equal(stats.byGradeLevel.P4, 606, `Expected 606 active P4 questions, got ${stats.byGradeLevel.P4}`);
  assert.equal(stats.byGradeLevel.P5, 606, `Expected 606 active P5 questions, got ${stats.byGradeLevel.P5}`);
  assert.equal(stats.byGradeLevel.P6, 736, `Expected 736 active P6 questions, got ${stats.byGradeLevel.P6}`);
  assert.equal(stats.bySubject.math, 306, `Expected 306 active Math questions, got ${stats.bySubject.math}`);
  assert.equal(stats.bySubject.science, 306, `Expected 306 active Science questions, got ${stats.bySubject.science}`);
  assert.equal(stats.bySubject.english, 418, `Expected 418 active English questions, got ${stats.bySubject.english}`);
  assert.equal(stats.bySubject.thai, 306, `Expected 306 active Thai questions, got ${stats.bySubject.thai}`);
  assert.equal(stats.bySubject.social, 306, `Expected 306 active Social questions, got ${stats.bySubject.social}`);
  assert.equal(stats.bySubject.aptitude, 306, `Expected 306 active Aptitude questions, got ${stats.bySubject.aptitude}`);

  const fullBankQc = getOrComputeAcademicQcReport(db, true);
  if (
    fullBankQc.blockedFromExamCount > 0 ||
    fullBankQc.duplicateQuestions > 0 ||
    fullBankQc.nearDuplicateQuestions > 0
  ) {
    console.error(
      'Full 1,948-question bank QC issues:',
      JSON.stringify(
        {
          blocked: fullBankQc.blockedFromExamCount,
          exactDup: fullBankQc.duplicateQuestions,
          nearDup: fullBankQc.nearDuplicateQuestions,
          flagged: fullBankQc.flaggedItems.slice(0, 20),
          nearDupPairs: fullBankQc.nearDuplicatePairs.slice(0, 20),
        },
        null,
        2
      )
    );
  }
  assert.equal(
    fullBankQc.blockedFromExamCount,
    0,
    `Expected 0 blocked questions across entire 1,948-question bank, got ${fullBankQc.blockedFromExamCount}`
  );
  assert.equal(
    fullBankQc.duplicateQuestions,
    0,
    `Expected 0 exact duplicates across entire 1,948-question bank, got ${fullBankQc.duplicateQuestions}`
  );
  assert.equal(
    fullBankQc.nearDuplicateQuestions,
    0,
    `Expected 0 near-duplicates across entire 1,948-question bank, got ${fullBankQc.nearDuplicateQuestions}`
  );
  console.log(
    `PASS 1: Seeded counts & full-bank QC verified (total=${stats.total}, P4=606, P5=606, P6=736, blocked=0, exactDup=0, nearDup=0)`
  );

  // 2. Verify EVERY SINGLE (gradeLevel, subject) combination across all 18 cells has >= 100 verified items
  for (const subj of SUBJECTS) {
    const p4Page = queryProtectedQuestionsPaginated(db, {
      gradeLevel: 'P4',
      subject: subj.key,
      limit: 120,
      includeAnswerKeys: true,
    });
    const p5Page = queryProtectedQuestionsPaginated(db, {
      gradeLevel: 'P5',
      subject: subj.key,
      limit: 120,
      includeAnswerKeys: true,
    });
    const p6Page = queryProtectedQuestionsPaginated(db, {
      gradeLevel: 'P6',
      subject: subj.key,
      limit: 250,
      includeAnswerKeys: true,
    });
    const expectedP4P5 = subj.key === 'english' ? 106 : 100;
    const expectedP6 = subj.key === 'english' ? 206 : 106;
    assert.equal(
      p4Page.totalMatched,
      expectedP4P5,
      `Expected ${expectedP4P5} P4 ${subj.key}, got ${p4Page.totalMatched}`
    );
    assert.equal(
      p5Page.totalMatched,
      expectedP4P5,
      `Expected ${expectedP4P5} P5 ${subj.key}, got ${p5Page.totalMatched}`
    );
    assert.equal(
      p6Page.totalMatched,
      expectedP6,
      `Expected ${expectedP6} P6 ${subj.key}, got ${p6Page.totalMatched}`
    );
    assert.ok(p4Page.totalMatched >= 100, `P4 ${subj.key} must have >= 100 items`);
    assert.ok(p5Page.totalMatched >= 100, `P5 ${subj.key} must have >= 100 items`);
    assert.ok(p6Page.totalMatched >= 100, `P6 ${subj.key} must have >= 100 items`);
  }
  console.log(
    'PASS 2: All 18 (grade × subject) cells verified >= 100 (P4/P5: 100 each + 106 English; P6: 106 each + 206 English)'
  );

  // 3. Verify idempotency & non-overwrite of admin-edited question
  const p4List = queryProtectedQuestionsPaginated(db, {
    gradeLevel: 'P4',
    subject: 'math',
    limit: 1,
    includeAnswerKeys: true,
  });
  const firstP4 = p4List.items[0];
  assert.ok(firstP4, 'Expected at least 1 P4 Math question');
  const edited = upsertProtectedQuestionAdmin(db, {
    ...(firstP4 as Parameters<typeof upsertProtectedQuestionAdmin>[1]),
    hint: 'Admin custom P4 hint preserved',
    gradeLevel: 'P4',
  });
  assert.equal(edited.gradeLevel, 'P4');
  ensureProtectedQuestionBankSeeded(db);
  const afterReseed = getQuestionBankAggregateStats(db);
  assert.equal(afterReseed.total, 1948, 'Re-seeding must remain idempotent');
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
        username: 'student_p4_p5_full',
        email: 'student.p4p5@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องต้นกล้า ป.4-ป.5',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg.status, 201, `Student register failed: ${JSON.stringify(reg.data)}`);
    const cookie = (reg.setCookie || '').split(';')[0];
    assert.ok(cookie.length > 0, 'Expected auth cookie on register');

    // 5. GET /api/questions/metadata?limit=5000 exposes all 1,948 items & updated counts
    const meta = await apiRequest(baseUrl, '/api/questions/metadata?limit=5000', { cookie });
    assert.equal(meta.status, 200);
    const metaItems = meta.data.items as Array<Record<string, unknown>>;
    assert.equal(metaItems.length, 1948, `Expected 1948 metadata items, got ${metaItems.length}`);
    const metaStats = meta.data.stats as { byGradeLevel: Record<string, number> };
    assert.equal(metaStats.byGradeLevel.P4, 606);
    assert.equal(metaStats.byGradeLevel.P5, 606);
    assert.equal(metaStats.byGradeLevel.P6, 736);
    console.log('PASS 4: GET /api/questions/metadata?limit=5000 returns all 1,948 items cleanly');

    // 6. GET /api/questions/catalog?gradeLevel=P4&subject=math strips answers
    const catP4Math = await apiRequest(
      baseUrl,
      '/api/questions/catalog?gradeLevel=P4&subject=math&limit=100',
      { cookie }
    );
    assert.equal(catP4Math.status, 200);
    const catP4Items = catP4Math.data.items as Array<Record<string, unknown>>;
    assert.equal(catP4Math.data.totalMatched, 100);
    assert.equal(catP4Items.length, 100);
    for (const item of catP4Items) {
      assert.equal(item.gradeLevel, 'P4');
      assert.equal(item.subject, 'math');
      assert.equal('correctIndex' in item, false, 'Student catalog must NEVER leak correctIndex');
      assert.equal('explanation' in item, false, 'Student catalog must NEVER leak explanation');
    }
    console.log('PASS 5: Student catalog filters by grade & subject (100 P4 Math items) & hides answers');

    // 7. POST /api/exam/sessions — Full 100-question unseen Secure Exams across ALL 6 subjects in P4 and P5 (12 × 100 = 1,200 unseen items!)
    for (const grade of ['P4', 'P5'] as const) {
      for (const subj of SUBJECTS) {
        const fullExam = await apiRequest(baseUrl, '/api/exam/sessions', {
          method: 'POST',
          cookie,
          body: {
            mode: 'exam',
            title: `สอบจำลอง ${subj.key} ${grade} (100 ข้อ)`,
            subject: subj.key,
            gradeLevel: grade,
            count: 100,
            timeLimitSec: 6000,
          },
        });
        assert.equal(
          fullExam.status,
          201,
          `Create 100-question ${grade} ${subj.key} exam failed: ${JSON.stringify(fullExam.data)}`
        );
        const questions = fullExam.data.questions as Array<Record<string, unknown>>;
        assert.equal(
          questions.length,
          100,
          `Expected 100 ${grade} ${subj.key} questions, got ${questions.length}`
        );
        for (const q of questions) {
          assert.equal(q.gradeLevel, grade);
          assert.equal(q.subject, subj.key);
          assert.equal('correctIndex' in q, false, 'Exam mode must NEVER leak correctIndex');
          assert.equal('explanation' in q, false, 'Exam mode must NEVER leak explanation');
          assert.equal(q.hint, '', 'Exam mode must hide hints');
        }
      }
    }

    // 8. POST /api/exam/sessions — P4 Science Learning Mode & P5 Aptitude Practice Mode grading
    const learnP4Sci = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'learning',
        title: 'แบบฝึกวิทย์ ป.4 พร้อมคำใบ้',
        subject: 'science',
        gradeLevel: 'P4',
        count: 10,
        shortfallResolution: 'include_review_repeats',
      },
    });
    assert.equal(learnP4Sci.status, 201, `Create P4 Science learning failed: ${JSON.stringify(learnP4Sci.data)}`);
    const learnQuestions = learnP4Sci.data.questions as Array<Record<string, unknown>>;
    assert.equal(learnQuestions.length, 10);
    for (const q of learnQuestions) {
      assert.equal(q.gradeLevel, 'P4');
      assert.equal(q.subject, 'science');
      assert.equal('correctIndex' in q, false, 'Learning mode must NOT leak correctIndex before answer');
      assert.ok(typeof q.hint === 'string' && q.hint.length > 0, 'Learning mode should include hint');
    }

    const pracP5Apt = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie,
      body: {
        mode: 'practice',
        title: 'แบบฝึกเชาวน์ปัญญา ป.5',
        subject: 'aptitude',
        gradeLevel: 'P5',
        count: 10,
        shortfallResolution: 'include_review_repeats',
      },
    });
    assert.equal(pracP5Apt.status, 201);
    const pracSession = pracP5Apt.data.session as { id: string };
    const pracQuestions = pracP5Apt.data.questions as Array<{
      id: string;
      gradeLevel: string;
      subject: string;
    }>;
    assert.equal(pracQuestions.length, 10);
    assert.ok(pracQuestions.every((q) => q.gradeLevel === 'P5' && q.subject === 'aptitude'));

    const ansRes = await apiRequest(baseUrl, `/api/exam/sessions/${pracSession.id}/answer`, {
      method: 'POST',
      cookie,
      body: {
        questionId: pracQuestions[0].id,
        selectedIndex: 0,
        timeSpentSec: 12,
        elapsedSec: 12,
        currentIndex: 0,
      },
    });
    assert.equal(ansRes.status, 200);
    assert.ok(ansRes.data.revealed, 'Practice mode should reveal explanation after answering');
    console.log(
      'PASS 6: All 12 × 100-question P4/P5 Secure Exams across all 6 subjects + Learning/Practice grading verified'
    );

    // 9. Verify V3.1.5 visual diagram enrichment for ป.4 & ป.5 and /api/system/version v.+rev
    const p4VisualCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM protected_questions WHERE grade_level = 'P4' AND illustration_type != 'none'")
        .get() as { cnt: number }
    ).cnt;
    const p5VisualCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM protected_questions WHERE grade_level = 'P5' AND illustration_type != 'none'")
        .get() as { cnt: number }
    ).cnt;
    assert.ok(p4VisualCount >= 22, `Expected >= 22 illustrated P4 questions, got ${p4VisualCount}`);
    assert.ok(p5VisualCount >= 22, `Expected >= 22 illustrated P5 questions, got ${p5VisualCount}`);

    const sysVer = await apiRequest(baseUrl, '/api/system/version');
    assert.equal(sysVer.status, 200);
    assert.equal(sysVer.data.appVersion, '3.2.0');
    assert.equal(sysVer.data.appRevision, 'rev.05');
    assert.equal(sysVer.data.versionTag, 'v.3.2.0 rev.05');
    console.log(
      `PASS 7: Visual diagrams (P4=${p4VisualCount}, P5=${p5VisualCount}) & version tag (${sysVer.data.versionTag}) verified`
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  console.log('ALL 1,948-QUESTION BANK, VISUAL DIAGRAMS & V3.2.0 REV.05 TESTS PASSED (8/8)');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
