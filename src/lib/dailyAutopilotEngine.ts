import {
  AppDatabase,
  ExamModeType,
  GradeLevel,
  SUBJECT_MAP,
  SubjectKey,
  normalizeGradeLevel,
} from '../types/exam';
import { getBangkokDateKey } from './dateUtils';
import { computePerformanceAnalytics } from './storageEngine';
import { buildSmartRevisionPlan } from './smartRevisionEngine';
import { hasPassedDailyPretestToday } from './dailyMission';

export interface AutopilotStep {
  id: 'daily_pretest' | 'smart_revision' | 'main_mission';
  stepNumber: 1 | 2 | 3;
  titleTh: string;
  subtitleTh: string;
  estimatedMinutes: number;
  completed: boolean;
  actionType: 'daily_pretest' | 'targeted_drill' | 'configured_exam';
  questionIds?: string[];
  examConfig?: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    gradeLevel?: GradeLevel | 'all';
    examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
    targetPassPct?: number;
    targetBlueprintLabel?: string;
    subjectQuotas?: Partial<Record<SubjectKey, number>>;
    subjectWeights?: Partial<Record<SubjectKey, number>>;
  };
}

export interface DailyAutopilotPlan {
  dateKey: string;
  dayNameTh: string;
  isWeekend: boolean;
  steps: AutopilotStep[];
  completedCount: number;
  totalSteps: number;
  allCompleted: boolean;
  nextStep: AutopilotStep | null;
  totalRemainingMinutes: number;
}

const THAI_DAY_NAMES = [
  'วันอาทิตย์',
  'วันจันทร์',
  'วันอังคาร',
  'วันพุธ',
  'วันพฤหัสบดี',
  'วันศุกร์',
  'วันเสาร์',
];

const WEEKDAY_ROTATION: SubjectKey[] = ['math', 'science', 'english', 'thai', 'social'];

function getBangkokDayOfWeek(now = new Date()): number {
  const bkk = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return bkk.getUTCDay(); // 0=Sun .. 6=Sat
}

/**
 * Computes a zero-setup 3-step Daily Autopilot Routine for the student
 * using real today's history, Daily Pretest status, weak topics, and day-of-week.
 */
