/**
 * Shared types, curated beginner-to-M.1 English Fun Lab curriculum, 3 Visual English Labs,
 * 5-Stage Scaffolded English Quest (with 3-step progressive hints), and pure gate evaluators.
 *
 * Pure TypeScript with zero browser/DOM/Node imports so both server and client import it safely.
 */

export type EnglishVisualLabId = 'sentence_builder' | 'tense_timeline' | 'vocab_context';
export type EnglishQuestStageId = 'stage_1' | 'stage_2' | 'stage_3' | 'stage_4' | 'stage_5' | 'stage_6' | 'stage_7' | 'stage_8' | 'stage_9' | 'stage_10';

export const ENGLISH_VISUAL_LAB_IDS: readonly EnglishVisualLabId[] = [
  'sentence_builder',
  'tense_timeline',
  'vocab_context',
] as const;

export const ENGLISH_QUEST_STAGE_IDS: readonly EnglishQuestStageId[] = [
  'stage_1',
  'stage_2',
  'stage_3',
  'stage_4',
  'stage_5',,
  'stage_6',
  'stage_7',
  'stage_8',
  'stage_9',
  'stage_10',
] as const;

/** ด่านบังคับปูพื้นฐาน (ปลดล็อกเกม/ข้อสอบ) — ด่านพิเศษ 6-10 เป็นด่านเสริม ไม่บังคับ */
export const ENGLISH_REQUIRED_STAGE_IDS: readonly EnglishQuestStageId[] = [
  'stage_1',
  'stage_2',
  'stage_3',
  'stage_4',
  'stage_5',
];
export const ENGLISH_BONUS_STAGE_IDS: readonly EnglishQuestStageId[] = [
  'stage_6',
  'stage_7',
  'stage_8',
  'stage_9',
  'stage_10',
];

export interface EnglishVisualLabMeta {
  id: EnglishVisualLabId;
  order: number;
  titleTh: string;
  shortTitleTh: string;
  subtitleTh: string;
  conceptTh: string;
  rewardCoins: number;
}

export const ENGLISH_VISUAL_LABS: readonly EnglishVisualLabMeta[] = [
  {
    id: 'sentence_builder',
    order: 1,
    titleTh: 'เครื่องประกอบประโยค (Sentence Builder)',
    shortTitleTh: 'ประกอบประโยค',
    subtitleTh: 'เรียงบล็อกคำศัพท์ตามโครงสร้าง ประธาน + กริยา + กรรม + คำบอกเวลา ให้เห็นโครงประโยคชัดเจน',
    conceptTh: 'ประโยคภาษาอังกฤษมีลำดับชัดเจน: ประธาน (Subject) + กริยา (Verb) + ส่วนขยาย (Object/Time)',
    rewardCoins: 30,
  },
  {
    id: 'tense_timeline',
    order: 2,
    titleTh: 'ไทม์ไลน์กาลเวลา (Tense Timeline)',
    shortTitleTh: 'ไทม์ไลน์ Tense',
    subtitleTh: 'เลื่อนเข็มเวลา อดีต–ปัจจุบัน–อนาคต แล้วเลือกกริยาให้ตรงคำบอกเวลา เช่น yesterday, now, tomorrow',
    conceptTh: 'จับคีย์เวิร์ดบอกเวลาให้เจอก่อน (every day / now / yesterday / tomorrow) แล้วเลือก Tense ให้ตรงช่วงเวลา',
    rewardCoins: 30,
  },
  {
    id: 'vocab_context',
    order: 3,
    titleTh: 'นักสืบคำศัพท์ & บริบท (Context Detective)',
    shortTitleTh: 'นักสืบคำศัพท์',
    subtitleTh: 'สังเกตคำใบ้ในสถานการณ์จริง (โรงเรียน สนามบิน ร้านอาหาร) แล้วเลือกคำศัพท์และคำบุพบทให้ถูกต้อง',
    conceptTh: 'ไม่ต้องแปลออกทุกคำ แค่มองหา "คำใบ้บริบท" รอบช่องว่างก็เดาความหมายและเลือกคำตอบถูกได้ทันที',
    rewardCoins: 30,
  },
] as const;

export interface EnglishQuestQuestion {
  id: string;
  stageId: EnglishQuestStageId;
  levelTag: 'พื้นฐานง่าย' | 'ฝึกคล่อง' | 'ท้าทาย ม.1';
  promptTh: string;
  visualCueTh: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  hints: [string, string, string];
  explanationTh: string;
}

export interface EnglishQuestStageMeta {
  id: EnglishQuestStageId;
  order: number;
  titleTh: string;
  shortTitleTh: string;
  subtitleTh: string;
  topicTagTh: string;
  passMinCorrect: number;
  rewardCoins: number;
  questions: EnglishQuestQuestion[];
}

