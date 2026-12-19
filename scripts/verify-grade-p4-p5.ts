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
import { MATH_DIFFICULTY_TIER_92 } from '../server/questionBank/mathDifficultyTier92.ts';
import { SCIENCE_DIFFICULTY_TIER_92 } from '../server/questionBank/scienceDifficultyTier92.ts';
import { ENGLISH_DIFFICULTY_TIER_92 } from '../server/questionBank/englishDifficultyTier92.ts';
import { THAI_DIFFICULTY_TIER_92 } from '../server/questionBank/thaiDifficultyTier92.ts';
import { SOCIAL_DIFFICULTY_TIER_92 } from '../server/questionBank/socialDifficultyTier92.ts';
import { APTITUDE_DIFFICULTY_TIER_92 } from '../server/questionBank/aptitudeDifficultyTier92.ts';
import { ENGLISH_EP_GIFTED_UPGRADE_90 } from '../server/questionBank/englishEpGiftedUpgrade90.ts';
import { DIFFICULTY_ORDER, GRADE_LEVEL_ORDER, SUBJECTS } from '../src/types/exam.ts';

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
  // 0. Static & Academic QC audit on all 1,882 authored expansion items (1,792 prior + 90 EP/Gifted English)
  const allNewExpansion1882 = [
    ...ENGLISH_MASTERY_P4_P6_60,
    ...ENGLISH_P4_EXPANSION_80,
    ...ENGLISH_P5_EXPANSION_80,
    ...ENGLISH_P6_EXPANSION_80,
    ...MATH_P4_P5_EXPANSION_188,
    ...SCIENCE_P4_P5_EXPANSION_188,
    ...THAI_P4_P5_EXPANSION_188,
    ...SOCIAL_P4_P5_EXPANSION_188,
    ...APTITUDE_P4_P5_EXPANSION_188,
    ...MATH_DIFFICULTY_TIER_92,
    ...SCIENCE_DIFFICULTY_TIER_92,
    ...ENGLISH_DIFFICULTY_TIER_92,
    ...THAI_DIFFICULTY_TIER_92,
    ...SOCIAL_DIFFICULTY_TIER_92,
    ...APTITUDE_DIFFICULTY_TIER_92,
    ...ENGLISH_EP_GIFTED_UPGRADE_90,
  ];
  assert.equal(ENGLISH_EP_GIFTED_UPGRADE_90.length, 90, 'Expected 90 EP/Gifted English items');
  assert.equal(allNewExpansion1882.length, 1882, 'Expected 1,882 total authored expansion items');

  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  for (const q of allNewExpansion1882) {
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
    for (const c of q.choices) {
      assert.equal(
        c.includes('→ should be'),
        false,
        `Error ID choice must NOT leak correction hint in ${q.code}: ${c}`
      );
    }
    assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3, `Invalid correctIndex in ${q.code}`);
    assert.ok(q.explanation.trim().length >= 12, `Short explanation in ${q.code}`);
    assert.ok((q.hint ?? '').trim().length >= 8, `Short hint in ${q.code}`);
  }
  const expQc = runAcademicQualityControlAudit(allNewExpansion1882);
  if (
    expQc.report.blockedFromExamCount > 0 ||
    expQc.report.duplicateQuestions > 0 ||
    expQc.report.nearDuplicateQuestions > 0
  ) {
    console.error(
      'QC issues in 1,882 authored expansion items:',
      JSON.stringify(
        {
          blocked: expQc.report.blockedFromExamCount,
          exactDup: expQc.report.duplicateQuestions,
          nearDup: expQc.report.nearDuplicateQuestions,
          flagged: expQc.report.flaggedItems.slice(0, 25),
          nearDupPairs: expQc.report.nearDuplicatePairs.slice(0, 25),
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
    `PASS 0: Academic QC passed on all 1,882 authored expansion items (0 blocked, 0 exact duplicates, 0 near-duplicates, 0 Error-ID leaks)`
  );

  // Strictly use in-memory SQLite; NEVER touch data/auth.db
  const db = getAuthDatabase(':memory:');
  ensureProtectedQuestionBankSeeded(db);

  // 1. Verify aggregate stats & P4/P5/P6 counts (2,590 total: P4=912, P5=876, P6=802; English=600)
  const stats = getQuestionBankAggregateStats(db);
  assert.equal(stats.total, 2590, `Expected 2590 total seeded questions, got ${stats.total}`);
  assert.equal(stats.byGradeLevel.P4, 912, `Expected 912 active P4 questions, got ${stats.byGradeLevel.P4}`);
  assert.equal(stats.byGradeLevel.P5, 876, `Expected 876 active P5 questions, got ${stats.byGradeLevel.P5}`);
  assert.equal(stats.byGradeLevel.P6, 802, `Expected 802 active P6 questions, got ${stats.byGradeLevel.P6}`);
  assert.equal(stats.bySubject.math, 398, `Expected 398 active Math questions, got ${stats.bySubject.math}`);
  assert.equal(stats.bySubject.science, 398, `Expected 398 active Science questions, got ${stats.bySubject.science}`);
  assert.equal(stats.bySubject.english, 600, `Expected 600 active English questions, got ${stats.bySubject.english}`);
  assert.equal(stats.bySubject.thai, 398, `Expected 398 active Thai questions, got ${stats.bySubject.thai}`);
  assert.equal(stats.bySubject.social, 398, `Expected 398 active Social questions, got ${stats.bySubject.social}`);
  assert.equal(stats.bySubject.aptitude, 398, `Expected 398 active Aptitude questions, got ${stats.bySubject.aptitude}`);

  const fullBankQc = getOrComputeAcademicQcReport(db, true);
  if (
    fullBankQc.blockedFromExamCount > 0 ||
    fullBankQc.duplicateQuestions > 0 ||
    fullBankQc.nearDuplicateQuestions > 0
  ) {
    console.error(
      'Full 2,500-question bank QC issues:',
      JSON.stringify(
        {
          blocked: fullBankQc.blockedFromExamCount,
          exactDup: fullBankQc.duplicateQuestions,
          nearDup: fullBankQc.nearDuplicateQuestions,
          flagged: fullBankQc.flaggedItems.slice(0, 25),
          nearDupPairs: fullBankQc.nearDuplicatePairs.slice(0, 25),
        },
        null,
        2
      )
    );
  }
  assert.equal(
    fullBankQc.blockedFromExamCount,
    0,
    `Expected 0 blocked questions across entire 2,500-question bank, got ${fullBankQc.blockedFromExamCount}`
  );
  assert.equal(
    fullBankQc.duplicateQuestions,
    0,
    `Expected 0 exact duplicates across entire 2,500-question bank, got ${fullBankQc.duplicateQuestions}`
  );
  assert.equal(
    fullBankQc.nearDuplicateQuestions,
    0,
    `Expected 0 near-duplicates across entire 2,500-question bank, got ${fullBankQc.nearDuplicateQuestions}`
  );
  console.log(
    `PASS 1: Seeded counts & full-bank QC verified (total=${stats.total}, P4=882, P5=846, P6=772, blocked=0, exactDup=0, nearDup=0)`
  );

  // 2. Verify ALL 15 (gradeLevel × difficulty) cells have >= 100 verified active questions
  const matrixSummary: Record<string, Record<string, number>> = {};
  for (const grade of GRADE_LEVEL_ORDER) {
    matrixSummary[grade] = {};
    for (const diff of DIFFICULTY_ORDER) {
      const page = queryProtectedQuestionsPaginated(db, {
        gradeLevel: grade,
        difficulty: diff,
        limit: 400,
        includeAnswerKeys: true,
      });
      matrixSummary[grade][diff] = page.totalMatched;
      assert.ok(
        page.totalMatched >= 100,
        `Expected >= 100 active questions for (${grade} × ${diff}), got ${page.totalMatched}`
      );
    }
  }
  console.log('PASS 2: All 15 (grade × difficulty) cells verified >= 100:', JSON.stringify(matrixSummary));

  // 3. Verify EVERY SINGLE (gradeLevel × subject) combination across all 18 cells has >= 100 verified items
  for (const subj of SUBJECTS) {
    for (const grade of GRADE_LEVEL_ORDER) {
      const page = queryProtectedQuestionsPaginated(db, {
        gradeLevel: grade,
        subject: subj.key,
        limit: 250,
        includeAnswerKeys: true,
      });
      assert.ok(
        page.totalMatched >= 100,
        `Expected >= 100 questions for (${grade} × ${subj.key}), got ${page.totalMatched}`
      );
    }
  }
  console.log('PASS 3: All 18 (grade × subject) cells verified >= 100');

  // 4. Verify idempotency & non-overwrite of admin-edited question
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
  assert.equal(afterReseed.total, 2590, 'Re-seeding must remain idempotent');
  console.log('PASS 4: Idempotent seeding & admin edit preservation verified');

  // 5. Spin up ephemeral Express HTTP server to verify routes end-to-end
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
        username: 'student_all_tiers_2500',
        email: 'student.tiers@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องต้นกล้า 2500 ข้อ',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg.status, 201, `Student register failed: ${JSON.stringify(reg.data)}`);
    const cookie = (reg.setCookie || '').split(';')[0];
    assert.ok(cookie.length > 0, 'Expected auth cookie on register');

    // 6. GET /api/questions/metadata?limit=5000 exposes all 2,590 items & updated counts
    const meta = await apiRequest(baseUrl, '/api/questions/metadata?limit=5000', { cookie });
    assert.equal(meta.status, 200);
    const metaItems = meta.data.items as Array<Record<string, unknown>>;
    assert.equal(metaItems.length, 2590, `Expected 2590 metadata items, got ${metaItems.length}`);
    const metaStats = meta.data.stats as { byGradeLevel: Record<string, number> };
    assert.equal(metaStats.byGradeLevel.P4, 912);
    assert.equal(metaStats.byGradeLevel.P5, 876);
    assert.equal(metaStats.byGradeLevel.P6, 802);
    console.log('PASS 5: GET /api/questions/metadata?limit=5000 returns all 2,590 items cleanly');

    // 7. POST /api/exam/sessions — Full 100-question unseen Secure Exams across ALL 15 (grade × difficulty) combinations!
    for (const grade of GRADE_LEVEL_ORDER) {
      for (const diff of DIFFICULTY_ORDER) {
        const tierExam = await apiRequest(baseUrl, '/api/exam/sessions', {
          method: 'POST',
          cookie,
          body: {
            mode: 'exam',
            title: `สอบจำลอง ${grade} ระดับ ${diff} (100 ข้อ)`,
            subject: 'all',
            gradeLevel: grade,
            difficulty: diff,
            count: 100,
            timeLimitSec: 7200,
          },
        });
        assert.equal(
          tierExam.status,
          201,
          `Create 100-question (${grade} × ${diff}) exam failed: ${JSON.stringify(tierExam.data)}`
        );
        const questions = tierExam.data.questions as Array<Record<string, unknown>>;
        assert.equal(
          questions.length,
          100,
          `Expected 100 (${grade} × ${diff}) questions, got ${questions.length}`
        );
        for (const q of questions) {
          assert.equal(q.gradeLevel, grade);
          assert.equal(q.difficulty, diff);
          assert.equal('correctIndex' in q, false, 'Exam mode must NEVER leak correctIndex');
          assert.equal('explanation' in q, false, 'Exam mode must NEVER leak explanation');
          assert.equal(q.hint, '', 'Exam mode must hide hints');
        }
      }
    }
    console.log(
      'PASS 6: All 15 × 100-question unseen Secure Exams across every (grade × difficulty) verified (1,500 unseen items, zero leak)'
    );

    // 8. Verify EP/Gifted English Challenge (examTrack: 'gifted') for P4/P5/P6 + Gifted 100-question Full Mock
    const reg2 = await apiRequest(baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        username: 'student_ep_gifted_2590',
        email: 'ep.gifted@example.com',
        password: 'StrongPassword#2026',
        displayName: 'น้องสายแข็ง EP/Gifted',
        parentalConsentAccepted: true,
      },
    });
    assert.equal(reg2.status, 201);
    const cookie2 = (reg2.setCookie || '').split(';')[0];

    for (const grade of GRADE_LEVEL_ORDER) {
      const epEng = await apiRequest(baseUrl, '/api/exam/sessions', {
        method: 'POST',
        cookie: cookie2,
        body: {
          mode: 'exam',
          title: `สายแข็ง EP/Gifted อังกฤษ ${grade} (30 ข้อ)`,
          subject: 'english',
          gradeLevel: grade,
          difficulty: 'all',
          examTrack: 'gifted',
          count: 30,
          timeLimitSec: 2700,
        },
      });
      assert.equal(epEng.status, 201, `Create EP/Gifted English ${grade} failed: ${JSON.stringify(epEng.data)}`);
      const qs = epEng.data.questions as Array<{ gradeLevel: string; subject: string; difficulty: string }>;
      assert.equal(qs.length, 30);
      assert.ok(
        qs.every((q) => q.gradeLevel === grade && q.subject === 'english' && (q.difficulty === 'HARD' || q.difficulty === 'EXPERT')),
        `All EP/Gifted English ${grade} questions must be HARD or EXPERT`
      );
    }

    const giftedMock = await apiRequest(baseUrl, '/api/exam/sessions', {
      method: 'POST',
      cookie: cookie2,
      body: {
        mode: 'full_mock',
        title: 'สอบใหญ่สายแข็ง Gifted/EP ป.6 (100 ข้อ)',
        subject: 'all',
        gradeLevel: 'P6',
        difficulty: 'all',
        examTrack: 'gifted',
        count: 100,
        timeLimitSec: 7200,
      },
    });
    assert.equal(giftedMock.status, 201, `Create Gifted 100-question Full Mock failed: ${JSON.stringify(giftedMock.data)}`);
    const mockQs = giftedMock.data.questions as Array<{ difficulty: string; gradeLevel: string }>;
    assert.equal(mockQs.length, 100);
    assert.ok(
      mockQs.every((q) => q.gradeLevel === 'P6' && (q.difficulty === 'HARD' || q.difficulty === 'EXPERT')),
      'Gifted 100-question Full Mock must contain strictly HARD/EXPERT questions'
    );

    // 9. Verify V3.1.5 visual diagrams & /api/system/version v.3.2.1 rev.07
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
    assert.equal(sysVer.data.appVersion, '3.2.1');
    assert.equal(sysVer.data.appRevision, 'rev.07');
    assert.equal(sysVer.data.versionTag, 'v.3.2.1 rev.07');
    console.log(
      `PASS 7: EP/Gifted English (P4/P5/P6 × 30), Gifted 100 Full Mock, Visual diagrams (P4=${p4VisualCount}, P5=${p5VisualCount}) & version tag (${sysVer.data.versionTag}) verified`
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }

  console.log('ALL 2,590-QUESTION BANK (EP/GIFTED ENGLISH + 15×100+ TIERS) & V3.2.1 REV.07 TESTS PASSED (8/8)');
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
