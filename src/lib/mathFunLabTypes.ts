/**
 * Shared types, curated beginner-to-M.1 Math Fun Lab curriculum, visual lab challenges,
 * 5-Stage Scaffolded Math Quest (with 3-step progressive hints), and pure gate evaluators.
 *
 * Pure TypeScript with zero browser/DOM/Node imports so both server and client import it safely.
 */

export type MathVisualLabId = 'balance_scale' | 'pizza_fraction' | 'geometry_grid';
export type MathQuestStageId = 'stage_1' | 'stage_2' | 'stage_3' | 'stage_4' | 'stage_5';

export const MATH_VISUAL_LAB_IDS: readonly MathVisualLabId[] = [
  'balance_scale',
  'pizza_fraction',
  'geometry_grid',
] as const;

export const MATH_QUEST_STAGE_IDS: readonly MathQuestStageId[] = [
  'stage_1',
  'stage_2',
  'stage_3',
  'stage_4',
  'stage_5',
] as const;

export interface MathVisualLabMeta {
  id: MathVisualLabId;
  order: number;
  titleTh: string;
  shortTitleTh: string;
  subtitleTh: string;
  conceptTh: string;
  rewardCoins: number;
}

export const MATH_VISUAL_LABS: readonly MathVisualLabMeta[] = [
  {
    id: 'balance_scale',
    order: 1,
    titleTh: 'ตาชั่งสมการ (Equation Balance)',
    shortTitleTh: 'ตาชั่งสมการ',
    subtitleTh: 'ถอดน้ำหนักและแบ่งส่วนให้สมดุลทั้งสองฝั่ง เพื่อหาค่า x ด้วยตาตัวเอง',
    conceptTh: 'สมการคือตาชั่งที่เท่ากันเสมอ ทำอะไรกับฝั่งซ้าย ต้องทำแบบเดียวกันกับฝั่งขวา',
    rewardCoins: 30,
  },
  {
    id: 'pizza_fraction',
    order: 2,
    titleTh: 'ร้านพิซซ่าเศษส่วน & ร้อยละ',
    shortTitleTh: 'พิซซ่าเศษส่วน',
    subtitleTh: 'จัดชิ้นพิซซ่าตามออเดอร์ลูกค้า เห็นความสัมพันธ์ของเศษส่วน ทศนิยม และ % ทันที',
    conceptTh: 'เศษส่วนกับร้อยละคือเรื่องเดียวกัน แค่เปลี่ยนจำนวนชิ้นทั้งหมดให้เทียบกับ 100',
    rewardCoins: 30,
  },
  {
    id: 'geometry_grid',
    order: 3,
    titleTh: 'กระดานสร้างพื้นที่ & เส้นรอบรูป',
    shortTitleTh: 'กระดานเรขาคณิต',
    subtitleTh: 'ระบายช่องตารางสร้างรูปตามขนาดพื้นที่และเส้นรอบรูปจริง ไม่ต้องท่องจำสูตร',
    conceptTh: 'พื้นที่คือจำนวนช่องด้านใน (กว้าง × ยาว) ส่วนเส้นรอบรูปคือความยาวขอบรอบนอก',
    rewardCoins: 30,
  },
] as const;

export interface MathQuestQuestion {
  id: string;
  stageId: MathQuestStageId;
  levelTag: 'พื้นฐานง่าย' | 'ฝึกคล่อง' | 'ท้าทาย ม.1';
  promptTh: string;
  visualCueTh: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  hints: [string, string, string];
  explanationTh: string;
}

export interface MathQuestStageMeta {
  id: MathQuestStageId;
  order: number;
  titleTh: string;
  shortTitleTh: string;
  subtitleTh: string;
  topicTagTh: string;
  passMinCorrect: number;
  rewardCoins: number;
  questions: MathQuestQuestion[];
}

