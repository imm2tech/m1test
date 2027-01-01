/**
 * Reasoning-choice step ("เลือกวิธีคิดก่อนดูเฉลย") — client-only library.
 *
 * Scope (product rule, rev.13): ONLY practice and daily_pretest sessions get
 * this step. Every other mode (exam, full_mock, speed, adaptive, weak_point,
 * wrong_book, learning) must never show it.
 *
 * Anti-leak design:
 * - Option texts are hand-written method/principle descriptions. They never
 *   embed the question text, the choice texts, or any computed result, and
 *   they contain no digits at all, so a final numeric answer cannot appear.
 * - The correct option describes the method only (e.g. "ใช้สูตรพื้นที่วงกลม
 *   แทนรัศมีแล้วยกกำลังสองก่อนคูณ π"), never the outcome.
 * - Option ids are opaque hashes; the stored record carries no correctness
 *   flag, so nothing in local storage reveals whether the method was right
 *   (important for secure Daily Pretest). Correctness is re-derived
 *   deterministically from (question, seed) when a summary is shown.
 *
 * This module is client-only: the server never imports it, so the relative
 * import below follows normal client conventions. If it is ever shared with
 * the server, AGENTS.md import rules (extension + import type) must be
 * applied first.
 */
import type { ExamModeType, Question, ReasoningChoiceRecord } from '../types/exam';

export type ReasoningOutcome = 'known' | 'guessed' | 'wrong';

export const REASONING_OUTCOME_LABELS: Record<ReasoningOutcome, string> = {
  known: 'รู้จริง',
  guessed: 'เดาถูก',
  wrong: 'ผิด',
};

export interface ReasoningOption {
  /** Opaque deterministic id (never encodes correctness in readable form). */
  id: string;
  text: string;
  isCorrect: boolean;
  templateId: string;
}

type QuestionLike = Pick<
  Question,
  'subject' | 'topic' | 'subtopic' | 'question' | 'questionType'
>;

/* ------------------------------------------------------------------ */
/* Memorisation / recall detection — these questions skip the step.    */
/* ------------------------------------------------------------------ */

const MEMORISATION_PATTERNS: RegExp[] = [
  // วันสำคัญ / วันเดือนปี / ปฏิทิน
  /วันแม่|วันพ่อ|วันสำคัญ|วันหยุด|นักขัตฤกษ์|วันเฉลิม|วันรัฐธรรมนูญ|วันจักรี|วันปิยมหาราช|วันครู|วันเด็ก|วันสงกรานต์|วันลอยกระทง|วันเข้าพรรษา|วันออกพรรษา|วันวิสาขบูชา|วันมาฆบูชา|วันอาสาฬหบูชา|วันพระ/,
  /ตรงกับวันที่|วันที่เท่าไร|วันที่เท่าไหร่|เดือนอะไร|พ\.ศ\. ?\d|ค\.ศ\. ?\d|รัชกาลที่/,
  // ภาษาไทยท่องจำ
  /ลักษณะนาม|ราชาศัพท์|สำนวน|สุภาษิต|คำพังเพย|คำสุภาพ|สะกดคำ|คำอ่าน|อ่านว่า|เขียนอย่างไร|คำใดเขียนถูก|คำใดเขียนผิด|อักษรนำ|คำควบกล้ำ|ตัวการันต์|วรรณยุกต์|ไตรยางศ์|อักษรสามหมู่/,
  // คำศัพท์ตรงตัว (อังกฤษ/ไทย)
  /คำศัพท์|vocabulary|แปลว่า|แปลเป็น|มีความหมายว่า|หมายความว่า|ความหมายของคำ|synonym|antonym|คำเหมือน|คำตรงข้าม/,
  // ชื่อเฉพาะ / บุคคล / สถานที่ / ข้อเท็จจริงเดี่ยว
  /ชื่อเฉพาะ|เมืองหลวง|สกุลเงิน|ธงชาติ|เพลงชาติ|ใครเป็นผู้|ผู้แต่ง|ผู้ก่อตั้ง|ผู้ประดิษฐ์|ผู้ค้นพบ|ประพันธ์โดย|แต่งโดย|ตั้งอยู่ที่จังหวัด|จังหวัดใด|ประเทศใด|แม่น้ำสายใด|ภูเขา.*ชื่อ|ชื่ออะไร|ชื่อว่าอะไร/,
  // หัวข้อที่ระบุชัดว่าเป็นความจำ
  /ท่องจำ|ความจำล้วน|ข้อเท็จจริง/,
];

function questionText(q: QuestionLike): string {
  return `${q.topic ?? ''} ${q.subtopic ?? ''} ${q.question ?? ''}`;
}

export function isMemorisationQuestion(question: QuestionLike): boolean {
  const text = questionText(question);
  return MEMORISATION_PATTERNS.some((re) => re.test(text));
}

/* ------------------------------------------------------------------ */
/* Templates. Every text is digit-free and result-free by construction */
/* ------------------------------------------------------------------ */

interface ReasoningTemplate {
  id: string;
  match: (q: QuestionLike, text: string) => boolean;
  correct: string;
  distractors: [string, string, string];
}

const has = (re: RegExp) => (_q: QuestionLike, text: string) => re.test(text);

