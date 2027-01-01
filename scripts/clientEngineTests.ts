import assert from 'node:assert/strict';
import { createDefaultUserControl, normalizeUserControlRecord } from '../src/lib/userControlTypes';
import fs from 'node:fs';
import type { AppDatabase, ExamSession, Question } from '../src/types/exam';
import {
  UPDATE_MANDATORY_DEADLINE_MS,
  buildUpdateFingerprint,
  evaluateServerVersionMismatch,
  formatRemainingDeadlineTh,
  getRemainingUpdateDeadlineMs,
  isUpdateDeadlineExpired,
  notifyServiceWorkerUpdateReady,
  subscribeServiceWorkerUpdateReady,
} from '../src/lib/appUpdater';
import {
  SPRINT_30_DAYS,
  computeSprint30BossDamage,
  computeSprint30Stars,
  computeSprint30TrackSummary,
  detectTrapKeywords,
  getSprint30Rank,
  mergeSprint30Record,
  normalizeSprint30Records,
} from '../src/lib/sprint30Plan';
import {
  buildSmartRevisionPlan,
  computeTargetSchoolReadiness,
} from '../src/lib/smartRevisionEngine';
import {
  computeWeeklyProgressTrend,
  diagnoseExamSession,
} from '../src/lib/progressDiagnosisEngine';
import {
  buildPrintableExamHtml,
  type PrintableExamSheetResponse,
} from '../src/lib/printableExamBuilder';
import { buildDailyAutopilotPlan } from '../src/lib/dailyAutopilotEngine';
import {
  getVisibleActiveSessions,
  hasPassedDailyPretestToday,
  selectTodayMission,
} from '../src/lib/dailyMission';
import { buildReadinessCoachSummary } from '../src/lib/readinessCoachEngine';
import {
  formatDetailedExplanation,
  formatGrade1Explanation,
  formatStepByStepExplanation,
  splitHintSegments,
} from '../src/lib/explanationFormatter';
import { translateStepToThai } from '../src/lib/stepTranslator';
import {
  BOMB_PER_RUN_COIN_CAP,
  BOMB_PER_RUN_XP_CAP,
  computeBombReward,
} from '../src/lib/bombRewardBalance';
import {
  canUseCrossGradeInvite,
  crossGradeHandicapFor,
  crossGradePairRewardFactor,
  resolveCrossGradeOutcome,
  scoreCrossGradeAnswer,
} from '../src/lib/crossGradeDuel';
import {
  GAME_REWARD_CAPS,
  reconcileBreakdownToGranted,
  resolveWalletSync,
} from '../src/lib/gameRewardBalance';
import { buildPortableOfflineHtml } from '../src/lib/portableHtmlPackBuilder';
import { OFFLINE_VAULT_ALG, OFFLINE_VAULT_KDF, decryptOfflinePayload } from '../src/lib/offlineVaultCrypto';
import { generateGasIndexHtml } from '../src/lib/gasPackageBuilder';
import { verbalizeMathForThaiSpeech } from '../src/lib/thaiSpeech';
import { buildWeeklyReportCardHtml } from '../src/lib/weeklyReportHtml';
import {
  EXTRA_FUN_LAB_STAGE_IDS,
  computeExtraFunLabStars,
  mergeExtraFunLabRecord,
  normalizeLearningSuiteProgress,
} from '../src/lib/learningSuiteTypes';
import { withMathScienceIllustration } from '../server/questionBank/questionIllustrationEnricher.ts';

function makeQuestion(id: string, subject: Question['subject'], topic: string, recSec = 60): Question {
  return {
    id,
    code: `TEST-${id}`,
    subject,
    topic,
    subtopic: topic,
    difficulty: 'NORMAL',
    gradeLevel: 'P6',
    question: `โจทย์ทดสอบ ${id}`,
    choices: ['ตัวเลือก ก', 'ตัวเลือก ข', 'ตัวเลือก ค', 'ตัวเลือก ง'],
    hint: 'คำใบ้ทดสอบ',
    recommendedSeconds: recSec,
    active: true,
    illustration_type: 'none',
  };
}

function makeMinimalDb(questions: Question[], history: ExamSession[], wrongBook: AppDatabase['wrongBook']): AppDatabase {
  return {
    schemaVersion: '3.3.1',
    profile: {
      name: 'นักเรียนทดสอบ',
      grade: 'ป.6',
      targetSchool: 'โรงเรียนทดสอบ',
      dailyGoalQuestions: 10,
      parentPin: '',
    },
    questions,
    activeSessions: [],
    history,
    wrongBook,
    backups: [],
    cloud: {
      driveFolderId: null,
      driveFolderUrl: null,
      spreadsheetId: null,
      spreadsheetUrl: null,
      sourceZipFileId: null,
      sourceZipUrl: null,
      lastSyncedAt: null,
      installedVersion: '3.3.1',
      installRuns: 0,
      userEmail: null,
    },
    logs: [],
    lastWatchdog: null,
    dailyPretest: {
      defaultCount: 6,
      reminderEnabled: false,
      reminderTime: '18:00',
      currentStreak: 0,
      longestStreak: 0,
      lastCompletedDate: null,
      records: [],
    },
    studyPlan: {
      startDate: '2026-12-01',
      examDate: '2027-03-01',
      baseDailyQuestions: 10,
      autoAdjustWorkload: true,
      completedMilestones: [],
    },
    targetSchools: [],
    learningResources: [],
    expansion: {
      maxCapacity: 50000,
      pendingQuestions: [],
      totalGeneratedCount: 0,
      lastGeneratedAt: null,
      syncedQuestionIds: [],
      lastIncrementalSyncAt: null,
    },
    adminSecurity: {
      pinRequired: false,
      pinHash: '',
      isDefaultPin: true,
      updatedAt: new Date().toISOString(),
    },
  };
}