export const MATH_QUEST_STAGES: readonly MathQuestStageMeta[] = [
  {
    id: 'stage_1',
    order: 1,
    titleTh: 'ด่าน 1 · คิดเลขเร็ว & ลำดับการคำนวณ',
    shortTitleTh: 'คิดเลขเร็ว',
    subtitleTh: 'ปูพื้นฐาน บวก ลบ คูณ หาร และกฎวงเล็บให้แม่นยำไม่หลงทาง',
    topicTagTh: 'จำนวนและการคำนวณ',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'mf_s1_q1',
        stageId: 'stage_1',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'หาผลลัพธ์ของ 25 + 15 × 2 เท่ากับเท่าไร?',
        visualCueTh: 'กฎสำคัญ: ทำคูณ (×) หรือหาร (÷) ก่อนบวก (+) และลบ (−) เสมอ',
        choices: ['80', '55', '42', '65'],
        correctIndex: 1,
        hints: [
          'อย่าบวกจากซ้ายไปขวาตรงๆ ให้มองหาเครื่องหมาย × หรือ ÷ ก่อนเสมอ',
          'ตั้งขั้นแรก: ทำ 15 × 2 ก่อน แล้วค่อยนำมาบวกกับ 25',
          '15 × 2 = 30 จากนั้นนำ 25 + 30 = 55',
        ],
        explanationTh: 'ตามลำดับการคำนวณ ต้องทำคูณก่อนบวก: 15 × 2 = 30 แล้ว 25 + 30 = 55',
      },
      {
        id: 'mf_s1_q2',
        stageId: 'stage_1',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'น้องมินมีเงิน 120 บาท ซื้อสมุด 3 เล่ม ราคาเล่มละ 25 บาท น้องมินจะเหลือเงินกี่บาท?',
        visualCueTh: 'เงินที่เหลือ = เงินตั้งต้น − (จำนวนเล่ม × ราคาต่อเล่ม)',
        choices: ['45 บาท', '55 บาท', '35 บาท', '75 บาท'],
        correctIndex: 0,
        hints: [
          'หาค่าสมุดทั้งหมดก่อน แล้วค่อยนำไปลบออกจากเงิน 120 บาท',
          'ตั้งประโยคสัญลักษณ์: 120 − (3 × 25)',
          '3 × 25 = 75 บาท จากนั้น 120 − 75 = 45 บาท',
        ],
        explanationTh: 'สมุด 3 เล่มราคา 3 × 25 = 75 บาท ดังนั้นเหลือเงิน 120 − 75 = 45 บาท',
      },
      {
        id: 'mf_s1_q3',
        stageId: 'stage_1',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'หาผลลัพธ์ของ (48 ÷ 6) + (7 × 4) เท่ากับข้อใด?',
        visualCueTh: 'มีวงเล็บ 2 ชุด → คำนวณในแต่ละวงเล็บให้เสร็จก่อน แล้วนำมาบวกกัน',
        choices: ['32', '36', '40', '28'],
        correctIndex: 1,
        hints: [
          'คิดทีละวงเล็บ: 48 ÷ 6 ได้เท่าไร และ 7 × 4 ได้เท่าไร',
          'วงเล็บแรก 48 ÷ 6 = 8 และวงเล็บหลัง 7 × 4 = 28',
          'นำผลลัพธ์มารวมกัน: 8 + 28 = 36',
        ],
        explanationTh: '48 ÷ 6 = 8 และ 7 × 4 = 28 นำมาบวกกันได้ 8 + 28 = 36',
      },
      {
        id: 'mf_s1_q4',
        stageId: 'stage_1',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'ลูกอม 84 เม็ด แบ่งใส่ถุง ถุงละ 12 เม็ดเท่าๆ กัน จะจัดได้ทั้งหมดกี่ถุง?',
        visualCueTh: 'การแบ่งของเท่าๆ กัน คือการหาร (ทั้งหมด ÷ จำนวนต่อถุง)',
        choices: ['6 ถุง', '7 ถุง', '8 ถุง', '9 ถุง'],
        correctIndex: 1,
        hints: [
          'นึกสูตรคูณแม่ 12: 12 คูณอะไรได้ 84?',
          'ตั้งประโยคสัญลักษณ์: 84 ÷ 12 = ?',
          '12 × 6 = 72 และ 12 × 7 = 84 ดังนั้นได้ 7 ถุงพอดี',
        ],
        explanationTh: '84 ÷ 12 = 7 เพราะ 12 × 7 = 84 จึงจัดได้ 7 ถุงพอดี',
      },
      {
        id: 'mf_s1_q5',
        stageId: 'stage_1',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'จำนวนใดเป็น ห.ร.ม. (ตัวหารร่วมมาก) ของ 18 และ 24?',
        visualCueTh: 'ห.ร.ม. = ตัวเลขที่มากที่สุดที่หารทั้ง 18 และ 24 ลงตัวพร้อมกัน',
        choices: ['3', '4', '6', '12'],
        correctIndex: 2,
        hints: [
          'ลองเช็กตัวเลือกทีละตัวว่าหารทั้ง 18 และ 24 ลงตัวไหม แล้วเลือกตัวที่มากที่สุด',
          'ตัวหารของ 18 คือ 1, 2, 3, 6, 9, 18 · ตัวหารของ 24 คือ 1, 2, 3, 4, 6, 8, 12, 24',
          'ตัวหารร่วมคือ 1, 2, 3, 6 ตัวที่มากที่สุดคือ 6 (18 ÷ 6 = 3, 24 ÷ 6 = 4)',
        ],
        explanationTh: '18 = 6 × 3 และ 24 = 6 × 4 โดย 3 กับ 4 ไม่มีตัวหารร่วมนอกจาก 1 ดังนั้น ห.ร.ม. คือ 6',
      },
    ],
  },
  {
    id: 'stage_2',
    order: 2,
    titleTh: 'ด่าน 2 · เศษส่วน & ทศนิยมเข้าใจง่าย',
    shortTitleTh: 'เศษส่วน-ทศนิยม',
    subtitleTh: 'ทำตัวส่วนให้เท่ากัน บวก-ลบเศษส่วน และแปลงเศษส่วนเป็นทศนิยมคล่องแคล่ว',
    topicTagTh: 'เศษส่วนและทศนิยม',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'mf_s2_q1',
        stageId: 'stage_2',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'ผลบวกของ 1/4 + 2/4 เท่ากับข้อใด?',
        visualCueTh: 'ตัวส่วนเท่ากันแล้ว (เลข 4) → นำตัวเศษด้านบนบวกกันได้เลย ตัวส่วนคงเดิม!',
        choices: ['3/8', '3/4', '2/4', '1/2'],
        correctIndex: 1,
        hints: [
          'ห้ามนำตัวส่วนด้านล่างมาบวกกัน (ไม่ใช่ 4 + 4)',
          'บวกเฉพาะตัวเศษ: (1 + 2) / 4',
          '1 + 2 = 3 ตัวส่วนคงเดิมคือ 4 คำตอบคือ 3/4',
        ],
        explanationTh: 'เมื่อตัวส่วนเท่ากัน นำตัวเศษบวกกันได้เลย: (1 + 2)/4 = 3/4',
      },
      {
        id: 'mf_s2_q2',
        stageId: 'stage_2',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เศษส่วน 3/5 เมื่อเขียนในรูปทศนิยม จะตรงกับข้อใด?',
        visualCueTh: 'แปลงตัวส่วนให้เป็น 10 หรือ 100 แล้วเลื่อนจุดทศนิยมจะง่ายที่สุด!',
        choices: ['0.3', '0.5', '0.6', '0.35'],
        correctIndex: 2,
        hints: [
          'คูณทั้งเศษและส่วนด้วย 2 เพื่อให้ตัวส่วนเป็น 10',
          '(3 × 2) / (5 × 2) = 6/10',
          '6 ส่วน 10 เขียนเป็นทศนิยม 1 ตำแหน่งได้ 0.6',
        ],
        explanationTh: '3/5 = (3×2)/(5×2) = 6/10 = 0.6',
      },
      {
        id: 'mf_s2_q3',
        stageId: 'stage_2',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'ผลบวกของ 1/2 + 1/4 เท่ากับข้อใด?',
        visualCueTh: 'แปลง 1/2 ให้มีตัวส่วนเป็น 4 ก่อน (นึกถึงพิซซ่าครึ่งถาด = 2 ชิ้นจาก 4 ชิ้น)',
        choices: ['2/6', '3/4', '2/4', '1/6'],
        correctIndex: 1,
        hints: [
          '1/2 มีค่าเท่ากับกี่ส่วน 4? คูณบน-ล่างด้วย 2',
          '1/2 = 2/4 จากนั้นนำมาบวก 1/4',
          '2/4 + 1/4 = 3/4',
        ],
        explanationTh: 'ทำส่วนให้เท่ากัน: 1/2 = 2/4 ดังนั้น 2/4 + 1/4 = 3/4',
      },
      {
        id: 'mf_s2_q4',
        stageId: 'stage_2',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'มีเค้กอยู่ 1 ก้อน น้องกินไป 3/8 ของก้อน จะเหลือเค้กอยู่กี่ส่วนของก้อน?',
        visualCueTh: 'เค้กเต็ม 1 ก้อน = 8/8 ของก้อน',
        choices: ['5/8', '4/8', '3/8', '6/8'],
        correctIndex: 0,
        hints: [
          'เปลี่ยนเลข 1 ให้เป็นเศษส่วนที่มีส่วนเป็น 8 คือ 8/8',
          'ตั้งประโยคสัญลักษณ์: 8/8 − 3/8',
          '8 − 3 = 5 ตัวส่วนเป็น 8 เหมือนเดิม ได้ 5/8',
        ],
        explanationTh: '1 − 3/8 = 8/8 − 3/8 = 5/8 ของก้อน',
      },
      {
        id: 'mf_s2_q5',
        stageId: 'stage_2',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'ผลลัพธ์ของ 2.4 + 1.35 − 0.75 เท่ากับข้อใด?',
        visualCueTh: 'ตั้งจุดทศนิยมให้ตรงกันเสมอ (2.4 = 2.40)',
        choices: ['2.90', '3.00', '3.10', '2.85'],
        correctIndex: 1,
        hints: [
          'เทคนิคลัด: ลองจับคู่ 1.35 − 0.75 ก่อนก็ได้ หรือบวก 2.40 + 1.35 ก่อนแล้วค่อยลบ',
          '2.40 + 1.35 = 3.75 จากนั้นนำ 3.75 − 0.75',
          '3.75 − 0.75 = 3.00 พอดี!',
        ],
        explanationTh: '2.40 + 1.35 = 3.75 แล้วลบด้วย 0.75 จะได้ 3.00 พอดี',
      },
    ],
  },
  {
    id: 'stage_3',
    order: 3,
    titleTh: 'ด่าน 3 · ร้อยละ & บัญญัติไตรยางศ์ในชีวิตจริง',
    shortTitleTh: 'ร้อยละ-อัตราส่วน',
    subtitleTh: 'คิดส่วนลดร้านค้า หาเปอร์เซ็นต์ และเทียบราคาสินค้าอย่างมั่นใจ',
    topicTagTh: 'ร้อยละและบัญญัติไตรยางศ์',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'mf_s3_q1',
        stageId: 'stage_3',
        levelTag: 'พื้นฐานง่าย',
        promptTh: '10% ของ 250 บาท เท่ากับกี่บาท?',
        visualCueTh: 'เคล็ดลับคิดเร็ว: 10% ของจำนวนใดๆ คือการหารด้วย 10 (ตัดศูนย์ออก 1 ตัว)',
        choices: ['20 บาท', '25 บาท', '30 บาท', '50 บาท'],
        correctIndex: 1,
        hints: [
          '10% หมายถึง 10/100 หรือ 1/10',
          'ตั้งประโยคสัญลักษณ์: (10 / 100) × 250',
          '250 ÷ 10 = 25 บาท',
        ],
        explanationTh: '10% ของ 250 = (10/100) × 250 = 25 บาท',
      },
      {
        id: 'mf_s3_q2',
        stageId: 'stage_3',
        levelTag: 'พื้นฐานง่าย',
        promptTh: '25% ของ 80 ข้อ เท่ากับกี่ข้อ?',
        visualCueTh: 'จำง่าย: 25% = 1/4 (แบ่งเป็น 4 ส่วนเท่าๆ กัน)',
        choices: ['15 ข้อ', '20 ข้อ', '25 ข้อ', '40 ข้อ'],
        correctIndex: 1,
        hints: [
          '25% คือ 1 ใน 4 ส่วน หรือ หารด้วย 4 นั่นเอง',
          'ตั้งประโยคสัญลักษณ์: 80 ÷ 4',
          '80 ÷ 4 = 20 ข้อ',
        ],
        explanationTh: '25% = 1/4 ดังนั้น 25% ของ 80 คือ 80 ÷ 4 = 20 ข้อ',
      },
      {
        id: 'mf_s3_q3',
        stageId: 'stage_3',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'กระเป๋าราคา 400 บาท ลดราคา 20% ต้องจ่ายเงินจริงกี่บาท?',
        visualCueTh: 'จ่ายจริง = ราคาเต็ม − เงินที่ลด (หรือคิด 80% ของ 400 ได้เลย)',
        choices: ['300 บาท', '320 บาท', '340 บาท', '380 บาท'],
        correctIndex: 1,
        hints: [
          'หาเงินที่ลดก่อน: 20% ของ 400 บาทเท่ากับกี่บาท?',
          'ลดไป (20/100) × 400 = 80 บาท',
          'จ่ายจริง = 400 − 80 = 320 บาท',
        ],
        explanationTh: 'ลดราคา 20% ของ 400 คือ 80 บาท ดังนั้นจ่ายจริง 400 − 80 = 320 บาท',
      },
      {
        id: 'mf_s3_q4',
        stageId: 'stage_3',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'ดินสอ 4 แท่ง ราคา 28 บาท ถ้าซื้อดินสอ 7 แท่ง ต้องจ่ายเงินกี่บาท?',
        visualCueTh: 'บัญญัติไตรยางศ์ง่ายนิดเดียว: หาราคา "1 แท่ง" ก่อน แล้วค่อยคูณ 7',
        choices: ['42 บาท', '49 บาท', '56 บาท', '35 บาท'],
        correctIndex: 1,
        hints: [
          'ขั้นที่ 1: ดินสอ 1 แท่งราคากี่บาท? (นำ 28 ÷ 4)',
          'ดินสอ 1 แท่งราคา 7 บาท → ซื้อ 7 แท่งคูณ 7',
          '7 × 7 = 49 บาท',
        ],
        explanationTh: 'ดินสอ 1 แท่งราคา 28 ÷ 4 = 7 บาท ดังนั้น 7 แท่งราคา 7 × 7 = 49 บาท',
      },
      {
        id: 'mf_s3_q5',
        stageId: 'stage_3',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'สอบคณิตมี 20 ข้อ น้องต้นทำถูก 16 ข้อ คิดเป็นร้อยละเท่าไร?',
        visualCueTh: 'ร้อยละ = (คะแนนที่ได้ ÷ คะแนนเต็ม) × 100',
        choices: ['75%', '80%', '85%', '90%'],
        correctIndex: 1,
        hints: [
          'ทำตัวส่วนจาก 20 ให้เป็น 100 โดยคูณด้วย 5 ทั้งเศษและส่วน',
          '(16 × 5) / (20 × 5) = ? / 100',
          '16 × 5 = 80 ดังนั้น 16/20 = 80/100 = 80%',
        ],
        explanationTh: '(16 ÷ 20) × 100 = 16 × 5 = 80%',
      },
    ],
  },
  {
    id: 'stage_4',
    order: 4,
    titleTh: 'ด่าน 4 · สมการพื้นฐาน 1 ตัวแปร',
    shortTitleTh: 'สมการตัวแปรเดียว',
    subtitleTh: 'ใช้หลักตาชั่งสมการ ย้ายข้างแก้หาค่า x และตีโจทย์ปัญหาสมการ',
    topicTagTh: 'สมการและพีชคณิต',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'mf_s4_q1',
        stageId: 'stage_4',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'ถ้า x + 9 = 17 แล้วค่าของ x เท่ากับเท่าไร?',
        visualCueTh: 'นึกถึงตาชั่ง: เอา 9 ออกทั้งสองฝั่ง จะเหลือ x ตัวเดียว!',
        choices: ['6', '7', '8', '9'],
        correctIndex: 2,
        hints: [
          'ฝั่งซ้ายบวก 9 อยู่ ให้ลบ 9 ออกทั้งสองฝั่ง',
          'x = 17 − 9',
          '17 − 9 = 8 (ตรวจคำตอบ: 8 + 9 = 17 ถูกต้อง!)',
        ],
        explanationTh: 'ลบ 9 ทั้งสองฝั่งของสมการ: x = 17 − 9 = 8',
      },
      {
        id: 'mf_s4_q2',
        stageId: 'stage_4',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'ถ้า 4x = 36 แล้วค่าของ x เท่ากับข้อใด?',
        visualCueTh: '4x คือ 4 คูณกับ x → อยากเหลือ x เดียว ให้หารด้วย 4 ทั้งสองฝั่ง',
        choices: ['7', '8', '9', '12'],
        correctIndex: 2,
        hints: [
          '4 คูณเลขอะไรได้ 36? หรือนำ 36 ÷ 4',
          'x = 36 ÷ 4',
          '36 ÷ 4 = 9 (ตรวจคำตอบ: 4 × 9 = 36)',
        ],
        explanationTh: 'หารด้วย 4 ทั้งสองฝั่ง: x = 36 ÷ 4 = 9',
      },
      {
        id: 'mf_s4_q3',
        stageId: 'stage_4',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'ถ้า 2x + 5 = 19 แล้วค่าของ x เท่ากับเท่าไร?',
        visualCueTh: 'ทำ 2 ขั้น: ขั้นที่ 1 ลบ 5 ทั้งสองฝั่ง → ขั้นที่ 2 หารด้วย 2 ทั้งสองฝั่ง',
        choices: ['6', '7', '8', '12'],
        correctIndex: 1,
        hints: [
          'กำจัด +5 ก่อนโดยลบ 5 ทั้งสองฝั่ง จะได้ 2x = 19 − 5',
          '2x = 14 จากนั้นหาร 2 ทั้งสองฝั่ง',
          'x = 14 ÷ 2 = 7 (ตรวจคำตอบ: 2(7) + 5 = 14 + 5 = 19)',
        ],
        explanationTh: '2x = 19 − 5 = 14 ดังนั้น x = 14 ÷ 2 = 7',
      },
      {
        id: 'mf_s4_q4',
        stageId: 'stage_4',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'ถ้า 3x − 4 = 14 แล้วค่าของ x เท่ากับข้อใด?',
        visualCueTh: 'ฝั่งซ้ายลบ 4 อยู่ → ให้ "บวก 4" ทั้งสองฝั่งก่อน แล้วค่อยหาร 3',
        choices: ['4', '5', '6', '7'],
        correctIndex: 2,
        hints: [
          'บวก 4 ทั้งสองฝั่งเพื่อล้าง −4: 3x = 14 + 4',
          '3x = 18 จากนั้นหาร 3 ทั้งสองฝั่ง',
          'x = 18 ÷ 3 = 6 (ตรวจคำตอบ: 3(6) − 4 = 18 − 4 = 14)',
        ],
        explanationTh: '3x = 14 + 4 = 18 ดังนั้น x = 18 ÷ 3 = 6',
      },
      {
        id: 'mf_s4_q5',
        stageId: 'stage_4',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'สองเท่าของจำนวนหนึ่งรวมกับ 6 มีค่าเท่ากับ 24 จำนวนนั้นคือข้อใด?',
        visualCueTh: 'ให้จำนวนนั้นเป็น x → "สองเท่า" คือ 2x · "รวมกับ 6" คือ + 6',
        choices: ['7', '8', '9', '10'],
        correctIndex: 2,
        hints: [
          'เปลี่ยนข้อความเป็นสมการ: 2x + 6 = 24',
          'ลบ 6 ทั้งสองฝั่ง: 2x = 24 − 6 = 18',
          'หาร 2 ทั้งสองฝั่ง: x = 18 ÷ 2 = 9',
        ],
        explanationTh: 'ตั้งสมการ 2x + 6 = 24 → 2x = 18 → x = 9',
      },
    ],
  },
  {
    id: 'stage_5',
    order: 5,
    titleTh: 'ด่าน 5 · เรขาคณิต พื้นที่ เส้นรอบรูป และมุม',
    shortTitleTh: 'เรขาคณิต-มุม',
    subtitleTh: 'หาพื้นที่สี่เหลี่ยม สามเหลี่ยม เส้นรอบรูป และมุมภายในรูปเรขาคณิต',
    topicTagTh: 'เรขาคณิตและการวัด',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'mf_s5_q1',
        stageId: 'stage_5',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'สี่เหลี่ยมผืนผ้ากว้าง 5 ซม. ยาว 8 ซม. มีพื้นที่กี่ตารางเซนติเมตร?',
        visualCueTh: 'พื้นที่สี่เหลี่ยมผืนผ้า = กว้าง × ยาว',
        choices: ['26 ตร.ซม.', '40 ตร.ซม.', '35 ตร.ซม.', '13 ตร.ซม.'],
        correctIndex: 1,
        hints: [
          'อย่าสับสนกับเส้นรอบรูป! พื้นที่คือกว้างคูณยาว',
          'ตั้งประโยคสัญลักษณ์: 5 × 8',
          '5 × 8 = 40 ตารางเซนติเมตร',
        ],
        explanationTh: 'พื้นที่สี่เหลี่ยมผืนผ้า = กว้าง × ยาว = 5 × 8 = 40 ตร.ซม.',
      },
      {
        id: 'mf_s5_q2',
        stageId: 'stage_5',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'สี่เหลี่ยมจัตุรัสยาวด้านละ 6 ซม. มีความยาวเส้นรอบรูปกี่เซนติเมตร?',
        visualCueTh: 'สี่เหลี่ยมจัตุรัสมี 4 ด้านเท่ากัน → เส้นรอบรูป = 4 × ความยาวด้าน',
        choices: ['12 ซม.', '24 ซม.', '36 ซม.', '18 ซม.'],
        correctIndex: 1,
        hints: [
          'เดินรอบขอบทั้ง 4 ด้าน: ด้านละ 6 ซม. รวม 4 ด้าน',
          'ตั้งประโยคสัญลักษณ์: 6 + 6 + 6 + 6 หรือ 4 × 6',
          '4 × 6 = 24 เซนติเมตร',
        ],
        explanationTh: 'เส้นรอบรูปสี่เหลี่ยมจัตุรัส = 4 × 6 = 24 ซม.',
      },
      {
        id: 'mf_s5_q3',
        stageId: 'stage_5',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'รูปสามเหลี่ยมมีฐานยาว 10 ซม. สูง 6 ซม. มีพื้นที่กี่ตารางเซนติเมตร?',
        visualCueTh: 'สามเหลี่ยมคือ "ครึ่งหนึ่ง" ของสี่เหลี่ยม → พื้นที่ = (1/2) × ฐาน × สูง',
        choices: ['60 ตร.ซม.', '30 ตร.ซม.', '16 ตร.ซม.', '32 ตร.ซม.'],
        correctIndex: 1,
        hints: [
          'อย่าลืมคูณ 1/2 (หรือหาร 2) เพราะเป็นรูปสามเหลี่ยม',
          'ตั้งประโยคสัญลักษณ์: (1/2) × 10 × 6',
          '10 × 6 = 60 แล้วหารด้วย 2 ได้ 30 ตร.ซม.',
        ],
        explanationTh: 'พื้นที่สามเหลี่ยม = 1/2 × 10 × 6 = 30 ตร.ซม.',
      },
      {
        id: 'mf_s5_q4',
        stageId: 'stage_5',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'รูปสามเหลี่ยมรูปหนึ่งมีมุมสองมุมกาง 50° และ 60° มุมที่สามจะกางกี่องศา?',
        visualCueTh: 'มุมภายในทั้ง 3 มุมของสามเหลี่ยมรวมกันได้ 180° เสมอ!',
        choices: ['60°', '70°', '80°', '90°'],
        correctIndex: 1,
        hints: [
          'นำมุมสองมุมที่รู้มาบวกกันก่อน แล้วลบออกจาก 180°',
          '50° + 60° = 110°',
          '180° − 110° = 70°',
        ],
        explanationTh: 'มุมภายในสามเหลี่ยมรวมได้ 180° ดังนั้นมุมที่สาม = 180° − (50° + 60°) = 70°',
      },
      {
        id: 'mf_s5_q5',
        stageId: 'stage_5',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'กล่องทรงสี่เหลี่ยมมุมฉากกว้าง 4 ซม. ยาว 5 ซม. สูง 3 ซม. มีปริมาตรกี่ลูกบาศก์เซนติเมตร?',
        visualCueTh: 'ปริมาตรกล่อง = กว้าง × ยาว × สูง',
        choices: ['12 ลบ.ซม.', '40 ลบ.ซม.', '60 ลบ.ซม.', '48 ลบ.ซม.'],
        correctIndex: 2,
        hints: [
          'นำความกว้าง ความยาว และความสูงมาคูณกันทั้ง 3 ตัว',
          'ตั้งประโยคสัญลักษณ์: 4 × 5 × 3',
          '4 × 5 = 20 จากนั้น 20 × 3 = 60 ลบ.ซม.',
        ],
        explanationTh: 'ปริมาตรทรงสี่เหลี่ยมมุมฉาก = 4 × 5 × 3 = 60 ลูกบาศก์เซนติเมตร',
      },
    ],
  },
] as const;