const TEMPLATES: ReasoningTemplate[] = [
  {
    id: 'circle_area',
    match: (_q, t) => /วงกลม/.test(t) && /พื้นที่/.test(t),
    correct: 'ใช้สูตรพื้นที่วงกลม แทนรัศมีแล้วยกกำลังสองก่อนคูณ π',
    distractors: [
      'ใช้สูตรเส้นรอบวง แทนรัศมีแล้วคูณ π โดยไม่ยกกำลังสอง',
      'นำเส้นผ่านศูนย์กลางไปยกกำลังสองแล้วคูณ π ทันที',
      'นำรัศมีคูณ π ก่อน แล้วค่อยยกกำลังสองผลลัพธ์ทั้งหมด',
    ],
  },
  {
    id: 'circle_circumference',
    match: (_q, t) => /วงกลม/.test(t) && /เส้นรอบวง|เส้นรอบรูป|ความยาวรอบ/.test(t),
    correct: 'ใช้สูตรเส้นรอบวง คูณ π กับเส้นผ่านศูนย์กลาง (หรือสองเท่าของรัศมี)',
    distractors: [
      'ใช้สูตรพื้นที่วงกลม ยกกำลังสองรัศมีก่อนคูณ π',
      'นำรัศมีคูณ π อย่างเดียวโดยไม่คูณสอง',
      'นำเส้นผ่านศูนย์กลางบวก π แล้วคูณสอง',
    ],
  },
  {
    id: 'percent_discount',
    match: (_q, t) =>
      /(ร้อยละ|เปอร์เซ็นต์|%|ส่วนลด|ลดราคา)/.test(t) && /(ลด|ส่วนลด|จ่าย|ราคา)/.test(t),
    correct: 'หาส่วนลดจากราคาเต็มก่อน แล้วนำไปลบออกจากราคาเต็ม',
    distractors: [
      'นำเปอร์เซ็นต์ที่ลดไปลบออกจากราคาเต็มตรง ๆ',
      'หาราคาที่ต้องจ่ายก่อน แล้วจึงบวกส่วนลดกลับเข้าไป',
      'คิดส่วนลดจากราคาหลังลด แล้วนำไปลบออกจากราคาเต็มอีกครั้ง',
    ],
  },
  {
    id: 'percent_generic',
    match: has(/ร้อยละ|เปอร์เซ็นต์|%/),
    correct: 'เทียบฐานเป็นร้อยส่วนก่อน แล้วค่อยหาส่วนที่โจทย์ถามจากฐานนั้น',
    distractors: [
      'นำตัวเลขในโจทย์มาบวกกันก่อน แล้วจึงเทียบเป็นร้อยละ',
      'ใช้ตัวเลขที่โจทย์ถามเป็นฐาน แทนที่จะใช้ปริมาณทั้งหมดเป็นฐาน',
      'หารด้วยร้อยก่อนเสมอ โดยไม่ดูว่าโจทย์ถามส่วนใดของทั้งหมด',
    ],
  },
  {
    id: 'gcd_lcm',
    match: has(/ห\.ร\.ม|ค\.ร\.น|ตัวหารร่วม|ตัวคูณร่วม|หารร่วมมาก|คูณร่วมน้อย/),
    correct: 'แยกตัวประกอบของแต่ละจำนวน แล้วเลือกตัวประกอบร่วมตามชนิดที่โจทย์ถาม',
    distractors: [
      'นำจำนวนทั้งหมดมาบวกกัน แล้วหาตัวหารของผลบวกนั้น',
      'เลือกจำนวนที่มากที่สุดในโจทย์เป็นคำตอบโดยไม่แยกตัวประกอบ',
      'คูณจำนวนทั้งหมดเข้าด้วยกันเสมอ ไม่ว่าโจทย์ถามชนิดใด',
    ],
  },
  {
    id: 'fraction',
    match: has(/เศษส่วน|จำนวนคละ|ตัวส่วน|ตัวเศษ/),
    correct: 'ทำตัวส่วนให้เท่ากันก่อน แล้วจึงดำเนินการกับตัวเศษตามเครื่องหมาย',
    distractors: [
      'บวกหรือลบตัวเศษกับตัวส่วนแยกกันทันทีโดยไม่ทำตัวส่วนให้เท่า',
      'นำตัวส่วนมาบวกกันก่อน แล้วใช้ตัวเศษเดิมเป็นคำตอบ',
      'กลับเศษเป็นส่วนของทุกจำนวนก่อน แล้วจึงบวกกัน',
    ],
  },
  {
    id: 'equation',
    // Math only: ตัวแปร also means experiment variable in science.
    match: (q, t) =>
      q.subject === 'math' && /สมการ|ตัวแปร|หาค่า\s*[xXก-ฮ]\b|แทนค่า/.test(t),
    correct: 'ย้ายพจน์ที่ไม่มีตัวแปรไปอีกข้างโดยเปลี่ยนเครื่องหมาย แล้วหารด้วยสัมประสิทธิ์ของตัวแปร',
    distractors: [
      'ย้ายพจน์ข้ามเครื่องหมายเท่ากับโดยไม่เปลี่ยนเครื่องหมาย',
      'นำตัวเลขทุกตัวในสมการมาบวกกันเป็นค่าของตัวแปร',
      'หารทั้งสมการด้วยตัวแปรก่อน แล้วจึงย้ายพจน์ตัวเลข',
    ],
  },
  {
    id: 'ratio_speed',
    match: has(/อัตราส่วน|อัตราเร็ว|ความเร็ว|ระยะทาง|สัดส่วน|แผนที่.*มาตราส่วน|มาตราส่วน/),
    correct: 'ตั้งอัตราส่วนของปริมาณที่สัมพันธ์กันให้หน่วยตรงกัน แล้วเทียบหาส่วนที่โจทย์ถาม',
    distractors: [
      'นำปริมาณทั้งสองมาบวกกันก่อน แล้วจึงแบ่งตามอัตราส่วน',
      'สลับตำแหน่งของปริมาณในอัตราส่วน แล้วเทียบหาคำตอบ',
      'ใช้ปริมาณใดปริมาณหนึ่งเป็นคำตอบโดยไม่เทียบอัตราส่วน',
    ],
  },
  {
    id: 'sequence_pattern',
    // Math/aptitude only: ลำดับ also appears in food-chain wording.
    match: (q, t) =>
      (q.subject === 'math' || q.subject === 'aptitude') &&
      /อนุกรม|แบบรูป|ลำดับ|พจน์ถัดไป|จำนวนถัดไป/.test(t),
    correct: 'หาความสัมพันธ์ระหว่างพจน์ที่ติดกันก่อน แล้วใช้กฎนั้นหาพจน์ที่โจทย์ถาม',
    distractors: [
      'นำพจน์สุดท้ายมาบวกกับพจน์แรกเป็นพจน์ถัดไปเสมอ',
      'เดาพจน์ถัดไปจากตัวเลขที่เห็นบ่อยที่สุดในลำดับ',
      'เรียงพจน์ใหม่จากน้อยไปมาก แล้วอ่านพจน์ถัดไปจากลำดับที่เรียง',
    ],
  },
  {
    id: 'food_chain',
    match: has(/โซ่อาหาร|สายใยอาหาร|ผู้ผลิต|ผู้บริโภค|ผู้ย่อยสลาย/),
    correct: 'ไล่ทิศทางการถ่ายทอดพลังงานจากสิ่งมีชีวิตที่สร้างอาหารเองไปยังผู้กินลำดับถัดไป',
    distractors: [
      'ไล่จากผู้กินลำดับสุดท้ายย้อนกลับไปหาสิ่งมีชีวิตที่สร้างอาหารเอง',
      'จัดลำดับตามขนาดของสิ่งมีชีวิตจากใหญ่ไปเล็ก',
      'จัดลำดับตามจำนวนประชากรของสิ่งมีชีวิตแต่ละชนิด',
    ],
  },
  {
    id: 'science_experiment',
    match: has(/ทดลอง|ตัวแปร|สมมติฐาน|ควบคุมการทดลอง|สังเกตผล/),
    correct: 'เทียบผลเมื่อเปลี่ยนเฉพาะตัวแปรที่ศึกษา โดยควบคุมปัจจัยอื่นให้คงที่',
    distractors: [
      'เปลี่ยนหลายปัจจัยพร้อมกัน แล้วสรุปจากผลรวมที่เกิดขึ้น',
      'สรุปผลจากครั้งที่ได้ผลมากที่สุดเพียงครั้งเดียว',
      'เทียบผลกับสิ่งที่คาดไว้ล่วงหน้า โดยไม่ดูข้อมูลที่บันทึกจริง',
    ],
  },
  {
    id: 'english_there_be',
    match: (q, t) =>
      q.subject === 'english' &&
      /there\s+(is|are|was|were)\b/i.test(t),
    correct:
      'ดูคำนามตัวแรกหลังช่องว่างว่าเป็นเอกพจน์หรือพหูพจน์ และดูว่าประโยคพูดถึงปัจจุบันหรืออดีต แล้วเลือกรูปกริยาให้ตรงทั้งจำนวนและเวลา',
    distractors: [
      'ดูคำนามตัวสุดท้ายของประโยคเป็นหลัก แล้วเลือกรูปกริยาให้ตรงกับคำนั้น',
      'แปลประโยคทีละคำ แล้วเลือกคำที่แปลว่า “มี” ตรงตัวที่สุด โดยไม่ดูจำนวนคำนาม',
      'เลือกคำที่ออกเสียงคล้ายคำข้าง ๆ ช่องว่างที่สุด',
    ],
  },
  {
    id: 'english_comparative_superlative',
    match: (q, t) =>
      q.subject === 'english' &&
      /(comparative|superlative|ขั้นกว่า|ขั้นสุด|\bthan\b|in the world|on earth|of all\b|the most\b|more than)/i.test(t),
    correct:
      'ดูว่าโจทย์เทียบแค่สองสิ่งหรือเทียบกับทั้งหมดในกลุ่ม และมองเบาะแส than กับขอบเขตกลุ่มที่เทียบ เช่น ทั้งโลกหรือทั้งห้อง แล้วเลือกรูปขั้นกว่า/ขั้นสุดให้ตรง',
    distractors: [
      'เลือกตัวเลือกที่มี than เสมอ เพราะเห็นคำว่า than อยู่ในตัวเลือก',
      'แปลคำคุณศัพท์อย่างเดียว เช่น แปลว่า “ลึก” แล้วเลือกรูปที่คุ้นตาที่สุดโดยไม่ดูว่าเทียบกับอะไร',
      'ดูคำนามตัวสุดท้ายของประโยคเป็นหลัก แล้วเลือกรูปคำให้คล้ายคำนั้น',
    ],
  },
  {
    id: 'english_articles',
    match: (q, t) =>
      q.subject === 'english' && /(article|a\/an\/the|คำนำหน้านาม|article a an the)/i.test(t),
    correct:
      'ดูคำนามหลังช่องว่างว่าเฉพาะเจาะจงหรือเคยกล่าวถึงหรือไม่ นับได้เอกพจน์หรือไม่ และฟังเสียงแรกของคำถัดไปก่อนเลือกคำนำหน้านาม',
    distractors: [
      'ใช้คำนำหน้านามแบบเฉพาะเจาะจงกับคำนามทุกคำ เพราะประโยคพูดถึงสิ่งนั้นอยู่แล้ว',
      'ดูตัวอักษรแรกอย่างเดียวว่าเป็นสระหรือไม่ โดยไม่ฟังเสียงจริงของคำถัดไป',
      'เลือกคำนำหน้านามที่สั้นที่สุดเสมอ เพราะใช้ได้กับคำนามทั่วไป',
    ],
  },
  {
    id: 'english_prepositions',
    match: (q, t) =>
      q.subject === 'english' && /(preposition|in\/on\/at|คำบุพบท|prepositions of (time|place))/i.test(t),
    correct:
      'ดูความสัมพันธ์ว่าเป็นพื้นที่หรือช่วงเวลาใหญ่ พื้นผิวหรือวันเฉพาะ หรือจุดเวลาและสถานที่เฉพาะ แล้วเลือกคำบุพบทให้ตรงระดับนั้น',
    distractors: [
      'แปลคำบุพบททุกคำว่า “ที่/ใน” แล้วใช้คำเดียวกับทุกสถานที่และทุกเวลา',
      'เลือกตามคำนามที่อยู่ข้างหน้า โดยไม่ดูว่าเป็นวัน เวลา หรือสถานที่แบบใด',
      'เลือกคำที่เคยเห็นคู่กับสถานที่นั้นบ่อยที่สุด แม้โจทย์ถามเวลาแทนสถานที่',
    ],
  },
  {
    id: 'english_question_words',
    match: (q, t) =>
      q.subject === 'english' && /(question word|wh-?question|คำถาม wh|who what where when why how)/i.test(t),
    correct:
      'ดูข้อมูลที่คำตอบต้องให้ว่าเป็นคน สถานที่ เวลา เหตุผล วิธีทำ หรือจำนวน แล้วเลือกคำถามให้ตรงชนิดข้อมูลนั้น',
    distractors: [
      'เลือกคำถามจากคำแรกของคำตอบ โดยไม่ดูว่าโจทย์ถามข้อมูลชนิดใด',
      'ใช้คำถามที่แปลว่า “อะไร” กับทุกคำถาม เพราะตอบได้กว้างที่สุด',
      'ดูกริยาในประโยคอย่างเดียว แล้วเลือกคำถามที่มักใช้คู่กับกริยานั้น',
    ],
  },
  {
    id: 'english_modal',
    match: (q, t) =>
      q.subject === 'english' && /(modal|can must should|กริยาช่วยแสดง|ความสามารถ.*บังคับ|แนะนำ.*อนุญาต)/i.test(t),
    correct:
      'ดูเจตนาของประโยคว่าเป็นความสามารถ การบังคับ คำแนะนำ หรือการขออนุญาต และจำว่ากริยาหลังช่องว่างต้องเป็นรูปเดิมไม่ผัน',
    distractors: [
      'เลือกคำที่แปลว่า “ต้อง” เสมอ เพราะประโยคมีลักษณะสั่งหรือแนะนำ',
      'ผันกริยาหลังช่องว่างตามประธาน เหมือนประโยคกริยาปกติทั่วไป',
      'ดูเวลาของประโยคอย่างเดียว โดยไม่แยกความสามารถออกจากการบังคับ',
    ],
  },
  {
    id: 'english_quantifiers',
    match: (q, t) =>
      q.subject === 'english' && /(quantifier|much\/many|some\/any|much many|คำบอกปริมาณ)/i.test(t),
    correct:
      'ดูคำนามหลังช่องว่างว่านับได้หรือนับไม่ได้ เอกพจน์หรือพหูพจน์ และประโยคเป็นบอกเล่า ปฏิเสธ หรือคำถาม แล้วเลือกคำบอกปริมาณให้ตรง',
    distractors: [
      'ดูจำนวนจริงในโจทย์อย่างเดียว ถ้ามีมากให้ใช้คำบอกปริมาณมากแบบเดียวกันทุกคำนาม',
      'เลือกคำบอกปริมาณตามคำนามตัวสุดท้ายของประโยค ไม่ใช่คำนามหลังช่องว่าง',
      'ใช้คำบอกปริมาณสำหรับประโยคบอกเล่ากับประโยคปฏิเสธและคำถามเหมือนกันหมด',
    ],
  },
  {
    id: 'english_possessive',
    match: (q, t) =>
      q.subject === 'english' && /(possessive|แสดงความเป็นเจ้าของ|คำแสดงเจ้าของ)/i.test(t),
    correct:
      'หาเจ้าของสิ่งของว่าเป็นใคร คนเดียวหรือหลายคน และดูว่ามีคำนามตามหลังช่องว่างหรือช่องว่างยืนแทนสิ่งของเอง แล้วเลือกรูปเจ้าของให้ตรง',
    distractors: [
      'เลือกรูปเจ้าของตามสิ่งของที่ถูกเป็นเจ้าของ แทนที่จะดูตัวเจ้าของ',
      'ใช้รูปเจ้าของที่มีคำนามตามหลัง กับช่องว่างที่ไม่มีคำนามตามหลังเหมือนกัน',
      'ดูเพศของสิ่งของในภาษาไทย แล้วเลือกรูปเจ้าของตามนั้น',
    ],
  },
  {
    id: 'english_pronouns',
    match: (q, t) =>
      q.subject === 'english' && /(pronoun|สรรพนาม|subject pronoun|object pronoun)/i.test(t) && !/possessive/i.test(t),
    correct:
      'ดูหน้าที่ของช่องว่างว่าเป็นประธาน กรรม หรืออยู่หลังคำบุพบท และคำนั้นแทนใคร จำนวนเท่าไร แล้วเลือกรูปสรรพนามให้ตรงหน้าที่',
    distractors: [
      'ใช้รูปประธานทุกตำแหน่ง เพราะเป็นรูปที่เห็นบ่อยที่สุดในประโยค',
      'เลือกรูปสรรพนามตามกริยาที่อยู่ใกล้ที่สุด โดยไม่ดูว่าแทนใคร',
      'แปลสรรพนามเป็นภาษาไทยอย่างเดียว แล้วเลือกรูปแรกที่แปลตรง',
    ],
  },
  {
    id: 'english_subject_verb',
    match: (q, t) =>
      q.subject === 'english' && /(subject.?verb|ประธาน.*กริยา|agreement)/i.test(t),
    correct:
      'หาประธานแท้ของประโยคโดยตัดวลีขยายที่คั่นกลางออกก่อน ดูว่าเป็นเอกพจน์หรือพหูพจน์ แล้วเลือกกริยาให้ตรงกับประธานนั้น',
    distractors: [
      'เลือกกริยาตามคำนามที่อยู่ติดช่องว่างที่สุด แม้คำนั้นเป็นเพียงวลีขยาย',
      'ดูคำนามทุกคำในประโยครวมกัน ถ้ามีหลายคำให้ใช้กริยาพหูพจน์เสมอ',
      'เลือกกริยาตามเวลาของประโยคอย่างเดียว โดยไม่นับจำนวนประธาน',
    ],
  },
  {
    id: 'english_present_continuous',
    match: (q, t) =>
      q.subject === 'english' &&
      /(present continuous|กำลังเกิด|right now|at the moment|\blook!|\blisten!)/i.test(t),
    correct:
      'มองเบาะแสว่ากำลังเกิดขึ้นตอนนี้ แล้วใช้กริยาช่วยตามประธานเอกพจน์/พหูพจน์คู่กับกริยาเติม -ing',
    distractors: [
      'ใช้กริยารูปกิจวัตร เพราะเหตุการณ์เกิดในปัจจุบันเหมือนกัน',
      'เติม -ing ที่กริยาอย่างเดียวโดยไม่ใส่กริยาช่วยตามประธาน',
      'ใช้กริยาช่วยรูปอดีต เพราะเหตุการณ์เริ่มไปแล้วก่อนพูด',
    ],
  },
  {
    id: 'english_past_simple',
    match: (q, t) =>
      q.subject === 'english' &&
      /(past simple|อดีตกาล|\byesterday\b|last (week|night|month|year|summer)|\bago\b)/i.test(t),
    correct:
      'มองคำบอกเวลาที่ผ่านไปแล้ว ใช้กริยาช่องที่สอง ระวังกริยาไม่ปกติ และถ้ามีกริยาช่วยคำถาม/ปฏิเสธให้กริยาแท้กลับเป็นรูปเดิม',
    distractors: [
      'เติม -ed ท้ายกริยาทุกคำ รวมถึงกริยาที่เปลี่ยนรูปไม่ปกติ',
      'ใช้กริยาช่องที่สองซ้ำหลังกริยาช่วยคำถามหรือปฏิเสธอีกครั้ง',
      'ดูประธานเอกพจน์แล้วเติม -s ที่กริยา แม้เวลาของประโยคผ่านไปแล้ว',
    ],
  },
  {
    id: 'english_future',
    match: (q, t) =>
      q.subject === 'english' &&
      /(future|อนาคตกาล|\btomorrow\b|next (week|month|year|summer)|going to)/i.test(t),
    correct:
      'ดูว่าเหตุการณ์ยังไม่เกิด เป็นแผนที่ตั้งใจไว้หรือการคาดการณ์/สัญญา แล้วเลือกรูปอนาคตและกริยารูปเดิมตามหลังให้ตรง',
    distractors: [
      'ใช้กริยารูปปัจจุบันเติม -s เพราะเหตุการณ์ยังไม่เกิดขึ้นจริง',
      'ผันกริยาหลังคำบอกอนาคตตามประธานอีกครั้ง',
      'ใช้รูปกำลังเกิดขึ้นตอนนี้กับทุกเหตุการณ์ในอนาคต แม้เป็นแผนที่วางไว้',
    ],
  },
  {
    id: 'english_present_simple',
    match: (q, t) =>
      q.subject === 'english' &&
      /(present simple|กิจวัตร|every (day|morning|week)|\busually\b|\balways\b|\boften\b)/i.test(t),
    correct:
      'มองเบาะแสกิจวัตรหรือความจริงทั่วไป แล้วดูประธานว่าเป็นบุรุษที่สามเอกพจน์หรือไม่ จึงตัดสินการเติม -s/-es ที่กริยา',
    distractors: [
      'เติม -s ที่กริยาทุกประโยคปัจจุบัน ไม่ว่าประธานเป็นใคร',
      'ใช้รูปกำลังเกิดขึ้น เพราะประโยคพูดถึงปัจจุบันเหมือนกัน',
      'ดูคำบอกความถี่อย่างเดียว แล้วใช้กริยารูปเดิมทุกประธาน',
    ],
  },
  {
    id: 'english_conjunctions',
    match: (q, t) =>
      q.subject === 'english' && /(conjunction|คำเชื่อม|because but so|เชื่อมประโยค)/i.test(t),
    correct:
      'อ่านประโยคทั้งสองส่วน ดูความสัมพันธ์ว่าเป็นเหตุผล ความขัดแย้ง ผลลัพธ์ หรือทางเลือก แล้วเลือกคำเชื่อมให้ตรงความสัมพันธ์นั้น',
    distractors: [
      'แปลคำเชื่อมทีละคำแล้วเลือกคำที่แปลว่า “และ” เพราะเชื่อมได้ทุกประโยค',
      'ดูประโยคส่วนแรกอย่างเดียว โดยไม่ดูว่าส่วนหลังเป็นเหตุหรือผล',
      'เลือกคำเชื่อมที่ทำให้ประโยคสั้นที่สุด แม้ความสัมพันธ์ของสองส่วนเปลี่ยนไป',
    ],
  },
  {
    id: 'english_passive',
    match: (q, t) => q.subject === 'english' && /(passive|ถูกกระทำ|กรรมวาจก)/i.test(t),
    correct:
      'ดูว่าประธานเป็นผู้กระทำหรือถูกกระทำ แล้วใช้กริยาช่วยตามเวลาและประธานคู่กับกริยาช่องที่สาม',
    distractors: [
      'ใช้กริยาช่องที่สองอย่างเดียว เพราะเหตุการณ์มักเกิดในอดีต',
      'สลับผู้กระทำกับผู้ถูกกระทำ แล้วใช้โครงสร้างประโยคปกติ',
      'เติม -ing หลังกริยาช่วย เพราะประธานกำลังได้รับผลของการกระทำ',
    ],
  },
  {
    id: 'english_conditional',
    match: (q, t) => q.subject === 'english' && /(conditional|ประโยคเงื่อนไข|if clause)/i.test(t),
    correct:
      'จับคู่ส่วนเงื่อนไขกับส่วนผลลัพธ์ ดูว่าเป็นเรื่องจริงทั่วไป เป็นไปได้ หรือสมมติตรงข้ามความจริง แล้วเลือกรูปกาลของทั้งสองส่วนให้เข้าคู่กัน',
    distractors: [
      'ใช้รูปอนาคตทั้งส่วนเงื่อนไขและส่วนผลลัพธ์ เพราะผลยังไม่เกิดขึ้น',
      'ดูส่วนผลลัพธ์อย่างเดียว แล้วใช้กาลเดียวกันในส่วนเงื่อนไขเสมอ',
      'แปลคำว่า “ถ้า” อย่างเดียว โดยไม่แยกเรื่องจริงออกจากเรื่องสมมติ',
    ],
  },
  {
    id: 'english_question_tag',
    match: (q, t) => q.subject === 'english' && /(question tag|คำถามท้ายประโยค|tag question)/i.test(t),
    correct:
      'ดูกริยาช่วยและขั้วบวก/ลบของประโยคหลัก แล้วสลับขั้วในส่วนท้ายพร้อมใช้สรรพนามแทนประธานให้ตรง',
    distractors: [
      'ใช้ขั้วเดียวกับประโยคหลักเสมอ เพราะถามเพื่อยืนยันเรื่องเดียวกัน',
      'เลือกกริยาช่วยจากกริยาแท้ โดยไม่ดูกริยาช่วยที่มีอยู่ในประโยคหลัก',
      'ทวนชื่อประธานเต็ม ๆ ในส่วนท้ายแทนการใช้สรรพนาม',
    ],
  },
  {
    id: 'english_reported_speech',
    match: (q, t) => q.subject === 'english' && /(reported speech|indirect speech|คำพูดทางอ้อม)/i.test(t),
    correct:
      'ดูว่าใครพูดกับใคร แล้วเปลี่ยนสรรพนาม กาล และคำบอกเวลา/สถานที่ให้มองจากจุดของผู้เล่า ไม่ใช่ของผู้พูดเดิม',
    distractors: [
      'คงสรรพนามและคำบอกเวลาเดิมไว้ทุกคำ เพราะเป็นคำพูดของคนเดิม',
      'ถอยกาลทุกประโยค แม้ประโยคเดิมเป็นความจริงทั่วไปที่ยังจริงอยู่',
      'เปลี่ยนเฉพาะเครื่องหมายคำพูด โดยไม่ปรับสรรพนามตามผู้เล่า',
    ],
  },
  {
    id: 'english_grammar',
    match: (q, t) =>
      q.subject === 'english' &&
      /(grammar|ไวยากรณ์|tense|verb|adjective|adverb)/i.test(t),
    correct: 'ดูหน้าที่ของช่องว่างในประโยคและคำรอบข้างทั้งสองฝั่ง แล้วเลือกรูปคำที่ทำหน้าที่นั้นได้พอดี',
    distractors: [
      'ดูเฉพาะคำที่อยู่ติดช่องว่าง โดยไม่อ่านประโยคทั้งประโยค',
      'แปลทีละคำแล้วเลือกคำที่แปลตรงตัวที่สุด โดยไม่ดูหน้าที่ของช่องว่าง',
      'เลือกรูปคำที่เห็นบ่อยที่สุดในบทเรียน แม้หน้าที่ในประโยคนี้ต่างออกไป',
    ],
  },
];

