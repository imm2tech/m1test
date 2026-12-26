/**
 * Science Fun Lab & 5-Stage Scaffolded Science Quest Curriculum + Progress Types
 * Pure TypeScript (zero DOM / Node imports) so both Vite client and Node server share canonical data & grading.
 */

export type ScienceVisualLabId = 'circuit_lab' | 'density_lab' | 'astronomy_lab';

export type ScienceQuestStageId =
  | 'stage_1'
  | 'stage_2'
  | 'stage_3'
  | 'stage_4'
  | 'stage_5';

export const SCIENCE_VISUAL_LAB_IDS: readonly ScienceVisualLabId[] = [
  'circuit_lab',
  'density_lab',
  'astronomy_lab',
];

export const SCIENCE_QUEST_STAGE_IDS: readonly ScienceQuestStageId[] = [
  'stage_1',
  'stage_2',
  'stage_3',
  'stage_4',
  'stage_5',
];

export const SCIENCE_FOUNDATION_COMPLETION_BONUS_COINS = 100;
export const SCIENCE_LAB_REWARD_COINS = 30;
export const SCIENCE_STAGE_REWARD_COINS = 35;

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
    shortTitleTh: 'ความหนาแน่น ลอย–จม',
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

export interface ScienceQuestQuestion {
  id: string;
  promptTh: string;
  visualCueTh?: string;
  choices: [string, string, string, string];
  correctIndex: number;
  /** 3 progressive scaffolding hints: 1 = core principle, 2 = step-by-step clue, 3 = near-final nudge */
  hints: [string, string, string];
  explanationTh: string;
}

export interface ScienceQuestStageMeta {
  id: ScienceQuestStageId;
  order: number;
  titleTh: string;
  shortTitleTh: string;
  topicTagTh: string;
  descriptionTh: string;
  passMinCorrect: number;
  rewardCoins: number;
  questions: readonly ScienceQuestQuestion[];
}

