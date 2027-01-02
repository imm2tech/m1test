/**
 * Admin per-student analysis ("วิเคราะห์รายคน").
 *
 * Rule-based and transparent by design: every number below is computed
 * from the student's real Turso records (exam_history attempts,
 * student_states wrong book / Daily records, daily_assignments +
 * assignment_submissions, integrity_events, exam_sessions) plus the
 * same foundation/activity row the admin "วันนี้" panel already shows.
 * No external AI, no invented scores: when evidence is thin the result
 * says so and readiness is null instead of a guessed number.
 * Readiness is an estimate for planning only, never a pass guarantee.
 */
import type { DatabaseSync } from 'node:sqlite';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import { getTursoClient } from './tursoDb.ts';
import { adminListUsers } from './tursoAdminStore.ts';
import { getProtectedQuestionsByIds } from './secureQuestionStore.ts';
import { buildAdminTodayDashboardLive } from './todayDashboard.ts';
import type { TodayStudentRow } from './todayDashboard.ts';
import { foundationDailyTarget } from '../src/lib/foundationDailyTarget.ts';
import { assignmentTargetsStudent, parseAssignmentDueMs } from './adminCounters.ts';
import { getDailyPretestPolicy, requiredDailyPretestPassScore } from '../src/lib/pretestGradePolicy.ts';
import { buildP6DailyPlan } from '../src/lib/p6DailyPlan.ts';

export type AnalysisSubjectKey =
  | 'math'
  | 'science'
  | 'english'
  | 'thai'
  | 'social'
  | 'aptitude';

export const ANALYSIS_SUBJECTS: Array<{ key: AnalysisSubjectKey; labelTh: string }> = [
  { key: 'math', labelTh: 'คณิตศาสตร์' },
  { key: 'science', labelTh: 'วิทยาศาสตร์' },
  { key: 'english', labelTh: 'ภาษาอังกฤษ' },
  { key: 'thai', labelTh: 'ภาษาไทย' },
  { key: 'social', labelTh: 'สังคมศึกษา' },
  { key: 'aptitude', labelTh: 'ความถนัดและเหตุผล' },
];

const SUBJECT_LABEL: Record<AnalysisSubjectKey, string> = Object.fromEntries(
  ANALYSIS_SUBJECTS.map((s) => [s.key, s.labelTh])
) as Record<AnalysisSubjectKey, string>;

export interface AnalysisAttempt {
  questionId: string;
  subject: AnalysisSubjectKey | null;
  topic: string | null;
  isCorrect: boolean;
  counted: boolean;
  timeSpentSec: number;
  hintsUsed: number;
  completedAt: string;
}

export interface AnalysisSession {
  mode: string;
  title: string;
  score: number;
  totalQuestions: number;
  elapsedSec: number;
  completedAt: string;
  attempts: AnalysisAttempt[];
}

export interface AnalysisWrongEntry {
  questionId: string;
  subject: AnalysisSubjectKey | null;
  topic: string | null;
  wrongCount: number;
  repeatMistakeCount: number;
  mastered: boolean;
  nextReviewAt: string | null;
  entryReason: string | null;
}

export interface AnalysisDailyRecord {
  date: string;
  score: number;
  questionCount: number;
  completedAt: string;
}

export interface AnalysisHomework {
  id: string;
  title: string;
  subject: string;
  topic: string;
  dueAt: string;
  targetQuestions: number;
  submitted: boolean;
  passed: boolean | null;
  accuracyPct: number | null;
}

export interface StudentAnalysisInput {
  uid: string;
  displayName: string;
  username: string;
  gradeLevel: 'P4' | 'P5' | 'P6';
  sessions: AnalysisSession[];
  wrongBook: AnalysisWrongEntry[];
  dailyRecords: AnalysisDailyRecord[];
  dailyStreak: number;
  homework: AnalysisHomework[];
  foundation: Array<{
    subject: Extract<AnalysisSubjectKey, 'math' | 'science' | 'english'>;
    labelTh: string;
    todayUnits: number;
    todayTargetUnits?: number;
    permanentUnits: number;
    totalUnits: number;
  }>;
  today: {
    setsCompletedToday: number;
    setsInProgress: number;
    studySecToday: number;
    cancelledIntegrityToday: number;
    cancelledSupersededToday: number;
  };
  inProgressSets: number;
  cancelledSets30d: number;
  integrityEvents30d: number;
}

export interface SubjectAnalysis {
  subject: AnalysisSubjectKey;
  labelTh: string;
  attempted: number;
  correct: number;
  accuracyPct: number | null;
  avgTimeSec: number | null;
  recentAttempted: number;
  recentAccuracyPct: number | null;
  wrongBookOpen: number;
  evidence: 'sufficient' | 'thin' | 'none';
}

export interface TopicRecommendation {
  subject: AnalysisSubjectKey;
  subjectLabelTh: string;
  topic: string;
  attempted: number;
  correct: number;
  accuracyPct: number;
  wrongBookOpen: number;
  repeatMistakes: number;
  priority: number;
  reasonTh: string;
  practiceTh: string;
  questionsPerDay: number;
  minutesPerDay: number;
}

export interface VenueAdvice {
  venue: string;
  fit: 'เหมาะเป็นเป้าหมายหลัก' | 'ลองได้' | 'ยังไม่ควรเน้น' | 'หลักฐานไม่พอตัดสิน';
  reasonTh: string;
  keyDatesTh: string;
}

export interface HomeworkSuggestion {
  title: string;
  subject: AnalysisSubjectKey;
  subjectLabelTh: string;
  topic: string;
  targetQuestions: number;
  targetMinAccuracyPct: number;
  dueInDays: number;
  noteTh: string;
}

