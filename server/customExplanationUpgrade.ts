import type { DatabaseSync } from 'node:sqlite';

/**
 * Detailed step-by-step explanations for custom (non-seed) questions of every subject
 * restored from Turso overrides: admin-created questions and persisted
 * DYNAMIC_* generated questions. Seed math was upgraded in rev.08 and seed science in rev.10; these
 * rows only exist in production data, so the upgrade runs at boot after
 * applyQuestionOverrides() and rewrites only the explanation column.
 *
 * Safety:
 *  - question text, choices, correct_index and QC status are untouched
 *  - the original explanation is backed up first into
 *    explanation_upgrade_backup (durable-mirrored to Turso), so the
 *    upgrade can be rolled back row by row
 *  - idempotent: rows already in the คิดก่อน/ขั้นที่/คำตอบ/ตรวจคำตอบ
 *    format are skipped, and the backup insert is INSERT OR IGNORE
 *  - rows whose stored answer cannot be verified against the choices
 *    (missing/empty correct choice, empty explanation) are left alone
 *    and counted as suspicious instead of being papered over
 *  - the diff-sync hook persists the new explanation back into the
 *    Turso override, so later boots see the upgraded text directly
 */

export const CUSTOM_MATH_EXPLANATION_MIGRATION =
  'CUSTOM_MATH_EXPLANATION_UPGRADE_20261230';
export const CUSTOM_SCIENCE_EXPLANATION_MIGRATION =
  'CUSTOM_SCIENCE_EXPLANATION_UPGRADE_20261230';
export const CUSTOM_ENGLISH_EXPLANATION_MIGRATION =
  'CUSTOM_ENGLISH_EXPLANATION_UPGRADE_20261230';
export const CUSTOM_THAI_EXPLANATION_MIGRATION =
  'CUSTOM_THAI_EXPLANATION_UPGRADE_20261230';
export const CUSTOM_SOCIAL_EXPLANATION_MIGRATION =
  'CUSTOM_SOCIAL_EXPLANATION_UPGRADE_20261230';
export const CUSTOM_APTITUDE_EXPLANATION_MIGRATION =
  'CUSTOM_APTITUDE_EXPLANATION_UPGRADE_20261230';

export type ExplanationSubject =
  | 'math' | 'science' | 'english' | 'thai' | 'social' | 'aptitude';

const CUSTOM_MIGRATION_BY_SUBJECT: Record<ExplanationSubject, string> = {
  math: CUSTOM_MATH_EXPLANATION_MIGRATION,
  science: CUSTOM_SCIENCE_EXPLANATION_MIGRATION,
  english: CUSTOM_ENGLISH_EXPLANATION_MIGRATION,
  thai: CUSTOM_THAI_EXPLANATION_MIGRATION,
  social: CUSTOM_SOCIAL_EXPLANATION_MIGRATION,
  aptitude: CUSTOM_APTITUDE_EXPLANATION_MIGRATION,
};

export interface CustomExplanationRow {
  id: string;
  subject: string;
  topic?: string | null;
  explanation: string;
  hint?: string | null;
  choices_json: string;
  correct_index: number;
}

export function isStructuredExplanation(explanation: string): boolean {
  return explanation.includes('คิดก่อน:') && explanation.includes('คำตอบ:');
}

function splitClauses(explanation: string): string[] {
  const cleaned = explanation.trim().replace(/\s+/g, ' ');
  // Split on sentence/clause boundaries the dynamic generator uses,
  // keeping every number and word of the original text.
  const parts = cleaned
    .split(/(?<=[。\.])\s+|\s+ดังนั้น\s*|\s+แล้ว\s+(?=[ก-๙])/)
    .map((part) => part.trim().replace(/^ดังนั้น\s*/, '').trim())
    .filter((part) => part.length > 0);
  return parts.length > 0 ? parts : [cleaned];
}

/**
 * Build the structured explanation, or return null when the row should
 * not be touched (already structured, or the stored answer cannot be
 * matched to a choice).
 */
