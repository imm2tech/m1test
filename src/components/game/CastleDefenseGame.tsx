import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Crosshair,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Snowflake,
  Sparkles,
  Timer,
  Trophy,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { CASTLE_DEFENSE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import {
  playCorrectChime,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

export type CastleDeckKey = 'all' | 'math' | 'science_lang';

export interface CastleDefenseResult {
  deckKey: CastleDeckKey;
  deckTitleTh: string;
  wavesCleared: number;
  monstersDefeated: number;
  totalAttempted: number;
  correctCount: number;
  accuracy: number;
  maxCombo: number;
  castleHpRemaining: number;
  victory: boolean;
  activeSec: number;
  pausedSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: CoinBreakdownItem[];
}

interface CastleDefenseGameProps {
  initialDeck: CastleDeckKey;
  bestCastleWave: number;
  onComplete: (result: CastleDefenseResult) => void;
  onExit: () => void;
}

export const CASTLE_DECK_META: Array<{
  key: CastleDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'รวมป้อม 4 วิชา O-NET',
    subtitleTh: 'คละ คณิต · วิทย์ · ไทย · อังกฤษ ยิงสกัดมอนสเตอร์ 5 คลื่น',
  },
  {
    key: 'math',
    titleTh: 'ป้อมคณิตคิดเร็ว & สูตร',
    subtitleTh: 'เศษส่วน · ร้อยละ · ห.ร.ม./ค.ร.น. · เรขาคณิต ยิงแม่นจบไว',
  },
  {
    key: 'science_lang',
    titleTh: 'ป้อมวิทย์ · ไทย · อังกฤษ',
    subtitleTh: 'สารและพลังงาน · คำศัพท์ Grammar · สำนวนหลักภาษา',
  },
];

interface DefenseQuestion {
  id: string;
  deck: 'math' | 'science_lang';
  subjectTag: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  hintShort: string;
}

const DEFENSE_QUESTION_BANK: DefenseQuestion[] = [
  // --- MATH (20) ---
  {
    id: 'cd-m1',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'ห.ร.ม. ของ 24 และ 36 คือข้อใด?',
    choices: ['6', '8', '12', '18'],
    correctIndex: 2,
    hintShort: '12 หารทั้ง 24 และ 36 ลงตัวและมากที่สุด',
  },
  {
    id: 'cd-m2',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'ค.ร.น. ของ 6 และ 8 คือข้อใด?',
    choices: ['12', '24', '36', '48'],
    correctIndex: 1,
    hintShort: 'พหุคูณร่วมที่น้อยที่สุดของ 6 และ 8 คือ 24',
  },
  {
    id: 'cd-m3',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '25% ของ 200 มีค่าเท่ากับข้อใด?',
    choices: ['25', '40', '50', '75'],
    correctIndex: 2,
    hintShort: '25% คือ 1 ใน 4 ของ 200 = 50',
  },
  {
    id: 'cd-m4',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'พื้นที่สามเหลี่ยม ฐาน 10 ซม. สูง 6 ซม. เท่ากับกี่ ตร.ซม.?',
    choices: ['30', '40', '60', '16'],
    correctIndex: 0,
    hintShort: '1/2 × 10 × 6 = 30 ตร.ซม.',
  },
  {
    id: 'cd-m5',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '3/4 เท่ากับกี่เปอร์เซ็นต์?',
    choices: ['60%', '70%', '75%', '80%'],
    correctIndex: 2,
    hintShort: '3/4 × 100 = 75%',
  },
  {
    id: 'cd-m6',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'มุมภายในรวมของรูปสี่เหลี่ยมทุกรูปเท่ากับกี่องศา?',
    choices: ['180°', '270°', '360°', '540°'],
    correctIndex: 2,
    hintShort: 'สี่เหลี่ยมแบ่งเป็นสามเหลี่ยม 2 รูป = 360°',
  },
  {
    id: 'cd-m7',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'จำนวนเฉพาะที่น้อยที่สุดคือข้อใด?',
    choices: ['1', '2', '3', '5'],
    correctIndex: 1,
    hintShort: '2 เป็นจำนวนเฉพาะตัวเดียวที่เป็นเลขคู่',
  },
  {
    id: 'cd-m8',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'ถ้า 4x = 36 ค่าของ x + 5 เท่ากับเท่าใด?',
    choices: ['9', '12', '14', '16'],
    correctIndex: 2,
    hintShort: 'x = 9 ดังนั้น 9 + 5 = 14',
  },
  {
    id: 'cd-m9',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '1.5 ชั่วโมง เท่ากับกี่นาที?',
    choices: ['75 นาที', '80 นาที', '90 นาที', '105 นาที'],
    correctIndex: 2,
    hintShort: '60 + 30 = 90 นาที',
  },
  {
    id: 'cd-m10',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'ปริมาตรลูกบาศก์ด้านยาว 4 ซม. เท่ากับกี่ ลบ.ซม.?',
    choices: ['16', '32', '48', '64'],
    correctIndex: 3,
    hintShort: '4 × 4 × 4 = 64 ลบ.ซม.',
  },
  {
    id: 'cd-m11',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '15 × 12 มีค่าเท่ากับข้อใด?',
    choices: ['160', '175', '180', '195'],
    correctIndex: 2,
    hintShort: '(15 × 10) + (15 × 2) = 150 + 30 = 180',
  },
  {
    id: 'cd-m12',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '2/5 + 1/10 มีค่าเท่ากับข้อใด?',
    choices: ['3/15', '1/2', '3/10', '7/10'],
    correctIndex: 1,
    hintShort: '4/10 + 1/10 = 5/10 = 1/2',
  },
  {
    id: 'cd-m13',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'เสื้อราคา 400 บาท ลดราคา 20% ต้องจ่ายกี่บาท?',
    choices: ['300 บาท', '320 บาท', '340 บาท', '380 บาท'],
    correctIndex: 1,
    hintShort: 'ลด 80 บาท เหลือ 400 - 80 = 320 บาท',
  },
  {
    id: 'cd-m14',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'วงกลมรัศมี 7 ซม. มีเส้นผ่านศูนย์กลางยาวกี่ ซม.?',
    choices: ['7 ซม.', '14 ซม.', '21 ซม.', '44 ซม.'],
    correctIndex: 1,
    hintShort: 'เส้นผ่านศูนย์กลาง = 2 × รัศมี = 14 ซม.',
  },
  {
    id: 'cd-m15',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'ค่าเฉลี่ยของ 10, 15, 20 คือข้อใด?',
    choices: ['12', '15', '16', '18'],
    correctIndex: 1,
    hintShort: '(10 + 15 + 20) ÷ 3 = 45 ÷ 3 = 15',
  },
  {
    id: 'cd-m16',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '0.25 เขียนเป็นเศษส่วนอย่างต่ำได้อย่างไร?',
    choices: ['1/2', '1/3', '1/4', '1/5'],
    correctIndex: 2,
    hintShort: '25/100 ตัดทอนเป็น 1/4',
  },
  {
    id: 'cd-m17',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'ความยาวรอบรูปสี่เหลี่ยมจัตุรัส ด้านละ 9 ซม. คือข้อใด?',
    choices: ['18 ซม.', '27 ซม.', '36 ซม.', '81 ซม.'],
    correctIndex: 2,
    hintShort: '4 × 9 = 36 ซม.',
  },
  {
    id: 'cd-m18',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '144 ÷ 12 มีค่าเท่ากับข้อใด?',
    choices: ['11', '12', '13', '14'],
    correctIndex: 1,
    hintShort: '12 × 12 = 144',
  },
  {
    id: 'cd-m19',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: '3 กิโลเมตร เท่ากับกี่เมตร?',
    choices: ['30 เมตร', '300 เมตร', '3,000 เมตร', '30,000 เมตร'],
    correctIndex: 2,
    hintShort: '1 กิโลเมตร = 1,000 เมตร',
  },
  {
    id: 'cd-m20',
    deck: 'math',
    subjectTag: 'คณิต',
    prompt: 'อัตราส่วน 2 : 5 เท่ากับข้อใด?',
    choices: ['4 : 15', '6 : 15', '8 : 15', '6 : 10'],
    correctIndex: 1,
    hintShort: 'คูณทั้งสองข้างด้วย 3 ได้ 6 : 15',
  },

  // --- SCIENCE (18) ---
  {
    id: 'cd-s1',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'แก๊สใดที่พืชใช้เป็นวัตถุดิบในการสังเคราะห์ด้วยแสง?',
    choices: ['ออกซิเจน', 'ไนโตรเจน', 'คาร์บอนไดออกไซด์', 'ฮีเลียม'],
    correctIndex: 2,
    hintShort: 'พืชดูด CO₂ และปล่อย O₂ ออกมา',
  },
  {
    id: 'cd-s2',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'วัสดุใดเป็นตัวนำไฟฟ้าได้ดีที่สุดในตัวเลือกต่อไปนี้?',
    choices: ['ยางลบ', 'ไม้แห้ง', 'ลวดทองแดง', 'แก้ว'],
    correctIndex: 2,
    hintShort: 'โลหะเช่นทองแดงนำไฟฟ้าได้ดีมาก',
  },
  {
    id: 'cd-s3',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'ดาวเคราะห์ดวงใดอยู่ใกล้ดวงอาทิตย์มากที่สุด?',
    choices: ['ดาวศุกร์', 'ดาวพุธ', 'ดาวอังคาร', 'โลก'],
    correctIndex: 1,
    hintShort: 'เรียงจากใกล้สุด: พุธ ศุกร์ โลก อังคาร',
  },
  {
    id: 'cd-s4',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'สารอาหารหมู่ใดช่วยซ่อมแซมส่วนที่สึกหรอของร่างกาย?',
    choices: ['โปรตีน', 'คาร์โบไฮเดรต', 'ไขมัน', 'วิตามิน'],
    correctIndex: 0,
    hintShort: 'โปรตีนจากเนื้อ นม ไข่ ถั่ว ซ่อมแซมร่างกาย',
  },
  {
    id: 'cd-s5',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'การแยกผงเหล็กออกจากทรายควรใช้วิธีใดสะดวกที่สุด?',
    choices: ['การกรอง', 'ใช้แม่เหล็กดูด', 'การระเหยแห้ง', 'การรินออก'],
    correctIndex: 1,
    hintShort: 'แม่เหล็กดูดสารแม่เหล็กอย่างผงเหล็กได้ทันที',
  },
  {
    id: 'cd-s6',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'การเกิดจันทรุปราคา ดาวใดอยู่ตรงกลางระหว่างอีก 2 ดวง?',
    choices: ['ดวงอาทิตย์', 'ดวงจันทร์', 'โลก', 'ดาวอังคาร'],
    correctIndex: 2,
    hintShort: 'ดวงอาทิตย์ — โลก — ดวงจันทร์ (เงาโลกบังดวงจันทร์)',
  },
  {
    id: 'cd-s7',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'การต่อหลอดไฟแบบใด หากหลอดหนึ่งขาด อีกหลอดยังสว่างอยู่?',
    choices: ['แบบอนุกรม', 'แบบขนาน', 'แบบเปิดวงจร', 'แบบลัดวงจร'],
    correctIndex: 1,
    hintShort: 'วงจรขนานมีหลายทางเดินกระแสไฟฟ้า',
  },
  {
    id: 'cd-s8',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'อวัยวะใดผลิตน้ำดีช่วยทำให้ไขมันแตกตัวเป็นเม็ดเล็ก?',
    choices: ['กระเพาะอาหาร', 'ตับ', 'ปอด', 'ไต'],
    correctIndex: 1,
    hintShort: 'ตับสร้างน้ำดีแล้วส่งไปเก็บที่ถุงน้ำดี',
  },
  {
    id: 'cd-s9',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'น้ำเดือดที่ความดันปกติมีอุณหภูมิกี่องศาเซลเซียส?',
    choices: ['0 °C', '50 °C', '80 °C', '100 °C'],
    correctIndex: 3,
    hintShort: 'จุดเยือกแข็ง 0 °C จุดเดือด 100 °C',
  },
  {
    id: 'cd-s10',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'หินชนิดใดเกิดจากการเย็นตัวและแข็งตัวของแมกมา/ลาวา?',
    choices: ['หินตะกอน', 'หินแปร', 'หินอัคนี', 'หินปูน'],
    correctIndex: 2,
    hintShort: 'อัคนีแปลว่าไฟ เกิดจากหินหนืดเย็นตัว',
  },
  {
    id: 'cd-s11',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'การเปลี่ยนสถานะจาก "ของแข็งเป็นแก๊ส" โดยไม่ผ่านของเหลวเรียกว่าอะไร?',
    choices: ['การหลอมเหลว', 'การควบแน่น', 'การระเหิด', 'การแข็งตัว'],
    correctIndex: 2,
    hintShort: 'เช่น ลูกเหม็นหรือน้ำแข็งแห้งเกิดการระเหิด',
  },
  {
    id: 'cd-s12',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'แรงที่ต้านการเคลื่อนที่ระหว่างผิววัตถุ 2 ชนิดคือแรงใด?',
    choices: ['แรงโน้มถ่วง', 'แรงเสียดทาน', 'แรงลอยตัว', 'แรงแม่เหล็ก'],
    correctIndex: 1,
    hintShort: 'แรงเสียดทานมีทิศตรงข้ามกับการเคลื่อนที่',
  },
  {
    id: 'cd-s13',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'เสียงไม่สามารถเดินทางผ่านสิ่งใดได้?',
    choices: ['อากาศ', 'น้ำ', 'เหล็ก', 'สุญญากาศ'],
    correctIndex: 3,
    hintShort: 'เสียงต้องอาศัยตัวกลางในการเคลื่อนที่',
  },
  {
    id: 'cd-s14',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'การทดสอบแป้งในอาหารใช้สารละลายใดหยดแล้วเปลี่ยนเป็นสีน้ำเงินเข้ม?',
    choices: ['น้ำปูนใส', 'สารละลายไอโอดีน', 'น้ำเกลือ', 'น้ำส้มสายชู'],
    correctIndex: 1,
    hintShort: 'ไอโอดีนสีน้ำตาลจะเปลี่ยนเป็นม่วง/น้ำเงินเข้มเมื่อเจอแป้ง',
  },
  {
    id: 'cd-s15',
    deck: 'science_lang',
    subjectTag: 'วิทย์',
    prompt: 'ลมบก-ลมทะเล เกิดจากความแตกต่างของสิ่งใด?',
    choices: ['อุณหภูมิพื้นดินกับพื้นน้ำ', 'แรงดึงดูดดวงจันทร์', 'การโคจรของดาวอังคาร', 'คลื่นแผ่นดินไหว'],
    correctIndex: 0,
    hintShort: 'กลางวันลมทะเลพัดเข้าฝั่ง กลางคืนลมบกพัดออกทะเล',
  },

  // --- ENGLISH & THAI (19) ---
  {
    id: 'cd-e1',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'She ___ to school by bus every morning.',
    choices: ['go', 'goes', 'going', 'went'],
    correctIndex: 1,
    hintShort: 'ประธานเอกพจน์ (She) + every morning ใช้ V1 เติม es',
  },
  {
    id: 'cd-e2',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'What is the opposite (คำตรงข้าม) of "ancient"?',
    choices: ['old', 'modern', 'heavy', 'silent'],
    correctIndex: 1,
    hintShort: 'ancient (โบราณ) ตรงข้ามกับ modern (ทันสมัย)',
  },
  {
    id: 'cd-e3',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'Yesterday, we ___ a great movie together.',
    choices: ['watch', 'watches', 'watched', 'watching'],
    correctIndex: 2,
    hintShort: 'Yesterday เป็นอดีต ใช้ Past Simple (V2)',
  },
  {
    id: 'cd-e4',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'A: "Thank you for helping me!" — B: "___"',
    choices: ['Never mind.', 'You are welcome.', 'See you soon.', 'Excuse me.'],
    correctIndex: 1,
    hintShort: 'ตอบรับคำขอบคุณอย่างสุภาพใช้ You are welcome.',
  },
  {
    id: 'cd-e5',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'There ___ three books on the desk.',
    choices: ['is', 'are', 'am', 'be'],
    correctIndex: 1,
    hintShort: 'three books เป็นพหูพจน์ ใช้ There are',
  },
  {
    id: 'cd-e6',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'My sister is ___ than me.',
    choices: ['tall', 'taller', 'tallest', 'more tall'],
    correctIndex: 1,
    hintShort: 'ขั้นกว่ามี than ใช้ taller',
  },
  {
    id: 'cd-e7',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'Which word means "ห้องสมุด"?',
    choices: ['Hospital', 'Library', 'Factory', 'Bakery'],
    correctIndex: 1,
    hintShort: 'Library = ห้องสมุด',
  },
  {
    id: 'cd-e8',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: 'Look! The cat ___ up the tree right now.',
    choices: ['climbs', 'climbed', 'is climbing', 'climb'],
    correctIndex: 2,
    hintShort: 'Look! / right now ใช้ Present Continuous (is + V-ing)',
  },
  {
    id: 'cd-e9',
    deck: 'science_lang',
    subjectTag: 'อังกฤษ',
    prompt: '___ do you live? — "I live in Chiang Mai."',
    choices: ['Who', 'When', 'Where', 'Why'],
    correctIndex: 2,
    hintShort: 'ถามสถานที่ใช้ Where',
  },
  {
    id: 'cd-t1',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'สำนวน "น้ำขึ้นให้รีบตัก" หมายถึงข้อใด?',
    choices: ['รีบเก็บน้ำไว้ดื่ม', 'มีโอกาสดีควรรีบทำ', 'ทำงานช้าแต่ชัวร์', 'อย่าไว้ใจคนแปลกหน้า'],
    correctIndex: 1,
    hintShort: 'เปรียบเปรยถึงเมื่อมีโอกาสดีเข้ามาให้รีบคว้าไว้',
  },
  {
    id: 'cd-t2',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'คำในข้อใดสะกดถูกต้องตามพจนานุกรม?',
    choices: ['อนุญาติ', 'อนุญาต', 'อนุยาท', 'อนูญาต'],
    correctIndex: 1,
    hintShort: 'อนุญาต ไม่มีสระอิ (ต่างจาก ญาติพี่น้อง)',
  },
  {
    id: 'cd-t3',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'คำว่า "สวรรค์" มีตัวสะกดอยู่ในมาตราใด?',
    choices: ['แม่กน', 'แม่กม', 'แม่กด', 'แม่กง'],
    correctIndex: 0,
    hintShort: 'ออกเสียง สะ-หวัน ตัวสะกดแม่กน',
  },
  {
    id: 'cd-t4',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'ข้อใดเป็นคำราชาศัพท์ของคำว่า "กิน"?',
    choices: ['บรรทม', 'เสวย', 'ทรงพระอักษร', 'เสด็จ'],
    correctIndex: 1,
    hintShort: 'เสวย = กิน, บรรทม = นอน',
  },
  {
    id: 'cd-t5',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'อักษรกลางมีทั้งหมดกี่ตัว? (ไก่ จิก เด็ก ตาย ...)',
    choices: ['7 ตัว', '9 ตัว', '11 ตัว', '24 ตัว'],
    correctIndex: 1,
    hintShort: 'ก จ ด ต ฎ ฏ บ ป อ รวม 9 ตัว',
  },
  {
    id: 'cd-t6',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'คำประพันธ์ "กาพย์ยานี 11" วรรคหน้าและวรรคหลังมีกี่คำ?',
    choices: ['หน้า 5 หลัง 6', 'หน้า 6 หลัง 5', 'หน้า 5 หลัง 5', 'หน้า 4 หลัง 6'],
    correctIndex: 0,
    hintShort: 'กาพย์ยานี 11: วรรคหน้า 5 คำ วรรคหลัง 6 คำ รวม 11 คำ',
  },
  {
    id: 'cd-t7',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'สำนวน "ขี่ช้างจับตั๊กแตน" หมายถึงข้อใด?',
    choices: ['ลงทุนมากแต่ได้ผลน้อย', 'รักสัตว์ทุกชนิด', 'สามัคคีคือพลัง', 'ทำเรื่องยากให้เป็นง่าย'],
    correctIndex: 0,
    hintShort: 'ลงทุนลงแรงใหญ่โตแต่ได้ผลตอบแทนเล็กน้อย',
  },
  {
    id: 'cd-t8',
    deck: 'science_lang',
    subjectTag: 'ไทย',
    prompt: 'คำว่า "สีแดง" ในประโยค "ฉันชอบเสื้อสีแดง" เป็นคำชนิดใด?',
    choices: ['คำนาม', 'คำสรรพนาม', 'คำวิเศษณ์', 'คำบุพบท'],
    correctIndex: 2,
    hintShort: 'ขยายคำนาม "เสื้อ" จึงเป็นคำวิเศษณ์',
  },
];

type MonsterKind = 'golem' | 'slime' | 'boss';

interface ActiveMonster {
  id: string;
  lane: 0 | 1 | 2;
  kind: MonsterKind;
  nameTh: string;
  hp: number;
  maxHp: number;
  /** 0 = far right spawn, 100 = hits castle gate */
  progress: number;
  /** progress units per 100ms tick */
  speedPerTick: number;
  damageToWall: number;
  hitFlash: boolean;
}

interface LaserEffect {
  id: string;
  lane: 0 | 1 | 2;
  targetProgress: number;
  colorClass: string;
}

const MAX_WAVES = 5;
const WAVE_MONSTER_COUNTS = [4, 5, 6, 7, 8];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateDynamicMathQuestion(seedIdx: number): DefenseQuestion {
  const mode = seedIdx % 3;
  if (mode === 0) {
    const a = 6 + (seedIdx % 9);
    const b = 4 + ((seedIdx * 3) % 8);
    const ans = a * b;
    const rawChoices = [ans, ans + a, ans - b, ans + 4];
    const unique = Array.from(new Set(rawChoices.map((n) => Math.max(1, n))));
    while (unique.length < 4) unique.push(ans + unique.length * 3);
    const shuffled = shuffleArray(unique.slice(0, 4));
    return {
      id: `dyn-m-${Date.now()}-${seedIdx}`,
      deck: 'math',
      subjectTag: 'คณิตเร็ว',
      prompt: `${a} × ${b} มีค่าเท่ากับข้อใด?`,
      choices: shuffled.map(String) as [string, string, string, string],
      correctIndex: shuffled.indexOf(ans) as 0 | 1 | 2 | 3,
      hintShort: `${a} × ${b} = ${ans}`,
    };
  }
  if (mode === 1) {
    const pct = [10, 20, 25, 50][seedIdx % 4];
    const base = [80, 120, 160, 200, 240][(seedIdx * 2) % 5];
    const ans = Math.round((pct / 100) * base);
    const opts = shuffleArray([ans, ans + 10, Math.max(5, ans - 10), ans + 20]);
    return {
      id: `dyn-p-${Date.now()}-${seedIdx}`,
      deck: 'math',
      subjectTag: 'ร้อยละ',
      prompt: `${pct}% ของ ${base} เท่ากับข้อใด?`,
      choices: opts.map(String) as [string, string, string, string],
      correctIndex: opts.indexOf(ans) as 0 | 1 | 2 | 3,
      hintShort: `(${pct}/100) × ${base} = ${ans}`,
    };
  }
  const a = 15 + (seedIdx % 14);
  const b = 12 + ((seedIdx * 5) % 15);
  const ans = a + b;
  const opts = shuffleArray([ans, ans + 2, ans - 3, ans + 5]);
  return {
    id: `dyn-a-${Date.now()}-${seedIdx}`,
    deck: 'math',
    subjectTag: 'คณิตเร็ว',
    prompt: `${a} + ${b} มีค่าเท่ากับข้อใด?`,
    choices: opts.map(String) as [string, string, string, string],
    correctIndex: opts.indexOf(ans) as 0 | 1 | 2 | 3,
    hintShort: `${a} + ${b} = ${ans}`,
  };
}

export const CastleDefenseGame: React.FC<CastleDefenseGameProps> = ({
  initialDeck,
  bestCastleWave,
  onComplete,
  onExit,
}) => {
  const [deckKey, setDeckKey] = useState<CastleDeckKey>(initialDeck);
  const [phase, setPhase] = useState<'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER'>('TITLE_MENU');

  // Battlefield state
  const [wave, setWave] = useState(1);
  const [castleHp, setCastleHp] = useState(100);
  const [mana, setMana] = useState(25);
  const [monsters, setMonsters] = useState<ActiveMonster[]>([]);
  const [selectedMonsterId, setSelectedMonsterId] = useState<string | null>(null);
  const [freezeTicksLeft, setFreezeTicksLeft] = useState(0);
  const [laserEffects, setLaserEffects] = useState<LaserEffect[]>([]);
  const [wallShake, setWallShake] = useState(false);

  // Scoring & stats
  const [monstersDefeated, setMonstersDefeated] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [activeSec, setActiveSec] = useState(0);
  const [pausedSec, setPausedSec] = useState(0);
  const [victory, setVictory] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    kind: 'hit' | 'miss' | 'ability' | 'wave';
    text: string;
  } | null>(null);

  // Question queue
  const [questionPool, setQuestionPool] = useState<DefenseQuestion[]>([]);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [answerLockMs, setAnswerLockMs] = useState(false);
  const [lastPickedChoice, setLastPickedChoice] = useState<{
    index: number;
    correct: boolean;
  } | null>(null);

  // Mutable refs for crisp physics tick without stale closures
  const spawnRemainingRef = useRef(0);
  const spawnCooldownTicksRef = useRef(0);
  const waveRef = useRef(1);
  const freezeTicksRef = useRef(0);
  const completedRef = useRef(false);
  const statsRef = useRef({
    wavesCleared: 0,
    monstersDefeated: 0,
    totalAttempted: 0,
    correctCount: 0,
    maxCombo: 0,
    castleHp: 100,
    activeSec: 0,
    pausedSec: 0,
  });

  const currentDeckMeta = useMemo(
    () => CASTLE_DECK_META.find((d) => d.key === deckKey) ?? CASTLE_DECK_META[0],
    [deckKey]
  );

  const buildDeckQueue = useCallback((key: CastleDeckKey): DefenseQuestion[] => {
    const filtered =
      key === 'all'
        ? DEFENSE_QUESTION_BANK
        : DEFENSE_QUESTION_BANK.filter((q) => q.deck === key);
    return shuffleArray(filtered);
  }, []);

  const currentQuestion = useMemo(() => {
    if (questionPool.length === 0) return DEFENSE_QUESTION_BANK[0];
    if (questionIdx < questionPool.length) return questionPool[questionIdx];
    return generateDynamicMathQuestion(questionIdx);
  }, [questionPool, questionIdx]);

  // Auto-resolve target monster (player-selected or closest to castle wall)
  const targetedMonster = useMemo(() => {
    if (monsters.length === 0) return null;
    if (selectedMonsterId) {
      const found = monsters.find((m) => m.id === selectedMonsterId);
      if (found) return found;
    }
    return monsters.reduce((closest, m) => (m.progress > closest.progress ? m : closest), monsters[0]);
  }, [monsters, selectedMonsterId]);

  const finishGame = useCallback(
    (didWin: boolean, finalWavesCleared: number, finalHp: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setVictory(didWin);
      setPhase('GAME_OVER');

      if (didWin) {
        playVictoryFanfare();
      } else {
        playWrongBuzz();
      }

      const s = statsRef.current;
      const accuracy =
        s.totalAttempted > 0 ? Math.round((s.correctCount / s.totalAttempted) * 100) : 0;

      const killCoins = s.monstersDefeated * 4;
      const waveBonus = finalWavesCleared * 12;
      const comboBonus = Math.min(35, s.maxCombo * 3);
      const victoryBonus = didWin ? 30 : 0;
      const accuracyBonus = accuracy >= 80 && s.totalAttempted >= 5 ? 15 : 0;
      const totalCoins = Math.max(
        s.monstersDefeated > 0 ? 10 : 0,
        killCoins + waveBonus + comboBonus + victoryBonus + accuracyBonus
      );
      const totalXp = Math.max(
        10,
        s.monstersDefeated * 6 + finalWavesCleared * 18 + (didWin ? 40 : 0)
      );

      const breakdown: CoinBreakdownItem[] = [];
      if (killCoins > 0) {
        breakdown.push({
          label: `กำจัดมอนสเตอร์ (${s.monstersDefeated} ตัว × 4)`,
          coins: killCoins,
        });
      }
      if (waveBonus > 0) {
        breakdown.push({
          label: `โบนัสผ่านคลื่น (${finalWavesCleared} คลื่น × 12)`,
          coins: waveBonus,
        });
      }
      if (comboBonus > 0) {
        breakdown.push({
          label: `โบนัสคอมโบสูงสุด x${s.maxCombo}`,
          coins: comboBonus,
        });
      }
      if (victoryBonus > 0) {
        breakdown.push({
          label: 'โบนัสปกป้องป้อมครบ 5 คลื่นสำเร็จ!',
          coins: victoryBonus,
        });
      }
      if (accuracyBonus > 0) {
        breakdown.push({
          label: `โบนัสยิงแม่นยำ (${accuracy}%)`,
          coins: accuracyBonus,
        });
      }

      onComplete({
        deckKey,
        deckTitleTh: currentDeckMeta.titleTh,
        wavesCleared: finalWavesCleared,
        monstersDefeated: s.monstersDefeated,
        totalAttempted: s.totalAttempted,
        correctCount: s.correctCount,
        accuracy,
        maxCombo: s.maxCombo,
        castleHpRemaining: finalHp,
        victory: didWin,
        activeSec: Math.max(1, s.activeSec),
        pausedSec: s.pausedSec,
        coinsEarned: totalCoins,
        xpEarned: totalXp,
        coinBreakdown: breakdown,
      });
    },
    [currentDeckMeta.titleTh, deckKey, onComplete]
  );

  const spawnOneMonster = useCallback((waveNum: number, isBossSlot: boolean): ActiveMonster => {
    const lane = (Math.floor(Math.random() * 3) as 0 | 1 | 2);
    const baseSpeed = 0.52 + (waveNum - 1) * 0.08;
    if (isBossSlot) {
      return {
        id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        lane,
        kind: 'boss',
        nameTh: `บอสคลื่น ${waveNum}`,
        hp: 2,
        maxHp: 2,
        progress: 4,
        speedPerTick: baseSpeed * 0.72,
        damageToWall: 28,
        hitFlash: false,
      };
    }
    const isFast = Math.random() < 0.35;
    return {
      id: `mon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      lane,
      kind: isFast ? 'slime' : 'golem',
      nameTh: isFast ? 'สไลม์สายฟ้า' : 'โกเล็มโจทย์',
      hp: 1,
      maxHp: 1,
      progress: 4,
      speedPerTick: isFast ? baseSpeed * 1.18 : baseSpeed,
      damageToWall: isFast ? 15 : 20,
      hitFlash: false,
    };
  }, []);

  const startNewGame = useCallback(
    (chosenDeck: CastleDeckKey = deckKey) => {
      completedRef.current = false;
      setDeckKey(chosenDeck);
      const qList = buildDeckQueue(chosenDeck);
      setQuestionPool(qList);
      setQuestionIdx(0);
      setWave(1);
      waveRef.current = 1;
      setCastleHp(100);
      setMana(25);
      setMonstersDefeated(0);
      setCorrectCount(0);
      setTotalAttempted(0);
      setCombo(0);
      setMaxCombo(0);
      setActiveSec(0);
      setPausedSec(0);
      setVictory(false);
      setFreezeTicksLeft(0);
      freezeTicksRef.current = 0;
      setLaserEffects([]);
      setSelectedMonsterId(null);
      setLastPickedChoice(null);
      setAnswerLockMs(false);
      setFeedbackBanner({
        kind: 'wave',
        text: 'คลื่นที่ 1 เริ่มแล้ว! ตอบคำถามเพื่อยิงปืนใหญ่คริสตัลสกัดมอนสเตอร์',
      });

      statsRef.current = {
        wavesCleared: 0,
        monstersDefeated: 0,
        totalAttempted: 0,
        correctCount: 0,
        maxCombo: 0,
        castleHp: 100,
        activeSec: 0,
        pausedSec: 0,
      };

      // Spawn first monster immediately so action starts right away
      const firstMonster = spawnOneMonster(1, false);
      setMonsters([firstMonster]);
      spawnRemainingRef.current = WAVE_MONSTER_COUNTS[0] - 1;
      spawnCooldownTicksRef.current = 26;
      setPhase('PLAYING');
    },
    [buildDeckQueue, deckKey, spawnOneMonster]
  );

  // Active & Pause second clock
  useEffect(() => {
    if (phase !== 'PLAYING' && phase !== 'PAUSED') return;
    const timer = window.setInterval(() => {
      if (phase === 'PLAYING') {
        setActiveSec((prev) => {
          const next = prev + 1;
          statsRef.current.activeSec = next;
          return next;
        });
      } else if (phase === 'PAUSED') {
        setPausedSec((prev) => {
          const next = prev + 1;
          statsRef.current.pausedSec = next;
          return next;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  // 100ms 2D Lane Physics & Wave Spawner Loop
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const loop = window.setInterval(() => {
      if (completedRef.current) return;

      // Freeze countdown
      const isFrozen = freezeTicksRef.current > 0;
      if (isFrozen) {
        freezeTicksRef.current = Math.max(0, freezeTicksRef.current - 1);
        setFreezeTicksLeft(freezeTicksRef.current);
      }

      // Advance existing monsters & detect wall breaches
      let totalWallDamage = 0;
      setMonsters((prev) => {
        const survivors: ActiveMonster[] = [];
        for (const m of prev) {
          const step = isFrozen ? m.speedPerTick * 0.08 : m.speedPerTick;
          const nextProgress = m.progress + step;
          if (nextProgress >= 96) {
            totalWallDamage += m.damageToWall;
          } else {
            survivors.push({ ...m, progress: nextProgress, hitFlash: false });
          }
        }

        // Spawn next monster if queue remains
        if (spawnRemainingRef.current > 0) {
          spawnCooldownTicksRef.current -= 1;
          if (spawnCooldownTicksRef.current <= 0 && survivors.length < 5) {
            const isBossSlot = spawnRemainingRef.current === 1 && waveRef.current >= 2;
            survivors.push(spawnOneMonster(waveRef.current, isBossSlot));
            spawnRemainingRef.current -= 1;
            spawnCooldownTicksRef.current = Math.max(16, 30 - waveRef.current * 2);
          }
        }

        // Wave clear check: no remaining spawns & no monsters left
        if (spawnRemainingRef.current === 0 && survivors.length === 0) {
          const clearedWave = waveRef.current;
          statsRef.current.wavesCleared = Math.max(statsRef.current.wavesCleared, clearedWave);
          if (clearedWave >= MAX_WAVES) {
            window.setTimeout(() => {
              finishGame(true, MAX_WAVES, statsRef.current.castleHp);
            }, 120);
          } else {
            const nextWave = clearedWave + 1;
            waveRef.current = nextWave;
            setWave(nextWave);
            playPowerUpSound();
            setFeedbackBanner({
              kind: 'wave',
              text: `ผ่านคลื่นที่ ${clearedWave} แล้ว! เตรียมรับมือคลื่นที่ ${nextWave}/${MAX_WAVES}`,
            });
            const starter = spawnOneMonster(nextWave, false);
            survivors.push(starter);
            spawnRemainingRef.current = WAVE_MONSTER_COUNTS[nextWave - 1] - 1;
            spawnCooldownTicksRef.current = 24;
          }
        }

        return survivors;
      });

      if (totalWallDamage > 0) {
        playTickUrgent();
        setWallShake(true);
        window.setTimeout(() => setWallShake(false), 320);
        setCombo(0);
        setCastleHp((prevHp) => {
          const nextHp = Math.max(0, prevHp - totalWallDamage);
          statsRef.current.castleHp = nextHp;
          if (nextHp <= 0) {
            window.setTimeout(() => {
              finishGame(false, statsRef.current.wavesCleared, 0);
            }, 120);
          }
          return nextHp;
        });
        setFeedbackBanner({
          kind: 'miss',
          text: `กำแพงป้อมถูกโจมตี -${totalWallDamage} HP! รีบยิงตัวที่ใกล้กำแพงสุด`,
        });
      }
    }, 100);

    return () => window.clearInterval(loop);
  }, [finishGame, phase, spawnOneMonster]);

  const fireLaserVisual = useCallback((lane: 0 | 1 | 2, targetProgress: number, colorClass: string) => {
    const lid = `las-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setLaserEffects((prev) => [...prev, { id: lid, lane, targetProgress, colorClass }]);
    window.setTimeout(() => {
      setLaserEffects((prev) => prev.filter((item) => item.id !== lid));
    }, 280);
  }, []);

  const handleAnswerChoice = useCallback(
    (choiceIdx: number) => {
      if (phase !== 'PLAYING' || answerLockMs) return;
      const isCorrect = choiceIdx === currentQuestion.correctIndex;
      setAnswerLockMs(true);
      setLastPickedChoice({ index: choiceIdx, correct: isCorrect });

      setTotalAttempted((prev) => {
        const next = prev + 1;
        statsRef.current.totalAttempted = next;
        return next;
      });

      if (isCorrect) {
        playCorrectChime();
        setCorrectCount((prev) => {
          const next = prev + 1;
          statsRef.current.correctCount = next;
          return next;
        });
        const nextCombo = combo + 1;
        setCombo(nextCombo);
        setMaxCombo((prev) => {
          const best = Math.max(prev, nextCombo);
          statsRef.current.maxCombo = best;
          return best;
        });

        const manaGain = nextCombo >= 3 ? 18 : 12;
        setMana((prev) => Math.min(100, prev + manaGain));

        const target = targetedMonster;
        if (target) {
          fireLaserVisual(target.lane, target.progress, 'bg-sky-400');
          const damage = nextCombo >= 5 ? 2 : 1;
          let defeatedNow = false;
          setMonsters((prev) => {
            const updated: ActiveMonster[] = [];
            for (const m of prev) {
              if (m.id === target.id) {
                const remainHp = m.hp - damage;
                if (remainHp <= 0) {
                  defeatedNow = true;
                } else {
                  updated.push({
                    ...m,
                    hp: remainHp,
                    progress: Math.max(4, m.progress - 12),
                    hitFlash: true,
                  });
                }
              } else {
                updated.push(m);
              }
            }
            return updated;
          });

          if (defeatedNow) {
            setMonstersDefeated((prev) => {
              const next = prev + 1;
              statsRef.current.monstersDefeated = next;
              return next;
            });
            setSelectedMonsterId(null);
            setFeedbackBanner({
              kind: 'hit',
              text:
                nextCombo >= 5
                  ? `คริติคอลคอมโบ x${nextCombo}! ทำลาย ${target.nameTh} ทันที (+${manaGain} Mana)`
                  : `ยิงโดนเต็มเป้า! กำจัด ${target.nameTh} (+${manaGain} Mana)`,
            });
          } else {
            setFeedbackBanner({
              kind: 'hit',
              text: `เจาะเกราะ ${target.nameTh} และผลักถอยหลัง! ยิงซ้ำอีก 1 นัด`,
            });
          }
        }
      } else {
        playWrongBuzz();
        setCombo(0);
        // Push targeted monster slightly forward on wrong shot
        const target = targetedMonster;
        if (target) {
          setMonsters((prev) =>
            prev.map((m) =>
              m.id === target.id ? { ...m, progress: Math.min(93, m.progress + 7) } : m
            )
          );
        }
        setFeedbackBanner({
          kind: 'miss',
          text: `ยิงพลาด! คำตอบที่ถูกคือ “${currentQuestion.choices[currentQuestion.correctIndex]}” — ${currentQuestion.hintShort}`,
        });
      }

      window.setTimeout(() => {
        setQuestionIdx((prev) => prev + 1);
        setLastPickedChoice(null);
        setAnswerLockMs(false);
      }, isCorrect ? 220 : 520);
    },
    [answerLockMs, combo, currentQuestion, fireLaserVisual, phase, targetedMonster]
  );

  // Tactical Mana Abilities
  const handleCastFreeze = useCallback(() => {
    if (phase !== 'PLAYING' || mana < 30) return;
    setMana((prev) => prev - 30);
    freezeTicksRef.current = 45; // 4.5 seconds
    setFreezeTicksLeft(45);
    playPowerUpSound();
    setFeedbackBanner({
      kind: 'ability',
      text: 'เปิดใช้คาถาแช่แข็ง! มอนสเตอร์ทุกเลนหยุดชะงัก 4.5 วินาที',
    });
  }, [mana, phase]);

  const handleCastRepair = useCallback(() => {
    if (phase !== 'PLAYING' || mana < 35 || castleHp >= 100) return;
    setMana((prev) => prev - 35);
    setCastleHp((prev) => {
      const next = Math.min(100, prev + 25);
      statsRef.current.castleHp = next;
      return next;
    });
    playPowerUpSound();
    setFeedbackBanner({
      kind: 'ability',
      text: 'ซ่อมแซมกำแพงป้อมสำเร็จ! ฟื้นฟู +25 HP',
    });
  }, [castleHp, mana, phase]);

  const handleCastOverdrive = useCallback(() => {
    if (phase !== 'PLAYING' || mana < 50 || monsters.length === 0) return;
    setMana((prev) => prev - 50);
    playPowerUpSound();

    // Blast the 2 closest monsters
    const sorted = [...monsters].sort((a, b) => b.progress - a.progress);
    const victims = sorted.slice(0, 2);
    const victimIds = new Set(victims.map((v) => v.id));
    for (const v of victims) {
      fireLaserVisual(v.lane, v.progress, 'bg-amber-400');
    }
    setMonsters((prev) => prev.filter((m) => !victimIds.has(m.id)));
    setMonstersDefeated((prev) => {
      const next = prev + victims.length;
      statsRef.current.monstersDefeated = next;
      return next;
    });
    setSelectedMonsterId(null);
    setFeedbackBanner({
      kind: 'ability',
      text: `ปืนใหญ่กวาดล้าง! ทำลายมอนสเตอร์แนวหน้าพร้อมกัน ${victims.length} ตัว`,
    });
  }, [fireLaserVisual, mana, monsters, phase]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase === 'TITLE_MENU' || phase === 'GAME_OVER') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setPhase((prev) => (prev === 'PLAYING' ? 'PAUSED' : 'PLAYING'));
        return;
      }
      if (phase !== 'PLAYING') return;
      if (e.key === '1') handleAnswerChoice(0);
      else if (e.key === '2') handleAnswerChoice(1);
      else if (e.key === '3') handleAnswerChoice(2);
      else if (e.key === '4') handleAnswerChoice(3);
      else if (e.key.toLowerCase() === 'f') handleCastFreeze();
      else if (e.key.toLowerCase() === 'r') handleCastRepair();
      else if (e.key.toLowerCase() === 'q') handleCastOverdrive();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleAnswerChoice, handleCastFreeze, handleCastOverdrive, handleCastRepair, phase]);

  const hpStatusLabel =
    castleHp >= 65 ? 'มั่นคง' : castleHp >= 35 ? 'เสียหาย' : 'วิกฤต!';
  const hpBarColor =
    castleHp >= 65 ? 'bg-emerald-500' : castleHp >= 35 ? 'bg-amber-500' : 'bg-rose-500';
  const accuracyPct =
    totalAttempted > 0 ? Math.round((correctCount / totalAttempted) * 100) : 100;

  // --- TITLE MENU ---
  if (phase === 'TITLE_MENU') {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 mb-4 whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          กลับหน้าหลักลานเกม
        </button>

        <div className="rounded-3xl bg-white border border-slate-200 overflow-hidden shadow-sm">
          <div className="relative h-56 sm:h-64 bg-slate-900 overflow-hidden">
            <img
              src={CASTLE_DEFENSE_IMAGE_SRC}
              alt="ป้องกันป้อมปราการความรู้"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center opacity-90"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/40 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  2D LANE STRATEGY · 5 WAVES
                </p>
                <h1 className="text-2xl sm:text-3xl font-black text-white mt-1">
                  ป้องกันป้อมปราการความรู้
                </h1>
                <p className="text-sm text-slate-200 mt-1 max-w-2xl">
                  ตอบคำถามยิงปืนใหญ่คริสตัลสกัดทัพมอนสเตอร์ทั้ง 3 เลน เก็บ Mana ใช้คาถาแช่แข็ง ซ่อมกำแพง หรือยิงกวาดล้าง!
                </p>
              </div>
              <div className="rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 px-4 py-2.5 text-right">
                <div className="text-[11px] font-semibold text-sky-200">สถิติสูงสุดของคุณ</div>
                <div className="text-xl font-black text-white tabular-nums">
                  คลื่นที่ {bestCastleWave}/{MAX_WAVES}
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-6">
            <div>
              <h2 className="text-sm font-bold text-slate-800 mb-3">เลือกกองกำลังข้อสอบประจำป้อม</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {CASTLE_DECK_META.map((deck) => {
                  const selected = deckKey === deck.key;
                  return (
                    <button
                      key={deck.key}
                      type="button"
                      onClick={() => setDeckKey(deck.key)}
                      className={`text-left rounded-2xl p-4 border-2 transition-all ${
                        selected
                          ? 'border-sky-600 bg-sky-50/70 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold text-slate-900 text-sm">{deck.titleTh}</div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {deck.subtitleTh}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 rounded-2xl p-4 border border-slate-200">
              <div className="flex items-start gap-2.5">
                <Snowflake className="w-5 h-5 text-cyan-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-slate-900">แช่แข็งคลื่น (30 Mana · F)</div>
                  <p className="text-xs text-slate-600">หยุดมอนสเตอร์ทุกเลน 4.5 วินาที</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Wrench className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-slate-900">ซ่อมกำแพง (35 Mana · R)</div>
                  <p className="text-xs text-slate-600">ฟื้นพลังกำแพงป้อม +25 HP</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Zap className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-slate-900">ปืนใหญ่กวาดล้าง (50 Mana · Q)</div>
                  <p className="text-xs text-slate-600">ทำลายมอนสเตอร์หน้าสุด 2 ตัวทันที</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500">
                รองรับคีย์บอร์ด: กด <span className="font-bold text-slate-700">1–4</span> เลือกคำตอบ ·{' '}
                <span className="font-bold text-slate-700">Space</span> หยุดพักชั่วคราว
              </p>
              <button
                type="button"
                onClick={() => startNewGame(deckKey)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm shadow-sm transition-colors whitespace-nowrap"
              >
                <Shield className="w-4 h-4" />
                เริ่มป้องกันป้อมปราการ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- GAME OVER / VICTORY RECEIPT ---
  if (phase === 'GAME_OVER') {
    const killCoins = monstersDefeated * 4;
    const waveBonus = statsRef.current.wavesCleared * 12;
    const comboBonus = Math.min(35, maxCombo * 3);
    const victoryBonus = victory ? 30 : 0;
    const accuracyBonus = accuracyPct >= 80 && totalAttempted >= 5 ? 15 : 0;
    const totalCoins = Math.max(
      monstersDefeated > 0 ? 10 : 0,
      killCoins + waveBonus + comboBonus + victoryBonus + accuracyBonus
    );

    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6">
        <div className="rounded-3xl bg-white border border-slate-200 shadow-sm overflow-hidden">
          <div
            className={`px-6 py-6 text-white ${
              victory
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600'
                : 'bg-gradient-to-r from-slate-800 to-slate-900'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                <Trophy className="w-6 h-6 text-amber-300" />
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-white/80">
                  {currentDeckMeta.titleTh}
                </p>
                <h2 className="text-2xl font-black">
                  {victory
                    ? 'ปกป้องป้อมปราการสำเร็จครบ 5 คลื่น!'
                    : `กำแพงป้อมแตกที่คลื่นที่ ${wave}/${MAX_WAVES}`}
                </h2>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-center">
                <div className="text-xs text-slate-500 font-semibold">ผ่านคลื่น</div>
                <div className="text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                  {statsRef.current.wavesCleared}/{MAX_WAVES}
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-center">
                <div className="text-xs text-slate-500 font-semibold">กำจัดมอนสเตอร์</div>
                <div className="text-2xl font-black text-sky-700 tabular-nums mt-0.5">
                  {monstersDefeated}
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-center">
                <div className="text-xs text-slate-500 font-semibold">ความแม่นยำ</div>
                <div className="text-2xl font-black text-emerald-700 tabular-nums mt-0.5">
                  {accuracyPct}%
                </div>
              </div>
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-center">
                <div className="text-xs text-amber-800 font-semibold">เหรียญที่ได้รับ</div>
                <div className="text-2xl font-black text-amber-700 tabular-nums mt-0.5">
                  +{totalCoins}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-amber-500" />
                  ใบเสร็จเหรียญและเวลาเล่นรอบนี้
                </span>
                <span className="tabular-nums text-slate-500">
                  เล่น {activeSec} วิ · พัก {pausedSec} วิ · คอมโบสูงสุด x{maxCombo}
                </span>
              </div>
              <div className="divide-y divide-slate-200 text-xs">
                {killCoins > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">กำจัดมอนสเตอร์ ({monstersDefeated} ตัว × 4)</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{killCoins}</span>
                  </div>
                )}
                {waveBonus > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">
                      โบนัสผ่านคลื่น ({statsRef.current.wavesCleared} คลื่น × 12)
                    </span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{waveBonus}</span>
                  </div>
                )}
                {comboBonus > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">โบนัสคอมโบสูงสุด x{maxCombo}</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{comboBonus}</span>
                  </div>
                )}
                {victoryBonus > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">โบนัสปกป้องป้อมครบ 5 คลื่น</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{victoryBonus}</span>
                  </div>
                )}
                {accuracyBonus > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">โบนัสความแม่นยำสูง ({accuracyPct}%)</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{accuracyBonus}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onExit}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold text-sm whitespace-nowrap"
              >
                กลับลานเกม
              </button>
              <button
                type="button"
                onClick={() => startNewGame(deckKey)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                เล่นอีกรอบ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- ACTIVE BATTLEFIELD & PAUSE OVERLAY ---
  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 space-y-3.5">
      {/* Compact Top HUD */}
      <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setPhase((prev) => (prev === 'PLAYING' ? 'PAUSED' : 'PLAYING'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold whitespace-nowrap"
          >
            {phase === 'PAUSED' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {phase === 'PAUSED' ? 'เล่นต่อ' : 'พักเกม'}
          </button>
          <div>
            <div className="text-xs font-bold text-slate-500">คลื่นบุก</div>
            <div className="text-base font-black text-slate-900 tabular-nums">
              Wave {wave}/{MAX_WAVES}
            </div>
          </div>
        </div>

        {/* Castle HP Meter (with explicit text status — non-hue-only) */}
        <div className="flex-1 min-w-[180px] max-w-xs">
          <div className="flex items-center justify-between text-xs font-bold mb-1">
            <span className="inline-flex items-center gap-1 text-slate-700">
              <Shield className="w-3.5 h-3.5 text-sky-600" />
              ป้อมปราการ ({hpStatusLabel})
            </span>
            <span className="tabular-nums text-slate-900">{castleHp}/100 HP</span>
          </div>
          <div className="h-2.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${hpBarColor}`}
              style={{ width: `${castleHp}%` }}
            />
          </div>
        </div>

        {/* Mana, Kills, Combo, Clock */}
        <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
          <div className="px-2.5 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
            Mana {mana}/100
          </div>
          <div className="px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-600" />
            x{combo}
          </div>
          <div className="hidden sm:inline-flex items-center gap-1 text-slate-600">
            <Timer className="w-3.5 h-3.5" />
            {activeSec} วิ
          </div>
        </div>
      </div>

      {/* 2D 3-Lane Interactive Battlefield */}
      <div
        className={`relative rounded-3xl border-2 overflow-hidden transition-transform ${
          wallShake
            ? 'border-rose-500 translate-x-1'
            : freezeTicksLeft > 0
            ? 'border-cyan-400'
            : 'border-slate-300'
        } bg-gradient-to-r from-slate-800 via-emerald-950 to-slate-900`}
      >
        {/* Subtle sky & banner backdrop */}
        <div className="flex items-center justify-between px-4 py-2 bg-slate-950/70 border-b border-white/10 text-[11px] font-semibold text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-sky-400" />
            คลิกที่มอนสเตอร์เพื่อเปลี่ยนเป้าหมาย หรือระบบจะล็อกตัวใกล้กำแพงให้อัตโนมัติ
          </span>
          <span className="tabular-nums text-emerald-300">
            กำจัดแล้ว {monstersDefeated} ตัว
            {freezeTicksLeft > 0 ? ` · แช่แข็ง ${(freezeTicksLeft / 10).toFixed(1)} วิ` : ''}
          </span>
        </div>

        <div className="relative grid grid-cols-[84px_1fr] sm:grid-cols-[104px_1fr] min-h-[216px]">
          {/* Left Castle Wall & Crystal Turret */}
          <div className="relative bg-gradient-to-b from-slate-700 via-slate-800 to-slate-900 border-r-4 border-sky-400/70 flex flex-col items-center justify-between py-4 px-2 text-center select-none">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 border border-sky-400/50 flex items-center justify-center">
              <Shield className="w-5 h-5 text-sky-300" />
            </div>
            <div>
              <div className="text-[10px] font-bold text-sky-200 uppercase">Scholar Fort</div>
              <div className="text-sm font-black text-white tabular-nums">{castleHp}%</div>
            </div>
            <div className="text-[10px] font-semibold text-slate-300">ปืนคริสตัล</div>
          </div>

          {/* 3 Horizontal Defense Lanes */}
          <div className="relative flex flex-col justify-between divide-y divide-white/10">
            {([0, 1, 2] as const).map((laneIndex) => {
              const laneMonsters = monsters.filter((m) => m.lane === laneIndex);
              const laneLasers = laserEffects.filter((l) => l.lane === laneIndex);
              return (
                <div
                  key={laneIndex}
                  className={`relative h-[72px] flex items-center overflow-hidden ${
                    freezeTicksLeft > 0
                      ? 'bg-cyan-950/45'
                      : laneIndex === 1
                      ? 'bg-emerald-950/40'
                      : 'bg-emerald-900/25'
                  }`}
                >
                  {/* Cobblestone lane markers */}
                  <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-t border-dashed border-white/15 pointer-events-none" />
                  <span className="absolute right-2 top-1 text-[10px] font-bold text-white/30 select-none">
                    เลน {laneIndex + 1}
                  </span>

                  {/* Crystal Cannon Laser Beams */}
                  {laneLasers.map((laser) => (
                    <div
                      key={laser.id}
                      className={`absolute left-0 top-1/2 -translate-y-1/2 h-2 rounded-full ${laser.colorClass} opacity-90 shadow-lg pointer-events-none`}
                      style={{ width: `${Math.max(12, 100 - laser.targetProgress)}%` }}
                    />
                  ))}

                  {/* Monsters Marching Right-to-Left */}
                  {laneMonsters.map((m) => {
                    const isTargeted = targetedMonster?.id === m.id;
                    const leftPercent = Math.max(4, Math.min(94, 100 - m.progress));
                    const isDanger = m.progress >= 72;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMonsterId(m.id)}
                        style={{ left: `${leftPercent}%` }}
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex flex-col items-center group transition-transform duration-75 ${
                          m.hitFlash ? 'scale-110' : 'hover:scale-105'
                        }`}
                        title={`ล็อกเป้า ${m.nameTh}`}
                      >
                        {isTargeted && (
                          <span className="mb-0.5 px-1.5 py-0.5 rounded bg-sky-500 text-white text-[9px] font-black tracking-wide leading-none shadow">
                            ล็อกเป้า
                          </span>
                        )}
                        <div
                          className={`relative px-2.5 py-1.5 rounded-xl border-2 text-xs font-black shadow-md whitespace-nowrap flex items-center gap-1.5 ${
                            m.kind === 'boss'
                              ? 'bg-purple-900 border-amber-400 text-amber-100'
                              : m.kind === 'slime'
                              ? 'bg-amber-600 border-amber-200 text-white'
                              : 'bg-rose-700 border-rose-300 text-white'
                          } ${isTargeted ? 'ring-2 ring-sky-300 ring-offset-1 ring-offset-slate-900' : ''} ${
                            isDanger ? 'border-rose-400' : ''
                          }`}
                        >
                          <span>{m.kind === 'boss' ? '👑' : m.kind === 'slime' ? '⚡' : '🛡️'}</span>
                          <span>{m.nameTh}</span>
                          {m.maxHp > 1 && (
                            <span className="px-1 rounded bg-black/35 text-[10px] tabular-nums">
                              {m.hp}/{m.maxHp}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Pause Overlay inside Arena */}
        {phase === 'PAUSED' && (
          <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4 z-20">
            <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-xl">
              <div className="w-12 h-12 rounded-2xl bg-sky-100 text-sky-700 mx-auto flex items-center justify-center">
                <Pause className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">หยุดพักเกมชั่วคราว</h3>
                <p className="text-xs text-slate-600 mt-1">
                  มอนสเตอร์หยุดเดินแล้ว (เวลาพักสะสม {pausedSec} วิ)
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => setPhase('PLAYING')}
                  className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm"
                >
                  เล่นต่อทันที
                </button>
                <button
                  type="button"
                  onClick={() => startNewGame(deckKey)}
                  className="w-full py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold text-xs"
                >
                  เริ่มคลื่นที่ 1 ใหม่
                </button>
                <button
                  type="button"
                  onClick={onExit}
                  className="w-full py-2 rounded-xl text-rose-600 hover:bg-rose-50 font-semibold text-xs"
                >
                  ออกจากโหมดนี้
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Tactical Ability Bar */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={handleCastFreeze}
          disabled={phase !== 'PLAYING' || mana < 30}
          className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-bold transition-colors disabled:opacity-45 bg-cyan-50 border-cyan-300 text-cyan-900 hover:bg-cyan-100 whitespace-nowrap"
        >
          <Snowflake className="w-4 h-4 text-cyan-600 shrink-0" />
          <span className="truncate">แช่แข็ง (30 Mana · F)</span>
        </button>
        <button
          type="button"
          onClick={handleCastRepair}
          disabled={phase !== 'PLAYING' || mana < 35 || castleHp >= 100}
          className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-bold transition-colors disabled:opacity-45 bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
        >
          <Wrench className="w-4 h-4 text-emerald-600 shrink-0" />
          <span className="truncate">ซ่อมกำแพง (35 Mana · R)</span>
        </button>
        <button
          type="button"
          onClick={handleCastOverdrive}
          disabled={phase !== 'PLAYING' || mana < 50 || monsters.length === 0}
          className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-bold transition-colors disabled:opacity-45 bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100 whitespace-nowrap"
        >
          <Zap className="w-4 h-4 text-amber-600 shrink-0" />
          <span className="truncate">ยิงกวาด 2 ตัว (50 Mana · Q)</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs font-bold flex items-center gap-2 border ${
            feedbackBanner.kind === 'hit'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedbackBanner.kind === 'miss'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : feedbackBanner.kind === 'ability'
              ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>{feedbackBanner.text}</span>
        </div>
      )}

      {/* Rapid-Fire Question Cannon Console */}
      <div className="rounded-3xl bg-white border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-sky-700">
            ปืนใหญ่คำถาม · {currentQuestion.subjectTag}
          </span>
          <span className="text-xs font-semibold text-slate-500">
            เป้าหมาย: {targetedMonster ? targetedMonster.nameTh : 'กำลังรอศัตรู'}
          </span>
        </div>

        <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
          {currentQuestion.prompt}
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {currentQuestion.choices.map((choice, idx) => {
            const isPicked = lastPickedChoice?.index === idx;
            const isCorrectReveal = lastPickedChoice !== null && idx === currentQuestion.correctIndex;
            let btnStyle =
              'bg-slate-50 hover:bg-sky-50 border-slate-200 hover:border-sky-400 text-slate-900';
            if (isPicked && lastPickedChoice.correct) {
              btnStyle = 'bg-emerald-600 border-emerald-600 text-white';
            } else if (isPicked && !lastPickedChoice.correct) {
              btnStyle = 'bg-rose-600 border-rose-600 text-white';
            } else if (isCorrectReveal) {
              btnStyle = 'bg-emerald-50 border-emerald-500 text-emerald-900';
            }

            return (
              <button
                key={`${currentQuestion.id}-${idx}`}
                type="button"
                disabled={phase !== 'PLAYING' || answerLockMs}
                onClick={() => handleAnswerChoice(idx)}
                className={`flex items-center justify-between gap-3 text-left px-4 py-3.5 rounded-2xl border-2 font-bold text-sm transition-all ${btnStyle}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${
                      isPicked
                        ? 'bg-white/20 text-white'
                        : 'bg-white border border-slate-300 text-slate-700'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="truncate">{choice}</span>
                </div>
                {isPicked && lastPickedChoice.correct && <Check className="w-4 h-4 shrink-0" />}
                {isPicked && !lastPickedChoice.correct && <X className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
