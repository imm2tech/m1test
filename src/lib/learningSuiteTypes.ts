/**
 * Shared Pure TypeScript curriculum, types, and generators for:
 * 1. Daily Custom Assignments (Admin / Parent -> Student)
 * 2. Interactive M.1 Formula Flashcards (24 cards across 6 categories) & 2-Minute Mental Math Sprint
 * 3. Smart Mistake Fixer (Spaced Repetition: 2 consecutive correct fixes to graduate)
 * 4. Visual Science Labs (3 interactive simulations: Circuit, Density/Buoyancy, Moon Phases/Astronomy)
 *
 * Pure TS with zero DOM/Node imports so both Vite client and Node 22 native ESM server import safely.
 */

import { normalizeSprint30Records } from './sprint30Plan.ts';
import type { Sprint30DayRecord } from './sprint30Plan.ts';

export type LearningSubjectFilter = 'math' | 'science' | 'english' | 'thai' | 'social' | 'all';

export type ScienceVisualLabId = 'circuit_lab' | 'density_lab' | 'astronomy_lab';

export const SCIENCE_VISUAL_LAB_IDS: readonly ScienceVisualLabId[] = [
  'circuit_lab',
  'density_lab',
  'astronomy_lab',
] as const;

export const SCIENCE_LAB_REWARD_COINS = 35;
export const SCIENCE_ALL_LABS_BONUS_COINS = 80;

export interface ScienceVisualLabMeta {
  id: ScienceVisualLabId;
  order: number;
  titleTh: string;
  shortTitleTh: string;
  subtitleTh: string;
  conceptSummaryTh: string;
  rewardCoins: number;
  requiredChallenges: number;
}

export const SCIENCE_VISUAL_LABS: readonly ScienceVisualLabMeta[] = [
  {
    id: 'circuit_lab',
    order: 1,
    titleTh: 'ห้องทดลองวงจรไฟฟ้า (อนุกรม vs ขนาน)',
    shortTitleTh: 'วงจรไฟฟ้า',
    subtitleTh: 'สลับวงจรอนุกรมและขนาน ปรับแรงดันไฟ และลองถอดหลอดไฟเพื่อดูผลจริง',
    conceptSummaryTh:
      'วงจรขนานแต่ละหลอดรับแรงดันเท่าแหล่งกำเนิด จึงสว่างกว่าและเมื่อหลอดหนึ่งขาดอีกหลอดยังติดอยู่',
    rewardCoins: SCIENCE_LAB_REWARD_COINS,
    requiredChallenges: 3,
  },
  {
    id: 'density_lab',
    order: 2,
    titleTh: 'ห้องทดลองความหนาแน่น ลอย–จม',
    shortTitleTh: 'ความหนาแน่น ลอย-จม',
    subtitleTh: 'ปรับมวล ปริมาตร และชนิดของเหลวเพื่อพิสูจน์หลักการลอย–จม (D = m / V)',
    conceptSummaryTh:
      'วัตถุจะลอยเมื่อมีความหนาแน่นน้อยกว่าของเหลว และจะจมเมื่อมีความหนาแน่นมากกว่าของเหลว',
    rewardCoins: SCIENCE_LAB_REWARD_COINS,
    requiredChallenges: 3,
  },
  {
    id: 'astronomy_lab',
    order: 3,
    titleTh: 'ห้องทดลองข้างขึ้น–ข้างแรม & อุปราคา',
    shortTitleTh: 'ข้างขึ้น–ข้างแรม',
    subtitleTh: 'หมุนวงโคจรดวงจันทร์รอบโลก สังเกตดิถีจันทร์ ขึ้น–แรม และตำแหน่งสุริยุปราคา/จันทรุปราคา',
    conceptSummaryTh:
      'ข้างขึ้น-ข้างแรมเกิดจากดวงจันทร์โคจรรอบโลกทำให้เราเห็นด้านสว่างต่างกัน ส่วนอุปราคาเกิดเมื่อดวงอาทิตย์ โลก และดวงจันทร์เรียงตรงกัน',
    rewardCoins: SCIENCE_LAB_REWARD_COINS,
    requiredChallenges: 3,
  },
];

/* ============================================================================
 * 1. DAILY CUSTOM ASSIGNMENTS
 * ============================================================================ */

export type AssignmentGradeTarget = 'ALL' | 'P4' | 'P5' | 'P6';

export const ASSIGNMENT_GRADE_LABELS: Record<AssignmentGradeTarget, string> = {
  ALL: 'ทุกระดับชั้น (ดึงข้อสอบตามชั้นนักเรียน)',
  P4: 'ประถมศึกษาปีที่ 4 (ป.4)',
  P5: 'ประถมศึกษาปีที่ 5 (ป.5)',
  P6: 'ประถมศึกษาปีที่ 6 (ป.6)',
};

export const ASSIGNMENT_GRADE_SHORT_LABELS: Record<AssignmentGradeTarget, string> = {
  ALL: 'ทุกระดับชั้น',
  P4: 'ป.4',
  P5: 'ป.5',
  P6: 'ป.6',
};

export interface DailyAssignmentRecord {
  id: string;
  title: string;
  subject: LearningSubjectFilter;
  topic: string;
  targetGradeLevel: AssignmentGradeTarget; // 'ALL' | 'P4' | 'P5' | 'P6'
  maxAttemptsPerQuestion: number; // always 1: first answer + reasoning lock
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  dueAt: string; // ISO or YYYY-MM-DDTHH:mm
  targetStudentIds: string[]; // empty array = all active students matching targetGradeLevel
  /** ชั้นเป้าหมายหลายชั้น (autopilot/ข้อมูลเดิม) รายชื่อผู้รับถูกคัดตามชั้นจริงตอนสร้าง */
  targetGradeLevels?: string[];
  noteTh: string;
  active: boolean;
  createdByUid: string;
  createdByName: string;
  createdAt: string;
}

export interface AssignmentSubmissionRecord {
  id: string;
  assignmentId: string;
  studentId: string;
  studentName?: string;
  studentUsername?: string;
  studentGradeLevel?: 'P4' | 'P5' | 'P6';
  score: number;
  totalQuestions: number;
  accuracyPct: number;
  passed: boolean;
  coinsAwarded: number;
  submittedAt: string;
  firstAnswers?: Array<{
    questionId: string;
    questionText: string;
    selectedIndex: number;
    selectedText: string;
    isCorrect: boolean;
    reasoningChoiceText: string;
    reasoningText: string;
    answeredAt: string;
    repeatAttempts: number;
  }>;
}

export interface StudentAssignmentView extends DailyAssignmentRecord {
  submission: AssignmentSubmissionRecord | null;
}

/* ============================================================================
 * 2. FORMULA FLASHCARDS (24 High-Yield M.1 Math & Science Cards)
 * ============================================================================ */

export type FormulaCardCategory =
  | 'area_perimeter'
  | 'volume_geometry'
  | 'percent_ratio'
  | 'fraction_algebra'
  | 'unit_conversion'
  | 'science_core';

