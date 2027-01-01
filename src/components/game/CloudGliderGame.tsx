import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Compass,
  Feather,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Trophy,
  Wind,
  XCircle,
  Zap,
} from 'lucide-react';
import { CLOUD_GLIDER_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  AntiGuessingPolicy,
  DEFAULT_ANTI_GUESSING_POLICY,
  computeReadingLockMs,
  detectGuessPattern,
} from '../../lib/antiGuessingGuard';
import {
  playCoinCollect,
  playCorrectChime,
  playShieldImpact,
  playTrackSwitchClick,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteThreeOptions,
} from '../../lib/noRepeatQuestionDeck';
import { MathText } from '../MathText';

export type CloudDeckKey = 'all' | 'math_sci' | 'lang_soc';

export const CLOUD_DECK_META: Record<
  CloudDeckKey,
  { titleTh: string; subtitleTh: string; badgeText: string }
> = {
  all: {
    titleTh: 'เมืองเมฆาพิทักษ์สายฟ้า รวม 6 วิชา ม.1 (36 โจทย์)',
    subtitleTh: 'คลังโจทย์กลางเวหา 36 ข้อ ครบคณิต · วิทย์ · อังกฤษ · ไทย · สังคม · เชาวน์ปัญญา',
    badgeText: '36 ข้อ · รวมทุกวิชา',
  },
  math_sci: {
    titleTh: 'ร่องลมคำนวณ คณิต–วิทย์–เชาวน์',
    subtitleTh: 'เศษส่วน อัตราส่วน เรขาคณิต ระบบสุริยะ แสง-เสียง กระแสไฟฟ้า และตรรกะ ม.1',
    badgeText: '18 ข้อ · สายวิทย์-คณิต',
  },
  lang_soc: {
    titleTh: 'ปราสาทเมฆา ไทย–อังกฤษ–สังคม',
    subtitleTh: 'Grammar & Vocab ภาษาไทย โวหาร สำนวน ประวัติศาสตร์ อาเซียน และเศรษฐศาสตร์',
    badgeText: '18 ข้อ · สายภาษา-สังคม',
  },
};