export function upgradeCustomMathExplanation(
  row: CustomExplanationRow
): string | null {
  if (row.subject !== 'math') return null;
  const explanation = String(row.explanation ?? '').trim();
  if (!explanation || isStructuredExplanation(explanation)) return null;

  let choices: unknown;
  try {
    choices = JSON.parse(row.choices_json);
  } catch {
    return null;
  }
  if (!Array.isArray(choices)) return null;
  const correct = choices[row.correct_index];
  if (typeof correct !== 'string' || !correct.trim()) return null;

  const hint = String(row.hint ?? '').trim();
  const thinkFirst = hint
    ? hint
    : `อ่านโจทย์เรื่อง${row.topic ? ` ${row.topic}` : 'นี้'}ให้ชัดว่าถามอะไร แล้วทำตามลำดับขั้น`;
  const clauses = splitClauses(explanation);
  const steps = clauses
    .map((clause, index) => `ขั้นที่ ${index + 1}: ${clause}`)
    .join('\n');

  return [
    `คิดก่อน: ${thinkFirst}`,
    steps,
    `คำตอบ: ${correct.trim()}`,
    'ตรวจคำตอบ: แทนค่าที่ได้กลับไปในเงื่อนไขของโจทย์แล้วสอดคล้องกัน และหน่วยของคำตอบตรงกับที่โจทย์ถาม',
  ].join('\n');
}

const SCIENCE_TOPIC_GUIDANCE: Array<{ keys: string[]; think: string; remember: string }> = [
  {
    keys: ['แรง', 'เคลื่อนที่', 'เสียดทาน', 'โน้มถ่วง', 'เครื่องกล', 'ความดัน', 'หนาแน่น'],
    think: 'ดูทิศทางและขนาดของแรง หรือสมบัติที่ทำให้วัตถุเคลื่อนที่ ลอย หรือจม ก่อนสรุปผล',
    remember: 'แรงทิศเดียวกันเสริมกัน แรงทิศตรงข้ามหักล้างกัน และผลที่เกิดต้องสอดคล้องกับทิศของแรงลัพธ์',
  },
  {
    keys: ['สาร', 'วัสดุ', 'สถานะ', 'แยกสาร', 'กรด', 'เบส', 'ละลาย', 'สสาร', 'เคมี'],
    think: 'แยกให้ออกว่าโจทย์ถามสมบัติของสาร การเปลี่ยนสถานะ หรือการเกิดสารใหม่ แล้วใช้สมบัติที่สังเกตได้เป็นหลักตัดสิน',
    remember: 'การเปลี่ยนสถานะไม่เกิดสารใหม่ ส่วนการเปลี่ยนแปลงทางเคมีเกิดสารใหม่และมักย้อนกลับยาก',
  },
  {
    keys: ['พลังงาน', 'ความร้อน', 'แสง', 'เสียง', 'ไฟฟ้า', 'แม่เหล็ก', 'วงจร', 'เงา'],
    think: 'ระบุชนิดพลังงานหรือปรากฏการณ์ในโจทย์ก่อน แล้วดูว่าพลังงานเดินทางหรือเปลี่ยนรูปอย่างไร',
    remember: 'พลังงานไม่หายไปแต่เปลี่ยนรูปหรือถ่ายโอนได้ ส่วนแสงและเสียงต้องดูตัวกลางและทิศการเดินทางประกอบ',
  },
  {
    keys: ['โลก', 'ดาราศาสตร์', 'สุริยะ', 'ดวงจันทร์', 'ดาว', 'หิน', 'ธรณี', 'ลม', 'อากาศ', 'วัฏจักรน้ำ', 'อวกาศ'],
    think: 'ดูตำแหน่งและการเคลื่อนที่ของโลก ดวงจันทร์ ดวงอาทิตย์ หรือการเปลี่ยนแปลงของอากาศและน้ำตามลำดับเวลา',
    remember: 'ปรากฏการณ์บนท้องฟ้าและลมฟ้าอากาศเกิดจากการเคลื่อนที่และพลังงานความร้อนที่เปลี่ยนไปตามเวลาและตำแหน่ง',
  },
  {
    keys: ['กระบวนการ', 'ทดลอง', 'ตัวแปร', 'ทักษะ'],
    think: 'แยกตัวแปรต้น ตัวแปรตาม และสิ่งที่ควบคุมให้เท่ากันก่อน แล้วจึงสรุปจากผลที่วัดได้จริง',
    remember: 'การทดลองที่ยุติธรรมเปลี่ยนปัจจัยเดียว ส่วนปัจจัยอื่นควบคุมให้เท่ากัน ข้อสรุปต้องมาจากข้อมูลที่วัดได้',
  },
];

function scienceGuidance(topic: string): { think: string; remember: string } {
  const found = SCIENCE_TOPIC_GUIDANCE.find((g) => g.keys.some((k) => topic.includes(k)));
  if (found) return found;
  return {
    think: 'ดูหน้าที่ของสิ่งมีชีวิตหรือความสัมพันธ์ระหว่างสิ่งมีชีวิตกับสิ่งแวดล้อมก่อน แล้วเชื่อมกับสิ่งที่โจทย์สังเกตได้',
    remember: 'จำความสัมพันธ์เหตุและผล: สิ่งมีชีวิตเปลี่ยนไปเพราะปัจจัยหรือหน้าที่ที่เกี่ยวข้อง ไม่ใช่เพราะตัวเลือกที่ฟังดูใกล้เคียง',
  };
}