export const MATH_FOUNDATION_COMPLETION_BONUS_COINS = 100;

export interface MathLabProgressEntry {
  passed: boolean;
  challengesCleared: number;
  passedAt: string;
}

export interface MathStageProgressEntry {
  passed: boolean;
  bestScore: number;
  totalQuestions: number;
  attempts: number;
  hintsUsedTotal: number;
  passedAt: string;
}

export interface UserMathFoundationProgress {
  uid: string;
  labs: Record<MathVisualLabId, MathLabProgressEntry>;
  stages: Record<MathQuestStageId, MathStageProgressEntry>;
  completed: boolean;
  completedAt: string;
  completionBonusClaimed: boolean;
  adminBypassed: boolean;
  adminBypassByUid: string;
  adminBypassAt: string;
  updatedAt: string;
}

export interface MathFoundationGateEvaluation {
  mandatoryEnabled: boolean;
  isExemptRole: boolean;
  labsPassedCount: number;
  labsTotal: number;
  stagesPassedCount: number;
  stagesTotal: number;
  totalPassedUnits: number;
  totalRequiredUnits: number;
  overallPercent: number;
  isPassed: boolean;
  isUnlocked: boolean;
  isBlocked: boolean;
  blockMessageTh: string;
}

export function createDefaultMathFoundationProgress(uid: string): UserMathFoundationProgress {
  return {
    uid,
    labs: {
      balance_scale: { passed: false, challengesCleared: 0, passedAt: '' },
      pizza_fraction: { passed: false, challengesCleared: 0, passedAt: '' },
      geometry_grid: { passed: false, challengesCleared: 0, passedAt: '' },
    },
    stages: {
      stage_1: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_2: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_3: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_4: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_5: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
    },
    completed: false,
    completedAt: '',
    completionBonusClaimed: false,
    adminBypassed: false,
    adminBypassByUid: '',
    adminBypassAt: '',
    updatedAt: '',
  };
}