export const FORMULA_CATEGORY_LABELS: Record<FormulaCardCategory, string> = {
  area_perimeter: 'พื้นที่และเส้นรอบรูป',
  volume_geometry: 'ปริมาตรและมุมเรขาคณิต',
  percent_ratio: 'ร้อยละ กำไร-ขาดทุน บัญญัติไตรยางศ์',
  fraction_algebra: 'เศษส่วน ทศนิยม และสมการ',
  unit_conversion: 'การแปลงหน่วยสำคัญ',
  science_core: 'สูตรวิทยาศาสตร์ออกสอบบ่อย',
};

export interface FormulaFlashcard {
  id: string;
  category: FormulaCardCategory;
  subject: 'math' | 'science';
  frontTitleTh: string;
  formulaDisplay: string;
  explanationTh: string;
  exampleTh: string;
  trapWarningTh: string;
}

export const FORMULA_FLASHCARDS: readonly FormulaFlashcard[] = [
  // Area & Perimeter (5)
  {
    id: 'fc_area_tri',
    category: 'area_perimeter',
    subject: 'math',
    frontTitleTh: 'พื้นที่รูปสามเหลี่ยม',
    formulaDisplay: 'พื้นที่ = ½ × ฐาน × สูง',
    explanationTh: 'ความสูงต้องตั้งฉาก (90°) กับฐานเสมอ ไม่ใช่ความยาวด้านเอียง',
    exampleTh: 'ฐาน 10 ซม. สูง 6 ซม. → ½ × 10 × 6 = 30 ตร.ซม.',
    trapWarningTh: 'มักลืมคูณ ½ หรือเผลอใช้ความยาวด้านข้างแทนความสูงตั้งฉาก',
  },
  {
    id: 'fc_area_trap',
    category: 'area_perimeter',
    subject: 'math',
    frontTitleTh: 'พื้นที่รูปสี่เหลี่ยมคางหมู',
    formulaDisplay: 'พื้นที่ = ½ × (ผลบวกด้านคู่ขนาน) × สูง',
    explanationTh: 'นำด้านที่ขนานกัน 2 ด้านมาบวกกันก่อน แล้วคูณสูง และคูณ ½',
    exampleTh: 'ด้านคู่ขนาน 6 ซม. และ 10 ซม. สูง 4 ซม. → ½ × (6+10) × 4 = 32 ตร.ซม.',
    trapWarningTh: 'อย่าลืมใส่วงเล็บบวกด้านคู่ขนานให้เสร็จก่อนนำไปคูณ',
  },
  {
    id: 'fc_area_rhombus',
    category: 'area_perimeter',
    subject: 'math',
    frontTitleTh: 'พื้นที่สี่เหลี่ยมขนมเปียกปูน / รูปว่าว',
    formulaDisplay: 'พื้นที่ = ½ × ผลคูณของเส้นทแยงมุม',
    explanationTh: 'ใช้ได้กับสี่เหลี่ยมทุกชนิดที่เส้นทแยงมุมตัดกันเป็นมุมฉาก (จัตุรัส ขนมเปียกปูน รูปว่าว)',
    exampleTh: 'เส้นทแยงมุมยาว 8 ซม. และ 12 ซม. → ½ × 8 × 12 = 48 ตร.ซม.',
    trapWarningTh: 'ถ้าโจทย์ให้มาแค่ครึ่งเส้นทแยงมุม ต้องคูณ 2 ให้เต็มเส้นก่อน',
  },
  {
    id: 'fc_circle_area',
    category: 'area_perimeter',
    subject: 'math',
    frontTitleTh: 'พื้นที่วงกลม',
    formulaDisplay: 'พื้นที่ = π × r²  (π ≈ 22/7 หรือ 3.14)',
    explanationTh: 'r คือรัศมี (ครึ่งหนึ่งของเส้นผ่านศูนย์กลาง) นำ r คูณกัน 2 ครั้งแล้วคูณ π',
    exampleTh: 'รัศมี 7 ซม. → (22/7) × 7 × 7 = 154 ตร.ซม.',
    trapWarningTh: 'ถ้าโจทย์ให้เส้นผ่านศูนย์กลาง (d) ต้องหาร 2 เพื่อหา r ก่อนเสมอ!',
  },
  {
    id: 'fc_circle_circum',
    category: 'area_perimeter',
    subject: 'math',
    frontTitleTh: 'ความยาวเส้นรอบวงกลม',
    formulaDisplay: 'เส้นรอบวง = 2 × π × r  หรือ  π × d',
    explanationTh: 'ใช้คำนวณระยะทางเมื่อล้อหมุนครบ 1 รอบ หรือความยาวเชือกล้อมวงกลม',
    exampleTh: 'รัศมี 14 ซม. → 2 × (22/7) × 14 = 88 ซม.',
    trapWarningTh: 'หากเป็นครึ่งวงกลมแบบปิด ต้องบวกความยาวเส้นผ่านศูนย์กลาง (d) เพิ่มด้วย',
  },

  // Volume & Geometry (4)
  {
    id: 'fc_vol_prism',
    category: 'volume_geometry',
    subject: 'math',
    frontTitleTh: 'ปริมาตรทรงสี่เหลี่ยมมุมฉาก / ปริซึม',
    formulaDisplay: 'ปริมาตร = พื้นที่ฐาน × สูง  (กว้าง × ยาว × สูง)',
    explanationTh: 'ใช้กับกล่องสี่เหลี่ยมและปริซึมทุกฐาน (ฐานสามเหลี่ยม ฐานสี่เหลี่ยม)',
    exampleTh: 'ถังกว้าง 20 ยาว 30 สูง 10 ซม. → 6,000 ลบ.ซม. = 6 ลิตร',
    trapWarningTh: 'เช็กหน่วยทุกด้านให้เหมือนกันก่อนคูณ (1,000 ลบ.ซม. = 1 ลิตร)',
  },
  {
    id: 'fc_vol_cyl',
    category: 'volume_geometry',
    subject: 'math',
    frontTitleTh: 'ปริมาตรทรงกระบอก',
    formulaDisplay: 'ปริมาตร = π × r² × h',
    explanationTh: 'หาพื้นที่ฐานวงกลม (πr²) แล้วคูณด้วยความสูงของทรงกระบอก (h)',
    exampleTh: 'r = 7 ซม., h = 10 ซม. → (22/7) × 7 × 7 × 10 = 1,540 ลบ.ซม.',
    trapWarningTh: 'ระวังสับสนระหว่างพื้นที่ผิวข้าง (2πrh) กับปริมาตร (πr²h)',
  },
  {
    id: 'fc_angle_poly',
    category: 'volume_geometry',
    subject: 'math',
    frontTitleTh: 'ผลรวมมุมภายในรูป n เหลี่ยม',
    formulaDisplay: 'มุมภายในรวม = (n − 2) × 180°',
    explanationTh: 'สามเหลี่ยม = 180°, สี่เหลี่ยม = 360°, ห้าเหลี่ยม = 540°, หกเหลี่ยม = 720°',
    exampleTh: 'รูปหกเหลี่ยมด้านเท่ามีมุมภายในรวม (6−2)×180° = 720° (มุมละ 120°)',
    trapWarningTh: 'มุมตรง = 180° และมุมรอบจุด = 360° ใช้คู่กันบ่อยมากในข้อสอบ ม.1',
  },
  {
    id: 'fc_pythagoras',
    category: 'volume_geometry',
    subject: 'math',
    frontTitleTh: 'สามเหลี่ยมมุมฉาก (ชุดตัวเลขออกสอบบ่อย)',
    formulaDisplay: 'a² + b² = c²  (ชุดฮิต: 3-4-5, 5-12-13, 6-8-10)',
    explanationTh: 'c คือด้านตรงข้ามมุมฉากซึ่งยาวที่สุดเสมอ',
    exampleTh: 'ด้านประกอบมุมฉาก 6 ซม. และ 8 ซม. → ด้านตรงข้ามมุมฉาก = 10 ซม.',
    trapWarningTh: 'ด้านยาวที่สุด (c) ต้องอยู่ฝั่งขวาของสมการเสมอ',
  },

  // Percent, Profit-Loss, Ratio (4)
  {
    id: 'fc_pct_basic',
    category: 'percent_ratio',
    subject: 'math',
    frontTitleTh: 'หาร้อยละ / เปอร์เซ็นต์ของจำนวน',
    formulaDisplay: 'A% ของ B = (A / 100) × B',
    explanationTh: 'เปลี่ยนคำว่า “ของ” เป็นเครื่องหมายคูณ (×) และเปลี่ยน % เป็นส่วน 100',
    exampleTh: '25% ของ 240 = (25/100) × 240 = ¼ × 240 = 60',
    trapWarningTh: 'จำค่าฮิตช่วยคิดไว: 25% = ¼, 50% = ½, 75% = ¾, 20% = ⅕, 10% = 1/10',
  },
  {
    id: 'fc_profit_loss',
    category: 'percent_ratio',
    subject: 'math',
    frontTitleTh: 'กำไร % และ ขาดทุน %',
    formulaDisplay: 'กำไร% = (กำไร / ทุน) × 100  |  ขาย = ทุน × (100 + กำไร%)/100',
    explanationTh: 'กำไรหรือขาดทุนเทียบกับ “ราคาทุน” เสมอ ไม่ใช่ราคาขาย',
    exampleTh: 'ทุน 400 บาท ขายได้กำไร 15% → ขาย 400 × 115/100 = 460 บาท',
    trapWarningTh: 'ส่วนลด (%) เทียบกับ “ราคาป้าย (ราคาที่ตั้งไว้)” ส่วนกำไรเทียบกับ “ทุน”',
  },
  {
    id: 'fc_unitary',
    category: 'percent_ratio',
    subject: 'math',
    frontTitleTh: 'บัญญัติไตรยางศ์ (แปรผันตรง vs แปรผกผัน)',
    formulaDisplay: 'แปรผันตรง: ขวา × ล่าง ÷ บน  |  แปรผกผัน (คน×วัน): บน × ขวา ÷ ล่าง',
    explanationTh: 'ซื้อของเพิ่มจ่ายเพิ่ม = แปรผันตรง | คนช่วยงานเพิ่มเวลาลดลง = แปรผกผัน',
    exampleTh: 'คน 4 คนทำงานเสร็จ 6 วัน ถ้า 8 คน → (4 × 6) ÷ 8 = 3 วัน',
    trapWarningTh: 'โจทย์คนงานและท่อน้ำมักเป็นแปรผกผัน (คนเยอะขึ้นวันต้องน้อยลง)',
  },
  {
    id: 'fc_avg_speed',
    category: 'percent_ratio',
    subject: 'math',
    frontTitleTh: 'ระยะทาง อัตราเร็ว และเวลา',
    formulaDisplay: 's = v × t   |   v = s ÷ t   |   t = s ÷ v',
    explanationTh: 's = ระยะทาง, v = อัตราเร็ว, t = เวลา (จำสามเหลี่ยม s อยู่บน v·t อยู่ล่าง)',
    exampleTh: 'ขับรถ 60 กม./ชม. เป็นเวลา 2.5 ชม. → ระยะทาง = 60 × 2.5 = 150 กม.',
    trapWarningTh: 'เช็กหน่วยเวลา: 30 นาที = 0.5 ชม., 15 นาที = 0.25 ชม. (ไม่ใช่ 0.30 ชม.!)',
  },

  // Fractions, Decimals, Algebra (4)
  {
    id: 'fc_frac_div',
    category: 'fraction_algebra',
    subject: 'math',
    frontTitleTh: 'การหารเศษส่วน',
    formulaDisplay: '(a/b) ÷ (c/d) = (a/b) × (d/c)',
    explanationTh: 'ตัวตั้งคงเดิม เปลี่ยนเครื่องหมายหารเป็นคูณ แล้วกลับเศษเป็นส่วนของตัวหาร',
    exampleTh: '¾ ÷ ⅜ = ¾ × 8/3 = 2',
    trapWarningTh: 'หากเป็นจำนวนคละ ต้องแปลงเป็นเศษเกินก่อนทำการคูณหรือหารเสมอ',
  },
  {
    id: 'fc_gcd_lcm',
    category: 'fraction_algebra',
    subject: 'math',
    frontTitleTh: 'ความสัมพันธ์ ห.ร.ม. และ ค.ร.น.',
    formulaDisplay: 'ห.ร.ม. × ค.ร.น. = จำนวนที่ 1 × จำนวนที่ 2',
    explanationTh: 'ใช้หาจำนวนที่หายไปได้ไวมาก (ใช้ได้กับคู่ตัวเลข 2 จำนวน)',
    exampleTh: 'ห.ร.ม. = 6, ค.ร.น. = 36, เลขตัวแรก = 12 → อีกตัว = (6×36)÷12 = 18',
    trapWarningTh: 'โจทย์ “แบ่งเท่าๆ กันให้มากที่สุด” = ห.ร.ม. | “พร้อมกันอีกครั้ง” = ค.ร.น.',
  },
  {
    id: 'fc_eq_balance',
    category: 'fraction_algebra',
    subject: 'math',
    frontTitleTh: 'การแก้สมการเชิงเส้นตัวแปรเดียว',
    formulaDisplay: 'ทำเหมือนกันทั้งสองฝั่ง: บวก ↔ ลบ  |  คูณ ↔ หาร',
    explanationTh: 'กำจัดตัวเลขที่บวก/ลบอยู่ไกลตัวแปร x ก่อน แล้วค่อยหารสัมประสิทธิ์หน้า x',
    exampleTh: '3x + 5 = 20 → ลบ 5 ทั้งสองฝั่ง → 3x = 15 → หาร 3 → x = 5',
    trapWarningTh: 'ได้ค่า x แล้วให้ลองแทนกลับในโจทย์ทุกครั้งเพื่อเช็กคำตอบ 100%',
  },
  {
    id: 'fc_order_ops',
    category: 'fraction_algebra',
    subject: 'math',
    frontTitleTh: 'ลำดับการคำนวณ (PEMDAS)',
    formulaDisplay: '1. วงเล็บ  →  2. ยกกำลัง  →  3. คูณ/หาร (ซ้ายไปขวา)  →  4. บวก/ลบ',
    explanationTh: 'ต้องทำคูณและหารก่อนบวกและลบเสมอ แม้จะไม่ได้ใส่วงเล็บ',
    exampleTh: '8 + 4 × 3 = 8 + 12 = 20 (ไม่ใช่ 12 × 3 = 36)',
    trapWarningTh: 'คูณกับหารมีศักดิ์เท่ากัน ให้ทำเรียงจากซ้ายไปขวา เช่น 12 ÷ 3 × 2 = 4 × 2 = 8',
  },

  // Unit Conversion (3)
  {
    id: 'fc_unit_length_area',
    category: 'unit_conversion',
    subject: 'math',
    frontTitleTh: 'หน่วยความยาว และ หน่วยพื้นที่',
    formulaDisplay: '1 ม. = 100 ซม.  →  1 ตร.ม. = 10,000 ตร.ซม.  |  1 ไร่ = 4 งาน = 400 ตร.วา',
    explanationTh: 'หน่วยพื้นที่คือความยาวคูณกัน 2 ครั้ง ดังนั้น 100 × 100 = 10,000',
    exampleTh: 'พื้นที่ 2.5 ตร.ม. = 2.5 × 10,000 = 25,000 ตร.ซม.',
    trapWarningTh: 'ข้อสอบชอบหลอก 1 ตร.ม. = 100 ตร.ซม. ซึ่งผิด! ต้องเป็น 10,000 ตร.ซม.',
  },
  {
    id: 'fc_unit_vol_mass',
    category: 'unit_conversion',
    subject: 'math',
    frontTitleTh: 'หน่วยปริมาตร และ น้ำหนัก',
    formulaDisplay: '1 ลิตร = 1,000 มล. = 1,000 ลบ.ซม.  |  1 กก. = 10 ขีด = 1,000 กรัม',
    explanationTh: '1 ลูกบาศก์เมตร (ลบ.ม.) = 1,000 ลิตร และ 1 ตัน = 1,000 กิโลกรัม',
    exampleTh: 'น้ำ 3.5 ลิตร = 3,500 มิลลิลิตร = 3,500 ลบ.ซม.',
    trapWarningTh: '1 ขีด = 100 กรัม (ระวังสับสนกับ 10 กรัม)',
  },
  {
    id: 'fc_unit_time',
    category: 'unit_conversion',
    subject: 'math',
    frontTitleTh: 'หน่วยเวลาและการแปลงเป็นทศนิยม',
    formulaDisplay: '1 ชม. = 60 นาที = 3,600 วินาที  |  นาที → ชม. ให้หาร 60',
    explanationTh: '15 นาที = 1/4 ชม. (0.25), 20 นาที = 1/3 ชม., 30 นาที = 0.5 ชม., 45 นาที = 0.75 ชม.',
    exampleTh: '2 ชั่วโมง 45 นาที = 2.75 ชั่วโมง',
    trapWarningTh: 'เวลาใช้ฐาน 60 ไม่ใช่ฐาน 100 ห้ามเขียน 1 ชม. 30 นาที เป็น 1.3 ชม.',
  },

  // Science Core Formulas (4)
  {
    id: 'fc_sci_density',
    category: 'science_core',
    subject: 'science',
    frontTitleTh: 'ความหนาแน่นของสาร (Density)',
    formulaDisplay: 'D = m ÷ V   (ความหนาแน่น = มวล ÷ ปริมาตร)',
    explanationTh: 'น้ำบริสุทธิ์มีความหนาแน่น 1 g/cm³ ถ้าวัตถุ D < 1 จะลอยในน้ำ, D > 1 จะจม',
    exampleTh: 'ก้อนหินมวล 150 g ปริมาตร 50 cm³ → D = 150 ÷ 50 = 3 g/cm³ (จมน้ำ)',
    trapWarningTh: 'วัตถุชนิดเดียวกันไม่ว่าก้อนเล็กหรือใหญ่ มีความหนาแน่นเท่ากันเสมอ!',
  },
  {
    id: 'fc_sci_ohm_circuit',
    category: 'science_core',
    subject: 'science',
    frontTitleTh: 'วงจรไฟฟ้าอนุกรม vs ขนาน',
    formulaDisplay: 'อนุกรม: I เท่ากัน, ขาด 1 ดับหมด  |  ขนาน: V เท่ากัน, ขาด 1 ที่เหลือยังติด',
    explanationTh: 'เครื่องใช้ไฟฟ้าในบ้านต่อแบบ “ขนาน” เพื่อให้เปิด-ปิดแยกกันได้และรับแรงดันเท่ากัน',
    exampleTh: 'ต่อหลอดไฟ 2 ดวงแบบขนานกับถ่าน 6V → แต่ละดวงได้แรงดันเต็ม 6V สว่างเท่าเดิม',
    trapWarningTh: 'ต่อเซลล์ไฟฟ้า (ถ่าน) แบบอนุกรม แรงดันรวมจะเพิ่มขึ้น (1.5 + 1.5 = 3V)',
  },
  {
    id: 'fc_sci_force_weight',
    category: 'science_core',
    subject: 'science',
    frontTitleTh: 'แรงลัพธ์ และ น้ำหนัก (Weight)',
    formulaDisplay: 'W = m × g  (g ≈ 10 m/s² บนโลก)  |  แรงทิศเดียวกันบวกกัน, ตรงข้ามลบกัน',
    explanationTh: 'มวล (kg) คงที่ทุกที่ในเอกภพ แต่น้ำหนัก (นิวตัน: N) เปลี่ยนตามแรงโน้มถ่วงของดาว',
    exampleTh: 'วัตถุมวล 5 kg บนโลกมีน้ำหนัก 5 × 10 = 50 นิวตัน (บนดวงจันทร์เหลือ ~1/6)',
    trapWarningTh: 'มวลมีหน่วยเป็น กิโลกรัม (kg) แต่น้ำหนักเป็นแรง มีหน่วยเป็น นิวตัน (N)',
  },
  {
    id: 'fc_sci_moon_eclipse',
    category: 'science_core',
    subject: 'science',
    frontTitleTh: 'สุริยุปราคา vs จันทรุปราคา',
    formulaDisplay: 'สุริยุปราคา: อาทิตย์ — จันทร์ — โลก (แรม 15 ค่ำ) | จันทรุปราคา: อาทิตย์ — โลก — จันทร์ (ขึ้น 15 ค่ำ)',
    explanationTh: 'จำง่ายๆ: “สุริยะ” ดวงจันทร์บังอาทิตย์ (กลางวัน) | “จันทรา” โลกบังจันทร์ (กลางคืนวันเพ็ญ)',
    exampleTh: 'วันลอยกระทง (ขึ้น 15 ค่ำ) อาจเกิดจันทรุปราคาได้ แต่เกิดสุริยุปราคาไม่ได้',
    trapWarningTh: 'สุริยุปราคาเกิดเฉพาะวันเดือนดับ (แรม 15 ค่ำ) เท่านั้น',
  },
];