/**
 * Science version (rev.10, standard in docs/science-explanation-standard.md):
 * คิดก่อน (principle) → สังเกต → เชื่อมหลักการกับโจทย์ (original
 * explanation clauses, facts preserved) → ตัดตัวเลือกอื่น → คำตอบ →
 * ตรวจคำตอบ/หลักจำ. Same safety rules as the math transform.
 */
export function upgradeCustomScienceExplanation(
  row: CustomExplanationRow
): string | null {
  if (row.subject !== 'science') return null;
  const explanation = String(row.explanation ?? '').trim();
  if (!explanation || isStructuredExplanation(explanation)) return null;

  let choices: unknown;
  try {
    choices = JSON.parse(row.choices_json);
  } catch {
    return null;
  }
  if (!Array.isArray(choices)) return null;
  const correct = choices[row.correct_index];
  if (typeof correct !== 'string' || !correct.trim()) return null;

  const topic = String(row.topic ?? '').trim();
  const guidance = scienceGuidance(topic);
  const hint = String(row.hint ?? '').trim();
  const thinkFirst = hint && hint.length <= 160 ? hint : guidance.think;
  const clauses = splitClauses(explanation);
  const lines = [
    `คิดก่อน: ${thinkFirst}`,
    `ขั้นที่ 1 สังเกตจากโจทย์: เรื่อง${topic || 'วิทยาศาสตร์'} ให้จับเงื่อนไขสำคัญในโจทย์และสิ่งที่ถามก่อนดูตัวเลือก`,
    ...clauses.map(
      (clause, index) => `ขั้นที่ ${index + 2} เชื่อมหลักการกับโจทย์: ${clause}`
    ),
    `ขั้นที่ ${clauses.length + 2} ตัดตัวเลือกอื่น: ตัวเลือกที่เหลือไม่สอดคล้องกับหลักการและเงื่อนไขข้างต้น จึงตัดออก เหลือตัวเลือกที่ตรงเพียงข้อเดียว`,
    `คำตอบ: ${correct.trim()}`,
    `ตรวจคำตอบ: ${guidance.remember} และคำตอบที่เลือกสอดคล้องกับเงื่อนไขในโจทย์ทุกข้อ`,
  ];
  return lines.join('\n');
}

interface SubjectGuidanceGroup { keys: string[]; think: string; remember: string }
interface SubjectGuidance {
  observeLabel: string;
  connectLabel: string;
  cutText: string;
  checkSuffix: string;
  groups: SubjectGuidanceGroup[];
  fallback: SubjectGuidanceGroup;
}