export const ENGLISH_QUEST_STAGES: readonly EnglishQuestStageMeta[] = [
  {
    id: 'stage_1',
    order: 1,
    titleTh: 'ด่าน 1 · a / an / the & คำนามเอกพจน์–พหูพจน์',
    shortTitleTh: 'Article & นาม',
    subtitleTh: 'แยกการใช้ a, an, the และเปลี่ยนคำนามเป็นพหูพจน์ที่ออกสอบเข้า ม.1 บ่อยที่สุด',
    topicTagTh: 'Articles & Nouns',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'ef_s1_q1',
        stageId: 'stage_1',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกคำนำหน้านามที่ถูกต้อง: "My sister eats ___ apple every morning."',
        visualCueTh: 'กฎสำคัญ: ใช้ an หน้าคำที่ออกเสียงสระ (a, e, i, o, u) และใช้ a หน้าเสียงพยัญชนะ',
        choices: ['a', 'an', 'the', 'many'],
        correctIndex: 1,
        hints: [
          'ดูคำที่ตามหลังช่องว่างคือคำว่า "apple" (แอปเปิล 1 ผล)',
          '"apple" ขึ้นต้นด้วยเสียงสระ "แอะ" (a)',
          'คำนามเอกพจน์ที่ขึ้นต้นด้วยเสียงสระต้องใช้ "an" → an apple',
        ],
        explanationTh: 'apple เป็นคำนามนับได้เอกพจน์และขึ้นต้นด้วยเสียงสระ จึงต้องใช้ "an apple"',
      },
      {
        id: 'ef_s1_q2',
        stageId: 'stage_1',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกคำนำหน้านามที่ถูกต้อง: "He waited for ___ hour at the bus stop."',
        visualCueTh: 'กับดักยอดฮิต! ดูที่ "เสียงอ่าน" ไม่ใช่แค่ตัวอักษรตัวแรก (hour อ่านว่า อาว-เออะ)',
        choices: ['a', 'an', 'some', 'these'],
        correctIndex: 1,
        hints: [
          'คำว่า hour ตัว h ไม่ออกเสียง (Silent H)',
          'hour ออกเสียงว่า "อาว-เออะ" ซึ่งเป็นเสียงสระ',
          'เมื่อออกเสียงขึ้นต้นด้วยเสียงสระ ต้องใช้ "an" → an hour',
        ],
        explanationTh: 'hour ตัว h ไม่ออกเสียง ทำให้ออกเสียงขึ้นต้นด้วยเสียงสระ จึงต้องใช้ "an hour" (ข้อสอบ ม.1 ออกบ่อยมาก!)',
      },
      {
        id: 'ef_s1_q3',
        stageId: 'stage_1',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกคำนำหน้านามที่ถูกต้อง: "___ sun rises in the east."',
        visualCueTh: 'สิ่งที่มีเพียงหนึ่งเดียวในโลก (sun, moon, earth, sky) ต้องใช้คำนำหน้านามเฉพาะ',
        choices: ['A', 'An', 'The', 'Some'],
        correctIndex: 2,
        hints: [
          'ดวงอาทิตย์ (sun) มีกี่ดวงในระบบสุริยะของเรา?',
          'สิ่งที่มีหนึ่งเดียวหรือชี้เฉพาะเจาะจงต้องใช้ "The"',
          'คำตอบคือ "The sun rises in the east."',
        ],
        explanationTh: 'sun มีเพียงหนึ่งเดียวที่เป็นที่รู้จักทั่วไป จึงต้องใช้ "The" นำหน้า',
      },
      {
        id: 'ef_s1_q4',
        stageId: 'stage_1',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'ข้อใดเป็นรูปพหูพจน์ (Plural) ที่ถูกต้องของประโยค: "There are five ___ in the playground."',
        visualCueTh: 'คำว่า child เป็นนามพหูพจน์เปลี่ยนรูป (Irregular Plural) ไม่เติม s ตรงๆ!',
        choices: ['childs', 'childes', 'children', 'child'],
        correctIndex: 2,
        hints: [
          'สังเกตคำว่า "five" (5 คน) แปลว่าต้องใช้รูปพหูพจน์',
          'คำว่า child ไม่ใช่เติม s (ห้ามใช้ childs)',
          'รูปพหูพจน์ของ child คือ children (เด็กหลายคน)',
        ],
        explanationTh: 'child (เด็ก 1 คน) เปลี่ยนรูปพหูพจน์เป็น children (เด็กหลายคน) ไม่เติม s',
      },
      {
        id: 'ef_s1_q5',
        stageId: 'stage_1',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'ข้อใดใช้คำบอกปริมาณกับคำนามนับไม่ได้ถูกต้อง: "Please give me ___ water."',
        visualCueTh: 'water (น้ำ) เป็นคำนามนับไม่ได้ (Uncountable Noun) ใช้ a / an / many ไม่ได้!',
        choices: ['a', 'an', 'many', 'some'],
        correctIndex: 3,
        hints: [
          'น้ำ (water) นับเป็น 1 น้ำ 2 น้ำ ไม่ได้ → ตัด a, an และ many ทิ้งทันที',
          'many ใช้กับคำนามนับได้พหูพจน์เท่านั้น',
          'some ใช้ได้กับทั้งคำนามนับไม่ได้และประโยคขอร้องอย่างสุภาพ → some water',
        ],
        explanationTh: 'water เป็นคำนามนับไม่ได้ ใช้ some ได้ (และในประโยคขอร้อง Please give me... ใช้ some)',
      },
    ],
  },
  {
    id: 'stage_2',
    order: 2,
    titleTh: 'ด่าน 2 · ประธาน–กริยา & สรรพนาม (S–V & Pronouns)',
    shortTitleTh: 'ประธาน-กริยา',
    subtitleTh: 'จับคู่ประธานกับ Verb to be / Verb เติม s และเลือกสรรพนามให้ถูกต้องไม่สับสน',
    topicTagTh: 'Subject–Verb & Pronouns',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'ef_s2_q1',
        stageId: 'stage_2',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "My father ___ a doctor at a big hospital."',
        visualCueTh: 'My father = 1 คน (แทนด้วย He) → ใช้ is, am หรือ are?',
        choices: ['am', 'is', 'are', 'were'],
        correctIndex: 1,
        hints: [
          'ประธานคือ My father (พ่อของฉัน 1 คน = เอกพจน์)',
          'He / She / It / นามเอกพจน์ คู่กับ "is"',
          'คำตอบคือ "My father is a doctor..."',
        ],
        explanationTh: 'My father เป็นประธานเอกพจน์บุรุษที่ 3 (เทียบเท่า He) จึงต้องใช้กริยา "is"',
      },
      {
        id: 'ef_s2_q2',
        stageId: 'stage_2',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "Mint and Ploy ___ to school by bus every day."',
        visualCueTh: 'นับจำนวนประธานให้ดี! Mint and Ploy มี 2 คน (เทียบเท่า They)',
        choices: ['go', 'goes', 'going', 'is going'],
        correctIndex: 0,
        hints: [
          'Mint and Ploy มี 2 คน = ประธานพหูพจน์ (They)',
          'ประโยคกิจวัตรประจำวัน (every day) ถ้าประธานเป็นพหูพจน์ กริยาไม่ต้องเติม s/es',
          'คำตอบคือ "go" (Mint and Ploy go to school...)',
        ],
        explanationTh: 'Mint and Ploy เป็นประธานพหูพจน์ (2 คน) ใน Present Simple จึงใช้กริยาช่อง 1 ไม่เติม s คือ "go"',
      },
      {
        id: 'ef_s2_q3',
        stageId: 'stage_2',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "She ___ her homework every evening."',
        visualCueTh: 'She = ประธานเอกพจน์ 1 คน ใน Present Simple → กริยาต้องเติม s หรือ es!',
        choices: ['do', 'does', 'doing', 'done'],
        correctIndex: 1,
        hints: [
          'ประธานคือ She และมีคำว่า every evening (ทำเป็นประจำ)',
          'คำกริยา do ลงท้ายด้วย o เมื่อประธานเป็น He/She/It ต้องเติม es',
          'do + es = does → "She does her homework every evening."',
        ],
        explanationTh: 'ประธาน She เป็นเอกพจน์ใน Present Simple คำว่า do ลงท้ายด้วย o จึงเปลี่ยนเป็น "does"',
      },
      {
        id: 'ef_s2_q4',
        stageId: 'stage_2',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกสรรพนามที่ถูกต้อง: "Look at Pim! ___ is wearing ___ new blue dress."',
        visualCueTh: 'ช่องแรกอยู่หน้ากริยา (ประธาน) · ช่องสองวางหน้าคำนาม "new blue dress" (แสดงความเป็นเจ้าของ)',
        choices: ['Her / she', 'She / her', 'She / hers', 'He / his'],
        correctIndex: 1,
        hints: [
          'Pim เป็นผู้หญิง และช่องแรกทำหน้าที่เป็นประธาน → ใช้ "She"',
          'ช่องสองขยายคำนาม "new blue dress" (ชุดของเธอ) ต้องใช้ Possessive Adjective คือ "her"',
          'รวมกันได้ "She is wearing her new blue dress."',
        ],
        explanationTh: 'ช่องแรกเป็นประธานใช้ She และช่องสองขยายคำนาม dress ใช้ her (her + noun)',
      },
      {
        id: 'ef_s2_q5',
        stageId: 'stage_2',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'เลือกคำถามที่ถูกต้อง: "___ your brother like playing football?"',
        visualCueTh: 'สังเกตคำว่า like (กริยาแท้) และประธาน "your brother" (พี่/น้องชาย 1 คน)',
        choices: ['Do', 'Does', 'Is', 'Are'],
        correctIndex: 1,
        hints: [
          'ประโยคนี้มีกริยาแท้ "like" อยู่แล้ว จึงต้องใช้ Do หรือ Does มาช่วยตั้งคำถาม (ไม่ใช่ Is/Are)',
          'your brother = 1 คน (He)',
          'ประธานเอกพจน์ He/She/It ใช้ "Does" ขึ้นต้นคำถาม → Does your brother like...?',
        ],
        explanationTh: 'ประโยคคำถาม Present Simple ที่มีกริยาแท้ (like) และประธานเอกพจน์ (your brother) ต้องใช้ "Does"',
      },
    ],
  },
  {
    id: 'stage_3',
    order: 3,
    titleTh: 'ด่าน 3 · กาลเวลาพื้นฐาน 4 Tenses ที่ออกสอบทุกปี',
    shortTitleTh: '4 Tenses หลัก',
    subtitleTh: 'มองหาคำบอกเวลาแล้วเลือก Present Simple, Continuous, Past Simple และ Future ได้แม่นยำ',
    topicTagTh: 'Core 4 Tenses',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'ef_s3_q1',
        stageId: 'stage_3',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "Listen! The birds ___ in the tree right now."',
        visualCueTh: 'คีย์เวิร์ด: "Listen!" และ "right now" = กำลังเกิดขึ้นตอนนี้ (is/am/are + V-ing)',
        choices: ['sing', 'sang', 'are singing', 'will sing'],
        correctIndex: 2,
        hints: [
          '"Listen!" และ "right now" บอกว่าเหตุการณ์กำลังเกิดขึ้นในขณะที่พูด',
          'โครงสร้าง Present Continuous คือ is / am / are + V-ing',
          'The birds มีหลายตัว (พหูพจน์) จึงใช้ "are singing"',
        ],
        explanationTh: 'มีคำว่า Listen! และ right now แสดงเหตุการณ์กำลังเกิด และ The birds เป็นพหูพจน์ จึงใช้ "are singing"',
      },
      {
        id: 'ef_s3_q2',
        stageId: 'stage_3',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "We ___ to Chiang Mai last weekend."',
        visualCueTh: 'คีย์เวิร์ด: "last weekend" (สุดสัปดาห์ที่แล้ว) = อดีตจบไปแล้ว ใช้กริยาช่อง 2 (V2)',
        choices: ['go', 'goes', 'went', 'will go'],
        correctIndex: 2,
        hints: [
          '"last weekend" เป็นคำบอกเวลาในอดีต (Past Simple)',
          'กริยาช่อง 2 ของ go คืออะไร? (go → ? → gone)',
          'go เปลี่ยนรูปเป็น "went" → We went to Chiang Mai last weekend.',
        ],
        explanationTh: 'last weekend บอกอดีตที่จบแล้ว จึงใช้ Past Simple (V2) ซึ่งรูปอดีตของ go คือ "went"',
      },
      {
        id: 'ef_s3_q3',
        stageId: 'stage_3',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "Tomorrow, our class ___ the science museum."',
        visualCueTh: 'คีย์เวิร์ด: "Tomorrow" (พรุ่งนี้) = อนาคต ใช้ will + กริยาช่อง 1 ไม่ผัน',
        choices: ['visited', 'visits', 'will visit', 'visiting'],
        correctIndex: 2,
        hints: [
          'คำว่า "Tomorrow" แปลว่าพรุ่งนี้ ซึ่งเป็นเหตุการณ์ในอนาคต',
          'Future Simple ใช้โครงสร้าง will + V1 (ไม่เติม s/ed)',
          'คำตอบคือ "will visit"',
        ],
        explanationTh: 'Tomorrow เป็นคำบอกเวลาในอนาคต จึงใช้ Future Simple: will + V1 = "will visit"',
      },
      {
        id: 'ef_s3_q4',
        stageId: 'stage_3',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "Did you ___ your grandmother yesterday?"',
        visualCueTh: 'กับดักข้อสอบ ม.1! หลัง Did / Didn\'t กริยาต้องกลับเป็นช่อง 1 ไม่เติม ed!',
        choices: ['visited', 'visit', 'visiting', 'visits'],
        correctIndex: 1,
        hints: [
          'สังเกตคำขึ้นต้นประโยคว่ามี "Did" ซึ่งเป็นรูปอดีตอยู่แล้ว',
          'เมื่อมี Did ช่วยแล้ว กริยาแท้ด้านหลังต้องกลับเป็นรูปเดิม (V1 / Infinitive)',
          'ห้ามใช้ visited หลัง Did → คำตอบที่ถูกคือ "visit"',
        ],
        explanationTh: 'หลังกริยาช่วย Did / Didn\'t ต้องตามด้วยกริยาช่อง 1 รูปเดิม (V1) เสมอ จึงตอบ "visit"',
      },
      {
        id: 'ef_s3_q5',
        stageId: 'stage_3',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'เลือกกริยาที่ถูกต้อง: "Water ___ at 100 degrees Celsius."',
        visualCueTh: 'ความจริงทางวิทยาศาสตร์ที่เป็นจริงเสมอ ใช้ Present Simple (V1 / V-s)',
        choices: ['boil', 'boils', 'boiled', 'is boiling'],
        correctIndex: 1,
        hints: [
          'น้ำเดือดที่ 100 องศาเซลเซียส เป็นความจริงทางธรรมชาติ → ใช้ Present Simple',
          'Water เป็นคำนามนับไม่ได้ นับเป็นเอกพจน์ (เทียบเท่า It)',
          'ประธานเอกพจน์ใน Present Simple ต้องเติม s → "boils"',
        ],
        explanationTh: 'ความจริงทางวิทยาศาสตร์ใช้ Present Simple และ Water เป็นนามนับไม่ได้ (เอกพจน์) จึงเติม s เป็น "boils"',
      },
    ],
  },
  {
    id: 'stage_4',
    order: 4,
    titleTh: 'ด่าน 4 · บุพบท (in/on/at) คำถาม Wh- & คำเชื่อม',
    shortTitleTh: 'บุพบท & คำเชื่อม',
    subtitleTh: 'ใช้สามเหลี่ยมเวลา in–on–at เลือก Wh-Questions และเชื่อมประโยคเหตุผลได้ตรงจุด',
    topicTagTh: 'Prepositions & Connectors',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'ef_s4_q1',
        stageId: 'stage_4',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกคำบุพบทที่ถูกต้อง: "Our English test starts ___ 9:00 a.m. ___ Monday."',
        visualCueTh: 'จำง่าย: at + เวลาเป๊ะ (นาฬิกา) · on + วัน/วันที่ · in + เดือน/ปี/ฤดู',
        choices: ['in / on', 'at / on', 'on / at', 'at / in'],
        correctIndex: 1,
        hints: [
          '9:00 a.m. เป็นเวลาบอกนาฬิกาที่เจาะจง → ใช้ "at"',
          'Monday เป็นชื่อวันในสัปดาห์ → ใช้ "on"',
          'รวมกันได้ "at 9:00 a.m. on Monday"',
        ],
        explanationTh: 'เวลาที่ระบุนาฬิกาใช้ at (at 9:00 a.m.) และชื่อวันใช้ on (on Monday)',
      },
      {
        id: 'ef_s4_q2',
        stageId: 'stage_4',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'เลือกคำถามที่ตรงกับคำตอบ: "A: ___ do you go to school?  B: By bicycle."',
        visualCueTh: 'คำตอบ "By bicycle" บอก "วิธีการเดินทาง" → ถามว่า "อย่างไร"',
        choices: ['Where', 'When', 'How', 'Who'],
        correctIndex: 2,
        hints: [
          'Where = ที่ไหน · When = เมื่อไร · Who = ใคร · How = อย่างไร',
          'คำตอบคือ "By bicycle" (โดยจักรยาน) ซึ่งตอบเรื่องวิธีการ',
          'คำถามที่ถามวิธีการเดินทางคือ "How do you go to school?"',
        ],
        explanationTh: 'การตอบด้วยยานพาหนะ (By bicycle) ตอบคำถามเรื่องวิธีการ จึงต้องใช้ "How"',
      },
      {
        id: 'ef_s4_q3',
        stageId: 'stage_4',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกคำเชื่อมที่ถูกต้อง: "Ton stayed at home ___ he had a high fever."',
        visualCueTh: 'ประโยคหน้า = ผลลัพธ์ (อยู่บ้าน) · ประโยคหลัง = สาเหตุ (มีไข้สูง)',
        choices: ['but', 'because', 'or', 'so'],
        correctIndex: 1,
        hints: [
          'ประโยคหลัง "he had a high fever" คือเหตุผลว่าทำไมต้นถึงอยู่บ้าน',
          'because แปลว่า "เพราะว่า" (ตามด้วยสาเหตุ) ส่วน so แปลว่า "ดังนั้น" (ตามด้วยผลลัพธ์)',
          'คำตอบคือ "Ton stayed at home because he had a high fever."',
        ],
        explanationTh: 'ประโยคหลังเป็นสาเหตุ (มีไข้สูง) จึงต้องเชื่อมด้วย "because" (เพราะว่า)',
      },
      {
        id: 'ef_s4_q4',
        stageId: 'stage_4',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'เลือกคำเชื่อมที่ถูกต้อง: "The math problem was difficult, ___ Nida solved it."',
        visualCueTh: 'ความหมายขัดแย้งกัน! (โจทย์ยาก ↔ นิดาแก้ได้สำเร็จ)',
        choices: ['and', 'because', 'but', 'or'],
        correctIndex: 2,
        hints: [
          'ส่วนหน้าบอกว่าโจทย์ยาก (เชิงลบ) ส่วนหลังบอกว่าแก้ได้ (เชิงบวก)',
          'คำเชื่อมความหมายขัดแย้งคือคำว่า "แต่"',
          '"แต่" ในภาษาอังกฤษคือ "but"',
        ],
        explanationTh: 'ทั้งสองประโยคมีความหมายขัดแย้งกัน (ยาก แต่ ทำได้) จึงใช้คำเชื่อม "but"',
      },
      {
        id: 'ef_s4_q5',
        stageId: 'stage_4',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'เลือกคำถามที่ถูกต้อง: "A: ___ is this backpack?  B: It is 450 baht."',
        visualCueTh: 'คำตอบเป็น "ราคาเงิน (450 baht)" → ถามราคาใช้ How much หรือ How many?',
        choices: ['How many', 'How much', 'How long', 'How often'],
        correctIndex: 1,
        hints: [
          'How many = จำนวนกี่ชิ้น (นามนับได้พหูพจน์) · How long = นานแค่ไหน · How often = บ่อยแค่ไหน',
          'การถามราคาสินค้าใช้ "How much"',
          'คำตอบคือ "How much is this backpack?"',
        ],
        explanationTh: 'การถามราคาสินค้าในภาษาอังกฤษใช้ "How much" (How much is...?)',
      },
    ],
  },
  {
    id: 'stage_5',
    order: 5,
    titleTh: 'ด่าน 5 · บทสนทนา & อ่านจับใจความสั้นแนวสอบ ม.1',
    shortTitleTh: 'สนทนา & การอ่าน',
    subtitleTh: 'ตอบโต้บทสนทนาอย่างสุภาพและจับใจความป้ายประกาศ–ข้อความสั้นให้ได้คะแนนเต็ม',
    topicTagTh: 'Conversation & Reading',
    passMinCorrect: 4,
    rewardCoins: 35,
    questions: [
      {
        id: 'ef_s5_q1',
        stageId: 'stage_5',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'บทสนทนา: "A: Thank you so much for helping me!  B: ___"',
        visualCueTh: 'เมื่อมีคนกล่าวขอบคุณ (Thank you) เราควรตอบกลับอย่างสุภาพว่า "ด้วยความยินดี / ไม่เป็นไร"',
        choices: ['Never mind.', 'You are welcome.', 'See you later.', 'Excuse me.'],
        correctIndex: 1,
        hints: [
          'Never mind ใช้ตอบเวลาคนขอโทษ · Excuse me ใช้ขอทางหรือเรียกความสนใจ',
          'สำนวนมาตรฐานตอบรับคำขอบคุณคือ "You are welcome."',
          'คำตอบคือ "You are welcome." (ด้วยความยินดีครับ/ค่ะ)',
        ],
        explanationTh: 'เมื่อมีคนขอบคุณ (Thank you) คำตอบรับที่สุภาพและถูกต้องที่สุดคือ "You are welcome."',
      },
      {
        id: 'ef_s5_q2',
        stageId: 'stage_5',
        levelTag: 'พื้นฐานง่าย',
        promptTh: 'บทสนทนาที่ร้านอาหาร: "Waiter: May I take your order?  Customer: ___"',
        visualCueTh: 'พนักงานถามว่า "ขอรับรายการอาหารเลยไหมครับ?" → ลูกค้าต้องสั่งอาหารอย่างสุภาพ',
        choices: [
          'I am fine, thank you.',
          'Yes, I would like fried rice, please.',
          'Nice to meet you.',
          'Here is my homework.',
        ],
        correctIndex: 1,
        hints: [
          'คำว่า "order" ในร้านอาหารหมายถึงการสั่งอาหาร',
          'สำนวนสุภาพในการสั่งอาหารคือ "I would like ..., please."',
          'คำตอบที่ตรงสถานการณ์ที่สุดคือ "Yes, I would like fried rice, please."',
        ],
        explanationTh: '"May I take your order?" คือขอรับออเดอร์อาหาร คำตอบที่เหมาะสมคือสั่งอาหารด้วย "I would like..."',
      },
      {
        id: 'ef_s5_q3',
        stageId: 'stage_5',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'อ่านป้ายประกาศ: "SCHOOL LIBRARY — Please keep quiet and do not bring food or drinks inside." ข้อใดปฏิบัติถูกต้อง?',
        visualCueTh: 'จับคีย์เวิร์ด: "keep quiet" (เงียบ) และ "do not bring food or drinks" (ห้ามนำอาหาร/เครื่องดื่มเข้า)',
        choices: [
          'Eat a sandwich while reading.',
          'Talk loudly with friends.',
          'Read a book silently without snacks.',
          'Drink milk tea near the bookshelf.',
        ],
        correctIndex: 2,
        hints: [
          'ป้ายสั่ง 2 อย่าง: 1) ให้เงียบ (keep quiet) และ 2) ห้ามอาหารและเครื่องดื่ม',
          'ตัดตัวเลือกที่มี sandwich, talk loudly, และ milk tea ออกทั้งหมด',
          'เหลือข้อเดียวที่ตรงกฎคือ "Read a book silently without snacks."',
        ],
        explanationTh: 'ป้ายขอให้เงียบ (silently) และห้ามอาหาร/เครื่องดื่ม (without snacks) จึงตอบข้อ ค',
      },
      {
        id: 'ef_s5_q4',
        stageId: 'stage_5',
        levelTag: 'ฝึกคล่อง',
        promptTh: 'อ่านข้อความสั้น: "Maya wakes up at 6:00 a.m. She walks her dog before breakfast, then catches the 7:15 bus to school." มายาทำสิ่งใดเป็นอันดับแรกหลังตื่นนอน?',
        visualCueTh: 'เรียงลำดับเวลาให้ดี! คำว่า "before breakfast" = ก่อนอาหารเช้า',
        choices: [
          'Catches the bus to school',
          'Eats breakfast',
          'Walks her dog',
          'Studies English',
        ],
        correctIndex: 2,
        hints: [
          'ดูประโยคที่สอง: "She walks her dog before breakfast..."',
          'before แปลว่า "ก่อน" → เธอพาสุนัขไปเดินเล่นก่อนกินอาหารเช้า',
          'ดังนั้นกิจกรรมแรกหลังตื่นนอนคือ "Walks her dog"',
        ],
        explanationTh: 'ข้อความระบุว่า "walks her dog before breakfast" จึงพาสุนัขเดินเล่นเป็นอันดับแรกหลังตื่นนอน',
      },
      {
        id: 'ef_s5_q5',
        stageId: 'stage_5',
        levelTag: 'ท้าทาย ม.1',
        promptTh: 'อ่านข้อความ: "The zoo opens from 9:00 a.m. to 5:00 p.m. Tickets are 100 baht for adults and half price for children under 12." เด็กอายุ 11 ปีต้องจ่ายค่าเข้าชมกี่บาท?',
        visualCueTh: 'คีย์เวิร์ดสำคัญ: "half price" = ครึ่งราคา · "under 12" = อายุต่ำกว่า 12 ปี',
        choices: ['100 baht', '75 baht', '50 baht', 'Free'],
        correctIndex: 2,
        hints: [
          'เด็กอายุ 11 ปี อยู่ในเกณฑ์ "under 12" (ต่ำกว่า 12 ปี)',
          'ค่าตั๋วผู้ใหญ่คือ 100 baht และเด็กได้ "half price" (ครึ่งราคา)',
          'ครึ่งหนึ่งของ 100 บาท คือ 50 baht!',
        ],
        explanationTh: 'เด็กอายุ 11 ปี (< 12 ปี) ได้ส่วนลดครึ่งราคา (half price) จาก 100 บาท เหลือ 50 baht',
      },
    ],
  },
{ id: 'stage_6', order: 6, titleTh: 'ด่านพิเศษ 6 · a/an/the และคำนามขั้นท้าทาย', shortTitleTh: 'a/an/the ขั้นท้าทาย', subtitleTh: 'some/any/much/many และพหูพจน์พิเศษ', topicTagTh: 'Articles & Nouns', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s6_q1', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: I have ___ umbrella.', visualCueTh: '☂️ ร่มหนึ่งคัน', choices: ['a', 'an', 'the', 'some'], correctIndex: 1, hints: ['umbrella ขึ้นต้นด้วยเสียงสระ', 'คำนามเอกพจน์นับได้ที่กล่าวถึงครั้งแรกใช้ a หรือ an', 'หน้าเสียงสระใช้ an'], explanationTh: 'umbrella ขึ้นต้นด้วยเสียงสระ จึงใช้ an umbrella' },
{ id: 'ef_s6_q2', stageId: 'stage_6', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: She is ___ honest girl.', visualCueTh: '👧 เด็กผู้หญิงซื่อสัตย์', choices: ['a', 'the', 'an', 'any'], correctIndex: 2, hints: ['honest อ่านว่า ออนเนสต์ ตัว h ไม่ออกเสียง', 'เสียงแรกของ honest คือเสียงสระ', 'หน้าเสียงสระใช้ an แม้ตัวอักษรแรกเป็นพยัญชนะ'], explanationTh: 'honest ขึ้นต้นด้วยเสียงสระเพราะ h ไม่ออกเสียง จึงใช้ an honest girl' },
{ id: 'ef_s6_q3', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: ___ sun rises in the east.', visualCueTh: '🌅 พระอาทิตย์ขึ้นทางทิศตะวันออก', choices: ['A', 'An', 'Some', 'The'], correctIndex: 3, hints: ['พระอาทิตย์มีเพียงดวงเดียว', 'สิ่งที่รู้กันว่ามีหนึ่งเดียวใช้ the', 'The sun เป็นสำนวนที่ใช้เสมอ'], explanationTh: 'พระอาทิตย์มีเพียงหนึ่งเดียว จึงใช้ The sun' },
{ id: 'ef_s6_q4', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: There is not ___ milk in the fridge.', visualCueTh: '🥛 ตู้เย็นไม่มีนมเหลือ', choices: ['any', 'some', 'many', 'a'], correctIndex: 0, hints: ['ประโยคนี้เป็นประโยคปฏิเสธ มีคำว่า not', 'milk เป็นคำนามนับไม่ได้', 'ประโยคปฏิเสธใช้ any'], explanationTh: 'ประโยคปฏิเสธใช้ any กับคำนามนับไม่ได้ จึงเป็น not any milk' },
{ id: 'ef_s6_q5', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: How ___ students are in your class?', visualCueTh: '🧑‍🎓 นักเรียนในห้องเรียน', choices: ['much', 'many', 'some', 'any'], correctIndex: 1, hints: ['students นับจำนวนได้', 'ถามจำนวนคำนามนับได้พหูพจน์', 'How many ใช้กับคำนามนับได้'], explanationTh: 'students เป็นคำนามนับได้พหูพจน์ จึงถาม How many students' },
{ id: 'ef_s6_q6', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: How ___ water do you drink every day?', visualCueTh: '💧 น้ำดื่มทุกวัน', choices: ['many', 'few', 'much', 'an'], correctIndex: 2, hints: ['water นับเป็นชิ้นไม่ได้', 'ถามปริมาณของสิ่งนับไม่ได้', 'How much ใช้กับคำนามนับไม่ได้'], explanationTh: 'water เป็นคำนามนับไม่ได้ จึงถาม How much water' },
{ id: 'ef_s6_q7', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I need ___ advice from my teacher.', visualCueTh: '🧑‍🏫 ขอคำแนะนำจากครู', choices: ['an', 'many', 'a', 'some'], correctIndex: 3, hints: ['advice เป็นคำนามนับไม่ได้ ไม่มีรูปพหูพจน์', 'ประโยคบอกเล่าใช้ some', 'some ใช้ได้ทั้งคำนามนับได้พหูพจน์และนับไม่ได้'], explanationTh: 'advice นับไม่ได้และเป็นประโยคบอกเล่า จึงใช้ some advice' },
{ id: 'ef_s6_q8', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'รูปพหูพจน์ของ child คือข้อใด?', visualCueTh: '👶 เด็กหนึ่งคน → เด็กหลายคน', choices: ['children', 'childs', 'childes', 'childrens'], correctIndex: 0, hints: ['child เป็นคำนามพหูพจน์พิเศษ', 'ไม่เติม s ท้ายคำ', 'รูปพิเศษคือ children'], explanationTh: 'child เปลี่ยนเป็น children ในรูปพหูพจน์ ไม่เติม s' },
{ id: 'ef_s6_q9', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I brush my ___ every morning.', visualCueTh: '🦷 แปรงฟันทุกเช้า', choices: ['tooth', 'teeth', 'tooths', 'teeths'], correctIndex: 1, hints: ['ฟันในปากมีหลายซี่ ต้องใช้พหูพจน์', 'tooth เป็นพหูพจน์พิเศษ', 'tooth เปลี่ยนเป็น teeth'], explanationTh: 'ฟันหลายซี่ใช้ teeth ซึ่งเป็นพหูพจน์พิเศษของ tooth' },
{ id: 'ef_s6_q10', stageId: 'stage_6', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: There are ten ___ on the farm.', visualCueTh: '🐑 แกะสิบตัวในฟาร์ม', choices: ['sheeps', 'sheepes', 'sheep', 'a sheep'], correctIndex: 2, hints: ['จำนวนสิบตัวต้องใช้พหูพจน์', 'sheep เป็นคำที่เอกพจน์และพหูพจน์เขียนเหมือนกัน', 'ไม่เติม s ท้าย sheep'], explanationTh: 'sheep ใช้รูปเดียวกันทั้งเอกพจน์และพหูพจน์ จึงเป็น ten sheep' },
] },
{ id: 'stage_7', order: 7, titleTh: 'ด่านพิเศษ 7 · ประธาน กริยา และสรรพนามขั้นท้าทาย', shortTitleTh: 'สรรพนามขั้นท้าทาย', subtitleTh: 'possessive, object pronoun และ there is/are', topicTagTh: 'Pronouns & Agreement', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s7_q1', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: She ___ to school by bus every day.', visualCueTh: '🚌 เธอนั่งรถไปโรงเรียนทุกวัน', choices: ['go', 'goes', 'going', 'gone'], correctIndex: 1, hints: ['ประธาน She เป็นเอกพจน์บุรุษที่สาม', 'กิจวัตรทุกวันใช้ Present Simple', 'กริยาหลัง She ต้องเติม es'], explanationTh: 'ประธานเอกพจน์ She ใน Present Simple ใช้ goes' },
{ id: 'ef_s7_q2', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: They ___ very happy today.', visualCueTh: '😊 พวกเขามีความสุขวันนี้', choices: ['is', 'am', 'are', 'be'], correctIndex: 2, hints: ['ประธาน They เป็นพหูพจน์', 'verb to be สำหรับ They ในปัจจุบัน', 'They ใช้ are'], explanationTh: 'ประธานพหูพจน์ They ใช้ are' },
{ id: 'ef_s7_q3', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: This book is ___. I bought it yesterday.', visualCueTh: '📖 หนังสือเล่มนี้เป็นของฉัน', choices: ['my', 'me', 'I', 'mine'], correctIndex: 3, hints: ['หลัง is ไม่มีคำนามตามมา', 'ต้องใช้สรรพนามแสดงความเป็นเจ้าของที่ยืนเดี่ยวได้', 'mine แปลว่า ของฉัน'], explanationTh: 'ไม่มีคำนามตามหลัง จึงใช้ mine ไม่ใช่ my' },
{ id: 'ef_s7_q4', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: Please give the pen to ___.', visualCueTh: '🖊️ ส่งปากกาให้ฉันหน่อย', choices: ['me', 'I', 'my', 'mine'], correctIndex: 0, hints: ['หลังบุพบท to ต้องใช้กรรม', 'สรรพนามกรรมของ I คือ me', 'give to me แปลว่า ให้ฉัน'], explanationTh: 'หลัง to ใช้สรรพนามกรรม me' },
{ id: 'ef_s7_q5', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: ___ house is near the school.', visualCueTh: '🏠 บ้านของพวกเขาอยู่ใกล้โรงเรียน', choices: ['They', 'Their', 'Them', 'Theirs'], correctIndex: 1, hints: ['หน้าคำนาม house ต้องมีคำแสดงความเป็นเจ้าของ', 'ของพวกเขาใช้ their', 'their วางหน้าคำนามเสมอ'], explanationTh: 'หน้าคำนาม house ใช้ their แปลว่า ของพวกเขา' },
{ id: 'ef_s7_q6', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: There ___ two cats under the tree.', visualCueTh: '🐱🐱 แมวสองตัวใต้ต้นไม้', choices: ['is', 'am', 'are', 'be'], correctIndex: 2, hints: ['หลังช่องว่างคือ two cats เป็นพหูพจน์', 'There ตามด้วยคำนามพหูพจน์ใช้ are', 'There are แปลว่า มี หลายสิ่ง'], explanationTh: 'two cats เป็นพหูพจน์ จึงใช้ There are' },
{ id: 'ef_s7_q7', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: There ___ a book on the desk.', visualCueTh: '📚 หนังสือหนึ่งเล่มบนโต๊ะ', choices: ['are', 'were', 'am', 'is'], correctIndex: 3, hints: ['หลังช่องว่างคือ a book เป็นเอกพจน์', 'There ตามด้วยคำนามเอกพจน์ใช้ is', 'There is แปลว่า มี หนึ่งสิ่ง'], explanationTh: 'a book เป็นเอกพจน์ จึงใช้ There is' },
{ id: 'ef_s7_q8', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: He and I ___ good friends.', visualCueTh: '🤝 เขาและฉันเป็นเพื่อนที่ดีต่อกัน', choices: ['are', 'is', 'am', 'be'], correctIndex: 0, hints: ['He and I รวมกันเป็นสองคน', 'ประธานพหูพจน์ใช้ are', 'คิดเหมือน We are'], explanationTh: 'He and I เป็นประธานพหูพจน์ จึงใช้ are' },
{ id: 'ef_s7_q9', stageId: 'stage_7', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: The dog wagged ___ tail happily.', visualCueTh: '🐕 สุนัขกระดิกหางอย่างมีความสุข', choices: ['it', 'its', 'it is', 'their'], correctIndex: 1, hints: ['หน้าคำนาม tail ต้องแสดงความเป็นเจ้าของ', 'ของมัน ใช้ its ไม่มีเครื่องหมายอะพอสทรอฟี', 'it is ย่อเป็นรูปอื่นและใช้หน้าคำนามไม่ได้'], explanationTh: 'แสดงความเป็นเจ้าของของสัตว์ใช้ its วางหน้าคำนาม tail' },
{ id: 'ef_s7_q10', stageId: 'stage_7', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: Anna is my sister. I play with ___ every day.', visualCueTh: '👧 เล่นกับแอนนาทุกวัน', choices: ['she', 'hers', 'her', 'herself'], correctIndex: 2, hints: ['หลังบุพบท with ต้องใช้กรรม', 'สรรพนามกรรมของ she คือ her', 'play with her แปลว่า เล่นกับเธอ'], explanationTh: 'หลัง with ใช้สรรพนามกรรม her' },
] },
{ id: 'stage_8', order: 8, titleTh: 'ด่านพิเศษ 8 · Tenses ขั้นท้าทาย', shortTitleTh: 'Tenses ขั้นท้าทาย', subtitleTh: 'Present, Past, Future และคำบอกเวลา', topicTagTh: 'Tenses', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s8_q1', stageId: 'stage_8', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: Yesterday, we ___ football in the park.', visualCueTh: '⚽ เมื่อวานเล่นฟุตบอลในสวน', choices: ['play', 'plays', 'played', 'will play'], correctIndex: 2, hints: ['Yesterday คือเมื่อวาน เป็นอดีต', 'กริยาต้องเป็นรูปอดีต', 'play เติม ed เป็น played'], explanationTh: 'Yesterday บอกอดีต จึงใช้ played' },
{ id: 'ef_s8_q2', stageId: 'stage_8', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: She ___ TV every evening.', visualCueTh: '📺 เธอดูทีวีทุกเย็น', choices: ['watch', 'watches', 'watched', 'will watch'], correctIndex: 1, hints: ['every evening คือกิจวัตร', 'ประธาน She เป็นเอกพจน์', 'watch เติม es หลัง She'], explanationTh: 'กิจวัตรกับประธาน She ใช้ watches' },
{ id: 'ef_s8_q3', stageId: 'stage_8', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: Tomorrow, they ___ visit their grandmother.', visualCueTh: '👵 พรุ่งนี้ไปเยี่ยมคุณย่า', choices: ['will', 'did', 'are', 'was'], correctIndex: 0, hints: ['Tomorrow คือพรุ่งนี้ เป็นอนาคต', 'อนาคตใช้ will ตามด้วยกริยาช่องหนึ่ง', 'will visit แปลว่า จะไปเยี่ยม'], explanationTh: 'Tomorrow บอกอนาคต จึงใช้ will visit' },
{ id: 'ef_s8_q4', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I ___ at home last night.', visualCueTh: '🏠 เมื่อคืนฉันอยู่บ้าน', choices: ['am', 'is', 'are', 'was'], correctIndex: 3, hints: ['last night เป็นอดีต', 'ประธาน I ในอดีตใช้ was', 'I was แปลว่า ฉันอยู่หรือเป็นในอดีต'], explanationTh: 'ประธาน I ในอดีตใช้ was' },
{ id: 'ef_s8_q5', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: They ___ at school yesterday.', visualCueTh: '🏫 เมื่อวานพวกเขาอยู่ที่โรงเรียน', choices: ['was', 'were', 'are', 'is'], correctIndex: 1, hints: ['yesterday เป็นอดีต', 'ประธาน They เป็นพหูพจน์', 'They ในอดีตใช้ were'], explanationTh: 'ประธานพหูพจน์ They ในอดีตใช้ were' },
{ id: 'ef_s8_q6', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: Did you ___ your homework last night?', visualCueTh: '📝 เมื่อคืนทำการบ้านหรือเปล่า', choices: ['did', 'does', 'do', 'done'], correctIndex: 2, hints: ['ประโยคคำถามอดีตเริ่มด้วย Did แล้ว', 'หลัง Did กริยาต้องกลับเป็นช่องหนึ่ง', 'do เป็นกริยาช่องหนึ่ง'], explanationTh: 'หลัง Did ใช้กริยาช่องหนึ่ง do' },
{ id: 'ef_s8_q7', stageId: 'stage_8', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: He ___ not go to school yesterday because he was sick.', visualCueTh: '🤒 เมื่อวานเขาไม่ได้ไปโรงเรียนเพราะป่วย', choices: ['do', 'does', 'is', 'did'], correctIndex: 3, hints: ['yesterday เป็นอดีต', 'ประโยคปฏิเสธอดีตใช้ did not', 'หลัง did not กริยา go เป็นช่องหนึ่ง'], explanationTh: 'อดีตปฏิเสธใช้ did not go' },
{ id: 'ef_s8_q8', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: Look! The baby ___ crying.', visualCueTh: '👶 ดูสิ ทารกกำลังร้องไห้', choices: ['is', 'are', 'am', 'was'], correctIndex: 0, hints: ['Look! บอกว่ากำลังเกิดขึ้นตอนนี้', 'baby เป็นเอกพจน์', 'is crying คือกำลังร้องไห้'], explanationTh: 'เหตุการณ์กำลังเกิดกับประธานเอกพจน์ใช้ is crying' },
{ id: 'ef_s8_q9', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: We ___ English now.', visualCueTh: '📚 ตอนนี้พวกเรากำลังเรียนภาษาอังกฤษ', choices: ['study', 'are studying', 'studies', 'studied'], correctIndex: 1, hints: ['now บอกว่ากำลังทำอยู่', 'ประธาน We ใช้ are', 'are studying คือกำลังเรียน'], explanationTh: 'now กับประธาน We ใช้ are studying' },
{ id: 'ef_s8_q10', stageId: 'stage_8', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: Last week, she ___ a new bag.', visualCueTh: '👜 สัปดาห์ที่แล้วเธอซื้อกระเป๋าใบใหม่', choices: ['buy', 'buys', 'bought', 'will buy'], correctIndex: 2, hints: ['Last week เป็นอดีต', 'buy เป็นกริยาผิดปกติ', 'อดีตของ buy คือ bought'], explanationTh: 'buy เปลี่ยนเป็น bought ในอดีต' },
] },
{ id: 'stage_9', order: 9, titleTh: 'ด่านพิเศษ 9 · บุพบท Wh-Questions และคำเชื่อมขั้นท้าทาย', shortTitleTh: 'บุพบทและคำถาม', subtitleTh: 'in/on/at, Wh-Questions และคำเชื่อมประโยค', topicTagTh: 'Prepositions & Questions', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s9_q1', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: The cat is ___ the table.', visualCueTh: '🐱 แมวอยู่ใต้โต๊ะ', choices: ['under', 'on', 'in', 'between'], correctIndex: 0, hints: ['ภาพบอกว่าแมวอยู่ใต้โต๊ะ', 'ใต้ ใช้ under', 'on คือบน in คือใน'], explanationTh: 'อยู่ใต้โต๊ะใช้ under the table' },
{ id: 'ef_s9_q2', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: School starts ___ 8 o clock.', visualCueTh: '🕗 โรงเรียนเริ่มเวลาแปดนาฬิกา', choices: ['in', 'at', 'on', 'by'], correctIndex: 1, hints: ['เวลาที่แน่นอนเป็นจุดเวลา', 'หน้าเวลาใช้ at', 'at 8 o clock'], explanationTh: 'หน้าเวลาที่แน่นอนใช้ at' },
{ id: 'ef_s9_q3', stageId: 'stage_9', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I was born ___ May.', visualCueTh: '🎂 ฉันเกิดในเดือนพฤษภาคม', choices: ['at', 'on', 'in', 'to'], correctIndex: 2, hints: ['May คือเดือน', 'หน้าเดือนและปีใช้ in', 'in May แปลว่า ในเดือนพฤษภาคม'], explanationTh: 'หน้าเดือนใช้ in' },
{ id: 'ef_s9_q4', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: ___ is your name?', visualCueTh: '🙋 ถามชื่อ', choices: ['Where', 'When', 'Why', 'What'], correctIndex: 3, hints: ['ถามชื่อใช้คำถามว่าอะไร', 'What แปลว่า อะไร', 'What is your name คือ คุณชื่ออะไร'], explanationTh: 'ถามชื่อใช้ What' },
{ id: 'ef_s9_q5', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: ___ do you live?', visualCueTh: '🏡 ถามว่าอาศัยอยู่ที่ไหน', choices: ['Where', 'What', 'Who', 'When'], correctIndex: 0, hints: ['ถามสถานที่ใช้ที่ไหน', 'Where แปลว่า ที่ไหน', 'Where do you live คือ คุณอาศัยอยู่ที่ไหน'], explanationTh: 'ถามสถานที่ใช้ Where' },
{ id: 'ef_s9_q6', stageId: 'stage_9', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: ___ old are you?', visualCueTh: '🎂 ถามอายุ', choices: ['What', 'How', 'Where', 'Why'], correctIndex: 1, hints: ['ถามอายุเป็นสำนวนตายตัว', 'How old แปลว่า อายุเท่าไร', 'How ใช้ถามลักษณะหรือจำนวน'], explanationTh: 'ถามอายุใช้ How old are you' },
{ id: 'ef_s9_q7', stageId: 'stage_9', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: She is kind ___ helpful.', visualCueTh: '💛 เธอใจดีและช่วยเหลือผู้อื่น', choices: ['but', 'so', 'and', 'because'], correctIndex: 2, hints: ['kind และ helpful เป็นคุณสมบัติไปทางเดียวกัน', 'เชื่อมคำที่เสริมกันใช้ and', 'and แปลว่า และ'], explanationTh: 'เชื่อมคุณสมบัติสองอย่างที่เสริมกันใช้ and' },
{ id: 'ef_s9_q8', stageId: 'stage_9', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: It rained heavily, ___ we stayed at home.', visualCueTh: '🌧️ ฝนตกหนัก เราจึงอยู่บ้าน', choices: ['but', 'because', 'or', 'so'], correctIndex: 3, hints: ['ฝนตกหนักเป็นเหตุ อยู่บ้านเป็นผล', 'คำเชื่อมบอกผลคือ so', 'so แปลว่า ดังนั้นหรือจึง'], explanationTh: 'ประโยคหลังเป็นผลจากประโยคหน้า จึงใช้ so' },
{ id: 'ef_s9_q9', stageId: 'stage_9', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: He was tired, ___ he kept working.', visualCueTh: '💪 เขาเหนื่อยแต่ยังทำงานต่อ', choices: ['but', 'and', 'so', 'because'], correctIndex: 0, hints: ['เหนื่อยแต่ยังทำต่อเป็นเรื่องขัดแย้งกัน', 'คำเชื่อมแสดงความขัดแย้งคือ but', 'but แปลว่า แต่'], explanationTh: 'สองประโยคขัดแย้งกันจึงใช้ but' },
{ id: 'ef_s9_q10', stageId: 'stage_9', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: ___ book is this? It has your name on it.', visualCueTh: '📕 หนังสือเล่มนี้เป็นของใคร มีชื่อเธออยู่', choices: ['Who', 'Whose', 'What', 'Where'], correctIndex: 1, hints: ['ถามความเป็นเจ้าของ', 'Whose แปลว่า ของใคร', 'Whose book คือ หนังสือของใคร'], explanationTh: 'ถามเจ้าของใช้ Whose' },
] },
{ id: 'stage_10', order: 10, titleTh: 'ด่านพิเศษ 10 · บทสนทนาและอ่านจับใจความ', shortTitleTh: 'บทสนทนาและป้าย', subtitleTh: 'ตอบบทสนทนา อ่านป้าย และข้อความสั้น', topicTagTh: 'Dialogue & Reading', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s10_q1', stageId: 'stage_10', levelTag: 'พื้นฐานง่าย', promptTh: 'A: How are you? B: ___', visualCueTh: '👋 ทักทายถามสารทุกข์สุขดิบ', choices: ['I am fine, thank you.', 'I am ten years old.', 'I live in Bangkok.', 'It is a book.'], correctIndex: 0, hints: ['How are you ถามว่าสบายดีไหม', 'คำตอบบอกว่าสบายดี', 'I am fine คือ ฉันสบายดี'], explanationTh: 'ตอบ How are you ด้วย I am fine, thank you' },
{ id: 'ef_s10_q2', stageId: 'stage_10', levelTag: 'พื้นฐานง่าย', promptTh: 'ป้าย NO PARKING หมายความว่าอย่างไร?', visualCueTh: '🚫🅿️ ป้ายห้ามจอดรถ', choices: ['จอดรถได้', 'ห้ามจอดรถ', 'ที่จอดรถเต็ม', 'ระวังรถ'], correctIndex: 1, hints: ['NO แปลว่า ไม่หรือห้าม', 'PARKING คือการจอดรถ', 'รวมกันคือห้ามจอดรถ'], explanationTh: 'NO PARKING หมายถึงห้ามจอดรถ' },
{ id: 'ef_s10_q3', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'ป้ายในห้องสมุดเขียนว่า Please be quiet. หมายความว่าอย่างไร?', visualCueTh: '🤫 ป้ายในห้องสมุด', choices: ['กรุณาเดินเร็ว', 'กรุณาปิดหนังสือ', 'กรุณาเงียบ', 'กรุณาออกไป'], correctIndex: 2, hints: ['quiet แปลว่า เงียบ', 'Please be คือ กรุณาเป็นหรือกรุณาทำ', 'รวมกันคือกรุณาเงียบ'], explanationTh: 'Please be quiet หมายถึงกรุณาเงียบ' },
{ id: 'ef_s10_q4', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'อ่านข้อความ: Tom likes football. He plays it every Sunday. Tom เล่นฟุตบอลเมื่อไร?', visualCueTh: '⚽ ทอมเล่นฟุตบอลทุกวันอาทิตย์', choices: ['ทุกวัน', 'ทุกวันเสาร์', 'ทุกเย็น', 'ทุกวันอาทิตย์'], correctIndex: 3, hints: ['หาคำบอกเวลาในประโยคที่สอง', 'every Sunday แปลว่า ทุกวันอาทิตย์', 'He plays it every Sunday'], explanationTh: 'ข้อความบอกว่าเล่นทุกวันอาทิตย์' },
{ id: 'ef_s10_q5', stageId: 'stage_10', levelTag: 'พื้นฐานง่าย', promptTh: 'A: Thank you very much. B: ___', visualCueTh: '🙏 ขอบคุณมาก', choices: ['You are welcome.', 'Good night.', 'See you later.', 'I am sorry.'], correctIndex: 0, hints: ['อีกฝ่ายขอบคุณเรา', 'คำตอบสุภาพคือไม่เป็นไรหรือยินดี', 'You are welcome ใช้ตอบคำขอบคุณ'], explanationTh: 'ตอบ Thank you ด้วย You are welcome' },
{ id: 'ef_s10_q6', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'A: What time is it? B: It is half past seven. ตอนนี้เวลาเท่าไร?', visualCueTh: '🕢 นาฬิกาบอกเวลาเจ็ดโมงครึ่ง', choices: ['7.00 น.', '7.30 น.', '7.15 น.', '8.30 น.'], correctIndex: 1, hints: ['half past แปลว่า ครึ่งชั่วโมงหลัง', 'seven คือเจ็ดนาฬิกา', 'half past seven คือเจ็ดโมงครึ่ง'], explanationTh: 'half past seven คือเวลา 7.30 น.' },
{ id: 'ef_s10_q7', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'ประกาศ: The school is closed on Sunday. โรงเรียนปิดวันใด?', visualCueTh: '🏫 ประกาศโรงเรียนปิดวันอาทิตย์', choices: ['วันเสาร์', 'วันจันทร์', 'วันอาทิตย์', 'ทุกวัน'], correctIndex: 2, hints: ['closed แปลว่า ปิด', 'on Sunday คือในวันอาทิตย์', 'ประโยคบอกว่าปิดวันอาทิตย์'], explanationTh: 'ประกาศบอกว่าโรงเรียนปิดวันอาทิตย์' },
{ id: 'ef_s10_q8', stageId: 'stage_10', levelTag: 'ท้าทาย ม.1', promptTh: 'A: Can I borrow your pen? B: ___', visualCueTh: '🖊️ ขอยืมปากกา', choices: ['Yes, I can swim.', 'No, it is mine yesterday.', 'I am a pen.', 'Sure. Here you are.'], correctIndex: 3, hints: ['อีกฝ่ายขอยืมปากกา', 'คำตอบตกลงพร้อมส่งของให้', 'Here you are ใช้ตอนยื่นของให้'], explanationTh: 'ตอบตกลงให้ยืมด้วย Sure. Here you are.' },
{ id: 'ef_s10_q9', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'อ่านข้อความ: Anna has a red bag. Her brother has a blue bag. กระเป๋าของ Anna สีอะไร?', visualCueTh: '🎒 กระเป๋าสีแดงและสีน้ำเงิน', choices: ['สีแดง', 'สีน้ำเงิน', 'สีเขียว', 'สีเหลือง'], correctIndex: 0, hints: ['หาประโยคที่พูดถึง Anna', 'Anna has a red bag', 'red แปลว่า สีแดง'], explanationTh: 'ข้อความบอกว่ากระเป๋าของ Anna เป็นสีแดง' },
{ id: 'ef_s10_q10', stageId: 'stage_10', levelTag: 'ท้าทาย ม.1', promptTh: 'ป้าย EXIT หมายความว่าอย่างไร?', visualCueTh: '🚪 ป้ายทางออก', choices: ['ทางเข้า', 'ทางออก', 'ห้องน้ำ', 'บันได'], correctIndex: 1, hints: ['EXIT ใช้บอกทางออกจากอาคาร', 'ตรงข้ามกับ ENTRANCE ที่แปลว่าทางเข้า', 'EXIT คือทางออก'], explanationTh: 'EXIT หมายถึงทางออก' },
] },
] as const;

export const ENGLISH_FOUNDATION_COMPLETION_BONUS_COINS = 100;

export interface EnglishLabProgressEntry {
  passed: boolean;
  challengesCleared: number;
  passedAt: string;
}

export interface EnglishStageProgressEntry {
  passed: boolean;
  bestScore: number;
  totalQuestions: number;
  attempts: number;
  hintsUsedTotal: number;
  passedAt: string;
}

export interface UserEnglishFoundationProgress {
  uid: string;
  labs: Record<EnglishVisualLabId, EnglishLabProgressEntry>;
  stages: Record<EnglishQuestStageId, EnglishStageProgressEntry>;
  completed: boolean;
  completedAt: string;
  completionBonusClaimed: boolean;
  adminBypassed: boolean;
  adminBypassByUid: string;
  adminBypassAt: string;
  updatedAt: string;
}

export interface EnglishFoundationGateEvaluation {
  mandatoryEnabled: boolean;
  isExemptRole: boolean;
  labsPassedCount: number;
  labsTotal: number;
  stagesPassedCount: number;
  stagesTotal: number;
  totalPassedUnits: number;
  totalRequiredUnits: number;
  bonusStagesPassedCount: number;
  bonusStagesTotal: number;
  overallPercent: number;
  isPassed: boolean;
  isUnlocked: boolean;
  isBlocked: boolean;
  blockMessageTh: string;
}

export function createDefaultEnglishFoundationProgress(uid: string): UserEnglishFoundationProgress {
  return {
    uid,
    labs: {
      sentence_builder: { passed: false, challengesCleared: 0, passedAt: '' },
      tense_timeline: { passed: false, challengesCleared: 0, passedAt: '' },
      vocab_context: { passed: false, challengesCleared: 0, passedAt: '' },
    },
    stages: {
      stage_1: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_2: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_3: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_4: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_5: { passed: false, bestScore: 0, totalQuestions: 5, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_6: { passed: false, bestScore: 0, totalQuestions: 10, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_7: { passed: false, bestScore: 0, totalQuestions: 10, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_8: { passed: false, bestScore: 0, totalQuestions: 10, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_9: { passed: false, bestScore: 0, totalQuestions: 10, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
      stage_10: { passed: false, bestScore: 0, totalQuestions: 10, attempts: 0, hintsUsedTotal: 0, passedAt: '' },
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

export function normalizeEnglishFoundationProgress(
  uid: string,
  raw: unknown
): UserEnglishFoundationProgress {
  const base = createDefaultEnglishFoundationProgress(uid);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const d = raw as Record<string, unknown>;
  const rawLabs = (d.labs && typeof d.labs === 'object' ? d.labs : {}) as Record<string, unknown>;
  const rawStages = (d.stages && typeof d.stages === 'object' ? d.stages : {}) as Record<string, unknown>;

  for (const labId of ENGLISH_VISUAL_LAB_IDS) {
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

  for (const stageId of ENGLISH_QUEST_STAGE_IDS) {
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

  const allLabsPassed = ENGLISH_VISUAL_LAB_IDS.every((id) => base.labs[id].passed);
  const allStagesPassed = ENGLISH_REQUIRED_STAGE_IDS.every((id) => base.stages[id].passed);
  base.completed = allLabsPassed && allStagesPassed;
  base.completedAt = base.completed ? safeStr(d.completedAt, 64) : '';
  base.completionBonusClaimed = Boolean(d.completionBonusClaimed);
  base.adminBypassed = Boolean(d.adminBypassed);
  base.adminBypassByUid = safeStr(d.adminBypassByUid, 128);
  base.adminBypassAt = safeStr(d.adminBypassAt, 64);
  base.updatedAt = safeStr(d.updatedAt, 64);

  return base;
}

export function evaluateEnglishFoundationGate(params: {
  role?: string;
  progress: UserEnglishFoundationProgress | null | undefined;
  mandatoryEnabled?: boolean;
  mandatoryMessageTh?: string;
}): EnglishFoundationGateEvaluation {
  const mandatoryEnabled = params.mandatoryEnabled !== false;
  const isExemptRole =
    params.role === 'ADMIN' || params.role === 'SUPER_ADMIN' || params.role === 'PARENT';
  const p = params.progress ?? createDefaultEnglishFoundationProgress('guest');

  const labsPassedCount = ENGLISH_VISUAL_LAB_IDS.filter((id) => p.labs[id]?.passed).length;
  const stagesPassedCount = ENGLISH_REQUIRED_STAGE_IDS.filter((id) => p.stages[id]?.passed).length;
  const bonusStagesPassedCount = ENGLISH_BONUS_STAGE_IDS.filter((id) => p.stages[id]?.passed).length;
  const labsTotal = ENGLISH_VISUAL_LAB_IDS.length;
  const stagesTotal = ENGLISH_REQUIRED_STAGE_IDS.length;
  const bonusStagesTotal = ENGLISH_BONUS_STAGE_IDS.length;
  const totalPassedUnits = labsPassedCount + stagesPassedCount;
  const totalRequiredUnits = labsTotal + stagesTotal;
  const overallPercent = Math.round((totalPassedUnits / totalRequiredUnits) * 100);

  const isPassed = p.completed || (labsPassedCount >= labsTotal && stagesPassedCount >= stagesTotal);
  const isUnlocked = !mandatoryEnabled || isExemptRole || isPassed || p.adminBypassed;
  const isBlocked = !isUnlocked;

  const blockMessageTh =
    params.mandatoryMessageTh?.trim() ||
    'ทุกคนต้องผ่านด่าน "อังกฤษสนุกปูพื้นฐาน" ครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับก่อน จึงจะปลดล็อกลานเกมและห้องสอบเต็มรูปแบบครับ';

  return {
    mandatoryEnabled,
    isExemptRole,
    labsPassedCount,
    labsTotal,
    stagesPassedCount,
    stagesTotal,
    totalPassedUnits,
    totalRequiredUnits,
    bonusStagesPassedCount,
    bonusStagesTotal,
    overallPercent,
    isPassed,
    isUnlocked,
    isBlocked,
    blockMessageTh,
  };
}