export function buildDailyAutopilotPlan(db: AppDatabase, now = new Date()): DailyAutopilotPlan {
  const dateKey = getBangkokDateKey(now);
  const dow = getBangkokDayOfWeek(now);
  const isWeekend = dow === 0 || dow === 6;
  const dayNameTh = THAI_DAY_NAMES[dow] ?? 'วันนี้';
  const studentGrade = normalizeGradeLevel(db.profile.grade);

  const todaySessions = db.history.filter(
    (s) => s.status === 'completed' && getBangkokDateKey(new Date(s.completedAt ?? s.startedAt)) === dateKey
  );

  // Step 1: Daily Pretest — the card labels a completed step
  // "ผ่านแล้ววันนี้", so merely submitting a failed set must NOT
  // complete it. Only a score reaching today's grade pass mark counts.
  const pretestDone = hasPassedDailyPretestToday(db, dateKey);

  // Step 2: Smart Revision (10-question automated weak-point drill)
  const revisionPlan = buildSmartRevisionPlan(db, 10);
  const revisionDone = todaySessions.some(
    (s) => s.mode === 'weak_point' || s.mode === 'wrong_book' || s.mode === 'adaptive'
  );

  // Step 3: Main Mission — Weekend = Half/Full Mock Arena; Weekday = Weakest subject (or day rotation)
  const analytics = computePerformanceAnalytics(db);
  const attemptedSubjects = analytics.subjectStats
    .filter((s) => s.attempted > 0)
    .sort((a, b) => a.accuracy - b.accuracy);
  const weakestSubject: SubjectKey =
    attemptedSubjects[0]?.subject ?? WEEKDAY_ROTATION[(dow + 6) % WEEKDAY_ROTATION.length];

  const mainDone = todaySessions.some(
    (s) =>
      s.mode === 'full_mock' ||
      s.mode === 'exam' ||
      s.mode === 'practice' ||
      s.mode === 'speed' ||
      s.totalQuestions >= 15
  );

  const step1: AutopilotStep = {
    id: 'daily_pretest',
    stepNumber: 1,
    titleTh: 'ด่าน 1 · วอร์มอัพ Daily Pretest ประจำวัน',
    subtitleTh: 'เช็กความพร้อมทุกวิชา 1 รอบและรักษา Streak ต่อเนื่องอัตโนมัติ',
    estimatedMinutes: 6,
    completed: pretestDone,
    actionType: 'daily_pretest',
  };

  const step2: AutopilotStep = {
    id: 'smart_revision',
    stepNumber: 2,
    titleTh: `ด่าน 2 · ทบทวนจุดอ่อนอัตโนมัติ (${revisionPlan.questionIds.length} ข้อ)`,
    subtitleTh: revisionPlan.summaryTh,
    estimatedMinutes: revisionPlan.estimatedMinutes,
    completed: revisionDone,
    actionType: 'targeted_drill',
    questionIds: revisionPlan.questionIds,
  };

  const step3: AutopilotStep = isWeekend
    ? {
        id: 'main_mission',
        stepNumber: 3,
        titleTh: 'ด่าน 3 · จำลองสนามสอบ 5 วิชา (ชุดย่อ 50 ข้อ)',
        subtitleTh: `${dayNameTh}: ฝึกจับเวลาสนามจริง 5 วิชาครบสัดส่วนเพื่อวัดโอกาสสอบติด`,
        estimatedMinutes: 60,
        completed: mainDone,
        actionType: 'configured_exam',
        examConfig: {
          mode: 'full_mock',
          subject: 'all',
          subjects: ['math', 'science', 'english', 'thai', 'social'],
          gradeLevel: studentGrade,
          examTrack: 'general',
          count: 50,
          timeLimitSec: 60 * 60,
          perQuestionTargetSec: 72,
          title: `Autopilot สุดสัปดาห์ · จำลองสนามสอบ 5 วิชา (50 ข้อ)`,
          targetPassPct: 70,
          targetBlueprintLabel: 'จำลองสนามสอบรอบทั่วไป 5 วิชา · เกณฑ์ 70%',
          subjectQuotas: { math: 13, science: 12, english: 10, thai: 8, social: 7 },
          subjectWeights: { math: 25, science: 25, english: 20, thai: 15, social: 15 },
        },
      }
    : {
        id: 'main_mission',
        stepNumber: 3,
        titleTh: `ด่าน 3 · เจาะลึกวิชา${SUBJECT_MAP[weakestSubject].nameTh} (15 ข้อ)`,
        subtitleTh:
          attemptedSubjects.length > 0
            ? `ระบบเลือกวิชาที่ความแม่นยำต่ำสุด (${attemptedSubjects[0].accuracy}%) เพื่อดึงคะแนนขึ้นอัตโนมัติ`
            : `${dayNameTh}: ฝึกเก็บคะแนนวิชาหลักตามตารางอัตโนมัติ`,
        estimatedMinutes: 15,
        completed: mainDone,
        actionType: 'configured_exam',
        examConfig: {
          mode: 'practice',
          subject: weakestSubject,
          gradeLevel: studentGrade,
          examTrack: 'all',
          count: 15,
          timeLimitSec: null,
          perQuestionTargetSec: SUBJECT_MAP[weakestSubject].targetSeconds,
          title: `Autopilot ประจำวัน · เจาะลึก${SUBJECT_MAP[weakestSubject].nameTh} (15 ข้อ)`,
        },
      };

  const steps = [step1, step2, step3];
  const completedCount = steps.filter((s) => s.completed).length;
  const nextStep = steps.find((s) => !s.completed) ?? null;
  const totalRemainingMinutes = steps
    .filter((s) => !s.completed)
    .reduce((sum, s) => sum + s.estimatedMinutes, 0);

  return {
    dateKey,
    dayNameTh,
    isWeekend,
    steps,
    completedCount,
    totalSteps: steps.length,
    allCompleted: completedCount === steps.length,
    nextStep,
    totalRemainingMinutes,
  };
}