const SUBJECT_GUIDANCE: Record<'english' | 'thai' | 'social' | 'aptitude', SubjectGuidance> = {
  english: {
    observeLabel: 'สังเกตสัญญาณในประโยค',
    connectLabel: 'เชื่อมหลักภาษากับโจทย์',
    cutText: 'ตัวเลือกที่เหลือไม่เข้ากับสัญญาณเวลา ประธาน หรือความหมายของบริบทข้างต้น จึงตัดออก เหลือตัวเลือกที่ตรงเพียงข้อเดียว',
    checkSuffix: 'ลองแปลประโยคที่เติมคำตอบแล้วอีกครั้ง ความหมายต้องเข้ากันและรูปคำถูกต้องตามหลักภาษา',
    groups: [
      { keys: ['reading', 'passage', 'story', 'cloze'], think: 'อ่านคำถามก่อน แล้วกลับไปหาประโยคในบทอ่านที่บอกคำตอบ อย่าเดาจากความรู้สึก', remember: 'คำตอบของการอ่านต้องมีหลักฐานอยู่ในบทอ่านเสมอ หาประโยคที่ตรงกับคำถามให้เจอก่อนเลือก' },
      { keys: ['vocabulary', 'synonym', 'antonym', 'idiom', 'phrasal', 'collocation', 'word'], think: 'ดูคำรอบข้างช่องว่างหรือคำที่ถามก่อน บริบทจะบอกว่าคำที่ต้องการหมายถึงอะไร', remember: 'จำคำศัพท์เป็นกลุ่มความหมายและดูบริบททุกครั้ง คำเดียวกันอาจแปลต่างกันตามประโยค' },
      { keys: ['conversation', 'dialogue', 'everyday', 'sign', 'notice', 'picture'], think: 'ดูสถานการณ์และคำพูดก่อนหน้า แล้วเลือกคำตอบที่สุภาพและตรงเรื่องที่คุยกัน', remember: 'บทสนทนาต้องตอบให้ตรงคำถามและสถานการณ์ คำตอบที่ไวยากรณ์ถูกแต่ไม่ตรงเรื่องถือว่าผิด' },
      { keys: ['error identification', 'error id'], think: 'ตรวจทีละส่วนของประโยค ทั้งประธาน กริยา เวลา และคำบุพบท ส่วนที่ผิดหลักคือคำตอบ', remember: 'ข้อหาจุดผิดให้ตรวจประธานกับกริยาก่อน แล้วค่อยดูเวลาและคำเชื่อม' },
      { keys: ['comparison', 'comparative', 'superlative', 'adjective'], think: 'ดูว่าโจทย์เปรียบเทียบสองสิ่งหรือที่สุดในกลุ่ม แล้วเลือกรูปคำคุณศัพท์ให้ตรงระดับ', remember: 'เปรียบเทียบสองสิ่งใช้ขั้นกว่า มี than ตามหลัง เปรียบเทียบที่สุดในกลุ่มใช้ขั้นสูงสุด มี the นำหน้า' },
      { keys: ['preposition'], think: 'ดูคำที่อยู่หน้าและหลังช่องว่าง คำบุพบทต้องเข้ากับเวลา สถานที่ หรือทิศทางในประโยค', remember: 'เวลาใช้ in กับเดือนปี on กับวัน at กับเวลาตรง ๆ สถานที่ก็ใช้หลักเดียวกันจากใหญ่ไปเล็ก' },
      { keys: ['tense', 'verb', 'passive', 'conditional', 'modal', 'gerund', 'infinitive', 'relative', 'question tag', 'subject-verb', 'grammar', 'structure', 'conjunction', 'pronoun', 'quantifier', 'noun', 'adverb'], think: 'หาสัญญาณเวลาและประธานของประโยคก่อน แล้วเลือกรูปกริยาหรือโครงสร้างให้ตรงสัญญาณนั้น', remember: 'สัญญาณเวลาบอก tense ประธานบอกว่ากริยาต้องเติม s หรือไม่ ตรวจสองจุดนี้ก่อนเสมอ' },
    ],
    fallback: { keys: [], think: 'อ่านประโยคให้ครบ หาสัญญาณสำคัญทั้งเวลา ประธาน และความหมายของบริบทก่อนดูตัวเลือก', remember: 'แปลประโยคที่เติมคำตอบแล้วต้องได้ความหมายที่เข้ากันและถูกหลักภาษา' },
  },
  thai: {
    observeLabel: 'สังเกตคำสำคัญในโจทย์',
    connectLabel: 'เชื่อมหลักภาษากับโจทย์',
    cutText: 'ตัวเลือกที่เหลือไม่ตรงหลักภาษาหรือเนื้อความข้างต้น จึงตัดออก เหลือตัวเลือกที่ตรงเพียงข้อเดียว',
    checkSuffix: 'อ่านประโยคหรือข้อความซ้ำอีกครั้ง คำตอบต้องเข้ากับหลักภาษาและความหมายของเรื่อง',
    groups: [
      { keys: ['สำนวน', 'สุภาษิต', 'คำพังเพย'], think: 'นึกภาพตามตัวอักษรของสำนวนก่อน แล้วคิดว่าคนโบราณเปรียบภาพนั้นกับเรื่องอะไร', remember: 'สำนวนไม่แปลตรงตัว ให้จำภาพเปรียบเทียบกับความหมายเป็นคู่กัน' },
      { keys: ['อ่าน', 'จับใจความ', 'วิเคราะห์', 'สรุปความ'], think: 'อ่านคำถามก่อน แล้วกลับไปหาประโยคในเรื่องที่บอกคำตอบ แยกใจความหลักออกจากรายละเอียด', remember: 'คำตอบการอ่านต้องอ้างอิงจากเนื้อเรื่อง ไม่เติมความคิดของตัวเองลงไป' },
      { keys: ['วรรณคดี', 'บทประพันธ์', 'กลอน', 'โคลง', 'ร่าย', 'นิทาน', 'เรื่องเล่า', 'ร้อยกรอง', 'กาพย์'], think: 'ดูว่าโจทย์ถามเนื้อเรื่อง ตัวละคร หรือข้อคิด แล้วเชื่อมกับตอนที่ปรากฏในบทประพันธ์', remember: 'จำตัวละครสำคัญ เหตุการณ์หลัก และข้อคิดของเรื่องเป็นชุดเดียวกัน' },
      { keys: ['ราชาศัพท์', 'ระดับภาษา'], think: 'ดูว่าพูดถึงใครและอยู่ในสถานการณ์ใด แล้วเลือกระดับคำให้เหมาะกับบุคคลนั้น', remember: 'คำราชาศัพท์ใช้กับพระมหากษัตริย์และพระบรมวงศานุวงศ์ คำสุภาพใช้กับผู้ใหญ่ทั่วไป' },
      { keys: ['มาตราตัวสะกด', 'ไตรยางศ์', 'อักษรสามหมู่', 'วรรณยุกต์', 'คำเป็น', 'คำตาย', 'เสียง', 'สะกด', 'คำพ้อง', 'คำยืม', 'คำไทยแท้', 'ภาษาต่างประเทศ'], think: 'แยกเสียงพยัญชนะต้น สระ ตัวสะกด และวรรณยุกต์ของคำก่อน แล้วเทียบกับหลักที่โจทย์ถาม', remember: 'อักษรสามหมู่และมาตราตัวสะกดเป็นพื้นฐานการผันเสียง แยกส่วนของคำให้ได้ก่อนตัดสิน' },
      { keys: ['ชนิดของคำ', 'หลักภาษา', 'ประโยค', 'คำนาม', 'คำกริยา', 'บุพบท', 'สันธาน', 'อุทาน', 'ลักษณะนาม', 'ระดับแข่งขัน', 'โอลิมปิก'], think: 'ดูหน้าที่ของคำในประโยคก่อน คำนั้นบอกชื่อ บอกอาการ หรือเชื่อมคำอื่น', remember: 'ชนิดของคำตัดสินจากหน้าที่ในประโยค ไม่ใช่จากตัวคำอย่างเดียว คำเดียวกันทำหน้าที่ต่างกันได้' },
      { keys: ['เขียน', 'สื่อสาร', 'จดหมาย', 'รายงาน', 'เรียงความ'], think: 'ดูจุดประสงค์และผู้รับสารก่อน แล้วเลือกรูปแบบและภาษาที่เหมาะกับงานเขียนนั้น', remember: 'งานเขียนที่ดีต้องมีจุดประสงค์ชัด เรียงลำดับเรื่อง และใช้ภาษาเหมาะกับผู้อ่าน' },
    ],
    fallback: { keys: [], think: 'อ่านโจทย์ให้ชัดว่าถามหลักภาษา ความหมาย หรือเนื้อเรื่อง แล้วจับคำสำคัญก่อนดูตัวเลือก', remember: 'ตรวจคำตอบด้วยการอ่านประโยคซ้ำ คำตอบต้องเข้ากับทั้งหลักภาษาและความหมาย' },
  },
  social: {
    observeLabel: 'สังเกตเงื่อนไขในโจทย์',
    connectLabel: 'เชื่อมหลักการกับโจทย์',
    cutText: 'ตัวเลือกที่เหลือไม่สอดคล้องกับข้อเท็จจริงหรือหลักการข้างต้น จึงตัดออก เหลือตัวเลือกที่ตรงเพียงข้อเดียว',
    checkSuffix: 'คำตอบต้องสอดคล้องกับข้อเท็จจริงและเงื่อนไขในโจทย์ทุกข้อ',
    groups: [
      { keys: ['ประวัติศาสตร์', 'สมัย', 'อาณาจักร', 'รัชกาล'], think: 'เรียงเหตุการณ์ตามเวลาและดูว่าใครทำอะไรในสมัยใด ก่อนเทียบกับตัวเลือก', remember: 'จำประวัติศาสตร์เป็นเส้นเวลา เหตุการณ์ก่อนหลังเชื่อมกันเป็นเหตุและผล' },
      { keys: ['ภูมิศาสตร์', 'แผนที่', 'ภาค', 'จังหวัด', 'ทิศ', 'แม่น้ำ', 'ภูเขา'], think: 'นึกภาพตำแหน่งบนแผนที่ประเทศไทยก่อน แล้วเชื่อมกับลักษณะภูมิประเทศหรืออากาศของบริเวณนั้น', remember: 'จำภูมิภาคจากตำแหน่งบนแผนที่และลักษณะเด่นของแต่ละภาคเป็นคู่กัน' },
      { keys: ['เศรษฐศาสตร์', 'ออม', 'รายรับ', 'รายจ่าย', 'อุปสงค์', 'อุปทาน', 'ตลาด', 'เงิน'], think: 'แยกให้ออกว่าโจทย์ถามเรื่องการผลิต การบริโภค การออม หรือราคาสินค้า แล้วใช้หลักนั้นตัดสิน', remember: 'อุปสงค์คือความต้องการซื้อ อุปทานคือปริมาณขาย ราคาเปลี่ยนตามสองแรงนี้' },
      { keys: ['หน้าที่พลเมือง', 'กฎหมาย', 'ประชาธิปไตย', 'สิทธิ', 'รัฐธรรมนูญ', 'การเมือง'], think: 'ดูว่าโจทย์ถามสิทธิ หน้าที่ หรือกติกาของส่วนรวม แล้วเลือกข้อที่ไม่ละเมิดผู้อื่น', remember: 'สิทธิของเราสิ้นสุดตรงที่ไม่ละเมิดสิทธิของผู้อื่น หน้าที่พลเมืองคือทำตามกฎหมายและเคารพส่วนรวม' },
      { keys: ['ศาสนา', 'หลักธรรม', 'ศีลธรรม', 'จริยธรรม', 'พระพุทธ'], think: 'เชื่อมหลักธรรมกับสถานการณ์ในโจทย์ ดูว่าการกระทำนั้นเกิดจากความโลภ โกรธ หลง หรือความดี', remember: 'จำหลักธรรมพร้อมตัวอย่างการกระทำในชีวิตประจำวัน จะแยกแยะข้อสอบได้ง่าย' },
      { keys: ['อาเซียน', 'เอเชีย', 'โลก', 'ประเทศ'], think: 'นึกตำแหน่งและเมืองหลวงของประเทศในภูมิภาคก่อน แล้วเทียบกับเงื่อนไขในโจทย์', remember: 'จำประเทศอาเซียนคู่กับเมืองหลวงและตำแหน่งบนแผนที่เป็นชุดเดียวกัน' },
    ],
    fallback: { keys: [], think: 'จับข้อเท็จจริงสำคัญในโจทย์ก่อน ทั้งเวลา สถานที่ และบุคคล แล้วเชื่อมกับหลักการของเรื่องนั้น', remember: 'จำข้อเท็จจริงเป็นชุดที่เชื่อมกัน เวลา สถานที่ และเหตุผล ไม่ท่องแยกเป็นข้อ ๆ' },
  },
  aptitude: {
    observeLabel: 'สังเกตแบบรูปและเงื่อนไข',
    connectLabel: 'คิดทีละขั้น',
    cutText: 'ตัวเลือกที่เหลือไม่ตรงแบบรูปหรือเงื่อนไขทุกข้อข้างต้น จึงตัดออก เหลือตัวเลือกที่ตรงเพียงข้อเดียว',
    checkSuffix: 'แทนคำตอบกลับไปตรวจกับเงื่อนไขทุกข้อในโจทย์ ต้องไม่ขัดกันเลยสักข้อ',
    groups: [
      { keys: ['อนุกรม', 'แบบรูป', 'ลำดับ'], think: 'หาความต่างหรือความสัมพันธ์ระหว่างตัวที่ติดกันก่อน แบบรูปมักบวก คูณ หรือสลับกันเป็นจังหวะ', remember: 'เจออนุกรมให้เขียนผลต่างระหว่างตัวติดกันก่อนเสมอ จะเห็นจังหวะของแบบรูป' },
      { keys: ['มิติสัมพันธ์', 'ภาพ', 'รูปทรง', 'พับ', 'หมุน'], think: 'นึกภาพการหมุน พับ หรือประกอบรูปในใจทีละขั้น อย่าข้ามขั้น', remember: 'โจทย์ภาพให้ตามรอยจุดหรือด้านที่เด่นที่สุดเพียงจุดเดียว จะไม่หลงทิศ' },
      { keys: ['อุปมาอุปไมย', 'เปรียบเทียบคำ'], think: 'หาความสัมพันธ์ของคู่แรกก่อนว่าเป็นส่วนย่อยกับทั้งหมด เหตุกับผล หรือหน้าที่กับสิ่งของ', remember: 'อุปมาอุปไมยตัดสินที่ความสัมพันธ์ ไม่ใช่ที่คำคล้ายกัน' },
      { keys: ['ตรรกะ', 'เหตุผล', 'จัดอันดับ', 'เงื่อนไข', 'เรียงลำดับ', 'ปฏิทิน', 'เวลา', 'นาฬิกา', 'แก้ปัญหา', 'กลยุทธ์', 'วางแผน', 'จัดหมวดหมู่', 'จัดตาราง', 'จัดลำดับ', 'ความจริง'], think: 'เขียนเงื่อนไขทุกข้อออกมาเป็นสัญลักษณ์หรือตารางก่อน แล้วค่อยสรุป อย่าคิดในใจอย่างเดียว', remember: 'โจทย์ตรรกะต้องใช้เงื่อนไขครบทุกข้อ ข้อสรุปที่ขัดเงื่อนไขเดียวถือว่าผิด' },
      { keys: ['สัญลักษณ์', 'สมการภาพ', 'รหัส', 'เข้ารหัส'], think: 'หาค่าของสัญลักษณ์ทีละตัวจากสมการที่ง่ายที่สุดก่อน แล้วแทนกลับไปหาตัวที่เหลือ', remember: 'สมการภาพเริ่มจากแถวหรือหลักที่มีสัญลักษณ์ซ้ำกันมากที่สุด' },
      { keys: ['ตัวเลข', 'คำนวณ', 'เชิงปริมาณ', 'การนับ', 'numerical'], think: 'แยกตัวเลขในโจทย์ออกเป็นส่วน ๆ แล้วหาความสัมพันธ์ระหว่างส่วนเหล่านั้นก่อนคำนวณ', remember: 'โจทย์ตัวเลขเชาวน์มักซ่อนความสัมพันธ์ง่าย ๆ ไว้ เช่น ผลบวกหรือผลต่างที่เท่ากันทุกชุด' },
    ],
    fallback: { keys: [], think: 'อ่านเงื่อนไขให้ครบทุกข้อก่อน แล้วหาความสัมพันธ์หรือแบบรูปที่เชื่อมข้อมูลทั้งหมดเข้าด้วยกัน', remember: 'คำตอบเชาวน์ต้องผ่านเงื่อนไขทุกข้อ ตรวจซ้ำด้วยการแทนกลับเสมอ' },
  },
};

