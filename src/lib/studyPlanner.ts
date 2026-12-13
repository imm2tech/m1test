import { AppDatabase, StudyPhaseKey, StudyPlanState } from '../types/exam';
import {
  computeDetailedAdaptiveProfile,
  daysBetweenDates,
  getDueReviewEntries,
  getLocalDateKey,
} from './adaptiveEngine';
import { addDaysToYmd, getBangkokDateKey, normalizeCalendarDateYmd } from './dateUtils';
import { summarizeSessionAttempts } from './reportMetrics';

export interface StudyPhaseDefinition {
  key: StudyPhaseKey;
  titleTh: string;
  subtitle: string;
  startDay: number;
  endDay: number;
  recommendedMode: 'exam' | 'practice' | 'weak_point' | 'wrong_book' | 'adaptive';
  focusDescription: string;
}

export interface StudyPlanOverview {
  totalPlanDays: number;
  currentDay: number;
  daysRemaining: number;
  progressPercent: number;
  activePhase: StudyPhaseDefinition;
  phases: Array<StudyPhaseDefinition & { status: 'completed' | 'current' | 'upcoming' }>;
  todayRecommendedQuestions: number;
  workloadAdjustmentReason: string;
  todayCompletedQuestions: number;
  dueReviewCount: number;
  dailyChecklist: Array<{
    id: string;
    label: string;
    detail: string;
    done: boolean;
    actionType: 'daily_pretest' | 'spaced_review' | 'adaptive_drill' | 'mock_exam';
    questionCount: number;
  }>;
}

export function createDefaultStudyPlan(todayYmd: string = getLocalDateKey()): StudyPlanState {
  const safeToday = normalizeCalendarDateYmd(todayYmd);
  const examDate = addDaysToYmd(safeToday, 90);
  return {
    startDate: safeToday,
    examDate,
    baseDailyQuestions: 20,
    autoAdjustWorkload: true,
    completedMilestones: [],
  };
}

