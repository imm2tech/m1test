import assert from 'node:assert/strict';
import type { AppDatabase, ExamSession, Question } from '../src/types/exam';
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
import { buildReadinessCoachSummary } from '../src/lib/readinessCoachEngine';
import {
  formatDetailedExplanation,
  formatGrade1Explanation,
  formatStepByStepExplanation,
  parseHintSteps,
} from '../src/lib/explanationFormatter';
import { translateStepToThai } from '../src/lib/stepTranslator';
import { tokenizeMathFractions } from '../src/components/MathText';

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

function runClientEngineTests(): void {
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

  // 7. Explanation formatter (pipe-delimited hints, zero duplicate prefixes, clean math reading) & MathText fraction tokenizer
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
  const hintItems = parseHintSteps(fracInput.hint);
  assert.equal(hintItems.length, 3, 'Pipe-delimited hints must split into 3 clean items');
  assert.ok(hintItems.every((h) => !h.includes('ขั้นที่') && !h.includes('|')));

  const stepRes = formatStepByStepExplanation(fracInput);
  assert.equal(stepRes.guideSteps.length, 3);
  assert.equal(stepRes.steps.length, 3, 'Should split into 3 crisp calculation steps');
  assert.ok(stepRes.steps.every((s) => !s.body.includes('|') && !s.body.startsWith('ขั้นที่')));
  assert.equal(stepRes.steps[0].translation.labelTh, 'อ่านเป็นคำพูด');
  assert.ok(stepRes.steps[0].translation.plainThai.includes('เศษ 5 ส่วน 8'));
  assert.ok(!stepRes.steps[0].translation.plainThai.includes('แปลสมการและตัวเลขเป็นคำพูด:'));

  const detailRes = formatDetailedExplanation(fracInput);
  assert.equal(detailRes.coreConceptItems.length, 3);
  assert.ok(detailRes.coreConceptItems.every((c) => !c.includes('|') && !c.startsWith('ขั้นที่')));

  const grade1Res = formatGrade1Explanation(fracInput);
  assert.equal(grade1Res.guideNotes.length, 3);
  assert.ok(grade1Res.easySteps.every((s) => !s.text.includes('|') && !s.text.includes('ขั้นที่ 1:')));

  const redundantThai = translateStepToThai({
    stepText: 'ขั้นที่ 1: แปลงตัวเลขให้ตรงกันก่อนแล้วค่อยคิดต่อ',
    stepIndex: 0,
    subject: 'math',
  });
  assert.equal(redundantThai.isRedundant, true, 'Plain Thai step with no symbols/English/glossary should be flagged redundant');
  assert.ok(!redundantThai.plainThai.includes('ขั้นที่ 1:'));

  const tokens = tokenizeMathFractions('5/8 − 1/4 + 2 3/4 · วันที่ 12/05/2026 · ข้อ 1/10 · ม.1/2 · 5/0');
  const fracTokens = tokens.filter((t) => t.kind === 'fraction');
  assert.equal(fracTokens.length, 3, 'Only genuine math fractions/mixed numbers should tokenize as stacked fractions');
  assert.equal(fracTokens[0].raw, '5/8');
  assert.equal(fracTokens[1].raw, '1/4');
  assert.equal(fracTokens[2].whole, '2');
  assert.equal(fracTokens[2].numerator, '3');
  assert.equal(fracTokens[2].denominator, '4');
  console.log('  PASS  explanationFormatter & MathText eliminate duplicate step prefixes and tokenize stacked fractions safely');
}

runClientEngineTests();