function subjectGuidance(
  subject: 'english' | 'thai' | 'social' | 'aptitude',
  topic: string
): { guidance: SubjectGuidance; group: SubjectGuidanceGroup } {
  const guidance = SUBJECT_GUIDANCE[subject];
  const lower = topic.toLowerCase();
  const group =
    guidance.groups.find((g) => g.keys.some((k) => lower.includes(k.toLowerCase()))) ??
    guidance.fallback;
  return { guidance, group };
}

function cleanHintSteps(hint: string): string {
  // Seed hints are often "ขั้นที่ 1: ... | ขั้นที่ 2: ... | ขั้นที่ 3: ..."
  // Keep every word, drop the numbering, join as one observation step.
  return hint
    .split('|')
    .map((part) => part.trim().replace(/^ขั้นที่\s*\d+\s*[:：]?\s*/, '').trim())
    .filter(Boolean)
    .join(' แล้ว ');
}

/**
 * English/Thai/social/aptitude version (rev.11, standards in
 * docs/<subject>-explanation-standard.md): คิดก่อน (principle) →
 * สังเกต (hint steps) → เชื่อมหลักการกับโจทย์ (original explanation
 * clauses, facts preserved) → ตัดตัวเลือกอื่น → คำตอบ → ตรวจคำตอบ/
 * หลักจำ. Same safety rules as the math/science transforms.
 */
