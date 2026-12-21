import {
  daysBetweenYmd,
  getBangkokDateKey,
  normalizeCalendarDateYmd,
  parseCalendarYmd,
} from './dateUtils.ts';
import type { GradeLevel } from '../types/exam.ts';

export const DEFAULT_P6_M1_EXAM_DATE = '2027-03-20';

const GRADE_ORDER: GradeLevel[] = ['P4', 'P5', 'P6'];

export function gradeLevelToThai(grade: GradeLevel): 'ป.4' | 'ป.5' | 'ป.6' {
  if (grade === 'P4') return 'ป.4';
  if (grade === 'P5') return 'ป.5';
  return 'ป.6';
}

export function normalizeStudentGradeLevel(raw: unknown, fallback: GradeLevel = 'P6'): GradeLevel {
  if (raw === 'P4' || raw === 'ป.4' || raw === '4' || raw === 4) return 'P4';
  if (raw === 'P5' || raw === 'ป.5' || raw === '5' || raw === 5) return 'P5';
  if (raw === 'P6' || raw === 'ป.6' || raw === '6' || raw === 6) return 'P6';
  return fallback;
}

/**
 * Thai academic year starts on May 1 (1 พ.ค.) in Asia/Bangkok timezone.
 * - Jan 1 .. Apr 30 of year Y => academic year (Y - 1)
 * - May 1 .. Dec 31 of year Y => academic year Y
 */
export function getBangkokAcademicYear(now: Date | string | number = new Date()): number {
  const ymd = getBangkokDateKey(now);
  const parsed = parseCalendarYmd(ymd);
  if (!parsed) return new Date().getFullYear();
  return parsed.month >= 5 ? parsed.year : parsed.year - 1;
}

/**
 * Returns the next May 1 promotion date (YYYY-MM-DD) after the given date in Asia/Bangkok.
 */
export function getNextMay1PromotionDate(now: Date | string | number = new Date()): string {
  const ymd = getBangkokDateKey(now);
  const parsed = parseCalendarYmd(ymd);
  if (!parsed) return '2027-05-01';
  const targetYear = parsed.month >= 5 ? parsed.year + 1 : parsed.year;
  return `${targetYear}-05-01`;
}

export interface EffectiveGradeResolution {
  storedGrade: GradeLevel;
  effectiveGrade: GradeLevel;
  storedAcademicYear: number;
  currentAcademicYear: number;
  promotedSteps: number;
  wasAutoPromoted: boolean;
  nextPromotionDate: string;
  thaiLabel: 'ป.4' | 'ป.5' | 'ป.6';
}

/**
 * Automatically promotes a student's grade on May 1 (1 พ.ค.) each Thai academic year:
 * P4 -> P5 -> P6 (capped at P6 for M.1 entrance prep).
 */
export function computeEffectiveGradeLevel(
  storedGradeRaw: unknown,
  storedAcademicYearRaw?: number | null,
  now: Date | string | number = new Date()
): EffectiveGradeResolution {
  const storedGrade = normalizeStudentGradeLevel(storedGradeRaw, 'P6');
  const currentAcademicYear = getBangkokAcademicYear(now);
  const storedAcademicYear =
    typeof storedAcademicYearRaw === 'number' &&
    Number.isFinite(storedAcademicYearRaw) &&
    storedAcademicYearRaw >= 2020 &&
    storedAcademicYearRaw <= 2100
      ? Math.floor(storedAcademicYearRaw)
      : currentAcademicYear;

  const yearDelta = Math.max(0, currentAcademicYear - storedAcademicYear);
  const baseIdx = GRADE_ORDER.indexOf(storedGrade);
  const effectiveIdx = Math.min(GRADE_ORDER.length - 1, baseIdx + yearDelta);
  const effectiveGrade = GRADE_ORDER[effectiveIdx];
  const promotedSteps = effectiveIdx - baseIdx;

  return {
    storedGrade,
    effectiveGrade,
    storedAcademicYear,
    currentAcademicYear,
    promotedSteps,
    wasAutoPromoted: promotedSteps > 0,
    nextPromotionDate: getNextMay1PromotionDate(now),
    thaiLabel: gradeLevelToThai(effectiveGrade),
  };
}

export interface M1ExamCountdownInfo {
  gradeLevel: GradeLevel;
  thaiGrade: 'ป.4' | 'ป.5' | 'ป.6';
  p6BaseExamDate: string;
  targetExamDate: string;
  cohortYearOffset: number;
  todayYmd: string;
  daysRemaining: number;
  weeksRemaining: number;
  phaseKey: 'FOUNDATION' | 'BUILD' | 'INTENSIVE' | 'FINAL_SPRINT' | 'EXAM_DAY';
  phaseLabelTh: string;
  recommendedDailyQuestions: number;
  recommendedWeeklyMocks: number;
  dailyPlanSummaryTh: string;
}

