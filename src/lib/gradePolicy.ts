import {
  daysBetweenYmd,
  getBangkokDateKey,
  normalizeCalendarDateYmd,
  parseCalendarYmd,
} from './dateUtils.ts';
import type { GradeLevel } from '../types/exam.ts';
import { getDailyPretestPolicy } from './pretestGradePolicy.ts';

/**
 * สอบเข้า ม.1 รอบห้องเรียนทั่วไป สพฐ. ปีการศึกษา 2570 สอบวันเสาร์ที่ 27 มี.ค. 2570
 * (เดิมระบบตั้ง 2027-03-20 ซึ่งไม่ตรงรอบจริง แก้ตามปฏิทินที่ผู้ใช้ให้ 26 ธ.ค. 2569)
 * แอดมินแก้วันได้ใน Admin Center (settings.m1ExamDateP6)
 */
export const DEFAULT_P6_M1_EXAM_DATE = '2027-03-27';

/**
 * สอบเข้า ม.1 รอบห้องเรียนพิเศษ (Gifted/SMTE/EP) สพฐ. ปีการศึกษา 2570
 * สอบวันเสาร์ที่ 27 ก.พ. 2570 แอดมินแก้วันได้ (settings.m1SpecialExamDateP6)
 */
export const DEFAULT_P6_M1_SPECIAL_EXAM_DATE = '2027-02-27';

/**
 * O-NET ป.6 ปีการศึกษา 2569 สอบวันเสาร์ที่ 30 ม.ค. 2570 (2027-01-30)
 * 4 วิชา: คณิตศาสตร์ ภาษาไทย วิทยาศาสตร์ ภาษาอังกฤษ
 * ที่มา: ปฏิทิน สทศ. (สรุปโดย krukengblog/thisbook)
 * แอดมินแก้วันได้ใน Admin Center (settings.onetExamDateP6) หาก สทศ. ประกาศเปลี่ยน
 */
export const DEFAULT_P6_ONET_EXAM_DATE = '2027-01-30';

export const ONET_P6_SUBJECTS_TH = [
  'คณิตศาสตร์',
  'ภาษาไทย',
  'วิทยาศาสตร์',
  'ภาษาอังกฤษ',
] as const;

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
 * (default 2027-03-27 รอบห้องเรียนทั่วไป):
 * - P6: +0 years (e.g. 2027-03-27)
 * - P5: +1 year  (e.g. 2028-03-27)
 * - P4: +2 years (e.g. 2029-03-27)
 */