export function upgradeCustomSubjectExplanation(
  row: CustomExplanationRow
): string | null {
  const subject = row.subject as ExplanationSubject;
  if (!['english', 'thai', 'social', 'aptitude'].includes(subject)) return null;
  const explanation = String(row.explanation ?? '').trim();
  if (!explanation || isStructuredExplanation(explanation)) return null;

  let choices: unknown;
  try {
    choices = JSON.parse(row.choices_json);
  } catch {
    return null;
  }
  if (!Array.isArray(choices)) return null;
  const correct = choices[row.correct_index];
  if (typeof correct !== 'string' || !correct.trim()) return null;

  const topic = String(row.topic ?? '').trim();
  const { guidance, group } = subjectGuidance(
    subject as 'english' | 'thai' | 'social' | 'aptitude',
    topic
  );
  const hint = String(row.hint ?? '').trim();
  const observe = hint
    ? cleanHintSteps(hint)
    : `เรื่อง${topic || 'นี้'} ให้จับเงื่อนไขสำคัญในโจทย์และสิ่งที่ถามก่อนดูตัวเลือก`;
  const clauses = splitClauses(explanation);
  const lines = [
    `คิดก่อน: ${group.think}`,
    `ขั้นที่ 1 ${guidance.observeLabel}: ${observe}`,
    ...clauses.map(
      (clause, index) => `ขั้นที่ ${index + 2} ${guidance.connectLabel}: ${clause}`
    ),
    `ขั้นที่ ${clauses.length + 2} ตัดตัวเลือกอื่น: ${guidance.cutText}`,
    `คำตอบ: ${correct.trim()}`,
    `ตรวจคำตอบ: ${group.remember} ${guidance.checkSuffix}`,
  ];
  return lines.join('\n');
}