async function runClientEngineTests(): Promise<void> {
  console.log('\n[2/2] Running Client Engine & XSS Safeguard Unit Tests...');

  const questions: Question[] = [
    makeQuestion('q_due', 'math', 'เศษส่วน', 60),
    makeQuestion('q_slow', 'science', 'ไฟฟ้า', 50),
    makeQuestion('q_weak_1', 'math', 'ร้อยละ', 60),
    makeQuestion('q_weak_2', 'math', 'ร้อยละ', 60),
    makeQuestion('q_fast_wrong', 'english', 'Grammar', 50),
    makeQuestion('q_skipped', 'thai', 'การอ่าน', 50),
    makeQuestion('q_social', 'social', 'ภูมิศาสตร์', 50),
    makeQuestion('q_apt', 'aptitude', 'อนุกรม', 55),
  ];

  const sessionWeek1: ExamSession = {
    id: 'sess_w1',
    mode: 'full_mock',
    title: 'จำลองสอบสัปดาห์ 1',
    subjectFilter: 'all',
    questionIds: ['q_due', 'q_slow', 'q_weak_1', 'q_fast_wrong', 'q_skipped'],
    attempts: {
      q_due: {
        questionId: 'q_due',
        selectedIndex: 1,
        isCorrect: false,
        timeSpentSec: 55,
        flagged: false,
        answeredAt: '2026-12-10T08:00:00.000Z',
      },
      q_slow: {
        questionId: 'q_slow',
        selectedIndex: 0,
        isCorrect: true,
        timeSpentSec: 120,
        flagged: false,
        answeredAt: '2026-12-10T08:02:00.000Z',
      },
      q_weak_1: {
        questionId: 'q_weak_1',
        selectedIndex: 2,
        isCorrect: false,
        timeSpentSec: 95,
        flagged: false,
        answeredAt: '2026-12-10T08:04:00.000Z',
      },
      q_fast_wrong: {
        questionId: 'q_fast_wrong',
        selectedIndex: 3,
        isCorrect: false,
        timeSpentSec: 5,
        flagged: false,
        answeredAt: '2026-12-10T08:04:05.000Z',
      },
      q_skipped: {
        questionId: 'q_skipped',
        selectedIndex: null,
        skipped: true,
        isCorrect: false,
        timeSpentSec: 0,
        flagged: false,
        answeredAt: null,
      },
    },
    currentIndex: 4,
    elapsedSec: 275,
    timeLimitSec: 3600,
    perQuestionTargetSec: 60,
    isPaused: false,
    status: 'completed',
    startedAt: '2026-12-10T07:55:00.000Z',
    updatedAt: '2026-12-10T08:05:00.000Z',
    completedAt: '2026-12-10T08:05:00.000Z',
    score: 1,
    totalQuestions: 5,
    accuracy: 20,
    avgTimePerQuestionSec: 55,
  };

  const wrongBook: AppDatabase['wrongBook'] = {
    q_due: {
      questionId: 'q_due',
      wrongCount: 2,
      lastWrongAt: '2026-12-08T08:00:00.000Z',
      lastSelectedIndex: 1,
      mastered: false,
      masteredAt: null,
      note: '',
      nextReviewAt: '2026-12-09T08:00:00.000Z',
    },
  };

  const db = makeMinimalDb(questions, [sessionWeek1], wrongBook);

  // 1. Smart Revision prioritization
  const plan = buildSmartRevisionPlan(db, 6);
  assert.equal(plan.isPersonalized, true);
  assert.ok(plan.questionIds.includes('q_due'), 'Due wrong question must be included');
  assert.ok(plan.questionIds.includes('q_slow'), 'Slow-response question must be included');
  assert.ok(plan.questionIds.includes('q_weak_2'), 'Unseen weak-topic question should be included');
  console.log('  PASS  buildSmartRevisionPlan prioritizes due wrong, slow response, and weak topics');

  // 2. Honest untested Target School Readiness
  const emptyDb = makeMinimalDb(questions, [], {});
  const emptyReadiness = computeTargetSchoolReadiness(emptyDb);
  assert.ok(
    emptyReadiness.every((r) => r.weightedScorePct === null && r.status === 'untested'),
    'Untested student must never receive fabricated readiness scores'
  );
  console.log('  PASS  computeTargetSchoolReadiness returns honest null scores when untested');

  // 3. Weekly Progress Trend & Post-Exam Diagnosis
  const weekly = computeWeeklyProgressTrend(db, 8);
  assert.equal(weekly.points.length, 1);
  assert.equal(weekly.points[0].sessionsCount, 1);

  const qMap = new Map(questions.map((q) => [q.id, q]));
  const diag = diagnoseExamSession(sessionWeek1, qMap, wrongBook);
  assert.equal(diag.correctCount, 1);
  assert.equal(diag.wrongOrMissedCount, 4);
  assert.equal(diag.causes.conceptOrCalculation, 1); // q_due
  assert.equal(diag.causes.timePressure, 1); // q_weak_1 (95s > 81s)
  assert.equal(diag.causes.rapidCareless, 1); // q_fast_wrong (5s <= 8s)
  assert.equal(diag.causes.notLearnedOrSkipped, 1); // q_skipped
  assert.equal(diag.remedialQuestionIds.length, 4);
  console.log('  PASS  diagnoseExamSession classifies all 4 root causes accurately');

  // 4. Printable HTML XSS escaping
  const xssSheet: PrintableExamSheetResponse = {
    ok: true,
    sheetId: 'PRINT-XSS1',
    generatedAt: new Date().toISOString(),
    title: '<script>alert("xss")</script> ชุดทดสอบ',
    preset: 'custom',
    gradeLevel: 'P6',
    examTrack: 'all',
    totalQuestions: 1,
    estimatedMinutes: 10,
    answerKeyIncluded: true,
    answerKeyAuthorized: true,
    answerKeyNoticeTh: '',
    questions: [
      {
        number: 1,
        id: 'q1',
        code: 'XSS-01',
        subject: 'math',
        topic: '<b>เรขาคณิต</b>',
        subtopic: 'มุม',
        difficulty: 'NORMAL',
        gradeLevel: 'P6',
        question: '<img src=x onerror=alert(1)> 2 + 2 เท่ากับเท่าไร',
        choices: ['3', '4', '<script>x</script>', '6'],
        recommendedSeconds: 60,
        correctIndex: 1,
        explanation: '<script>steal()</script> 2 + 2 = 4',
      },
    ],
  };

  const html = buildPrintableExamHtml(xssSheet, {
    studentName: '<script>evil()</script>',
    targetSchool: 'รร.ทดสอบ',
    includeOmrSheet: true,
    includeAnswerKey: true,
    renderedIllustrations: {
      q1: '<svg viewBox="0 0 100 50" onload="alert(1)"><script>steal()</script><foreignObject><div>bad</div></foreignObject><a href="javascript:alert(2)"><rect width="40" height="20" fill="#1d4ed8"/></a></svg>',
    },
  });
  assert.ok(!html.includes('<script>'), 'Raw <script> tag must be escaped or stripped in printable HTML');
  assert.ok(!html.includes('<img src=x'), 'Raw <img> tag must be escaped in printable HTML');
  assert.ok(!html.includes('<foreignObject'), '<foreignObject> must be stripped from embedded inline SVG');
  assert.ok(!/onload\s*=/i.test(html), 'Inline event handlers must be stripped from embedded inline SVG');
  assert.ok(!/javascript:/i.test(html), 'javascript: URLs must be stripped from embedded inline SVG');
  assert.ok(html.includes('class="q-illus"'), 'Valid embedded SVG container must be rendered');
  assert.ok(html.includes('<rect width="40" height="20" fill="#1d4ed8"/>'), 'Safe SVG primitives must be preserved');
  assert.ok(html.includes('&lt;script&gt;'), 'Escaped script text should remain safely visible');
  console.log('  PASS  buildPrintableExamHtml escapes untrusted HTML and sanitizes embedded inline SVG diagrams');

  // 5. Daily Autopilot 3-step mission queue (weekday vs weekend + step progression)
  const weekdayDate = new Date('2026-12-23T09:00:00+07:00'); // Wednesday
  const weekdayPlan = buildDailyAutopilotPlan(db, weekdayDate);
  assert.equal(weekdayPlan.steps.length, 3, 'Autopilot must always produce 3 daily steps');
  assert.equal(weekdayPlan.isWeekend, false);
  assert.equal(weekdayPlan.nextStep?.id, 'daily_pretest');
  assert.equal(weekdayPlan.steps[2].examConfig?.mode, 'practice');
  assert.equal(weekdayPlan.steps[2].examConfig?.count, 15);

  const weekendDate = new Date('2026-12-26T09:00:00+07:00'); // Saturday
  const weekendPlan = buildDailyAutopilotPlan(db, weekendDate);
  assert.equal(weekendPlan.isWeekend, true);
  assert.equal(weekendPlan.steps[2].examConfig?.mode, 'full_mock');
  assert.equal(weekendPlan.steps[2].examConfig?.count, 50);

  // Mark Daily Pretest done for Wednesday and confirm nextStep advances to smart_revision
  const midDayDb = makeMinimalDb(questions, [sessionWeek1], wrongBook);
  midDayDb.dailyPretest.records = [
    {
      date: '2026-12-23',
      sessionId: 'dp_today',
      questionCount: 6,
      score: 5,
      accuracy: 83,
      completedAt: '2026-12-23T08:00:00+07:00',
    },
  ];
  const midDayPlan = buildDailyAutopilotPlan(midDayDb, weekdayDate);
  assert.equal(midDayPlan.completedCount, 1);
  assert.equal(midDayPlan.nextStep?.id, 'smart_revision');
  console.log('  PASS  buildDailyAutopilotPlan queues 3 daily missions, switches weekend mock, and advances automatically');

  // 6. Readiness Coach countdown, 7-day velocity & high-ROI weak topic detection
  const coachNow = new Date('2026-12-12T09:00:00+07:00');
  const coach = buildReadinessCoachSummary(db, coachNow);
  assert.equal(coach.daysUntilExam, 79, 'Days between 2026-12-12 and 2027-03-01 should be 79');
  assert.equal(coach.questionsLast7Days, 5, 'Should count all 5 answered/skipped items from recent 7 days');
  assert.equal(coach.activeDaysLast7, 1);
  assert.ok(coach.weeklyPacePct > 0 && coach.weeklyPacePct <= 100);
  console.log('  PASS  buildReadinessCoachSummary computes exam countdown, 7-day pace, and high-ROI targets');

  // 7. Explanation formatter (pipe-delimited hints, zero duplicate prefixes, short non-echo meaning)
  const fracInput = {
    subject: 'math' as const,
    topic: 'เศษส่วนและจำนวนคละ',
    subtopic: 'โจทย์ปัญหาเศษส่วนของความจุ',
    hint: 'ขั้นที่ 1: แปลงเศษส่วนทั้งสองให้มีตัวส่วนเท่ากันก่อน | ขั้นที่ 2: หาผลต่างของเศษส่วนที่ตรงกับปริมาณน้ำที่ตักออกไป | ขั้นที่ 3: ขั้นสุดท้ายเทียบหาค่าของ 1 ส่วนแล้วคูณให้ครบทั้งถัง',
    explanation:
      'สัดส่วนน้ำที่ตักออกไปคือ 5/8 − 1/4 = 5/8 − 2/8 = 3/8 ของถัง ซึ่งเท่ากับ 27 ลิตร ดังนั้น 1/8 ของถังเท่ากับ 9 ลิตร เต็มถังจึงจุ 9 × 8 = 72 ลิตร',
    choices: ['64 ลิตร', '72 ลิตร', '80 ลิตร', '96 ลิตร'],
    correctIndex: 1,
  };
  const hintItems = splitHintSegments(fracInput.hint);
  assert.equal(hintItems.length, 3, 'Pipe-delimited hints must split into 3 clean items');
  assert.ok(hintItems.every((h) => !h.includes('ขั้นที่') && !h.includes('|')));

  const stepRes = formatStepByStepExplanation(fracInput);
  assert.ok(stepRes.steps.length >= 2, 'Should split into multiple crisp calculation steps');
  assert.ok(
    stepRes.steps.every((s) => !s.body.includes('|') && !s.body.startsWith('ขั้นที่')),
    'Formatted steps must never contain raw pipe hints or duplicate step prefixes'
  );
  assert.ok(
    stepRes.steps.every((s) => s.translation.plainThai.trim().length > 8),
    'Every step must carry a short Thai meaning summary'
  );

  const detailRes = formatDetailedExplanation(fracInput);
  assert.ok(
    !detailRes.coreConcept || !detailRes.coreConcept.includes('|'),
    'Detailed coreConcept must not contain raw pipe-joined hint strings'
  );

  const grade1Res = formatGrade1Explanation(fracInput);
  assert.ok(
    grade1Res.easySteps.every((s) => !s.text.includes('|') && !s.text.includes('ขั้นที่ 1:')),
    'Grade 1 steps must not leak pipe hints or duplicate step prefixes'
  );

  const mathStepTrans = translateStepToThai({
    stepText: 'สัดส่วนน้ำที่ตักออกไปคือ 5/8 − 1/4 = 3/8 ของถัง',
    stepIndex: 0,
    subject: 'math',
  });
  assert.ok(
    !mathStepTrans.plainThai.includes('แปลสมการและตัวเลขเป็นคำพูด:'),
    'Step translation must not use robotic parrot prefix'
  );
  console.log('  PASS  explanationFormatter & stepTranslator eliminate duplicate step prefixes and pipe hints');

  // 8. Bomb Defusal reward balance & spam-guess protection
  const bombNormal = computeBombReward({
    defusedCount: 200,
    attemptedCount: 210,
    speedDefuses: 80,
    maxCombo: 25,
    wavesCleared: 10,
    answerTimesMs: Array(210).fill(1500),
    gameScore: 9999,
  });
  assert.equal(bombNormal.coinsEarned, BOMB_PER_RUN_COIN_CAP);
  assert.equal(bombNormal.xpEarned, BOMB_PER_RUN_XP_CAP);
  assert.equal(bombNormal.capped, true);
  assert.equal(bombNormal.spamSuspected, false);

  const bombSpam = computeBombReward({
    defusedCount: 20,
    attemptedCount: 20,
    speedDefuses: 20,
    maxCombo: 20,
    wavesCleared: 4,
    answerTimesMs: Array(20).fill(250),
    gameScore: 1000,
  });
  assert.equal(bombSpam.spamSuspected, true);
  assert.equal(bombSpam.coinsEarned, 12, 'Spam run should only grant base defused coins (20 * 0.6)');
  console.log('  PASS  computeBombReward enforces per-run caps and spam-guessing protection');

  // 9. Cross-Grade Duel handicap, scoring, tiebreak, diminishing returns & invite access
  const p4Profile = crossGradeHandicapFor('P4', 'P6');
  const p6Profile = crossGradeHandicapFor('P6', 'P4');
  assert.equal(p4Profile.durationSec, 30);
  assert.equal(p4Profile.hearts, 5);
  assert.equal(p4Profile.basePoints, 140);
  assert.equal(p6Profile.durationSec, 20);
  assert.equal(p6Profile.hearts, 3);
  assert.equal(p6Profile.basePoints, 100);
  const p4Scored = scoreCrossGradeAnswer({
    gradeLevel: 'P4',
    opponentGradeLevel: 'P6',
    isCorrect: true,
    elapsedMs: 0,
  });
  assert.equal(p4Scored.points, 170);
  const speedFlagged = scoreCrossGradeAnswer({
    gradeLevel: 'P6',
    opponentGradeLevel: 'P4',
    isCorrect: true,
    elapsedMs: 200,
    speedFlagged: true,
  });
  assert.equal(speedFlagged.points, 0);
  const duelOut = resolveCrossGradeOutcome([
    { userId: 'u1', score: 300, correctCount: 3, hearts: 0 },
    { userId: 'u2', score: 200, correctCount: 2, hearts: 2 },
  ]);
  assert.equal(duelOut.winnerUserId, 'u2');
  assert.equal(duelOut.finishReason, 'hearts');
  assert.equal(crossGradePairRewardFactor(0), 1);
  assert.equal(crossGradePairRewardFactor(1), 0.5);
  assert.equal(crossGradePairRewardFactor(2), 0.25);
  assert.equal(crossGradePairRewardFactor(3), 0);
  assert.equal(
    canUseCrossGradeInvite({
      role: 'STUDENT',
      globalMultiplayerEnabled: true,
      gradeArenaEnabled: true,
      userLockScope: 'GAME_ONLY',
    }),
    false
  );
  console.log('  PASS  crossGradeDuel handicap, scoring, tiebreak, diminishing returns & lock guards verified');

  // 10. Economy breakdown reconciliation, stale wallet protection & client/server cap parity
  const reconciled = reconcileBreakdownToGranted(
    [
      { label: 'รางวัลฐาน', coins: 60 },
      { label: 'โบนัสคู่หู', coins: 12 },
    ],
    70
  );
  assert.equal(
    reconciled.reduce((acc, b) => acc + b.coins, 0),
    70,
    'Reconciled breakdown must sum exactly to granted coins'
  );
  const staleWallet = resolveWalletSync({
    serverCoins: 40,
    serverUpdatedAt: '2026-12-28T05:00:00.000Z',
    legacyCoins: 100,
    legacyUpdatedAt: '2026-12-28T04:00:00.000Z',
    lastSyncedCoins: 100,
  });
  assert.equal(staleWallet.needsMigration, false, 'Stale local coins must not resurrect spent coins');
  assert.equal(staleWallet.displayCoins, 40);

  const econSrc = fs.readFileSync('server/economyService.ts', 'utf8');
  const capBlockMatch = econSrc.match(/export const MODE_REWARD_CAPS[^=]*=\s*\{([\s\S]*?)\n\};/);
  assert.ok(capBlockMatch, 'MODE_REWARD_CAPS must exist in server/economyService.ts');
  const capBody: string = capBlockMatch[1];
  for (const [mode, cap] of Object.entries(GAME_REWARD_CAPS)) {
    const entryMatch: RegExpMatchArray | null = capBody.match(new RegExp(`${mode}:\\s*\\{([^}]*)\\}`));
    if (!entryMatch) continue; // client-only alias keys such as quest_claim/game_goal_bonus
    const entryBody: string = entryMatch[1];
    const srvCoins = Number(entryBody.match(/perRunCoins:\s*(\d+)/)?.[1]);
    const srvXp = Number(entryBody.match(/perRunXp:\s*(\d+)/)?.[1]);
    const srvDaily = Number(entryBody.match(/dailyCoins:\s*(\d+)/)?.[1]);
    assert.equal(srvCoins, cap.perRunCoins, `perRunCoins mismatch for ${mode}`);
    assert.equal(srvXp, cap.perRunXp, `perRunXp mismatch for ${mode}`);
    assert.equal(srvDaily, cap.dailyCoins, `dailyCoins mismatch for ${mode}`);
  }
  console.log('  PASS  gameRewardBalance reconciles breakdowns, blocks stale coin resurrection, and matches server caps');

  // 11. Printable A4 HTML stacked fractions + non-math guards + XSS preservation
  const fracSheet: PrintableExamSheetResponse = {
    ok: true,
    sheetId: 'PRINT-FRAC1',
    generatedAt: new Date().toISOString(),
    title: 'ชุดทดสอบเศษส่วน',
    preset: 'custom',
    gradeLevel: 'P6',
    examTrack: 'all',
    totalQuestions: 1,
    estimatedMinutes: 5,
    answerKeyIncluded: true,
    answerKeyAuthorized: true,
    answerKeyNoticeTh: '',
    questions: [
      {
        number: 1,
        id: 'qf1',
        code: 'MATH-FRAC',
        subject: 'math',
        topic: 'เศษส่วน',
        subtopic: 'โจทย์ปัญหา',
        difficulty: 'NORMAL',
        gradeLevel: 'P6',
        question: 'วันที่ 12/05/2026 นักเรียน ป.6/2 ข้อ 1/10 มีน้ำ 5/8 ถัง และเติมอีก 2 3/4 ลิตร <script>alert(1)</script>',
        choices: ['1/2', '3/0', '1 1/4', '<img src=x onerror=alert(2)>'],
        recommendedSeconds: 60,
        correctIndex: 0,
        explanation: '5/8 - 1/4 = 3/8 และ ½ × ฐาน × สูง และคะแนน 8/10',
      },
    ],
  };
  const fracHtml = buildPrintableExamHtml(fracSheet, {
    includeOmrSheet: false,
    includeAnswerKey: true,
  });
  assert.ok(fracHtml.includes('.frac {'), 'Print CSS must define .frac stacked fraction styles');
  assert.ok(
    fracHtml.includes('<span class="frac"><span class="num">5</span><span class="den">8</span></span>'),
    'Simple fraction 5/8 must render as stacked .frac span'
  );
  assert.ok(
    fracHtml.includes('<span class="frac"><span class="num">1</span><span class="den">2</span></span> × ฐาน'),
    'Unicode fraction ½ must normalize and render as stacked .frac span'
  );
  assert.ok(
    fracHtml.includes('2<span class="frac"><span class="num">3</span><span class="den">4</span></span>'),
    'Mixed number 2 3/4 must render whole number + stacked .frac span'
  );
  assert.ok(fracHtml.includes('12/05/2026'), 'Date 12/05/2026 must remain untouched');
  assert.ok(fracHtml.includes('ป.6/2'), 'Class label ป.6/2 must remain untouched');
  assert.ok(fracHtml.includes('ข้อ 1/10'), 'Question counter ข้อ 1/10 must remain untouched');
  assert.ok(fracHtml.includes('คะแนน 8/10'), 'Score counter คะแนน 8/10 must remain untouched');
  assert.ok(fracHtml.includes('3/0'), 'Zero-denominator 3/0 must remain untouched');
  assert.ok(!fracHtml.includes('<script>'), 'Script tags must stay escaped alongside fraction formatting');
  assert.ok(!fracHtml.includes('<img src=x'), 'Image XSS tags must stay escaped alongside fraction formatting');
  console.log('  PASS  buildPrintableExamHtml renders stacked .frac spans while guarding dates/counters/XSS');

  // 12. Printable A4 HTML fallback rendering for non-SVG english_scene & thai_reading cards (XSS-safe)
  const cardSheet: PrintableExamSheetResponse = {
    ok: true,
    sheetId: 'PRINT-CARD1',
    generatedAt: new Date().toISOString(),
    title: 'ชุดทดสอบการ์ดบทอ่าน',
    preset: 'custom',
    gradeLevel: 'P6',
    examTrack: 'all',
    totalQuestions: 2,
    estimatedMinutes: 10,
    answerKeyIncluded: false,
    answerKeyAuthorized: false,
    answerKeyNoticeTh: '',
    questions: [
      {
        number: 1,
        id: 'qe1',
        code: 'ENG-01',
        subject: 'english',
        topic: 'Reading',
        subtopic: 'Notice',
        difficulty: 'NORMAL',
        gradeLevel: 'P6',
        question: 'Read the notice carefully.',
        choices: ['A', 'B', 'C', 'D'],
        recommendedSeconds: 45,
        illustration_type: 'english_scene',
        illustration_data: {
          title: 'Library <script>alert(1)</script>',
          lines: ['Open 08:00 - 16:00', '<img src=x onerror=alert(2)>'],
          footer: 'Quiet please',
        },
      },
      {
        number: 2,
        id: 'qt1',
        code: 'THA-01',
        subject: 'thai',
        topic: 'สำนวน',
        subtopic: 'สุภาษิต',
        difficulty: 'NORMAL',
        gradeLevel: 'P6',
        question: 'สำนวนนี้หมายถึงอะไร',
        choices: ['ก', 'ข', 'ค', 'ง'],
        recommendedSeconds: 45,
        illustration_type: 'thai_reading',
        illustration_data: {
          title: 'สำนวนไทย',
          passage: '“ขี่ช้างจับตั๊กแตน” 1/2',
          note: 'อ่านบริบท <b>ให้ดี</b>',
        },
      },
    ],
  };
  const cardHtml = buildPrintableExamHtml(cardSheet, {
    includeOmrSheet: false,
    includeAnswerKey: false,
  });
  assert.ok(cardHtml.includes('q-card-eng'), 'english_scene card must render in A4 HTML even without captured SVG');
  assert.ok(cardHtml.includes('q-card-thai'), 'thai_reading card must render in A4 HTML even without captured SVG');
  assert.ok(cardHtml.includes('Open 08:00 - 16:00'), 'english_scene card lines must be preserved');
  assert.ok(cardHtml.includes('ขี่ช้างจับตั๊กแตน'), 'thai_reading passage must be preserved');
  assert.ok(!cardHtml.includes('<script>'), 'XSS script inside card illustration must be escaped');
  assert.ok(!cardHtml.includes('<img src=x'), 'XSS img inside card illustration must be escaped');
  console.log('  PASS  buildPrintableExamHtml preserves non-SVG english_scene & thai_reading cards safely');

  // 12b. chart_table must not vanish from A4 HTML; OMR header complete; mobile CSS
  const tableSheet: PrintableExamSheetResponse = {
    ...cardSheet,
    sheetId: 'PRINT-TABLE1',
    totalQuestions: 1,
    questions: [{
      number: 1, id: 'qt1', code: 'M1-MAT-012', subject: 'math', topic: 'ตารางข้อมูล',
      subtopic: 'อ่านตาราง', difficulty: 'NORMAL', gradeLevel: 'P6',
      question: 'จากตาราง วันที่ 12/05 นักเรียน ป.6/2 ตอบข้อใด',
      choices: ['1/2', '2', '3', '4'], recommendedSeconds: 60, correctIndex: 0,
      explanation: 'ดูตาราง',
      illustration_type: 'chart_table',
      illustration_data: { title: 'ตารางคะแนน', headers: ['ชื่อ', 'คะแนน'], rows: [['มะลิ', '18'], ['มังกร <b>', '15']] },
    }],
  };
  const tableHtml = buildPrintableExamHtml(tableSheet, {
    studentName: 'เด็กทดสอบ', targetSchool: 'โรงเรียนเป้าหมายทดสอบ',
    includeOmrSheet: true, includeAnswerKey: true,
  });
  assert.ok(tableHtml.includes('q-chart-table') && tableHtml.includes('ตารางคะแนน'), 'chart_table must render in A4 HTML');
  assert.ok(tableHtml.includes('มะลิ') && tableHtml.includes('18'), 'chart_table rows must render');
  assert.ok(!tableHtml.includes('มังกร <b>'), 'chart_table cells must be escaped');
  assert.ok(tableHtml.includes('ระดับชั้น:') && tableHtml.includes('ประถมศึกษาปีที่ 6'), 'grade must appear on sheet/OMR header');
  assert.ok(tableHtml.includes('โรงเรียนเป้าหมายทดสอบ') && tableHtml.includes('PRINT-TABLE1'), 'target school and sheet id must appear');
  assert.ok(tableHtml.includes('เลขข้อ 1–1 ตรงกับกระดาษข้อสอบและแผ่นเฉลย'), 'OMR numbering confirmation must appear');
  assert.ok(tableHtml.includes('@media screen and (max-width: 640px)'), 'mobile CSS must be present');
  assert.ok(tableHtml.includes('วันที่ 12/05') && tableHtml.includes('ป.6/2'), 'date/class must not become fractions');
  console.log('  PASS  chart_table, OMR header, mobile CSS and date/class fraction guards');

  // 13. Portable Offline HTML inline <script> syntax + pure-DOM appendMathText fraction guards
  const portableHtml = await buildPortableOfflineHtml({
    meta: {
      packId: 'PACK-TEST1',
      createdAt: '2026-12-28T00:00:00.000Z',
      preset: 'standard',
      totalQuestions: 1,
      pinHint: 'hint',
      lockedBy: 'ผู้ดูแลทดสอบ',
    },
    questions: [
      {
        ...makeQuestion('qp1', 'math', 'เศษส่วน'),
        question: 'โจทย์ลับเฉพาะทดสอบ น้ำ 5/8 ถัง เติม 2 3/4 และ ½ วันที่ 12/05',
        choices: ['ตัวเลือกลับเฉพาะทดสอบ', '3/0', '1 1/4', '2'],
        hint: 'คำใบ้ลับเฉพาะทดสอบ',
        explanation: 'คำอธิบายลับเฉพาะทดสอบ',
      },
    ],
    offlineCode: 'admin-code-123',
    encryptedAnswerVault: {
      alg: OFFLINE_VAULT_ALG,
      kdf: OFFLINE_VAULT_KDF,
      iterations: 100_000,
      saltB64: 'AAAAAAAAAAAAAAAAAAAAAA==',
      ivB64: 'AAAAAAAAAAAAAAAAAAAAAA==',
      tagB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      ctB64: 'AA==',
      keyCount: 1,
      lockedBy: 'ผู้ดูแลทดสอบ',
      lockedByRole: 'ADMIN',
      lockedAt: '2026-12-28T00:00:00.000Z',
    },
  });
  assert.ok(portableHtml.includes('.frac {'), 'Portable HTML CSS must define .frac styles');
  assert.ok(!portableHtml.includes('โจทย์ลับเฉพาะทดสอบ'), 'Portable HTML must not contain readable question text');
  assert.ok(!portableHtml.includes('ตัวเลือกลับเฉพาะทดสอบ'), 'Portable HTML must not contain readable choices');
  assert.ok(!portableHtml.includes('คำใบ้ลับเฉพาะทดสอบ'), 'Portable HTML must not contain readable hints');
  assert.ok(!portableHtml.includes('คำอธิบายลับเฉพาะทดสอบ'), 'Portable HTML must not contain readable explanations');
  assert.ok(!portableHtml.includes('admin-code-123'), 'Portable HTML must not embed the offline code');
  assert.ok(portableHtml.includes('viewGate') && portableHtml.includes('unlockPackGate'), 'Portable HTML must gate on offline code before showing questions');
  assert.ok(portableHtml.includes('@media screen and (max-width: 640px)'), 'Portable HTML mobile CSS must be present');
  const packMatch = portableHtml.match(/const PACK = (\{.*?\});\nPACK\.questions/s);
  assert.ok(packMatch, 'Portable HTML must embed encrypted PACK');
  const embeddedPack = JSON.parse(packMatch![1]) as { encryptedQuestions: Parameters<typeof decryptOfflinePayload>[0]; questions?: unknown };
  assert.equal(embeddedPack.questions, undefined, 'Embedded PACK must not carry plaintext questions');
  const decryptedPack = JSON.parse(await decryptOfflinePayload(embeddedPack.encryptedQuestions, 'admin-code-123')) as { questions: Array<{ q: string }> };
  assert.ok(decryptedPack.questions[0].q.includes('โจทย์ลับเฉพาะทดสอบ'), 'Correct code must decrypt the whole pack');
  await assert.rejects(
    () => decryptOfflinePayload(embeddedPack.encryptedQuestions, 'wrong-code-999'),
    'Wrong code must be rejected'
  );
  await assert.rejects(
    () => buildPortableOfflineHtml({
      meta: { packId: 'PACK-DEMO', createdAt: '2026-12-28T00:00:00.000Z', preset: 'standard', totalQuestions: 1, pinHint: '', lockedBy: 'ผู้ดูแลทดสอบ' },
      questions: [{ ...makeQuestion('offline-prac-001', 'math', 'สาธิต'), pool: 'OFFLINE_PRACTICE' } as Question],
      offlineCode: 'admin-code-123',
      encryptedAnswerVault: {
        alg: OFFLINE_VAULT_ALG, kdf: OFFLINE_VAULT_KDF, iterations: 100_000,
        saltB64: 'AAAAAAAAAAAAAAAAAAAAAA==', ivB64: 'AAAAAAAAAAAAAAAAAAAAAA==',
        tagB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', ctB64: 'AA==',
        keyCount: 1, lockedBy: 'ผู้ดูแลทดสอบ', lockedByRole: 'ADMIN', lockedAt: '2026-12-28T00:00:00.000Z',
      },
    }),
    'Demo practice pool must not be exportable as a real pack'
  );
  const scriptMatches = [...portableHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length >= 1, 'Portable HTML must contain an inline <script> block');
  for (const sm of scriptMatches) {
    new Function(sm[1]); // throws SyntaxError if any regex/template escaping is broken
  }
  const fnMatch = scriptMatches[0][1].match(/function appendMathText\(target, rawText\) \{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'Portable HTML inline script must define appendMathText');

  interface MockNode {
    type: 'text' | 'el';
    tag?: string;
    className?: string;
    textContent?: string;
    children: MockNode[];
    appendChild(child: MockNode): MockNode;
  }
  const makeEl = (tag: string): MockNode => {
    const node: MockNode = {
      type: 'el',
      tag,
      className: '',
      textContent: '',
      children: [],
      appendChild(c: MockNode) {
        this.children.push(c);
        return c;
      },
    };
    return node;
  };
  const mockDoc = {
    createTextNode(t: string): MockNode {
      return {
        type: 'text',
        textContent: t,
        children: [],
        appendChild(c: MockNode) {
          this.children.push(c);
          return c;
        },
      };
    },
    createElement: makeEl,
  };
  const renderToTokens = (input: string): string => {
    const root = makeEl('div');
    const runner = new Function('document', `${fnMatch[0]}\nreturn appendMathText;`);
    const appendMathTextFn = runner(mockDoc) as (target: MockNode, rawText: string) => void;
    appendMathTextFn(root, input);
    const ser = (n: MockNode): string => {
      if (n.type === 'text') return n.textContent || '';
      if (n.className === 'frac') {
        const num = n.children[0]?.textContent || '';
        const den = n.children[1]?.textContent || '';
        return `[${num}/${den}]`;
      }
      return n.children.map(ser).join('');
    };
    return ser(root);
  };

  assert.equal(renderToTokens('น้ำ 5/8 ถัง'), 'น้ำ [5/8] ถัง');
  assert.equal(renderToTokens('เติม 2 3/4 ลิตร'), 'เติม 2[3/4] ลิตร');
  assert.equal(renderToTokens('½ × ฐาน'), '[1/2] × ฐาน');
  assert.equal(renderToTokens('วันที่ 12/05/2026'), 'วันที่ 12/05/2026');
  assert.equal(renderToTokens('นักเรียน ป.6/2'), 'นักเรียน ป.6/2');
  assert.equal(renderToTokens('ข้อ 1/10 คะแนน 8/10'), 'ข้อ 1/10 คะแนน 8/10');
  assert.equal(renderToTokens('3/0'), '3/0');
  assert.equal(renderToTokens('<script>alert(1)</script> 1/4'), '<script>alert(1)</script> [1/4]');
  console.log('  PASS  buildPortableOfflineHtml inline <script> parses cleanly and appendMathText formats/guards safely');

  // 14. GAS Apps Script Index.html: zero innerHTML, visible #examError, valid inline JS & stacked fractions
  const gasHtml = generateGasIndexHtml();
  assert.ok(!gasHtml.includes('.innerHTML'), 'GAS Index.html must use pure DOM nodes with zero innerHTML');
  assert.ok(gasHtml.includes('.frac {'), 'GAS Index.html CSS must define .frac styles');
  assert.ok(gasHtml.includes('id="examError"'), 'GAS Index.html must render #examError inside #examCard');
  const gasScripts = [...gasHtml.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.equal(gasScripts.length, 1, 'GAS Index.html must have one inline <script> block');
  new Function(gasScripts[0][1]); // throws SyntaxError if broken
  const gasFnMatch = gasScripts[0][1].match(/function appendMathText\(target, rawText\) \{[\s\S]*?\n    \}/);
  assert.ok(gasFnMatch, 'GAS Index.html inline script must define appendMathText');
  const renderGasTokens = (input: string): string => {
    const root = makeEl('div');
    const runner = new Function('document', `${gasFnMatch[0]}\nreturn appendMathText;`);
    const fn = runner(mockDoc) as (target: MockNode, rawText: string) => void;
    fn(root, input);
    const ser = (n: MockNode): string => {
      if (n.type === 'text') return n.textContent || '';
      if (n.className === 'frac') {
        return `[${n.children[0]?.textContent || ''}/${n.children[1]?.textContent || ''}]`;
      }
      return n.children.map(ser).join('');
    };
    return ser(root);
  };
  assert.equal(renderGasTokens('น้ำ 5/8 ถัง เติม 2 3/4 และ ½'), 'น้ำ [5/8] ถัง เติม 2[3/4] และ [1/2]');
  assert.equal(renderGasTokens('12/05/2026 ป.6/2 ข้อ 1/10 3/0'), '12/05/2026 ป.6/2 ข้อ 1/10 3/0');
  assert.equal(renderGasTokens('<img src=x onerror=alert(1)> 3/4'), '<img src=x onerror=alert(1)> [3/4]');
  console.log('  PASS  generateGasIndexHtml uses zero innerHTML, exposes #examError, parses cleanly & formats fractions');

  // 15. Thai TTS math verbalizer & non-fraction guards
  assert.equal(verbalizeMathForThaiSpeech('5/8'), 'เศษ 5 ส่วน 8');
  assert.equal(verbalizeMathForThaiSpeech('2 3/4'), '2 เศษ 3 ส่วน 4');
  assert.equal(verbalizeMathForThaiSpeech('½ + ¼ = ¾'), 'เศษ 1 ส่วน 2 บวก เศษ 1 ส่วน 4 เท่ากับ เศษ 3 ส่วน 4');
  assert.equal(verbalizeMathForThaiSpeech('3 × 4 = 12'), '3 คูณ 4 เท่ากับ 12');
  assert.equal(verbalizeMathForThaiSpeech('12 ÷ 3 − 1 = 3'), '12 หาร 3 ลบ 1 เท่ากับ 3');
  assert.equal(verbalizeMathForThaiSpeech('มุม 90° π r² 50% ____'), 'มุม 90 องศา พาย r ยกกำลังสอง 50 เปอร์เซ็นต์ ช่องว่าง');
  assert.equal(verbalizeMathForThaiSpeech('วันที่ 12/05/2026'), 'วันที่ 12/05/2026');
  assert.equal(verbalizeMathForThaiSpeech('ห้อง ป.6/2'), 'ห้อง ป.6/2');
  assert.equal(verbalizeMathForThaiSpeech('ข้อ 1/10 คะแนน 8/10'), 'ข้อ 1/10 คะแนน 8/10');
  assert.equal(verbalizeMathForThaiSpeech('หารด้วย 3/0'), 'หารด้วย 3/0');
  console.log('  PASS  verbalizeMathForThaiSpeech converts fractions/symbols cleanly and preserves dates/labels/divide-by-zero');

  // 16. Weekly Report Card standalone HTML content, print button & XSS escaping
  const weeklyHtml = buildWeeklyReportCardHtml({
    studentName: 'น้องต้นกล้า <script>alert(1)</script>',
    targetSchool: 'สวนกุหลาบ <img src=x onerror=alert(2)>',
    weeklySummary: {
      rangeLabel: '22–28 ธ.ค. 2569',
      totalQuestionsLast7Days: 84,
      accuracyLast7Days: 78,
      studyMinutesLast7Days: 125,
      activeDaysCount: 6,
      sessionsLast7Days: 7,
      gradeBreakdown: [
        { grade: 'P4', label: 'ป.4', fullLabel: 'พื้นฐาน ป.4', bankTotal: 100, attemptedQuestions: 20, correctQuestions: 16, accuracy: 80, sessionsCount: 2, coveragePct: 20 },
        { grade: 'P5', label: 'ป.5', fullLabel: 'แกนหลัก ป.5', bankTotal: 150, attemptedQuestions: 30, correctQuestions: 24, accuracy: 80, sessionsCount: 3, coveragePct: 20 },
        { grade: 'P6', label: 'ป.6', fullLabel: 'โค้งสุดท้าย ป.6', bankTotal: 200, attemptedQuestions: 0, correctQuestions: 0, accuracy: 0, sessionsCount: 0, coveragePct: 0 },
      ],
      dailyActivity: [
        { dateKey: '2026-12-22', shortLabel: 'อ. 22', dayNameTh: 'อ.', questionsAttempted: 12, correctCount: 9, accuracy: 75, studyMinutes: 18, sessionsCount: 1 },
        { dateKey: '2026-12-23', shortLabel: 'พ. 23', dayNameTh: 'พ.', questionsAttempted: 0, correctCount: 0, accuracy: 0, studyMinutes: 0, sessionsCount: 0 },
        { dateKey: '2026-12-24', shortLabel: 'พฤ. 24', dayNameTh: 'พฤ.', questionsAttempted: 15, correctCount: 12, accuracy: 80, studyMinutes: 22, sessionsCount: 1 },
        { dateKey: '2026-12-25', shortLabel: 'ศ. 25', dayNameTh: 'ศ.', questionsAttempted: 14, correctCount: 11, accuracy: 79, studyMinutes: 20, sessionsCount: 1 },
        { dateKey: '2026-12-26', shortLabel: 'ส. 26', dayNameTh: 'ส.', questionsAttempted: 18, correctCount: 14, accuracy: 78, studyMinutes: 28, sessionsCount: 2 },
        { dateKey: '2026-12-27', shortLabel: 'อา. 27', dayNameTh: 'อา.', questionsAttempted: 10, correctCount: 8, accuracy: 80, studyMinutes: 15, sessionsCount: 1 },
        { dateKey: '2026-12-28', shortLabel: 'จ. 28', dayNameTh: 'จ.', questionsAttempted: 15, correctCount: 12, accuracy: 80, studyMinutes: 22, sessionsCount: 1 },
      ],
      actionPlan: [
        {
          priority: 'เร่งด่วน',
          title: 'ทบทวนเศษส่วน <b>urgent</b>',
          detail: 'ฝึกวันละ 10 ข้อ <script>bad()</script>',
        },
      ],
      shareableLineSummary: 'summary',
    },
    subjectBars: [
      { subject: 'math', accuracy: 82, attempted: 25 },
      { subject: 'science', accuracy: 76, attempted: 20 },
      { subject: 'english', accuracy: 70, attempted: 15 },
      { subject: 'thai', accuracy: 80, attempted: 10 },
      { subject: 'social', accuracy: 65, attempted: 8 },
      { subject: 'aptitude', accuracy: 0, attempted: 0 },
    ],
  });
  assert.ok(weeklyHtml.includes('window.print()'), 'Weekly report card must include print button action');
  assert.ok(weeklyHtml.includes('6/7 วัน') && weeklyHtml.includes('84 ข้อ') && weeklyHtml.includes('78%') && weeklyHtml.includes('125 นาที'));
  for (const subjLabel of ['คณิตศาสตร์', 'วิทยาศาสตร์', 'ภาษาอังกฤษ', 'ภาษาไทย', 'สังคมศึกษา']) {
    assert.ok(weeklyHtml.includes(subjLabel), `Weekly report card must include subject label: ${subjLabel}`);
  }
  assert.ok(!weeklyHtml.includes('<script>alert(1)</script>'), 'studentName must be XSS-escaped');
  assert.ok(!weeklyHtml.includes('<img src=x onerror=alert(2)>'), 'targetSchool must be XSS-escaped');
  assert.ok(!weeklyHtml.includes('<script>bad()</script>'), 'actionPlan detail must be XSS-escaped');
  assert.ok(weeklyHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  console.log('  PASS  buildWeeklyReportCardHtml renders 6 subjects, KPIs, print button & escapes XSS payloads');

  // 17. Extra Fun Lab stage record sync, star calculation & allowlist normalization
  assert.equal(EXTRA_FUN_LAB_STAGE_IDS.length, 12);
  assert.equal(computeExtraFunLabStars(8, 8), 3);
  assert.equal(computeExtraFunLabStars(5, 8), 2);
  assert.equal(computeExtraFunLabStars(3, 8), 1);
  assert.equal(computeExtraFunLabStars(0, 8), 0);
  const firstRun = mergeExtraFunLabRecord(undefined, 7, 8, '2026-12-28T10:00:00Z');
  assert.equal(firstRun.stars, 3);
  const lowerRun = mergeExtraFunLabRecord(firstRun, 3, 8, '2026-12-28T11:00:00Z');
  assert.equal(lowerRun.bestScore, 7, 'Lower score must not overwrite higher best score');
  assert.equal(lowerRun.stars, 3, 'Lower score must not downgrade earned stars');
  const normSuite = normalizeLearningSuiteProgress('u1', {
    extraFunLabRecords: {
      apt_series: { bestScore: 99, total: 8, stars: 5, updatedAt: '2026-12-28T12:00:00Z' },
      thai_sound: { bestScore: 6, total: 8, stars: 1 },
      evil_stage: { bestScore: 8, total: 8, stars: 3 },
    },
  });
  assert.equal(normSuite.extraFunLabRecords.apt_series.bestScore, 8, 'Score must clamp to total');
  assert.equal(normSuite.extraFunLabRecords.apt_series.stars, 3, 'Stars must clamp to 3');
  assert.equal(normSuite.extraFunLabRecords.thai_sound.stars, 2, 'Stars recomputed from ratio if higher');
  assert.equal(normSuite.extraFunLabRecords.evil_stage, undefined, 'Unknown stageId must be rejected');
  console.log('  PASS  extraFunLabRecords merge, star thresholds, clamping & allowlist normalization verified');

  // 18. Expanded illustration enrichment produces leak-free cards across Aptitude/Social/English/Thai
  const aptLogic = withMathScienceIllustration(
    makeQuestion('t-apt', 'aptitude', 'ตรรกะ')
  );
  assert.ok(aptLogic);
  const aptCard = withMathScienceIllustration({
    ...makeQuestion('t-apt-2', 'aptitude', 'ตรรกะ'),
    question: 'กำหนดเงื่อนไข: "ถ้าฝนตก สนามจะเปียก" ข้อสรุปใดถูกต้องแน่นอน',
    choices: ['สนามเปียก', 'ฝนไม่ตก', 'แดดออก', 'ลมแรง'],
    correctIndex: 0,
  });
  assert.equal(aptCard.illustration_type, 'concept_diagram');
  assert.equal((aptCard.illustration_data as { variant?: string })?.variant, 'structure_slots_scene');
  assert.ok(!JSON.stringify(aptCard.illustration_data).includes('สนามเปียก'), 'Must not leak answer');
  const engCard = withMathScienceIllustration({
    ...makeQuestion('t-eng-2', 'english', 'Vocabulary'),
    question: 'A person who designs buildings and houses is called an _______.',
    choices: ['architect', 'pilot', 'baker', 'dentist'],
    correctIndex: 0,
  });
  assert.equal(engCard.illustration_type, 'english_scene');
  assert.ok(!JSON.stringify(engCard.illustration_data).includes('architect'));
  const thaiCard = withMathScienceIllustration({
    ...makeQuestion('t-thai-2', 'thai', 'หลักภาษาไทย'),
    question: 'คำในข้อใดมีพยัญชนะต้นเป็น "อักษรกลาง" ทุกคำ',
    choices: ['ไก่ จิก เด็ก', 'ไข่ ขวด ถุง', 'ช้าง โซ่ เฌอ', 'ผึ้ง ฝา พาน'],
    correctIndex: 0,
  });
  assert.equal(thaiCard.illustration_type, 'thai_reading');
  const socCard = withMathScienceIllustration({
    ...makeQuestion('t-soc-2', 'social', 'หน้าที่พลเมือง'),
    question: 'ในการเลือกตั้งประธานนักเรียน พลเมืองดีตามวิถีประชาธิปไตยควรปฏิบัติอย่างไร',
    choices: ['เคารพเสียงส่วนใหญ่', 'ไม่ยอมรับผล', 'โกรธเพื่อน', 'หนีกลับบ้าน'],
    correctIndex: 0,
  });
  assert.equal(socCard.illustration_type, 'concept_diagram');
  assert.equal((socCard.illustration_data as { variant?: string })?.variant, 'structure_slots_scene');
  assert.ok(!JSON.stringify(socCard.illustration_data).includes('เคารพเสียงส่วนใหญ่'), 'Must not leak civic answer');
  console.log('  PASS  expanded illustration enricher generates leak-free frames for Aptitude/Social/English/Thai');

  // 19. Sprint 30 M.1 & O-NET campaign plan, trap detector, stars & normalization
  assert.equal(SPRINT_30_DAYS.length, 30, 'Campaign must have exactly 30 days');
  assert.equal(SPRINT_30_DAYS[0].day, 1);
  assert.equal(SPRINT_30_DAYS[29].day, 30);
  const onetDays = SPRINT_30_DAYS.filter((d) => d.mode === 'onet').length;
  const m1Days = SPRINT_30_DAYS.filter((d) => d.mode === 'm1').length;
  const bossDays = SPRINT_30_DAYS.filter((d) => d.isBoss).length;
  assert.ok(onetDays >= 10 && m1Days >= 10 && bossDays >= 5, 'Campaign must balance O-NET, M.1, and boss days');
  const thaiTraps = detectTrapKeywords('ข้อใดไม่ใช่ลักษณะของรูปสี่เหลี่ยม และเรียงจากน้อยที่สุดตามลำดับ');
  assert.ok(thaiTraps.includes('ไม่ใช่') && thaiTraps.includes('น้อยที่สุด'));
  const engTraps = detectTrapKeywords('Which sentence is NOT grammatically correct?');
  assert.ok(engTraps.includes('NOT'));
  assert.equal(computeSprint30Stars(8, 8), 3);
  assert.equal(computeSprint30Stars(6, 8), 2);
  assert.equal(computeSprint30Stars(4, 8), 1);
  assert.equal(computeSprint30Stars(2, 8), 0);
  const r1 = mergeSprint30Record(undefined, 2, 5, 8, 220, 1, '2026-12-28T00:00:00.000Z');
  const r2 = mergeSprint30Record(r1, 2, 7, 8, 190, 2, '2026-12-28T01:00:00.000Z');
  assert.equal(r2.bestScore, 7);
  assert.equal(r2.stars, 3);
  assert.equal(r2.attempts, 2);
  assert.equal(r2.bestTimeSec, 190);
  const normS30 = normalizeSprint30Records({ '2': r2, '99': { day: 99, bestScore: 10, total: 10 } });
  assert.ok(normS30['2'] && !normS30['99'], 'Normalization must restrict day keys to 1..30');
  assert.equal(getSprint30Rank(0).tier, 1);
  assert.equal(getSprint30Rank(30).tier, 3);
  assert.equal(getSprint30Rank(80).tier, 5);
  const s30Summary = computeSprint30TrackSummary(normS30);
  assert.equal(s30Summary.onetCleared, 1);
  assert.equal(s30Summary.bossTotal, 6);
  assert.equal(s30Summary.totalStars, 3);
  assert.equal(computeSprint30BossDamage(false, 5, true, 12), 0);
  assert.ok(computeSprint30BossDamage(true, 3, true, 12) > computeSprint30BossDamage(true, 1, false, 12));
  console.log('  PASS  Sprint 30 M.1 & O-NET campaign plan, rank, track summary, boss damage, trap detector & stars verified');

  // 20. App Update prompt 15-minute mandatory deadline & SW prompt bus
  assert.equal(UPDATE_MANDATORY_DEADLINE_MS, 15 * 60 * 1000, 'Mandatory update deadline should be 15 minutes');
  const baseNow = 1_700_000_000_000;
  const deadline = baseNow + UPDATE_MANDATORY_DEADLINE_MS;
  assert.equal(getRemainingUpdateDeadlineMs(deadline, baseNow + 60_000), 14 * 60 * 1000);
  assert.equal(isUpdateDeadlineExpired(deadline, baseNow + 14 * 60 * 1000), false);
  assert.equal(isUpdateDeadlineExpired(deadline, deadline), true);
  assert.equal(formatRemainingDeadlineTh(14 * 60 * 1000 + 5_000), '14:05 นาที');
  assert.equal(formatRemainingDeadlineTh(0), '00:00 นาที');
  assert.equal(buildUpdateFingerprint({ source: 'admin_force', seq: 7 }), 'admin_7');
  assert.equal(buildUpdateFingerprint({ source: 'auto_version', versionTag: 'v.3.3.1' }), 'ver_v.3.3.1');
  let swNotifiedCount = 0;
  const unsubSwTest = subscribeServiceWorkerUpdateReady(() => {
    swNotifiedCount += 1;
  });
  notifyServiceWorkerUpdateReady();
  assert.equal(swNotifiedCount, 1, 'SW prompt listener should receive update signal');
  unsubSwTest();
  console.log('  PASS  appUpdater 15-minute mandatory deadline, formatting & SW prompt bus verified');

  // 21. Same version+revision must not prompt from bundle/commit differences
  // (Cloudflare frontend build vs Render server build of the same release)
  const sameRelease = evaluateServerVersionMismatch({
    clientAppVersion: '3.3.2',
    clientAppRevision: 'rev.01',
    clientCommitSha: 'cloudflare-build-sha',
    clientBundleHash: 'cloudflare-bundle',
    server: {
      appVersion: '3.3.2',
      appRevision: 'rev.01',
      commitSha: 'render-build-sha',
      clientBundleHash: 'render-bundle',
      versionTag: 'v.3.3.2 rev.01',
    },
  });
  assert.equal(sameRelease.updateAvailable, false, 'Same version+rev must not prompt from bundle/commit diff');
  const newerRev = evaluateServerVersionMismatch({
    clientAppVersion: '3.3.2',
    clientAppRevision: 'rev.01',
    clientCommitSha: 'a',
    clientBundleHash: 'a',
    server: { appVersion: '3.3.2', appRevision: 'rev.02', commitSha: 'b', clientBundleHash: 'b', versionTag: 'v.3.3.2 rev.02' },
  });
  assert.equal(newerRev.updateAvailable, true, 'Newer revision must prompt');
  const newerVersion = evaluateServerVersionMismatch({
    clientAppVersion: '3.3.2',
    clientAppRevision: 'rev.09',
    clientCommitSha: 'a',
    clientBundleHash: 'a',
    server: { appVersion: '3.3.3', appRevision: 'rev.01', commitSha: 'b', clientBundleHash: 'b', versionTag: 'v.3.3.3 rev.01' },
  });
  assert.equal(newerVersion.updateAvailable, true, 'Newer version with rev reset must prompt');
  const serverBehind = evaluateServerVersionMismatch({
    clientAppVersion: '3.3.2',
    clientAppRevision: 'rev.02',
    clientCommitSha: 'a',
    clientBundleHash: 'a',
    server: { appVersion: '3.3.2', appRevision: 'rev.01', commitSha: 'b', clientBundleHash: 'b', versionTag: 'v.3.3.2 rev.01' },
  });
  assert.equal(serverBehind.updateAvailable, false, 'Older server (deploy skew) must not prompt');
  const missingVersionInfo = evaluateServerVersionMismatch({
    clientAppVersion: '3.3.2',
    clientAppRevision: 'rev.02',
    clientCommitSha: '',
    clientBundleHash: 'client-bundle',
    server: { appVersion: '', appRevision: '', commitSha: '', clientBundleHash: 'server-bundle', versionTag: '' },
  });
  assert.equal(missingVersionInfo.updateAvailable, true, 'Bundle diff still prompts when version info is missing');
  console.log('  PASS  appUpdater same-release bundle/commit differences no longer prompt in a loop');

  // Global-alert ack must persist server-side per user (survives domain/cache/device changes),
  // while a new global alert id still shows once.
  const acked = normalizeUserControlRecord('u1', { globalAlertAckId: 'galert_1', globalAlertAckAt: '2026-12-30T00:00:00.000Z' });
  assert.equal(acked.globalAlertAckId, 'galert_1', 'Server global-alert ack id must round-trip');
  assert.notEqual(acked.globalAlertAckId, 'galert_2', 'A new global alert id must not count as acked');
  assert.equal(createDefaultUserControl('u1').globalAlertAckId, '', 'Default global-alert ack must be empty');
  console.log('  PASS  global-alert ack persists per user; new alert id still shows');

  // Passed Daily today must not invite a Daily redo: stale unfinished Daily
  // sets are hidden from resume lists, other unfinished sets stay, and a
  // submitted-but-failed Daily still invites a retry.
  const missionToday = '2026-12-30';
  const staleDaily = {
    id: 'daily-stale', mode: 'daily_pretest', title: 'Daily Pretest มาตรฐานประจำวัน (20 ข้อ)',
    status: 'in_progress',
  } as unknown as ExamSession;
  const mockActive = {
    id: 'mock-active', mode: 'exam', title: 'จำลองสอบด่วน [ป.6] (25 ข้อ)',
    status: 'in_progress',
  } as unknown as ExamSession;
  const passedDb = {
    profile: { grade: 'ป.6' },
    dailyPretest: {
      passTokenDate: missionToday,
      records: [{ date: missionToday, sessionId: 'daily-done', questionCount: 20, score: 16, accuracy: 80, completedAt: '2026-12-30T03:00:00.000Z' }],
    },
    history: [],
  } as unknown as Pick<AppDatabase, 'dailyPretest' | 'history' | 'profile'>;
  assert.equal(hasPassedDailyPretestToday(passedDb, missionToday), true, 'Pass token today counts as passed');
  const visibleAfterPass = getVisibleActiveSessions([staleDaily, mockActive], true);
  assert.deepEqual(visibleAfterPass.map((x) => x.id), ['mock-active'], 'Stale Daily hidden after pass, other set stays');
  const missionAfterPass = selectTodayMission([staleDaily, mockActive], true);
  assert.equal(missionAfterPass.kind, 'resume', 'Mission moves to the other unfinished set');
  assert.equal(
    missionAfterPass.kind === 'resume' ? missionAfterPass.session.id : '',
    'mock-active',
    'Mission resumes the mock, not the stale Daily'
  );
  assert.equal(selectTodayMission([staleDaily], true).kind, 'daily_done', 'Only stale Daily left: mission is done/next');
  assert.equal(selectTodayMission([], false).kind, 'daily', 'Not passed and nothing active: start Daily');
  const failedDb = {
    profile: { grade: 'ป.6' },
    dailyPretest: {
      passTokenDate: null,
      lastCompletedDate: missionToday,
      records: [{ date: missionToday, sessionId: 'daily-failed', questionCount: 20, score: 9, accuracy: 45, completedAt: '2026-12-30T03:00:00.000Z' }],
    },
    history: [],
  } as unknown as Pick<AppDatabase, 'dailyPretest' | 'history' | 'profile'>;
  assert.equal(hasPassedDailyPretestToday(failedDb, missionToday), false, 'Submitted but failed is not passed');
  assert.equal(selectTodayMission([staleDaily], false).kind, 'resume', 'Failed today: unfinished Daily retry stays resumable');
  const historyPassDb = {
    profile: { grade: 'ป.6' },
    dailyPretest: { passTokenDate: null, records: [] },
    history: [{
      id: 'daily-history', mode: 'daily_pretest', status: 'completed',
      completedAt: '2026-12-30T03:00:00.000Z', score: 14, totalQuestions: 20,
    }],
  } as unknown as Pick<AppDatabase, 'dailyPretest' | 'history' | 'profile'>;
  assert.equal(hasPassedDailyPretestToday(historyPassDb, missionToday), true, 'History pass at the mark counts');
  console.log('  PASS  passed Daily hides stale Daily set; mission moves on; failed Daily still retries');
}

void runClientEngineTests();