function safeStr(v: unknown, maxLen: number): string {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, maxLen);
}

function clampNonNegInt(v: unknown, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(max, Math.floor(n)));
}

export function normalizeMathFoundationProgress(
  uid: string,
  raw: unknown
): UserMathFoundationProgress {
  const base = createDefaultMathFoundationProgress(uid);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const d = raw as Record<string, unknown>;
  const rawLabs = (d.labs && typeof d.labs === 'object' ? d.labs : {}) as Record<string, unknown>;
  const rawStages = (d.stages && typeof d.stages === 'object' ? d.stages : {}) as Record<string, unknown>;

  for (const labId of MATH_VISUAL_LAB_IDS) {
    const entry = rawLabs[labId];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const e = entry as Record<string, unknown>;
      base.labs[labId] = {
        passed: Boolean(e.passed),
        challengesCleared: clampNonNegInt(e.challengesCleared, 20),
        passedAt: safeStr(e.passedAt, 64),
      };
    }
  }

  for (const stageId of MATH_QUEST_STAGE_IDS) {
    const entry = rawStages[stageId];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const e = entry as Record<string, unknown>;
      const rawTotal = clampNonNegInt(e.totalQuestions, 40);
      const totalQuestions = rawTotal >= 5 ? rawTotal : 5;
      base.stages[stageId] = {
        passed: Boolean(e.passed),
        bestScore: Math.min(totalQuestions, clampNonNegInt(e.bestScore, 40)),
        totalQuestions,
        attempts: clampNonNegInt(e.attempts, 999),
        hintsUsedTotal: clampNonNegInt(e.hintsUsedTotal, 9999),
        passedAt: safeStr(e.passedAt, 64),
      };
    }
  }

  const allLabsPassed = MATH_VISUAL_LAB_IDS.every((id) => base.labs[id].passed);
  const allStagesPassed = MATH_QUEST_STAGE_IDS.every((id) => base.stages[id].passed);
  base.completed = allLabsPassed && allStagesPassed;
  base.completedAt = base.completed ? safeStr(d.completedAt, 64) : '';
  base.completionBonusClaimed = Boolean(d.completionBonusClaimed);
  base.adminBypassed = Boolean(d.adminBypassed);
  base.adminBypassByUid = safeStr(d.adminBypassByUid, 128);
  base.adminBypassAt = safeStr(d.adminBypassAt, 64);
  base.updatedAt = safeStr(d.updatedAt, 64);

  return base;
}