export function upgradeCustomEnglishExplanation(row: CustomExplanationRow): string | null {
  return row.subject === 'english' ? upgradeCustomSubjectExplanation(row) : null;
}
export function upgradeCustomThaiExplanation(row: CustomExplanationRow): string | null {
  return row.subject === 'thai' ? upgradeCustomSubjectExplanation(row) : null;
}
export function upgradeCustomSocialExplanation(row: CustomExplanationRow): string | null {
  return row.subject === 'social' ? upgradeCustomSubjectExplanation(row) : null;
}
export function upgradeCustomAptitudeExplanation(row: CustomExplanationRow): string | null {
  return row.subject === 'aptitude' ? upgradeCustomSubjectExplanation(row) : null;
}

/** Dispatch by subject for newly generated dynamic questions. */
export function upgradeCustomExplanation(
  row: CustomExplanationRow
): string | null {
  if (row.subject === 'math') return upgradeCustomMathExplanation(row);
  if (row.subject === 'science') return upgradeCustomScienceExplanation(row);
  return upgradeCustomSubjectExplanation(row);
}

export interface CustomExplanationUpgradeSummary {
  upgraded: number;
  skippedStructured: number;
  suspicious: number;
  bySubjectCustom: Record<string, number>;
}

/**
 * Upgrade every custom row of one subject currently in
 * protected_questions. `isSeedQuestion` marks code-seed ids (already
 * upgraded in the seed bank); everything else is admin-created or
 * persisted dynamic content.
 */
