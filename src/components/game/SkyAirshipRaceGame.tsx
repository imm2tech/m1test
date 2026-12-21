import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CloudLightning,
  Coins,
  Compass,
  Flame,
  Gauge,
  Medal,
  Pause,
  Play,
  Rocket,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Timer,
  Trophy,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { AIRSHIP_RACE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import {
  playCoinCollect,
  playCorrectChime,
  playPowerUpSound,
  playStormHit,
  playTurboBoost,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

export type AirshipDeckKey = 'all' | 'math_sprint' | 'lang_sci';
export type AirshipLeague = 'rookie' | 'pro';

export interface SkyAirshipRaceResult {
  deckKey: AirshipDeckKey;
  deckTitleTh: string;
  league: AirshipLeague;
  rank: 1 | 2 | 3 | 4;
  stars: 1 | 2 | 3;
  raceScore: number;
  distanceMeters: number;
  topSpeedKnots: number;
  nitroUsedCount: number;
  stormsCleared: number;
  totalAttempted: number;
  correctCount: number;
  accuracy: number;
  maxCombo: number;
  victory: boolean;
  activeSec: number;
  pausedSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: CoinBreakdownItem[];
}

interface SkyAirshipRaceGameProps {
  initialDeck: AirshipDeckKey;
  bestAirshipScore: number;
  petName: string;
  studentName?: string;
  onComplete: (result: SkyAirshipRaceResult) => void;
  onExit: () => void;
}

export const AIRSHIP_DECK_META: Array<{
  key: AirshipDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'น่านฟ้ารวม 5 วิชาพิชิต ม.1',
    subtitleTh: 'แข่งเรือเหาะความเร็วสูงด้วยโจทย์คณิต · วิทย์ · อังกฤษ · ไทย · สังคม ครบสนาม',
  },
  {
    key: 'math_sprint',
    titleTh: 'สายฟ้าคณิตคิดเร็ว ป.4–ป.6',
    subtitleTh: 'ซิ่งฝ่าเมฆพายุด้วยโจทย์เศษส่วน ร้อยละ สมการ ห.ร.ม./ค.ร.น. และเรขาคณิต',
  },
  {
    key: 'lang_sci',
    titleTh: 'น่านฟ้าอังกฤษ & วิทย์ตะลุยเมฆ',
    subtitleTh: 'พุ่งทะยานด้วยคำศัพท์-ไวยากรณ์อังกฤษ O-NET และหลักวิทยาศาสตร์ประถม',
  },
];

interface RaceQuestion {
  id: string;
  deck: 'math_sprint' | 'lang_sci' | 'thai_soc';
  subjectTag: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanationTh: string;
}

const RACE_QUESTIONS: RaceQuestion[] = [
  // --- MATH SPRINT (18) ---
  {
    id: 'air-m1',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'ห.ร.ม. ของ 24 และ 36 เท่ากับข้อใด?',
    choices: ['6', '8', '12', '18'],
    correctIndex: 2,
    explanationTh: 'ตัวหารร่วมมากที่สุดของ 24 และ 36 คือ 12 (24 = 12×2, 36 = 12×3)',
  },
  {
    id: 'air-m2',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'ค.ร.น. ของ 6, 8 และ 12 เท่ากับข้อใด?',
    choices: ['12', '24', '36', '48'],
    correctIndex: 1,
    explanationTh: 'พหุคูณร่วมที่น้อยที่สุดที่หารด้วย 6, 8, 12 ลงตัวคือ 24',
  },
  {
    id: 'air-m3',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'ร้อยละ 25 ของ 240 มีค่าเท่ากับข้อใด?',
    choices: ['48', '50', '60', '75'],
    correctIndex: 2,
    explanationTh: '25% คือ 1/4 ดังนั้น 240 ÷ 4 = 60',
  },
  {
    id: 'air-m4',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'ถ้า 3x + 7 = 28 แล้ว x มีค่าเท่ากับเท่าไร?',
    choices: ['5', '6', '7', '9'],
    correctIndex: 2,
    explanationTh: '3x = 28 − 7 = 21 ดังนั้น x = 21 ÷ 3 = 7',
  },
  {
    id: 'air-m5',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'รูปสามเหลี่ยมมีฐานยาว 14 ซม. สูง 9 ซม. จะมีพื้นที่กี่ ตร.ซม.?',
    choices: ['63', '72', '112', '126'],
    correctIndex: 0,
    explanationTh: 'พื้นที่สามเหลี่ยม = 1/2 × ฐาน × สูง = 1/2 × 14 × 9 = 63 ตร.ซม.',
  },
  {
    id: 'air-m6',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: '3/4 + 5/8 มีค่าเท่ากับข้อใด?',
    choices: ['8/12', '11/8', '13/8', '7/8'],
    correctIndex: 1,
    explanationTh: 'แปลง 3/4 = 6/8 แล้วบวก 5/8 จะได้ 11/8 (หรือ 1 เศษ 3/8)',
  },
  {
    id: 'air-m7',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'สินค้าราคาป้าย 500 บาท ลดราคา 20% ต้องจ่ายเงินกี่บาท?',
    choices: ['350 บาท', '380 บาท', '400 บาท', '420 บาท'],
    correctIndex: 2,
    explanationTh: 'ลด 20% ของ 500 คือ 100 บาท เหลือจ่าย 500 − 100 = 400 บาท',
  },
  {
    id: 'air-m8',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'รูปวงกลมรัศมี 7 ซม. มีเส้นรอบวงยาวประมาณกี่ ซม.? (π ≈ 22/7)',
    choices: ['22 ซม.', '44 ซม.', '88 ซม.', '154 ซม.'],
    correctIndex: 1,
    explanationTh: 'เส้นรอบวง = 2πr = 2 × (22/7) × 7 = 44 ซม.',
  },
  {
    id: 'air-m9',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'แบบรูปจำนวน 3, 7, 13, 21, 31, ... จำนวนถัดไปคือข้อใด?',
    choices: ['41', '42', '43', '45'],
    correctIndex: 2,
    explanationTh: 'ผลต่างเพิ่มขึ้นทีละ 2 (+4, +6, +8, +10) ต่อไป +12 → 31 + 12 = 43',
  },
  {
    id: 'air-m10',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'อัตราส่วนอายุพี่ต่อน้องเป็น 5 : 3 ถ้าน้องอายุ 12 ปี พี่อายุเท่าไร?',
    choices: ['15 ปี', '18 ปี', '20 ปี', '24 ปี'],
    correctIndex: 2,
    explanationTh: '3 ส่วน = 12 ปี → 1 ส่วน = 4 ปี ดังนั้นพี่ 5 ส่วน = 20 ปี',
  },
  {
    id: 'air-m11',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'กล่องทรงสี่เหลี่ยมมุมฉาก กว้าง 5 ซม. ยาว 8 ซม. สูง 4 ซม. มีปริมาตรกี่ ลบ.ซม.?',
    choices: ['120', '140', '160', '180'],
    correctIndex: 2,
    explanationTh: 'ปริมาตร = กว้าง × ยาว × สูง = 5 × 8 × 4 = 160 ลบ.ซม.',
  },
  {
    id: 'air-m12',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'ผลลัพธ์ของ 2.4 × 1.5 เท่ากับข้อใด?',
    choices: ['3.2', '3.6', '3.9', '4.2'],
    correctIndex: 1,
    explanationTh: '24 × 15 = 360 ใส่ทศนิยม 2 ตำแหน่งได้ 3.60 = 3.6',
  },
  {
    id: 'air-m13',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'ค่าเฉลี่ยของคะแนน 12, 16, 18 และ 22 คือข้อใด?',
    choices: ['16', '17', '18', '19'],
    correctIndex: 1,
    explanationTh: 'ผลรวม = 12 + 16 + 18 + 22 = 68 แล้วหารด้วย 4 เท่ากับ 17',
  },
  {
    id: 'air-m14',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'มุมตรงมีขนาดกี่องศา?',
    choices: ['90°', '120°', '180°', '360°'],
    correctIndex: 2,
    explanationTh: 'มุมตรง (เส้นตรง) มีขนาดเท่ากับ 180 องศาเสมอ',
  },
  {
    id: 'air-m15',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'จำนวนเฉพาะที่อยู่ระหว่าง 20 กับ 30 มีกี่จำนวน?',
    choices: ['1 จำนวน', '2 จำนวน', '3 จำนวน', '4 จำนวน'],
    correctIndex: 1,
    explanationTh: 'มี 2 จำนวน คือ 23 และ 29 (21, 27 หารด้วย 3 ลงตัว และ 25 หารด้วย 5 ลงตัว)',
  },
  {
    id: 'air-m16',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: '2 ชั่วโมง 45 นาที คิดเป็นกี่นาที?',
    choices: ['145 นาที', '155 นาที', '165 นาที', '175 นาที'],
    correctIndex: 2,
    explanationTh: '2 ชั่วโมง = 120 นาที บวกอีก 45 นาที รวมเป็น 165 นาที',
  },
  {
    id: 'air-m17',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: 'รูปสี่เหลี่ยมจัตุรัสมีเส้นรอบรูปยาว 36 ซม. จะมีพื้นที่กี่ ตร.ซม.?',
    choices: ['64', '72', '81', '144'],
    correctIndex: 2,
    explanationTh: 'ความยาวด้านละ 36 ÷ 4 = 9 ซม. ดังนั้นพื้นที่ = 9 × 9 = 81 ตร.ซม.',
  },
  {
    id: 'air-m18',
    deck: 'math_sprint',
    subjectTag: 'คณิต',
    prompt: '5/6 ของ 42 มีค่าเท่ากับข้อใด?',
    choices: ['30', '32', '35', '36'],
    correctIndex: 2,
    explanationTh: '(42 ÷ 6) × 5 = 7 × 5 = 35',
  },

  // --- ENGLISH & SCIENCE (18) ---
  {
    id: 'air-ls1',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'She ___ to school by bus every morning.',
    choices: ['go', 'goes', 'going', 'went'],
    correctIndex: 1,
    explanationTh: 'Present Simple กับประธานเอกพจน์ (She) และคำบอกความถี่ every morning ต้องเติม -es เป็น goes',
  },
  {
    id: 'air-ls2',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'A: "Thank you very much for helping me."  B: "___"',
    choices: ['You are welcome.', 'See you later.', 'Good luck!', 'I am fine.'],
    correctIndex: 0,
    explanationTh: 'เมื่อมีคนกล่าวขอบคุณ คำตอบรับสุภาพมาตรฐานคือ "You are welcome."',
  },
  {
    id: 'air-ls3',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'My backpack is ___ than yours.',
    choices: ['heavy', 'heavier', 'heaviest', 'more heavy'],
    correctIndex: 1,
    explanationTh: 'การเปรียบเทียบขั้นกว่า (than) ของคำลงท้าย -y เปลี่ยน y เป็น i แล้วเติม -er → heavier',
  },
  {
    id: 'air-ls4',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'We ___ a science museum yesterday.',
    choices: ['visit', 'visits', 'visited', 'visiting'],
    correctIndex: 2,
    explanationTh: 'มีคำบอกอดีต yesterday จึงใช้ Past Simple รูปกริยาช่อง 2 คือ visited',
  },
  {
    id: 'air-ls5',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'Which word means "ห้องสมุด"?',
    choices: ['Laboratory', 'Library', 'Cafeteria', 'Auditorium'],
    correctIndex: 1,
    explanationTh: 'Library = ห้องสมุด (Laboratory = ห้องทดลอง, Cafeteria = โรงอาหาร)',
  },
  {
    id: 'air-ls6',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'How ___ water do you drink each day?',
    choices: ['many', 'much', 'few', 'several'],
    correctIndex: 1,
    explanationTh: 'water เป็นคำนามนับไม่ได้ (Uncountable Noun) จึงใช้คู่กับ How much',
  },
  {
    id: 'air-ls7',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'Look! The airships ___ across the golden clouds right now.',
    choices: ['fly', 'flew', 'are flying', 'have flown'],
    correctIndex: 2,
    explanationTh: 'มีคำว่า Look! และ right now แสดงเหตุการณ์กำลังเกิด ใช้ Present Continuous → are flying',
  },
  {
    id: 'air-ls8',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'If you want to cross the street safely, look for a ___.',
    choices: ['zebra crossing', 'traffic jam', 'bus ticket', 'parking lot'],
    correctIndex: 0,
    explanationTh: 'zebra crossing หมายถึง ทางม้าลาย สำหรับข้ามถนนอย่างปลอดภัย',
  },
  {
    id: 'air-ls9',
    deck: 'lang_sci',
    subjectTag: 'อังกฤษ',
    prompt: 'Choose the correct opposite of "ancient".',
    choices: ['old', 'modern', 'famous', 'quiet'],
    correctIndex: 1,
    explanationTh: 'ancient แปลว่า โบราณ คำตรงข้ามคือ modern (ทันสมัย)',
  },
  {
    id: 'air-ls10',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'พืชสร้างอาหารด้วยกระบวนการสังเคราะห์ด้วยแสงโดยใช้แก๊สใดเป็นวัตถุดิบ?',
    choices: ['ออกซิเจน', 'ไนโตรเจน', 'คาร์บอนไดออกไซด์', 'ไฮโดรเจน'],
    correctIndex: 2,
    explanationTh: 'พืชใช้แก๊สคาร์บอนไดออกไซด์และน้ำ ร่วมกับแสงและคลอโรฟิลล์ เพื่อสร้างน้ำตาลและปล่อยออกซิเจน',
  },
  {
    id: 'air-ls11',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'วัสดุใดต่อไปนี้เป็น “ตัวนำไฟฟ้า” ที่ดีที่สุด?',
    choices: ['ยางลบ', 'ลวดทองแดง', 'ไม้แห้ง', 'หลอดพลาสติก'],
    correctIndex: 1,
    explanationTh: 'โลหะอย่างลวดทองแดงยอมให้กระแสไฟฟ้าไหลผ่านได้ดี ส่วนยาง ไม้แห้ง พลาสติก เป็นฉนวนไฟฟ้า',
  },
  {
    id: 'air-ls12',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'หากต้องการแยกผงตะไบเหล็กออกจากทราย ควรใช้วิธีใดสะดวกที่สุด?',
    choices: ['การกรอง', 'การระเหยแห้ง', 'การใช้แม่เหล็กดูด', 'การตกตะกอน'],
    correctIndex: 2,
    explanationTh: 'ผงตะไบเหล็กเป็นสารแม่เหล็กจึงใช้แม่เหล็กดูดแยกออกจากทรายได้ทันที',
  },
  {
    id: 'air-ls13',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'การต่อหลอดไฟฟ้าแบบใดที่เมื่อหลอดหนึ่งดับ หลอดอื่นยังคงสว่างอยู่?',
    choices: ['แบบอนุกรม', 'แบบขนาน', 'แบบเปิดวงจร', 'แบบลัดวงจร'],
    correctIndex: 1,
    explanationTh: 'วงจรแบบขนานมีทางเดินกระแสไฟฟ้าแยกกัน หลอดหนึ่งขาดอีกหลอดจึงยังสว่างตามปกติ',
  },
  {
    id: 'air-ls14',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'ดาวเคราะห์ดวงใดในระบบสุริยะที่อยู่ใกล้ดวงอาทิตย์มากที่สุด?',
    choices: ['ดาวศุกร์', 'ดาวพุธ', 'ดาวอังคาร', 'โลก'],
    correctIndex: 1,
    explanationTh: 'ลำดับจากใกล้ดวงอาทิตย์: พุธ → ศุกร์ → โลก → อังคาร',
  },
  {
    id: 'air-ls15',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'อวัยวะใดในระบบย่อยอาหารที่ทำหน้าที่ดูดซึมสารอาหารมากที่สุด?',
    choices: ['หลอดอาหาร', 'กระเพาะอาหาร', 'ลำไส้เล็ก', 'ลำไส้ใหญ่'],
    correctIndex: 2,
    explanationTh: 'ลำไส้เล็กย่อยสารอาหารครบทุกหมู่และมีวิลลัสช่วยดูดซึมสารอาหารเข้าสู่กระแสเลือดมากที่สุด',
  },
  {
    id: 'air-ls16',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'ปรากฏการณ์สุริยุปราคาเกิดขึ้นเมื่อตำแหน่งของวัตถุท้องฟ้าเรียงตัวอย่างไร?',
    choices: [
      'ดวงอาทิตย์ - โลก - ดวงจันทร์',
      'ดวงอาทิตย์ - ดวงจันทร์ - โลก',
      'โลก - ดวงอาทิตย์ - ดวงจันทร์',
      'ดวงจันทร์ - ดวงอาทิตย์ - โลก',
    ],
    correctIndex: 1,
    explanationTh: 'สุริยุปราคาเกิดเมื่อดวงจันทร์โคจรมาอยู่ระหว่างดวงอาทิตย์กับโลก เงาของดวงจันทร์จึงทอดลงบนโลก',
  },
  {
    id: 'air-ls17',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'การเปลี่ยนสถานะจาก “แก๊ส” กลายเป็น “ของเหลว” เรียกว่าอะไร?',
    choices: ['การหลอมเหลว', 'การระเหิด', 'การควบแน่น', 'การแข็งตัว'],
    correctIndex: 2,
    explanationTh: 'ไอน้ำ (แก๊ส) เมื่อเย็นตัวลงกลายเป็นหยดน้ำ (ของเหลว) เรียกว่า การควบแน่น',
  },
  {
    id: 'air-ls18',
    deck: 'lang_sci',
    subjectTag: 'วิทย์',
    prompt: 'สารอาหารหมู่ใดให้พลังงานสูงและช่วยสร้างความอบอุ่นแก่ร่างกาย?',
    choices: ['วิตามิน', 'เกลือแร่', 'ไขมัน', 'น้ำ'],
    correctIndex: 2,
    explanationTh: 'ไขมันให้พลังงานสูงถึง 9 กิโลแคลอรีต่อกรัม และช่วยสะสมความอบอุ่นใต้ผิวหนัง',
  },

  // --- THAI & SOCIAL (10 for All-Subjects Mix) ---
  {
    id: 'air-ts1',
    deck: 'thai_soc',
    subjectTag: 'ภาษาไทย',
    prompt: 'สำนวน “น้ำขึ้นให้รีบตัก” มีความหมายตรงกับข้อใด?',
    choices: [
      'รู้จักประหยัดน้ำในหน้าแล้ง',
      'เมื่อมีโอกาสดีควรรีบลงมือทำ',
      'ทำงานหนักจนเกินกำลังตนเอง',
      'รอให้ผู้อื่นช่วยเหลือเสมอ',
    ],
    correctIndex: 1,
    explanationTh: '“น้ำขึ้นให้รีบตัก” สอนว่าเมื่อจังหวะและโอกาสดีมาถึงควรรีบคว้าไว้',
  },
  {
    id: 'air-ts2',
    deck: 'thai_soc',
    subjectTag: 'ภาษาไทย',
    prompt: 'คำในข้อใดสะกดถูกต้องทั้งหมด?',
    choices: ['อนุญาต, สังเกต', 'อนุญาติ, สังเกต', 'อนุญาต, สังเกตุ', 'อนุญาติ, สังเกตุ'],
    correctIndex: 0,
    explanationTh: 'คำที่ถูกต้องตามพจนานุกรมคือ “อนุญาต” (ไม่มีสระอิ) และ “สังเกต” (ไม่มีสระอุ)',
  },
  {
    id: 'air-ts3',
    deck: 'thai_soc',
    subjectTag: 'ภาษาไทย',
    prompt: 'คำใดต่อไปนี้เป็น “คำควบกล้ำแท้”?',
    choices: ['จริงใจ', 'สร้างสรรค์', 'ครอบครัว', 'ทรายทอง'],
    correctIndex: 2,
    explanationTh: 'ครอบครัว ออกเสียง ค+ร พร้อมกันทั้ง 2 พยางค์ ส่วน จริง สร้าง ทราย เป็นคำควบไม่แท้',
  },
  {
    id: 'air-ts4',
    deck: 'thai_soc',
    subjectTag: 'ภาษาไทย',
    prompt: 'ประโยค “น้องอ่านหนังสืออย่างตั้งใจ” คำว่า “อย่างตั้งใจ” ทำหน้าที่เป็นคำชนิดใด?',
    choices: ['คำนาม', 'คำสรรพนาม', 'คำวิเศษณ์', 'คำสันธาน'],
    correctIndex: 2,
    explanationTh: '“อย่างตั้งใจ” ขยายกริยา “อ่าน” จึงเป็นคำวิเศษณ์บอกอาการ',
  },
  {
    id: 'air-ts5',
    deck: 'thai_soc',
    subjectTag: 'ภาษาไทย',
    prompt: 'คำราชาศัพท์ของคำว่า “นอน” สำหรับพระมหากษัตริย์คือข้อใด?',
    choices: ['เสวย', 'บรรทม', 'ประชวร', 'เสด็จพระราชดำเนิน'],
    correctIndex: 1,
    explanationTh: 'บรรทม หมายถึง นอน (เสวย = กิน, ประชวร = ป่วย)',
  },
  {
    id: 'air-ts6',
    deck: 'thai_soc',
    subjectTag: 'สังคม',
    prompt: 'อาณาจักรสุโขทัยมีพ่อขุนรามคำแหงมหาราชทรงประดิษฐ์สิ่งสำคัญใดในปี พ.ศ. 1826?',
    choices: ['ลายสือไทย', 'กฎหมายตราสามดวง', 'แผนที่เดินเรือ', 'เหรียญกษาปณ์'],
    correctIndex: 0,
    explanationTh: 'พ่อขุนรามคำแหงมหาราชทรงประดิษฐ์อักษรไทยหรือ “ลายสือไทย” เมื่อ พ.ศ. 1826',
  },
  {
    id: 'air-ts7',
    deck: 'thai_soc',
    subjectTag: 'สังคม',
    prompt: 'แม่น้ำสายหลักที่เกิดจากการรวมตัวของแม่น้ำปิง วัง ยม และน่าน ที่จังหวัดนครสวรรค์คือแม่น้ำใด?',
    choices: ['แม่น้ำโขง', 'แม่น้ำเจ้าพระยา', 'แม่น้ำมูล', 'แม่น้ำตาปี'],
    correctIndex: 1,
    explanationTh: 'แม่น้ำปิง วัง ยม น่าน ไหลมาบรรจบกันที่ปากน้ำโพ จ.นครสวรรค์ เกิดเป็นแม่น้ำเจ้าพระยา',
  },
  {
    id: 'air-ts8',
    deck: 'thai_soc',
    subjectTag: 'สังคม',
    prompt: 'หลักปรัชญาของเศรษฐกิจพอเพียงประกอบด้วย 3 ห่วงใดบ้าง?',
    choices: [
      'ขยัน อดทน ประหยัด',
      'พอประมาณ มีเหตุผล มีภูมิคุ้มกัน',
      'ซื่อสัตย์ วินัย สามัคคี',
      'ความรู้ คู่คุณธรรม กตัญญู',
    ],
    correctIndex: 1,
    explanationTh: '3 ห่วงของเศรษฐกิจพอเพียงคือ พอประมาณ มีเหตุผล และมีภูมิคุ้มกันในตัวที่ดี ภายใต้ 2 เงื่อนไขคือ ความรู้และคุณธรรม',
  },
  {
    id: 'air-ts9',
    deck: 'thai_soc',
    subjectTag: 'สังคม',
    prompt: 'ภูมิภาคใดของประเทศไทยมีอาณาเขตติดทะเลทั้งฝั่งอ่าวไทยและฝั่งทะเลอันดามัน?',
    choices: ['ภาคเหนือ', 'ภาคตะวันออกเฉียงเหนือ', 'ภาคกลาง', 'ภาคใต้'],
    correctIndex: 3,
    explanationTh: 'ภาคใต้เป็นคาบสมุทรที่มีชายฝั่งตะวันออกติดอ่าวไทยและชายฝั่งตะวันตกติดทะเลอันดามัน',
  },
  {
    id: 'air-ts10',
    deck: 'thai_soc',
    subjectTag: 'สังคม',
    prompt: 'สิทธิและหน้าที่สำคัญของนักเรียนในโรงเรียนตามวิถีประชาธิปไตยคือข้อใด?',
    choices: [
      'เคารพกติกาส่วนรวมและรับฟังเสียงข้างมากอย่างมีเหตุผล',
      'ตัดสินใจทุกอย่างตามใจตนเองโดยไม่ถามเพื่อน',
      'หลีกเลี่ยงการออกเสียงเลือกตั้งประธานนักเรียน',
      'ไม่ยอมรับความคิดเห็นที่แตกต่างจากกลุ่มของตน',
    ],
    correctIndex: 0,
    explanationTh: 'ประชาธิปไตยยึดหลักเคารพกติกา รับฟังความเห็นที่แตกต่าง และร่วมมือกันอย่างมีเหตุผล',
  },
];

interface RivalShipConfig {
  id: string;
  nameTh: string;
  hullColor: string;
  accentColor: string;
  baseSpeed: number;
  burstFreq: number;
}

const RIVAL_SHIPS: RivalShipConfig[] = [
  {
    id: 'rival-math',
    nameTh: 'กัปตันคณิต',
    hullColor: '#0284C7',
    accentColor: '#7DD3FC',
    baseSpeed: 13.8,
    burstFreq: 0.24,
  },
  {
    id: 'rival-sci',
    nameTh: 'ดร.สายฟ้าวิทย์',
    hullColor: '#059669',
    accentColor: '#6EE7B7',
    baseSpeed: 13.1,
    burstFreq: 0.31,
  },
  {
    id: 'rival-lang',
    nameTh: 'อัศวินอักษร',
    hullColor: '#7C3AED',
    accentColor: '#C4B5FD',
    baseSpeed: 12.5,
    burstFreq: 0.19,
  },
];

const FINISH_DISTANCE = 1000;
const STORM_CHECKPOINTS = [340, 680];

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Custom SVG Airship Sprite with flame jet, spinning propeller, and optional shield aura. */
const AirshipSvg: React.FC<{
  hullColor: string;
  accentColor: string;
  isPlayer?: boolean;
  turboActive?: boolean;
  nitroActive?: boolean;
  turbulenceActive?: boolean;
  shieldActive?: boolean;
}> = ({
  hullColor,
  accentColor,
  isPlayer = false,
  turboActive = false,
  nitroActive = false,
  turbulenceActive = false,
  shieldActive = false,
}) => (
  <svg
    viewBox="0 0 92 48"
    className={`h-9 w-[72px] sm:h-11 sm:w-[88px] overflow-visible transition-transform duration-150 ${
      turbulenceActive ? '-rotate-6 scale-95' : nitroActive ? 'scale-110' : turboActive ? 'scale-105' : ''
    }`}
    aria-hidden="true"
  >
    {/* Flame Exhaust Jet */}
    {(turboActive || nitroActive) && (
      <g>
        <path
          d={nitroActive ? 'M 14 26 L -14 21 L -5 26 L -18 31 L 14 31 Z' : 'M 14 26 L -4 23 L 1 27 L -6 31 L 14 31 Z'}
          fill={nitroActive ? '#38BDF8' : '#F59E0B'}
          opacity="0.92"
        />
        <path
          d={nitroActive ? 'M 14 27 L -4 25 L 14 30 Z' : 'M 14 27 L 3 26 L 14 30 Z'}
          fill="#FEF08A"
        />
      </g>
    )}
    {/* Rear Tail Fin */}
    <path d="M 18 14 L 10 6 L 26 12 Z" fill={accentColor} stroke="#0F172A" strokeWidth="1.5" />
    <path d="M 18 28 L 10 35 L 26 30 Z" fill={accentColor} stroke="#0F172A" strokeWidth="1.5" />
    {/* Balloon Envelope */}
    <ellipse cx="48" cy="18" rx="30" ry="13" fill={hullColor} stroke="#0F172A" strokeWidth="1.8" />
    <path
      d="M 22 18 Q 48 11 74 18"
      fill="none"
      stroke={accentColor}
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    {/* Balloon Shine */}
    <ellipse cx="44" cy="11" rx="14" ry="3.2" fill="#FFFFFF" opacity="0.32" />
    {/* Nose Cone */}
    <path d="M 76 15 L 85 18 L 76 21 Z" fill="#FBBF24" stroke="#0F172A" strokeWidth="1.2" />
    {/* Rigging Lines */}
    <line x1="36" y1="30" x2="39" y2="35" stroke="#334155" strokeWidth="1.4" />
    <line x1="58" y1="30" x2="55" y2="35" stroke="#334155" strokeWidth="1.4" />
    {/* Gondola Cabin */}
    <path
      d="M 33 34 L 63 34 L 59 42 L 37 42 Z"
      fill={isPlayer ? '#F59E0B' : '#334155'}
      stroke="#0F172A"
      strokeWidth="1.6"
    />
    {/* Portholes */}
    <circle cx="43" cy="38" r="2.1" fill="#FEF3C7" />
    <circle cx="52" cy="38" r="2.1" fill="#FEF3C7" />
    {/* Brass Propeller */}
    <rect x="27" y="34" width="4" height="8" rx="1.5" fill="#F59E0B" stroke="#0F172A" strokeWidth="1" />
    {/* Protective Shield Aura (Player) */}
    {isPlayer && shieldActive && (
      <ellipse
        cx="50"
        cy="25"
        rx="38"
        ry="21"
        fill="none"
        stroke="#38BDF8"
        strokeWidth="1.8"
        strokeDasharray="5 3"
        opacity="0.7"
      />
    )}
  </svg>
);

type GamePhase = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'ROUND_SUMMARY';

export const SkyAirshipRaceGame: React.FC<SkyAirshipRaceGameProps> = ({
  initialDeck,
  bestAirshipScore,
  petName,
  studentName = 'กัปตันน้อย',
  onComplete,
  onExit,
}) => {
  const [phase, setPhase] = useState<GamePhase>('TITLE_MENU');
  const [deckKey, setDeckKey] = useState<AirshipDeckKey>(initialDeck);
  const [league, setLeague] = useState<AirshipLeague>('rookie');
  const [bannerFailed, setBannerFailed] = useState(false);

  // Live Race State
  const [playerDist, setPlayerDist] = useState(0);
  const [rivalDists, setRivalDists] = useState<[number, number, number]>([0, 0, 0]);
  const [playerSpeed, setPlayerSpeed] = useState(14);
  const [topSpeedKnots, setTopSpeedKnots] = useState(42);
  const [nitroCharge, setNitroCharge] = useState(0);
  const [nitroActiveMs, setNitroActiveMs] = useState(0);
  const [turboActiveMs, setTurboActiveMs] = useState(0);
  const [turbulenceMs, setTurbulenceMs] = useState(0);
  const [shields, setShields] = useState(3);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [nitroUsedCount, setNitroUsedCount] = useState(0);
  const [stormsCleared, setStormsCleared] = useState(0);

  // Storm Gate Event State
  const [activeStorm, setActiveStorm] = useState<{ checkpoint: number; remainingMs: number } | null>(null);
  const triggeredStormsRef = useRef<Set<number>>(new Set());

  // Question & Feedback State
  const [questionPool, setQuestionPool] = useState<RaceQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [questionShownAt, setQuestionShownAt] = useState<number>(() => Date.now());
  const [feedback, setFeedback] = useState<{
    selectedIdx: number;
    isCorrect: boolean;
    speedCrit: boolean;
    deltaMeters: number;
    explanationTh: string;
  } | null>(null);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);

  // Timing & Completion Guard
  const [elapsedMs, setElapsedMs] = useState(0);
  const pausedMsRef = useRef(0);
  const pauseStartedAtRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const pendingTimeoutRef = useRef<number | null>(null);
  const [finalResult, setFinalResult] = useState<SkyAirshipRaceResult | null>(null);
  const [cloudOffset, setCloudOffset] = useState(0);

  useEffect(() => {
    return () => {
      if (pendingTimeoutRef.current !== null) {
        window.clearTimeout(pendingTimeoutRef.current);
        pendingTimeoutRef.current = null;
      }
    };
  }, []);

  // Refs synced for smooth 50ms simulation loop
  const playerDistRef = useRef(0);
  const rivalDistsRef = useRef<[number, number, number]>([0, 0, 0]);
  const turboMsRef = useRef(0);
  const nitroMsRef = useRef(0);
  const turbulenceMsRef = useRef(0);
  const shieldsRef = useRef(3);
  const activeStormRef = useRef<{ checkpoint: number; remainingMs: number } | null>(null);
  const statsRef = useRef({
    totalAttempted: 0,
    correctCount: 0,
    maxCombo: 0,
    topSpeedKnots: 42,
    nitroUsedCount: 0,
    stormsCleared: 0,
    elapsedMs: 0,
  });

  const activeDeckMeta = useMemo(
    () => AIRSHIP_DECK_META.find((d) => d.key === deckKey) ?? AIRSHIP_DECK_META[0],
    [deckKey]
  );

  const buildDeckQuestions = useCallback((key: AirshipDeckKey): RaceQuestion[] => {
    if (key === 'math_sprint') {
      return shuffleArray(RACE_QUESTIONS.filter((q) => q.deck === 'math_sprint'));
    }
    if (key === 'lang_sci') {
      return shuffleArray(RACE_QUESTIONS.filter((q) => q.deck === 'lang_sci'));
    }
    return shuffleArray(RACE_QUESTIONS);
  }, []);

  const currentQuestion = useMemo(() => {
    if (questionPool.length === 0) return RACE_QUESTIONS[0];
    return questionPool[qIndex % questionPool.length];
  }, [questionPool, qIndex]);

  // Compute live rank (1–4)
  const liveRank = useMemo<1 | 2 | 3 | 4>(() => {
    let ahead = 0;
    for (const d of rivalDists) {
      if (d > playerDist) ahead += 1;
    }
    return (ahead + 1) as 1 | 2 | 3 | 4;
  }, [playerDist, rivalDists]);

  const finishRace = useCallback(
    (finalPlayerDist: number, finalRivals: [number, number, number]) => {
      if (completedRef.current) return;
      completedRef.current = true;

      let ahead = 0;
      for (const d of finalRivals) {
        if (d > finalPlayerDist) ahead += 1;
      }
      const rank = (ahead + 1) as 1 | 2 | 3 | 4;
      const st = statsRef.current;
      const accuracy =
        st.totalAttempted > 0 ? Math.round((st.correctCount / st.totalAttempted) * 100) : 0;
      const activeSec = Math.max(5, Math.round(st.elapsedMs / 1000));
      const pausedSec = Math.round(pausedMsRef.current / 1000);
      const victory = rank === 1;
      const stars: 1 | 2 | 3 =
        rank === 1 && accuracy >= 75 ? 3 : rank <= 2 && accuracy >= 60 ? 2 : 1;

      // Score formula: rank bonus + accuracy + combo + storms + nitro
      const rankScore = rank === 1 ? 300 : rank === 2 ? 210 : rank === 3 ? 140 : 80;
      const raceScore = Math.max(
        0,
        rankScore +
          st.correctCount * 22 +
          st.maxCombo * 15 +
          st.stormsCleared * 35 +
          st.nitroUsedCount * 25 +
          (league === 'pro' ? 60 : 0)
      );

      // Honest anti-farm reward breakdown (requires >= 4 attempted questions for full podium coins)
      const coinBreakdown: CoinBreakdownItem[] = [];
      const answerCoins = Math.min(40, st.correctCount * 4);
      if (answerCoins > 0) {
        coinBreakdown.push({
          label: `ตอบถูก ${st.correctCount} ข้อ (ข้อละ 4 เหรียญ)`,
          coins: answerCoins,
        });
      }
      if (st.totalAttempted >= 4) {
        const podiumCoins = rank === 1 ? 30 : rank === 2 ? 18 : rank === 3 ? 10 : 5;
        coinBreakdown.push({
          label: `รางวัลอันดับ ${rank} สนามเรือเหาะพิชิตฟ้า`,
          coins: podiumCoins,
        });
        if (st.stormsCleared > 0) {
          coinBreakdown.push({
            label: `ฝ่าเมฆพายุสำเร็จ ${st.stormsCleared} ด่าน`,
            coins: st.stormsCleared * 6,
          });
        }
        if (league === 'pro' && rank <= 2) {
          coinBreakdown.push({
            label: 'โบนัสลีกกัปตันสายฟ้า (Pro)',
            coins: 12,
          });
        }
      }

      const rawCoins = coinBreakdown.reduce((acc, b) => acc + b.coins, 0);
      const coinsEarned = Math.min(95, rawCoins);
      const xpEarned = Math.min(
        145,
        Math.max(10, st.correctCount * 10 + (rank === 1 ? 45 : rank === 2 ? 28 : 15))
      );

      if (rank <= 2) {
        playVictoryFanfare();
      } else {
        playCoinCollect();
      }

      const result: SkyAirshipRaceResult = {
        deckKey,
        deckTitleTh: activeDeckMeta.titleTh,
        league,
        rank,
        stars,
        raceScore,
        distanceMeters: Math.min(FINISH_DISTANCE, Math.round(finalPlayerDist)),
        topSpeedKnots: st.topSpeedKnots,
        nitroUsedCount: st.nitroUsedCount,
        stormsCleared: st.stormsCleared,
        totalAttempted: st.totalAttempted,
        correctCount: st.correctCount,
        accuracy,
        maxCombo: st.maxCombo,
        victory,
        activeSec,
        pausedSec,
        coinsEarned,
        xpEarned,
        coinBreakdown,
      };

      setFinalResult(result);
      setPhase('ROUND_SUMMARY');
      onComplete(result);
    },
    [activeDeckMeta.titleTh, deckKey, league, onComplete]
  );

  const startRace = useCallback(
    (selectedDeck: AirshipDeckKey = deckKey, selectedLeague: AirshipLeague = league) => {
      setDeckKey(selectedDeck);
      setLeague(selectedLeague);
      const pool = buildDeckQuestions(selectedDeck);
      setQuestionPool(pool);
      setQIndex(0);
      setQuestionShownAt(Date.now());
      setFeedback(null);

      playerDistRef.current = 0;
      rivalDistsRef.current = [0, 0, 0];
      turboMsRef.current = 0;
      nitroMsRef.current = 0;
      turbulenceMsRef.current = 0;
      shieldsRef.current = 3;
      activeStormRef.current = null;
      triggeredStormsRef.current = new Set();
      pausedMsRef.current = 0;
      pauseStartedAtRef.current = null;
      completedRef.current = false;
      statsRef.current = {
        totalAttempted: 0,
        correctCount: 0,
        maxCombo: 0,
        topSpeedKnots: 42,
        nitroUsedCount: 0,
        stormsCleared: 0,
        elapsedMs: 0,
      };

      setPlayerDist(0);
      setRivalDists([0, 0, 0]);
      setPlayerSpeed(14);
      setTopSpeedKnots(42);
      setNitroCharge(0);
      setNitroActiveMs(0);
      setTurboActiveMs(0);
      setTurbulenceMs(0);
      setShields(3);
      setCombo(0);
      setMaxCombo(0);
      setNitroUsedCount(0);
      setStormsCleared(0);
      setActiveStorm(null);
      setTotalAttempted(0);
      setCorrectCount(0);
      setElapsedMs(0);
      setFinalResult(null);

      playPowerUpSound();
      setPhase('PLAYING');
    },
    [buildDeckQuestions, deckKey, league]
  );

  // Trigger Nitro Overdrive (100% charge -> massive +110m boost & clears turbulence)
  const triggerNitroOverdrive = useCallback(() => {
    if (phase !== 'PLAYING' || nitroCharge < 100 || completedRef.current) return;
    playTurboBoost();
    setNitroCharge(0);
    nitroMsRef.current = 3200;
    turbulenceMsRef.current = 0;
    setNitroActiveMs(3200);
    setTurbulenceMs(0);

    // Instant surge +110m
    const nextDist = Math.min(FINISH_DISTANCE, playerDistRef.current + 110);
    playerDistRef.current = nextDist;
    setPlayerDist(nextDist);

    const nextNitroCount = statsRef.current.nitroUsedCount + 1;
    statsRef.current.nitroUsedCount = nextNitroCount;
    setNitroUsedCount(nextNitroCount);

    const knots = 138;
    if (knots > statsRef.current.topSpeedKnots) {
      statsRef.current.topSpeedKnots = knots;
      setTopSpeedKnots(knots);
    }

    if (nextDist >= FINISH_DISTANCE) {
      finishRace(nextDist, rivalDistsRef.current);
    }
  }, [finishRace, nitroCharge, phase]);

  // Handle MCQ Answer Selection
  const handleSelectChoice = useCallback(
    (choiceIdx: number) => {
      if (phase !== 'PLAYING' || feedback !== null || completedRef.current) return;
      const q = currentQuestion;
      const isCorrect = choiceIdx === q.correctIndex;
      const responseMs = Date.now() - questionShownAt;
      const speedCrit = isCorrect && responseMs < 4000;

      const nextAttempted = statsRef.current.totalAttempted + 1;
      statsRef.current.totalAttempted = nextAttempted;
      setTotalAttempted(nextAttempted);

      let deltaMeters = 0;

      if (isCorrect) {
        const nextCorrect = statsRef.current.correctCount + 1;
        statsRef.current.correctCount = nextCorrect;
        setCorrectCount(nextCorrect);

        const nextCombo = combo + 1;
        setCombo(nextCombo);
        if (nextCombo > statsRef.current.maxCombo) {
          statsRef.current.maxCombo = nextCombo;
          setMaxCombo(nextCombo);
        }

        const stormBonus = activeStormRef.current ? 35 : 0;
        deltaMeters = (speedCrit ? 78 : 58) + Math.min(24, nextCombo * 5) + stormBonus;
        const nextDist = Math.min(FINISH_DISTANCE, playerDistRef.current + deltaMeters);
        playerDistRef.current = nextDist;
        setPlayerDist(nextDist);

        turboMsRef.current = speedCrit ? 2800 : 2000;
        turbulenceMsRef.current = 0;
        setTurboActiveMs(turboMsRef.current);
        setTurbulenceMs(0);

        const chargeGain = speedCrit ? 42 : 34;
        setNitroCharge((prev) => Math.min(100, prev + chargeGain));

        const burstKnots = speedCrit ? 116 : 92 + Math.min(20, nextCombo * 4);
        if (burstKnots > statsRef.current.topSpeedKnots) {
          statsRef.current.topSpeedKnots = burstKnots;
          setTopSpeedKnots(burstKnots);
        }

        if (activeStormRef.current) {
          activeStormRef.current = null;
          setActiveStorm(null);
          statsRef.current.stormsCleared += 1;
          setStormsCleared(statsRef.current.stormsCleared);
          playTurboBoost();
        } else {
          playCorrectChime(nextCombo);
        }

        if (nextDist >= FINISH_DISTANCE) {
          setFeedback({
            selectedIdx: choiceIdx,
            isCorrect: true,
            speedCrit,
            deltaMeters,
            explanationTh: q.explanationTh,
          });
          if (pendingTimeoutRef.current !== null) {
            window.clearTimeout(pendingTimeoutRef.current);
          }
          pendingTimeoutRef.current = window.setTimeout(() => {
            pendingTimeoutRef.current = null;
            finishRace(nextDist, rivalDistsRef.current);
          }, 420);
          return;
        }
      } else {
        setCombo(0);
        turbulenceMsRef.current = 2400;
        setTurbulenceMs(2400);
        if (activeStormRef.current) {
          activeStormRef.current = null;
          setActiveStorm(null);
          const nextShields = Math.max(0, shieldsRef.current - 1);
          shieldsRef.current = nextShields;
          setShields(nextShields);
          playStormHit();
        } else {
          playWrongBuzz();
        }
      }

      setFeedback({
        selectedIdx: choiceIdx,
        isCorrect,
        speedCrit,
        deltaMeters,
        explanationTh: q.explanationTh,
      });

      const delayMs = isCorrect ? 680 : 1250;
      if (pendingTimeoutRef.current !== null) {
        window.clearTimeout(pendingTimeoutRef.current);
      }
      pendingTimeoutRef.current = window.setTimeout(() => {
        pendingTimeoutRef.current = null;
        if (completedRef.current) return;
        setFeedback(null);
        setQIndex((prev) => {
          const next = prev + 1;
          if (next % Math.max(1, questionPool.length) === 0) {
            setQuestionPool((curr) => shuffleArray(curr));
          }
          return next;
        });
        setQuestionShownAt(Date.now());
      }, delayMs);
    },
    [combo, currentQuestion, feedback, finishRace, phase, questionPool.length, questionShownAt]
  );

  // Real-time 20Hz Race Physics Simulation Loop (50ms tick)
  useEffect(() => {
    if (phase !== 'PLAYING') return;

    const leagueFactor = league === 'pro' ? 1.18 : 1.0;
    const TICK_MS = 50;
    const DT = TICK_MS / 1000;

    const id = window.setInterval(() => {
      if (completedRef.current) return;

      statsRef.current.elapsedMs += TICK_MS;
      const tSec = statsRef.current.elapsedMs / 1000;
      setElapsedMs(statsRef.current.elapsedMs);

      // Update timers
      if (turboMsRef.current > 0) {
        turboMsRef.current = Math.max(0, turboMsRef.current - TICK_MS);
        setTurboActiveMs(turboMsRef.current);
      }
      if (nitroMsRef.current > 0) {
        nitroMsRef.current = Math.max(0, nitroMsRef.current - TICK_MS);
        setNitroActiveMs(nitroMsRef.current);
      }
      if (turbulenceMsRef.current > 0) {
        turbulenceMsRef.current = Math.max(0, turbulenceMsRef.current - TICK_MS);
        setTurbulenceMs(turbulenceMsRef.current);
      }

      // Compute player cruising velocity (m/s)
      const baseCruise = 9.5;
      const shieldDrag = shieldsRef.current <= 0 ? 0.78 : 1.0;
      let speedMs = baseCruise * shieldDrag;
      if (nitroMsRef.current > 0) {
        speedMs = 34;
      } else if (turboMsRef.current > 0) {
        speedMs = 22;
      } else if (turbulenceMsRef.current > 0) {
        speedMs = 4.2;
      }

      const nextPlayerDist = Math.min(FINISH_DISTANCE, playerDistRef.current + speedMs * DT);
      playerDistRef.current = nextPlayerDist;
      setPlayerDist(nextPlayerDist);
      setPlayerSpeed(Math.round(speedMs * 3.2));
      setCloudOffset((prev) => (prev + speedMs * 0.45) % 100);

      // Trigger Storm Cloud Checkpoints at 340m and 680m
      for (const cp of STORM_CHECKPOINTS) {
        if (nextPlayerDist >= cp && !triggeredStormsRef.current.has(cp) && !activeStormRef.current) {
          triggeredStormsRef.current.add(cp);
          const stormObj = { checkpoint: cp, remainingMs: 8500 };
          activeStormRef.current = stormObj;
          setActiveStorm(stormObj);
        }
      }

      // Tick active storm countdown
      if (activeStormRef.current) {
        const nextRem = activeStormRef.current.remainingMs - TICK_MS;
        if (nextRem <= 0) {
          activeStormRef.current = null;
          setActiveStorm(null);
          turbulenceMsRef.current = 2600;
          setTurbulenceMs(2600);
          const nextShields = Math.max(0, shieldsRef.current - 1);
          shieldsRef.current = nextShields;
          setShields(nextShields);
          playStormHit();
        } else {
          activeStormRef.current = { ...activeStormRef.current, remainingMs: nextRem };
          setActiveStorm(activeStormRef.current);
        }
      }

      // Advance 3 Rival AI Airships with lively rubber-band windstreams
      const prevRivals = rivalDistsRef.current;
      const nextRivals = prevRivals.map((dist, idx) => {
        const ship = RIVAL_SHIPS[idx];
        const waveBoost = Math.sin(tSec * ship.burstFreq * Math.PI * 2 + idx * 1.7) > 0.65 ? 4.4 : 0;
        const rubberBand =
          nextPlayerDist - dist > 140 ? 2.2 : dist - nextPlayerDist > 130 ? -2.0 : 0;
        const rivalVel = Math.max(7.5, (ship.baseSpeed + waveBoost + rubberBand) * leagueFactor);
        return Math.min(FINISH_DISTANCE, dist + rivalVel * DT);
      }) as [number, number, number];

      rivalDistsRef.current = nextRivals;
      setRivalDists(nextRivals);

      // Check finish line (either player reaches 1000m OR all 3 rivals finish)
      const allRivalsFinished = nextRivals.every((d) => d >= FINISH_DISTANCE);
      if (nextPlayerDist >= FINISH_DISTANCE || allRivalsFinished) {
        finishRace(nextPlayerDist, nextRivals);
      }
    }, TICK_MS);

    return () => window.clearInterval(id);
  }, [finishRace, league, phase]);

  // Keyboard Controls: 1-4 answer choices, Space for Nitro, P to pause/resume
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase === 'PLAYING') {
        if (e.key === '1') handleSelectChoice(0);
        else if (e.key === '2') handleSelectChoice(1);
        else if (e.key === '3') handleSelectChoice(2);
        else if (e.key === '4') handleSelectChoice(3);
        else if (e.code === 'Space') {
          if (nitroCharge >= 100) {
            e.preventDefault();
            triggerNitroOverdrive();
          }
        } else if (e.key.toLowerCase() === 'p') {
          pauseStartedAtRef.current = Date.now();
          setPhase('PAUSED');
        }
      } else if (phase === 'PAUSED' && e.key.toLowerCase() === 'p') {
        if (pauseStartedAtRef.current) {
          pausedMsRef.current += Date.now() - pauseStartedAtRef.current;
          pauseStartedAtRef.current = null;
        }
        setPhase('PLAYING');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSelectChoice, nitroCharge, phase, triggerNitroOverdrive]);

  const handleTogglePause = () => {
    if (phase === 'PLAYING') {
      pauseStartedAtRef.current = Date.now();
      setPhase('PAUSED');
    } else if (phase === 'PAUSED') {
      if (pauseStartedAtRef.current) {
        pausedMsRef.current += Date.now() - pauseStartedAtRef.current;
        pauseStartedAtRef.current = null;
      }
      setPhase('PLAYING');
    }
  };

  /* ==================== TITLE MENU ==================== */
  if (phase === 'TITLE_MENU') {
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            กลับลานเกม
          </button>
          <div className="text-xs font-semibold text-slate-600 tabular-nums">
            สถิติคะแนนสูงสุด: <span className="font-mono font-bold text-sky-700">{bestAirshipScore}</span> คะแนน
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-52 w-full bg-slate-900 sm:h-64">
            {!bannerFailed && (
              <img
                src={AIRSHIP_RACE_IMAGE_SRC}
                alt="สนามแข่งเรือเหาะพิชิตฟ้า"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="h-full w-full object-cover opacity-90"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/40 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <Wind className="h-4 w-4" />
                <span>โหมดแข่งความเร็ว 2 มิติ · ระยะทาง 1,000 เมตรสู่เกาะสถาบัน ม.1</span>
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                เรือเหาะพิชิตฟ้า (Sky Airship Race)
              </h1>
              <p className="mt-1.5 max-w-2xl text-xs text-slate-200 sm:text-sm">
                พา {petName} ขับเรือเหาะดวลความเร็วกับคู่แข่ง AI 3 ลำ! ตอบโจทย์ไวเพื่อจุดเทอร์โบ สะสมหลอดไนโตรครบ 100% แล้วกด Space ทะยานฝ่าเมฆพายุเข้าเส้นชัยอันดับ 1
              </p>
            </div>
          </div>

          <div className="space-y-6 p-6">
            {/* Step 1: Track / Deck Selection */}
            <div>
              <h2 className="text-sm font-bold text-slate-900">1. เลือกสนามน่านฟ้าและชุดวิชา</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                {AIRSHIP_DECK_META.map((deck) => {
                  const selected = deckKey === deck.key;
                  return (
                    <button
                      key={deck.key}
                      type="button"
                      onClick={() => setDeckKey(deck.key)}
                      className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                        selected
                          ? 'border-sky-600 bg-sky-50/70'
                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">{deck.titleTh}</span>
                          {selected && <Check className="h-4 w-4 shrink-0 text-sky-600" />}
                        </div>
                        <p className="mt-1.5 text-xs text-slate-600">{deck.subtitleTh}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Difficulty League */}
            <div>
              <h2 className="text-sm font-bold text-slate-900">2. เลือกระดับความเร็วคู่แข่ง</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setLeague('rookie')}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    league === 'rookie'
                      ? 'border-sky-600 bg-sky-50/70'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">ลีกนักบินฝึกหัด (Rookie)</span>
                    {league === 'rookie' && <Check className="h-4 w-4 text-sky-600" />}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    ความเร็วคู่แข่งสมดุล เหมาะสำหรับฝึกคิดเลขไวและจับจังหวะปล่อยไนโตร
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setLeague('pro')}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    league === 'pro'
                      ? 'border-amber-600 bg-amber-50/70'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">ลีกกัปตันสายฟ้า (Pro · +12 เหรียญ)</span>
                    {league === 'pro' && <Check className="h-4 w-4 text-amber-600" />}
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    คู่แข่ง AI เร่งเครื่องดุขึ้น 18% หากเข้าเส้นชัยอันดับ 1–2 รับโบนัสเหรียญเพิ่มทันที
                  </p>
                </button>
              </div>
            </div>

            {/* Quick Flight Rules */}
            <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-5 sm:grid-cols-3">
              <div className="flex items-start gap-2.5 text-xs text-slate-600">
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <span>
                  <strong className="text-slate-900">ตอบไว &lt; 4 วิ:</strong> ติด Super Turbo พุ่งไกลกว่าเดิมและชาร์จไนโตรเร็วขึ้น
                </span>
              </div>
              <div className="flex items-start gap-2.5 text-xs text-slate-600">
                <Rocket className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                <span>
                  <strong className="text-slate-900">ไนโตร 100% (Space):</strong> ปลดปล่อยแรงดันพุ่งทะยาน +110 เมตรแซงคู่แข่งทันที
                </span>
              </div>
              <div className="flex items-start gap-2.5 text-xs text-slate-600">
                <CloudLightning className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>
                  <strong className="text-slate-900">ด่านเมฆพายุ:</strong> ตอบถูกทันเวลาเพื่อรับลมส่ง +35 เมตร หรือเสียโล่พายุ 1 ดวง
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => startRace(deckKey, league)}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-sky-600 px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-sky-700 whitespace-nowrap"
              >
                <Rocket className="h-4 w-4" />
                ทะยานขึ้นฟ้า · เริ่มแข่งขัน!
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== ROUND SUMMARY (PODIUM) ==================== */
  if (phase === 'ROUND_SUMMARY' && finalResult) {
    const rankLabel =
      finalResult.rank === 1
        ? 'แชมป์น่านฟ้า! อันดับ 1'
        : finalResult.rank === 2
        ? 'รองแชมป์สายฟ้า! อันดับ 2'
        : finalResult.rank === 3
        ? 'ขึ้นโพเดียม! อันดับ 3'
        : 'เข้าเส้นชัยอันดับ 4';

    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
            {finalResult.rank === 1 ? (
              <Trophy className="h-9 w-9 text-amber-500" />
            ) : (
              <Medal className="h-9 w-9 text-sky-600" />
            )}
          </div>

          <div className="mt-3 flex items-center justify-center gap-1.5">
            {[1, 2, 3].map((n) => (
              <Star
                key={n}
                className={`h-6 w-6 ${
                  n <= finalResult.stars
                    ? 'fill-amber-400 text-amber-500'
                    : 'text-slate-200'
                }`}
              />
            ))}
          </div>

          <p className="mt-3 text-xs font-semibold text-sky-700">
            สรุปผลสนามเรือเหาะพิชิตฟ้า · {finalResult.deckTitleTh}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">{rankLabel}</h2>
          <p className="mt-1 text-sm text-slate-600">
            คะแนนสนาม <span className="font-mono font-bold text-slate-900 tabular-nums">{finalResult.raceScore}</span> แต้ม · ทำความเร็วสูงสุด{' '}
            <span className="font-mono font-bold text-sky-700 tabular-nums">{finalResult.topSpeedKnots} นอต</span>
          </p>

          <div className="mt-6 grid grid-cols-2 gap-4 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">ตอบถูก</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {finalResult.correctCount}/{finalResult.totalAttempted}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ความแม่นยำ</div>
              <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {finalResult.accuracy}%
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
              <div className="mt-1 font-mono text-xl font-bold text-orange-600 tabular-nums">
                x{finalResult.maxCombo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">เวลาแข่ง</div>
              <div className="mt-1 font-mono text-xl font-bold text-sky-700 tabular-nums">
                {finalResult.activeSec} วิ
              </div>
            </div>
          </div>

          {finalResult.coinBreakdown.length > 0 && (
            <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50/50 p-4 text-left">
              <div className="flex items-center justify-between text-xs font-bold text-amber-900">
                <span>ใบเสร็จเหรียญรอบนี้</span>
                <span className="font-mono tabular-nums">
                  +{finalResult.coinsEarned} เหรียญ · +{finalResult.xpEarned} XP
                </span>
              </div>
              <div className="mt-2 space-y-1 text-xs text-slate-700">
                {finalResult.coinBreakdown.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span>{item.label}</span>
                    <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                      +{item.coins} เหรียญ
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => startRace(deckKey, league)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-sky-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              แข่งรอบใหม่
            </button>
            <button
              type="button"
              onClick={() => setPhase('TITLE_MENU')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Compass className="h-4 w-4" />
              เปลี่ยนสนามวิชา
            </button>
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
            >
              <ArrowLeft className="h-4 w-4" />
              กลับลานเกม
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== ACTIVE RACE & PAUSE VIEW ==================== */
  const playerPct = Math.min(92, Math.max(4, (playerDist / FINISH_DISTANCE) * 90 + 2));
  const raceSec = Math.floor(elapsedMs / 1000);
  const raceClock = `${Math.floor(raceSec / 60)}:${String(raceSec % 60).padStart(2, '0')}`;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Unobtrusive Top Flight HUD */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-3.5 text-slate-100 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              ออก
            </button>
            <button
              type="button"
              onClick={handleTogglePause}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              {phase === 'PAUSED' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {phase === 'PAUSED' ? 'แข่งต่อ (P)' : 'พัก (P)'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums sm:gap-5">
            <div className="flex items-center gap-1.5 text-amber-300">
              <Trophy className="h-4 w-4" />
              <span>อันดับ {liveRank}/4</span>
            </div>
            <div className="flex items-center gap-1.5 text-sky-300">
              <Gauge className="h-4 w-4" />
              <span>{playerSpeed} นอต</span>
            </div>
            <div className="flex items-center gap-1.5 text-emerald-300">
              <Compass className="h-4 w-4" />
              <span>{Math.round(playerDist)}/{FINISH_DISTANCE} ม.</span>
            </div>
            <div className="flex items-center gap-1.5 text-orange-300">
              <Flame className="h-4 w-4" />
              <span>คอมโบ x{combo}</span>
            </div>
            <div className="flex items-center gap-1 text-cyan-300" title="โล่ป้องกันเมฆพายุ">
              <Shield className="h-4 w-4" />
              <span>โล่ {shields}/3</span>
            </div>
            <div className="flex items-center gap-1 text-slate-300">
              <Timer className="h-4 w-4" />
              <span className="font-mono">{raceClock}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2D Animated Sky Track Arena */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-[#0C2D57] via-[#1E4E8C] to-[#3B82C4] p-4 text-white">
        {/* Parallax Cloud Strips */}
        <div
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 90px 26px at 20% 25%, #ffffff 0%, transparent 70%), radial-gradient(ellipse 110px 30px at 72% 45%, #fde68a 0%, transparent 72%), radial-gradient(ellipse 130px 32px at 45% 82%, #ffffff 0%, transparent 70%)',
            transform: `translateX(${-(cloudOffset % 40)}px)`,
          }}
        />

        {/* Nitro Wind Streaks Overlay */}
        {nitroActiveMs > 0 && (
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-sky-400/20 via-transparent to-amber-300/20" />
        )}

        {/* Checkpoint Distance Ruler */}
        <div className="relative z-10 mb-3 flex items-center justify-between border-b border-white/15 pb-2 text-[11px] font-semibold text-sky-100/90 tabular-nums">
          <span>0 ม. ปล่อยตัว</span>
          <span>250 ม.</span>
          <span>500 ม. ครึ่งทาง</span>
          <span>750 ม.</span>
          <span className="font-bold text-amber-300">1,000 ม. เส้นชัย ม.1</span>
        </div>

        {/* Storm Alert Strip (Non-intrusive, sits above lanes) */}
        {activeStorm && (
          <div className="relative z-20 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/70 bg-slate-950/85 px-3.5 py-2 text-xs text-amber-200">
            <div className="flex items-center gap-2 font-bold">
              <CloudLightning className="h-4 w-4 text-amber-400" />
              <span>เมฆพายุฟ้าแลบ! ตอบข้อนี้ให้ถูกเพื่อรับลมส่ง +35 ม.</span>
            </div>
            <span className="font-mono font-bold text-amber-300 tabular-nums">
              เหลือ {(activeStorm.remainingMs / 1000).toFixed(1)} วิ
            </span>
          </div>
        )}

        {/* 4 Racing Sky Lanes */}
        <div className="relative z-10 space-y-2.5">
          {/* Finish Line Vertical Checkered Marker */}
          <div
            className="pointer-events-none absolute bottom-0 right-[4%] top-0 w-1.5 rounded-full bg-amber-300/80"
            aria-hidden="true"
          />

          {/* Player Lane */}
          <div className="relative flex h-12 items-center rounded-xl border border-amber-300/45 bg-slate-950/35 px-3 sm:h-14">
            <div className="z-10 flex items-center gap-1.5 text-[11px] font-bold text-amber-200">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              <span className="max-w-[110px] truncate">{studentName}</span>
            </div>
            <div
              className="absolute top-1/2 -translate-y-1/2 transition-all duration-100 ease-linear"
              style={{ left: `${playerPct}%`, transform: 'translate(-50%, -50%)' }}
            >
              <AirshipSvg
                hullColor="#F59E0B"
                accentColor="#FEF08A"
                isPlayer
                turboActive={turboActiveMs > 0}
                nitroActive={nitroActiveMs > 0}
                turbulenceActive={turbulenceMs > 0}
                shieldActive={shields > 0}
              />
            </div>
          </div>

          {/* 3 AI Rival Lanes */}
          {RIVAL_SHIPS.map((rival, idx) => {
            const dist = rivalDists[idx];
            const pct = Math.min(92, Math.max(4, (dist / FINISH_DISTANCE) * 90 + 2));
            return (
              <div
                key={rival.id}
                className="relative flex h-10 items-center rounded-xl border border-white/10 bg-slate-950/20 px-3 sm:h-11"
              >
                <div className="z-10 text-[11px] font-medium text-sky-100/85">
                  {rival.nameTh} · <span className="font-mono tabular-nums">{Math.round(dist)} ม.</span>
                </div>
                <div
                  className="absolute top-1/2 -translate-y-1/2 transition-all duration-100 ease-linear"
                  style={{ left: `${pct}%`, transform: 'translate(-50%, -50%)' }}
                >
                  <AirshipSvg
                    hullColor={rival.hullColor}
                    accentColor={rival.accentColor}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Nitro Charge Gauge + Trigger Button */}
        <div className="relative z-10 mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-3">
          <div className="flex min-w-[200px] flex-1 items-center gap-3">
            <span className="text-xs font-bold text-sky-100 whitespace-nowrap">
              พลังงานไนโตร ({nitroCharge}%)
            </span>
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-950/50">
              <div
                className={`h-full transition-all duration-200 ${
                  nitroCharge >= 100
                    ? 'bg-gradient-to-r from-amber-400 via-yellow-300 to-sky-300'
                    : 'bg-sky-400'
                }`}
                style={{ width: `${nitroCharge}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            disabled={nitroCharge < 100 || phase !== 'PLAYING'}
            onClick={triggerNitroOverdrive}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              nitroCharge >= 100
                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'cursor-not-allowed bg-slate-800/70 text-slate-400'
            }`}
          >
            <Rocket className="h-3.5 w-3.5" />
            {nitroCharge >= 100 ? 'ปล่อยไนโตรสายฟ้า! (+110 ม. · Space)' : 'ตอบถูกสะสมไนโตรครบ 100%'}
          </button>
        </div>

        {/* Pause Overlay */}
        {phase === 'PAUSED' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/80 p-6 text-center backdrop-blur-xs">
            <Pause className="h-10 w-10 text-amber-300" />
            <h3 className="mt-2 text-xl font-bold text-white">หยุดพักเรือเหาะชั่วคราว</h3>
            <p className="mt-1 text-xs text-slate-300">
              เวลาและคู่แข่งถูกหยุดไว้แล้ว กดปุ่มด้านล่างหรือกด P เพื่อบินต่อ
            </p>
            <button
              type="button"
              onClick={handleTogglePause}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-sky-500 px-5 py-2 text-sm font-bold text-white transition-colors hover:bg-sky-400 whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              แข่งขันต่อ
            </button>
          </div>
        )}
      </div>

      {/* Tactile Flight Question Cockpit */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-sky-700">
            <Coins className="h-4 w-4 text-amber-500" />
            <span>
              วิชา{currentQuestion.subjectTag} · ตอบถูกแล้ว {correctCount} ข้อ
            </span>
          </div>
          <span className="text-xs text-slate-500">
            กดปุ่ม <strong className="font-mono text-slate-700">1–4</strong> เพื่อเร่งเครื่องไวขึ้น
          </span>
        </div>

        <h2 className="mt-4 text-lg font-bold leading-snug text-slate-900 sm:text-xl">
          {currentQuestion.prompt}
        </h2>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {currentQuestion.choices.map((choiceText, idx) => {
            const isSelected = feedback?.selectedIdx === idx;
            const isCorrectOption = idx === currentQuestion.correctIndex;
            let btnClass =
              'border-slate-200 bg-slate-50/70 text-slate-900 hover:border-sky-400 hover:bg-sky-50/60';

            if (feedback) {
              if (isCorrectOption) {
                btnClass = 'border-emerald-600 bg-emerald-50 text-emerald-950';
              } else if (isSelected && !feedback.isCorrect) {
                btnClass = 'border-rose-500 bg-rose-50 text-rose-950';
              } else {
                btnClass = 'border-slate-200 bg-white text-slate-400 opacity-70';
              }
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={feedback !== null || phase !== 'PLAYING'}
                onClick={() => handleSelectChoice(idx)}
                className={`flex min-h-[54px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left text-sm font-semibold transition-colors ${btnClass}`}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900/5 font-mono text-xs font-bold text-slate-700">
                  {idx + 1}
                </span>
                <span className="flex-1 leading-snug">{choiceText}</span>
                {feedback && isCorrectOption && (
                  <Check className="h-5 w-5 shrink-0 text-emerald-600" />
                )}
                {feedback && isSelected && !feedback.isCorrect && (
                  <X className="h-5 w-5 shrink-0 text-rose-600" />
                )}
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
              feedback.isCorrect
                ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
                : 'border-rose-200 bg-rose-50/70 text-rose-900'
            }`}
          >
            <div className="font-bold">
              {feedback.isCorrect
                ? feedback.speedCrit
                  ? `SUPER TURBO! พุ่งไปข้างหน้า +${feedback.deltaMeters} เมตร!`
                  : `ยอดเยี่ยม! จุดเทอร์โบ +${feedback.deltaMeters} เมตร`
                : 'ตกหลุมอากาศชั่วคราว! ดูวิธีคิดสั้นๆ แล้วลุยข้อต่อไปเลย'}
            </div>
            <p className="mt-0.5 text-slate-700">{feedback.explanationTh}</p>
          </div>
        )}
      </div>
    </div>
  );
};