/* Generic fallbacks per subject — principle-level, never answer-shaped. */
const GENERIC_TEMPLATES: Record<string, Omit<ReasoningTemplate, 'match'>> = {
  math: {
    id: 'generic_math',
    correct: 'แยกโจทย์เป็นขั้น ๆ ว่าต้องหาอะไรก่อน แล้วคำนวณตามลำดับความสัมพันธ์ของปริมาณ',
    distractors: [
      'นำตัวเลขทุกตัวในโจทย์มาดำเนินการพร้อมกันในครั้งเดียว',
      'เลือกวิธีจากตัวเลขที่ใหญ่ที่สุดในโจทย์เป็นหลัก',
      'ลองแทนตัวเลือกทุกข้อลงไปก่อน โดยไม่วางแผนวิธีคิด',
    ],
  },
  science: {
    id: 'generic_science',
    correct: 'ใช้หลักการทางวิทยาศาสตร์เทียบกับเงื่อนไขในโจทย์ แล้วตัดตัวเลือกที่ขัดกับหลักการนั้น',
    distractors: [
      'เลือกตัวเลือกที่กล่าวถึงสิ่งที่ใหญ่ที่สุดหรือมากที่สุดเสมอ',
      'เลือกจากความคุ้นเคยของชื่อสิ่งของ โดยไม่เทียบเงื่อนไขในโจทย์',
      'เลือกตัวเลือกที่ยาวที่สุดเพราะน่าจะครบถ้วนที่สุด',
    ],
  },
  english: {
    id: 'generic_english',
    correct: 'อ่านบริบททั้งประโยค/ย่อหน้าก่อน แล้วเลือกคำตอบที่สอดคล้องกับความหมายรวม',
    distractors: [
      'แปลเฉพาะคำแรกของประโยคแล้วเลือกคำตอบทันที',
      'เลือกตัวเลือกที่มีคำซ้ำกับโจทย์มากที่สุดโดยไม่อ่านบริบท',
      'เลือกตัวเลือกที่สั้นที่สุดเสมอ',
    ],
  },
  thai: {
    id: 'generic_thai',
    correct: 'จับใจความสำคัญและจุดประสงค์ของผู้เขียนก่อน แล้วเทียบตัวเลือกกับเนื้อเรื่อง',
    distractors: [
      'เลือกตัวเลือกที่มีคำตรงกับในเรื่องมากที่สุดโดยไม่ดูใจความรวม',
      'เลือกจากรายละเอียดย่อยเพียงจุดเดียวของเรื่อง',
      'เลือกตัวเลือกที่กล่าวเกินจากเนื้อเรื่องไปมากที่สุด',
    ],
  },
  social: {
    id: 'generic_social',
    correct: 'วิเคราะห์เหตุและผลจากข้อมูลในโจทย์ แล้วเลือกข้อสรุปที่ข้อมูลสนับสนุนจริง',
    distractors: [
      'เลือกข้อสรุปจากความเห็นส่วนตัวโดยไม่ใช้ข้อมูลในโจทย์',
      'เลือกตัวเลือกที่กล่าวถึงเหตุการณ์เก่าแก่ที่สุด',
      'เลือกตัวเลือกที่ครอบคลุมทุกเรื่องมากที่สุด แม้ข้อมูลไม่สนับสนุน',
    ],
  },
  aptitude: {
    id: 'generic_aptitude',
    correct: 'หาเงื่อนไขและกฎที่ซ่อนอยู่ในโจทย์ก่อน แล้วทดสอบตัวเลือกกับกฎนั้นทีละข้อ',
    distractors: [
      'เลือกตัวเลือกแรกที่ดูใกล้เคียงโดยไม่ทดสอบกับเงื่อนไข',
      'ตัดตัวเลือกที่ยาวที่สุดออกก่อนเสมอ',
      'เลือกจากรูปแบบของตัวเลือก ไม่ใช่จากเงื่อนไขในโจทย์',
    ],
  },
};