export const SCIENCE_QUEST_STAGES: readonly ScienceQuestStageMeta[] = [
  {
    id: 'stage_1',
    order: 1,
    titleTh: 'ด่าน 1: สิ่งมีชีวิต เซลล์ & การสังเคราะห์ด้วยแสง',
    shortTitleTh: 'เซลล์ & พืช',
    topicTagTh: 'ชีววิทยาพื้นฐาน',
    descriptionTh: 'เข้าใจโครงสร้างเซลล์พืช–เซลล์สัตว์ หน้าที่ส่วนต่างๆ ของพืช และกระบวนการสังเคราะห์ด้วยแสง',
    passMinCorrect: 4,
    rewardCoins: SCIENCE_STAGE_REWARD_COINS,
    questions: [
      {
        id: 'sf1_q1',
        promptTh: 'ส่วนประกอบใดที่พบได้ใน “เซลล์พืช” แต่ไม่พบใน “เซลล์สัตว์”?',
        visualCueTh: 'เปรียบเทียบเซลล์พืช (มีรูปร่างเหลี่ยมแข็งแรง + สร้างอาหารเองได้) กับเซลล์สัตว์',
        choices: ['นิวเคลียส และไซโทพลาซึม', 'ผนังเซลล์ และคลอโรพลาสต์', 'เยื่อหุ้มเซลล์ และนิวเคลียส', 'ไซโทพลาซึม และเยื่อหุ้มเซลล์'],
        correctIndex: 1,
        hints: [
          'นึกถึงสิ่งที่ทำให้ต้นพืชตั้งตรงแข็งแรงและมีสีเขียวสำหรับสร้างอาหารเองได้',
          'เซลล์ทุกชนิดมีเยื่อหุ้มเซลล์ ไซโทพลาซึม และนิวเคลียส (สัตว์ก็มี)',
          'สิ่งที่พืชมีเพิ่มพิเศษคือ “ผนังเซลล์” และ “คลอโรพลาสต์”',
        ],
        explanationTh:
          'เซลล์พืชมี “ผนังเซลล์” (ช่วยให้แข็งแรงคงรูป) และ “คลอโรพลาสต์” (มีคลอโรฟิลล์ใช้สังเคราะห์ด้วยแสง) ซึ่งไม่พบในเซลล์สัตว์',
      },
      {
        id: 'sf1_q2',
        promptTh: 'ในการสังเคราะห์ด้วยแสง พืชใช้แก๊สใดเป็นวัตถุดิบ และปล่อยแก๊สใดออกมา?',
        visualCueTh: 'น้ำ + แก๊ส ___ --(แสง + คลอโรฟิลล์)--> น้ำตาลกลูโคส + น้ำ + แก๊ส ___',
        choices: [
          'ใช้ออกซิเจน และปล่อยคาร์บอนไดออกไซด์',
          'ใช้คาร์บอนไดออกไซด์ และปล่อยออกซิเจน',
          'ใช้ไนโตรเจน และปล่อยออกซิเจน',
          'ใช้คาร์บอนไดออกไซด์ และปล่อยไนโตรเจน',
        ],
        correctIndex: 1,
        hints: [
          'เวลาเราหายใจออก เราปล่อยแก๊สคาร์บอนไดออกไซด์ ซึ่งต้นไม้ชอบนำไปใช้สร้างอาหาร',
          'ต้นไม้ช่วยให้บรรยากาศสดชื่นเพราะปล่อยแก๊สที่คนและสัตว์ใช้หายใจ',
          'ใช้แก๊สคาร์บอนไดออกไซด์ (CO2) และปล่อยแก๊สออกซิเจน (O2)',
        ],
        explanationTh:
          'พืชดูดแก๊สคาร์บอนไดออกไซด์และน้ำมาสังเคราะห์ด้วยแสงโดยมีแสงและคลอโรฟิลล์ ได้น้ำตาลกลูโคส น้ำ และปล่อยแก๊สออกซิเจน',
      },
      {
        id: 'sf1_q3',
        promptTh: 'เมื่อทดสอบใบไม้ที่ต้มสกัดคลอโรฟิลล์แล้วด้วย “สารละลายไอโอดีน” แล้วเปลี่ยนเป็นสีน้ำเงินเข้ม แสดงว่าในใบมีสารใด?',
        visualCueTh: 'ไอโอดีน (สีน้ำตาล) + สารอาหารที่พืชสะสมไว้ → สีน้ำเงินเข้ม/ม่วงดำ',
        choices: ['โปรตีน', 'ไขมัน', 'แป้ง', 'เกลือแร่'],
        correctIndex: 2,
        hints: [
          'พืชสร้างน้ำตาลกลูโคสจากการสังเคราะห์ด้วยแสง แล้วเปลี่ยนไปสะสมไว้ในรูปคาร์โบไฮเดรตเชิงซ้อน',
          'สารละลายไอโอดีนเป็นตัวทดสอบมาตรฐานที่ใช้ตรวจหาสารชนิดหนึ่งในข้าวและมันฝรั่ง',
          'ไอโอดีนเปลี่ยนเป็นสีน้ำเงินเข้มเมื่อทำปฏิกิริยากับ “แป้ง”',
        ],
        explanationTh:
          'สารละลายไอโอดีนใช้ทดสอบ “แป้ง” โดยจะเปลี่ยนจากสีน้ำตาลเป็นสีน้ำเงินเข้ม ยืนยันว่าพืชสะสมอาหารจากการสังเคราะห์ด้วยแสงไว้ในรูปแป้ง',
      },
      {
        id: 'sf1_q4',
        promptTh: 'ท่อลำเลียงในลำต้นพืชที่ทำหน้าที่ลำเลียง “น้ำและแร่ธาตุ” จากรากขึ้นสู่ใบเรียกว่าอะไร?',
        visualCueTh: 'ราก (ดูดน้ำ) ──▶ ลำต้น (ท่อขึ้นอย่างเดียว) ──▶ ใบ',
        choices: ['ท่อไซเล็ม (Xylem)', 'ท่อโฟลเอ็ม (Phloem)', 'ปากใบ (Stomata)', 'ขนราก (Root hair)'],
        correctIndex: 0,
        hints: [
          'พืชมีท่อลำเลียง 2 ชนิดหลัก: ท่อลำเลียงน้ำ และท่อลำเลียงอาหาร',
          'จำง่ายๆ: โฟลเอ็ม (Phloem = Food) ลำเลียงอาหาร ส่วนอีกท่อหนึ่งลำเลียงน้ำ',
          'ท่อลำเลียงน้ำและแร่ธาตุคือ “ท่อไซเล็ม (Xylem)”',
        ],
        explanationTh:
          'ท่อไซเล็ม (Xylem) ลำเลียงน้ำและแร่ธาตุจากรากขึ้นไปสู่ใบ ส่วนท่อโฟลเอ็ม (Phloem) ลำเลียงอาหารจากใบไปเลี้ยงส่วนต่างๆ',
      },
      {
        id: 'sf1_q5',
        promptTh: 'สัตว์กลุ่มใดต่อไปนี้เป็น “สัตว์มีกระดูกสันหลัง” ที่ออกลูกเป็นไข่และเป็นสัตว์เลือดอุ่น?',
        visualCueTh: 'เช็ก 3 เงื่อนไข: มีกระดูกสันหลัง + ออกลูกเป็นไข่ + เลือดอุ่น',
        choices: ['กบและคางคก', 'จระเข้และเต่า', 'นกเพนกวินและไก่', 'ปลาทูและปลากัด'],
        correctIndex: 2,
        hints: [
          'สัตว์เลือดอุ่นในกลุ่มสัตว์มีกระดูกสันหลังมีเพียง 2 กลุ่มคือ สัตว์ปีก (นก) และสัตว์เลี้ยงลูกด้วยนม',
          'กบ จระเข้ เต่า และปลา ล้วนเป็นสัตว์เลือดเย็น',
          'นกเพนกวินและไก่เป็นสัตว์ปีก จึงเป็นสัตว์เลือดอุ่นและออกลูกเป็นไข่',
        ],
        explanationTh:
          'สัตว์ปีก เช่น นกเพนกวินและไก่ เป็นสัตว์มีกระดูกสันหลัง เลือดอุ่น (รักษาอุณหภูมิร่างกายคงที่) และออกลูกเป็นไข่',
      },
    ],
  },
  {
    id: 'stage_2',
    order: 2,
    titleTh: 'ด่าน 2: ร่างกายมนุษย์ & ระบบนิเวศ',
    shortTitleTh: 'ร่างกาย & ระบบนิเวศ',
    topicTagTh: 'ระบบร่างกายและสิ่งแวดล้อม',
    descriptionTh: 'เข้าใจการย่อยอาหาร ระบบหมุนเวียนเลือด ห่วงโซ่อาหาร และความสัมพันธ์ของสิ่งมีชีวิต',
    passMinCorrect: 4,
    rewardCoins: SCIENCE_STAGE_REWARD_COINS,
    questions: [
      {
        id: 'sf2_q1',
        promptTh: 'การย่อยอาหารทางเคมีของ “แป้ง” เริ่มต้นที่อวัยวะใดเป็นแห่งแรก และ “โปรตีน” เริ่มย่อยที่อวัยวะใด?',
        visualCueTh: 'ปาก (มีน้ำลาย) → หลอดอาหาร → กระเพาะอาหาร (มีกรดและเอนไซม์) → ลำไส้เล็ก',
        choices: [
          'แป้งเริ่มที่ปาก · โปรตีนเริ่มที่กระเพาะอาหาร',
          'แป้งเริ่มที่กระเพาะอาหาร · โปรตีนเริ่มที่ปาก',
          'แป้งและโปรตีนเริ่มย่อยที่ลำไส้เล็กพร้อมกัน',
          'แป้งเริ่มที่หลอดอาหาร · โปรตีนเริ่มที่ตับ',
        ],
        correctIndex: 0,
        hints: [
          'ลองเคี้ยวข้าวสวยนานๆ จะรู้สึกหวาน เพราะน้ำลายในปากเริ่มย่อยแป้งเป็นน้ำตาลแล้ว',
          'ส่วนเนื้อสัตว์ (โปรตีน) จะถูกย่อยด้วยเอนไซม์เปปซินในภาวะกรดที่กระเพาะอาหารเป็นแห่งแรก',
          'ดังนั้น แป้งเริ่มที่ “ปาก” และโปรตีนเริ่มที่ “กระเพาะอาหาร”',
        ],
        explanationTh:
          'เอนไซม์อะไมเลสในน้ำลายที่ปากเริ่มย่อยแป้งเป็นน้ำตาลมอลโทส ส่วนกระเพาะอาหารเริ่มย่อยโปรตีนด้วยเอนไซม์เปปซิน',
      },
      {
        id: 'sf2_q2',
        promptTh: 'อวัยวะใดทำหน้าที่ “ดูดซึมสารอาหารที่ย่อยแล้ว” เข้าสู่กระแสเลือดมากที่สุด?',
        visualCueTh: 'ภายในมีส่วนยื่นคล้ายนิ้วมือเล็กๆ จำนวนมากเรียกว่า วิลลัส (Villus) เพื่อเพิ่มพื้นที่ผิว',
        choices: ['กระเพาะอาหาร', 'ลำไส้เล็ก', 'ลำไส้ใหญ่', 'หลอดอาหาร'],
        correctIndex: 1,
        hints: [
          'ลำไส้ใหญ่ทำหน้าที่หลักคือดูดซึมน้ำและเกลือแร่ ไม่ใช่สารอาหารหลักทั้งหมด',
          'อวัยวะที่มีผนังพับและมีวิลลัสช่วยเพิ่มพื้นที่ผิวในการดูดซึมอาหารคือลำไส้ที่ยาวที่สุด',
          'อวัยวะนั้นคือ “ลำไส้เล็ก”',
        ],
        explanationTh:
          'ลำไส้เล็กเป็นแหล่งย่อยอาหารสมบูรณ์และดูดซึมสารอาหารหลัก (น้ำตาล กรดอะมิโน กรดไขมัน) เข้าสู่เลือดมากที่สุด',
      },
      {
        id: 'sf2_q3',
        promptTh: 'ในห่วงโซ่อาหาร: “หญ้า → ตั๊กแตน → กบ → งู → เหยี่ยว” หากกบตายหมดทั้งระบบนิเวศ ข้อใดมีแนวโน้มเกิดขึ้นเป็นลำดับแรก?',
        visualCueTh: 'หญ้า → ตั๊กแตน → [กบหายไป!] → งู → เหยี่ยว',
        choices: [
          'ตั๊กแตนเพิ่มขึ้น และงูลดลง',
          'ตั๊กแตนลดลง และงูเพิ่มขึ้น',
          'หญ้าเพิ่มขึ้น และเหยี่ยวเพิ่มขึ้น',
          'ไม่เกิดผลกระทบต่อสัตว์ชนิดอื่น',
        ],
        correctIndex: 0,
        hints: [
          'ดูทิศทางลูกศร: กบกินตั๊กแตน และงูกินกบ',
          'เมื่อไม่มีกบมากิน ตั๊กแตนจะรอดมากขึ้น ส่วนงูจะขาดอาหาร',
          'ตั๊กแตนจะเพิ่มขึ้น และงูจะลดลง',
        ],
        explanationTh:
          'เมื่อกบหายไป ตั๊กแตนจะไม่มีผู้ล่าทำให้เพิ่มจำนวนขึ้น ส่วนงูที่กินกบเป็นอาหารจะขาดแคลนอาหารและมีจำนวนลดลง',
      },
      {
        id: 'sf2_q4',
        promptTh: 'ความสัมพันธ์ระหว่าง “ผึ้งกับดอกไม้” (ผึ้งได้น้ำหวาน ดอกไม้ได้ช่วยผสมเกสร) เป็นความสัมพันธ์แบบใด?',
        visualCueTh: 'ผึ้ง (+ ได้ประโยชน์) ↔ ดอกไม้ (+ ได้ประโยชน์) และแยกกันอยู่ได้',
        choices: [
          'ภาวะปรสิต (+, -)',
          'ภาวะอิงอาศัย (+, 0)',
          'ภาวะได้ประโยชน์ร่วมกัน (+, +)',
          'ภาวะล่าเหยื่อ (+, -)',
        ],
        correctIndex: 2,
        hints: [
          'เช็กผลที่ได้ของทั้งสองฝ่าย: ผึ้งได้น้ำหวาน (+) และดอกไม้ได้ผสมเกสร (+)',
          'ทั้งสองฝ่ายได้ประโยชน์ทั้งคู่ (+, +) โดยไม่จำเป็นต้องติดกันตลอดชีวิต',
          'ความสัมพันธ์แบบ (+, +) ที่แยกกันอยู่ได้เรียกว่า “ภาวะได้ประโยชน์ร่วมกัน”',
        ],
        explanationTh:
          'ผึ้งกับดอกไม้ต่างฝ่ายต่างได้ประโยชน์ (+, +) และสามารถแยกกันดำรงชีวิตได้ จัดเป็นภาวะได้ประโยชน์ร่วมกัน (Protocooperation)',
      },
      {
        id: 'sf2_q5',
        promptTh: 'สารอาหารกลุ่มใดต่อไปนี้ “ไม่ให้พลังงาน” แต่จำเป็นต่อการทำงานตามปกติของร่างกายและสร้างภูมิคุ้มกัน?',
        visualCueTh: 'สารอาหาร 6 หมู่: คาร์โบไฮเดรต โปรตีน ไขมัน วิตามิน เกลือแร่ น้ำ',
        choices: ['โปรตีนและไขมัน', 'คาร์โบไฮเดรตและน้ำ', 'วิตามินและเกลือแร่', 'ไขมันและคาร์โบไฮเดรต'],
        correctIndex: 2,
        hints: [
          'สารอาหารที่ให้พลังงานมี 3 หมู่: คาร์โบไฮเดรต (4 kcal/g), โปรตีน (4 kcal/g), ไขมัน (9 kcal/g)',
          'อีก 3 หมู่ที่ไม่ให้พลังงานคือ วิตามิน เกลือแร่ และน้ำ',
          'ตัวเลือกที่มีเฉพาะสารอาหารไม่ให้พลังงานคือ “วิตามินและเกลือแร่”',
        ],
        explanationTh:
          'วิตามิน เกลือแร่ และน้ำ เป็นสารอาหารที่ไม่ให้พลังงาน แต่ช่วยควบคุมการทำงานของอวัยวะและเสริมสร้างภูมิคุ้มกันให้ร่างกาย',
      },
    ],
  },
  {
    id: 'stage_3',
    order: 3,
    titleTh: 'ด่าน 3: สสาร การเปลี่ยนแปลง & ความหนาแน่น',
    shortTitleTh: 'สสาร & ความหนาแน่น',
    topicTagTh: 'เคมีและสมบัติของสาร',
    descriptionTh: 'แยกแยะการเปลี่ยนแปลงทางกายภาพ–เคมี วิธีแยกสารเนื้อผสม และคำนวณความหนาแน่น D = m/V',
    passMinCorrect: 4,
    rewardCoins: SCIENCE_STAGE_REWARD_COINS,
    questions: [
      {
        id: 'sf3_q1',
        promptTh: 'วัตถุก้อนหนึ่งมีมวล 40 กรัม และมีปริมาตร 50 ลูกบาศก์เซนติเมตร เมื่อนำไปหย่อนลงในน้ำบริสุทธิ์ (ความหนาแน่น 1.0 g/cm³) จะเกิดผลอย่างไร?',
        visualCueTh: 'สูตร: ความหนาแน่น D = มวล (m) ÷ ปริมาตร (V)',
        choices: [
          'ลอยน้ำ เพราะมีความหนาแน่น 0.8 g/cm³ ซึ่งน้อยกว่าน้ำ',
          'จมน้ำ เพราะมีความหนาแน่น 0.8 g/cm³ ซึ่งน้อยกว่าน้ำ',
          'จมน้ำ เพราะมีความหนาแน่น 1.25 g/cm³ ซึ่งมากกว่าน้ำ',
          'ลอยปริ่มน้ำพอดี เพราะมีความหนาแน่น 1.0 g/cm³',
        ],
        correctIndex: 0,
        hints: [
          'แทนค่าในสูตร D = m ÷ V = 40 ÷ 50',
          '40 ÷ 50 = 0.8 g/cm³ เปรียบเทียบกับความหนาแน่นของน้ำ (1.0 g/cm³)',
          '0.8 < 1.0 วัตถุที่มีความหนาแน่นน้อยกว่าของเหลวจะ “ลอย”',
        ],
        explanationTh:
          'คำนวณ D = 40 ÷ 50 = 0.8 g/cm³ เนื่องจากน้อยกว่าความหนาแน่นของน้ำ (1.0 g/cm³) วัตถุจึงลอยน้ำ',
      },
      {
        id: 'sf3_q2',
        promptTh: 'เหตุการณ์ใดต่อไปนี้จัดเป็น “การเปลี่ยนแปลงทางเคมี” (เกิดสารใหม่)?',
        visualCueTh: 'กายภาพ = เปลี่ยนแค่รูปร่าง/สถานะ · เคมี = เกิดสารใหม่ มีกลิ่น/สี/ตะกอน/ฟองแก๊ส',
        choices: [
          'น้ำแข็งหลอมเหลวกลายเป็นน้ำ',
          'การละลายเกลือแกงในน้ำ',
          'ตะปูเหล็กเกิดสนิมเมื่อโดนน้ำและอากาศ',
          'การฉีกกระดาษออกเป็นชิ้นเล็กๆ',
        ],
        correctIndex: 2,
        hints: [
          'น้ำแข็งละลาย เกลือละลายน้ำ และฉีกกระดาษ ยังเป็นสารเดิมไม่ได้เกิดสารใหม่',
          'การเกิดสนิมเหล็กคือปฏิกิริยาระหว่างเหล็กกับออกซิเจนและน้ำ เกิดสารใหม่สีส้มน้ำตาล (เหล็กออกไซด์)',
          'คำตอบคือ “ตะปูเหล็กเกิดสนิม”',
        ],
        explanationTh:
          'สนิมเหล็ก (Iron oxide) เป็นสารใหม่ที่มีสมบัติต่างจากเหล็กเดิมและย้อนกลับได้ยาก จึงเป็นการเปลี่ยนแปลงทางเคมี',
      },
      {
        id: 'sf3_q3',
        promptTh: 'หากต้องการแยก “เกลือแกงที่ละลายอยู่ในน้ำทะเล” เพื่อให้ได้ผลึกเกลือ ควรใช้วิธีใดเหมาะสมที่สุด?',
        visualCueTh: 'เกลือละลายเป็นเนื้อเดียวกับน้ำ (สารละลาย) ไม่สามารถกรองด้วยกระดาษกรองได้',
        choices: ['การใช้แม่เหล็กดูด', 'การกรองด้วยกระดาษกรอง', 'การระเหยแห้ง', 'การหยิบออก'],
        correctIndex: 2,
        hints: [
          'อนุภาคเกลือที่ละลายในน้ำมีขนาดเล็กมากจนทะลุผ่านกระดาษกรองไปพร้อมน้ำได้',
          'เราต้องทำให้น้ำเปลี่ยนสถานะเป็นไอระเหยออกไป เหลือเฉพาะเกลือที่เป็นของแข็งไว้',
          'วิธีที่เหมาะสมที่สุดคือ “การระเหยแห้ง” (เหมือนการทำนาเกลือ)',
        ],
        explanationTh:
          'การระเหยแห้งใช้แยกของแข็งที่ละลายในของเหลว เช่น เกลือในน้ำทะเล โดยให้น้ำระเหยออกไปจนเหลือผลึกเกลือ',
      },
      {
        id: 'sf3_q4',
        promptTh: 'หยดน้ำเล็กๆ ที่เกาะอยู่ด้านนอกแก้วน้ำเย็นเกิดจากการเปลี่ยนสถานะของไอน้ำในอากาศแบบใด?',
        visualCueTh: 'ไอน้ำในอากาศ (แก๊ส) ──สัมผัสผิวแก้วเย็น──▶ หยดน้ำ (ของเหลว)',
        choices: ['การหลอมเหลว', 'การระเหย', 'การควบแน่น', 'การระเหิด'],
        correctIndex: 2,
        hints: [
          'ไอน้ำรอบแก้วอยู่ในสถานะ “แก๊ส” เมื่อเจอความเย็นจึงเปลี่ยนเป็นหยดน้ำในสถานะ “ของเหลว”',
          'การเปลี่ยนสถานะจาก แก๊ส → ของเหลว เรียกว่าอะไร?',
          'เรียกว่า “การควบแน่น (Condensation)”',
        ],
        explanationTh:
          'ไอน้ำในอากาศกระทบผิวแก้วที่เย็นจัดจึงคายความร้อนและเปลี่ยนสถานะจากแก๊สเป็นของเหลว เรียกว่า “การควบแน่น”',
      },
      {
        id: 'sf3_q5',
        promptTh: 'เมื่อทดสอบสารละลาย A ด้วยกระดาษลิตมัส พบว่ากระดาษลิตมัสสีน้ำเงินเปลี่ยนเป็น “สีแดง” แสดงว่าสารละลาย A มีสมบัติเป็นอะไร?',
        visualCueTh: 'น้ำเงิน → แดง = ? · แดง → น้ำเงิน = เบส (ด่าง)',
        choices: ['กรด เช่น น้ำมะนาวหรือน้ำส้มสายชู', 'เบส เช่น น้ำสบู่หรือน้ำปูนใส', 'กลาง เช่น น้ำกลั่นบริสุทธิ์', 'ไม่สามารถระบุได้'],
        correctIndex: 0,
        hints: [
          'จำเทคนิคง่ายๆ: “กรด = แดง” (น้ำเงินเปลี่ยนเป็นแดง), “เบส = น้ำเงิน” (แดงเปลี่ยนเป็นน้ำเงิน)',
          'สารละลาย A เปลี่ยนสีน้ำเงินเป็นสีแดง แสดงว่ามีฤทธิ์กัดกร่อน/เปรี้ยว',
          'สารละลาย A มีสมบัติเป็น “กรด”',
        ],
        explanationTh:
          'สารละลายกรดเปลี่ยนสีกระดาษลิตมัสจากสีน้ำเงินเป็นสีแดง ส่วนสารละลายเบสเปลี่ยนจากสีแดงเป็นสีน้ำเงิน',
      },
    ],
  },
  {
    id: 'stage_4',
    order: 4,
    titleTh: 'ด่าน 4: แรง การเคลื่อนที่ ไฟฟ้า & แสง',
    shortTitleTh: 'แรง ไฟฟ้า & แสง',
    topicTagTh: 'ฟิสิกส์พื้นฐาน ม.1',
    descriptionTh: 'คำนวณแรงลัพธ์ เข้าใจแรงเสียดทาน วงจรไฟฟ้าอนุกรม–ขนาน และสมบัติของแสงกับเสียง',
    passMinCorrect: 4,
    rewardCoins: SCIENCE_STAGE_REWARD_COINS,
    questions: [
      {
        id: 'sf4_q1',
        promptTh: 'เด็ก 2 คนช่วยกันดึงกล่องใบหนึ่ง: คนที่ 1 ดึงไปทางขวาด้วยแรง 18 นิวตัน คนที่ 2 ดึงไปทางซ้ายด้วยแรง 10 นิวตัน แรงลัพธ์มีขนาดเท่าใดและไปทิศใด?',
        visualCueTh: '◀── 10 N  [ กล่อง ]  18 N ──▶',
        choices: [
          '28 นิวตัน ไปทางขวา',
          '8 นิวตัน ไปทางขวา',
          '8 นิวตัน ไปทางซ้าย',
          '0 นิวตัน กล่องอยู่นิ่ง',
        ],
        correctIndex: 1,
        hints: [
          'แรงทั้งสองมีทิศทาง “ตรงข้ามกัน” ต้องนำขนาดมาลบกัน',
          '18 - 10 = 8 นิวตัน',
          'ทิศทางของแรงลัพธ์จะไปทางฝั่งที่แรงมากกว่า นั่นคือ “ไปทางขวา”',
        ],
        explanationTh:
          'แรงทิศตรงข้ามกันนำมาหักล้างกัน: 18 - 10 = 8 นิวตัน และเคลื่อนที่ตามทิศของแรงที่มากกว่าคือไปทางขวา',
      },
      {
        id: 'sf4_q2',
        promptTh: 'การต่อหลอดไฟ 2 ดวงในบ้านนิยมต่อแบบ “วงจรขนาน” เพราะเหตุใด?',
        visualCueTh: 'นึกถึงห้องทดลองวงจรไฟฟ้า: เมื่อถอดหลอดที่ 1 ออกในวงจรขนาน หลอดที่ 2 เป็นอย่างไร?',
        choices: [
          'ใช้สายไฟน้อยกว่าแบบอนุกรมมาก',
          'หากหลอดหนึ่งดับหรือปิดสวิตช์ อีกหลอดยังเปิดใช้งานได้ปกติและสว่างเต็มที่',
          'ช่วยลดแรงดันไฟฟ้าที่ส่งไปยังหลอดไฟให้น้อยลงครึ่งหนึ่ง',
          'ทำให้กระแสไฟฟ้าไหลผ่านหลอดทั้งสองในเส้นทางเดียวกัน',
        ],
        correctIndex: 1,
        hints: [
          'ลองนึกถึงไฟฟ้าในบ้าน: เวลาปิดไฟห้องนอน ไฟห้องนั่งเล่นดับตามไหม?',
          'วงจรขนานมีทางเดินกระแสแยกอิสระ และแต่ละหลอดได้แรงดันไฟฟ้าเท่าแหล่งกำเนิดเต็มๆ',
          'หากหลอดหนึ่งขาดหรือปิดสวิตช์ อีกหลอดยังสว่างเต็มที่ตามปกติ',
        ],
        explanationTh:
          'ในวงจรขนานเครื่องใช้ไฟฟ้าแต่ละชิ้นได้รับแรงดันเต็มเท่าแหล่งจ่ายและแยกวงจรอิสระ หากชิ้นหนึ่งดับชิ้นอื่นยังคงทำงานได้',
      },
      {
        id: 'sf4_q3',
        promptTh: 'วัตถุใดต่อไปนี้เป็น “ตัวนำไฟฟ้า” ที่ยอมให้กระแสไฟฟ้าไหลผ่านได้ดีทั้งหมด?',
        visualCueTh: 'ตัวนำไฟฟ้า = โลหะส่วนใหญ่และแกรไฟต์ (ไส้ดินสอ) · ฉนวน = พลาสติก ยาง ไม้แห้ง แก้ว',
        choices: [
          'ลวดทองแดง และไส้ดินสอดำ',
          'ยางลบ และท่อพลาสติก PVC',
          'ไม้บรรทัดไม้แห้ง และแก้วน้ำ',
          'หลอดดูดพลาสติก และผ้าแห้ง',
        ],
        correctIndex: 0,
        hints: [
          'พลาสติก ยาง ไม้แห้ง และแก้ว เป็นฉนวนไฟฟ้า (ไม่นำไฟฟ้า)',
          'โลหะเช่นทองแดง เหล็ก อะลูมิเนียม นำไฟฟ้าได้ดี และไส้ดินสอดำทำจากแกรไฟต์ก็นำไฟฟ้าได้',
          'คำตอบคือ “ลวดทองแดง และไส้ดินสอดำ”',
        ],
        explanationTh:
          'ลวดทองแดง (โลหะ) และไส้ดินสอดำ (แกรไฟต์) เป็นตัวนำไฟฟ้า ส่วนยาง พลาสติก ไม้แห้ง และแก้วเป็นฉนวนไฟฟ้า',
      },
      {
        id: 'sf4_q4',
        promptTh: 'เมื่อเรามองดูหลอดดูดที่จุ่มอยู่ในแก้วน้ำใสแล้วเห็นหลอดดูดคล้าย “หักงอ” ตรงผิวน้ำ เกิดจากสมบัติใดของแสง?',
        visualCueTh: 'แสงเดินทางจากน้ำ ──(ผ่านรอยต่อตัวกลาง)──▶ อากาศ แล้วเปลี่ยนแนวการเคลื่อนที่',
        choices: ['การสะท้อนของแสง', 'การหักเหของแสง', 'การดูดกลืนแสง', 'การเกิดเงามืด'],
        correctIndex: 1,
        hints: [
          'แสงเดินทางผ่านตัวกลางโปร่งใส 2 ชนิดที่มีความหนาแน่นต่างกัน (น้ำกับอากาศ)',
          'เมื่อแสงเปลี่ยนตัวกลาง อัตราเร็วเปลี่ยนทำให้แนวลำแสงเบนไปจากเดิม',
          'สมบัตินี้เรียกว่า “การหักเหของแสง (Refraction)”',
        ],
        explanationTh:
          'การหักเหของแสงเกิดขึ้นเมื่อแสงเดินทางข้ามตัวกลางต่างชนิดกัน (เช่น น้ำกับอากาศ) ทำให้เราเห็นวัตถุในน้ำดูตื้นหรือหักงอ',
      },
      {
        id: 'sf4_q5',
        promptTh: 'เหตุใดนักบินอวกาศที่อยู่นอกยานในอวกาศจึงไม่สามารถตะโกนคุยกันโดยตรงได้ ต้องใช้วิทยุสื่อสาร?',
        visualCueTh: 'อวกาศ = สุญญากาศ (ไม่มีอากาศหรือตัวกลาง)',
        choices: [
          'เพราะในอวกาศหนาวเกินไปจนเสียงแข็งตัว',
          'เพราะเสียงเป็นคลื่นกลที่ต้องอาศัยตัวกลางในการเคลื่อนที่ แต่อวกาศเป็นสุญญากาศ',
          'เพราะแรงโน้มถ่วงในอวกาศดูดเสียงไว้ทั้งหมด',
          'เพราะแสงอาทิตย์กลบเสียงของนักบินอวกาศ',
        ],
        correctIndex: 1,
        hints: [
          'เสียงเดินทางผ่านของแข็ง ของเหลว และแก๊ส (อากาศ) ได้',
          'อวกาศเป็นสุญญากาศ ไม่มีอนุภาคอากาศให้คลื่นเสียงสั่นส่งต่อไปได้',
          'เสียงต้องอาศัยตัวกลางในการเคลื่อนที่ จึงเดินทางผ่านสุญญากาศไม่ได้',
        ],
        explanationTh:
          'เสียงต้องอาศัยตัวกลาง (ของแข็ง ของเหลว หรือแก๊ส) ในการถ่ายโอนการสั่นสะเทือน อวกาศเป็นสุญญากาศจึงไม่มีตัวกลางนำเสียง ต้องใช้คลื่นวิทยุแทน',
      },
    ],
  },
  {
    id: 'stage_5',
    order: 5,
    titleTh: 'ด่าน 5: โลก ดาราศาสตร์ & กระบวนการวิทยาศาสตร์',
    shortTitleTh: 'ดาราศาสตร์ & ทดลอง',
    topicTagTh: 'โลก อวกาศ และตัวแปรการทดลอง',
    descriptionTh: 'เข้าใจข้างขึ้น–ข้างแรม สุริยุปราคา–จันทรุปราคา ฤดูกาล และตัวแปรต้น–ตัวแปรตาม–ตัวแปรควบคุม',
    passMinCorrect: 4,
    rewardCoins: SCIENCE_STAGE_REWARD_COINS,
    questions: [
      {
        id: 'sf5_q1',
        promptTh: 'ปรากฏการณ์ “สุริยุปราคา” เกิดขึ้นเมื่อดวงอาทิตย์ โลก และดวงจันทร์เรียงตัวอยู่ในแนวเส้นตรงแบบใด?',
        visualCueTh: 'เงาของดวงจันทร์พาดลงบนผิวโลก ทำให้คนบนโลกเห็นดวงอาทิตย์มืดลง',
        choices: [
          'ดวงอาทิตย์ — ดวงจันทร์ — โลก (เกิดช่วงแรม 15 ค่ำ)',
          'ดวงอาทิตย์ — โลก — ดวงจันทร์ (เกิดช่วงขึ้น 15 ค่ำ)',
          'โลก — ดวงอาทิตย์ — ดวงจันทร์',
          'ดวงจันทร์ทำมุมฉาก 90° กับโลกและดวงอาทิตย์',
        ],
        correctIndex: 0,
        hints: [
          'สุริยุปราคา คือ ดวงจันทร์มา “บัง” ดวงอาทิตย์ไม่ให้แสงส่องมาถึงโลก',
          'ดังนั้น “ดวงจันทร์” ต้องอยู่ตรงกลางระหว่างดวงอาทิตย์กับโลก',
          'เรียงเป็น ดวงอาทิตย์ — ดวงจันทร์ — โลก ซึ่งตรงกับวันเดือนดับ (แรม 15 ค่ำ)',
        ],
        explanationTh:
          'สุริยุปราคาเกิดเมื่อดวงจันทร์โคจรมาอยู่ตรงกลางระหว่างดวงอาทิตย์กับโลก (ดวงอาทิตย์—ดวงจันทร์—โลก) ในวันแรม 15 ค่ำ',
      },
      {
        id: 'sf5_q2',
        promptTh: 'สาเหตุหลักที่ทำให้โลกเกิด “ฤดูกาล” แตกต่างกันในรอบ 1 ปีคือข้อใด?',
        visualCueTh: 'แกนหมุนโลกเอียง 23.5° คงที่ขณะโคจรรอบดวงอาทิตย์ครบ 1 รอบใน 1 ปี',
        choices: [
          'โลกหมุนรอบตัวเองครบ 1 รอบใน 24 ชั่วโมง',
          'แกนโลกเอียง 23.5 องศา ขณะโคจรรอบดวงอาทิตย์',
          'ดวงจันทร์โคจรรอบโลกครบ 1 รอบ',
          'ดวงอาทิตย์ขยายและหดขนาดในแต่ละเดือน',
        ],
        correctIndex: 1,
        hints: [
          'โลกหมุนรอบตัวเองทำให้เกิด “กลางวัน–กลางคืน” ไม่ใช่ฤดูกาล',
          'การที่ซีกโลกเหนือและซีกโลกใต้เอียงเข้าหาหรือเอียงออกจากดวงอาทิตย์สลับกันตลอดปีทำให้รับแสงไม่เท่ากัน',
          'สาเหตุหลักคือ “แกนโลกเอียง 23.5 องศา ขณะโคจรรอบดวงอาทิตย์”',
        ],
        explanationTh:
          'ฤดูกาลเกิดจากแกนหมุนของโลกเอียงทำมุม 23.5° ขณะโคจรรอบดวงอาทิตย์ ทำให้ซีกโลกเหนือและใต้ได้รับพลังงานแสงอาทิตย์ต่างกันในแต่ละช่วงปี',
      },
      {
        id: 'sf5_q3',
        promptTh: 'ในวัน “ขึ้น 15 ค่ำ” (วันเพ็ญ) คนบนโลกจะมองเห็นดวงจันทร์มีลักษณะอย่างไร?',
        visualCueTh: 'นึกถึงห้องทดลองข้างขึ้น–ข้างแรม: ดวงจันทร์อยู่ฝั่งตรงข้ามดวงอาทิตย์ (มุม 180°)',
        choices: [
          'มืดสนิททั้งดวงมองไม่เห็น',
          'สว่างครึ่งดวงด้านขวา',
          'สว่างเต็มดวงกลมโต',
          'เห็นเป็นเสี้ยวบางๆ เท่านั้น',
        ],
        correctIndex: 2,
        hints: [
          'วันเพ็ญขึ้น 15 ค่ำ เช่น วันลอยกระทง ดวงจันทร์บนท้องฟ้ามีรูปร่างอย่างไร?',
          'เมื่อดวงจันทร์อยู่ด้านตรงข้ามดวงอาทิตย์ แสงอาทิตย์ส่องกระทบด้านที่หันเข้าหาโลกเต็มที่',
          'มองเห็นดวงจันทร์ “สว่างเต็มดวง”',
        ],
        explanationTh:
          'วันขึ้น 15 ค่ำ ดวงจันทร์โคจรมาอยู่ฝั่งตรงข้ามกับดวงอาทิตย์ ด้านที่ได้รับแสงจึงหันเข้าหาโลกเต็มดวง ทำให้เห็นพระจันทร์เต็มดวง',
      },
      {
        id: 'sf5_q4',
        promptTh: 'นักเรียนทดลองปลูกถั่วเขียว 3 กระถาง โดยใช้ดินและแสงเท่ากัน แต่ “รดน้ำวันละ 10 mL, 30 mL และ 60 mL” แล้ววัด “ความสูงของต้นถั่วเขียวหลัง 7 วัน” ข้อใดคือ “ตัวแปรต้น”?',
        visualCueTh: 'ตัวแปรต้น = สิ่งที่จัดให้ต่างกัน · ตัวแปรตาม = ผลที่วัด · ตัวแปรควบคุม = สิ่งที่ทำให้เหมือนกัน',
        choices: [
          'ความสูงของต้นถั่วเขียวหลัง 7 วัน',
          'ปริมาณน้ำที่รดในแต่ละวัน',
          'ชนิดของดินและปริมาณแสงแดด',
          'จำนวนวันในการทดลอง (7 วัน)',
        ],
        correctIndex: 1,
        hints: [
          'ตัวแปรต้น (Independent Variable) คือ “สาเหตุ” หรือสิ่งที่ผู้ทดลองจงใจจัดให้แตกต่างกัน',
          'ในการทดลองนี้ กระถางทั้ง 3 ใบต่างกันที่อะไร?',
          'ต่างกันที่ “ปริมาณน้ำที่รดในแต่ละวัน” ส่วนความสูงคือตัวแปรตาม',
        ],
        explanationTh:
          'ปริมาณน้ำที่รดคือ “ตัวแปรต้น” (จัดให้ต่างกัน), ความสูงของต้นถั่วคือ “ตัวแปรตาม” (ผลที่วัด), ส่วนดิน แสง และระยะเวลาคือ “ตัวแปรควบคุม”',
      },
      {
        id: 'sf5_q5',
        promptTh: 'หินชนิดใดเกิดจากการทับถมและอัดแน่นของตะกอนเป็นเวลานาน มักพบซากดึกดำบรรพ์ (ฟอสซิล) แทรกอยู่?',
        visualCueTh: 'วัฏจักรหิน 3 ประเภท: หินอัคนี (เย็นตัวจากแมกมา) · หินตะกอน (ทับถม) · หินแปร (ความร้อนและแรงดันสูง)',
        choices: ['หินอัคนี เช่น หินแกรนิต', 'หินตะกอน เช่น หินทรายและหินปูน', 'หินแปร เช่น หินอ่อน', 'หินภูเขาไฟ เช่น หินบะซอลต์'],
        correctIndex: 1,
        hints: [
          'แมกมาร้อนจัดในหินอัคนีและความร้อนแรงดันสูงในหินแปรจะทำลายซากสิ่งมีชีวิต',
          'ซากพืชซากสัตว์จะถูกเก็บรักษาไว้ได้ดีเมื่อถูกโคลนและทรายค่อยๆ ทับถมเป็นชั้นๆ',
          'หินที่เกิดจากการทับถมและพบฟอสซิลบ่อยที่สุดคือ “หินตะกอน”',
        ],
        explanationTh:
          'หินตะกอน (เช่น หินทราย หินปูน หินดินดาน) เกิดจากการทับถมและเชื่อมประสานของตะกอน จึงมักเห็นเป็นชั้นและพบซากดึกดำบรรพ์ (ฟอสซิล)',
      },
    ],
  },
];