export interface CloudGliderResult {
  deckKey: CloudDeckKey;
  victory: boolean;
  score: number;
  maxDistanceMeters: number;
  ringsCleared: number;
  feathersFound: string[];
  correctCount: number;
  answeredCount: number;
  maxCombo: number;
  overdriveCount: number;
  hintUsed: boolean;
  spamFlags: number;
  starsEarned: 1 | 2 | 3;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface CloudGliderGameProps {
  userId?: string;
  deckKey: CloudDeckKey;
  bestScore?: number;
  antiGuessingPolicy?: AntiGuessingPolicy;
  onExit: () => void;
  onComplete: (result: CloudGliderResult) => void;
}

interface CloudQuestion {
  id: string;
  deckGroup: 'math_sci' | 'lang_soc';
  subjectTh: string;
  prompt: string;
  gates: [string, string, string];
  correctGate: 0 | 1 | 2;
  hintTh: string;
  explainTh: string;
}

const TOTAL_RINGS = 12;
const METERS_PER_RING = 150;
const MAX_SHIELD = 3;
const MAX_CLOUD_COINS = 110;
const MAX_CLOUD_XP = 165;
const WIND_TIMER_BASE_SEC = 25;

const SKY_FEATHERS: readonly string[] = [
  'ขนนกสายลมแรก',
  'ขนนกสายฟ้าคณิตศาสตร์',
  'ขนนกเมฆครามวิทยาศาสตร์',
  'ขนนกทองไวยากรณ์',
  'ขนนกพายุโวหารไทย',
  'ขนนกเข็มทิศภูมิศาสตร์',
  'ขนนกคริสตัลตรรกะ',
  'ขนนกแสงอรุณอาเซียน',
  'ขนนกวงโคจรดาราศาสตร์',
  'ขนนกปราสาทเมฆา',
  'ขนนกพายุสุริยะ',
  'มงกุฎปีกแห่งเมืองเมฆา',
];

const CLOUD_QUESTION_POOL: readonly CloudQuestion[] = [
  // ==================== MATH + SCIENCE + APTITUDE (18 ข้อ) ====================
  {
    id: 'cld-ms-01',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'กระเป๋าใบหนึ่งติดราคาไว้ 1,200 บาท ร้านลดราคาให้ 25% ต้องจ่ายเงินกี่บาท',
    gates: ['850 บาท', '900 บาท', '950 บาท'],
    correctGate: 1,
    hintTh: '25% คือ 1 ใน 4 ของราคาเต็ม ลองหาร 1,200 ด้วย 4 แล้วนำไปลบออก',
    explainTh: 'ลด 25% ของ 1,200 = 300 บาท ดังนั้นราคาที่ต้องจ่ายคือ 1,200 − 300 = 900 บาท',
  },
  {
    id: 'cld-ms-02',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ถ้า 4x + 5 = 37 แล้วค่าของ x เท่ากับข้อใด',
    gates: ['7', '8', '9'],
    correctGate: 1,
    hintTh: 'ย้าย +5 ไปลบออกจาก 37 ก่อน แล้วจึงหารด้วย 4',
    explainTh: '4x = 37 − 5 = 32 ดังนั้น x = 32 ÷ 4 = 8',
  },
  {
    id: 'cld-ms-03',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'รูปสี่เหลี่ยมขนมเปียกปูนมีเส้นทแยงมุมยาว 10 ซม. และ 14 ซม. มีพื้นที่กี่ ตร.ซม.',
    gates: ['60 ตร.ซม.', '70 ตร.ซม.', '140 ตร.ซม.'],
    correctGate: 1,
    hintTh: 'พื้นที่สี่เหลี่ยมขนมเปียกปูน = 1/2 × ผลคูณของเส้นทแยงมุมทั้งสอง',
    explainTh: 'พื้นที่ = 1/2 × 10 × 14 = 70 ตารางเซนติเมตร',
  },
  {
    id: 'cld-ms-04',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ห.ร.ม. ของ 24, 36 และ 60 มีค่าเท่ากับข้อใด',
    gates: ['6', '12', '18'],
    correctGate: 1,
    hintTh: 'หาจำนวนเต็มที่มากที่สุดที่หาร 24, 36 และ 60 ลงตัวพร้อมกันทั้งหมด',
    explainTh: '12 หาร 24 (=2), 36 (=3), 60 (=5) ลงตัว และ 2, 3, 5 ไม่มีตัวหารร่วมอื่นแล้ว ดังนั้น ห.ร.ม. = 12',
  },
  {
    id: 'cld-ms-05',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ค่าของ 5/6 − 1/3 เท่ากับเศษส่วนอย่างต่ำในข้อใด',
    gates: ['1/2', '2/3', '1/3'],
    correctGate: 0,
    hintTh: 'ทำตัวส่วนให้เท่ากันเป็น 6 โดยเปลี่ยน 1/3 ให้เป็น 2/6 ก่อนลบ',
    explainTh: '5/6 − 2/6 = 3/6 เมื่อทอนเป็นเศษส่วนอย่างต่ำจะได้ 1/2',
  },
  {
    id: 'cld-ms-06',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'อัตราส่วนน้ำส้มต่อน้ำเชื่อมคือ 3 : 2 ถ้าใช้น้ำส้ม 18 ถ้วย ต้องใช้น้ำเชื่อมกี่ถ้วย',
    gates: ['10 ถ้วย', '12 ถ้วย', '14 ถ้วย'],
    correctGate: 1,
    hintTh: '3 ส่วน เท่ากับ 18 ถ้วย แสดงว่า 1 ส่วนเท่ากับ 6 ถ้วย แล้วคูณด้วย 2 ส่วน',
    explainTh: '3 : 2 ขยาย 6 เท่า จะได้ 18 : 12 ดังนั้นต้องใช้น้ำเชื่อม 12 ถ้วย',
  },
  {
    id: 'cld-ms-07',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ทรงสี่เหลี่ยมมุมฉากกว้าง 5 ซม. ยาว 8 ซม. สูง 4 ซม. มีปริมาตรกี่ ลบ.ซม.',
    gates: ['140 ลบ.ซม.', '160 ลบ.ซม.', '180 ลบ.ซม.'],
    correctGate: 1,
    hintTh: 'ปริมาตรทรงสี่เหลี่ยมมุมฉาก = กว้าง × ยาว × สูง',
    explainTh: 'ปริมาตร = 5 × 8 × 4 = 160 ลูกบาศก์เซนติเมตร',
  },
  {
    id: 'cld-ms-08',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'ชั้นบรรยากาศใดของโลกที่อยู่ล่างสุดและเกิดปรากฏการณ์เมฆ ฝน พายุฟ้าคะนอง',
    gates: ['โทรโพสเฟียร์', 'สตราโตสเฟียร์', 'เอกโซสเฟียร์'],
    correctGate: 0,
    hintTh: 'ชั้นบรรยากาศที่อยู่ติดพื้นโลกที่สุดซึ่งมีไอน้ำและลมฟ้าอากาศหนาแน่น',
    explainTh: 'โทรโพสเฟียร์ (Troposphere) เป็นชั้นบรรยากาศล่างสุดที่เกิดเมฆ ฝน ลม และพายุเกือบทั้งหมด',
  },
  {
    id: 'cld-ms-09',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'เมื่อแสงขาวเดินทางผ่านปริซึมแก้วแล้วกระจายออกเป็นแถบสี 7 สี เรียกปรากฏการณ์นี้ว่าอะไร',
    gates: ['การสะท้อนแสง', 'การกระจายแสง', 'การดูดกลืนแสง'],
    correctGate: 1,
    hintTh: 'แสงแต่ละสีหักเหได้ไม่เท่ากันจึงแยกตัวกระจายออกเป็นสเปกตรัมรุ้ง 7 สี',
    explainTh: 'การกระจายแสง (Dispersion) เกิดเมื่อแสงขาวหักเหผ่านปริซึมแล้วแยกเป็นแสงสีรุ้ง 7 สี',
  },
  {
    id: 'cld-ms-10',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'พืชสีเขียวใช้แก๊สใดเป็นวัตถุดิบสำคัญในการสังเคราะห์ด้วยแสงเพื่อสร้างน้ำตาลกลูโคส',
    gates: ['แก๊สไนโตรเจน', 'แก๊สคาร์บอนไดออกไซด์', 'แก๊สฮีเลียม'],
    correctGate: 1,
    hintTh: 'แก๊สที่มนุษย์และสัตว์หายใจออก และพืชดูดเข้าทางปากใบในเวลากลางวัน',
    explainTh: 'พืชใช้แก๊สคาร์บอนไดออกไซด์และน้ำ ร่วมกับแสงและคลอโรฟิลล์ เพื่อสร้างน้ำตาลและปล่อยออกซิเจน',
  },
  {
    id: 'cld-ms-11',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'ดาวเคราะห์ดวงใดในระบบสุริยะที่มีวงแหวนชัดเจนที่สุดและเป็นดาวเคราะห์แก๊สขนาดใหญ่อันดับ 2',
    gates: ['ดาวอังคาร', 'ดาวเสาร์', 'ดาวพุธ'],
    correctGate: 1,
    hintTh: 'ดาวเคราะห์แก๊สยักษ์ดวงที่ 6 จากดวงอาทิตย์ที่มีวงแหวนน้ำแข็งและหินสวยงาม',
    explainTh: 'ดาวเสาร์ (Saturn) มีระบบวงแหวนที่กว้างและมองเห็นได้ชัดเจนที่สุดในระบบสุริยะ',
  },
  {
    id: 'cld-ms-12',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'ในการต่อหลอดไฟฟ้าแบบ "ขนาน" หากหลอดไฟดวงหนึ่งขาด หลอดไฟอีกดวงที่เหลือจะเป็นอย่างไร',
    gates: ['ดับตามไปด้วยทันที', 'ยังคงสว่างได้ตามปกติ', 'ระเบิดออกทันที'],
    correctGate: 1,
    hintTh: 'วงจรขนานมีเส้นทางไหลของกระแสไฟฟ้าแยกอิสระหลายเส้นทาง',
    explainTh: 'การต่อแบบขนานทำให้กระแสไฟฟ้ายังคงไหลผ่านสาขาอื่นได้ หลอดที่เหลือจึงยังสว่างตามปกติ',
  },
  {
    id: 'cld-ms-13',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'เสียงไม่สามารถเคลื่อนที่ผ่านตัวกลางหรือบริเวณใดต่อไปนี้ได้เลย',
    gates: ['สุญญากาศในอวกาศ', 'น้ำทะเลลึก', 'แท่งเหล็กกล้า'],
    correctGate: 0,
    hintTh: 'เสียงเป็นคลื่นกลที่ต้องอาศัยอนุภาคของตัวกลางในการสั่นสะเทือนส่งต่อพลังงาน',
    explainTh: 'บริเวณสุญญากาศไม่มีอนุภาคอากาศหรือสสารใดๆ คลื่นเสียงจึงไม่สามารถเดินทางผ่านได้',
  },
  {
    id: 'cld-ms-14',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'อวัยวะใดในระบบหมุนเวียนเลือดทำหน้าที่สูบฉีดเลือดไปเลี้ยงส่วนต่างๆ ของร่างกาย',
    gates: ['ปอด', 'หัวใจ', 'ไต'],
    correctGate: 1,
    hintTh: 'อวัยวะกล้ามเนื้อ 4 ห้องในทรวงอกที่เต้นเป็นจังหวะตลอดชีวิต',
    explainTh: 'หัวใจมีกล้ามเนื้อแข็งแรงทำหน้าที่บีบตัวสูบฉีดเลือดที่มีออกซิเจนไปเลี้ยงทั่วร่างกาย',
  },
  {
    id: 'cld-ms-15',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'หาจำนวนที่หายไปในอนุกรม: 4, 9, 16, 25, 36, ?',
    gates: ['45', '49', '54'],
    correctGate: 1,
    hintTh: 'สังเกตว่าเป็นจำนวนกำลังสองเรียงลำดับ: 2², 3², 4², 5², 6², ...',
    explainTh: 'พจน์ถัดไปคือ 7² = 7 × 7 = 49',
  },
  {
    id: 'cld-ms-16',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'พัดลมหมุนได้ 15 รอบใน 3 วินาที ในเวลา 10 วินาที พัดลมจะหมุนได้กี่รอบ',
    gates: ['45 รอบ', '50 รอบ', '60 รอบ'],
    correctGate: 1,
    hintTh: 'หาจำนวนรอบต่อ 1 วินาทีก่อน (15 ÷ 3) แล้วคูณด้วย 10 วินาที',
    explainTh: 'อัตราเร็วคือ 15 ÷ 3 = 5 รอบ/วินาที ดังนั้นใน 10 วินาทีหมุนได้ 5 × 10 = 50 รอบ',
  },
  {
    id: 'cld-ms-17',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'ถ้าวันนี้เป็นวันพุธ อีก 15 วันข้างหน้าจะตรงกับวันอะไรในสัปดาห์',
    gates: ['วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์'],
    correctGate: 1,
    hintTh: 'หนึ่งสัปดาห์มี 7 วัน นำ 15 หารด้วย 7 จะได้เศษ 1 วันนับต่อจากวันพุธ',
    explainTh: '15 = (7 × 2) + 1 ดังนั้นนับต่อจากวันพุธไปอีก 1 วันคือวันพฤหัสบดี',
  },
  {
    id: 'cld-ms-18',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'ลูกบาศก์มาตรฐาน 1 ลูก มีจำนวนหน้าและจำนวนสันขอบรวมกันกี่ส่วน (6 หน้า + 12 ขอบ)',
    gates: ['16 ส่วน', '18 ส่วน', '20 ส่วน'],
    correctGate: 1,
    hintTh: 'ลูกบาศก์มี 6 หน้าเรียบ และ 12 เส้นขอบ นำมาบวกกันตรงๆ',
    explainTh: 'ลูกบาศก์มี 6 หน้า และ 12 สันขอบ รวมกันเท่ากับ 6 + 12 = 18 ส่วน',
  },

  // ==================== ENGLISH + THAI + SOCIAL (18 ข้อ) ====================
  {
    id: 'cld-ls-01',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'Choose the correct verb: "Look! The colorful hot-air balloons ______ high above the valley."',
    gates: ['fly', 'are flying', 'flew'],
    correctGate: 1,
    hintTh: 'สังเกตคำว่า "Look!" บอกว่ากำลังเกิดขึ้นในขณะนี้ ต้องใช้ Present Continuous (is/am/are + V-ing)',
    explainTh: 'มีคำว่า Look! และประธานพหูพจน์ balloons จึงใช้ are flying',
  },
  {
    id: 'cld-ls-02',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'Choose the right comparison: "Mount Everest is the ______ mountain in the world."',
    gates: ['high', 'higher', 'highest'],
    correctGate: 2,
    hintTh: 'มีคำว่า "the" นำหน้า และเปรียบเทียบกับภูเขาทั้งโลก ต้องใช้ขั้นสูงสุด (Superlative)',
    explainTh: 'การเปรียบเทียบขั้นสูงสุดเติม -est และมี the นำหน้า คือ the highest',
  },
  {
    id: 'cld-ls-03',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'Complete the sentence: "We will go on a picnic tomorrow ______ it does not rain."',
    gates: ['if', 'but', 'or'],
    correctGate: 0,
    hintTh: 'เชื่อมประโยคเงื่อนไขว่า "ถ้าฝนไม่ตก เราจะไปปิกนิกพรุ่งนี้"',
    explainTh: 'ใช้ if (ถ้า) สำหรับประโยคเงื่อนไข First Conditional (will + V1 ... if + Present Simple)',
  },
  {
    id: 'cld-ls-04',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'What is the opposite (antonym) of the word "ancient"?',
    gates: ['modern', 'old', 'historic'],
    correctGate: 0,
    hintTh: 'ancient แปลว่า โบราณ/เก่าแก่มาก คำตรงข้ามต้องแปลว่า ทันสมัย/ยุคใหม่',
    explainTh: 'ancient (โบราณ) ตรงข้ามกับ modern (ทันสมัย/สมัยใหม่)',
  },
  {
    id: 'cld-ls-05',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'Choose the correct preposition: "Our science club meets ______ Friday afternoon."',
    gates: ['in', 'on', 'at'],
    correctGate: 1,
    hintTh: 'เมื่อมีชื่อวันในสัปดาห์ (Friday) นำหน้าช่วงเวลา ให้ใช้บุพบทเดียวกับชื่อวัน',
    explainTh: 'ใช้ on กับวันในสัปดาห์และวันที่มีช่วงเวลากำกับ เช่น on Friday afternoon',
  },
  {
    id: 'cld-ls-06',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'Student: "Excuse me, ______ I borrow your dictionary for a minute?" Teacher: "Of course!"',
    gates: ['May', 'Must', 'Should'],
    correctGate: 0,
    hintTh: 'การขออนุญาตคุณครูอย่างสุภาพนิยมขึ้นต้นประโยคด้วยกริยาช่วยใด',
    explainTh: 'May I ...? ใช้ขออนุญาตอย่างสุภาพ (ขออนุญาตยืมได้ไหมครับ/คะ)',
  },
  {
    id: 'cld-ls-07',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'คำในข้อใดสะกดด้วย "มาตราแม่ กด" ไม่ตรงมาตราครบทุกคำ',
    gates: ['อากาศ ประเทศ พิเศษ', 'อาหาร วานร บริเวณ', 'เมฆ โชค ประมุข'],
    correctGate: 0,
    hintTh: 'มองหาคำที่ลงท้ายด้วย ศ ษ ส จ ช ซ ฎ ฏ ฐ ฑ ฒ ต ถ ท ธ ซึ่งออกเสียงเหมือน ด สะกด',
    explainTh: 'อากาศ (ศ), ประเทศ (ศ), พิเศษ (ษ) ล้วนออกเสียงสะกดเหมือนตัว ด ในมาตราแม่ กด',
  },
  {
    id: 'cld-ls-08',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'สำนวน "น้ำขึ้นให้รีบตัก" มีความหมายสอดคล้องกับข้อใดมากที่สุด',
    gates: ['มีโอกาสดีเข้ามาควรรีบคว้าไว้', 'ควรเก็บน้ำฝนไว้ใช้ในฤดูแล้ง', 'ทำงานช้าๆ เพื่อความประณีต'],
    correctGate: 0,
    hintTh: 'เปรียบเทียบน้ำขึ้นกับโอกาสดีที่ไม่ได้เกิดขึ้นตลอดเวลา',
    explainTh: 'น้ำขึ้นให้รีบตัก หมายถึง เมื่อมีโอกาสดีหรือจังหวะเหมาะเข้ามาควรรีบลงมือทำก่อนโอกาสจะผ่านไป',
  },
  {
    id: 'cld-ls-09',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'คำราชาศัพท์ว่า "พระเนตร" และ "พระหัตถ์" หมายถึงอวัยวะใดตามลำดับ',
    gates: ['ดวงตา และ มือ', 'ใบหู และ เท้า', 'จมูก และ แขน'],
    correctGate: 0,
    hintTh: 'นึกถึงคำคุ้นเคยเช่น ทอดพระเนตร (มองดู) และ ลายพระหัตถ์ (ลายมือ)',
    explainTh: 'พระเนตร หมายถึง ดวงตา และ พระหัตถ์ หมายถึง มือ',
  },
  {
    id: 'cld-ls-10',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'ประโยค "สายลมพัดผ่านยอดไม้จนกิ่งใบเต้นระบำอย่างร่าเริง" ใช้ภาพพจน์แบบใด',
    gates: ['บุคลาธิษฐาน', 'อติพจน์', 'สัทพจน์'],
    correctGate: 0,
    hintTh: 'กิ่งใบไม้ไม่ใช่คนแต่ถูกสมมติให้ "เต้นระบำอย่างร่าเริง" เหมือนมนุษย์',
    explainTh: 'บุคลาธิษฐาน คือการสมมติสิ่งไม่มีชีวิตหรือธรรมชาติให้แสดงกิริยาอาการเหมือนบุคคล',
  },
  {
    id: 'cld-ls-11',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'คำในข้อใดเป็น "คำควบกล้ำแท้" ที่ต้องออกเสียงพยัญชนะต้นสองตัวพร้อมกัน',
    gates: ['กลอง พระ พริก', 'จริง เศร้า สร้าง', 'ทราย ทราบ พุทรา'],
    correctGate: 0,
    hintTh: 'คำควบกล้ำแท้ออกเสียง ร ล ว ควบคู่กับพยัญชนะตัวหน้าชัดเจน ไม่เปลี่ยนเสียงเป็น ซ',
    explainTh: 'กลอง (กล), พระ (พร), พริก (พร) เป็นคำควบกล้ำแท้ ส่วน จริง/เศร้า/สร้าง และ ทราย/ทราบ เป็นควบไม่แท้',
  },
  {
    id: 'cld-ls-12',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'คำไวพจน์ "วารี ชลาลัย สินธุ" มีความหมายตรงกับสิ่งใดในธรรมชาติ',
    gates: ['สายน้ำ', 'ภูเขาสูง', 'หมู่เมฆ'],
    correctGate: 0,
    hintTh: 'สังเกตคำว่า ชล (ชลประทาน) และ วารี ที่เกี่ยวข้องกับของเหลวตามธรรมชาติ',
    explainTh: 'วารี ชลาลัย สินธุ คงคา ล้วนเป็นคำไวพจน์ที่หมายถึง น้ำ หรือ สายน้ำ',
  },
  {
    id: 'cld-ls-13',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'หลักธรรม "อิทธิบาท 4" ข้อใดหมายถึงความพากเพียรพยายามทำสิ่งนั้นอย่างต่อเนื่องไม่ย่อท้อ',
    gates: ['ฉันทะ', 'วิริยะ', 'วิมังสา'],
    correctGate: 1,
    hintTh: 'นึกถึงคำว่า "ความวิริยะอุตสาหะ" ที่ใช้ชมคนขยันหมั่นเพียร',
    explainTh: 'วิริยะ คือความพากเพียร ขยันหมั่นเพียรทำกิจการงานให้สำเร็จ',
  },
  {
    id: 'cld-ls-14',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'แม่น้ำสายใดเป็นแม่น้ำสายหลักที่เกิดจากการบรรจบกันของแม่น้ำปิง วัง ยม น่าน ที่ปากน้ำโพ',
    gates: ['แม่น้ำเจ้าพระยา', 'แม่น้ำโขง', 'แม่น้ำตาปี'],
    correctGate: 0,
    hintTh: 'แม่น้ำสำคัญของภาคกลางที่ไหลผ่านจังหวัดนครสวรรค์ พระนครศรีอยุธยา และกรุงเทพมหานคร',
    explainTh: 'แม่น้ำปิง วัง ยม น่าน ไหลมาบรรจบกันที่ปากน้ำโพ จ.นครสวรรค์ กลายเป็นแม่น้ำเจ้าพระยา',
  },
  {
    id: 'cld-ls-15',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'ในทางเศรษฐศาสตร์ เมื่อราคาสินค้าชนิดหนึ่ง "ลดลง" ความต้องการซื้อของผู้บริโภค (อุปสงค์) มักเปลี่ยนแปลงอย่างไร',
    gates: ['ลดลงตามราคา', 'เพิ่มขึ้น', 'เท่าเดิมเสมอ'],
    correctGate: 1,
    hintTh: 'ลองนึกถึงเวลาของที่อยากได้จัดโปรโมชันลดราคา คนจะอยากซื้อมากขึ้นหรือน้อยลง',
    explainTh: 'ตามกฎอุปสงค์ ราคาสินค้าและความต้องการซื้อแปรผกผันกัน เมื่อราคาลดลงผู้บริโภคจะต้องการซื้อมากขึ้น',
  },
  {
    id: 'cld-ls-16',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'ข้อใดคือเมืองหลวงของประเทศอินโดนีเซียในภูมิภาคเอเชียตะวันออกเฉียงใต้',
    gates: ['กรุงจาการ์ตา', 'กรุงกัวลาลัมเปอร์', 'กรุงพนมเปญ'],
    correctGate: 0,
    hintTh: 'ตั้งอยู่บนเกาะชวา เป็นเมืองใหญ่ที่สุดของอินโดนีเซีย',
    explainTh: 'กรุงจาการ์ตา (Jakarta) เป็นเมืองหลวงสำคัญของประเทศอินโดนีเซีย (กัวลาลัมเปอร์=มาเลเซีย, พนมเปญ=กัมพูชา)',
  },
  {
    id: 'cld-ls-17',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'พระมหากษัตริย์พระองค์ใดทรงประดิษฐ์ "ลายสือไทย" อันเป็นต้นกำเนิดอักษรไทยเมื่อปี พ.ศ. 1826',
    gates: ['พ่อขุนรามคำแหงมหาราช', 'สมเด็จพระนเรศวรมหาราช', 'สมเด็จพระเจ้าตากสินมหาราช'],
    correctGate: 0,
    hintTh: 'กษัตริย์องค์สำคัญแห่งกรุงสุโขทัยที่ปรากฏพระนามในหลักศิลาจารึกหลักที่ 1',
    explainTh: 'พ่อขุนรามคำแหงมหาราชทรงประดิษฐ์ลายสือไทยเมื่อ พ.ศ. 1826 ในสมัยกรุงสุโขทัย',
  },
  {
    id: 'cld-ls-18',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'สัญลักษณ์หรือเครื่องหมายใดรับรองความปลอดภัยของอาหาร ยา และเครื่องดื่มในประเทศไทย',
    gates: ['เครื่องหมาย อย.', 'เครื่องหมาย มอก.', 'เครื่องหมาย ISO 9001'],
    correctGate: 0,
    hintTh: 'ย่อมาจาก "สำนักงานคณะกรรมการอาหารและยา"',
    explainTh: 'เครื่องหมาย อย. รับรองมาตรฐานความปลอดภัยของผลิตภัณฑ์อาหาร ยา และเครื่องสำอาง',
  },
];

interface ShuffledCloudQuestion {
  source: CloudQuestion;
  options: [string, string, string];
  correctIdx: 0 | 1 | 2;
}

export const CloudGliderGame: React.FC<CloudGliderGameProps> = ({
  userId,
  deckKey,
  bestScore = 0,
  antiGuessingPolicy = DEFAULT_ANTI_GUESSING_POLICY,
  onExit,
  onComplete,
}) => {
  const deckPool = useMemo(() => {
    if (deckKey === 'all') return [...CLOUD_QUESTION_POOL];
    return CLOUD_QUESTION_POOL.filter((q) => q.deckGroup === deckKey);
  }, [deckKey]);

  const [phase, setPhase] = useState<'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED'>('READY');
  const [queue, setQueue] = useState<ShuffledCloudQuestion[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [shields, setShields] = useState(MAX_SHIELD);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [overdriveCount, setOverdriveCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [feathersFound, setFeathersFound] = useState<string[]>([]);
  const [windTimerSec, setWindTimerSec] = useState(WIND_TIMER_BASE_SEC);
  const [readingLockSec, setReadingLockSec] = useState(0);
  const [hintAvailable, setHintAvailable] = useState(true);
  const [eliminatedOptIdx, setEliminatedOptIdx] = useState<number | null>(null);
  const [activeHintText, setActiveHintText] = useState<string | null>(null);
  const [spamFlags, setSpamFlags] = useState(0);
  const [spamNotice, setSpamNotice] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    pickedIdx: number | null;
    explainTh: string;
    pointsDelta: number;
    featherUnlocked?: string;
  } | null>(null);
  const [finalResult, setFinalResult] = useState<CloudGliderResult | null>(null);

  const startedAtMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const recentChoicesRef = useRef<number[]>([]);
  const recentAnswerMsRef = useRef<number[]>([]);
  const completedRef = useRef(false);

  const currentItem = queue[stepIdx] ?? null;
  const isOverdrive = combo >= 3;
  const distanceMeters = correctCount * METERS_PER_RING;

  const finalizeRun = useCallback(
    (params: {
      victory: boolean;
      finalScore: number;
      finalCorrect: number;
      finalAnswered: number;
      finalMaxCombo: number;
      finalOverdrive: number;
      finalFeathers: string[];
      finalHintUsed: boolean;
      finalSpamFlags: number;
      finalShields: number;
    }) => {
      if (completedRef.current) return;
      completedRef.current = true;
      const activeSec = Math.max(8, Math.round((Date.now() - startedAtMsRef.current) / 1000));
      const accuracy = params.finalAnswered > 0 ? params.finalCorrect / params.finalAnswered : 0;
      const starsEarned: 1 | 2 | 3 =
        params.victory && accuracy >= 0.85 && params.finalShields >= 2
          ? 3
          : params.victory || params.finalCorrect >= 7
            ? 2
            : 1;

      const baseCoins = Math.min(60, params.finalCorrect * 5);
      const victoryBonus = params.victory ? 25 : 0;
      const comboBonus = Math.min(15, params.finalMaxCombo * 2);
      const featherBonus = Math.min(10, params.finalFeathers.length * 2);
      const spamPenalty = params.finalSpamFlags >= 2 ? Math.round((baseCoins + victoryBonus) * 0.4) : 0;
      const coinsEarned = Math.max(
        5,
        Math.min(MAX_CLOUD_COINS, baseCoins + victoryBonus + comboBonus + featherBonus - spamPenalty)
      );
      const xpEarned = Math.max(
        15,
        Math.min(MAX_CLOUD_XP, params.finalCorrect * 10 + (params.victory ? 35 : 0) + params.finalMaxCombo * 3)
      );

      const coinBreakdown: Array<{ label: string; coins: number }> = [
        { label: `บินผ่านวงแหวนสายลมถูก ${params.finalCorrect} ข้อ`, coins: baseCoins },
      ];
      if (victoryBonus > 0) coinBreakdown.push({ label: 'โบนัสพิชิตปราสาทเมืองเมฆา', coins: victoryBonus });
      if (comboBonus > 0) coinBreakdown.push({ label: `โบนัสกระแสลมส่ง x${params.finalMaxCombo}`, coins: comboBonus });
      if (featherBonus > 0) coinBreakdown.push({ label: `สะสมขนนกสายฟ้า ${params.finalFeathers.length} ชิ้น`, coins: featherBonus });
      if (spamPenalty > 0) coinBreakdown.push({ label: 'ปรับลดจากการกดตอบเร็วผิดปกติ', coins: -spamPenalty });

      const result: CloudGliderResult = {
        deckKey,
        victory: params.victory,
        score: params.finalScore,
        maxDistanceMeters: params.finalCorrect * METERS_PER_RING,
        ringsCleared: params.finalCorrect,
        feathersFound: params.finalFeathers,
        correctCount: params.finalCorrect,
        answeredCount: params.finalAnswered,
        maxCombo: params.finalMaxCombo,
        overdriveCount: params.finalOverdrive,
        hintUsed: params.finalHintUsed,
        spamFlags: params.finalSpamFlags,
        starsEarned,
        activeSec,
        coinsEarned,
        xpEarned,
        coinBreakdown,
      };
      setFinalResult(result);
      setPhase('FINISHED');
      if (params.victory) playVictoryFanfare();
      else playCoinCollect();
      onComplete(result);
    },
    [deckKey, onComplete]
  );

  const startRun = useCallback(() => {
    const drawn = drawNonRepeatingItems({
      userId: userId || 'guest',
      modeKey: 'cloud_glider',
      deckKey,
      pool: deckPool,
      getId: (item) => item.id,
      count: TOTAL_RINGS,
    });
    const prepared: ShuffledCloudQuestion[] = drawn.items.map((source) => {
      const permuted = permuteThreeOptions(
        source.gates,
        source.correctGate,
        drawn.getLastChoiceSlot(source.id)
      );
      return {
        source,
        options: permuted.options,
        correctIdx: permuted.correctIndex,
      };
    });

    completedRef.current = false;
    startedAtMsRef.current = Date.now();
    questionStartMsRef.current = Date.now();
    recentChoicesRef.current = [];
    recentAnswerMsRef.current = [];

    setQueue(prepared);
    setStepIdx(0);
    setShields(MAX_SHIELD);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setOverdriveCount(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setFeathersFound([]);
    setWindTimerSec(WIND_TIMER_BASE_SEC);
    setHintAvailable(true);
    setEliminatedOptIdx(null);
    setActiveHintText(null);
    setSpamFlags(0);
    setSpamNotice(null);
    setFeedback(null);
    setFinalResult(null);
    setPhase('PLAYING');
    playTrackSwitchClick();
  }, [deckKey, deckPool, userId]);

  const handleUseWindHint = useCallback(() => {
    if (phase !== 'PLAYING' || !currentItem || feedback || !hintAvailable) return;
    const wrongIndices = [0, 1, 2].filter((idx) => idx !== currentItem.correctIdx);
    const chosenWrong = wrongIndices[Math.floor(Math.random() * wrongIndices.length)] ?? wrongIndices[0];
    setHintAvailable(false);
    setEliminatedOptIdx(chosenWrong);
    setActiveHintText(currentItem.source.hintTh);
    playTrackSwitchClick();
  }, [currentItem, feedback, hintAvailable, phase]);

  // Reading lock per question
  useEffect(() => {
    if (phase !== 'PLAYING' || !currentItem || feedback) {
      setReadingLockSec(0);
      return;
    }
    questionStartMsRef.current = Date.now();
    const lockMs = computeReadingLockMs(currentItem.source.prompt, antiGuessingPolicy);
    if (lockMs <= 0) {
      setReadingLockSec(0);
      return;
    }
    const endAt = Date.now() + lockMs;
    setReadingLockSec(Math.ceil(lockMs / 1000));
    const timer = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      setReadingLockSec(rem);
      if (rem <= 0) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [antiGuessingPolicy, currentItem, feedback, phase, stepIdx]);

  const advanceNextStep = useCallback(
    (nextState: {
      shieldsLeft: number;
      nextScore: number;
      nextCorrect: number;
      nextAnswered: number;
      nextMaxCombo: number;
      nextOverdrive: number;
      nextFeathers: string[];
      nextHintUsed: boolean;
      nextSpamFlags: number;
    }) => {
      const isLast = stepIdx + 1 >= queue.length;
      if (nextState.shieldsLeft <= 0 || isLast) {
        finalizeRun({
          victory: nextState.shieldsLeft > 0 && nextState.nextCorrect >= 8,
          finalScore: nextState.nextScore,
          finalCorrect: nextState.nextCorrect,
          finalAnswered: nextState.nextAnswered,
          finalMaxCombo: nextState.nextMaxCombo,
          finalOverdrive: nextState.nextOverdrive,
          finalFeathers: nextState.nextFeathers,
          finalHintUsed: nextState.nextHintUsed,
          finalSpamFlags: nextState.nextSpamFlags,
          finalShields: nextState.shieldsLeft,
        });
        return;
      }
      setStepIdx((i) => i + 1);
      setFeedback(null);
      setEliminatedOptIdx(null);
      setActiveHintText(null);
      setWindTimerSec(Math.max(16, WIND_TIMER_BASE_SEC - Math.floor((stepIdx + 1) / 3)));
    },
    [finalizeRun, queue.length, stepIdx]
  );

  const handleSelectOption = useCallback(
    (pickedIdx: number | null) => {
      if (phase !== 'PLAYING' || !currentItem || feedback) return;
      if (pickedIdx !== null && readingLockSec > 0) return;
      if (pickedIdx !== null && pickedIdx === eliminatedOptIdx) return;

      const elapsedMs = Date.now() - questionStartMsRef.current;
      let nextSpamFlags = spamFlags;
      if (pickedIdx !== null) {
        recentChoicesRef.current = [...recentChoicesRef.current.slice(-5), pickedIdx];
        recentAnswerMsRef.current = [...recentAnswerMsRef.current.slice(-5), elapsedMs];
        const guard = detectGuessPattern({
          recentChoiceIndices: recentChoicesRef.current,
          recentElapsedSec: recentAnswerMsRef.current.map((ms) => ms / 1000),
          policy: antiGuessingPolicy,
        });
        if (guard.triggered) {
          nextSpamFlags += 1;
          setSpamFlags(nextSpamFlags);
          setSpamNotice(guard.messageTh || 'กรุณาอ่านโจทย์ให้ครบก่อนเลือกวงแหวนสายลมนะครับ');
        }
      }

      const isCorrect = pickedIdx !== null && pickedIdx === currentItem.correctIdx;
      const nextAnswered = answeredCount + 1;
      let nextCorrect = correctCount;
      let nextCombo = combo;
      let nextMaxCombo = maxCombo;
      let nextOverdrive = overdriveCount;
      let nextShields = shields;
      let nextScore = score;
      let pointsDelta = 0;
      let nextFeathers = feathersFound;
      let featherUnlocked: string | undefined;

      if (isCorrect) {
        nextCorrect += 1;
        nextCombo += 1;
        nextMaxCombo = Math.max(maxCombo, nextCombo);
        const overdriveActive = nextCombo >= 3;
        if (nextCombo === 3) nextOverdrive += 1;
        const speedBonus = Math.min(40, windTimerSec * 2);
        const rawPts = 105 + speedBonus + nextCombo * 15;
        pointsDelta = overdriveActive ? Math.round(rawPts * 1.4) : rawPts;
        nextScore += pointsDelta;

        if (nextCorrect % 2 === 0) {
          const feather = SKY_FEATHERS[(nextCorrect - 1) % SKY_FEATHERS.length];
          if (!nextFeathers.includes(feather)) {
            nextFeathers = [...nextFeathers, feather];
            featherUnlocked = feather;
          }
        }

        markQuestionCompletedInDeck({
          userId: userId || 'guest',
          modeKey: 'cloud_glider',
          deckKey,
          questionId: currentItem.source.id,
          poolSize: deckPool.length,
          displayedCorrectIndex: currentItem.correctIdx,
        });
        playCorrectChime(Math.min(5, nextCombo));
      } else {
        nextCombo = 0;
        nextShields = Math.max(0, shields - 1);
        playShieldImpact();
        playWrongBuzz();
      }

      setAnsweredCount(nextAnswered);
      setCorrectCount(nextCorrect);
      setCombo(nextCombo);
      setMaxCombo(nextMaxCombo);
      setOverdriveCount(nextOverdrive);
      setShields(nextShields);
      setScore(nextScore);
      setFeathersFound(nextFeathers);
      setFeedback({
        correct: isCorrect,
        pickedIdx,
        explainTh: currentItem.source.explainTh,
        pointsDelta,
        featherUnlocked,
      });

      window.setTimeout(() => {
        advanceNextStep({
          shieldsLeft: nextShields,
          nextScore,
          nextCorrect,
          nextAnswered,
          nextMaxCombo,
          nextOverdrive,
          nextFeathers,
          nextHintUsed: !hintAvailable,
          nextSpamFlags,
        });
      }, isCorrect ? 1250 : 2150);
    },
    [
      advanceNextStep,
      answeredCount,
      antiGuessingPolicy,
      combo,
      correctCount,
      currentItem,
      deckKey,
      deckPool.length,
      eliminatedOptIdx,
      feathersFound,
      feedback,
      hintAvailable,
      maxCombo,
      overdriveCount,
      phase,
      readingLockSec,
      score,
      shields,
      spamFlags,
      userId,
      windTimerSec,
    ]
  );

  // Wind current countdown timer
  useEffect(() => {
    if (phase !== 'PLAYING' || feedback) return;
    const interval = window.setInterval(() => {
      setWindTimerSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(interval);
          handleSelectOption(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [feedback, handleSelectOption, phase]);

  // Keyboard shortcuts (1/2/3 + H + Space)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      if (phase === 'PLAYING' && !feedback) {
        if (e.key === '1') {
          e.preventDefault();
          handleSelectOption(0);
        } else if (e.key === '2') {
          e.preventDefault();
          handleSelectOption(1);
        } else if (e.key === '3') {
          e.preventDefault();
          handleSelectOption(2);
        } else if (e.key.toLowerCase() === 'h') {
          e.preventDefault();
          handleUseWindHint();
        } else if (e.code === 'Space') {
          e.preventDefault();
          setPhase('PAUSED');
        }
      } else if (phase === 'PAUSED' && e.code === 'Space') {
        e.preventDefault();
        setPhase('PLAYING');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [feedback, handleSelectOption, handleUseWindHint, phase]);

  const deckInfo = CLOUD_DECK_META[deckKey];
  const progressPct = Math.min(100, Math.round((correctCount / TOTAL_RINGS) * 100));
  const windEnergyPct = Math.max(5, Math.min(100, Math.round((windTimerSec / WIND_TIMER_BASE_SEC) * 100)));

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            กลับลานเกม
          </button>
          <div>
            <h2 className="text-sm font-bold text-slate-900">เมืองเมฆาพิทักษ์สายฟ้า (Cloud Kingdom Glider)</h2>
            <p className="text-[11px] text-slate-500">{deckInfo.titleTh}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
          <span className="font-semibold text-sky-700">สถิติสูงสุด {bestScore}</span>
          {phase === 'PLAYING' && (
            <button
              type="button"
              onClick={() => setPhase('PAUSED')}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Pause className="h-3.5 w-3.5" />
              พักเกม
            </button>
          )}
          {phase === 'PAUSED' && (
            <button
              type="button"
              onClick={() => setPhase('PLAYING')}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0B3A63]"
            >
              <Play className="h-3.5 w-3.5" />
              บินต่อ
            </button>
          )}
        </div>
      </div>

      {/* READY SCREEN */}
      {phase === 'READY' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-56 w-full bg-slate-900 sm:h-64">
            <img
              src={CLOUD_GLIDER_IMAGE_SRC}
              alt="เมืองเมฆาพิทักษ์สายฟ้า"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/30 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <div className="text-xs font-semibold text-sky-300">{deckInfo.badgeText}</div>
              <h3 className="mt-1 text-xl font-bold sm:text-2xl">{deckInfo.titleTh}</h3>
              <p className="mt-1 text-xs text-slate-200">{deckInfo.subtitleTh}</p>
            </div>
          </div>

          <div className="space-y-4 p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-3 text-xs text-slate-700 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="font-bold text-slate-900">พุ่งผ่านวงแหวนสายลม 12 ด่าน</div>
                <p className="mt-1 text-slate-600">
                  เลือกคำตอบที่ถูกต้องก่อนกระแสลมหมดแรง เพื่อทะยานผ่านเกาะลอยฟ้าสู่ปราสาทเมฆา
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="font-bold text-slate-900">สายลมส่ง x1.4 & สายลมใบ้คำฟรี</div>
                <p className="mt-1 text-slate-600">
                  ตอบถูกติดกัน 3 ข้อเปิดโหมดสายลมส่ง x1.4 พร้อมสกิล "สายลมใบ้คำ" ตัดช้อยส์ผิดฟรี 1 ครั้งต่อรอบ
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="font-bold text-slate-900">รองรับกระดาษทด & คีย์ลัด</div>
                <p className="mt-1 text-slate-600">
                  กดปุ่ม 1, 2, 3 เลือกคำตอบ กด H เพื่อเรียกสายลมใบ้คำ หรือเปิดกระดาษทดคำนวณด้านบนได้ทันที
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <span className="text-xs text-slate-500">
                รางวัลสูงสุดต่อรอบ: +{MAX_CLOUD_COINS} เหรียญ · +{MAX_CLOUD_XP} XP
              </span>
              <button
                type="button"
                onClick={startRun}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63]"
              >
                <Wind className="h-4 w-4" />
                กางปีกออกบินสู่เมืองเมฆา!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY */}
      {(phase === 'PLAYING' || phase === 'PAUSED') && currentItem && (
        <div className="space-y-4">
          {/* HUD & Live 2D Sky-Flight Canvas */}
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
            {/* HUD Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-bold text-sky-300">
                  <Compass className="h-4 w-4" />
                  วงแหวนที่ {stepIdx + 1}/{queue.length} ({distanceMeters} ม.)
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                  <Trophy className="h-3.5 w-3.5" />
                  {score} คะแนน
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    isOverdrive ? 'text-amber-300' : 'text-cyan-300'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  คอมโบ x{combo} {isOverdrive ? '(TAILWIND x1.4!)' : ''}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1" title="เกราะปีกสายฟ้าคงเหลือ">
                  {Array.from({ length: MAX_SHIELD }).map((_, i) => (
                    <Shield
                      key={i}
                      className={`h-4 w-4 ${
                        i < shields ? 'fill-sky-400 text-sky-300' : 'text-slate-700'
                      }`}
                    />
                  ))}
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                    windTimerSec <= 6 ? 'text-red-400' : 'text-sky-200'
                  }`}
                >
                  <Gauge className="h-3.5 w-3.5" />
                  {feedback ? `เวลาข้อนี้หยุดแล้ว เหลือ ${windTimerSec} วิ` : `เวลาข้อนี้เหลือ ${windTimerSec} วิ`}
                </span>
              </div>
            </div>

            {/* 2D Interactive SVG Sky-Flight Stage */}
            <div className="relative h-44 w-full overflow-hidden sm:h-52">
              <img
                src={CLOUD_GLIDER_IMAGE_SRC}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-cover opacity-55"
              />
              <svg
                viewBox="0 0 800 210"
                className="absolute inset-0 h-full w-full"
                aria-label="ความคืบหน้าการร่อนผ่านวงแหวนสายลมเมืองเมฆา"
              >
                <defs>
                  <linearGradient id="skyWindPathGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#38BDF8" />
                    <stop offset="50%" stopColor="#FDE047" />
                    <stop offset="100%" stopColor="#34D399" />
                  </linearGradient>
                  <linearGradient id="windBarGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#0EA5E9" />
                    <stop offset="100%" stopColor="#F59E0B" />
                  </linearGradient>
                </defs>

                {/* Wind energy bar at top */}
                <rect x="20" y="12" width="760" height="6" rx="3" fill="#0F172A" fillOpacity="0.7" />
                <rect
                  x="20"
                  y="12"
                  width={Math.round((windEnergyPct / 100) * 760)}
                  height="6"
                  rx="3"
                  fill={windTimerSec <= 6 ? '#EF4444' : 'url(#windBarGrad)'}
                />

                {/* Curved Sky Flight Path */}
                <polyline
                  fill="none"
                  stroke="url(#skyWindPathGrad)"
                  strokeWidth="3"
                  strokeDasharray="7 5"
                  strokeOpacity="0.8"
                  points={Array.from({ length: TOTAL_RINGS })
                    .map((_, idx) => {
                      const x = 58 + idx * 62;
                      const y = 112 + Math.sin(idx * 0.75) * 34;
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />

                {/* 12 Crystal Sky Wind-Rings */}
                {Array.from({ length: TOTAL_RINGS }).map((_, idx) => {
                  const x = 58 + idx * 62;
                  const y = 112 + Math.sin(idx * 0.75) * 34;
                  const cleared = idx < correctCount;
                  const active = idx === stepIdx;
                  return (
                    <g key={idx}>
                      <ellipse
                        cx={x}
                        cy={y}
                        rx={active ? 16 : 13}
                        ry={active ? 22 : 18}
                        fill={
                          cleared
                            ? '#10B981'
                            : active
                              ? isOverdrive
                                ? '#F59E0B'
                                : '#38BDF8'
                              : '#0F172A'
                        }
                        fillOpacity={cleared ? 0.35 : active ? 0.38 : 0.55}
                        stroke={
                          cleared
                            ? '#34D399'
                            : active
                              ? isOverdrive
                                ? '#FDE047'
                                : '#7DD3FC'
                              : '#94A3B8'
                        }
                        strokeWidth={active ? '3' : '1.8'}
                      />
                      <text
                        x={x}
                        y={y + 3}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="bold"
                        fill="#FFFFFF"
                      >
                        {idx + 1}
                      </text>
                    </g>
                  );
                })}

                {/* Solar Wing-Glider positioned at current wind-ring */}
                {(() => {
                  const clamped = Math.min(TOTAL_RINGS - 1, stepIdx);
                  const px = 58 + clamped * 62;
                  const py = 112 + Math.sin(clamped * 0.75) * 34 - 28;
                  return (
                    <g>
                      {isOverdrive && (
                        <circle
                          cx={px}
                          cy={py}
                          r="22"
                          fill="#FDE047"
                          fillOpacity="0.24"
                          stroke="#FDE047"
                          strokeWidth="1.6"
                        />
                      )}
                      {/* Glider Wings */}
                      <polygon
                        points={`${px - 22},${py + 4} ${px},${py - 10} ${px + 22},${py + 4} ${px},${py + 1}`}
                        fill={isOverdrive ? '#F59E0B' : '#0EA5E9'}
                        stroke="#FFFFFF"
                        strokeWidth="1.6"
                      />
                      {/* Glider Core */}
                      <circle cx={px} cy={py + 3} r="5" fill="#FDE047" stroke="#0F4C81" strokeWidth="1.5" />
                    </g>
                  );
                })()}
              </svg>

              {/* Progress Caption */}
              <div className="absolute bottom-2 right-3 rounded-md bg-slate-950/80 px-2.5 py-1 font-mono text-[11px] text-sky-200 tabular-nums">
                เส้นทางเมฆา {progressPct}% · ขนนก {feathersFound.length} ชิ้น
              </div>
            </div>
          </div>

          {phase === 'PAUSED' ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <Pause className="mx-auto h-10 w-10 text-[#0F4C81]" />
              <h3 className="text-lg font-bold text-slate-900">พักการบินบนก้อนเมฆชั่วคราว</h3>
              <p className="text-xs text-slate-600">
                กระแสลมหยุดนิ่งแล้ว พร้อมเมื่อไหร่กดปุ่มด้านล่างหรือกด Spacebar เพื่อทะยานต่อ
              </p>
              <button
                type="button"
                onClick={() => setPhase('PLAYING')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2 text-sm font-bold text-white hover:bg-[#0B3A63]"
              >
                <Play className="h-4 w-4" />
                ออกบินต่อเลย
              </button>
            </div>
          ) : (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-[#0F4C81]">{currentItem.source.subjectTh}</span>
                  {readingLockSec > 0 && !feedback ? (
                    <span className="font-mono font-semibold text-amber-700 tabular-nums">
                      อ่านโจทย์ให้ครบ ({readingLockSec} วิ)
                    </span>
                  ) : (
                    <span>เลือกวงแหวนสายลมที่ถูกต้อง (กดคีย์ 1, 2 หรือ 3 ได้)</span>
                  )}
                </div>

                {/* 1x Free Wind-Gust Hint Button */}
                <button
                  type="button"
                  disabled={!hintAvailable || Boolean(feedback)}
                  onClick={handleUseWindHint}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                    hintAvailable && !feedback
                      ? 'border-sky-300 bg-sky-50 text-[#0F4C81] hover:bg-sky-100'
                      : 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                  }`}
                >
                  <Wind className="h-3.5 w-3.5" />
                  {hintAvailable ? 'สายลมใบ้คำ (ฟรี 1 ครั้ง · กด H)' : 'ใช้สายลมใบ้คำแล้ว'}
                </button>
              </div>

              <h3 className="text-base font-bold leading-relaxed text-slate-900 sm:text-lg">
                <MathText text={currentItem.source.prompt} />
              </h3>

              {activeHintText && !feedback && (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
                  <span className="font-bold text-[#0F4C81]">สายลมใบ้คำ (ตัดตัวเลือกผิดออก 1 ข้อแล้ว): </span>
                  <MathText text={activeHintText} />
                </div>
              )}

              {spamNotice && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                  {spamNotice}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {currentItem.options.map((opt, idx) => {
                  const isCorrectOpt = idx === currentItem.correctIdx;
                  const isPicked = feedback?.pickedIdx === idx;
                  const isEliminated = eliminatedOptIdx === idx && !feedback;
                  let btnClass =
                    'border-slate-200 bg-white text-slate-900 hover:border-[#0F4C81] hover:bg-sky-50/50';
                  if (isEliminated) {
                    btnClass = 'border-slate-100 bg-slate-50 text-slate-300 line-through';
                  } else if (feedback) {
                    if (isCorrectOpt) {
                      btnClass = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-bold';
                    } else if (isPicked) {
                      btnClass = 'border-red-400 bg-red-50 text-red-900';
                    } else {
                      btnClass = 'border-slate-100 bg-slate-50 text-slate-400';
                    }
                  }
                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={Boolean(feedback) || readingLockSec > 0 || isEliminated}
                      onClick={() => handleSelectOption(idx)}
                      className={`flex min-h-[56px] items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors disabled:cursor-not-allowed ${btnClass}`}
                    >
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/20 font-mono text-xs font-bold">
                        {idx + 1}
                      </span>
                      <span className="leading-snug"><MathText text={opt} /></span>
                    </button>
                  );
                })}
              </div>

              {feedback && (
                <div
                  className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                    feedback.correct
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-red-200 bg-red-50 text-red-950'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      {feedback.correct ? (
                        <>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          พุ่งผ่านวงแหวนสายลมสำเร็จ! (+{feedback.pointsDelta} คะแนน)
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-red-600" />
                          {feedback.pickedIdx === null
                            ? 'หมดเวลากระแสลม! เกราะปีกสายฟ้าลดลง 1 ชั้น'
                            : 'ยังไม่ถูกต้อง! เกราะปีกสายฟ้าลดลง 1 ชั้น'}
                        </>
                      )}
                    </span>
                    {feedback.featherUnlocked && (
                      <span className="inline-flex items-center gap-1 text-sky-800">
                        <Feather className="h-3.5 w-3.5" />
                        รับขนนก: {feedback.featherUnlocked}
                      </span>
                    )}
                  </div>
                  <p className="mt-1"><MathText text={feedback.explainTh} /></p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* FINISHED SUMMARY */}
      {phase === 'FINISHED' && finalResult && (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-center">
          <div className="flex justify-center gap-1.5">
            {([1, 2, 3] as const).map((n) => (
              <Star
                key={n}
                className={`h-8 w-8 ${
                  n <= finalResult.starsEarned
                    ? 'fill-amber-400 text-amber-500'
                    : 'text-slate-200'
                }`}
              />
            ))}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-center gap-1.5 text-xs font-semibold text-sky-700">
              <Cloud className="h-4 w-4" />
              เมืองเมฆาพิทักษ์สายฟ้า
            </div>
            <h3 className="text-xl font-bold text-slate-900">
              {finalResult.victory
                ? 'พิชิตปราสาทเมืองเมฆาสำเร็จแล้ว!'
                : 'จบรอบบินสำรวจ — กางปีกลุยใหม่อีกครั้ง!'}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              ตอบถูก {finalResult.correctCount}/{finalResult.answeredCount} ข้อ · ระยะทางบิน{' '}
              {finalResult.maxDistanceMeters} เมตร · คอมโบสูงสุด x{finalResult.maxCombo}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="text-[11px] text-slate-500">คะแนนรวม</div>
              <div className="mt-1 text-lg font-bold text-slate-900">{finalResult.score}</div>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
              <div className="text-[11px] text-amber-800">เหรียญที่ได้รับ</div>
              <div className="mt-1 text-lg font-bold text-amber-900">+{finalResult.coinsEarned}</div>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
              <div className="text-[11px] text-sky-800">XP ที่ได้รับ</div>
              <div className="mt-1 text-lg font-bold text-[#0F4C81]">+{finalResult.xpEarned}</div>
            </div>
          </div>

          {finalResult.feathersFound.length > 0 && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 text-left text-xs text-sky-950">
              <div className="flex items-center gap-1.5 font-bold">
                <Sparkles className="h-3.5 w-3.5 text-[#0F4C81]" />
                ขนนกสายฟ้าที่สะสมได้รอบนี้ ({finalResult.feathersFound.length} ชิ้น)
              </div>
              <div className="mt-1.5 text-sky-900">
                {finalResult.feathersFound.join(' · ')}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={startRun}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63]"
            >
              <RotateCcw className="h-4 w-4" />
              ออกบินใหม่อีกรอบ
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              กลับไปลานเกม
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