function matchTemplate(question: QuestionLike): ReasoningTemplate | null {
  const text = questionText(question);
  for (const tpl of TEMPLATES) {
    if (tpl.match(question, text)) return tpl;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Eligibility                                                         */
/* ------------------------------------------------------------------ */

const STRUCTURED_TYPES = new Set(['step_fill', 'matching', 'ordering', 'answer_reason']);

function hasNumber(text: string): boolean {
  return /[0-9๐-๙]/.test(text);
}

/** Generic-fallback gate: only clearly reasoning/analysis questions qualify. */
function passesGenericGate(question: QuestionLike, text: string): boolean {
  switch (question.subject) {
    case 'math':
      return (
        hasNumber(text) ||
        /คำนวณ|ตรรกะ|เหตุผล|เปรียบเทียบ|มากกว่าน้อยกว่า|เรียงลำดับ|เงื่อนไข|พื้นที่|ปริมาตร|มุม|เรขาคณิต/.test(text)
      );
    case 'aptitude':
      return (
        hasNumber(text) ||
        /ตรรกะ|เหตุผล|แบบรูป|อนุกรม|เงื่อนไข|เรียงลำดับ|เปรียบเทียบ|สรุปความ|วิเคราะห์/.test(text)
      );
    case 'science':
      return (
        /ทดลอง|ตัวแปร|สมมติฐาน|โซ่อาหาร|วิเคราะห์|สรุปผล|หลักฐาน|ผลกระทบ|ถ้า.*จะเกิด/.test(text) ||
        (hasNumber(text) && /คำนวณ|อัตรา|ความเร็ว|ระยะทาง|อุณหภูมิ|วัด|หน่วย/.test(text))
      );
    case 'english':
      return /grammar|ไวยากรณ์|tense|main idea|infer|purpose|pronoun.*refer|จับใจความ|สรุป|ตีความ/i.test(
        text
      );
    case 'thai':
      return /จับใจความ|ใจความสำคัญ|วิเคราะห์|ตีความ|สรุปความ|จุดประสงค์ของผู้เขียน|อ่าน.*แล้วตอบ/.test(text);
    case 'social':
      return /วิเคราะห์|เหตุและผล|ผลกระทบ|เปรียบเทียบ|สรุป|ตีความ|แผนที่|กราฟ|ตาราง/.test(text);
    default:
      return false;
  }
}

/**
 * True only for practice / daily_pretest AND a calculation/reasoning/
 * analysis question. Memorisation questions and structured question types
 * (which already carry their own reason step) always skip.
 */
export function isReasoningChoiceEligible(
  mode: ExamModeType,
  question: QuestionLike | null | undefined
): boolean {
  if (mode !== 'practice' && mode !== 'daily_pretest') return false;
  if (!question) return false;
  if (question.questionType && STRUCTURED_TYPES.has(question.questionType)) return false;
  if (isMemorisationQuestion(question)) return false;
  if (matchTemplate(question)) return true;
  return passesGenericGate(question, questionText(question));
}

/* ------------------------------------------------------------------ */
/* Deterministic option building                                       */
/* ------------------------------------------------------------------ */

function hashString(input: string): number {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Four reasoning options (1 correct method + 3 plausible wrong methods),
 * shuffled deterministically from `seed` (callers pass `${sessionId}:${questionId}`).
 * Same seed → same order; different seed → (usually) different order.
 */
export function buildReasoningOptions(
  question: QuestionLike,
  seed: string
): ReasoningOption[] {
  const specific = matchTemplate(question);
  const generic = GENERIC_TEMPLATES[question.subject] ?? GENERIC_TEMPLATES.aptitude;
  const tpl = specific ?? generic;

  const slots: Array<{ text: string; isCorrect: boolean }> = [
    { text: tpl.correct, isCorrect: true },
    ...tpl.distractors.map((text) => ({ text, isCorrect: false })),
  ];

  const rand = mulberry32(hashString(`${seed}|${tpl.id}`));
  const order = slots.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  return order.map((slotIdx) => ({
    id: `rc-${hashString(`${seed}|${tpl.id}|${slotIdx}`).toString(36)}`,
    text: slots[slotIdx].text,
    isCorrect: slots[slotIdx].isCorrect,
    templateId: tpl.id,
  }));
}

/**
 * Re-derive whether a stored record picked the correct method.
 * Returns null when the record cannot be resolved (unknown option id).
 */
export function resolveReasoningCorrect(
  question: QuestionLike,
  seed: string,
  record: ReasoningChoiceRecord | null | undefined
): boolean | null {
  if (!record) return null;
  const found = buildReasoningOptions(question, seed).find((o) => o.id === record.optionId);
  return found ? found.isCorrect : null;
}

/* ------------------------------------------------------------------ */
/* Outcome classification + summary                                    */
/* ------------------------------------------------------------------ */

/**
 * รู้จริง = answer correct + method correct
 * เดาถูก = answer correct + method wrong
 * ผิด    = answer wrong (regardless of method)
 */
export function classifyReasoningOutcome(
  answerCorrect: boolean,
  reasoningCorrect: boolean
): ReasoningOutcome {
  if (!answerCorrect) return 'wrong';
  return reasoningCorrect ? 'known' : 'guessed';
}

export interface ReasoningSummary {
  total: number;
  known: number;
  guessed: number;
  wrong: number;
  /** Method correct regardless of final answer (extra diagnostic). */
  methodCorrect: number;
}

export function summarizeReasoningOutcomes(
  items: Array<{ answerCorrect: boolean; reasoningCorrect: boolean }>
): ReasoningSummary {
  const summary: ReasoningSummary = {
    total: items.length,
    known: 0,
    guessed: 0,
    wrong: 0,
    methodCorrect: 0,
  };
  for (const item of items) {
    summary[classifyReasoningOutcome(item.answerCorrect, item.reasoningCorrect)] += 1;
    if (item.reasoningCorrect) summary.methodCorrect += 1;
  }
  return summary;
}
