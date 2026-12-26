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
  'stage_5',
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
  levelTag: 'พื้นฐานง่าย' | 'ฝึกคล่อง' | 'ท้าทาย ม.1' | 'ป.4';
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
          'ดูคำที่ตามหลังช่องว่างก่อน: เป็นผลไม้หนึ่งผล และลองออกเสียงพยางค์แรกของคำนั้นช้า ๆ',
          'คำนามนับได้เอกพจน์ที่กล่าวถึงครั้งแรกต้องเลือกคำนำหน้าตามเสียงแรก: เสียงพยัญชนะใช้รูปหนึ่ง ส่วนเสียงสระใช้อีกรูปหนึ่ง เช่น หน้าคำว่า egg จะใช้รูปสำหรับเสียงสระ',
          'ฟังเสียงแรกของคำหลังช่องว่างว่าเป็นเสียงสระหรือพยัญชนะ แล้วเลือกตัวเลือกคำนำหน้าที่ตรงกับกลุ่มเสียงนั้น',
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
          'อย่าดูแค่ตัวอักษรแรกของคำหลังช่องว่าง ให้ลองอ่านคำบอกเวลานั้นออกเสียงจริงก่อน',
          'กฎคำนำหน้าเอกพจน์ดูที่เสียงอ่าน ไม่ใช่ตัวสะกด: ถ้าพยัญชนะต้นไม่ออกเสียงและเสียงแรกที่ได้ยินเป็นสระ ต้องใช้รูปสำหรับเสียงสระ เช่นเดียวกับหน้าคำว่า egg',
          'ตัดตัวเลือกบอกปริมาณและตัวเลือกพหูพจน์ออก แล้วเลือกรูปคำนำหน้าที่ใช้กับคำขึ้นต้นด้วยเสียงสระ',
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
          'สังเกตคำหลังช่องว่าง: เป็นสิ่งที่เรารู้จักกันว่ามีเพียงหนึ่งเดียว ไม่ใช่สิ่งใดสิ่งหนึ่งทั่วไป',
          'สิ่งที่มีหนึ่งเดียวหรือชี้เฉพาะเจาะจงใช้คำนำหน้าเฉพาะ ต่างจากคำนำหน้าสำหรับสิ่งทั่วไปหนึ่งชิ้น เช่น ดวงจันทร์และโลกก็ใช้กลุ่มเดียวกัน',
          'ถามตัวเองว่ากำลังพูดถึงสิ่งเฉพาะที่มีหนึ่งเดียวหรือไม่ ถ้าใช่ให้เลือกตัวเลือกคำนำหน้าเฉพาะ ไม่ใช่รูปสำหรับนามทั่วไปหรือบอกปริมาณ',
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
          'สังเกตคำบอกจำนวนหน้าช่องว่าง: มากกว่าหนึ่ง จึงต้องการรูปพหูพจน์ ไม่ใช่รูปเอกพจน์เดิม',
          'คำนามบางคำเปลี่ยนรูปพหูพจน์แบบพิเศษ ไม่เติมตัวลงท้ายตามกฎทั่วไป เช่น คำว่า man เปลี่ยนเป็น men',
          'ตัดตัวเลือกที่เติมตัวลงท้ายแบบปกติและตัวเลือกเอกพจน์ออก แล้วเลือกตัวเลือกที่เปลี่ยนรูปพิเศษสำหรับเด็กหลายคน',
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
          'ดูคำหลังช่องว่าง: เป็นของเหลวที่ตวงเป็นปริมาณ นับเป็นชิ้น ๆ ไม่ได้ และประโยคเป็นการขออย่างสุภาพ',
          'คำนามนับไม่ได้ใช้คำนำหน้าเอกพจน์หรือคำบอกจำนวนมากสำหรับสิ่งนับได้ไม่ได้ แต่ใช้คำบอกปริมาณบางส่วนในประโยคขอร้องได้ เช่น ขอน้ำตาลบ้างก็ใช้กลุ่มเดียวกัน',
          'ตัดตัวเลือกสำหรับนามเอกพจน์และตัวเลือกสำหรับนามนับได้พหูพจน์ออก แล้วเลือกคำบอกปริมาณที่ใช้กับของเหลวในประโยคขอร้อง',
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
          'หาประธานก่อน: พ่อของฉันเป็นคนเดียว และประโยคบอกอาชีพในปัจจุบัน',
          'กริยา be ในปัจจุบันผันตามประธาน: ประธานเอกพจน์บุรุษที่สามใช้รูปเฉพาะของมัน ต่างจากรูปของประธานพหูพจน์และรูปอดีต เช่น ประโยคบอกอาชีพของครูผู้หญิงหนึ่งคนก็ใช้รูปเดียวกัน',
          'แทนประธานด้วยสรรพนามเอกพจน์บุรุษที่สามในใจ แล้วเลือกตัวเลือกรูปปัจจุบันที่คู่กับประธานกลุ่มนั้น',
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
          'นับประธานให้ดี: มีชื่อคนสองคนเชื่อมกัน และท้ายประโยคบอกว่าเป็นกิจวัตรทุกวัน',
          'ใน Present Simple ประธานพหูพจน์ใช้กริยารูปเดิมไม่เติมตัวลงท้าย ส่วนการเติมตัวลงท้ายเป็นของประธานเอกพจน์บุรุษที่สาม',
          'ตัดตัวเลือกที่เติมตัวลงท้ายและตัวเลือกที่แสดงกำลังทำอยู่ออก แล้วเลือกกริยารูปเดิมสำหรับประธานหลายคน',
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
          'สังเกตประธานเอกพจน์ผู้หญิงหนึ่งคน และคำบอกเวลาท้ายประโยคที่บอกว่าทำเป็นประจำทุกเย็น',
          'Present Simple กับประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้ายที่กริยา และกริยาที่ลงท้ายด้วยเสียง o จะเติม es เช่น กริยาแปลว่าไปก็เปลี่ยนรูปในลักษณะเดียวกัน',
          'มองหาตัวเลือกของกริยาแปลว่าทำ ที่เติม es แล้ว ไม่ใช่รูปเดิม รูปกำลังทำ หรือรูปช่องสาม',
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
          'แยกสองช่องออกจากกัน: ช่องแรกอยู่หน้ากริยาและแทนเด็กผู้หญิงหนึ่งคน ส่วนช่องสองอยู่หน้าคำนามชุดเดรส',
          'ช่องแรกต้องการสรรพนามรูปประธาน ส่วนช่องสองต้องการคำแสดงความเป็นเจ้าของที่วางหน้าคำนามเสมอ เช่น หน้าคำว่า book ต้องใช้รูปแสดงเจ้าของ ไม่ใช่รูปยืนเดี่ยว',
          'เลือกคู่ที่เรียงหน้าที่ถูก: รูปประธานผู้หญิงไว้ช่องแรก และรูปแสดงเจ้าของหน้าคำนามไว้ช่องสอง ตัดคู่ที่สลับตำแหน่ง คู่รูปยืนเดี่ยว และคู่ของผู้ชายออก',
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
          'สังเกตว่าประโยคมีกริยาแท้แปลว่าชอบอยู่แล้ว และประธานคือพี่หรือน้องชายหนึ่งคน',
          'คำถาม Present Simple ที่มีกริยาแท้ต้องใช้กริยาช่วยตั้งคำถาม และประธานเอกพจน์บุรุษที่สามใช้รูปกริยาช่วยที่เติม es ไม่ใช่กริยา be',
          'ตัดตัวเลือกกริยา be ออกก่อน แล้วเลือกรูปกริยาช่วยที่เติม es ให้ตรงกับประธานเอกพจน์',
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
          'จับคำบอกสถานการณ์ต้นและท้ายประโยค: เป็นการเรียกให้ฟังสิ่งที่กำลังเกิดในขณะนี้ และประธานคือนกหลายตัว',
          'เหตุการณ์กำลังเกิดใช้โครงสร้างกริยา be ตามประธาน บวกกริยาเติม ing เช่น เด็กหลายคนกำลังเล่นก็ใช้โครงสร้างสองส่วนแบบเดียวกัน',
          'เลือกตัวเลือกสองส่วนที่ส่วนแรกเป็นกริยา be สำหรับประธานพหูพจน์ และส่วนหลังลงท้าย ing ตัดรูปอดีตและรูปอนาคตออก',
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
          'วงคำบอกเวลาท้ายประโยคก่อน: เป็นสุดสัปดาห์ที่ผ่านมา เหตุการณ์จึงจบไปแล้ว',
          'อดีตที่จบแล้วใช้กริยาช่องสอง และกริยาแปลว่าไปเป็นกริยาผิดปกติที่เปลี่ยนรูปทั้งคำ ไม่เติมตัวลงท้ายตามกฎ',
          'ตัดรูปปัจจุบันและรูปอนาคตออก แล้วเลือกตัวเลือกที่เป็นรูปช่องสองเปลี่ยนพิเศษของกริยาแปลว่าไป',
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
          'คำแรกของประโยคบอกเวลาในวันถัดไป เหตุการณ์จึงยังไม่เกิดขึ้น',
          'อนาคตแบบ Future Simple ใช้กริยาช่วยบอกอนาคตตามด้วยกริยาช่องหนึ่งรูปเดิม ไม่เติมตัวลงท้าย เช่น จะเดินทางก็ใช้โครงสร้างสองส่วนแบบเดียวกัน',
          'เลือกตัวเลือกสองส่วนที่เริ่มด้วยกริยาช่วยบอกอนาคตและตามด้วยกริยารูปเดิม ตัดรูปอดีต ปัจจุบัน และรูปเติม ing ออก',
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
          'ดูคำแรกของประโยคคำถาม: เป็นกริยาช่วยรูปอดีตที่บอกเวลาไปแล้ว และท้ายประโยคก็เป็นเมื่อวาน',
          'เมื่อกริยาช่วยอดีตทำหน้าที่บอกกาลแล้ว กริยาแท้ที่ตามมาต้องกลับเป็นรูปเดิมช่องหนึ่ง ไม่ผันซ้ำ เช่น หลังกริยาช่วยตัวเดียวกัน กริยาแปลว่าเห็นก็ใช้รูปเดิม',
          'ตัดตัวเลือกที่เติมตัวลงท้ายอดีต เติม ing หรือเติม s ออก แล้วเลือกกริยาแท้รูปเดิมเพียงตัวเดียว',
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
          'ประโยคนี้บอกความจริงทางวิทยาศาสตร์ที่เป็นจริงเสมอ และประธานคือน้ำซึ่งเป็นคำนามนับไม่ได้',
          'ความจริงทั่วไปใช้ Present Simple และคำนามนับไม่ได้ถือเป็นเอกพจน์ จึงต้องเติม s ที่กริยาเหมือนประธานเอกพจน์บุรุษที่สาม',
          'ตัดรูปเดิม รูปอดีต และรูปกำลังทำออก แล้วเลือกตัวเลือกกริยาที่เติม s ให้ตรงกับประธานเอกพจน์',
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
          'แยกสองช่อง: ช่องแรกอยู่หน้าเวลาแบบนาฬิกาเป๊ะ ๆ ส่วนช่องสองอยู่หน้าชื่อวัน',
          'จำกลุ่มบุพบทเวลาเป็นสามระดับ: จุดเวลาเฉพาะใช้กลุ่มหนึ่ง วันและวันที่ใช้อีกกลุ่มหนึ่ง ส่วนเดือน ปี และฤดูใช้กลุ่มช่วงกว้าง เช่น หน้าเวลาเที่ยงกับหน้าวันศุกร์ก็ใช้คู่กลุ่มเดียวกันนี้',
          'เลือกคู่ที่ช่องแรกเป็นบุพบทของจุดเวลาและช่องสองเป็นบุพบทของวัน ตัดคู่ที่สลับตำแหน่งและคู่ที่ใช้บุพบทของเดือนออก',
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
          'อ่านคำตอบก่อน: ตอบด้วยยานพาหนะที่ใช้เดินทาง ไม่ได้ตอบสถานที่ เวลา หรือบุคคล',
          'คำถามแต่ละคำถามคนละเรื่อง: สถานที่ เวลา บุคคล และวิธีการเดินทางใช้คำถามคนละคำกัน',
          'ถามตัวเองว่าคำตอบบอกเรื่องอะไร ถ้าบอกวิธีเดินทาง ให้เลือกคำถามที่แปลว่าอย่างไร',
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
          'แยกสองส่วนของประโยค: ส่วนแรกคือผลที่เขาอยู่บ้าน ส่วนหลังคืออาการไข้สูงที่เป็นต้นเหตุ',
          'คำเชื่อมต้องบอกความสัมพันธ์ให้ถูกทิศ: ถ้าส่วนหลังเป็นสาเหตุ ใช้คำเชื่อมกลุ่มเหตุผล แต่ถ้าส่วนหลังเป็นผลลัพธ์จึงใช้คำเชื่อมกลุ่มผล',
          'เลือกคำเชื่อมที่แปลว่าเพราะว่าและวางหน้าสาเหตุ ตัดคำเชื่อมขัดแย้ง ทางเลือก และผลลัพธ์ออก',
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
          'เทียบอารมณ์สองส่วน: ส่วนแรกบอกว่าโจทย์ยาก ส่วนหลังบอกว่าเธอแก้ได้สำเร็จ',
          'เมื่อสองส่วนมีความหมายสวนทางกัน ต้องใช้คำเชื่อมแสดงความขัดแย้ง ไม่ใช่คำเชื่อมเหตุผลหรือการเพิ่มข้อมูล',
          'เลือกคำเชื่อมที่แปลว่าแต่ เพื่อพลิกจากความยากไปสู่ความสำเร็จ',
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
          'ดูคำตอบก่อน: เป็นจำนวนเงินราคา ไม่ใช่จำนวนชิ้น ระยะเวลา หรือความบ่อย',
          'การถามราคาสินค้าใช้สำนวนถามปริมาณสำหรับสิ่งที่นับเป็นชิ้นไม่ได้ ต่างจากสำนวนถามจำนวนชิ้นของคำนามนับได้พหูพจน์',
          'ตัดสำนวนถามจำนวนชิ้น ระยะเวลา และความถี่ออก แล้วเลือกสำนวนที่ใช้ถามราคา',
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
          'ดูประโยคแรกก่อน: อีกฝ่ายกำลังกล่าวขอบคุณอย่างสุภาพ ไม่ได้ขอโทษ ขอทาง หรือกล่าวลา',
          'บทสนทนามาตรฐานมีคู่ตอบรับเฉพาะ: คำขอบคุณต้องตอบรับด้วยสำนวนแสดงความยินดี ไม่ใช่สำนวนใช้เมื่อมีคนขอโทษ',
          'ตัดสำนวนขอทาง สำนวนลา และสำนวนปลอบเมื่อขอโทษออก แล้วเลือกสำนวนตอบรับคำขอบคุณ',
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
          'สังเกตสถานการณ์ร้านอาหารและคำสำคัญในคำถามของพนักงาน: เขากำลังขอรับรายการอาหาร',
          'การสั่งอาหารอย่างสุภาพใช้โครงสร้างบอกสิ่งที่อยากรับประทานตามด้วยคำสุภาพท้ายประโยค ต่างจากประโยคทักทายหรือบอกสภาพทั่วไป',
          'เลือกตัวเลือกที่ตอบรับและสั่งอาหารหนึ่งจานอย่างสุภาพ ตัดประโยคทักทาย แนะนำตัว และส่งการบ้านออก',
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
          'จับกฎสองข้อในป้ายห้องสมุด: ต้องรักษาความเงียบ และห้ามนำของกินหรือเครื่องดื่มเข้าไป',
          'วิธีทำข้อป้ายประกาศคือเทียบพฤติกรรมแต่ละตัวเลือกกับกฎทุกข้อ ถ้าผิดเพียงข้อเดียวต้องตัดทิ้ง',
          'ตัดตัวเลือกที่มีการกิน การคุยเสียงดัง หรือการดื่มออก แล้วเหลือพฤติกรรมที่เงียบและไม่มีของกิน',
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
          'เรียงเหตุการณ์ตามเวลา: ตื่นนอน แล้วมีกิจกรรมหนึ่งก่อนอาหารเช้า จากนั้นจึงขึ้นรถไปโรงเรียน',
          'คำว่า before บอกว่าสิ่งที่อยู่หน้าคำนี้เกิดก่อนสิ่งที่ตามมา จึงใช้แยกกิจกรรมแรกออกจากอาหารเช้าและรถโรงเรียนได้',
          'เลือกตัวเลือกกิจกรรมกับสัตว์เลี้ยงที่ข้อความวางไว้ก่อนอาหารเช้า ไม่ใช่การกินหรือการขึ้นรถ',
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
          'จับเงื่อนไขอายุของเด็กและคำบอกส่วนลดในประกาศ: อายุยังต่ำกว่าเกณฑ์ที่กำหนด จึงได้ราคาพิเศษ',
          'คำบอกส่วนลดในประกาศหมายถึงจ่ายเพียงครึ่งหนึ่งของราคาเต็มผู้ใหญ่ ต้องคำนวณจากราคาเต็ม ไม่ใช่เข้าฟรี',
          'นำราคาเต็มผู้ใหญ่มาหารครึ่ง แล้วเลือกตัวเลือกที่เท่ากับผลคำนวณนั้น',
        ],
        explanationTh: 'เด็กอายุ 11 ปี (< 12 ปี) ได้ส่วนลดครึ่งราคา (half price) จาก 100 บาท เหลือ 50 baht',
      },
    ],
  },
{ id: 'stage_6', order: 6, titleTh: 'ด่านพิเศษ 6 · a/an/the และคำนามขั้นท้าทาย', shortTitleTh: 'a/an/the ขั้นท้าทาย', subtitleTh: 'some/any/much/many และพหูพจน์พิเศษ', topicTagTh: 'Articles & Nouns', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s6_q1', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: I have ___ umbrella.', visualCueTh: '☂️ ร่มหนึ่งคัน', choices: ['a', 'an', 'the', 'some'], correctIndex: 1, hints: ["ดูคำหลังช่องว่าง: เป็นร่มหนึ่งคันที่กล่าวถึงครั้งแรก ลองออกเสียงพยางค์แรกของคำนั้น", "คำนามนับได้เอกพจน์เลือกคำนำหน้าตามเสียงแรก เสียงสระใช้รูปหนึ่งและเสียงพยัญชนะใช้อีกรูปหนึ่ง เช่น หน้าคำว่า orange ใช้รูปสำหรับเสียงสระ", "ถ้าเสียงแรกของคำหลังช่องว่างเป็นสระ ให้เลือกตัวเลือกคำนำหน้าสำหรับเสียงสระ ตัดรูปชี้เฉพาะและคำบอกปริมาณออก"], explanationTh: "umbrella เป็นคำนามนับได้เอกพจน์และขึ้นต้นด้วยเสียงสระ จึงใช้ an นำหน้า: \"I have an umbrella.\"" },
{ id: 'ef_s6_q2', stageId: 'stage_6', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: She is ___ honest girl.', visualCueTh: '👧 เด็กผู้หญิงซื่อสัตย์', choices: ['a', 'the', 'an', 'any'], correctIndex: 2, hints: ["อย่าเชื่อตัวอักษรแรกของคำคุณศัพท์หลังช่องว่าง ให้ลองอ่านคำนั้นออกเสียงจริงก่อน", "กฎคำนำหน้าเอกพจน์ดูที่เสียง ไม่ใช่ตัวสะกด พยัญชนะต้นบางตัวไม่ออกเสียง ทำให้เสียงแรกที่ได้ยินเป็นสระ เช่นเดียวกับคำบอกช่วงเวลา hour", "ตัดคำนำหน้าชี้เฉพาะและคำบอกปริมาณในประโยคปฏิเสธออก แล้วเลือกรูปคำนำหน้าที่ใช้หน้าคำขึ้นต้นด้วยเสียงสระ"], explanationTh: "honest ตัว h ไม่ออกเสียง ทำให้ออกเสียงขึ้นต้นด้วยเสียงสระ จึงต้องใช้ \"an honest girl\" (ข้อสอบ ม.1 ออกบ่อยมาก!)" },
{ id: 'ef_s6_q3', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: ___ sun rises in the east.', visualCueTh: '🌅 พระอาทิตย์ขึ้นทางทิศตะวันออก', choices: ['A', 'An', 'Some', 'The'], correctIndex: 3, hints: ["สังเกตคำหลังช่องว่าง: เป็นดวงที่มีเพียงหนึ่งเดียวในระบบของเรา ไม่ใช่ดวงใดดวงหนึ่งทั่วไป", "สิ่งที่มีหนึ่งเดียวหรือชี้เฉพาะใช้คำนำหน้าเฉพาะกลุ่มเดียวกับที่ใช้หน้าดวงจันทร์และท้องฟ้า ต่างจากคำนำหน้าสำหรับสิ่งทั่วไปหนึ่งชิ้น", "เลือกตัวเลือกคำนำหน้าเฉพาะสำหรับสิ่งหนึ่งเดียว ตัดรูปสำหรับนามทั่วไปและคำบอกปริมาณออก"], explanationTh: "sun มีเพียงหนึ่งเดียวที่เป็นที่รู้จักทั่วไป จึงต้องใช้ The นำหน้า: \"The sun rises in the east.\"" },
{ id: 'ef_s6_q4', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: There is not ___ milk in the fridge.', visualCueTh: '🥛 ตู้เย็นไม่มีนมเหลือ', choices: ['any', 'some', 'many', 'a'], correctIndex: 0, hints: ["วงคำปฏิเสธในประโยคก่อน: ประโยคบอกว่าไม่มีนมเหลือ และนมเป็นคำนามนับไม่ได้", "คำบอกปริมาณบางส่วนเปลี่ยนรูปตามชนิดประโยค: ประโยคบอกเล่าใช้กลุ่มหนึ่ง ส่วนประโยคปฏิเสธและคำถามทั่วไปใช้อีกกลุ่มหนึ่ง เช่น ไม่มีน้ำตาลเหลือก็ใช้กลุ่มปฏิเสธเดียวกัน", "ตัดตัวเลือกสำหรับประโยคบอกเล่า ตัวเลือกสำหรับนามนับได้ และคำนำหน้าเอกพจน์ออก แล้วเลือกคำบอกปริมาณกลุ่มปฏิเสธ"], explanationTh: "ประโยคนี้เป็นประโยคปฏิเสธ (not) จึงใช้ any กับคำนามนับไม่ได้ milk: \"There is not any milk in the fridge.\"" },
{ id: 'ef_s6_q5', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: How ___ students are in your class?', visualCueTh: '🧑‍🎓 นักเรียนในห้องเรียน', choices: ['much', 'many', 'some', 'any'], correctIndex: 1, hints: ["ดูคำหลังช่องว่าง: เป็นนักเรียนหลายคน นับจำนวนเป็นคน ๆ ได้ชัดเจน", "การถามจำนวนแยกตามชนิดคำนาม: สิ่งที่นับเป็นชิ้นได้และเป็นพหูพจน์ใช้คำถามจำนวนกลุ่มหนึ่ง ส่วนสิ่งนับไม่ได้ใช้อีกกลุ่มหนึ่ง", "เลือกคำถามจำนวนที่ใช้กับคำนามนับได้พหูพจน์ ตัดคำถามปริมาณนับไม่ได้และคำบอกปริมาณทั่วไปออก"], explanationTh: "students เป็นคำนามนับได้พหูพจน์ การถามจำนวนจึงใช้ How many: \"How many students are in your class?\"" },
{ id: 'ef_s6_q6', stageId: 'stage_6', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: How ___ water do you drink every day?', visualCueTh: '💧 น้ำดื่มทุกวัน', choices: ['many', 'few', 'much', 'an'], correctIndex: 2, hints: ["ดูคำหลังช่องว่าง: เป็นน้ำซึ่งเป็นของเหลว ตวงเป็นปริมาณและนับเป็นชิ้นไม่ได้", "การถามปริมาณของคำนามนับไม่ได้ใช้คำถามปริมาณกลุ่มหนึ่ง ต่างจากคำถามจำนวนของสิ่งที่นับเป็นชิ้นได้", "เลือกคำถามปริมาณสำหรับของเหลว ตัดคำถามจำนวนชิ้น คำบอกจำนวนน้อย และคำนำหน้าเอกพจน์ออก"], explanationTh: "water เป็นคำนามนับไม่ได้ การถามปริมาณจึงใช้ How much: \"How much water do you drink every day?\"" },
{ id: 'ef_s6_q7', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I need ___ advice from my teacher.', visualCueTh: '🧑‍🏫 ขอคำแนะนำจากครู', choices: ['an', 'many', 'a', 'some'], correctIndex: 3, hints: ["สังเกตคำหลังช่องว่าง: คำแนะนำเป็นคำนามนับไม่ได้ ไม่มีรูปพหูพจน์ และประโยคเป็นบอกเล่าว่าต้องการคำแนะนำบ้าง", "คำนามนับไม่ได้ใช้คำนำหน้าเอกพจน์หรือคำบอกจำนวนมากสำหรับสิ่งนับได้ไม่ได้ แต่ใช้คำบอกปริมาณบางส่วนในประโยคบอกเล่าได้ เช่น ขอข้อมูลบ้างก็ใช้กลุ่มเดียวกัน", "ตัดคำนำหน้าเอกพจน์และคำบอกจำนวนมากสำหรับสิ่งนับได้ออก แล้วเลือกคำบอกปริมาณบางส่วนสำหรับประโยคบอกเล่า"], explanationTh: "advice เป็นคำนามนับไม่ได้และประโยคเป็นบอกเล่า จึงใช้ some: \"I need some advice from my teacher.\"" },
{ id: 'ef_s6_q8', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'รูปพหูพจน์ของ child คือข้อใด?', visualCueTh: '👶 เด็กหนึ่งคน → เด็กหลายคน', choices: ['children', 'childs', 'childes', 'childrens'], correctIndex: 0, hints: ["โจทย์ถามรูปหลายคนของคำว่าเด็กหนึ่งคน จึงต้องมองหารูปพหูพจน์ ไม่ใช่รูปเดิม", "คำนามบางคำเปลี่ยนรูปพหูพจน์แบบพิเศษ ไม่เติมตัวลงท้ายตามกฎ เช่น คำว่า man เปลี่ยนเป็น men และรูปพิเศษนั้นก็ไม่เติมตัวลงท้ายซ้ำอีก", "ตัดตัวเลือกที่เติมตัวลงท้ายแบบปกติหรือเติมซ้ำบนรูปพิเศษออก แล้วเลือกตัวเลือกเปลี่ยนรูปพิเศษเพียงตัวเดียว"], explanationTh: "child (เด็ก 1 คน) เปลี่ยนรูปพหูพจน์เป็น children (เด็กหลายคน) ไม่เติม s ท้ายคำ" },
{ id: 'ef_s6_q9', stageId: 'stage_6', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I brush my ___ every morning.', visualCueTh: '🦷 แปรงฟันทุกเช้า', choices: ['tooth', 'teeth', 'tooths', 'teeths'], correctIndex: 1, hints: ["นึกถึงสิ่งที่แปรงทุกเช้า: ในปากมีหลายซี่ ประโยคจึงต้องการรูปพหูพจน์ ไม่ใช่ซี่เดียว", "คำนามบางคำเปลี่ยนเสียงสระข้างในเมื่อเป็นพหูพจน์ ไม่เติมตัวลงท้าย เช่น คำว่า foot เปลี่ยนเป็น feet", "ตัดรูปเอกพจน์และตัวเลือกที่เติมตัวลงท้ายผิดกฎออก แล้วเลือกตัวเลือกที่เปลี่ยนเสียงสระข้างใน"], explanationTh: "ฟันหลายซี่ใช้ teeth ซึ่งเป็นรูปพหูพจน์พิเศษของ tooth: \"I brush my teeth every morning.\"" },
{ id: 'ef_s6_q10', stageId: 'stage_6', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: There are ten ___ on the farm.', visualCueTh: '🐑 แกะสิบตัวในฟาร์ม', choices: ['sheeps', 'sheepes', 'sheep', 'a sheep'], correctIndex: 2, hints: ["สังเกตคำบอกจำนวนหน้าช่องว่าง: มีสัตว์ชนิดนี้หลายตัวในฟาร์ม จึงเป็นบริบทพหูพจน์", "สัตว์บางชนิดใช้รูปคำเดียวกันทั้งเอกพจน์และพหูพจน์ ไม่เติมตัวลงท้าย เช่น คำว่า deer ก็ใช้รูปเดิมเมื่อมีหลายตัว", "ตัดตัวเลือกที่เติมตัวลงท้ายและตัวเลือกที่มีคำนำหน้าเอกพจน์ออก แล้วเลือกตัวเลือกที่เป็นรูปคำเดิมล้วน ๆ"], explanationTh: "sheep ใช้รูปเดียวกันทั้งเอกพจน์และพหูพจน์ จึงเป็น \"There are ten sheep on the farm.\" ไม่เติม s" },
] },
{ id: 'stage_7', order: 7, titleTh: 'ด่านพิเศษ 7 · ประธาน กริยา และสรรพนามขั้นท้าทาย', shortTitleTh: 'สรรพนามขั้นท้าทาย', subtitleTh: 'possessive, object pronoun และ there is/are', topicTagTh: 'Pronouns & Agreement', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s7_q1', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: She ___ to school by bus every day.', visualCueTh: '🚌 เธอนั่งรถไปโรงเรียนทุกวัน', choices: ['go', 'goes', 'going', 'gone'], correctIndex: 1, hints: ["สังเกตประธานผู้หญิงหนึ่งคนและคำบอกกิจวัตรท้ายประโยค: เธอเดินทางไปโรงเรียนทุกวัน", "Present Simple กับประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้ายที่กริยา และกริยาเดินทางที่ลงท้ายด้วยเสียง o จะเติม es", "มองหาตัวเลือกกริยาเดินทางที่เติม es แล้ว ตัดรูปเดิม รูปเติม ing และรูปช่องสามออก"], explanationTh: "ประธาน She เป็นเอกพจน์ใน Present Simple (every day) กริยา go จึงเติม es เป็น \"goes\"" },
{ id: 'ef_s7_q2', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: They ___ very happy today.', visualCueTh: '😊 พวกเขามีความสุขวันนี้', choices: ['is', 'am', 'are', 'be'], correctIndex: 2, hints: ["ประธานเป็นสรรพนามแทนคนหลายคน และประโยคบอกสภาพในวันนี้", "กริยา be ในปัจจุบันผันตามประธาน: ประธานพหูพจน์ใช้รูปหนึ่ง ต่างจากรูปของประธานเอกพจน์และรูปของตัวผู้พูดเอง", "แทนประธานด้วยกลุ่มคนหลายคนในใจ แล้วเลือกตัวเลือกรูปปัจจุบันที่คู่กับประธานพหูพจน์"], explanationTh: "ประธานพหูพจน์ They ใช้กริยา to be รูปปัจจุบันคือ \"are\": \"They are very happy today.\"" },
{ id: 'ef_s7_q3', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: This book is ___. I bought it yesterday.', visualCueTh: '📖 หนังสือเล่มนี้เป็นของฉัน', choices: ['my', 'me', 'I', 'mine'], correctIndex: 3, hints: ["สังเกตตำแหน่งช่องว่าง: อยู่ท้ายประโยคและไม่มีคำนามตามหลังเลย แต่ความหมายคือหนังสือเป็นของผู้พูด", "คำแสดงเจ้าของมีสองแบบ: แบบหนึ่งต้องวางหน้าคำนามเสมอ ส่วนอีกแบบยืนเดี่ยวแทนสิ่งของได้ เช่น ประโยคบอกว่าปากกาเป็นของฉันก็ใช้แบบยืนเดี่ยว", "ตัดรูปที่ต้องมีคำนามตาม รูปกรรม และรูปประธานออก แล้วเลือกตัวเลือกแสดงเจ้าของแบบยืนเดี่ยว"], explanationTh: "หลัง is ไม่มีคำนามตามมา จึงใช้สรรพนามแสดงความเป็นเจ้าของแบบยืนเดี่ยวคือ \"mine\" ไม่ใช่ my" },
{ id: 'ef_s7_q4', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: Please give the pen to ___.', visualCueTh: '🖊️ ส่งปากกาให้ฉันหน่อย', choices: ['me', 'I', 'my', 'mine'], correctIndex: 0, hints: ["ดูโครงสร้างประโยคขอร้อง: มีสิ่งของที่จะให้ และช่องว่างอยู่หลังคำบุพบทในตำแหน่งผู้รับซึ่งคือตัวผู้พูด", "สรรพนามหลังคำบุพบทต้องใช้รูปกรรม ไม่ใช่รูปประธาน รูปแสดงเจ้าของหน้าคำนาม หรือรูปยืนเดี่ยว เช่น ส่งจดหมายให้ผู้พูดก็ใช้รูปกรรมเดียวกัน", "เลือกตัวเลือกสรรพนามรูปกรรมของผู้พูด ตัดรูปประธานและรูปแสดงความเป็นเจ้าของออก"], explanationTh: "หลังคำบุพบท to ต้องใช้สรรพนามกรรม จึงใช้ \"me\": \"Please give the pen to me.\"" },
{ id: 'ef_s7_q5', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: ___ house is near the school.', visualCueTh: '🏠 บ้านของพวกเขาอยู่ใกล้โรงเรียน', choices: ['They', 'Their', 'Them', 'Theirs'], correctIndex: 1, hints: ["ช่องว่างอยู่หน้าคำนามบ้าน และบ้านหลังนั้นเป็นของกลุ่มคนกลุ่มหนึ่งใกล้โรงเรียน", "คำแสดงเจ้าของที่วางหน้าคำนามมีรูปเฉพาะ ต่างจากรูปประธาน รูปกรรม และรูปยืนเดี่ยวที่ไม่มีคำนามตาม เช่น หน้ารถของกลุ่มนั้นก็ใช้รูปเดียวกัน", "เลือกตัวเลือกแสดงเจ้าของของกลุ่มคนที่วางหน้าคำนามได้ ตัดรูปประธาน รูปกรรม และรูปยืนเดี่ยวออก"], explanationTh: "หน้าคำนาม house ต้องใช้คำแสดงความเป็นเจ้าของ their: \"Their house is near the school.\"" },
{ id: 'ef_s7_q6', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: There ___ two cats under the tree.', visualCueTh: '🐱🐱 แมวสองตัวใต้ต้นไม้', choices: ['is', 'am', 'are', 'be'], correctIndex: 2, hints: ["ดูคำนามหลังช่องว่าง: เป็นแมวสองตัว จำนวนมากกว่าหนึ่ง และประโยคบอกว่ามีอยู่ใต้ต้นไม้ในปัจจุบัน", "โครงสร้างบอกการมีอยู่ใช้กริยา be ตามจำนวนคำนามที่ตามมา: คำนามพหูพจน์ใช้รูปพหูพจน์ ส่วนคำนามเอกพจน์ใช้อีกรูปหนึ่ง", "นับคำนามหลังช่องว่างก่อน ถ้าเป็นพหูพจน์ให้เลือกตัวเลือกรูปปัจจุบันสำหรับพหูพจน์"], explanationTh: "two cats เป็นคำนามพหูพจน์ จึงใช้ There are: \"There are two cats under the tree.\"" },
{ id: 'ef_s7_q7', stageId: 'stage_7', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: There ___ a book on the desk.', visualCueTh: '📚 หนังสือหนึ่งเล่มบนโต๊ะ', choices: ['are', 'were', 'am', 'is'], correctIndex: 3, hints: ["ดูคำนามหลังช่องว่าง: เป็นหนังสือหนึ่งเล่มบนโต๊ะ ประโยคบอกการมีอยู่ในปัจจุบัน", "โครงสร้างบอกการมีอยู่ใช้กริยา be ตามจำนวนคำนามที่ตามมา: คำนามเอกพจน์ใช้รูปเอกพจน์ ส่วนคำนามพหูพจน์ใช้อีกรูปหนึ่ง", "นับคำนามหลังช่องว่างก่อน ถ้ามีเพียงหนึ่งชิ้นให้เลือกตัวเลือกรูปปัจจุบันสำหรับเอกพจน์ ตัดรูปอดีตและรูปของผู้พูดออก"], explanationTh: "a book เป็นคำนามเอกพจน์ จึงใช้ There is: \"There is a book on the desk.\"" },
{ id: 'ef_s7_q8', stageId: 'stage_7', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: He and I ___ good friends.', visualCueTh: '🤝 เขาและฉันเป็นเพื่อนที่ดีต่อกัน', choices: ['are', 'is', 'am', 'be'], correctIndex: 0, hints: ["นับประธานที่เชื่อมกัน: มีเขากับผู้พูดรวมเป็นสองคน และประโยคบอกสภาพปัจจุบัน", "ประธานที่รวมกันมากกว่าหนึ่งคนถือเป็นพหูพจน์ กริยา be ในปัจจุบันจึงใช้รูปพหูพจน์ ไม่ใช่รูปเอกพจน์หรือรูปของผู้พูดคนเดียว", "รวมจำนวนคนในประธานก่อน แล้วเลือกตัวเลือกรูปปัจจุบันที่คู่กับประธานพหูพจน์"], explanationTh: "He and I รวมกันเป็นประธานพหูพจน์ (2 คน) จึงใช้ \"are\": \"He and I are good friends.\"" },
{ id: 'ef_s7_q9', stageId: 'stage_7', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: The dog wagged ___ tail happily.', visualCueTh: '🐕 สุนัขกระดิกหางอย่างมีความสุข', choices: ['it', 'its', 'it is', 'their'], correctIndex: 1, hints: ["ช่องว่างอยู่หน้าคำนามหาง และหางนั้นเป็นของสุนัขหนึ่งตัว ไม่ใช่ของคนหลายคน", "คำแสดงเจ้าของของสัตว์หรือสิ่งของที่วางหน้าคำนามมีรูปเฉพาะ และต้องระวังไม่สับสนกับรูปประธานหรือรูปย่อที่แปลว่ามันคือ เช่น หน้าคำว่าบ้านของแมวก็ใช้รูปเดียวกัน", "เลือกตัวเลือกแสดงเจ้าของของสัตว์หนึ่งตัวที่วางหน้าคำนามได้ ตัดรูปประธาน รูปย่อ และรูปเจ้าของพหูพจน์ออก"], explanationTh: "แสดงความเป็นเจ้าของของสัตว์ใช้ its วางหน้าคำนาม tail: \"The dog wagged its tail happily.\" ระวังอย่าสับสนกับรูปย่อของ it is" },
{ id: 'ef_s7_q10', stageId: 'stage_7', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: Anna is my sister. I play with ___ every day.', visualCueTh: '👧 เล่นกับแอนนาทุกวัน', choices: ['she', 'hers', 'her', 'herself'], correctIndex: 2, hints: ["ประโยคแรกบอกว่าแอนนาเป็นพี่หรือน้องสาว และช่องว่างอยู่หลังคำบุพบทในตำแหน่งคนที่ผู้พูดเล่นด้วยทุกวัน", "สรรพนามหลังคำบุพบทต้องใช้รูปกรรมตามเพศของคนที่แทน ต่างจากรูปประธาน รูปแสดงเจ้าของยืนเดี่ยว และรูปสะท้อนกลับ เช่น เล่นกับเด็กผู้หญิงคนหนึ่งก็ใช้รูปกรรมเดียวกัน", "เลือกตัวเลือกสรรพนามรูปกรรมผู้หญิง ตัดรูปประธาน รูปยืนเดี่ยว และรูปสะท้อนกลับออก"], explanationTh: "หลังคำบุพบท with ต้องใช้สรรพนามกรรม her: \"I play with her every day.\"" },
] },
{ id: 'stage_8', order: 8, titleTh: 'ด่านพิเศษ 8 · Tenses ขั้นท้าทาย', shortTitleTh: 'Tenses ขั้นท้าทาย', subtitleTh: 'Present, Past, Future และคำบอกเวลา', topicTagTh: 'Tenses', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s8_q1', stageId: 'stage_8', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: Yesterday, we ___ football in the park.', visualCueTh: '⚽ เมื่อวานเล่นฟุตบอลในสวน', choices: ['play', 'plays', 'played', 'will play'], correctIndex: 2, hints: ["วงคำบอกเวลาต้นประโยค: เป็นเมื่อวาน เหตุการณ์เล่นฟุตบอลจึงจบไปแล้ว", "อดีตที่จบแล้วใช้กริยาช่องสอง และกริยาปกติสร้างรูปอดีตด้วยการเติม ed เช่น กริยาแปลว่าดูก็เติมตัวลงท้ายเดียวกันเมื่อเป็นอดีต", "ตัดรูปปัจจุบันและรูปอนาคตออก แล้วเลือกตัวเลือกกริยาที่เติม ed แล้ว"], explanationTh: "Yesterday เป็นคำบอกเวลาในอดีต จึงใช้ Past Simple คือ played: \"Yesterday, we played football in the park.\"" },
{ id: 'ef_s8_q2', stageId: 'stage_8', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: She ___ TV every evening.', visualCueTh: '📺 เธอดูทีวีทุกเย็น', choices: ['watch', 'watches', 'watched', 'will watch'], correctIndex: 1, hints: ["สังเกตประธานผู้หญิงหนึ่งคนและคำบอกกิจวัตรทุกเย็น: เป็นสิ่งที่ทำเป็นประจำ", "Present Simple กับประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้าย และกริยาที่ลงท้ายด้วยเสียง ch จะเติม es เช่น กริยาแปลว่าสอนก็เปลี่ยนรูปในลักษณะเดียวกัน", "มองหาตัวเลือกกริยาดูโทรทัศน์ที่เติม es แล้ว ตัดรูปเดิม รูปอดีต และรูปอนาคตออก"], explanationTh: "every evening เป็นกิจวัตร (Present Simple) และประธาน She เป็นเอกพจน์ จึงใช้ \"watches\"" },
{ id: 'ef_s8_q3', stageId: 'stage_8', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: Tomorrow, they ___ visit their grandmother.', visualCueTh: '👵 พรุ่งนี้ไปเยี่ยมคุณย่า', choices: ['will', 'did', 'are', 'was'], correctIndex: 0, hints: ["คำแรกบอกเวลาในวันถัดไป และหลังช่องว่างเป็นกริยารูปเดิมที่บอกการไปเยี่ยม", "อนาคตใช้กริยาช่วยบอกอนาคตวางหน้ากริยาช่องหนึ่งรูปเดิม ต่างจากกริยาช่วยอดีตและกริยา be ปัจจุบันหรืออดีต", "เลือกตัวเลือกที่เป็นกริยาช่วยบอกอนาคต ตัดรูปอดีตและรูปบอกสภาพออก"], explanationTh: "Tomorrow บอกอนาคต จึงใช้ Future Simple คือ will + V1: \"Tomorrow, they will visit their grandmother.\"" },
{ id: 'ef_s8_q4', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I ___ at home last night.', visualCueTh: '🏠 เมื่อคืนฉันอยู่บ้าน', choices: ['am', 'is', 'are', 'was'], correctIndex: 3, hints: ["ประธานคือตัวผู้พูดคนเดียว และคำบอกเวลาท้ายประโยคคือเมื่อคืนที่ผ่านมา", "กริยา be ในอดีตผันตามประธาน: ประธานเอกพจน์ใช้รูปหนึ่ง ส่วนประธานพหูพจน์ใช้อีกรูปหนึ่ง ต่างจากรูปปัจจุบันทั้งหมด", "ตัดรูปปัจจุบันออกก่อน แล้วเลือกรูปอดีตที่คู่กับประธานเอกพจน์ผู้พูด"], explanationTh: "last night เป็นอดีตและประธาน I ใช้ was: \"I was at home last night.\"" },
{ id: 'ef_s8_q5', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: They ___ at school yesterday.', visualCueTh: '🏫 เมื่อวานพวกเขาอยู่ที่โรงเรียน', choices: ['was', 'were', 'are', 'is'], correctIndex: 1, hints: ["ประธานเป็นคนหลายคน และคำบอกเวลาท้ายประโยคคือเมื่อวาน", "กริยา be ในอดีตผันตามประธาน: ประธานพหูพจน์ใช้รูปหนึ่ง ส่วนประธานเอกพจน์ใช้อีกรูปหนึ่ง ต่างจากรูปปัจจุบันทั้งหมด", "ตัดรูปปัจจุบันออกก่อน แล้วเลือกรูปอดีตที่คู่กับประธานพหูพจน์"], explanationTh: "yesterday เป็นอดีตและประธานพหูพจน์ They ใช้ were: \"They were at school yesterday.\"" },
{ id: 'ef_s8_q6', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: Did you ___ your homework last night?', visualCueTh: '📝 เมื่อคืนทำการบ้านหรือเปล่า', choices: ['did', 'does', 'do', 'done'], correctIndex: 2, hints: ["ดูคำแรกของประโยคคำถาม: เป็นกริยาช่วยรูปอดีต และท้ายประโยคคือเมื่อคืนที่ผ่านมา", "เมื่อกริยาช่วยอดีตบอกกาลไปแล้ว กริยาแท้แปลว่าทำที่ตามมาต้องกลับเป็นรูปเดิมช่องหนึ่ง ไม่ผันซ้ำ เช่น หลังกริยาช่วยตัวเดียวกัน กริยาแปลว่าเห็นก็ใช้รูปเดิม", "ตัดตัวเลือกที่เติม es รูปอดีตของกริยาช่วย และรูปช่องสามออก แล้วเลือกกริยาแท้รูปเดิม"], explanationTh: "หลังกริยาช่วย Did ต้องตามด้วยกริยาช่อง 1 รูปเดิม จึงตอบ \"do\": \"Did you do your homework last night?\"" },
{ id: 'ef_s8_q7', stageId: 'stage_8', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: He ___ not go to school yesterday because he was sick.', visualCueTh: '🤒 เมื่อวานเขาไม่ได้ไปโรงเรียนเพราะป่วย', choices: ['do', 'does', 'is', 'did'], correctIndex: 3, hints: ["สังเกตโครงสร้างปฏิเสธ: ช่องว่างอยู่หน้าคำปฏิเสธและตามด้วยกริยารูปเดิม ส่วนท้ายประโยคบอกว่าเป็นเมื่อวาน", "ประโยคปฏิเสธในอดีตใช้กริยาช่วยอดีตวางหน้าคำปฏิเสธ แล้วกริยาแท้คงรูปเดิม ต่างจากกริยาช่วยปัจจุบันและกริยา be", "เลือกตัวเลือกที่เป็นกริยาช่วยอดีตสำหรับประโยคปฏิเสธ ตัดรูปปัจจุบันออก"], explanationTh: "อดีตปฏิเสธใช้ did not + V1: \"He did not go to school yesterday because he was sick.\"" },
{ id: 'ef_s8_q8', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: Look! The baby ___ crying.', visualCueTh: '👶 ดูสิ ทารกกำลังร้องไห้', choices: ['is', 'are', 'am', 'was'], correctIndex: 0, hints: ["คำเรียกให้ดูต้นประโยคและกริยาเติม ing หลังช่องว่างบอกว่าเหตุการณ์กำลังเกิดตอนนี้ และประธานคือทารกหนึ่งคน", "เหตุการณ์กำลังเกิดใช้กริยา be ตามประธานบวกกริยาเติม ing ประธานเอกพจน์จึงใช้รูปปัจจุบันเอกพจน์ ไม่ใช่รูปพหูพจน์หรืออดีต", "เลือกตัวเลือกรูปปัจจุบันเอกพจน์ที่วางหน้ากริยาเติม ing ได้"], explanationTh: "Look! แสดงเหตุการณ์กำลังเกิด และ baby เป็นเอกพจน์ จึงใช้ is crying: \"Look! The baby is crying.\"" },
{ id: 'ef_s8_q9', stageId: 'stage_8', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: We ___ English now.', visualCueTh: '📚 ตอนนี้พวกเรากำลังเรียนภาษาอังกฤษ', choices: ['study', 'are studying', 'studies', 'studied'], correctIndex: 1, hints: ["คำบอกเวลาท้ายประโยคคือตอนนี้ และประธานคือพวกเราหลายคนกำลังเรียนภาษาอังกฤษ", "เหตุการณ์กำลังเกิดใช้โครงสร้างกริยา be ตามประธานบวกกริยาเติม ing ประธานพหูพจน์จึงต้องการโครงสร้างสองส่วนสำหรับพหูพจน์", "เลือกตัวเลือกสองส่วนที่ส่วนแรกเป็นกริยา be พหูพจน์และส่วนหลังลงท้าย ing ตัดรูปปัจจุบันธรรมดาและรูปอดีตออก"], explanationTh: "now แสดงเหตุการณ์กำลังเกิด และประธาน We เป็นพหูพจน์ จึงใช้ \"are studying\"" },
{ id: 'ef_s8_q10', stageId: 'stage_8', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: Last week, she ___ a new bag.', visualCueTh: '👜 สัปดาห์ที่แล้วเธอซื้อกระเป๋าใบใหม่', choices: ['buy', 'buys', 'bought', 'will buy'], correctIndex: 2, hints: ["วงคำบอกเวลาต้นประโยค: เป็นสัปดาห์ที่แล้ว การซื้อกระเป๋าจึงเกิดขึ้นและจบไปแล้ว", "อดีตที่จบแล้วใช้กริยาช่องสอง และกริยาแปลว่าซื้อเป็นกริยาผิดปกติที่เปลี่ยนรูปพิเศษ ไม่เติมตัวลงท้ายตามกฎ", "ตัดรูปปัจจุบันและรูปอนาคตออก แล้วเลือกตัวเลือกที่เป็นรูปช่องสองเปลี่ยนพิเศษของกริยาแปลว่าซื้อ"], explanationTh: "Last week เป็นอดีต และ buy เป็นกริยาผิดปกติที่เปลี่ยนเป็น bought: \"Last week, she bought a new bag.\"" },
] },
{ id: 'stage_9', order: 9, titleTh: 'ด่านพิเศษ 9 · บุพบท Wh-Questions และคำเชื่อมขั้นท้าทาย', shortTitleTh: 'บุพบทและคำถาม', subtitleTh: 'in/on/at, Wh-Questions และคำเชื่อมประโยค', topicTagTh: 'Prepositions & Questions', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s9_q1', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: The cat is ___ the table.', visualCueTh: '🐱 แมวอยู่ใต้โต๊ะ', choices: ['under', 'on', 'in', 'between'], correctIndex: 0, hints: ["ดูตำแหน่งของแมวเทียบกับโต๊ะในสถานการณ์: แมวอยู่ด้านล่างพื้นโต๊ะ ไม่ได้อยู่บนหรือข้างใน", "คำบุพบทบอกตำแหน่งแยกตามความสัมพันธ์: ด้านบน ด้านใน ระหว่างสองสิ่ง และด้านล่างใช้คำคนละคำกัน", "เลือกคำบุพบทที่แปลว่าใต้หรือด้านล่าง ตัดคำที่แปลว่าบน ใน และระหว่างออก"], explanationTh: "ตำแหน่งใต้สิ่งของใช้ under: \"The cat is under the table.\" (on คือบน ส่วน in คือข้างใน)" },
{ id: 'ef_s9_q2', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: School starts ___ 8 o clock.', visualCueTh: '🕗 โรงเรียนเริ่มเวลาแปดนาฬิกา', choices: ['in', 'at', 'on', 'by'], correctIndex: 1, hints: ["ช่องว่างอยู่หน้าเวลาแบบนาฬิกาเป๊ะ ๆ ที่โรงเรียนเริ่มเรียน", "บุพบทเวลาแยกเป็นกลุ่ม: จุดเวลาเฉพาะใช้กลุ่มหนึ่ง วันใช้กลุ่มหนึ่ง และเดือนหรือปีใช้กลุ่มช่วงกว้าง เช่น หน้าเวลาเที่ยงก็ใช้กลุ่มจุดเวลาเดียวกัน", "เลือกตัวเลือกบุพบทของจุดเวลา ตัดบุพบทของวัน เดือน และทิศทางออก"], explanationTh: "เวลาที่ระบุนาฬิกาใช้ at: \"School starts at 8 o'clock.\" (on ใช้กับวัน ส่วน in ใช้กับเดือน/ปี)" },
{ id: 'ef_s9_q3', stageId: 'stage_9', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: I was born ___ May.', visualCueTh: '🎂 ฉันเกิดในเดือนพฤษภาคม', choices: ['at', 'on', 'in', 'to'], correctIndex: 2, hints: ["ช่องว่างอยู่หน้าชื่อเดือนเกิด ไม่ใช่วันที่เจาะจงหรือเวลาแบบนาฬิกา", "บุพบทเวลาแยกเป็นกลุ่ม: เดือน ปี และฤดูซึ่งเป็นช่วงกว้างใช้กลุ่มหนึ่ง ส่วนวันและจุดเวลาเฉพาะใช้กลุ่มที่แคบกว่า เช่น หน้าชื่อปีก็ใช้กลุ่มช่วงกว้างเดียวกัน", "เลือกตัวเลือกบุพบทของช่วงเวลากว้าง ตัดบุพบทของจุดเวลา วัน และทิศทางออก"], explanationTh: "หน้าชื่อเดือนใช้ in: \"I was born in May.\" (on ใช้กับวัน/วันที่ ส่วน at ใช้กับเวลา)" },
{ id: 'ef_s9_q4', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: ___ is your name?', visualCueTh: '🙋 ถามชื่อ', choices: ['Where', 'When', 'Why', 'What'], correctIndex: 3, hints: ["ประโยคถามชื่อของผู้ที่พูดด้วย คำตอบที่คาดหวังคือชื่อ ไม่ใช่สถานที่ เวลา หรือเหตุผล", "คำถามแต่ละคำถามคนละเรื่อง: สถานที่ เวลา เหตุผล และสิ่งหรือชื่อใช้คำถามคนละคำกัน", "เลือกคำถามที่ใช้ถามว่าอะไรหรือชื่ออะไร ตัดคำถามสถานที่ เวลา และเหตุผลออก"], explanationTh: "การถามชื่อใช้ What (อะไร): \"What is your name?\" แปลว่า คุณชื่ออะไร" },
{ id: 'ef_s9_q5', stageId: 'stage_9', levelTag: 'พื้นฐานง่าย', promptTh: 'เติมคำที่ถูกต้อง: ___ do you live?', visualCueTh: '🏡 ถามว่าอาศัยอยู่ที่ไหน', choices: ['Where', 'What', 'Who', 'When'], correctIndex: 0, hints: ["ประโยคถามเรื่องการอยู่อาศัย คำตอบที่คาดหวังคือสถานที่หรือเมืองที่อาศัยอยู่", "คำถามแต่ละคำถามคนละเรื่อง: สิ่งของ บุคคล เวลา และสถานที่มีคำถามเฉพาะของตัวเอง", "เลือกคำถามที่แปลว่าที่ไหน ตัดคำถามสิ่งของ บุคคล และเวลาออก"], explanationTh: "การถามสถานที่อยู่อาศัยใช้ Where (ที่ไหน): \"Where do you live?\" แปลว่า คุณอาศัยอยู่ที่ไหน" },
{ id: 'ef_s9_q6', stageId: 'stage_9', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: ___ old are you?', visualCueTh: '🎂 ถามอายุ', choices: ['What', 'How', 'Where', 'Why'], correctIndex: 1, hints: ["สังเกตคำคุณศัพท์หลังช่องว่าง: เป็นคำที่ใช้ถามอายุ ไม่ใช่ถามสิ่งของ สถานที่ หรือเหตุผล", "สำนวนถามอายุเป็นคู่คำตายตัวที่เริ่มด้วยคำถามแปลว่าอย่างไรหรือเท่าไร แล้วตามด้วยคำบอกอายุ", "เลือกคำถามต้นสำนวนถามอายุ ตัดคำถามสิ่งของ สถานที่ และเหตุผลออก"], explanationTh: "ถามอายุใช้สำนวนตายตัว How old: \"How old are you?\" แปลว่า คุณอายุเท่าไร" },
{ id: 'ef_s9_q7', stageId: 'stage_9', levelTag: 'ฝึกคล่อง', promptTh: 'เติมคำที่ถูกต้อง: She is kind ___ helpful.', visualCueTh: '💛 เธอใจดีและช่วยเหลือผู้อื่น', choices: ['but', 'so', 'and', 'because'], correctIndex: 2, hints: ["เทียบคุณสมบัติสองอย่างของเธอ: ใจดีและช่วยเหลือผู้อื่น ทั้งสองอย่างไปในทิศทางเดียวกัน", "คำเชื่อมต้องบอกความสัมพันธ์: ข้อมูลที่เสริมกันใช้คำเชื่อมกลุ่มเพิ่มข้อมูล ส่วนความขัดแย้ง ผลลัพธ์ และเหตุผลใช้กลุ่มอื่น", "เลือกคำเชื่อมที่แปลว่าและเพื่อเชื่อมคุณสมบัติสองอย่างเข้าด้วยกัน"], explanationTh: "ทั้งสองคุณสมบัติเสริมกันในทางบวก จึงเชื่อมด้วย and (และ): \"She is kind and helpful.\"" },
{ id: 'ef_s9_q8', stageId: 'stage_9', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: It rained heavily, ___ we stayed at home.', visualCueTh: '🌧️ ฝนตกหนัก เราจึงอยู่บ้าน', choices: ['but', 'because', 'or', 'so'], correctIndex: 3, hints: ["แยกเหตุกับผล: ส่วนแรกฝนตกหนัก ส่วนหลังคือการอยู่บ้านซึ่งเป็นผลที่ตามมา", "คำเชื่อมต้องบอกทิศทางให้ถูก: ถ้าส่วนหลังเป็นผลลัพธ์ใช้คำเชื่อมกลุ่มผล แต่ถ้าส่วนหลังเป็นสาเหตุจึงใช้คำเชื่อมกลุ่มเหตุผล", "เลือกคำเชื่อมที่แปลว่าดังนั้นและวางหน้าผลลัพธ์ ตัดคำเชื่อมขัดแย้ง ทางเลือก และเหตุผลออก"], explanationTh: "ประโยคหลังเป็นผลลัพธ์จากฝนตกหนัก จึงเชื่อมด้วย so (ดังนั้น): \"It rained heavily, so we stayed at home.\"" },
{ id: 'ef_s9_q9', stageId: 'stage_9', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: He was tired, ___ he kept working.', visualCueTh: '💪 เขาเหนื่อยแต่ยังทำงานต่อ', choices: ['but', 'and', 'so', 'because'], correctIndex: 0, hints: ["เทียบสองส่วน: ส่วนแรกเขารู้สึกเหนื่อย ส่วนหลังเขายังทำงานต่อ ความหมายจึงสวนทางกับที่คาด", "เมื่อสองส่วนขัดแย้งกันต้องใช้คำเชื่อมแสดงความขัดแย้ง ไม่ใช่คำเชื่อมเพิ่มข้อมูล ผลลัพธ์ หรือเหตุผล", "เลือกคำเชื่อมที่แปลว่าแต่ เพื่อเชื่อมความเหนื่อยกับการทำงานต่อ"], explanationTh: "ทั้งสองประโยคขัดแย้งกัน (เหนื่อย แต่ ยังทำต่อ) จึงใช้ but: \"He was tired, but he kept working.\"" },
{ id: 'ef_s9_q10', stageId: 'stage_9', levelTag: 'ท้าทาย ม.1', promptTh: 'เติมคำที่ถูกต้อง: ___ book is this? It has your name on it.', visualCueTh: '📕 หนังสือเล่มนี้เป็นของใคร มีชื่อเธออยู่', choices: ['Who', 'Whose', 'What', 'Where'], correctIndex: 1, hints: ["ประโยคถามเกี่ยวกับหนังสือ และประโยคถัดไปบอกว่ามีชื่อของคุณอยู่บนหนังสือ จึงเป็นเรื่องความเป็นเจ้าของ", "คำถามถามเจ้าของต่างจากคำถามถามบุคคล สิ่งของ หรือสถานที่ และมักวางหน้าคำนามที่ถามถึงเจ้าของ เช่น หน้าคำว่าปากกาก็ใช้คำถามกลุ่มเดียวกัน", "เลือกคำถามที่แปลว่าของใคร ตัดคำถามบุคคล สิ่งของ และสถานที่ออก"], explanationTh: "การถามความเป็นเจ้าของใช้ Whose (ของใคร) วางหน้าคำนาม: \"Whose book is this?\"" },
] },
{ id: 'stage_10', order: 10, titleTh: 'ด่านพิเศษ 10 · บทสนทนาและอ่านจับใจความ', shortTitleTh: 'บทสนทนาและป้าย', subtitleTh: 'ตอบบทสนทนา อ่านป้าย และข้อความสั้น', topicTagTh: 'Dialogue & Reading', passMinCorrect: 8, rewardCoins: 50, questions: [
{ id: 'ef_s10_q1', stageId: 'stage_10', levelTag: 'พื้นฐานง่าย', promptTh: 'A: How are you? B: ___', visualCueTh: '👋 ทักทายถามสารทุกข์สุขดิบ', choices: ['I am fine, thank you.', 'I am ten years old.', 'I live in Bangkok.', 'It is a book.'], correctIndex: 0, hints: ["ดูคำถามแรกก่อน: เป็นการถามสารทุกข์สุขดิบ ไม่ได้ถามอายุ ที่อยู่ หรือสิ่งของ", "บทสนทนาทักทายมีคู่ถามตอบเฉพาะ: คำถามเรื่องความเป็นอยู่ต้องตอบเรื่องสภาพของตัวเองพร้อมคำขอบคุณอย่างสุภาพ", "ตัดตัวเลือกบอกอายุ บอกที่อยู่ และบอกสิ่งของออก แล้วเลือกตัวเลือกตอบว่าสบายดี"], explanationTh: "ตอบคำทักทาย How are you? ด้วยการบอกว่าสบายดี: \"I am fine, thank you.\"" },
{ id: 'ef_s10_q2', stageId: 'stage_10', levelTag: 'พื้นฐานง่าย', promptTh: 'ป้าย NO PARKING หมายความว่าอย่างไร?', visualCueTh: '🚫🅿️ ป้ายห้ามจอดรถ', choices: ['จอดรถได้', 'ห้ามจอดรถ', 'ที่จอดรถเต็ม', 'ระวังรถ'], correctIndex: 1, hints: ["แยกป้ายเป็นสองส่วน: ส่วนแรกเป็นคำปฏิเสธ ส่วนหลังเกี่ยวกับการนำรถไปจอด", "ป้ายคำสั่งที่มีคำปฏิเสธนำหน้าเป็นการสั่งไม่ให้ทำสิ่งนั้น ต่างจากป้ายบอกว่าเต็มหรือป้ายเตือนให้ระวัง", "เลือกตัวเลือกที่เป็นคำสั่งห้ามเกี่ยวกับการจอด ตัดตัวเลือกอนุญาต บอกว่าเต็ม และเตือนอันตรายออก"], explanationTh: "ป้าย NO PARKING ประกอบด้วย NO (ห้าม) + PARKING (การจอดรถ) จึงหมายถึงห้ามจอดรถ" },
{ id: 'ef_s10_q3', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'ป้ายในห้องสมุดเขียนว่า Please be quiet. หมายความว่าอย่างไร?', visualCueTh: '🤫 ป้ายในห้องสมุด', choices: ['กรุณาเดินเร็ว', 'กรุณาปิดหนังสือ', 'กรุณาเงียบ', 'กรุณาออกไป'], correctIndex: 2, hints: ["สังเกตสถานที่และคำสำคัญในป้ายห้องสมุด: เป็นการขออย่างสุภาพให้ลดเสียงลง", "คำสำคัญในป้ายหมายถึงไม่ส่งเสียงดัง ต่างจากการเดินเร็ว ปิดหนังสือ หรือออกไปจากห้อง", "เลือกตัวเลือกที่ขอให้อยู่ในความสงบ ตัดตัวเลือกเรื่องการเดิน หนังสือ และการออกไปออก"], explanationTh: "Please be quiet. แปลว่า กรุณาเงียบ เพราะ quiet คือเงียบ เป็นกฎสำคัญของห้องสมุด" },
{ id: 'ef_s10_q4', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'อ่านข้อความ: Tom likes football. He plays it every Sunday. Tom เล่นฟุตบอลเมื่อไร?', visualCueTh: '⚽ ทอมเล่นฟุตบอลทุกวันอาทิตย์', choices: ['ทุกวัน', 'ทุกวันเสาร์', 'ทุกเย็น', 'ทุกวันอาทิตย์'], correctIndex: 3, hints: ["วงคำบอกความถี่และชื่อวันในข้อความ: เขาเล่นฟุตบอลซ้ำเป็นประจำตามรอบสัปดาห์ ไม่ใช่ทุกวันหรือทุกเย็น", "คำบอกความถี่ที่อยู่หน้าชื่อวันหมายถึงทำซ้ำในวันนั้นของทุกสัปดาห์ ต้องจับคู่ทั้งความถี่และชื่อวันให้ตรงข้อความ", "เลือกตัวเลือกที่รวมความถี่รายสัปดาห์กับชื่อวันเดียวกับในข้อความ ตัดตัวเลือกทุกวัน วันอื่น และช่วงเย็นออก"], explanationTh: "ข้อความระบุชัดว่า \"He plays it every Sunday.\" ทอมจึงเล่นฟุตบอลทุกวันอาทิตย์" },
{ id: 'ef_s10_q5', stageId: 'stage_10', levelTag: 'พื้นฐานง่าย', promptTh: 'A: Thank you very much. B: ___', visualCueTh: '🙏 ขอบคุณมาก', choices: ['You are welcome.', 'Good night.', 'See you later.', 'I am sorry.'], correctIndex: 0, hints: ["ดูประโยคแรกก่อน: อีกฝ่ายกำลังกล่าวขอบคุณอย่างมาก ไม่ได้กล่าวลา ขอโทษ หรือทักทายก่อนนอน", "บทสนทนามาตรฐานมีคู่ตอบรับเฉพาะ: คำขอบคุณต้องตอบรับด้วยสำนวนแสดงความยินดี", "ตัดสำนวนก่อนนอน สำนวนลา และสำนวนขอโทษออก แล้วเลือกสำนวนตอบรับคำขอบคุณ"], explanationTh: "เมื่อมีคนขอบคุณ (Thank you) คำตอบรับที่สุภาพและถูกต้องคือ \"You are welcome.\"" },
{ id: 'ef_s10_q6', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'A: What time is it? B: It is half past seven. ตอนนี้เวลาเท่าไร?', visualCueTh: '🕢 นาฬิกาบอกเวลาเจ็ดโมงครึ่ง', choices: ['7.00 น.', '7.30 น.', '7.15 น.', '8.30 น.'], correctIndex: 1, hints: ["แยกสำนวนบอกเวลาเป็นสองส่วน: ส่วนแรกหมายถึงครึ่งชั่วโมง ส่วนหลังบอกว่าเลยชั่วโมงที่ระบุไปแล้ว", "การบอกเวลาแบบนี้ให้นำชั่วโมงที่ระบุเป็นฐาน แล้วบวกเวลาเพิ่มอีกครึ่งชั่วโมง ไม่ใช่เวลาตรงชั่วโมงหรืออีกสิบห้านาที", "คำนวณเวลาจากชั่วโมงฐานบวกครึ่งชั่วโมง แล้วเลือกตัวเลือกที่ตรงกับผลคำนวณนั้น"], explanationTh: "half past seven หมายถึงครึ่งชั่วโมงหลังเจ็ดนาฬิกา คือเวลา 7.30 น." },
{ id: 'ef_s10_q7', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'ประกาศ: The school is closed on Sunday. โรงเรียนปิดวันใด?', visualCueTh: '🏫 ประกาศโรงเรียนปิดวันอาทิตย์', choices: ['วันเสาร์', 'วันจันทร์', 'วันอาทิตย์', 'ทุกวัน'], correctIndex: 2, hints: ["วงชื่อวันในประกาศก่อน: โรงเรียนปิดในวันนั้น และโจทย์ถามว่าปิดวันใด", "วิธีทำข้อประกาศคือจับคู่ชื่อวันในข้อความกับชื่อวันภาษาไทยในตัวเลือกให้ตรงกัน อย่าสับสนกับคำบอกความถี่", "เลือกตัวเลือกชื่อวันที่ตรงกับชื่อวันในประกาศ ตัดชื่อวันอื่นและตัวเลือกบอกความถี่ออก"], explanationTh: "ประกาศระบุว่า \"The school is closed on Sunday.\" โรงเรียนจึงปิดในวันอาทิตย์" },
{ id: 'ef_s10_q8', stageId: 'stage_10', levelTag: 'ท้าทาย ม.1', promptTh: 'A: Can I borrow your pen? B: ___', visualCueTh: '🖊️ ขอยืมปากกา', choices: ['Yes, I can swim.', 'No, it is mine yesterday.', 'I am a pen.', 'Sure. Here you are.'], correctIndex: 3, hints: ["ดูคำขอแรกก่อน: อีกฝ่ายขอยืมปากกา คำตอบที่เหมาะสมจึงเป็นการตกลงและยื่นของให้", "บทสนทนาขอยืมของมีคู่ตอบเฉพาะ: ตอบตกลงอย่างสุภาพพร้อมบอกว่านี่ของที่ขอ ต่างจากประโยคบอกความสามารถหรือบอกตัวตน", "ตัดตัวเลือกเรื่องว่ายน้ำ ประโยคผิดเวลา และประโยคบอกว่าเป็นปากกาออก แล้วเลือกตัวเลือกตกลงพร้อมยื่นของให้"], explanationTh: "ตอบรับคำขอยืมของอย่างสุภาพใช้ \"Sure. Here you are.\" ซึ่งแปลว่า ได้สิ นี่ครับ/ค่ะ พร้อมยื่นปากกาให้" },
{ id: 'ef_s10_q9', stageId: 'stage_10', levelTag: 'ฝึกคล่อง', promptTh: 'อ่านข้อความ: Anna has a red bag. Her brother has a blue bag. กระเป๋าของ Anna สีอะไร?', visualCueTh: '🎒 กระเป๋าสีแดงและสีน้ำเงิน', choices: ['สีแดง', 'สีน้ำเงิน', 'สีเขียว', 'สีเหลือง'], correctIndex: 0, hints: ["แยกเจ้าของกระเป๋าสองใบให้ดี: โจทย์ถามกระเป๋าของแอนนา ไม่ใช่ของพี่ชายของเธอ", "วิธีทำข้ออ่านสั้นคือจับคู่เจ้าของกับคำบอกสีในประโยคของเจ้าของคนนั้นเท่านั้น สีในประโยคของอีกคนเป็นตัวลวง", "เลือกตัวเลือกสีที่ตรงกับคำบอกสีในประโยคของแอนนา ตัดสีของพี่ชายและสีอื่นออก"], explanationTh: "ข้อความระบุว่า \"Anna has a red bag.\" กระเป๋าของ Anna จึงเป็นสีแดง ส่วนสีน้ำเงินเป็นของพี่ชายเธอ" },
{ id: 'ef_s10_q10', stageId: 'stage_10', levelTag: 'ท้าทาย ม.1', promptTh: 'ป้าย EXIT หมายความว่าอย่างไร?', visualCueTh: '🚪 ป้ายทางออก', choices: ['ทางเข้า', 'ทางออก', 'ห้องน้ำ', 'บันได'], correctIndex: 1, hints: ["สังเกตป้ายสั้น ๆ นี้: เป็นป้ายบอกทิศทางในอาคาร ใช้เมื่อต้องการออกจากสถานที่", "ป้ายทิศทางตรงข้ามกันต้องแยกให้ชัด: ทิศเข้าสู่อาคารกับทิศออกจากอาคารใช้คำคนละคำ และต่างจากป้ายห้องน้ำหรือบันได", "เลือกตัวเลือกที่หมายถึงช่องทางสำหรับออกจากอาคาร ตัดตัวเลือกทิศเข้า ห้องน้ำ และบันไดออก"], explanationTh: "ป้าย EXIT หมายถึงทางออก ส่วนทางเข้าใช้คำว่า ENTRANCE เป็นคู่ตรงข้ามที่ข้อสอบชอบสลับให้สับสน" },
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