export function computeM1ExamCountdown(
  gradeLevelRaw: unknown,
  p6BaseExamDateRaw?: string | null,
  now: Date | string | number = new Date()
): M1ExamCountdownInfo {
  const gradeLevel = normalizeStudentGradeLevel(gradeLevelRaw, 'P6');
  const p6BaseExamDate = normalizeCalendarDateYmd(p6BaseExamDateRaw, DEFAULT_P6_M1_EXAM_DATE);
  const parsedBase = parseCalendarYmd(p6BaseExamDate) ?? { year: 2027, month: 3, day: 27 };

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

export interface OnetCountdownInfo {
  gradeLevel: GradeLevel;
  thaiGrade: 'ป.4' | 'ป.5' | 'ป.6';
  p6BaseExamDate: string;
  targetExamDate: string;
  cohortYearOffset: number;
  todayYmd: string;
  daysRemaining: number;
  weeksRemaining: number;
  /** UPCOMING = ยังไม่ถึงวันสอบ, EXAM_DAY = วันนี้วันสอบ, PASSED = สอบไปแล้ว */
  examStatus: 'UPCOMING' | 'EXAM_DAY' | 'PASSED';
  phaseKey: 'FOUNDATION' | 'BUILD' | 'INTENSIVE' | 'FINAL_SPRINT' | 'EXAM_DAY' | 'PASSED';
  phaseLabelTh: string;
  /**
   * โควตาต่อวันหากดูสนาม O-NET อย่างเดียว — ห้ามบวกกับโควตาสอบเข้า ม.1
   * แผนรวมสองสนามที่เพดานเท่าเดิมอยู่ใน computeDualTrackDailyPlan
   */
  recommendedDailyQuestions: number;
  recommendedWeeklyMocks: number;
  dailyPlanSummaryTh: string;
  subjectsTh: readonly string[];
}

/**
 * Computes the student's target O-NET ป.6 exam date from the Admin-configurable P6 base date
 * (default 2027-01-30, ปฏิทิน สทศ. ปีการศึกษา 2569) แบบเดียวกับ computeM1ExamCountdown:
 * - P6: +0 years (e.g. 2027-01-30)
 * - P5: +1 year  (e.g. 2028-01-30)
 * - P4: +2 years (e.g. 2029-01-30)
 */
export function computeOnetCountdown(
  gradeLevelRaw: unknown,
  p6BaseExamDateRaw?: string | null,
  now: Date | string | number = new Date()
): OnetCountdownInfo {
  const gradeLevel = normalizeStudentGradeLevel(gradeLevelRaw, 'P6');
  const p6BaseExamDate = normalizeCalendarDateYmd(p6BaseExamDateRaw, DEFAULT_P6_ONET_EXAM_DATE);
  const parsedBase = parseCalendarYmd(p6BaseExamDate) ?? { year: 2027, month: 1, day: 30 };

  const cohortYearOffset = gradeLevel === 'P4' ? 2 : gradeLevel === 'P5' ? 1 : 0;
  const targetYear = parsedBase.year + cohortYearOffset;
  const targetExamDate = `${String(targetYear).padStart(4, '0')}-${String(parsedBase.month).padStart(2, '0')}-${String(parsedBase.day).padStart(2, '0')}`;

  const todayYmd = getBangkokDateKey(now);
  const rawDays = daysBetweenYmd(todayYmd, targetExamDate);
  const daysRemaining = Math.max(0, rawDays);
  const weeksRemaining = Math.ceil(daysRemaining / 7);
  const examStatus: OnetCountdownInfo['examStatus'] =
    rawDays < 0 ? 'PASSED' : rawDays === 0 ? 'EXAM_DAY' : 'UPCOMING';

  let phaseKey: OnetCountdownInfo['phaseKey'];
  let phaseLabelTh: string;
  let recommendedDailyQuestions: number;
  let recommendedWeeklyMocks: number;
  let dailyPlanSummaryTh: string;

  if (examStatus === 'PASSED') {
    phaseKey = 'PASSED';
    phaseLabelTh = 'สอบ O-NET แล้ว';
    recommendedDailyQuestions = 0;
    recommendedWeeklyMocks = 0;
    dailyPlanSummaryTh = 'ผ่านสนาม O-NET แล้ว โฟกัสสอบเข้า ม.1 เต็มรูปแบบตามแผนสองสนาม';
  } else if (examStatus === 'EXAM_DAY') {
    phaseKey = 'EXAM_DAY';
    phaseLabelTh = 'วันสอบ O-NET ป.6';
    recommendedDailyQuestions = 10;
    recommendedWeeklyMocks = 0;
    dailyPlanSummaryTh = 'ทบทวนสูตรและคำศัพท์สำคัญเบาๆ พักผ่อนให้เต็มที่ และตรวจเอกสารเข้าห้องสอบ O-NET';
  } else if (daysRemaining <= 30) {
    phaseKey = 'FINAL_SPRINT';
    phaseLabelTh = 'โค้งสุดท้าย O-NET 30 วัน';
    recommendedDailyQuestions = 40;
    recommendedWeeklyMocks = 3;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วันถึง O-NET: เน้น 4 วิชา O-NET (คณิต ไทย วิทย์ อังกฤษ) ในโควตารายวันเดิม สลับเจาะจุดอ่อนสอบเข้า ม.1 ไม่บวกภาระเพิ่ม`;
  } else if (daysRemaining <= 90) {
    phaseKey = 'INTENSIVE';
    phaseLabelTh = 'ช่วงเข้มข้น O-NET 90 วัน';
    recommendedDailyQuestions = 30;
    recommendedWeeklyMocks = 2;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วันถึง O-NET: เน้น O-NET 4 วิชา สลับเจาะจุดอ่อนสอบเข้า ม.1 ในโควตารายวันเดิม ไม่บวกภาระเพิ่ม`;
  } else if (daysRemaining <= 270) {
    phaseKey = 'BUILD';
    phaseLabelTh = 'ช่วงสร้างความแม่นยำ O-NET';
    recommendedDailyQuestions = 25;
    recommendedWeeklyMocks = 1;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วันถึง O-NET: สะสมพื้นฐาน 4 วิชา O-NET ควบคู่แนวสอบเข้า ม.1 ในโควตารายวันเดิม`;
  } else {
    phaseKey = 'FOUNDATION';
    phaseLabelTh = 'ช่วงปูพื้นฐานระยะยาว O-NET';
    recommendedDailyQuestions = 20;
    recommendedWeeklyMocks = 1;
    dailyPlanSummaryTh = `เหลือ ${daysRemaining} วันถึง O-NET: ปูพื้นฐานตามระดับชั้น ${gradeLevelToThai(gradeLevel)} เป้าระยะยาวทั้ง O-NET และสอบเข้า ม.1`;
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
    examStatus,
    phaseKey,
    phaseLabelTh,
    recommendedDailyQuestions,
    recommendedWeeklyMocks,
    dailyPlanSummaryTh,
    subjectsTh: ONET_P6_SUBJECTS_TH,
  };
}

export type DualTrackFocus =
  | 'FOUNDATION'
  | 'ONET_FIRST'
  | 'ONET_FINAL'
  | 'ONET_EXAM_DAY'
  | 'M1_FOCUS'
  | 'M1_EXAM_DAY'
  | 'ALL_EXAMS_PASSED';

export interface DualTrackDailyPlan {
  gradeLevel: GradeLevel;
  thaiGrade: 'ป.4' | 'ป.5' | 'ป.6';
  todayYmd: string;
  focus: DualTrackFocus;
  focusLabelTh: string;
  onetTargetExamDate: string;
  m1TargetExamDate: string;
  onetDaysRemaining: number;
  m1DaysRemaining: number;
  /** เพดานรวมต่อวัน = โควตาเดิมของแผนสอบเข้า ม.1 ไม่เพิ่มภาระ แค่แบ่งสนาม */
  totalDailyQuestions: number;
  onetDailyQuestions: number;
  m1DailyQuestions: number;
  /** Daily Pretest เดิมตามระดับชั้น (ป.6: 20 ข้อ ผ่าน 14) รวมอยู่ในโควตารวม ไม่บวกเพิ่ม */
  dailyPretestQuestions: number;
  dailyPretestPassScore: number;
  totalWeeklyMocks: number;
  onetWeeklyMocks: number;
  m1WeeklyMocks: number;
  summaryTh: string;
}

/**
 * แผนรายวันสองสนาม ป.6 (O-NET + สอบเข้า ม.1) โดยไม่เพิ่มภาระจากเดิม:
 * - เพดานข้อต่อวันและสอบจำลองต่อสัปดาห์เท่าแผนสอบเข้า ม.1 เดิม แค่แบ่งสัดส่วนสนาม
 * - Daily Pretest เท่าเดิมตามระดับชั้น (ป.6: 20 ข้อ ผ่าน 14) และรวมอยู่ในเพดานรวม
 * - ก่อน O-NET (<=90 วัน) เน้น O-NET สลับเจาะจุดอ่อน ม.1, โค้งสุดท้าย (<=30 วัน) เน้น O-NET มากขึ้น
 * - หลัง O-NET โฟกัสสอบเข้า ม.1 เต็มรูปแบบ
 * - ป.4/ป.5 ที่ O-NET ยังไกล (>90 วัน) ปูพื้นฐานสองสนามตามระดับชั้น ไม่เร่ง O-NET ก่อนเวลา
 */
export function computeDualTrackDailyPlan(
  gradeLevelRaw: unknown,
  examDates?: {
    m1ExamDateP6?: string | null;
    m1SpecialExamDateP6?: string | null;
    onetExamDateP6?: string | null;
    pretestVenues?: PretestVenue[] | null;
  } | null,
  now: Date | string | number = new Date()
): DualTrackDailyPlan {
  const gradeLevel = normalizeStudentGradeLevel(gradeLevelRaw, 'P6');
  const m1 = computeM1ExamCountdown(gradeLevel, examDates?.m1ExamDateP6, now);
  const onet = computeOnetCountdown(gradeLevel, examDates?.onetExamDateP6, now);
  const pretest = getDailyPretestPolicy(gradeLevel);
  const rawM1Days = daysBetweenYmd(m1.todayYmd, m1.targetExamDate);

  // เพดานเดิมจากแผนสอบเข้า ม.1 เสมอ (วันสอบ O-NET ลดเหลือทบทวนเบาๆ ไม่เกินเพดาน)
  let totalDailyQuestions = m1.recommendedDailyQuestions;
  const totalWeeklyMocks = m1.recommendedWeeklyMocks;
  let focus: DualTrackFocus;
  let focusLabelTh: string;
  let onetShare = 0;

  if (rawM1Days < 0) {
    focus = 'ALL_EXAMS_PASSED';
    focusLabelTh = 'ผ่านทั้งสองสนามแล้ว';
    onetShare = 0;
  } else if (rawM1Days === 0) {
    focus = 'M1_EXAM_DAY';
    focusLabelTh = 'วันสอบเข้า ม.1';
    onetShare = 0;
  } else if (onet.examStatus === 'PASSED') {
    focus = 'M1_FOCUS';
    focusLabelTh = 'โฟกัสสอบเข้า ม.1 เต็มรูปแบบ';
    onetShare = 0;
  } else if (onet.examStatus === 'EXAM_DAY') {
    focus = 'ONET_EXAM_DAY';
    focusLabelTh = 'วันสอบ O-NET ป.6';
    onetShare = 1;
    totalDailyQuestions = Math.min(totalDailyQuestions, 10);
  } else if (onet.daysRemaining <= 30) {
    focus = 'ONET_FINAL';
    focusLabelTh = 'โค้งสุดท้าย เน้น O-NET';
    onetShare = 0.7;
  } else if (onet.daysRemaining <= 90) {
    focus = 'ONET_FIRST';
    focusLabelTh = 'เน้น O-NET สลับเจาะจุดอ่อน ม.1';
    onetShare = 0.6;
  } else {
    focus = 'FOUNDATION';
    focusLabelTh = 'ปูพื้นฐานสองสนามระยะยาว';
    onetShare = 0.4;
  }

  const onetDailyQuestions = Math.round(totalDailyQuestions * onetShare);
  const m1DailyQuestions = totalDailyQuestions - onetDailyQuestions;

  let onetWeeklyMocks = 0;
  if (focus === 'ONET_FIRST' || focus === 'ONET_FINAL') {
    // สอบจำลองรวมเท่าเดิม แบ่งสนาม และกันอย่างน้อย 1 ชุดให้ ม.1 เมื่อมี >=2 ชุด/สัปดาห์
    onetWeeklyMocks =
      totalWeeklyMocks <= 1
        ? totalWeeklyMocks
        : Math.min(totalWeeklyMocks - 1, Math.ceil(totalWeeklyMocks * onetShare));
  }
  const m1WeeklyMocks = totalWeeklyMocks - onetWeeklyMocks;

  const timeline = computeExamTimeline(gradeLevel, examDates, now);
  const nextVenueNoteTh = timeline.nextExamVenue
    ? `สนามถัดไป: ${timeline.nextExamVenue.labelTh} ${formatThaiDateShort(timeline.nextExamVenue.examDate)} (อีก ${timeline.nextExamVenue.daysRemaining} วัน)`
    : 'ผ่านทุกสนามสอบแล้ว';
  const pretestNoteTh = `Daily Pretest ${pretest.totalQuestions} ข้อ ผ่าน ${pretest.passScore} เท่าเดิม รวมอยู่ในโควตานี้ ไม่บวกเพิ่ม`;
  let summaryTh: string;
  if (focus === 'ALL_EXAMS_PASSED') {
    summaryTh = `ผ่านทั้ง O-NET และสอบเข้า ม.1 แล้ว ทบทวนเบาๆ วันละไม่เกิน ${totalDailyQuestions} ข้อ เตรียมตัวสู่ ม.1`;
  } else if (focus === 'M1_EXAM_DAY') {
    summaryTh = `วันนี้วันสอบเข้า ม.1 ทบทวนเบาๆ ไม่เกิน ${totalDailyQuestions} ข้อ พักผ่อนให้เต็มที่ และตรวจเอกสารเข้าห้องสอบ`;
  } else if (focus === 'ONET_EXAM_DAY') {
    summaryTh = `วันนี้วันสอบ O-NET ป.6 ทบทวนเบาๆ ไม่เกิน ${totalDailyQuestions} ข้อ พักผ่อนให้เต็มที่ พรุ่งนี้เริ่มโฟกัสสอบเข้า ม.1 เต็มรูปแบบ (เหลือ ${m1.daysRemaining} วัน)`;
  } else if (focus === 'M1_FOCUS') {
    summaryTh = `ผ่านสนาม O-NET แล้ว โฟกัสสอบเข้า ม.1 เต็มรูปแบบ: วันละ ${totalDailyQuestions} ข้อเท่าเดิม ทั้งหมดเป็นแนวสอบเข้า ม.1 (${pretestNoteTh}) · สอบจำลองสัปดาห์ละ ${totalWeeklyMocks} ชุดเท่าเดิม · ${nextVenueNoteTh}`;
  } else if (focus === 'FOUNDATION') {
    summaryTh = `เป้าระยะยาวสองสนาม: วันละ ${totalDailyQuestions} ข้อเท่าเดิม แบ่งพื้นฐาน O-NET 4 วิชา ${onetDailyQuestions} ข้อ + สอบเข้า ม.1 ${m1DailyQuestions} ข้อ (${pretestNoteTh}) · ${nextVenueNoteTh}`;
  } else {
    summaryTh = `ก่อน O-NET ${onet.daysRemaining} วัน เน้น O-NET: วันละ ${totalDailyQuestions} ข้อเท่าเดิม แบ่ง O-NET ${onetDailyQuestions} ข้อ + เจาะจุดอ่อนสอบเข้า ม.1 ${m1DailyQuestions} ข้อ สลับกัน (${pretestNoteTh}) · สอบจำลองสัปดาห์ละ ${totalWeeklyMocks} ชุดเท่าเดิม (O-NET ${onetWeeklyMocks} + ม.1 ${m1WeeklyMocks}) · ${nextVenueNoteTh}`;
  }

  return {
    gradeLevel,
    thaiGrade: gradeLevelToThai(gradeLevel),
    todayYmd: m1.todayYmd,
    focus,
    focusLabelTh,
    onetTargetExamDate: onet.targetExamDate,
    m1TargetExamDate: m1.targetExamDate,
    onetDaysRemaining: onet.daysRemaining,
    m1DaysRemaining: m1.daysRemaining,
    totalDailyQuestions,
    onetDailyQuestions,
    m1DailyQuestions,
    dailyPretestQuestions: pretest.totalQuestions,
    dailyPretestPassScore: pretest.passScore,
    totalWeeklyMocks,
    onetWeeklyMocks,
    m1WeeklyMocks,
    summaryTh,
  };
}

/* ==================== ปฏิทินสนามสอบ ป.6 ครบทุกสนาม ==================== */

export type ExamVenueKey = 'ONET' | 'M1_SPECIAL' | 'SPECIAL_PURPOSE' | 'M1_GENERAL' | 'PRETEST';

export type ExamMilestoneKind =
  | 'SEAT_ANNOUNCE'
  | 'APPLY'
  | 'EXAM'
  | 'RESULT'
  | 'REPORT'
  | 'ENROLL';

export interface PretestVenue {
  id: string;
  schoolName: string;
  /** วันสอบ pretest YYYY-MM-DD */
  examDate: string;
  /** วันเริ่มรับสมัคร YYYY-MM-DD (ไม่บังคับ) */
  applyStartDate?: string;
  /** วันสิ้นสุดรับสมัคร YYYY-MM-DD (ไม่บังคับ) */
  applyEndDate?: string;
  note?: string;
}

export interface ExamMilestone {
  id: string;
  venueKey: ExamVenueKey;
  venueLabelTh: string;
  kind: ExamMilestoneKind;
  labelTh: string;
  /** YYYY-MM-DD (ค.ศ.) วันที่ของเหตุการณ์ (ช่วงรับสมัครใช้วันเริ่ม) */
  date: string;
  endDate?: string;
  daysRemaining: number;
  status: 'PASSED' | 'TODAY' | 'UPCOMING';
  isExamDay: boolean;
}

export interface ExamVenueCountdown {
  venueKey: ExamVenueKey;
  labelTh: string;
  examDate: string;
  daysRemaining: number;
  examStatus: 'UPCOMING' | 'EXAM_DAY' | 'PASSED';
}

export interface ExamTimeline {
  gradeLevel: GradeLevel;
  thaiGrade: 'ป.4' | 'ป.5' | 'ป.6';
  todayYmd: string;
  cohortYearOffset: number;
  venues: ExamVenueCountdown[];
  milestones: ExamMilestone[];
  /** เหตุการณ์ถัดไปที่ยังไม่ผ่าน (รวมวันนี้) */
  nextMilestone: ExamMilestone | null;
  /** สนามสอบถัดไปที่ใกล้ที่สุด (เฉพาะวันสอบที่ยังไม่ผ่าน) */
  nextExamVenue: ExamVenueCountdown | null;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

/** '2027-02-27' -> '27 ก.พ. 2570' */
export function formatThaiDateShort(ymd: string): string {
  const parsed = parseCalendarYmd(ymd);
  if (!parsed) return ymd;
  return `${parsed.day} ${THAI_MONTHS_SHORT[parsed.month - 1]} ${parsed.year + 543}`;
}

function shiftYearYmd(ymd: string, yearOffset: number): string {
  const parsed = parseCalendarYmd(ymd);
  if (!parsed) return ymd;
  return `${String(parsed.year + yearOffset).padStart(4, '0')}-${String(parsed.month).padStart(2, '0')}-${String(parsed.day).padStart(2, '0')}`;
}

export function normalizePretestVenues(raw: unknown): PretestVenue[] {
  if (!Array.isArray(raw)) return [];
  const venues: PretestVenue[] = [];
  for (const item of raw.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Record<string, unknown>;
    const schoolName = String(v.schoolName ?? '').trim().slice(0, 120);
    const examDate = normalizeCalendarDateYmd(
      typeof v.examDate === 'string' ? v.examDate : null,
      ''
    );
    if (!schoolName || !examDate) continue;
    const applyStartDate = normalizeCalendarDateYmd(
      typeof v.applyStartDate === 'string' ? v.applyStartDate : null,
      ''
    );
    const applyEndDate = normalizeCalendarDateYmd(
      typeof v.applyEndDate === 'string' ? v.applyEndDate : null,
      ''
    );
    venues.push({
      id: String(v.id ?? '').trim().slice(0, 64) || `pretest_${venues.length + 1}`,
      schoolName,
      examDate,
      ...(applyStartDate ? { applyStartDate } : {}),
      ...(applyEndDate ? { applyEndDate } : {}),
      ...(typeof v.note === 'string' && v.note.trim()
        ? { note: v.note.trim().slice(0, 200) }
        : {}),
    });
  }
  return venues.sort((a, b) => a.examDate.localeCompare(b.examDate));
}

/**
 * ปฏิทินสนามสอบ ป.6 ปีการศึกษา 2569 (สอบปี 2570) ตามข้อมูลผู้ใช้ 26 ธ.ค. 2569
 * ป.5 เลื่อน +1 ปี ป.4 เลื่อน +2 ปี ตามรุ่นของเด็ก
 * วันสอบหลักแก้ได้จาก settings (onet/m1Special/m1General) เหตุการณ์อื่นเลื่อนตามปีเดียวกัน
 */
export function computeExamTimeline(
  gradeLevelRaw: unknown,
  examDates?: {
    onetExamDateP6?: string | null;
    m1SpecialExamDateP6?: string | null;
    m1ExamDateP6?: string | null;
    pretestVenues?: PretestVenue[] | null;
  } | null,
  now: Date | string | number = new Date()
): ExamTimeline {
  const gradeLevel = normalizeStudentGradeLevel(gradeLevelRaw, 'P6');
  const cohortYearOffset = gradeLevel === 'P4' ? 2 : gradeLevel === 'P5' ? 1 : 0;
  const todayYmd = getBangkokDateKey(now);
  const shift = (ymd: string) => shiftYearYmd(ymd, cohortYearOffset);

  const onetExam = shift(
    normalizeCalendarDateYmd(examDates?.onetExamDateP6, DEFAULT_P6_ONET_EXAM_DATE)
  );
  const specialExam = shift(
    normalizeCalendarDateYmd(examDates?.m1SpecialExamDateP6, DEFAULT_P6_M1_SPECIAL_EXAM_DATE)
  );
  const generalExam = shift(
    normalizeCalendarDateYmd(examDates?.m1ExamDateP6, DEFAULT_P6_M1_EXAM_DATE)
  );
  // โรงเรียนวัตถุประสงค์พิเศษสอบ 6 มี.ค. 2570 (หลังรอบห้องเรียนพิเศษ 1 สัปดาห์)
  const purposeExam = shift('2027-03-06');

  const raw: Array<Omit<ExamMilestone, 'daysRemaining' | 'status'>> = [
    { id: 'onet-seat', venueKey: 'ONET', venueLabelTh: 'O-NET ป.6', kind: 'SEAT_ANNOUNCE', labelTh: 'ประกาศเลขที่นั่งสอบ / สนามสอบ O-NET', date: shift('2027-01-08'), isExamDay: false },
    { id: 'onet-exam', venueKey: 'ONET', venueLabelTh: 'O-NET ป.6', kind: 'EXAM', labelTh: 'สอบ O-NET ป.6 (กระดาษ 4 วิชา)', date: onetExam, isExamDay: true },
    { id: 'special-apply', venueKey: 'M1_SPECIAL', venueLabelTh: 'ห้องเรียนพิเศษ ม.1', kind: 'APPLY', labelTh: 'รับสมัครห้องเรียนพิเศษ (Gifted/SMTE/EP)', date: shift('2027-02-18'), endDate: shift('2027-02-22'), isExamDay: false },
    { id: 'special-exam', venueKey: 'M1_SPECIAL', venueLabelTh: 'ห้องเรียนพิเศษ ม.1', kind: 'EXAM', labelTh: 'สอบห้องเรียนพิเศษ ม.1 (Gifted/SMTE/EP)', date: specialExam, isExamDay: true },
    { id: 'special-result', venueKey: 'M1_SPECIAL', venueLabelTh: 'ห้องเรียนพิเศษ ม.1', kind: 'RESULT', labelTh: 'ประกาศผลห้องเรียนพิเศษ (ภายใน)', date: shift('2027-03-04'), isExamDay: false },
    { id: 'special-report', venueKey: 'M1_SPECIAL', venueLabelTh: 'ห้องเรียนพิเศษ ม.1', kind: 'REPORT', labelTh: 'รายงานตัวห้องเรียนพิเศษ (ภายใน)', date: shift('2027-03-05'), isExamDay: false },
    { id: 'special-enroll', venueKey: 'M1_SPECIAL', venueLabelTh: 'ห้องเรียนพิเศษ ม.1', kind: 'ENROLL', labelTh: 'มอบตัวห้องเรียนพิเศษ', date: shift('2027-03-06'), isExamDay: false },
    { id: 'purpose-apply', venueKey: 'SPECIAL_PURPOSE', venueLabelTh: 'โรงเรียนวัตถุประสงค์พิเศษ', kind: 'APPLY', labelTh: 'รับสมัครโรงเรียนวัตถุประสงค์พิเศษ (จุฬาภรณฯ/มหิดลวิทยานุสรณ์)', date: shift('2027-02-24'), endDate: shift('2027-02-28'), isExamDay: false },
    { id: 'purpose-exam', venueKey: 'SPECIAL_PURPOSE', venueLabelTh: 'โรงเรียนวัตถุประสงค์พิเศษ', kind: 'EXAM', labelTh: 'สอบโรงเรียนวัตถุประสงค์พิเศษ ม.1', date: purposeExam, isExamDay: true },
    { id: 'purpose-result', venueKey: 'SPECIAL_PURPOSE', venueLabelTh: 'โรงเรียนวัตถุประสงค์พิเศษ', kind: 'RESULT', labelTh: 'ประกาศผล รายงานตัว มอบตัววัตถุประสงค์พิเศษ (ภายใน)', date: shift('2027-03-13'), isExamDay: false },
    { id: 'onet-result', venueKey: 'ONET', venueLabelTh: 'O-NET ป.6', kind: 'RESULT', labelTh: 'ประกาศผลสอบ O-NET', date: shift('2027-03-11'), isExamDay: false },
    { id: 'general-apply', venueKey: 'M1_GENERAL', venueLabelTh: 'ห้องเรียนทั่วไป ม.1', kind: 'APPLY', labelTh: 'รับสมัครห้องเรียนทั่วไป (ความสามารถพิเศษ 17–18 มี.ค.)', date: shift('2027-03-17'), endDate: shift('2027-03-21'), isExamDay: false },
    { id: 'general-exam', venueKey: 'M1_GENERAL', venueLabelTh: 'ห้องเรียนทั่วไป ม.1', kind: 'EXAM', labelTh: 'สอบห้องเรียนทั่วไป ม.1', date: generalExam, isExamDay: true },
    { id: 'general-result', venueKey: 'M1_GENERAL', venueLabelTh: 'ห้องเรียนทั่วไป ม.1', kind: 'RESULT', labelTh: 'ประกาศผลห้องเรียนทั่วไป (ภายใน)', date: shift('2027-03-31'), isExamDay: false },
    { id: 'general-report', venueKey: 'M1_GENERAL', venueLabelTh: 'ห้องเรียนทั่วไป ม.1', kind: 'REPORT', labelTh: 'รายงานตัวห้องเรียนทั่วไป (ภายใน)', date: shift('2027-04-01'), isExamDay: false },
    { id: 'general-enroll', venueKey: 'M1_GENERAL', venueLabelTh: 'ห้องเรียนทั่วไป ม.1', kind: 'ENROLL', labelTh: 'มอบตัวห้องเรียนทั่วไป', date: shift('2027-04-03'), isExamDay: false },
  ];

  for (const venue of normalizePretestVenues(examDates?.pretestVenues ?? [])) {
    const labelTh = `Pretest ${venue.schoolName}`;
    if (venue.applyStartDate) {
      raw.push({
        id: `${venue.id}-apply`,
        venueKey: 'PRETEST',
        venueLabelTh: labelTh,
        kind: 'APPLY',
        labelTh: `รับสมัคร ${labelTh}`,
        date: venue.applyStartDate,
        ...(venue.applyEndDate ? { endDate: venue.applyEndDate } : {}),
        isExamDay: false,
      });
    }
    raw.push({
      id: `${venue.id}-exam`,
      venueKey: 'PRETEST',
      venueLabelTh: labelTh,
      kind: 'EXAM',
      labelTh: `สอบ ${labelTh}`,
      date: venue.examDate,
      isExamDay: true,
    });
  }

  const milestones: ExamMilestone[] = raw
    .map((m) => {
      const rawDays = daysBetweenYmd(todayYmd, m.date);
      // ช่วงรับสมัครที่กำลังเปิดอยู่ถือเป็นวันนี้ ไม่ใช่ผ่านไปแล้ว
      const inApplyWindow =
        m.endDate !== undefined && rawDays < 0 && daysBetweenYmd(todayYmd, m.endDate) >= 0;
      return {
        ...m,
        daysRemaining: Math.max(0, rawDays),
        status: (inApplyWindow || rawDays === 0
          ? 'TODAY'
          : rawDays < 0
            ? 'PASSED'
            : 'UPCOMING') as ExamMilestone['status'],
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  const venueDefs: Array<{ venueKey: ExamVenueKey; labelTh: string; examDate: string }> = [
    { venueKey: 'ONET', labelTh: 'O-NET ป.6', examDate: onetExam },
    { venueKey: 'M1_SPECIAL', labelTh: 'ห้องเรียนพิเศษ ม.1', examDate: specialExam },
    { venueKey: 'SPECIAL_PURPOSE', labelTh: 'โรงเรียนวัตถุประสงค์พิเศษ', examDate: purposeExam },
    { venueKey: 'M1_GENERAL', labelTh: 'ห้องเรียนทั่วไป ม.1', examDate: generalExam },
    ...normalizePretestVenues(examDates?.pretestVenues ?? []).map((v) => ({
      venueKey: 'PRETEST' as ExamVenueKey,
      labelTh: `Pretest ${v.schoolName}`,
      examDate: v.examDate,
    })),
  ];
  const venues: ExamVenueCountdown[] = venueDefs
    .map((v) => {
      const rawDays = daysBetweenYmd(todayYmd, v.examDate);
      return {
        ...v,
        daysRemaining: Math.max(0, rawDays),
        examStatus: (rawDays < 0 ? 'PASSED' : rawDays === 0 ? 'EXAM_DAY' : 'UPCOMING') as ExamVenueCountdown['examStatus'],
      };
    })
    .sort((a, b) => a.examDate.localeCompare(b.examDate));

  return {
    gradeLevel,
    thaiGrade: gradeLevelToThai(gradeLevel),
    todayYmd,
    cohortYearOffset,
    venues,
    milestones,
    nextMilestone: milestones.find((m) => m.status !== 'PASSED') ?? null,
    nextExamVenue: venues.find((v) => v.examStatus !== 'PASSED') ?? null,
  };
}