export function buildStudyPlanOverview(
  db: AppDatabase,
  todayYmd: string = getLocalDateKey()
): StudyPlanOverview {
  const plan = db.studyPlan;
  const safeToday = normalizeCalendarDateYmd(todayYmd);
  const safeStartDate = normalizeCalendarDateYmd(plan.startDate, safeToday);
  const safeExamDate = normalizeCalendarDateYmd(plan.examDate, addDaysToYmd(safeToday, 90));
  const totalPlanDays = Math.max(7, daysBetweenDates(safeStartDate, safeExamDate));
  const rawElapsed = daysBetweenDates(safeStartDate, safeToday) + 1;
  const currentDay = Math.max(1, Math.min(totalPlanDays, rawElapsed));
  const daysRemaining = Math.max(0, daysBetweenDates(safeToday, safeExamDate));
  const progressPercent = Math.min(100, Math.round((currentDay / totalPlanDays) * 100));

  // Scale 6 phases proportionally to totalPlanDays (exact 90-day anchors when totalPlanDays === 90)
  const scale = (d90: number) => Math.max(1, Math.round((d90 / 90) * totalPlanDays));
  const d1 = Math.min(totalPlanDays, scale(5));
  const d2 = Math.min(totalPlanDays, Math.max(d1 + 1, scale(30)));
  const d3 = Math.min(totalPlanDays, Math.max(d2 + 1, scale(55)));
  const d4 = Math.min(totalPlanDays, Math.max(d3 + 1, scale(72)));
  const d5 = Math.min(totalPlanDays, Math.max(d4 + 1, scale(82)));

  const rawPhases: StudyPhaseDefinition[] = [
    {
      key: 'diagnostic',
      titleTh: 'ระยะที่ 1: ประเมินพื้นฐาน 6 วิชา (Diagnostic)',
      subtitle: `วันที่ 1–${d1}`,
      startDay: 1,
      endDay: d1,
      recommendedMode: 'exam',
      focusDescription: 'ทำข้อสอบวัดระดับครบ 6 วิชา (คณิต วิทย์ อังกฤษ ไทย สังคม ความถนัด) เพื่อค้นหาจุดแข็งและจุดอ่อนจริง',
    },
    {
      key: 'foundation',
      titleTh: 'ระยะที่ 2: ซ่อมแซมพื้นฐาน (Foundation Repair)',
      subtitle: `วันที่ ${d1 + 1}–${d2}`,
      startDay: d1 + 1,
      endDay: d2,
      recommendedMode: 'practice',
      focusDescription: 'เก็บระดับ BASIC และ NORMAL ให้แม่นยำ ≥ 80% พร้อมทบทวนสูตรและแนวคิดหลัก',
    },
    {
      key: 'advanced',
      titleTh: 'ระยะที่ 3: ยกระดับโจทย์แข่งขัน (Advanced Practice)',
      subtitle: `วันที่ ${d2 + 1}–${d3}`,
      startDay: d2 + 1,
      endDay: d3,
      recommendedMode: 'adaptive',
      focusDescription: 'ฝึกโจทย์ระดับ ADVANCED และ HARD พร้อมวิเคราะห์ความถนัดและเหตุผลเชิงลึก',
    },
    {
      key: 'mock_exams',
      titleTh: 'ระยะที่ 4: จำลองสนามสอบจริง (Mock Exams)',
      subtitle: `วันที่ ${d3 + 1}–${d4}`,
      startDay: d3 + 1,
      endDay: d4,
      recommendedMode: 'exam',
      focusDescription: 'ฝึกสอบจับเวลาจริงชุด 50–100 ข้อ เพื่อคุมจังหวะเวลาและความอึดในห้องสอบ',
    },
    {
      key: 'weak_recovery',
      titleTh: 'ระยะที่ 5: เก็บตกจุดอ่อนและข้อผิดซ้ำ (Weak-Point Recovery)',
      subtitle: `วันที่ ${d4 + 1}–${d5}`,
      startDay: d4 + 1,
      endDay: d5,
      recommendedMode: 'wrong_book',
      focusDescription: 'เคลียร์สมุดข้อที่ผิดแบบ Spaced Repetition (1/3/7/14/30 วัน) และปิดจุดอ่อนทุกบท',
    },
    {
      key: 'final_prep',
      titleTh: 'ระยะที่ 6: โค้งสุดท้ายก่อนสอบ (Final Preparation)',
      subtitle: `วันที่ ${d5 + 1}–${totalPlanDays}`,
      startDay: d5 + 1,
      endDay: totalPlanDays,
      recommendedMode: 'adaptive',
      focusDescription: 'ทบทวนสรุปสูตร ข้อควรระวัง และทำชุดสั้นรักษาความเฉียบคมโดยไม่หักโหม',
    },
  ];

  const phases = rawPhases.map((p) => ({
    ...p,
    status: (currentDay > p.endDay
      ? 'completed'
      : currentDay >= p.startDay && currentDay <= p.endDay
        ? 'current'
        : 'upcoming') as 'completed' | 'current' | 'upcoming',
  }));

  const activePhase = phases.find((p) => p.status === 'current') ?? phases[phases.length - 1];

  // Calculate today's completed questions using Asia/Bangkok calendar day & actual attempted questions
  // (0-answer submitted sessions contribute 0, never totalQuestions)
  const todayCompletedQuestions = db.history
    .filter((h) => {
      if (h.status !== 'completed') return false;
      const ts = h.completedAt ?? h.updatedAt;
      return Boolean(ts) && getBangkokDateKey(ts) === safeToday;
    })
    .reduce((sum, h) => sum + summarizeSessionAttempts(h).attemptedCount, 0);

  const dueReviewCount = getDueReviewEntries(db.wrongBook).length;
  const adaptive = computeDetailedAdaptiveProfile(db);
  const weakCount = adaptive.topicPriorities.filter((t) => t.attempted > 0 && t.accuracy < 65).length;

  // Auto-adjust daily workload deterministically
  let todayRecommendedQuestions = Math.max(6, Math.min(60, plan.baseDailyQuestions));
  let workloadAdjustmentReason = 'ใช้ภาระงานมาตรฐานตามที่ตั้งค่าไว้';

  if (plan.autoAdjustWorkload) {
    if (activePhase.key === 'final_prep') {
      todayRecommendedQuestions = Math.max(6, Math.round(plan.baseDailyQuestions * 0.75));
      workloadAdjustmentReason = 'ช่วงโค้งสุดท้าย (Final Prep): ลดปริมาณข้อลง 25% เพื่อป้องกันความล้าและเน้นความแม่นยำ';
    } else if (daysRemaining <= 21 && (dueReviewCount >= 10 || weakCount >= 4)) {
      todayRecommendedQuestions = Math.min(50, Math.round(plan.baseDailyQuestions * 1.35));
      workloadAdjustmentReason = `เหลือ ${daysRemaining} วัน และมีจุดอ่อน/ข้อรอทบทวน ${dueReviewCount + weakCount} รายการ: ปรับเพิ่มภาระงาน +35%`;
    } else if (dueReviewCount >= 8) {
      todayRecommendedQuestions = Math.min(45, plan.baseDailyQuestions + Math.min(10, Math.ceil(dueReviewCount / 2)));
      workloadAdjustmentReason = `มีข้อสอบครบกำหนดทบทวน Spaced Repetition ${dueReviewCount} ข้อ: ปรับเพิ่มโควตาวันนี้`;
    } else if (db.dailyPretest.currentStreak >= 7 && weakCount === 0 && db.history.length >= 5) {
      todayRecommendedQuestions = Math.max(12, plan.baseDailyQuestions);
      workloadAdjustmentReason = `วินัยต่อเนื่อง ${db.dailyPretest.currentStreak} วันและไม่มีจุดอ่อนวิกฤต: คงปริมาณฝึกที่สมดุล`;
    }
  }

  const dailyPretestDoneToday = db.dailyPretest.lastCompletedDate === todayYmd;
  const adaptiveBlockSize = Math.max(
    6,
    Math.min(30, todayRecommendedQuestions - db.dailyPretest.defaultCount)
  );

  const dailyChecklist: StudyPlanOverview['dailyChecklist'] = [
    {
      id: 'task-daily-pretest',
      label: `Daily Pretest ประจำวัน (${db.dailyPretest.defaultCount} ข้อ)`,
      detail: dailyPretestDoneToday
        ? 'ทำครบแล้ววันนี้ · รักษา Streak สำเร็จ'
        : 'อุ่นเครื่องครบ 6 วิชา (คณิต วิทย์ อังกฤษ ไทย สังคม ความถนัด)',
      done: dailyPretestDoneToday,
      actionType: 'daily_pretest',
      questionCount: db.dailyPretest.defaultCount,
    },
    {
      id: 'task-spaced-review',
      label: `ทบทวนข้อที่เคยผิดตามรอบ Spaced Repetition (${dueReviewCount} ข้อ)`,
      detail:
        dueReviewCount > 0
          ? 'มีข้อสอบครบกำหนดทบทวนรอบ 1/3/7/14/30 วันแล้ว'
          : 'ไม่มีข้อสอบค้างครบกำหนดวันนี้',
      done: dueReviewCount === 0,
      actionType: 'spaced_review',
      questionCount: Math.max(1, Math.min(20, dueReviewCount)),
    },
    {
      id: 'task-adaptive-phase',
      label:
        activePhase.key === 'mock_exams'
          ? `จำลองสอบจับเวลา (${Math.max(25, adaptiveBlockSize)} ข้อ)`
          : `ชุดฝึกปรับระดับตามแผน ${activePhase.titleTh.split(':')[0]} (${adaptiveBlockSize} ข้อ)`,
      detail: activePhase.focusDescription,
      done: todayCompletedQuestions >= todayRecommendedQuestions,
      actionType: activePhase.key === 'mock_exams' ? 'mock_exam' : 'adaptive_drill',
      questionCount: activePhase.key === 'mock_exams' ? Math.max(25, adaptiveBlockSize) : adaptiveBlockSize,
    },
  ];

  return {
    totalPlanDays,
    currentDay,
    daysRemaining,
    progressPercent,
    activePhase,
    phases,
    todayRecommendedQuestions,
    workloadAdjustmentReason,
    todayCompletedQuestions,
    dueReviewCount,
    dailyChecklist,
  };
}