export function upgradeCustomExplanationsForSubject(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean,
  subject: ExplanationSubject
): CustomExplanationUpgradeSummary {
  const summary: CustomExplanationUpgradeSummary = {
    upgraded: 0,
    skippedStructured: 0,
    suspicious: 0,
    bySubjectCustom: {},
  };
  const tableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = 'protected_questions'")
    .get() as { name: string } | undefined;
  if (!tableExists) return summary;

  db.exec(`CREATE TABLE IF NOT EXISTS explanation_upgrade_backup (
    question_id TEXT PRIMARY KEY,
    migration_key TEXT NOT NULL,
    old_explanation TEXT NOT NULL,
    backed_up_at TEXT NOT NULL
  )`);

  const rows = db
    .prepare(
      `SELECT id, subject, topic, explanation, hint, choices_json, correct_index
       FROM protected_questions`
    )
    .all() as unknown as CustomExplanationRow[];
  const customRows = rows.filter((row) => !isSeedQuestion(String(row.id)));
  for (const row of customRows) {
    summary.bySubjectCustom[row.subject] =
      (summary.bySubjectCustom[row.subject] ?? 0) + 1;
  }

  const nowIso = new Date().toISOString();
  const backupStmt = db.prepare(
    `INSERT OR IGNORE INTO explanation_upgrade_backup
       (question_id, migration_key, old_explanation, backed_up_at)
     VALUES (?, ?, ?, ?)`
  );
  const updateStmt = db.prepare(
    'UPDATE protected_questions SET explanation = ?, updated_at = ? WHERE id = ?'
  );

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of customRows) {
      if (row.subject !== subject) continue;
      if (isStructuredExplanation(String(row.explanation ?? ''))) {
        summary.skippedStructured += 1;
        continue;
      }
      const upgraded = upgradeCustomExplanation(row);
      if (!upgraded) {
        summary.suspicious += 1;
        continue;
      }
      backupStmt.run(
        String(row.id),
        CUSTOM_MIGRATION_BY_SUBJECT[subject],
        String(row.explanation),
        nowIso
      );
      updateStmt.run(upgraded, nowIso, String(row.id));
      summary.upgraded += 1;
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  if (summary.upgraded > 0 || summary.suspicious > 0) {
    console.log(
      `[custom-explanation:${subject}] upgraded=${summary.upgraded} ` +
        `alreadyStructured=${summary.skippedStructured} ` +
        `suspiciousSkipped=${summary.suspicious} ` +
        `customBySubject=${JSON.stringify(summary.bySubjectCustom)}`
    );
  }
  return summary;
}

export function upgradeCustomMathExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'math');
}

export function upgradeCustomScienceExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'science');
}

export function upgradeCustomEnglishExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'english');
}
export function upgradeCustomThaiExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'thai');
}
export function upgradeCustomSocialExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'social');
}
export function upgradeCustomAptitudeExplanations(
  db: DatabaseSync,
  isSeedQuestion: (id: string) => boolean
): CustomExplanationUpgradeSummary {
  return upgradeCustomExplanationsForSubject(db, isSeedQuestion, 'aptitude');
}