export function evaluateMathFoundationGate(params: {
  role?: string;
  progress: UserMathFoundationProgress | null | undefined;
  mandatoryEnabled?: boolean;
  mandatoryMessageTh?: string;
}): MathFoundationGateEvaluation {
  const mandatoryEnabled = params.mandatoryEnabled !== false;
  const isExemptRole =
    params.role === 'ADMIN' || params.role === 'SUPER_ADMIN' || params.role === 'PARENT';
  const p = params.progress ?? createDefaultMathFoundationProgress('guest');

  const labsPassedCount = MATH_VISUAL_LAB_IDS.filter((id) => p.labs[id]?.passed).length;
  const stagesPassedCount = MATH_QUEST_STAGE_IDS.filter((id) => p.stages[id]?.passed).length;
  const labsTotal = MATH_VISUAL_LAB_IDS.length;
  const stagesTotal = MATH_QUEST_STAGE_IDS.length;
  const totalPassedUnits = labsPassedCount + stagesPassedCount;
  const totalRequiredUnits = labsTotal + stagesTotal;
  const overallPercent = Math.round((totalPassedUnits / totalRequiredUnits) * 100);

  const isPassed = p.completed || (labsPassedCount >= labsTotal && stagesPassedCount >= stagesTotal);
  const isUnlocked = !mandatoryEnabled || isExemptRole || isPassed || p.adminBypassed;
  const isBlocked = !isUnlocked;

  const blockMessageTh =
    params.mandatoryMessageTh?.trim() ||
    'ทุกคนต้องผ่านด่าน "คณิตสนุกปูพื้นฐาน" ครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับก่อน จึงจะปลดล็อกลานเกมและห้องสอบเต็มรูปแบบครับ';

  return {
    mandatoryEnabled,
    isExemptRole,
    labsPassedCount,
    labsTotal,
    stagesPassedCount,
    stagesTotal,
    totalPassedUnits,
    totalRequiredUnits,
    overallPercent,
    isPassed,
    isUnlocked,
    isBlocked,
    blockMessageTh,
  };
}