/* ============================================================================
 * 3. MENTAL MATH SPRINT QUESTION GENERATOR (2-Minute Speed Drill)
 * ============================================================================ */

export type MentalMathLevel = 1 | 2 | 3 | 4;

export interface MentalMathQuestion {
  id: string;
  level: MentalMathLevel;
  prompt: string;
  answerText: string;
  choices: string[];
  correctIndex: number;
  trickTh: string;
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffleChoices(correct: string, distractors: string[]): { choices: string[]; correctIndex: number } {
  const unique = new Set<string>([correct]);
  for (const d of distractors) {
    if (d !== correct) unique.add(d);
    if (unique.size >= 4) break;
  }
  let guard = 1;
  while (unique.size < 4) {
    const num = Number(correct);
    if (Number.isFinite(num)) {
      unique.add(String(num + guard * 2));
    } else {
      unique.add(`${correct} (${guard})`);
    }
    guard++;
  }
  const arr = Array.from(unique).slice(0, 4);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return { choices: arr, correctIndex: arr.indexOf(correct) };
}

export function generateMentalMathQuestion(level: MentalMathLevel, seq = 0): MentalMathQuestion {
  const id = `mm_${level}_${seq}_${Math.random().toString(36).slice(2, 7)}`;

  if (level === 1) {
    const isAdd = Math.random() < 0.55;
    if (isAdd) {
      const a = randInt(14, 89);
      const b = randInt(12, 68);
      const ans = a + b;
      const { choices, correctIndex } = shuffleChoices(String(ans), [
        String(ans + 10),
        String(Math.max(1, ans - 10)),
        String(ans + 2),
        String(Math.max(1, ans - 1)),
      ]);
      return {
        id,
        level,
        prompt: `${a} + ${b} = ?`,
        answerText: String(ans),
        choices,
        correctIndex,
        trickTh: `แยกหลักสิบกับหลักหน่วย: (${Math.floor(a / 10) * 10} + ${Math.floor(b / 10) * 10}) + (${a % 10} + ${b % 10}) = ${ans}`,
      };
    }
    const a = randInt(45, 130);
    const b = randInt(13, Math.min(a - 5, 69));
    const ans = a - b;
    const { choices, correctIndex } = shuffleChoices(String(ans), [
      String(ans + 10),
      String(Math.max(1, ans - 10)),
      String(ans + 2),
      String(Math.max(1, ans - 2)),
    ]);
    return {
      id,
      level,
      prompt: `${a} − ${b} = ?`,
      answerText: String(ans),
      choices,
      correctIndex,
      trickTh: `ลบหลักสิบก่อนแล้วค่อยลบหลักหน่วย: ${a} − ${Math.floor(b / 10) * 10} = ${a - Math.floor(b / 10) * 10} แล้วลบ ${b % 10} ได้ ${ans}`,
    };
  }

  if (level === 2) {
    const isMul = Math.random() < 0.6;
    if (isMul) {
      const a = randInt(4, 15);
      const b = randInt(3, 12);
      const ans = a * b;
      const { choices, correctIndex } = shuffleChoices(String(ans), [
        String(ans + a),
        String(Math.max(1, ans - b)),
        String(ans + 10),
        String(Math.max(1, ans - a)),
      ]);
      return {
        id,
        level,
        prompt: `${a} × ${b} = ?`,
        answerText: String(ans),
        choices,
        correctIndex,
        trickTh: `คิดทีละส่วนได้: ${a} × ${b} = ${ans}`,
      };
    }
    const divisor = randInt(3, 12);
    const quotient = randInt(4, 15);
    const dividend = divisor * quotient;
    const { choices, correctIndex } = shuffleChoices(String(quotient), [
      String(quotient + 1),
      String(Math.max(1, quotient - 1)),
      String(quotient + 2),
      String(quotient + 3),
    ]);
    return {
      id,
      level,
      prompt: `${dividend} ÷ ${divisor} = ?`,
      answerText: String(quotient),
      choices,
      correctIndex,
      trickTh: `ทวนด้วยสูตรคูณแม่ ${divisor}: ${divisor} × ${quotient} = ${dividend}`,
    };
  }

  if (level === 3) {
    const kind = randInt(0, 2);
    if (kind === 0) {
      // Percent of clean number
      const pcts = [10, 20, 25, 50, 75, 30, 40];
      const pct = pcts[randInt(0, pcts.length - 1)];
      const base = randInt(2, 16) * 20;
      const ans = (pct * base) / 100;
      const { choices, correctIndex } = shuffleChoices(String(ans), [
        String(ans + 10),
        String(Math.max(2, ans - 10)),
        String(ans + 5),
        String(ans * 2),
      ]);
      return {
        id,
        level,
        prompt: `${pct}% ของ ${base} เท่ากับเท่าไร?`,
        answerText: String(ans),
        choices,
        correctIndex,
        trickTh: `หา 10% ของ ${base} คือ ${base / 10} แล้วปรับสัดส่วนให้ตรง ${pct}% ได้ ${ans}`,
      };
    }
    if (kind === 1) {
      // Fraction of a number
      const fracs: Array<{ n: number; d: number; label: string }> = [
        { n: 1, d: 4, label: '1/4' },
        { n: 3, d: 4, label: '3/4' },
        { n: 2, d: 5, label: '2/5' },
        { n: 3, d: 5, label: '3/5' },
        { n: 2, d: 3, label: '2/3' },
        { n: 5, d: 6, label: '5/6' },
      ];
      const f = fracs[randInt(0, fracs.length - 1)];
      const mult = randInt(2, 9);
      const whole = f.d * mult;
      const ans = f.n * mult;
      const { choices, correctIndex } = shuffleChoices(String(ans), [
        String(ans + f.n),
        String(Math.max(1, ans - mult)),
        String(ans + mult),
        String(ans + 2),
      ]);
      return {
        id,
        level,
        prompt: `${f.label} ของ ${whole} เท่ากับเท่าไร?`,
        answerText: String(ans),
        choices,
        correctIndex,
        trickTh: `นำ ${whole} ÷ ${f.d} = ${mult} ก่อน แล้วคูณเศษ ${f.n} ได้ ${ans}`,
      };
    }
    // Decimal quick multiply
    const decs = [0.5, 1.5, 2.5, 0.2, 0.25];
    const dVal = decs[randInt(0, decs.length - 1)];
    const mult = dVal === 0.25 ? randInt(2, 12) * 4 : randInt(2, 12) * 2;
    const ans = Math.round(dVal * mult * 100) / 100;
    const { choices, correctIndex } = shuffleChoices(String(ans), [
      String(ans + 1),
      String(Math.max(0.5, ans - 1)),
      String(ans + 2),
      String(ans * 2),
    ]);
    return {
      id,
      level,
      prompt: `${dVal} × ${mult} = ?`,
      answerText: String(ans),
      choices,
      correctIndex,
      trickTh: `คิดแบบเศษส่วนช่วยไวขึ้น (${dVal} × ${mult} = ${ans})`,
    };
  }

  // Level 4: M.1 Mixed Rapid Solver (Order of ops, simple equation, unit conversion)
  const kind = randInt(0, 2);
  if (kind === 0) {
    const a = randInt(5, 25);
    const b = randInt(3, 9);
    const c = randInt(2, 8);
    const ans = a + b * c;
    const trap = (a + b) * c;
    const { choices, correctIndex } = shuffleChoices(String(ans), [
      String(trap),
      String(ans + c),
      String(Math.max(1, ans - b)),
    ]);
    return {
      id,
      level,
      prompt: `${a} + ${b} × ${c} = ?`,
      answerText: String(ans),
      choices,
      correctIndex,
      trickTh: `ต้องทำคูณก่อนบวก! ${b} × ${c} = ${b * c} แล้วค่อยบวก ${a} ได้ ${ans}`,
    };
  }
  if (kind === 1) {
    const coef = randInt(2, 6);
    const xVal = randInt(3, 12);
    const add = randInt(4, 15);
    const rhs = coef * xVal + add;
    const { choices, correctIndex } = shuffleChoices(String(xVal), [
      String(xVal + 1),
      String(Math.max(1, xVal - 1)),
      String(xVal + 2),
      String(xVal + coef),
    ]);
    return {
      id,
      level,
      prompt: `ถ้า ${coef}x + ${add} = ${rhs} แล้ว x เท่ากับเท่าไร?`,
      answerText: String(xVal),
      choices,
      correctIndex,
      trickTh: `ย้าย +${add} ไปลบ: ${rhs} − ${add} = ${rhs - add} แล้วหาร ${coef} ได้ x = ${xVal}`,
    };
  }
  const liters = randInt(2, 9) * 0.5;
  const ml = Math.round(liters * 1000);
  const { choices, correctIndex } = shuffleChoices(`${ml} มล.`, [
    `${ml / 10} มล.`,
    `${ml * 10} มล.`,
    `${ml + 500} มล.`,
  ]);
  return {
    id,
    level,
    prompt: `${liters} ลิตร เท่ากับกี่มิลลิลิตร?`,
    answerText: `${ml} มล.`,
    choices,
    correctIndex,
    trickTh: `1 ลิตร = 1,000 มิลลิลิตร → ${liters} × 1,000 = ${ml} มล.`,
  };
}

/* ============================================================================
 * 4. SMART MISTAKE FIXER FALLBACK TRAP BANK (Used when wrongBook < 5 items)
 * ============================================================================ */

/**
 * Public shape delivered to the browser BEFORE the student answers.
 * It must never carry the answer key: no correctIndex and no explanation.
 * The server judges the first answer (mistake-fixer/check) and only then
 * reveals correctChoiceText + explanationTh.
 */
export interface MistakeFixerItem {
  questionId: string;
  subject: 'math' | 'science' | 'english' | 'thai' | 'social';
  topic: string;
  questionText: string;
  choices: [string, string, string, string];
  hints: [string, string];
  source: 'wrong_book' | 'high_yield_trap';
  wrongCount: number;
  /** True when today's (Asia/Bangkok) first answer is already locked. */
  answeredToday?: boolean;
}

/**
 * Fallback trap bank with its answer key. This is a public, fixed trap set
 * (not protected-bank questions); the server still judges answers itself
 * and the panel strips the key fields before putting an item in the queue.
 */
export interface MistakeFixerFallbackItem extends MistakeFixerItem {
  correctIndex: number;
  explanationTh: string;
}

export const MISTAKE_FIXER_FALLBACK_ITEMS: readonly MistakeFixerFallbackItem[] = [
  {
    questionId: 'trap_math_01',
    subject: 'math',
    topic: 'ลำดับการคำนวณ (PEMDAS)',
    questionText: 'ค่าของ 20 − 4 × 3 + 2 เท่ากับข้อใด?',
    choices: ['50', '10', '6', '14'],
    correctIndex: 1,
    hints: [
      'ต้องทำเครื่องหมายคูณ (4 × 3) ก่อนการลบและการบวกเสมอ',
      '4 × 3 = 12 → เหลือ 20 − 12 + 2 ให้คำนวณจากซ้ายไปขวา',
    ],
    explanationTh: 'ทำ 4 × 3 = 12 ก่อน จากนั้น 20 − 12 = 8 และ 8 + 2 = 10',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_math_02',
    subject: 'math',
    topic: 'พื้นที่วงกลม (รัศมี vs เส้นผ่านศูนย์กลาง)',
    questionText: 'วงกลมมีเส้นผ่านศูนย์กลางยาว 14 ซม. จะมีพื้นที่กี่ตารางเซนติเมตร? (π ≈ 22/7)',
    choices: ['616 ตร.ซม.', '154 ตร.ซม.', '44 ตร.ซม.', '88 ตร.ซม.'],
    correctIndex: 1,
    hints: [
      'โจทย์ให้ “เส้นผ่านศูนย์กลาง” มา ไม่ใช่รัศมี! ต้องหาร 2 ก่อนเพื่อหา r',
      'r = 14 ÷ 2 = 7 ซม. → แทนสูตร พื้นที่ = (22/7) × 7 × 7',
    ],
    explanationTh: 'รัศมี r = 7 ซม. พื้นที่ = (22/7) × 7 × 7 = 22 × 7 = 154 ตร.ซม.',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_math_03',
    subject: 'math',
    topic: 'ร้อยละ ลดราคาซ้อน',
    questionText: 'เสื้อราคา 500 บาท ลดราคา 20% จากนั้นลูกค้าใช้คูปองลดเพิ่มอีก 10% จากราคาที่ลดแล้ว ต้องจ่ายเงินกี่บาท?',
    choices: ['350 บาท', '360 บาท', '380 บาท', '400 บาท'],
    correctIndex: 1,
    hints: [
      'ลด 20% แล้วลดเพิ่ม 10% ไม่เท่ากับลด 30% ทันที ต้องคิดทีละขั้น',
      'ขั้นที่ 1: 500 ลด 20% เหลือ 400 บาท → ขั้นที่ 2: ลดอีก 10% ของ 400 คือ 40 บาท',
    ],
    explanationTh: 'ลด 20% เหลือ 400 บาท จากนั้นลดอีก 10% ของ 400 (= 40 บาท) เหลือ 400 − 40 = 360 บาท',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_math_04',
    subject: 'math',
    topic: 'บัญญัติไตรยางศ์ผกผัน',
    questionText: 'ช่าง 6 คนทาสีบ้านเสร็จใน 8 วัน ถ้าเพิ่มช่างเป็น 12 คน (ทำงานเท่ากัน) จะเสร็จในกี่วัน?',
    choices: ['16 วัน', '6 วัน', '4 วัน', '2 วัน'],
    correctIndex: 2,
    hints: [
      'คนมากขึ้น → จำนวนวันต้อง “น้อยลง” เป็นบัญญัติไตรยางศ์แปรผกผัน',
      'จำนวนคนเพิ่มขึ้น 2 เท่า (6 → 12) ดังนั้นเวลาจะลดลงครึ่งหนึ่ง (8 ÷ 2)',
    ],
    explanationTh: 'งานทั้งหมด = 6 × 8 = 48 คน-วัน เมื่อใช้ 12 คน จะใช้เวลา 48 ÷ 12 = 4 วัน',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_math_05',
    subject: 'math',
    topic: 'แปลงหน่วยพื้นที่',
    questionText: 'ห้องเรียนมีพื้นที่ 2 ตารางเมตร คิดเป็นกี่ตารางเซนติเมตร?',
    choices: ['200 ตร.ซม.', '2,000 ตร.ซม.', '20,000 ตร.ซม.', '200,000 ตร.ซม.'],
    correctIndex: 2,
    hints: [
      '1 เมตร = 100 ซม. ดังนั้น 1 ตร.ม. = 100 ซม. × 100 ซม.',
      '1 ตร.ม. = 10,000 ตร.ซม. → ดังนั้น 2 ตร.ม. = 2 × 10,000',
    ],
    explanationTh: '1 ตร.ม. = 100 × 100 = 10,000 ตร.ซม. ดังนั้น 2 ตร.ม. = 20,000 ตร.ซม.',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_sci_01',
    subject: 'science',
    topic: 'ความหนาแน่นของสาร',
    questionText: 'แท่งไม้แท่งหนึ่งมีความหนาแน่น 0.6 g/cm³ ถ้าตัดแท่งไม้นี้ออกเป็น 2 ท่อนเท่าๆ กัน แต่ละท่อนจะมีความหนาแน่นเท่าไร?',
    choices: ['0.3 g/cm³', '0.6 g/cm³', '1.2 g/cm³', 'ขึ้นอยู่กับปริมาณน้ำ'],
    correctIndex: 1,
    hints: [
      'ความหนาแน่นเป็นสมบัติเฉพาะตัวของชนิดสาร ไม่ได้เปลี่ยนตามขนาดชิ้น',
      'เมื่อตัดครึ่ง ทั้งมวล (m) และปริมาตร (V) ลดลงครึ่งหนึ่งพร้อมกัน อัตราส่วน m/V จึงคงเดิม',
    ],
    explanationTh: 'สารชนิดเดียวกันมีความหนาแน่นคงที่เสมอ แม้ตัดแบ่งชิ้นย่อยยังคงเท่ากับ 0.6 g/cm³',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_sci_02',
    subject: 'science',
    topic: 'วงจรไฟฟ้าขนาน',
    questionText: 'ถ้าต่อหลอดไฟ 3 ดวงแบบขนาน แล้วหลอดไฟดวงที่ 2 ขาด หลอดไฟดวงที่ 1 และ 3 จะเป็นอย่างไร?',
    choices: ['ดับทั้งหมดทุกดวง', 'ยังสว่างอยู่ตามปกติ', 'สว่างลดลงครึ่งหนึ่ง', 'ระเบิดทันที'],
    correctIndex: 1,
    hints: [
      'ในวงจรขนาน กระแสไฟฟ้าแยกไหลหลายเส้นทาง อิสระต่อกัน',
      'เมื่อเส้นทางที่ 2 ขาด กระแสไฟฟ้ายังคงไหลผ่านเส้นทางของหลอดที่ 1 และ 3 ได้ครบวงจร',
    ],
    explanationTh: 'วงจรขนานมีทางเดินกระแสแยกกัน หลอดที่ 1 และ 3 จึงยังรับแรงดันเต็มและสว่างตามปกติ',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
  {
    questionId: 'trap_sci_03',
    subject: 'science',
    topic: 'ข้างขึ้น-ข้างแรม & อุปราคา',
    questionText: 'ปรากฏการณ์ “จันทรุปราคา” เกิดขึ้นได้เฉพาะในวันใดของปฏิทินจันทรคติ?',
    choices: ['วันขึ้น 8 ค่ำ', 'วันขึ้น 15 ค่ำ (วันเพ็ญ)', 'วันแรม 8 ค่ำ', 'วันแรม 15 ค่ำ (วันเดือนดับ)'],
    correctIndex: 1,
    hints: [
      'จันทรุปราคาเกิดเมื่อ “โลก” อยู่ตรงกลางระหว่างดวงอาทิตย์กับดวงจันทร์',
      'ตำแหน่งที่โลกอยู่ตรงกลางคือคืนที่เรามองเห็นดวงจันทร์เต็มดวง (วันเพ็ญ)',
    ],
    explanationTh: 'จันทรุปราคาเกิดเมื่อ ดวงอาทิตย์ — โลก — ดวงจันทร์ เรียงตรงกันในคืนวันขึ้น 15 ค่ำ',
    source: 'high_yield_trap',
    wrongCount: 1,
  },
];

/* ============================================================================
 * 5. USER LEARNING SUITE PROGRESS STATE
 * ============================================================================ */

export interface MistakeProgressEntry {
  consecutiveCorrect: number;
  totalAttempts: number;
  graduated: boolean;
  lastPracticedAt: string;
}

export interface ScienceLabStateEntry {
  passed: boolean;
  challengesCleared: number;
  passedAt: string;
}

export const EXTRA_FUN_LAB_STAGE_IDS = [
  'thai_sound',
  'thai_royal',
  'thai_idiom',
  'soc_geo',
  'soc_hist',
  'soc_civic',
  'apt_series',
  'apt_spatial',
  'apt_analogy',
  'apt_logic',
  'apt_calendar',
  'apt_quant',
] as const;

export type ExtraFunLabStageId = (typeof EXTRA_FUN_LAB_STAGE_IDS)[number];

export interface ExtraFunLabStageRecord {
  bestScore: number;
  total: number;
  stars: number;
  updatedAt?: string;
}

export function computeExtraFunLabStars(score: number, total: number): number {
  if (total <= 0) return 0;
  const pct = Math.round((score / total) * 100);
  if (pct >= 85) return 3;
  if (pct >= 60) return 2;
  if (pct > 0) return 1;
  return 0;
}

export function mergeExtraFunLabRecord(
  prev: ExtraFunLabStageRecord | undefined,
  score: number,
  total: number,
  nowIso?: string
): ExtraFunLabStageRecord {
  const safeTotal = Math.max(1, Math.min(50, Math.round(total) || 1));
  const safeScore = Math.max(0, Math.min(safeTotal, Math.round(score) || 0));
  const stars = computeExtraFunLabStars(safeScore, safeTotal);
  const prevStars = prev ? Math.max(0, Math.min(3, Math.round(prev.stars) || 0)) : 0;
  const prevBest = prev ? Math.max(0, Math.round(prev.bestScore) || 0) : 0;
  const prevTotal = prev ? Math.max(1, Math.round(prev.total) || safeTotal) : safeTotal;
  const useNewRatio = prev
    ? safeScore / safeTotal >= prevBest / prevTotal
    : true;
  return {
    bestScore: useNewRatio ? safeScore : prevBest,
    total: useNewRatio ? safeTotal : prevTotal,
    stars: Math.max(prevStars, stars),
    updatedAt: nowIso ?? prev?.updatedAt ?? '',
  };
}

export interface UserLearningSuiteProgress {
  uid: string;
  masteredFlashcardIds: string[];
  flashcardMilestonesClaimed: number[]; // e.g., [12, 24]
  mentalMathBestScore: number;
  mentalMathTotalRuns: number;
  mentalMathRewardedDate: string; // YYYY-MM-DD (Bangkok)
  mentalMathRewardedRunsToday: number;
  mistakeProgress: Record<string, MistakeProgressEntry>;
  graduatedMistakeIds: string[];
  scienceLabs: Record<ScienceVisualLabId, ScienceLabStateEntry>;
  scienceAllCompletedBonusClaimed: boolean;
  extraFunLabRecords: Record<string, ExtraFunLabStageRecord>;
  sprint30Records: Record<string, Sprint30DayRecord>;
  updatedAt: string;
}

export function createDefaultLearningSuiteProgress(uid: string): UserLearningSuiteProgress {
  return {
    uid,
    masteredFlashcardIds: [],
    flashcardMilestonesClaimed: [],
    mentalMathBestScore: 0,
    mentalMathTotalRuns: 0,
    mentalMathRewardedDate: '',
    mentalMathRewardedRunsToday: 0,
    mistakeProgress: {},
    graduatedMistakeIds: [],
    scienceLabs: {
      circuit_lab: { passed: false, challengesCleared: 0, passedAt: '' },
      density_lab: { passed: false, challengesCleared: 0, passedAt: '' },
      astronomy_lab: { passed: false, challengesCleared: 0, passedAt: '' },
    },
    scienceAllCompletedBonusClaimed: false,
    extraFunLabRecords: {},
    sprint30Records: {},
    updatedAt: '',
  };
}

export function normalizeLearningSuiteProgress(
  uid: string,
  raw: unknown
): UserLearningSuiteProgress {
  const base = createDefaultLearningSuiteProgress(uid);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;

  const validCardSet = new Set(FORMULA_FLASHCARDS.map((c) => c.id));
  if (Array.isArray(r.masteredFlashcardIds)) {
    base.masteredFlashcardIds = Array.from(
      new Set(
        r.masteredFlashcardIds.filter(
          (id): id is string => typeof id === 'string' && validCardSet.has(id)
        )
      )
    );
  }
  if (Array.isArray(r.flashcardMilestonesClaimed)) {
    base.flashcardMilestonesClaimed = Array.from(
      new Set(
        r.flashcardMilestonesClaimed
          .map((n) => Number(n))
          .filter((n) => n === 12 || n === 24)
      )
    );
  }
  base.mentalMathBestScore = Math.max(0, Math.round(Number(r.mentalMathBestScore) || 0));
  base.mentalMathTotalRuns = Math.max(0, Math.round(Number(r.mentalMathTotalRuns) || 0));
  base.mentalMathRewardedDate =
    typeof r.mentalMathRewardedDate === 'string' ? r.mentalMathRewardedDate.slice(0, 16) : '';
  base.mentalMathRewardedRunsToday = Math.max(
    0,
    Math.round(Number(r.mentalMathRewardedRunsToday) || 0)
  );

  if (r.mistakeProgress && typeof r.mistakeProgress === 'object') {
    const mp = r.mistakeProgress as Record<string, unknown>;
    const entries = Object.entries(mp).slice(0, 400);
    for (const [qid, val] of entries) {
      if (!val || typeof val !== 'object') continue;
      const v = val as Record<string, unknown>;
      const cc = Math.max(0, Math.min(10, Math.round(Number(v.consecutiveCorrect) || 0)));
      const grad = Boolean(v.graduated || cc >= 2);
      base.mistakeProgress[qid] = {
        consecutiveCorrect: cc,
        totalAttempts: Math.max(0, Math.round(Number(v.totalAttempts) || 0)),
        graduated: grad,
        lastPracticedAt: typeof v.lastPracticedAt === 'string' ? v.lastPracticedAt.slice(0, 40) : '',
      };
    }
  }
  if (Array.isArray(r.graduatedMistakeIds)) {
    base.graduatedMistakeIds = Array.from(
      new Set(
        r.graduatedMistakeIds
          .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120)
          .slice(0, 400)
      )
    );
  }

  if (r.scienceLabs && typeof r.scienceLabs === 'object') {
    const sl = r.scienceLabs as Record<string, unknown>;
    for (const labId of SCIENCE_VISUAL_LAB_IDS) {
      const item = sl[labId];
      if (item && typeof item === 'object') {
        const it = item as Record<string, unknown>;
        const cleared = Math.max(0, Math.min(10, Math.round(Number(it.challengesCleared) || 0)));
        base.scienceLabs[labId] = {
          passed: Boolean(it.passed || cleared >= 3),
          challengesCleared: cleared,
          passedAt: typeof it.passedAt === 'string' ? it.passedAt.slice(0, 40) : '',
        };
      }
    }
  }

  if (r.extraFunLabRecords && typeof r.extraFunLabRecords === 'object') {
    const allowedStageIds = new Set<string>(EXTRA_FUN_LAB_STAGE_IDS);
    const efr = r.extraFunLabRecords as Record<string, unknown>;
    for (const [stageId, val] of Object.entries(efr)) {
      if (!allowedStageIds.has(stageId) || !val || typeof val !== 'object') continue;
      const v = val as Record<string, unknown>;
      const total = Math.max(1, Math.min(50, Math.round(Number(v.total) || 8)));
      const bestScore = Math.max(0, Math.min(total, Math.round(Number(v.bestScore) || 0)));
      const computedStars = computeExtraFunLabStars(bestScore, total);
      const rawStars = Math.max(0, Math.min(3, Math.round(Number(v.stars) || 0)));
      base.extraFunLabRecords[stageId] = {
        bestScore,
        total,
        stars: Math.max(computedStars, rawStars),
        updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt.slice(0, 40) : '',
      };
    }
  }

  base.sprint30Records = normalizeSprint30Records(r.sprint30Records);
  base.scienceAllCompletedBonusClaimed = Boolean(r.scienceAllCompletedBonusClaimed);
  base.updatedAt = typeof r.updatedAt === 'string' ? r.updatedAt.slice(0, 40) : '';
  return base;
}
