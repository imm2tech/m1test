/**
 * Guards for per-student analysis + homework creation rules:
 * - readiness is null (never a guessed 0) when evidence is thin
 *   (<30 counted attempts or <4 subjects touched), with an explicit
 *   "ข้อมูลยังไม่พอ" label and the no-guarantee disclaimer.
 * - homework suggestions are capped at 3 in total and are only
 *   suggestions: an admin must press assign and confirm each one.
 * - the P6 plan shown in analysis is the same plan the student
 *   sees (buildP6DailyPlan): weekday ~25 min, weekend one timed set.
 * - autopilot homework defaults OFF in every seed path, and the
 *   old seeded-on row is corrected without touching assignments.
 * รัน: npx tsx scripts/studentAnalysisGuardTests.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeStudent } from '../server/studentAnalysis.ts';
import type { StudentAnalysisInput } from '../server/studentAnalysis.ts';
import { buildP6DailyPlan } from '../src/lib/p6DailyPlan.ts';
import { assignmentTargetsStudent } from '../server/adminCounters.ts';

type Subject = 'math' | 'science' | 'english' | 'thai' | 'social' | 'aptitude';

function attempts(subject: Subject, topic: string, total: number, correct: number, at: string) {
  return Array.from({ length: total }, (_, i) => ({
    questionId: `${subject}-${topic}-${i}`,
    subject,
    topic,
    isCorrect: i < correct,
    counted: true,
    timeSpentSec: 60,
    hintsUsed: 0,
    completedAt: at,
  }));
}

function input(over: Partial<StudentAnalysisInput>): StudentAnalysisInput {
  return {
    uid: 'test-student',
    displayName: 'เด็กทดสอบ',
    username: 'teststudent',
    gradeLevel: 'P6',
    sessions: [],
    wrongBook: [],
    dailyRecords: [],
    dailyStreak: 0,
    homework: [],
    foundation: [
      { subject: 'math', labelTh: 'คณิตศาสตร์', todayUnits: 0, permanentUnits: 2, totalUnits: 8 },
      { subject: 'english', labelTh: 'ภาษาอังกฤษ', todayUnits: 0, permanentUnits: 2, totalUnits: 8 },
      { subject: 'science', labelTh: 'วิทยาศาสตร์', todayUnits: 0, permanentUnits: 2, totalUnits: 8 },
    ],
    today: {
      setsCompletedToday: 0,
      setsInProgress: 0,
      studySecToday: 0,
      cancelledIntegrityToday: 0,
      cancelledSupersededToday: 0,
    },
    inProgressSets: 0,
    cancelledSets30d: 0,
    integrityEvents30d: 0,
    ...over,
  };
}

function session(list: ReturnType<typeof attempts>) {
  return [
    {
      mode: 'daily',
      title: 'ชุดทดสอบ',
      score: list.filter((a) => a.isCorrect).length,
      totalQuestions: list.length,
      elapsedSec: list.length * 60,
      completedAt: list[0]?.completedAt ?? '2027-01-03T05:00:00.000Z',
      attempts: list,
    },
  ];
}

// Monday 2027-01-04 12:00 Bangkok.
const monday = new Date('2027-01-04T05:00:00.000Z');
// Sunday 2027-01-03 12:00 Bangkok.
const sunday = new Date('2027-01-03T05:00:00.000Z');
const at = '2027-01-02T05:00:00.000Z';

// --- readiness null when thin: <30 attempts ---
{
  const r = analyzeStudent(
    input({ sessions: session([...attempts('math', 'เศษส่วน', 6, 3, at), ...attempts('english', 'grammar', 4, 2, at)]) }),
    monday
  );
  assert.equal(r.readiness.score, null, 'thin evidence must be null, not 0');
  assert.match(r.readiness.levelTh, /ข้อมูลยังไม่พอ/);
  assert.match(r.readiness.disclaimerTh, /ไม่รับประกันผลสอบ/);
  assert.match(r.readiness.reasonsTh.join(' '), /หลักฐานยังไม่พอ/);
}

// --- readiness null when <4 subjects even with >=30 attempts ---
{
  const r = analyzeStudent(
    input({
      sessions: session([
        ...attempts('math', 'เศษส่วน', 15, 12, at),
        ...attempts('science', 'แรง', 15, 12, at),
        ...attempts('english', 'grammar', 15, 12, at),
      ]),
    }),
    monday
  );
  assert.equal(r.readiness.score, null, '3 subjects is not enough for readiness');
  assert.match(r.readiness.levelTh, /ข้อมูลยังไม่พอ/);
}

// --- readiness scored only with >=30 attempts across >=4 subjects ---
const richAttempts = [
  ...attempts('math', 'เศษส่วน', 12, 5, at),
  ...attempts('science', 'แรงและพลังงาน', 12, 6, at),
  ...attempts('english', 'grammar', 12, 7, at),
  ...attempts('thai', 'อ่านจับใจความ', 12, 9, at),
  ...attempts('social', 'ประวัติศาสตร์', 12, 10, at),
  ...attempts('aptitude', 'อนุกรม', 12, 8, at),
];
{
  const r = analyzeStudent(input({ sessions: session(richAttempts) }), monday);
  assert.equal(typeof r.readiness.score, 'number');
  assert.ok((r.readiness.score ?? -1) >= 0 && (r.readiness.score ?? 101) <= 100);
  assert.match(r.readiness.disclaimerTh, /ไม่รับประกันผลสอบ/);
}

// --- homework suggestions capped at 3 total, admin-confirm only ---
{
  // 3 foundation subjects below target + >=3 weak focus topics used
  // to leak 6 suggestions.
  const r = analyzeStudent(input({ sessions: session(richAttempts) }), monday);
  assert.ok(r.focusTopics.length >= 3, 'fixture must produce weak topics');
  assert.equal(r.homeworkSuggestions.length, 3, 'suggestions must cap at 3 total');
  for (const h of r.homeworkSuggestions) {
    assert.match(h.noteTh, /แอดมินกดยืนยัน/, 'every suggestion needs admin confirmation');
  }
}

// --- P6 weekday plan matches the student-facing builder (~25 min) ---
{
  const r = analyzeStudent(input({ sessions: session(richAttempts) }), monday);
  const planText = r.dailyPlanTh.join('\n');
  const expected = buildP6DailyPlan({
    dateKey: '2027-01-04',
    dailyDone: false,
    weakQuestionsDone: 0,
    foundationTodayBySubject: { math: 0, english: 0, science: 0 },
    timedDoneThisWeekend: false,
    subjectStats: r.subjects.map((s) => ({
      subject: s.subject,
      attempted: s.attempted,
      accuracy: s.accuracyPct ?? 0,
    })),
  });
  assert.equal(expected.weekend, false);
  assert.equal(expected.totalMinutes, 25);
  for (const step of expected.steps) {
    assert.ok(planText.includes(step.titleTh), `analysis plan missing step: ${step.titleTh}`);
  }
  assert.match(planText, /รวมแผนหลักประมาณ 25 นาที/);
  assert.doesNotMatch(planText, /45–60/);
  assert.doesNotMatch([...r.dailyPlanTh, ...r.weeklyPlanTh].join('\n'), /สัปดาห์ละ 2 ชุด/);
  // Weak-topic load in the same panel matches the plan weak step.
  assert.equal(r.focusTopics[0].questionsPerDay, 10);
  assert.equal(r.focusTopics[0].minutesPerDay, 8);
}

// --- P6 weekend plan: one timed set, no foundation stage ---
{
  const r = analyzeStudent(input({ sessions: session(richAttempts) }), sunday);
  const planText = r.dailyPlanTh.join('\n');
  assert.match(planText, /ชุดจับเวลา 1 ชุด/);
  assert.match(planText, /รวมแผนหลักประมาณ 45 นาที/);
  assert.doesNotMatch(planText, /พื้นฐานคิดสนุก 1 ด่าน/);
}

// --- one targeting rule (adminCounters) for analysis + counters ---
{
  const named = {
    id: 'hw1',
    active: true,
    dueAt: '2027-01-05T21:00',
    targetStudentIds: ['mali'],
    targetGradeLevels: ['P4'],
    targetGradeLevel: 'P4',
  };
  assert.equal(assignmentTargetsStudent(named, 'mali', 'P6'), true, 'named student wins');
  assert.equal(assignmentTargetsStudent(named, 'mung', 'P4'), false, 'named list excludes others');
}

// --- autopilot defaults OFF in every seed path (source guard) ---
{
  const src = readFileSync(new URL('../server/learningSuiteRoutes.ts', import.meta.url), 'utf8');
  assert.match(src, /enabled INTEGER NOT NULL DEFAULT 0/, 'table default must be 0');
  assert.match(src, /VALUES \(1, 0, '\[\]', 10, 70, 45, 1, 'system', \?\)/, 'seed row must be 0');
  assert.doesNotMatch(src, /VALUES \(1, 1,/, 'old seeded-on row must be gone');
  assert.match(src, /enabled: false,\s*\n\s*targetGradeLevels: \[\],/, 'missing-row fallback must be off');
  assert.match(
    src,
    /WHERE id = 1 AND enabled = 1 AND updated_by = 'system'/,
    'old seeded-on row must be corrected, admin-enabled rows kept'
  );
  // GET handlers may call ensureTodayAutoHomework only behind the
  // enabled guard inside it; with the default off it creates nothing.
  assert.match(src, /if \(!cfg\.enabled\) \{\s*\n\s*return \{ dateKey, assignmentId, generated: false \};/);
  // Turning autopilot off must never delete assigned homework.
  assert.doesNotMatch(src, /DELETE FROM daily_assignments/);
}

console.log('studentAnalysisGuardTests: PASS');