export interface StudentAnalysis {
  generatedAt: string;
  dateKey: string;
  student: {
    uid: string;
    displayName: string;
    username: string;
    gradeLevel: 'P4' | 'P5' | 'P6';
    gradeLabelTh: string;
  };
  facts: {
    completedSets: number;
    countedAttempts: number;
    overallAccuracyPct: number | null;
    recent30dAttempts: number;
    recent30dAccuracyPct: number | null;
    avgTimePerQuestionSec: number | null;
    hintsUsedTotal: number;
    dailyRecords14d: number;
    dailyPassDays14d: number;
    dailyStreak: number;
    foundationPermanent: string;
    foundationToday: string;
    homeworkPending: number;
    homeworkOverdue: number;
    homeworkSubmitted: number;
    wrongBookOpen: number;
    wrongBookDue: number;
    inProgressSets: number;
    cancelledSets30d: number;
    integrityEvents30d: number;
    setsCompletedToday: number;
    studyMinutesToday: number;
  };
  readiness: {
    score: number | null;
    levelTh: string;
    evidenceTh: string;
    reasonsTh: string[];
    disclaimerTh: string;
  };
  subjects: SubjectAnalysis[];
  focusTopics: TopicRecommendation[];
  insufficientTopics: Array<{ subjectLabelTh: string; topic: string; attempted: number }>;
  dailyPlanTh: string[];
  venues: VenueAdvice[];
  weeklyPlanTh: string[];
  adminAdviceTh: string[];
  homeworkSuggestions: HomeworkSuggestion[];
  unknownsTh: string[];
  methodTh: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function pct(correct: number, attempted: number): number | null {
  if (attempted <= 0) return null;
  return Math.round((correct / attempted) * 1000) / 10;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function bangkokDateOf(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return getBangkokDateKey(new Date(t));
}

function daysUntil(dateKey: string, targetYmd: string): number {
  const a = Date.parse(`${dateKey}T00:00:00+07:00`);
  const b = Date.parse(`${targetYmd}T00:00:00+07:00`);
  return Math.round((b - a) / DAY_MS);
}

function dailyPassThreshold(grade: 'P4' | 'P5' | 'P6', total: number): number {
  // Same rule as the live gate: sets shorter than the grade standard
  // (P4 12 / P5 18 / P6 20) are warm-up only and can never pass.
  return requiredDailyPretestPassScore(getDailyPretestPolicy(grade), total);
}

export function analyzeStudent(
  input: StudentAnalysisInput,
  now: Date = new Date()
): StudentAnalysis {
  const dateKey = getBangkokDateKey(now);
  const nowMs = now.getTime();
  const recentCutoff = nowMs - 30 * DAY_MS;

  const attempts = input.sessions.flatMap((s) => s.attempts).filter((a) => a.counted);
  const recentAttempts = attempts.filter((a) => Date.parse(a.completedAt) >= recentCutoff);
  const overallCorrect = attempts.filter((a) => a.isCorrect).length;
  const recentCorrect = recentAttempts.filter((a) => a.isCorrect).length;
  const timed = attempts.filter((a) => a.timeSpentSec > 0);
  const avgTime = timed.length
    ? round1(timed.reduce((sum, a) => sum + a.timeSpentSec, 0) / timed.length)
    : null;
  const hintsUsedTotal = attempts.reduce((sum, a) => sum + Math.max(0, a.hintsUsed || 0), 0);

  const openWrong = input.wrongBook.filter((w) => !w.mastered);
  const dueWrong = openWrong.filter(
    (w) => w.nextReviewAt && Date.parse(w.nextReviewAt) <= nowMs
  );

  const subjects: SubjectAnalysis[] = ANALYSIS_SUBJECTS.map(({ key, labelTh }) => {
    const list = attempts.filter((a) => a.subject === key);
    const recent = list.filter((a) => Date.parse(a.completedAt) >= recentCutoff);
    const correct = list.filter((a) => a.isCorrect).length;
    const recentCorrectCount = recent.filter((a) => a.isCorrect).length;
    const subjectTimed = list.filter((a) => a.timeSpentSec > 0);
    return {
      subject: key,
      labelTh,
      attempted: list.length,
      correct,
      accuracyPct: pct(correct, list.length),
      avgTimeSec: subjectTimed.length
        ? round1(subjectTimed.reduce((sum, a) => sum + a.timeSpentSec, 0) / subjectTimed.length)
        : null,
      recentAttempted: recent.length,
      recentAccuracyPct: pct(recentCorrectCount, recent.length),
      wrongBookOpen: openWrong.filter((w) => w.subject === key).length,
      evidence: list.length >= 15 ? 'sufficient' : list.length > 0 ? 'thin' : 'none',
    };
  });
  const subjectsWithEvidence = subjects.filter((s) => s.attempted >= 15);
  const subjectsTouched = subjects.filter((s) => s.attempted > 0);

  // Daily consistency over the last 14 Bangkok days.
  const dailyByDate = new Map<string, AnalysisDailyRecord[]>();
  for (const rec of input.dailyRecords) {
    if (!rec.date) continue;
    if (!dailyByDate.has(rec.date)) dailyByDate.set(rec.date, []);
    dailyByDate.get(rec.date)!.push(rec);
  }
  let dailyRecords14d = 0;
  let dailyPassDays14d = 0;
  for (let i = 0; i < 14; i += 1) {
    const key = getBangkokDateKey(new Date(nowMs - i * DAY_MS));
    const recs = dailyByDate.get(key) ?? [];
    if (recs.length === 0) continue;
    dailyRecords14d += 1;
    if (
      recs.some(
        (r) => r.questionCount > 0 && r.score >= dailyPassThreshold(input.gradeLevel, r.questionCount)
      )
    ) {
      dailyPassDays14d += 1;
    }
  }

  const foundationPermanentTotal = input.foundation.reduce((s, f) => s + f.permanentUnits, 0);
  const foundationTodayTotal = input.foundation.reduce((s, f) => s + f.todayUnits, 0);
  const foundationMax = input.foundation.reduce((s, f) => s + f.totalUnits, 0);
  const foundationTarget = foundationDailyTarget(input.gradeLevel);
  const foundationTodayTargetTotal = input.foundation.reduce(
    (sum, f) => sum + (f.todayTargetUnits ?? foundationTarget.perSubject),
    0
  ) || foundationTarget.total;

  const pendingHomework = input.homework.filter((h) => !h.submitted);
  // Due times are Bangkok wall-clock; the homework tab parses them
  // the same way, so overdue counts agree across panels.
  const overdueHomework = pendingHomework.filter((h) => {
    const dueMs = parseAssignmentDueMs(h.dueAt);
    return dueMs !== null && dueMs < nowMs;
  });

  // ---- Readiness (transparent weighted estimate, null when thin) ----
  const overallAccuracy = pct(overallCorrect, attempts.length);
  const recentAccuracy = pct(recentCorrect, recentAttempts.length);
  const accuracyForReadiness =
    recentAttempts.length >= 30 && recentAccuracy !== null ? recentAccuracy : overallAccuracy;
  let readinessScore: number | null = null;
  const readinessReasons: string[] = [];
  if (attempts.length >= 30 && subjectsTouched.length >= 4 && accuracyForReadiness !== null) {
    const weakest = subjectsWithEvidence.length
      ? Math.min(...subjectsWithEvidence.map((s) => s.accuracyPct ?? 0))
      : Math.min(...subjectsTouched.map((s) => s.accuracyPct ?? 0));
    const consistency = (dailyPassDays14d / 14) * 100;
    const foundationPct = foundationMax > 0 ? (foundationPermanentTotal / foundationMax) * 100 : 0;
    readinessScore = Math.round(
      accuracyForReadiness * 0.55 + weakest * 0.15 + consistency * 0.15 + foundationPct * 0.15
    );
    readinessReasons.push(
      `ความแม่นที่ใช้คำนวณ ${accuracyForReadiness}% จาก ${recentAttempts.length >= 30 ? `30 วันล่าสุด ${recentAttempts.length} ข้อ` : `ทั้งหมด ${attempts.length} ข้อ`} (น้ำหนัก 55%)`
    );
    readinessReasons.push(`วิชาอ่อนสุดที่มีหลักฐาน ${round1(weakest)}% (น้ำหนัก 15%)`);
    readinessReasons.push(
      `ผ่าน Daily ${dailyPassDays14d}/14 วันล่าสุด (น้ำหนัก 15%) และพื้นฐานถาวร ${foundationPermanentTotal}/${foundationMax} ด่าน (น้ำหนัก 15%)`
    );
  } else {
    readinessReasons.push(
      `หลักฐานยังไม่พอให้คะแนนความพร้อม: ทำข้อที่ตรวจนับได้ ${attempts.length} ข้อ (ต้องอย่างน้อย 30) ครอบคลุม ${subjectsTouched.length} วิชา (ต้องอย่างน้อย 4)`
    );
  }
  const readinessLevel =
    readinessScore === null
      ? 'ข้อมูลยังไม่พอประเมิน'
      : readinessScore >= 75
        ? 'พร้อมสอบระดับแข่งขัน'
        : readinessScore >= 60
          ? 'พร้อมสอบรอบทั่วไปและห้องเรียนพิเศษ'
          : readinessScore >= 45
            ? 'กำลังสร้างความพร้อม ต้องเร่งจุดอ่อน'
            : 'พื้นฐานยังไม่แน่น ต้องเสริมเร่งด่วน';

  // ---- Focus topics ----
  interface TopicAgg {
    subject: AnalysisSubjectKey;
    topic: string;
    attempted: number;
    correct: number;
    wrongBookOpen: number;
    repeatMistakes: number;
  }
  const topicMap = new Map<string, TopicAgg>();
  for (const a of attempts) {
    if (!a.subject || !a.topic) continue;
    const key = `${a.subject}::${a.topic}`;
    const agg =
      topicMap.get(key) ??
      ({ subject: a.subject, topic: a.topic, attempted: 0, correct: 0, wrongBookOpen: 0, repeatMistakes: 0 } as TopicAgg);
    agg.attempted += 1;
    if (a.isCorrect) agg.correct += 1;
    topicMap.set(key, agg);
  }
  for (const w of openWrong) {
    if (!w.subject || !w.topic) continue;
    const key = `${w.subject}::${w.topic}`;
    const agg =
      topicMap.get(key) ??
      ({ subject: w.subject, topic: w.topic, attempted: 0, correct: 0, wrongBookOpen: 0, repeatMistakes: 0 } as TopicAgg);
    agg.wrongBookOpen += 1;
    agg.repeatMistakes += Math.max(0, w.repeatMistakeCount || 0);
    topicMap.set(key, agg);
  }
  const isP6 = input.gradeLevel === 'P6';
  const baseQuestions = isP6 ? 15 : input.gradeLevel === 'P5' ? 12 : 10;
  const focusTopics: TopicRecommendation[] = [...topicMap.values()]
    .filter((t) => t.attempted >= 3)
    .map((t) => {
      const accuracy = pct(t.correct, t.attempted) ?? 0;
      const priority =
        (100 - accuracy) + Math.min(30, t.wrongBookOpen * 6) + Math.min(20, t.repeatMistakes * 4);
      return { ...t, accuracy, priority };
    })
    .filter((t) => t.accuracy < 80 || t.wrongBookOpen > 0)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 6)
    .map((t, idx) => ({
      subject: t.subject,
      subjectLabelTh: SUBJECT_LABEL[t.subject],
      topic: t.topic,
      attempted: t.attempted,
      correct: t.correct,
      accuracyPct: t.accuracy,
      wrongBookOpen: t.wrongBookOpen,
      repeatMistakes: t.repeatMistakes,
      priority: Math.round(t.priority),
      reasonTh: `ทำ ${t.attempted} ข้อ ถูก ${t.correct} ข้อ (${t.accuracy}%)${t.wrongBookOpen ? ` มีข้อผิดค้างในสมุด ${t.wrongBookOpen} ข้อ` : ''}${t.repeatMistakes ? ` ผิดซ้ำ ${t.repeatMistakes} ครั้ง` : ''}`,
      practiceTh:
        idx === 0
          ? 'เริ่มจากอ่านเฉลยข้อผิดเดิมทีละข้อ เขียนวิธีคิดของตัวเองก่อน แล้วทำชุดเฉพาะหัวข้อนี้แบบจับเวลาเบา ๆ ตรวจทันทีหลังจบชุด'
          : 'ทำชุดเฉพาะหัวข้อสั้น ๆ สลับกับทบทวนข้อผิดเดิมในสมุด เน้นข้อที่ผิดซ้ำก่อนข้อใหม่',
      // P6 load mirrors the live daily plan weak step (10 questions,
      // ~8 minutes) so this panel never prescribes more than the
      // plan the student sees; other grades keep their own load.
      questionsPerDay: isP6 ? (idx === 0 ? 10 : 8) : idx < 2 ? baseQuestions : Math.max(8, baseQuestions - 5),
      minutesPerDay: isP6 ? 8 : idx < 2 ? 15 : 10,
    }));
  const insufficientTopics = [...topicMap.values()]
    .filter((t) => t.attempted > 0 && t.attempted < 3)
    .sort((a, b) => a.attempted - b.attempted)
    .slice(0, 8)
    .map((t) => ({
      subjectLabelTh: SUBJECT_LABEL[t.subject],
      topic: t.topic,
      attempted: t.attempted,
    }));

  // ---- Daily plan ----
  const dailyPlanTh: string[] = [];
  if (isP6) {
    // Same builder as the student's own P6 daily plan
    // (src/lib/p6DailyPlan.ts): weekday Daily 20 -> weak 10 ->
    // one foundation stage of the weakest subject (~25 min);
    // weekend Daily -> one timed set -> weak 10. This panel must
    // never prescribe a heavier plan than the student sees.
    const foundationTodayBySubject: Partial<Record<'math' | 'science' | 'english', number>> = {};
    for (const f of input.foundation) foundationTodayBySubject[f.subject] = f.todayUnits;
    const p6Plan = buildP6DailyPlan({
      dateKey,
      dailyDone: false,
      weakQuestionsDone: 0,
      foundationTodayBySubject,
      timedDoneThisWeekend: false,
      subjectStats: subjects.map((s) => ({
        subject: s.subject,
        attempted: s.attempted,
        accuracy: s.accuracyPct ?? 0,
      })),
    });
    for (const step of p6Plan.steps) {
      const topicNote =
        step.key === 'weak' && focusTopics[0]
          ? ` หัวข้อแรก ${focusTopics[0].subjectLabelTh} · ${focusTopics[0].topic}`
          : '';
      dailyPlanTh.push(`${step.titleTh} — ${step.detailTh}${topicNote} (ประมาณ ${step.minutes} นาที)`);
    }
    dailyPlanTh.push(`รวมแผนหลักประมาณ ${p6Plan.totalMinutes} นาที ${p6Plan.noteTh.replace(/^แผนหลัก 25 นาที /, '')}`);
    dailyPlanTh.push(p6Plan.bonusNoteTh);
  } else {
    dailyPlanTh.push(
      `Daily Pretest ${input.gradeLevel === 'P4' ? 12 : 18} ข้อทุกวัน เน้นทำสม่ำเสมอมากกว่าทำเยอะในวันเดียว`
    );
    dailyPlanTh.push('พื้นฐานคิดสนุก 3 วิชา วันละวิชาละ 1 ด่านสั้น ๆ ให้ครบต่อเนื่อง');
    if (focusTopics[0]) {
      dailyPlanTh.push(
        `เสริมจุดอ่อน ${focusTopics[0].subjectLabelTh} · ${focusTopics[0].topic} วันละ ${focusTopics[0].questionsPerDay} ข้อ ประมาณ ${focusTopics[0].minutesPerDay} นาที แบบไม่กดดันเวลา`
      );
    }
    dailyPlanTh.push('รวมเวลาเรียนวันละประมาณ 25–35 นาที และหยุดเมื่อเริ่มล้า ไม่เร่งสนามสอบเข้า ม.1 ในชั้นนี้');
  }
  if (dueWrong.length > 0) {
    dailyPlanTh.push(`ทบทวนข้อผิดที่ครบกำหนดในสมุด ${dueWrong.length} ข้อก่อนเริ่มข้อใหม่`);
  }
  if (pendingHomework.length > 0) {
    dailyPlanTh.push(
      `การบ้านค้าง ${pendingHomework.length} ชิ้น${overdueHomework.length ? ` เกินกำหนด ${overdueHomework.length} ชิ้น` : ''} เคลียร์ชิ้นใกล้กำหนดส่งที่สุดก่อน`
    );
  }

  // ---- Venue advice (P6 only) ----
  const venues: VenueAdvice[] = [];
  const weeklyPlanTh: string[] = [];
  if (isP6) {
    const byKey = new Map(subjects.map((s) => [s.subject, s]));
    const acc = (k: AnalysisSubjectKey) => byKey.get(k)?.accuracyPct ?? null;
    const enough = (k: AnalysisSubjectKey) => (byKey.get(k)?.attempted ?? 0) >= 15;
    const math = acc('math');
    const science = acc('science');
    const english = acc('english');
    const giftedReady =
      enough('math') && enough('science') && (math ?? 0) >= 70 && (science ?? 0) >= 70;
    const epReady = enough('english') && (english ?? 0) >= 70;
    venues.push({
      venue: 'O-NET ป.6',
      fit: readinessScore === null ? 'หลักฐานไม่พอตัดสิน' : 'เหมาะเป็นเป้าหมายหลัก',
      reasonTh: `สอบทุกวิชาพื้นฐาน ใช้วัดความพร้อมรวมและเป็นฐานก่อนสนามเข้า ม.1 ความแม่นรวมปัจจุบัน ${overallAccuracy ?? 'ยังไม่มีข้อมูล'}%`,
      keyDatesTh: `ประกาศเลขที่นั่ง 8 ม.ค. 2570 (อีก ${daysUntil(dateKey, '2027-01-08')} วัน) สอบ 30 ม.ค. 2570 (อีก ${daysUntil(dateKey, '2027-01-30')} วัน)`,
    });
    venues.push({
      venue: 'ห้องเรียนพิเศษ Gifted (คณิต–วิทย์)',
      fit:
        !enough('math') || !enough('science')
          ? 'หลักฐานไม่พอตัดสิน'
          : giftedReady
            ? 'เหมาะเป็นเป้าหมายหลัก'
            : (math ?? 0) >= 55 && (science ?? 0) >= 55
              ? 'ลองได้'
              : 'ยังไม่ควรเน้น',
      reasonTh: `ดูคณิต ${math ?? 'ไม่มีข้อมูล'}% จาก ${byKey.get('math')?.attempted ?? 0} ข้อ และวิทย์ ${science ?? 'ไม่มีข้อมูล'}% จาก ${byKey.get('science')?.attempted ?? 0} ข้อ เกณฑ์แนะนำของระบบคือทั้งสองวิชาอย่างน้อย 70% จากอย่างน้อยวิชาละ 15 ข้อ`,
      keyDatesTh: `ปิดรับพรีเทส NTUN 22 ม.ค. 2570 สตรีวิทยา ๒ 27 ม.ค. 2570 สอบห้องเรียนพิเศษ 27 ก.พ. 2570 (อีก ${daysUntil(dateKey, '2027-02-27')} วัน)`,
    });
    venues.push({
      venue: 'ห้องเรียนพิเศษ EP (อังกฤษ)',
      fit: !enough('english') ? 'หลักฐานไม่พอตัดสิน' : epReady ? 'เหมาะเป็นเป้าหมายหลัก' : (english ?? 0) >= 55 ? 'ลองได้' : 'ยังไม่ควรเน้น',
      reasonTh: `ดูอังกฤษ ${english ?? 'ไม่มีข้อมูล'}% จาก ${byKey.get('english')?.attempted ?? 0} ข้อ เกณฑ์แนะนำของระบบคืออย่างน้อย 70% จากอย่างน้อย 15 ข้อ`,
      keyDatesTh: 'ปิดรับพรีเทส NTUN 22 ม.ค. 2570 สตรีวิทยา ๒ 27 ม.ค. 2570 สอบห้องเรียนพิเศษ 27 ก.พ. 2570',
    });
    venues.push({
      venue: 'วัตถุประสงค์พิเศษ',
      fit: readinessScore === null ? 'หลักฐานไม่พอตัดสิน' : readinessScore >= 55 ? 'ลองได้' : 'ยังไม่ควรเน้น',
      reasonTh: 'เป็นอีกช่องทางก่อนรอบทั่วไป ควรเลือกโรงเรียนที่เงื่อนไขตรงจริงและไม่ชนแผนหลัก',
      keyDatesTh: `สอบ 6 มี.ค. 2570 (อีก ${daysUntil(dateKey, '2027-03-06')} วัน)`,
    });
    venues.push({
      venue: 'รอบทั่วไป',
      fit: 'เหมาะเป็นเป้าหมายหลัก',
      reasonTh: 'แผนหลักที่ต้องรักษาไว้เสมอ ใช้คะแนนสอบล้วน เก็บทุกวิชาให้สมดุลและลดข้อผิดซ้ำ',
      keyDatesTh: `สอบ 27 มี.ค. 2570 (อีก ${daysUntil(dateKey, '2027-03-27')} วัน)`,
    });
    weeklyPlanTh.push(
      `สัปดาห์นี้ถึง 8 ม.ค.: เช็กเลขที่นั่ง O-NET และสมัครพรีเทส NTUN ก่อนปิดรับ 22 ม.ค. สตรีวิทยา ๒ ก่อน 27 ม.ค. โดยผู้ปกครองเป็นผู้สมัครและชำระเอง`
    );
    weeklyPlanTh.push('ก่อนสอบ O-NET 30 ม.ค.: วันธรรมดา Daily 20 ข้อ แก้จุดอ่อน 10 ข้อ พื้นฐานคิดสนุก 1 ด่านวิชาอ่อนสุด สุดสัปดาห์เพิ่มชุดจับเวลา 1 ชุดแทนด่านพื้นฐาน');
    weeklyPlanTh.push('หลัง O-NET ถึง 27 ก.พ.: เน้นวิชาของห้องเรียนพิเศษที่เลือกจริง เพิ่มข้อระดับยากและจับเวลาเข้มขึ้น');
    weeklyPlanTh.push('1–6 มี.ค.: ทบทวนข้อผิดซ้ำและชุดจำลองสั้น ไม่เรียนหัวข้อใหม่หนักก่อนสอบวัตถุประสงค์พิเศษ');
    weeklyPlanTh.push('หลัง 6 มี.ค. ถึง 27 มี.ค.: โค้งสุดท้ายรอบทั่วไป ชุดรวมครบวิชา แก้ข้อผิดซ้ำ และพักให้พอใน 2 วันก่อนสอบ');
  } else {
    weeklyPlanTh.push('สัปดาห์นี้: Daily ให้ครบทุกวันและพื้นฐานคิดสนุกวันละ 1 ด่านต่อวิชา');
    weeklyPlanTh.push('สัปดาห์ถัดไป: ทบทวนข้อผิดครบกำหนดและเสริมจุดอ่อนอันดับ 1 แบบสั้น ๆ');
    weeklyPlanTh.push('เป้าหมายชั้นนี้คือพื้นฐานแน่นและความสม่ำเสมอ ไม่เร่งสนามสอบเข้า ม.1');
  }

  // ---- Admin / parent advice + homework suggestions ----
  const adminAdviceTh: string[] = [];
  if (input.today.setsInProgress > 0 || input.inProgressSets > 0) {
    adminAdviceTh.push(
      `มีชุดค้าง ${Math.max(input.today.setsInProgress, input.inProgressSets)} ชุด ให้เด็กทำต่อชุดเดิมให้จบก่อนเริ่มชุดใหม่`
    );
  }
  if (input.cancelledSets30d > 0) {
    adminAdviceTh.push(
      `ชุดยกเลิก 30 วันล่าสุด ${input.cancelledSets30d} ชุด เหตุการณ์กันทุจริต ${input.integrityEvents30d} ครั้ง ดูเหตุผลรายชุดในแผงวันนี้ก่อนตัดสิน ไม่สรุปว่าเด็กทุจริตจากจำนวนอย่างเดียว`
    );
  }
  if (dailyPassDays14d < 7) {
    adminAdviceTh.push(`ผ่าน Daily เพียง ${dailyPassDays14d}/14 วันล่าสุด จัดเวลาเรียนประจำวันให้ชัดและสั้นพอทำได้จริง`);
  } else {
    adminAdviceTh.push(`ผ่าน Daily ${dailyPassDays14d}/14 วันล่าสุด ความสม่ำเสมอดี รักษาจังหวะเดิม`);
  }
  if (foundationMax > 0 && foundationPermanentTotal >= foundationMax) {
    adminAdviceTh.push('พื้นฐานคิดสนุกปลดล็อกถาวรครบแล้ว ใช้เป็นทบทวนสั้น ๆ ไม่ต้องบังคับเก็บด่านซ้ำหนัก');
  }
  const foundationBelowTarget = input.foundation.filter(
    (f) => f.todayUnits < (f.todayTargetUnits ?? foundationTarget.perSubject)
  );
  if (foundationBelowTarget.length > 0) {
    adminAdviceTh.push(
      `${foundationTarget.noteTh} วันนี้ยังขาด ${foundationBelowTarget.map((f) => `${f.labelTh} ${f.todayUnits}/${f.todayTargetUnits ?? foundationTarget.perSubject}`).join(' · ')}` +
        (input.today.setsCompletedToday > 0
          ? ` เด็กทำชุดอื่นเสร็จวันนี้แล้ว ${input.today.setsCompletedToday} ชุด จึงไม่ควรตีความว่าไม่ได้เรียน ชุดอื่นไม่นับเป็นด่านพื้นฐาน`
          : '')
    );
  } else if (input.foundation.length > 0) {
    adminAdviceTh.push(`พื้นฐานวันนี้ครบ${foundationTarget.labelTh}แล้ว ${foundationTodayTotal}/${foundationTodayTargetTotal} ด่าน ไม่ต้องบังคับทำเพิ่ม`);
  }
  const foundationHomework: HomeworkSuggestion[] = foundationBelowTarget.slice(0, 3).map((f) => ({
    title: `พื้นฐานคิดสนุก ${f.labelTh} 1 ด่าน`.slice(0, 140),
    subject: f.subject,
    subjectLabelTh: f.labelTh,
    topic: 'ด่านพื้นฐานถัดไป',
    targetQuestions: 10,
    targetMinAccuracyPct: 70,
    dueInDays: 1,
    noteTh: `${foundationTarget.noteTh} วันนี้ฝึก ${f.todayUnits}/${f.todayTargetUnits ?? foundationTarget.perSubject} ด่าน มอบเฉพาะเมื่อแอดมินกดยืนยัน`,
  }));
  // At most 3 suggestions in total (foundation + focus combined).
  // These are suggestions only: nothing here creates an assignment;
  // an admin must press assign and confirm each one.
  const homeworkSuggestions: HomeworkSuggestion[] = [...foundationHomework, ...focusTopics.slice(0, 3).map((t) => ({
    title: `เสริมจุดอ่อน ${t.subjectLabelTh} · ${t.topic}`.slice(0, 140),
    subject: t.subject,
    subjectLabelTh: t.subjectLabelTh,
    topic: t.topic.slice(0, 100),
    targetQuestions: Math.min(30, Math.max(10, t.questionsPerDay)),
    targetMinAccuracyPct: 70,
    dueInDays: 2,
    noteTh: `จากผลวิเคราะห์รายคน: ${t.reasonTh} ทำแล้วอ่านเฉลยข้อที่ผิดทุกข้อ มอบเฉพาะเมื่อแอดมินกดยืนยัน`,
  }))].slice(0, 3);
  if (homeworkSuggestions.length === 0) {
    adminAdviceTh.push('ยังไม่มีหัวข้ออ่อนที่มีหลักฐานพอสำหรับมอบการบ้านเฉพาะจุด ให้เก็บหลักฐานจาก Daily และชุดรวมก่อน');
  }

  const unknownsTh: string[] = [];
  for (const s of subjects) {
    if (s.evidence === 'none') unknownsTh.push(`ยังไม่มีข้อที่ตรวจนับได้ในวิชา${s.labelTh}`);
    else if (s.evidence === 'thin') {
      unknownsTh.push(`วิชา${s.labelTh}มีเพียง ${s.attempted} ข้อ ยังสรุปความพร้อมรายวิชาไม่ได้`);
    }
  }
  if (insufficientTopics.length > 0) {
    unknownsTh.push(
      `หัวข้อที่ทำน้อยกว่า 3 ข้อ ${insufficientTopics.length} หัวข้อ ไม่จัดเป็นจุดอ่อนจนกว่าจะมีหลักฐานเพิ่ม`
    );
  }
  if (input.sessions.length === 0) unknownsTh.push('ยังไม่มีประวัติชุดสอบที่ทำเสร็จใน Turso');
  unknownsTh.push('คะแนนความพร้อมเป็นค่าประเมินจากข้อในระบบเท่านั้น ไม่ใช่คะแนนสอบจริงและไม่รับประกันผลสอบ');

  return {
    generatedAt: now.toISOString(),
    dateKey,
    student: {
      uid: input.uid,
      displayName: input.displayName,
      username: input.username,
      gradeLevel: input.gradeLevel,
      gradeLabelTh: input.gradeLevel === 'P4' ? 'ป.4' : input.gradeLevel === 'P5' ? 'ป.5' : 'ป.6',
    },
    facts: {
      completedSets: input.sessions.length,
      countedAttempts: attempts.length,
      overallAccuracyPct: overallAccuracy,
      recent30dAttempts: recentAttempts.length,
      recent30dAccuracyPct: recentAccuracy,
      avgTimePerQuestionSec: avgTime,
      hintsUsedTotal,
      dailyRecords14d,
      dailyPassDays14d,
      dailyStreak: input.dailyStreak,
      foundationPermanent: `${foundationPermanentTotal}/${foundationMax} ด่าน`,
      foundationToday: `${foundationTodayTotal}/${foundationTodayTargetTotal} ด่าน${foundationTarget.labelTh} (ปลดล็อกถาวรรวม ${foundationMax} ด่าน ไม่ต้องทำครบทุกวัน)`,
      homeworkPending: pendingHomework.length,
      homeworkOverdue: overdueHomework.length,
      homeworkSubmitted: input.homework.filter((h) => h.submitted).length,
      wrongBookOpen: openWrong.length,
      wrongBookDue: dueWrong.length,
      inProgressSets: input.inProgressSets,
      cancelledSets30d: input.cancelledSets30d,
      integrityEvents30d: input.integrityEvents30d,
      setsCompletedToday: input.today.setsCompletedToday,
      studyMinutesToday: Math.round(input.today.studySecToday / 60),
    },
    readiness: {
      score: readinessScore,
      levelTh: readinessLevel,
      evidenceTh: `${attempts.length} ข้อที่ตรวจนับได้ · ${subjectsTouched.length}/6 วิชา · ชุดเสร็จ ${input.sessions.length} ชุด`,
      reasonsTh: readinessReasons,
      disclaimerTh: 'Readiness เป็นค่าประเมินเพื่อวางแผนเท่านั้น ไม่รับประกันผลสอบ',
    },
    subjects,
    focusTopics,
    insufficientTopics,
    dailyPlanTh,
    venues,
    weeklyPlanTh,
    adminAdviceTh,
    homeworkSuggestions,
    unknownsTh,
    methodTh:
      'วิเคราะห์ด้วยกฎโปร่งใสจากข้อมูลจริงใน Turso ไม่ใช้ AI ภายนอก หัวข้ออ่อนต้องทำอย่างน้อย 3 ข้อ วิชาต้องมีอย่างน้อย 15 ข้อจึงสรุปความพร้อมรายวิชา',
  };
}

function safeParse(raw: unknown): unknown {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function inferSubject(questionId: string): AnalysisSubjectKey | null {
  const upper = questionId.toUpperCase();
  if (/(^|[-_])(MATH|MTH|MAT)([-_]|$)/.test(upper)) return 'math';
  if (/(^|[-_])(SCI|SCIENCE)([-_]|$)/.test(upper)) return 'science';
  if (/(^|[-_])(ENG|ENGLISH)([-_]|$)/.test(upper)) return 'english';
  if (/(^|[-_])(THAI|THA)([-_]|$)/.test(upper)) return 'thai';
  if (/(^|[-_])(SOC|SOCIAL)([-_]|$)/.test(upper)) return 'social';
  if (/(^|[-_])(APT|APTITUDE|IQ)([-_]|$)/.test(upper)) return 'aptitude';
  return null;
}

/**
 * Live loader: visible student only (hidden/test/admin accounts are not
 * analysable from this panel), real Turso records, question metadata
 * from the protected bank by id (subject/topic only, never answers).
 */
export async function buildStudentAnalysisLive(
  db: DatabaseSync,
  uid: string,
  now: Date = new Date()
): Promise<StudentAnalysis | null> {
  const { users } = await adminListUsers();
  const user = users.find((u) => u.id === uid);
  if (!user || user.role !== 'STUDENT' || user.adminHidden) return null;
  const gradeLevel = (user.gradeLevel ?? 'P6') as 'P4' | 'P5' | 'P6';

  const today = await buildAdminTodayDashboardLive(db, now);
  const todayRow: TodayStudentRow | undefined = today.students.find((s) => s.uid === uid);
  if (!todayRow) return null;

  const client = getTursoClient();
  const since30d = new Date(now.getTime() - 30 * DAY_MS).toISOString();

  const hist = await client.execute({
    sql: `SELECT session_id, mode, title, subject_filter, score, total_questions,
                 elapsed_sec, completed_at, session_json
          FROM exam_history WHERE uid = ?
          ORDER BY completed_at DESC LIMIT 200`,
    args: [uid],
  });
  const rawSessions = (hist.rows as unknown as Array<Record<string, unknown>>).map((r) => ({
    row: r,
    session: asRecord(safeParse(r.session_json)),
  }));

  const stateRes = await client.execute({
    sql: 'SELECT wrong_book_json, daily_pretest_json FROM student_states WHERE uid = ?',
    args: [uid],
  });
  const stateRow = (stateRes.rows as unknown as Array<Record<string, unknown>>)[0] ?? {};
  const wrongBookRaw = asRecord(safeParse(stateRow.wrong_book_json));
  const dailyState = asRecord(safeParse(stateRow.daily_pretest_json));

  const questionIds = new Set<string>();
  for (const { session } of rawSessions) {
    const ids = Array.isArray(session.questionIds) ? session.questionIds : [];
    for (const id of ids) if (typeof id === 'string') questionIds.add(id);
  }
  for (const id of Object.keys(wrongBookRaw)) questionIds.add(id);
  const questionMap = getProtectedQuestionsByIds(db, [...questionIds].slice(0, 3000));

  const sessions: AnalysisSession[] = rawSessions.map(({ row, session }) => {
    const completedAt = String(row.completed_at || session.completedAt || '');
    const ids = Array.isArray(session.questionIds)
      ? (session.questionIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    const attemptsMap = asRecord(session.attempts);
    const attempts: AnalysisAttempt[] = ids.map((questionId) => {
      const att = asRecord(attemptsMap[questionId]);
      const q = questionMap.get(questionId);
      const answered =
        (att.selectedIndex !== null && att.selectedIndex !== undefined) ||
        (typeof att.textAnswer === 'string' && att.textAnswer.trim().length > 0) ||
        Boolean(att.isUnknown);
      const withdrawn = asRecord(att.withdrawn);
      return {
        questionId,
        subject: (q?.subject as AnalysisSubjectKey | undefined) ?? inferSubject(questionId),
        topic: q ? q.subtopic || q.topic || null : null,
        isCorrect: att.isCorrect === true,
        counted: answered && withdrawn.effectiveRule !== 'exclude_from_total',
        timeSpentSec: Math.max(0, Number(att.timeSpentSec) || 0),
        hintsUsed: Math.max(0, Number(att.hintsUsedCount) || 0),
        completedAt,
      };
    });
    return {
      mode: String(row.mode || session.mode || ''),
      title: String(row.title || session.title || ''),
      score: Number(row.score ?? session.score) || 0,
      totalQuestions: Number(row.total_questions ?? session.totalQuestions) || 0,
      elapsedSec: Number(row.elapsed_sec ?? session.elapsedSec) || 0,
      completedAt,
      attempts,
    };
  });

  const wrongBook: AnalysisWrongEntry[] = Object.entries(wrongBookRaw).map(([questionId, raw]) => {
    const entry = asRecord(raw);
    const q = questionMap.get(questionId);
    return {
      questionId,
      subject: (q?.subject as AnalysisSubjectKey | undefined) ?? inferSubject(questionId),
      topic: q ? q.subtopic || q.topic || null : null,
      wrongCount: Number(entry.wrongCount) || 0,
      repeatMistakeCount: Number(entry.repeatMistakeCount) || 0,
      mastered: entry.mastered === true,
      nextReviewAt: typeof entry.nextReviewAt === 'string' ? entry.nextReviewAt : null,
      entryReason: typeof entry.entryReason === 'string' ? entry.entryReason : null,
    };
  });

  const dailyRecords: AnalysisDailyRecord[] = (
    Array.isArray(dailyState.records) ? dailyState.records : []
  ).map((raw) => {
    const rec = asRecord(raw);
    return {
      date: String(rec.date || bangkokDateOf(String(rec.completedAt || ''))),
      score: Number(rec.score) || 0,
      questionCount: Number(rec.questionCount) || 0,
      completedAt: String(rec.completedAt || ''),
    };
  });

  let homework: AnalysisHomework[] = [];
  try {
    const assignments = await client.execute(
      `SELECT id, title, subject, topic, due_at, target_questions,
              target_student_ids_json, target_grade_levels_json, target_grade_level
       FROM daily_assignments WHERE active = 1 ORDER BY created_at DESC LIMIT 500`
    );
    const submissions = await client.execute({
      sql: `SELECT assignment_id, passed, accuracy_pct FROM assignment_submissions
            WHERE student_id = ?`,
      args: [uid],
    });
    const subByAssignment = new Map(
      (submissions.rows as unknown as Array<Record<string, unknown>>).map((r) => [
        String(r.assignment_id),
        r,
      ])
    );
    homework = (assignments.rows as unknown as Array<Record<string, unknown>>)
      .filter((r) => {
        // Same targeting rule as the homework tab counters, so
        // pending/overdue/submitted here match that panel exactly.
        const ids = safeParse(r.target_student_ids_json);
        const grades = safeParse(r.target_grade_levels_json);
        return assignmentTargetsStudent(
          {
            id: String(r.id),
            active: true,
            dueAt: String(r.due_at || ''),
            targetStudentIds: Array.isArray(ids)
              ? ids.filter((x): x is string => typeof x === 'string')
              : [],
            targetGradeLevels: Array.isArray(grades)
              ? grades.filter((x): x is string => typeof x === 'string')
              : [],
            targetGradeLevel: String(r.target_grade_level || 'ALL'),
          },
          uid,
          gradeLevel
        );
      })
      .map((r) => {
        const sub = subByAssignment.get(String(r.id));
        return {
          id: String(r.id),
          title: String(r.title || ''),
          subject: String(r.subject || ''),
          topic: String(r.topic || ''),
          dueAt: String(r.due_at || ''),
          targetQuestions: Number(r.target_questions) || 0,
          submitted: Boolean(sub),
          passed: sub ? Number(sub.passed) === 1 : null,
          accuracyPct: sub ? Number(sub.accuracy_pct) || 0 : null,
        };
      });
  } catch {
    homework = [];
  }

  let inProgressSets = todayRow.activity.setsInProgress;
  let cancelledSets30d = 0;
  let integrityEvents30d = 0;
  try {
    const examSessions = await client.execute({
      sql: `SELECT status, updated_at FROM exam_sessions WHERE owner_user_id = ?`,
      args: [uid],
    });
    const rows = examSessions.rows as unknown as Array<Record<string, unknown>>;
    inProgressSets = Math.max(
      inProgressSets,
      rows.filter((r) => String(r.status) === 'in_progress').length
    );
    cancelledSets30d = rows.filter(
      (r) => String(r.status) === 'cancelled' && String(r.updated_at || '') >= since30d
    ).length;
  } catch {
    // Local today row still supplies in-progress count.
  }
  try {
    const events = await client.execute({
      sql: `SELECT COUNT(*) AS cnt FROM integrity_events
            WHERE uid = ? AND created_at >= ?`,
      args: [uid, since30d],
    });
    integrityEvents30d =
      Number((events.rows as unknown as Array<Record<string, unknown>>)[0]?.cnt) || 0;
  } catch {
    integrityEvents30d = 0;
  }

  return analyzeStudent(
    {
      uid,
      displayName: user.displayName || todayRow.displayName,
      username: user.username,
      gradeLevel,
      sessions,
      wrongBook,
      dailyRecords,
      dailyStreak: Math.max(0, Number(dailyState.currentStreak) || todayRow.daily.streak || 0),
      homework,
      foundation: todayRow.foundation,
      today: {
        setsCompletedToday: todayRow.activity.setsCompletedToday,
        setsInProgress: todayRow.activity.setsInProgress,
        studySecToday: todayRow.activity.studySecToday,
        cancelledIntegrityToday: todayRow.activity.cancelledToday.filter(
          (c) => c.kind === 'integrity'
        ).length,
        cancelledSupersededToday: todayRow.activity.cancelledToday.filter(
          (c) => c.kind !== 'integrity'
        ).length,
      },
      inProgressSets,
      cancelledSets30d,
      integrityEvents30d,
    },
    now
  );
}