/**
 * Computes the student's target M.1 entrance exam date from the Admin-configurable P6 base date
 * (default 2027-03-20):
 * - P6: +0 years (e.g. 2027-03-20)
 * - P5: +1 year  (e.g. 2028-03-20)
 * - P4: +2 years (e.g. 2029-03-20)
 */
export function computeM1ExamCountdown(
  gradeLevelRaw: unknown,
  p6BaseExamDateRaw?: string | null,
  now: Date | string | number = new Date()
): M1ExamCountdownInfo {
  const gradeLevel = normalizeStudentGradeLevel(gradeLevelRaw, 'P6');
  const p6BaseExamDate = normalizeCalendarDateYmd(p6BaseExamDateRaw, DEFAULT_P6_M1_EXAM_DATE);
  const parsedBase = parseCalendarYmd(p6BaseExamDate) ?? { year: 2027, month: 3, day: 20 };

  const cohortYearOffset = gradeLevel === 'P4' ? 2 : gradeLevel === 'P5' ? 1 : 0;
  const targetYear = parsedBase.year + cohortYearOffset;
  const targetExamDate = `${String(targetYear).padStart(4, '0')}-${String(parsedBase.month).padStart(2, '0')}-${String(parsedBase.day).padStart(2, '0')}`;

  const todayYmd = getBangkokDateKey(now);
  const rawDays = daysBetweenYmd(todayYmd, targetExamDate);
  const daysRemaining = Math.max(0, rawDays);
  const weeksRemaining = Math.ceil(daysRemaining / 7);

  let phaseKey: M1ExamCountdownInfo['phaseKey'];
  let phaseLabelTh: string;
  let recommendedDailyQuestions: number;
  let recommendedWeeklyMocks: number;
  let dailyPlanSummaryTh: string;

  if (daysRemaining === 0) {
    phaseKey = 'EXAM_DAY';
    phaseLabelTh = 'วันสอบเข้า ม.1';
    recommendedDailyQuestions = 10;
    recommendedWeeklyMocks = 0;
    dailyPlanSummaryTh = 'ทบทวนสูตรสำคัญเบาๆ พักผ่อนให้เต็มที่ และตรวจเอกสารเข้าห้องสอบ';
  } else if (daysRemaining <= 30) {
    phaseKey = 'FINAL_SPRINT';
    phaseLabelTh = 'โค้งสุดท้าย 30 วัน';
    recommendedDailyQuestions = 40;
    recommendedWeeklyMocks = 3;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วัน: ทำ Daily Pretest 20 ข้อ + จำลองสอบจับเวลา 20 ข้อ + ทบทวนข้อผิดทุกวัน`;
  } else if (daysRemaining <= 90) {
    phaseKey = 'INTENSIVE';
    phaseLabelTh = 'ช่วงเข้มข้น 90 วัน';
    recommendedDailyQuestions = 30;
    recommendedWeeklyMocks = 2;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วัน: ทำ Daily Pretest 20 ข้อ + เจาะจุดอ่อน 10 ข้อต่อวัน และสอบจำลองสัปดาห์ละ 2 ชุด`;
  } else if (daysRemaining <= 270) {
    phaseKey = 'BUILD';
    phaseLabelTh = 'ช่วงสร้างความแม่นยำ';
    recommendedDailyQuestions = 25;
    recommendedWeeklyMocks = 1;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วัน: ทำ Daily Pretest 20 ข้อ + ฝึกบทที่ยังไม่แม่นวันละ 5–10 ข้อ พร้อมสอบรวมสัปดาห์ละ 1 ครั้ง`;
  } else {
    phaseKey = 'FOUNDATION';
    phaseLabelTh = 'ช่วงปูพื้นฐานระยะยาว';
    recommendedDailyQuestions = 20;
    recommendedWeeklyMocks = 1;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วัน: สะสมวินัยด้วย Daily Pretest วันละ 20 ข้อ เน้นเข้าใจหลักการทีละบทตามระดับชั้น ${gradeLevelToThai(gradeLevel)}`;
  }

  return {
    gradeLevel,
    thaiGrade: gradeLevelToThai(gradeLevel),
    p6BaseExamDate,
    targetExamDate,
    cohortYearOffset,
    todayYmd,
    daysRemaining,
    weeksRemaining,
    phaseKey,
    phaseLabelTh,
    recommendedDailyQuestions,
    recommendedWeeklyMocks,
    dailyPlanSummaryTh,
  };
}