export interface ScienceLabProgressEntry {
  passed: boolean;
  challengesCleared: number;
  passedAt: string;
}

export interface ScienceStageProgressEntry {
  passed: boolean;
  bestScore: number;
  totalQuestions: number;
  attempts: number;
  hintsUsedTotal: number;
  passedAt: string;
}

export interface UserScienceFoundationProgress {
  uid: string;
  labs: Record<ScienceVisualLabId, ScienceLabProgressEntry>;
  stages: Record<ScienceQuestStageId, ScienceStageProgressEntry>;
  completed: boolean;
  completedAt: string;
  completionBonusClaimed: boolean;
  adminBypassed: boolean;
  adminBypassByUid: string;
  adminBypassAt: string;
  updatedAt: string;
}

export interface ScienceFoundationGateEvaluation {
  isMandatoryActive: boolean;
  isExemptRole: boolean;
  isPassed: boolean;
  isBypassed: boolean;
  isUnlocked: boolean;
  isBlocked: boolean;
  labsPassedCount: number;
  labsTotal: number;
  stagesPassedCount: number;
  stagesTotal: number;
  totalPassedUnits: number;
  totalRequiredUnits: number;
  overallPercent: number;
  blockMessageTh: string;
}

export function createDefaultScienceFoundationProgress(
  uid: string
): UserScienceFoundationProgress {
  return {
    uid,
    labs: {
      circuit_lab: { passed: false, challengesCleared: 0, passedAt: '' },
      density_lab: { passed: false, challengesCleared: 0, passedAt: '' },
      astronomy_lab: { passed: false, challengesCleared: 0, passedAt: '' },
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

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function safeStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function normalizeScienceFoundationProgress(
  uid: string,
  raw: unknown
): UserScienceFoundationProgress {
  const base = createDefaultScienceFoundationProgress(uid);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  const d = raw as Record<string, unknown>;
  const rawLabs = d.labs && typeof d.labs === 'object' ? (d.labs as Record<string, unknown>) : {};
  const rawStages = d.stages && typeof d.stages === 'object' ? (d.stages as Record<string, unknown>) : {};

  for (const labId of SCIENCE_VISUAL_LAB_IDS) {
    const entry = rawLabs[labId];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const e = entry as Record<string, unknown>;
      base.labs[labId] = {
        passed: Boolean(e.passed),
        challengesCleared: clampInt(e.challengesCleared, 0, 20, 0),
        passedAt: safeStr(e.passedAt, 64),
      };
    }
  }

  for (const stageId of SCIENCE_QUEST_STAGE_IDS) {
    const entry = rawStages[stageId];
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const e = entry as Record<string, unknown>;
      const totalQuestions = clampInt(e.totalQuestions, 5, 40, 5);
      base.stages[stageId] = {
        passed: Boolean(e.passed),
        bestScore: clampInt(e.bestScore, 0, totalQuestions, 0),
        totalQuestions,
        attempts: clampInt(e.attempts, 0, 999, 0),
        hintsUsedTotal: clampInt(e.hintsUsedTotal, 0, 9999, 0),
        passedAt: safeStr(e.passedAt, 64),
      };
    }
  }

  const allLabsPassed = SCIENCE_VISUAL_LAB_IDS.every((id) => base.labs[id].passed);
  const allStagesPassed = SCIENCE_QUEST_STAGE_IDS.every((id) => base.stages[id].passed);
  base.completed = allLabsPassed && allStagesPassed;
  base.completedAt = base.completed ? safeStr(d.completedAt, 64) : '';
  base.completionBonusClaimed = Boolean(d.completionBonusClaimed);
  base.adminBypassed = Boolean(d.adminBypassed);
  base.adminBypassByUid = safeStr(d.adminBypassByUid, 128);
  base.adminBypassAt = safeStr(d.adminBypassAt, 64);
  base.updatedAt = safeStr(d.updatedAt, 64);
  return base;
}

export function evaluateScienceFoundationGate(params: {
  role?: string | null;
  progress: UserScienceFoundationProgress;
  mandatoryEnabled: boolean;
  mandatoryMessageTh?: string;
}): ScienceFoundationGateEvaluation {
  const { role, progress, mandatoryEnabled, mandatoryMessageTh } = params;
  const isExemptRole = role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'PARENT';
  const labsPassedCount = SCIENCE_VISUAL_LAB_IDS.filter((id) => progress.labs[id]?.passed).length;
  const stagesPassedCount = SCIENCE_QUEST_STAGE_IDS.filter((id) => progress.stages[id]?.passed).length;
  const labsTotal = SCIENCE_VISUAL_LAB_IDS.length;
  const stagesTotal = SCIENCE_QUEST_STAGE_IDS.length;
  const totalPassedUnits = labsPassedCount + stagesPassedCount;
  const totalRequiredUnits = labsTotal + stagesTotal;
  const overallPercent = Math.round((totalPassedUnits / totalRequiredUnits) * 100);

  const isPassed = labsPassedCount >= labsTotal && stagesPassedCount >= stagesTotal;
  const isBypassed = Boolean(progress.adminBypassed);
  const isMandatoryActive = Boolean(mandatoryEnabled) && !isExemptRole;
  const isUnlocked = !isMandatoryActive || isPassed || isBypassed;
  const isBlocked = !isUnlocked;

  const defaultMsg =
    'ทุกคนต้องผ่านด่าน "วิทย์สนุกปูพื้นฐาน" ครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับก่อน จึงจะปลดล็อกลานเกมและห้องสอบเต็มรูปแบบครับ';

  return {
    isMandatoryActive,
    isExemptRole,
    isPassed,
    isBypassed,
    isUnlocked,
    isBlocked,
    labsPassedCount,
    labsTotal,
    stagesPassedCount,
    stagesTotal,
    totalPassedUnits,
    totalRequiredUnits,
    overallPercent,
    blockMessageTh: (mandatoryMessageTh || '').trim() || defaultMsg,
  };
}
