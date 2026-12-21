import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Coins,
  Compass,
  Flame,
  KeyRound,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { MAZE_ESCAPE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import {
  playCoinCollect,
  playCorrectChime,
  playPowerUpSound,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';

export type MazeDeckKey = 'all' | 'math_sci' | 'eng_thai';

export interface ScholarMazeResult {
  deckKey: MazeDeckKey;
  deckTitleTh: string;
  floorsCleared: number;
  gatesUnlocked: number;
  chestsCollected: number;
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

interface ScholarMazeGameProps {
  initialDeck: MazeDeckKey;
  bestMazeFloor: number;
  petName: string;
  onComplete: (result: ScholarMazeResult) => void;
  onExit: () => void;
}

export const MAZE_DECK_META: Array<{
  key: MazeDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'เขาวงกตรวม 4 วิชา O-NET',
    subtitleTh: 'ไขประตูรหัสคณิต · วิทย์ · ไทย · อังกฤษ เก็บหีบลับ 5 ชั้น',
  },
  {
    key: 'math_sci',
    titleTh: 'เขาวงกตคณิต-วิทย์นักสำรวจ',
    subtitleTh: 'โจทย์ตรรกะ ตัวเลข เรขาคณิต ระบบร่างกาย และพลังงาน',
  },
  {
    key: 'eng_thai',
    titleTh: 'เขาวงกตภาษาไทย & อังกฤษ',
    subtitleTh: 'คำศัพท์ วลี บทสนทนา สำนวนสุภาษิต และหลักภาษาไทย',
  },
];

interface MazeQuestion {
  id: string;
  deck: 'math_sci' | 'eng_thai';
  subjectTag: string;
  prompt: string;
  choices: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanationTh: string;
}

const MAZE_QUESTIONS: MazeQuestion[] = [
  // --- MATH & SCIENCE (22) ---
  {
    id: 'mz-m1',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'ผลบวกของมุมภายในรูปสามเหลี่ยมทุกรูปเท่ากับกี่องศา?',
    choices: ['90°', '180°', '270°', '360°'],
    correctIndex: 1,
    explanationTh: 'รูปสามเหลี่ยมทุกรูปมีผลรวมมุมภายในเท่ากับ 180 องศาเสมอ',
  },
  {
    id: 'mz-m2',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'จำนวนใดต่อไปนี้เป็นจำนวนเฉพาะทั้งหมด?',
    choices: ['2, 3, 9', '3, 5, 7', '5, 7, 15', '7, 11, 21'],
    correctIndex: 1,
    explanationTh: '3, 5 และ 7 มีตัวประกอบเพียง 1 และตัวมันเอง (9, 15, 21 หารด้วย 3 ลงตัว)',
  },
  {
    id: 'mz-m3',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: '5/8 เขียนเป็นทศนิยมได้เท่ากับข้อใด?',
    choices: ['0.525', '0.58', '0.625', '0.68'],
    correctIndex: 2,
    explanationTh: '5 ÷ 8 = 0.625 (หรือ 1/8 = 0.125 คูณ 5 ได้ 0.625)',
  },
  {
    id: 'mz-m4',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'รูปสี่เหลี่ยมผืนผ้า กว้าง 7 ซม. ยาว 12 ซม. มีพื้นที่กี่ ตร.ซม.?',
    choices: ['38', '72', '84', '96'],
    correctIndex: 2,
    explanationTh: 'พื้นที่ = กว้าง × ยาว = 7 × 12 = 84 ตร.ซม.',
  },
  {
    id: 'mz-m5',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'รถแล่นด้วยความเร็ว 60 กม./ชม. ในเวลา 2 ชั่วโมง 30 นาที จะได้ระยะทางกี่ กม.?',
    choices: ['120 กม.', '140 กม.', '150 กม.', '180 กม.'],
    correctIndex: 2,
    explanationTh: '2.5 ชั่วโมง × 60 กม./ชม. = 150 กิโลเมตร',
  },
  {
    id: 'mz-m6',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'ถ้า 3y - 6 = 15 แล้วค่าของ y เท่ากับเท่าใด?',
    choices: ['5', '6', '7', '9'],
    correctIndex: 2,
    explanationTh: '3y = 15 + 6 = 21 ดังนั้น y = 21 ÷ 3 = 7',
  },
  {
    id: 'mz-m7',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: '2 ลิตร 450 มิลลิลิตร เท่ากับกี่มิลลิลิตร?',
    choices: ['245 มล.', '2,045 มล.', '2,450 มล.', '24,500 มล.'],
    correctIndex: 2,
    explanationTh: '1 ลิตร = 1,000 มล. ดังนั้น 2,000 + 450 = 2,450 มล.',
  },
  {
    id: 'mz-m8',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'แบบรูป 3, 7, 11, 15, ___ ตัวเลขถัดไปคือข้อใด?',
    choices: ['17', '18', '19', '21'],
    correctIndex: 2,
    explanationTh: 'เพิ่มขึ้นทีละ +4 ดังนั้น 15 + 4 = 19',
  },
  {
    id: 'mz-m9',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'ซื้อสมุด 4 เล่ม ราคาเล่มละ 18 บาท จ่ายธนบัตร 100 บาท จะได้เงินทอนกี่บาท?',
    choices: ['24 บาท', '28 บาท', '32 บาท', '38 บาท'],
    correctIndex: 1,
    explanationTh: '4 × 18 = 72 บาท เหลือเงินทอน 100 - 72 = 28 บาท',
  },
  {
    id: 'mz-m10',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: 'ค.ร.น. ของ 9 และ 12 คือข้อใด?',
    choices: ['18', '24', '36', '72'],
    correctIndex: 2,
    explanationTh: 'พหุคูณร่วมน้อยที่สุดของ 9 (9,18,27,36) และ 12 (12,24,36) คือ 36',
  },
  {
    id: 'mz-m11',
    deck: 'math_sci',
    subjectTag: 'คณิต',
    prompt: '40% ของ 150 มีค่าเท่ากับข้อใด?',
    choices: ['45', '50', '60', '75'],
    correctIndex: 2,
    explanationTh: '(40 / 100) × 150 = 60',
  },
  {
    id: 'mz-s1',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'อวัยวะใดทำหน้าที่สูบฉีดเลือดไปเลี้ยงส่วนต่างๆ ของร่างกาย?',
    choices: ['ปอด', 'หัวใจ', 'กระเพาะอาหาร', 'ตับอ่อน'],
    correctIndex: 1,
    explanationTh: 'หัวใจมี 4 ห้อง ทำหน้าที่สูบฉีดเลือดหมุนเวียนทั่วร่างกาย',
  },
  {
    id: 'mz-s2',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'ปรากฏการณ์รุ้งกินน้ำเกิดจากสมบัติใดของแสงเป็นสำคัญ?',
    choices: ['การหักเหและกระจายแสง', 'การดูดกลืนเสียง', 'การนำความร้อน', 'การถ่ายโอนประจุ'],
    correctIndex: 0,
    explanationTh: 'แสงอาทิตย์หักเหและกระจายผ่านละอองน้ำในอากาศเกิดเป็นสเปกตรัม 7 สี',
  },
  {
    id: 'mz-s3',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'สัตว์ชนิดใดจัดเป็นสัตว์เลี้ยงลูกด้วยนม?',
    choices: ['ปลาฉลาม', 'ค้างคาว', 'จระเข้', 'เพนกวิน'],
    correctIndex: 1,
    explanationTh: 'ค้างคาวออกลูกเป็นตัวและเลี้ยงลูกด้วยน้ำนม แม้จะบินได้ก็ตาม',
  },
  {
    id: 'mz-s4',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'เมื่อวางน้ำแข็งไว้กลางแดดแล้วเปลี่ยนเป็นน้ำ เรียกว่าการเปลี่ยนสถานะแบบใด?',
    choices: ['การควบแน่น', 'การหลอมเหลว', 'การระเหย', 'การแข็งตัว'],
    correctIndex: 1,
    explanationTh: 'ของแข็งเปลี่ยนเป็นของเหลวเมื่อได้รับความร้อนเรียกว่า การหลอมเหลว',
  },
  {
    id: 'mz-s5',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'ส่วนประกอบใดของพืชทำหน้าที่ลำเลียงน้ำและแร่ธาตุจากรากขึ้นสู่ใบ?',
    choices: ['ท่อลำเลียงน้ำ (ไซเล็ม)', 'ปากใบ', 'กลีบดอก', 'เกสรตัวผู้'],
    correctIndex: 0,
    explanationTh: 'ไซเล็ม (Xylem) ลำเลียงน้ำและแร่ธาตุ ส่วนโฟลเอ็ม (Phloem) ลำเลียงอาหาร',
  },
  {
    id: 'mz-s6',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'การเกิดสุริยุปราคาเกิดขึ้นเมื่อใด?',
    choices: ['ดวงจันทร์อยู่ระหว่างโลกกับดวงอาทิตย์', 'โลกอยู่ระหว่างดวงจันทร์กับดวงอาทิตย์', 'ดวงอาทิตย์อยู่ระหว่างโลกกับดวงจันทร์', 'เกิดเฉพาะเวลากลางคืน'],
    correctIndex: 0,
    explanationTh: 'สุริยุปราคาเกิดตอนกลางวัน เมื่อดวงจันทร์โคจรมาบังดวงอาทิตย์',
  },
  {
    id: 'mz-s7',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'ขั้วแม่เหล็กชนิดเดียวกัน (เหนือ-เหนือ) เมื่อนำมาใกล้กันจะเกิดผลอย่างไร?',
    choices: ['ดูดติดกันแน่น', 'ผลักออกจากกัน', 'ไม่เกิดแรงใดๆ', 'เปลี่ยนเป็นไฟฟ้า'],
    correctIndex: 1,
    explanationTh: 'ขั้วแม่เหล็กเหมือนกันจะผลักกัน ขั้วต่างกันจะดูดกัน',
  },
  {
    id: 'mz-s8',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'ในห่วงโซ่อาหาร "หญ้า → ตั๊กแตน → กบ → งู" สิ่งมีชีวิตใดเป็นผู้ผลิต?',
    choices: ['หญ้า', 'ตั๊กแตน', 'กบ', 'งู'],
    correctIndex: 0,
    explanationTh: 'พืชสีเขียวอย่างหญ้าสร้างอาหารเองได้จากการสังเคราะห์ด้วยแสงจึงเป็นผู้ผลิต',
  },
  {
    id: 'mz-s9',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'ดาวเคราะห์ดวงใดมีวงแหวนขนาดใหญ่ชัดเจนที่สุดในระบบสุริยะ?',
    choices: ['ดาวอังคาร', 'ดาวศุกร์', 'ดาวเสาร์', 'ดาวพุธ'],
    correctIndex: 2,
    explanationTh: 'ดาวเสาร์มีวงแหวนน้ำแข็งและฝุ่นหินขนาดใหญ่เด่นชัดที่สุด',
  },
  {
    id: 'mz-s10',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'วัสดุใดจัดเป็นฉนวนความร้อน (นำความร้อนได้ไม่ดี) เหมาะทำด้ามจับกระทะ?',
    choices: ['อะลูมิเนียม', 'ทองแดง', 'พลาสติกทนความร้อน / ไม้', 'เหล็กกล้า'],
    correctIndex: 2,
    explanationTh: 'ไม้และพลาสติกทนความร้อนเป็นฉนวนความร้อน ช่วยกันมือพอง',
  },
  {
    id: 'mz-s11',
    deck: 'math_sci',
    subjectTag: 'วิทย์',
    prompt: 'การแยกเกลือแกงออกจากน้ำเกลือให้ได้เกล็ดเกลือควรใช้วิธีใด?',
    choices: ['ใช้กระดาษกรอง', 'การระเหยแห้ง', 'ใช้แม่เหล็กดูด', 'การร่อนด้วยตะแกรง'],
    correctIndex: 1,
    explanationTh: 'เกลือละลายในน้ำ จึงต้องให้ความร้อนระเหยน้ำออกให้เหลือเกล็ดเกลือ',
  },

  // --- ENGLISH & THAI (22) ---
  {
    id: 'mz-e1',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'A: "How ___ does this pencil cost?" — B: "Ten baht."',
    choices: ['many', 'much', 'long', 'often'],
    correctIndex: 1,
    explanationTh: 'ถามราคาใช้ How much does it cost?',
  },
  {
    id: 'mz-e2',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'My father ___ a doctor at a big hospital.',
    choices: ['am', 'is', 'are', 'were'],
    correctIndex: 1,
    explanationTh: 'My father เป็นประธานเอกพจน์ ปัจจุบันใช้ is',
  },
  {
    id: 'mz-e3',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'Choose the correct plural (พหูพจน์) of "child".',
    choices: ['childs', 'childes', 'children', 'childrens'],
    correctIndex: 2,
    explanationTh: 'child (เด็ก 1 คน) เปลี่ยนรูปพหูพจน์เป็น children',
  },
  {
    id: 'mz-e4',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'We usually have breakfast ___ 7:00 a.m.',
    choices: ['in', 'on', 'at', 'under'],
    correctIndex: 2,
    explanationTh: 'ระบุเวลาเป็นนาฬิกาใช้คำบุพบท at',
  },
  {
    id: 'mz-e5',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'Which word means "สิ่งแวดล้อม"?',
    choices: ['Equipment', 'Environment', 'Excitement', 'Experiment'],
    correctIndex: 1,
    explanationTh: 'Environment แปลว่า สิ่งแวดล้อม',
  },
  {
    id: 'mz-e6',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'If you see the sign "NO LITTERING", what should you NOT do?',
    choices: ['Eat snacks', 'Throw trash on the ground', 'Take photos', 'Talk loudly'],
    correctIndex: 1,
    explanationTh: 'No littering หมายถึง ห้ามทิ้งขยะเรี่ยราด',
  },
  {
    id: 'mz-e7',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'Mount Everest is the ___ mountain in the world.',
    choices: ['high', 'higher', 'highest', 'most high'],
    correctIndex: 2,
    explanationTh: 'ขั้นสูงสุดมี the นำหน้า ใช้ highest',
  },
  {
    id: 'mz-e8',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'A: "Excuse me, may I borrow your ruler?" — B: "___"',
    choices: ['Sure, here you are.', 'Good night.', 'Nice to meet you.', 'I am ten years old.'],
    correctIndex: 0,
    explanationTh: 'Sure, here you are. แปลว่า ได้เลย นี่ครับ/ค่ะ',
  },
  {
    id: 'mz-e9',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'She ___ her homework last night.',
    choices: ['finish', 'finishes', 'finished', 'finishing'],
    correctIndex: 2,
    explanationTh: 'last night เป็นอดีต ใช้กริยาช่อง 2 (finished)',
  },
  {
    id: 'mz-e10',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: 'What is the synonym (คำความหมายใกล้เคียง) of "smart"?',
    choices: ['clever', 'sleepy', 'noisy', 'hungry'],
    correctIndex: 0,
    explanationTh: 'smart และ clever แปลว่า ฉลาด',
  },
  {
    id: 'mz-e11',
    deck: 'eng_thai',
    subjectTag: 'อังกฤษ',
    prompt: '___ you like to play football after school?',
    choices: ['Does', 'Do', 'Is', 'Are'],
    correctIndex: 1,
    explanationTh: 'ประธาน you ใน Present Simple ประโยคคำถามใช้ Do',
  },
  {
    id: 'mz-t1',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'สำนวน "เข็นครกขึ้นภูเขา" หมายถึงข้อใด?',
    choices: ['ทำงานที่ยากลำบากมาก', 'ช่วยกันทำงานจนสำเร็จ', 'พูดจาอ่อนหวาน', 'ชอบเที่ยวธรรมชาติ'],
    correctIndex: 0,
    explanationTh: 'หมายถึงการทำงานที่ยากเย็นแสนเข็ญเกินกำลัง',
  },
  {
    id: 'mz-t2',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'คำในข้อใดสะกดถูกต้องทุกคำ?',
    choices: ['สังเกตุ, รสชาติ', 'สังเกต, รสชาติ', 'สังเกต, รสชาด', 'สังเกตุ, รสชาต'],
    correctIndex: 1,
    explanationTh: 'ที่ถูกต้องคือ สังเกต (ไม่มีสระอุ) และ รสชาติ (ต เต่า สระอิ)',
  },
  {
    id: 'mz-t3',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'คำว่า "กราบพระ" มีอักษรควบแท้กี่คำ?',
    choices: ['0 คำ', '1 คำ', '2 คำ', '3 คำ'],
    correctIndex: 2,
    explanationTh: 'ทั้ง "กราบ" (กร) และ "พระ" (พร) เป็นคำควบกล้ำแท้ทั้งคู่',
  },
  {
    id: 'mz-t4',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'ข้อใดเป็นคำราชาศัพท์ของคำว่า "ป่วย / ไม่สบาย"?',
    choices: ['ทรงพระประชวร', 'ทรงพระสรวล', 'ทรงพระดำเนิน', 'ทรงพระกรุณา'],
    correctIndex: 0,
    explanationTh: 'ทรงพระประชวร = ป่วย, ทรงพระสรวล = หัวเราะ',
  },
  {
    id: 'mz-t5',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'คำว่า "พยัคฆ์" หมายถึงสัตว์ชนิดใด?',
    choices: ['ช้าง', 'ม้า', 'เสือ', 'นกยูง'],
    correctIndex: 2,
    explanationTh: 'พยัคฆ์ เป็นคำไวพจน์หมายถึง เสือ',
  },
  {
    id: 'mz-t6',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'ประโยค "ฝนตกหนักมากจนน้ำท่วมถนน" เป็นประโยคชนิดใด?',
    choices: ['ประโยคความเดียว', 'ประโยคความรวม', 'ประโยคความซ้อน', 'ประโยคคำสั่ง'],
    correctIndex: 2,
    explanationTh: 'มีคำเชื่อม "จน" บอกผล เป็นประโยคความซ้อน',
  },
  {
    id: 'mz-t7',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'สำนวน "ปิดทองหลังพระ" ตรงกับความหมายใด?',
    choices: ['ทำความดีโดยไม่หวังคำชมหรือโอ้อวด', 'ทำงานครึ่งๆ กลางๆ', 'ซื้อของราคาแพง', 'แอบหนีความรับผิดชอบ'],
    correctIndex: 0,
    explanationTh: 'หมายถึงการทำความดีอย่างเงียบๆ ไม่หวังผลตอบแทนหรือชื่อเสียง',
  },
  {
    id: 'mz-t8',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'คำว่า "กมล" เป็นคำไวพจน์ของคำใด?',
    choices: ['ดวงอาทิตย์', 'ดอกบัว / ใจ', 'ภูเขา', 'สายลม'],
    correctIndex: 1,
    explanationTh: 'กมล แปลว่า ดอกบัว หรือ จิตใจ',
  },
  {
    id: 'mz-t9',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'ข้อใดเป็นคำเป็นทุกคำ?',
    choices: ['รัก, นก, จด', 'มา, กิน, ลม', 'คิด, หยิบ, ตก', 'สุข, พบ, ตัด'],
    correctIndex: 1,
    explanationTh: 'มา (สระเสียงยาว), กิน (แม่กน), ลม (แม่กม) ล้วนเป็นคำเป็น',
  },
  {
    id: 'mz-t10',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'กลอนสุภาพ (กลอนแปด) 1 บท มีกี่วรรค?',
    choices: ['2 วรรค', '3 วรรค', '4 วรรค', '6 วรรค'],
    correctIndex: 2,
    explanationTh: 'กลอนแปด 1 บทมี 4 วรรค ได้แก่ สดับ รับ รอง ส่ง',
  },
  {
    id: 'mz-t11',
    deck: 'eng_thai',
    subjectTag: 'ไทย',
    prompt: 'คำว่า "สัปดาห์" อ่านออกเสียงอย่างไรจึงถูกต้อง?',
    choices: ['สับ-ดา', 'สับ-ปะ-ดา', 'สับ-พะ-ดา', 'สะ-ปะ-ดา'],
    correctIndex: 0,
    explanationTh: 'ตามพจนานุกรมราชบัณฑิตยสถาน อ่านว่า สับ-ดา',
  },
];

type TileChar = '#' | '.' | 'S' | 'G' | 'C' | 'T' | 'E';

interface MazeBlueprint {
  floor: number;
  titleTh: string;
  requiredKeys: number;
  rows: string[]; // 7x7 guaranteed-solvable blueprints
}

const MAZE_BLUEPRINTS: MazeBlueprint[] = [
  {
    floor: 1,
    titleTh: 'ชั้นที่ 1 · สวนหินนักปราชญ์',
    requiredKeys: 2,
    rows: [
      'S..#C.G',
      '##.#.#.',
      'C..G...',
      '.###.#.',
      '.T...#.',
      '.###.#.',
      '....G.E',
    ],
  },
  {
    floor: 2,
    titleTh: 'ชั้นที่ 2 · โถงอักขระโบราณ',
    requiredKeys: 2,
    rows: [
      'S.#C..T',
      '.#.#.##',
      '.G...G.',
      '##.#.#.',
      'C..#...',
      '.#.#G.#',
      '......E',
    ],
  },
  {
    floor: 3,
    titleTh: 'ชั้นที่ 3 · เขาวงกตคริสตัล',
    requiredKeys: 3,
    rows: [
      'S..G..C',
      '##.#.##',
      'T..#..G',
      '.#.#.#.',
      'C..G.#.',
      '##.#.#.',
      '....G.E',
    ],
  },
  {
    floor: 4,
    titleTh: 'ชั้นที่ 4 · หอคัมภีร์ลับ',
    requiredKeys: 3,
    rows: [
      'S.#..GC',
      '.#.#..#',
      '.G..T.#',
      '##.#.#.',
      'C...#G.',
      '.###.#.',
      '...G..E',
    ],
  },
  {
    floor: 5,
    titleTh: 'ชั้นที่ 5 · วิหารมหาปราชญ์',
    requiredKeys: 3,
    rows: [
      'S..#C.G',
      '.#.#.#.',
      '.G.T...',
      '.###.#.',
      '.C.#.G.',
      '##.#.##',
      '..G...E',
    ],
  },
];

const MAX_FLOORS = MAZE_BLUEPRINTS.length;
const MAX_TORCHES = 5;

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateFallbackMazeMath(idx: number): MazeQuestion {
  const a = 7 + (idx % 8);
  const b = 5 + ((idx * 3) % 7);
  const ans = a * b;
  const opts = shuffleArray([ans, ans + a, Math.max(1, ans - b), ans + 6]);
  return {
    id: `mz-dyn-${Date.now()}-${idx}`,
    deck: 'math_sci',
    subjectTag: 'คณิตเร็ว',
    prompt: `รหัสประตูโบราณ: ${a} × ${b} เท่ากับเท่าใด?`,
    choices: opts.map(String) as [string, string, string, string],
    correctIndex: opts.indexOf(ans) as 0 | 1 | 2 | 3,
    explanationTh: `${a} × ${b} = ${ans}`,
  };
}

function coordKey(r: number, c: number): string {
  return `${r},${c}`;
}

export const ScholarMazeGame: React.FC<ScholarMazeGameProps> = ({
  initialDeck,
  bestMazeFloor,
  petName,
  onComplete,
  onExit,
}) => {
  const [deckKey, setDeckKey] = useState<MazeDeckKey>(initialDeck);
  const [phase, setPhase] = useState<'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'GAME_OVER'>('TITLE_MENU');

  // Floor & Grid state
  const [floorIndex, setFloorIndex] = useState(0); // 0..4
  const [grid, setGrid] = useState<TileChar[][]>([]);
  const [playerPos, setPlayerPos] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [visitedTiles, setVisitedTiles] = useState<Set<string>>(() => new Set(['0,0']));
  const [keysOnFloor, setKeysOnFloor] = useState(0);
  const [torches, setTorches] = useState(MAX_TORCHES);

  // Active Knowledge Lock Gate challenge
  const [pendingGate, setPendingGate] = useState<{ r: number; c: number } | null>(null);
  const [questionPool, setQuestionPool] = useState<MazeQuestion[]>([]);
  const [questionIdx, setQuestionIdx] = useState(0);
  const [gateFeedback, setGateFeedback] = useState<{
    pickedIndex: number;
    isCorrect: boolean;
    explanation: string;
  } | null>(null);

  // Run stats
  const [gatesUnlocked, setGatesUnlocked] = useState(0);
  const [chestsCollected, setChestsCollected] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [activeSec, setActiveSec] = useState(0);
  const [pausedSec, setPausedSec] = useState(0);
  const [victory, setVictory] = useState(false);
  const [floorsCleared, setFloorsCleared] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string>(
    'เดินสำรวจเขาวงกต ไขประตูรหัสให้ครบกุญแจ แล้วเข้าประตูมิติสีทอง!'
  );
  const [imgFailed, setImgFailed] = useState(false);

  const completedRef = useRef(false);
  const statsRef = useRef({
    floorsCleared: 0,
    gatesUnlocked: 0,
    chestsCollected: 0,
    totalAttempted: 0,
    correctCount: 0,
    maxCombo: 0,
    activeSec: 0,
    pausedSec: 0,
  });

  const currentBlueprint = MAZE_BLUEPRINTS[floorIndex] ?? MAZE_BLUEPRINTS[0];
  const currentDeckMeta = useMemo(
    () => MAZE_DECK_META.find((d) => d.key === deckKey) ?? MAZE_DECK_META[0],
    [deckKey]
  );

  const currentQuestion = useMemo(() => {
    if (questionPool.length === 0) return MAZE_QUESTIONS[0];
    if (questionIdx < questionPool.length) return questionPool[questionIdx];
    return generateFallbackMazeMath(questionIdx);
  }, [questionPool, questionIdx]);

  const loadFloor = useCallback((idx: number) => {
    const bp = MAZE_BLUEPRINTS[idx] ?? MAZE_BLUEPRINTS[0];
    const parsed: TileChar[][] = bp.rows.map((row) => row.split('') as TileChar[]);
    let startR = 0;
    let startC = 0;
    for (let r = 0; r < parsed.length; r += 1) {
      for (let c = 0; c < parsed[r].length; c += 1) {
        if (parsed[r][c] === 'S') {
          startR = r;
          startC = c;
          parsed[r][c] = '.';
        }
      }
    }
    setFloorIndex(idx);
    setGrid(parsed);
    setPlayerPos({ r: startR, c: startC });
    setVisitedTiles(new Set([coordKey(startR, startC)]));
    setKeysOnFloor(0);
    setPendingGate(null);
    setGateFeedback(null);
    setStatusMessage(
      `${bp.titleTh} — เก็บกุญแจความรู้ให้ครบ ${bp.requiredKeys} ดอกเพื่อเปิดประตูมิติสีทอง!`
    );
  }, []);

  const finishRun = useCallback(
    (didWin: boolean, clearedCount: number) => {
      if (completedRef.current) return;
      completedRef.current = true;
      setVictory(didWin);
      setFloorsCleared(clearedCount);
      setPendingGate(null);
      setPhase('GAME_OVER');

      if (didWin || clearedCount >= 2) {
        playVictoryFanfare();
      } else {
        playWrongBuzz();
      }

      const s = statsRef.current;
      const accuracy =
        s.totalAttempted > 0 ? Math.round((s.correctCount / s.totalAttempted) * 100) : 0;

      const gateCoins = s.gatesUnlocked * 10;
      const chestCoins = s.chestsCollected * 12;
      const floorBonus = clearedCount * 15;
      const comboBonus = Math.min(30, s.maxCombo * 4);
      const victoryBonus = didWin ? 40 : 0;
      const totalCoins = Math.max(
        s.gatesUnlocked > 0 || s.chestsCollected > 0 ? 12 : 0,
        gateCoins + chestCoins + floorBonus + comboBonus + victoryBonus
      );
      const totalXp = Math.max(
        10,
        s.gatesUnlocked * 12 + clearedCount * 22 + s.chestsCollected * 6 + (didWin ? 45 : 0)
      );

      const coinBreakdown: CoinBreakdownItem[] = [];
      if (gateCoins > 0) {
        coinBreakdown.push({
          label: `ไขประตูรหัสสำเร็จ (${s.gatesUnlocked} ประตู × 10)`,
          coins: gateCoins,
        });
      }
      if (chestCoins > 0) {
        coinBreakdown.push({
          label: `เก็บหีบสมบัติลับในเขาวงกต (${s.chestsCollected} หีบ × 12)`,
          coins: chestCoins,
        });
      }
      if (floorBonus > 0) {
        coinBreakdown.push({
          label: `โบนัสผ่านชั้นเขาวงกต (${clearedCount} ชั้น × 15)`,
          coins: floorBonus,
        });
      }
      if (comboBonus > 0) {
        coinBreakdown.push({
          label: `โบนัสคอมโบไขรหัส x${s.maxCombo}`,
          coins: comboBonus,
        });
      }
      if (victoryBonus > 0) {
        coinBreakdown.push({
          label: 'โบนัสพิชิตเขาวงกตมหาปราชญ์ครบ 5 ชั้น!',
          coins: victoryBonus,
        });
      }

      onComplete({
        deckKey,
        deckTitleTh: currentDeckMeta.titleTh,
        floorsCleared: clearedCount,
        gatesUnlocked: s.gatesUnlocked,
        chestsCollected: s.chestsCollected,
        totalAttempted: s.totalAttempted,
        correctCount: s.correctCount,
        accuracy,
        maxCombo: s.maxCombo,
        victory: didWin,
        activeSec: Math.max(1, s.activeSec),
        pausedSec: s.pausedSec,
        coinsEarned: totalCoins,
        xpEarned: totalXp,
        coinBreakdown,
      });
    },
    [currentDeckMeta.titleTh, deckKey, onComplete]
  );

  const startNewRun = useCallback(
    (chosenDeck: MazeDeckKey = deckKey) => {
      completedRef.current = false;
      setDeckKey(chosenDeck);
      const filtered =
        chosenDeck === 'all'
          ? MAZE_QUESTIONS
          : MAZE_QUESTIONS.filter((q) => q.deck === chosenDeck);
      setQuestionPool(shuffleArray(filtered));
      setQuestionIdx(0);
      setTorches(MAX_TORCHES);
      setGatesUnlocked(0);
      setChestsCollected(0);
      setTotalAttempted(0);
      setCorrectCount(0);
      setCombo(0);
      setMaxCombo(0);
      setActiveSec(0);
      setPausedSec(0);
      setVictory(false);
      setFloorsCleared(0);
      statsRef.current = {
        floorsCleared: 0,
        gatesUnlocked: 0,
        chestsCollected: 0,
        totalAttempted: 0,
        correctCount: 0,
        maxCombo: 0,
        activeSec: 0,
        pausedSec: 0,
      };
      loadFloor(0);
      playPowerUpSound();
      setPhase('PLAYING');
    },
    [deckKey, loadFloor]
  );

  // Active & Pause time tracker
  useEffect(() => {
    if (phase !== 'PLAYING' && phase !== 'PAUSED') return;
    const timer = window.setInterval(() => {
      if (phase === 'PLAYING') {
        setActiveSec((prev) => {
          const next = prev + 1;
          statsRef.current.activeSec = next;
          return next;
        });
      } else {
        setPausedSec((prev) => {
          const next = prev + 1;
          statsRef.current.pausedSec = next;
          return next;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const attemptMoveTo = useCallback(
    (targetR: number, targetC: number) => {
      if (phase !== 'PLAYING' || pendingGate !== null) return;
      if (targetR < 0 || targetR >= grid.length || targetC < 0 || targetC >= (grid[0]?.length ?? 0)) {
        return;
      }
      const dist = Math.abs(targetR - playerPos.r) + Math.abs(targetC - playerPos.c);
      if (dist !== 1) return;

      const tile = grid[targetR][targetC];
      if (tile === '#') return;

      if (tile === 'G') {
        // Trigger Knowledge Gate challenge
        playPowerUpSound();
        setPendingGate({ r: targetR, c: targetC });
        setGateFeedback(null);
        return;
      }

      if (tile === 'E') {
        if (keysOnFloor < currentBlueprint.requiredKeys) {
          playWrongBuzz();
          setStatusMessage(
            `ประตูมิติยังล็อกอยู่! ต้องไขประตูรหัสเพื่อเก็บกุญแจอีก ${
              currentBlueprint.requiredKeys - keysOnFloor
            } ดอก`
          );
          return;
        }
        // Advance floor or win!
        const nextCleared = floorIndex + 1;
        statsRef.current.floorsCleared = nextCleared;
        setFloorsCleared(nextCleared);
        if (nextCleared >= MAX_FLOORS) {
          finishRun(true, MAX_FLOORS);
        } else {
          playVictoryFanfare();
          setTorches((prev) => Math.min(MAX_TORCHES, prev + 1));
          loadFloor(nextCleared);
        }
        return;
      }

      // Move explorer cleanly onto tile
      setPlayerPos({ r: targetR, c: targetC });
      setVisitedTiles((prev) => {
        const next = new Set(prev);
        next.add(coordKey(targetR, targetC));
        return next;
      });

      if (tile === 'C') {
        playCoinCollect();
        setGrid((prev) =>
          prev.map((row, rIdx) =>
            rIdx === targetR ? row.map((cell, cIdx) => (cIdx === targetC ? '.' : cell)) : row
          )
        );
        setChestsCollected((prev) => {
          const next = prev + 1;
          statsRef.current.chestsCollected = next;
          return next;
        });
        setStatusMessage('พบหีบสมบัติลับในเขาวงกต! สะสม +12 เหรียญโบนัส');
      } else if (tile === 'T') {
        playPowerUpSound();
        setGrid((prev) =>
          prev.map((row, rIdx) =>
            rIdx === targetR ? row.map((cell, cIdx) => (cIdx === targetC ? '.' : cell)) : row
          )
        );
        setTorches((prev) => Math.min(MAX_TORCHES, prev + 2));
        setStatusMessage('เก็บคบเพลิงวิเศษ! ฟื้นพลังงานคบเพลิง +2 ดวง');
      }
    },
    [
      currentBlueprint.requiredKeys,
      finishRun,
      floorIndex,
      grid,
      keysOnFloor,
      loadFloor,
      pendingGate,
      phase,
      playerPos.c,
      playerPos.r,
    ]
  );

  const handleGateChoice = useCallback(
    (choiceIdx: number) => {
      if (!pendingGate || gateFeedback !== null) return;
      const isCorrect = choiceIdx === currentQuestion.correctIndex;

      setTotalAttempted((prev) => {
        const next = prev + 1;
        statsRef.current.totalAttempted = next;
        return next;
      });

      setGateFeedback({
        pickedIndex: choiceIdx,
        isCorrect,
        explanation: currentQuestion.explanationTh,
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

        const unlockedR = pendingGate.r;
        const unlockedC = pendingGate.c;

        window.setTimeout(() => {
          setGrid((prev) =>
            prev.map((row, rIdx) =>
              rIdx === unlockedR
                ? row.map((cell, cIdx) => (cIdx === unlockedC ? '.' : cell))
                : row
            )
          );
          setPlayerPos({ r: unlockedR, c: unlockedC });
          setVisitedTiles((prev) => {
            const next = new Set(prev);
            next.add(coordKey(unlockedR, unlockedC));
            return next;
          });
          setKeysOnFloor((prev) => {
            const nextKeys = prev + 1;
            if (nextKeys >= currentBlueprint.requiredKeys) {
              setStatusMessage(
                'ปลดล็อกกุญแจครบแล้ว! รีบเดินไปยังประตูมิติสีทองเพื่อขึ้นชั้นถัดไป!'
              );
            } else {
              setStatusMessage(
                `ปลดล็อกประตูรหัสสำเร็จ! ได้รับกุญแจความรู้ (${nextKeys}/${currentBlueprint.requiredKeys})`
              );
            }
            return nextKeys;
          });
          setGatesUnlocked((prev) => {
            const next = prev + 1;
            statsRef.current.gatesUnlocked = next;
            return next;
          });
          setPendingGate(null);
          setGateFeedback(null);
          setQuestionIdx((prev) => prev + 1);
        }, 720);
      } else {
        playWrongBuzz();
        setCombo(0);
        const remainingTorches = Math.max(0, torches - 1);
        setTorches(remainingTorches);

        window.setTimeout(() => {
          setPendingGate(null);
          setGateFeedback(null);
          setQuestionIdx((prev) => prev + 1);
          if (remainingTorches <= 0) {
            finishRun(false, statsRef.current.floorsCleared);
          } else {
            setStatusMessage(
              `ตอบพลาด คบเพลิงดับไป 1 ดวง (เหลือ ${remainingTorches}/${MAX_TORCHES}) — ลองไขประตูใหม่อีกครั้งได้!`
            );
          }
        }, 1250);
      }
    },
    [combo, currentBlueprint.requiredKeys, currentQuestion, finishRun, gateFeedback, pendingGate, torches]
  );

  // Keyboard navigation + Gate choice shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase === 'TITLE_MENU' || phase === 'GAME_OVER') return;
      if (e.code === 'Space' && !pendingGate) {
        e.preventDefault();
        setPhase((prev) => (prev === 'PLAYING' ? 'PAUSED' : 'PLAYING'));
        return;
      }
      if (phase !== 'PLAYING') return;

      if (pendingGate) {
        if (e.key === '1') handleGateChoice(0);
        else if (e.key === '2') handleGateChoice(1);
        else if (e.key === '3') handleGateChoice(2);
        else if (e.key === '4') handleGateChoice(3);
        return;
      }

      if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
        e.preventDefault();
        attemptMoveTo(playerPos.r - 1, playerPos.c);
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        attemptMoveTo(playerPos.r + 1, playerPos.c);
      } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') {
        e.preventDefault();
        attemptMoveTo(playerPos.r, playerPos.c - 1);
      } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') {
        e.preventDefault();
        attemptMoveTo(playerPos.r, playerPos.c + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attemptMoveTo, handleGateChoice, pendingGate, phase, playerPos.c, playerPos.r]);

  const portalUnlocked = keysOnFloor >= currentBlueprint.requiredKeys;
  const torchStatusText =
    torches >= 4 ? 'สว่างจ้า' : torches >= 2 ? 'เริ่มอ่อน' : 'ใกล้ดับ!';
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
            {!imgFailed && (
              <img
                src={MAZE_ESCAPE_IMAGE_SRC}
                alt="เขาวงกตมหาปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover object-center opacity-90"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/40 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  2D DUNGEON PUZZLE RPG · 5 FLOORS
                </p>
                <h1 className="text-2xl sm:text-3xl font-black text-white mt-1">
                  เขาวงกตมหาปราชญ์ (Scholar Maze Escape)
                </h1>
                <p className="text-sm text-slate-200 mt-1 max-w-2xl">
                  พา {petName} เดินสำรวจเขาวงกต 5 ชั้น ไขประตูรหัสวิชาการเพื่อเก็บกุญแจ ล่าหีบเหรียญลับ และปลดล็อกประตูมิติสีทอง!
                </p>
              </div>
              <div className="rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 px-4 py-2.5 text-right">
                <div className="text-[11px] font-semibold text-emerald-200">สถิติสูงสุดของคุณ</div>
                <div className="text-xl font-black text-white tabular-nums">
                  ชั้นที่ {bestMazeFloor}/{MAX_FLOORS}
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-6">
            <div>
              <h2 className="text-sm font-bold text-slate-800 mb-3">เลือกชุดปริศนาประจำเขาวงกต</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {MAZE_DECK_META.map((deck) => {
                  const selected = deckKey === deck.key;
                  return (
                    <button
                      key={deck.key}
                      type="button"
                      onClick={() => setDeckKey(deck.key)}
                      className={`text-left rounded-2xl p-4 border-2 transition-all ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50/70 shadow-sm'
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
                <Lock className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-slate-900">ประตูรหัสความรู้</div>
                  <p className="text-xs text-slate-600">ตอบถูกปลดล็อก + รับกุญแจ 1 ดอก + 10 เหรียญ</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Coins className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-slate-900">หีบเหรียญลับในซอกเขาวงกต</div>
                  <p className="text-xs text-slate-600">เดินเก็บหีบทองรับทันที +12 เหรียญโบนัส</p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Flame className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold text-slate-900">พลังงานคบเพลิง (5 ดวง)</div>
                  <p className="text-xs text-slate-600">ตอบผิดเสีย 1 ดวง · เก็บคบเพลิงตามทางเพื่อเติมพลัง</p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-xs text-slate-500">
                ควบคุมง่าย: แตะช่องติดกัน / ปุ่มทิศทาง หรือใช้ <span className="font-bold text-slate-700">WASD / ลูกศร</span> และ <span className="font-bold text-slate-700">1–4</span> ตอบรหัส
              </p>
              <button
                type="button"
                onClick={() => startNewRun(deckKey)}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm transition-colors whitespace-nowrap"
              >
                <Compass className="w-4 h-4" />
                เริ่มผจญภัยเขาวงกต
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- GAME OVER / VICTORY RECEIPT ---
  if (phase === 'GAME_OVER') {
    const gateCoins = gatesUnlocked * 10;
    const chestCoins = chestsCollected * 12;
    const floorBonus = floorsCleared * 15;
    const comboBonus = Math.min(30, maxCombo * 4);
    const victoryBonus = victory ? 40 : 0;
    const totalCoins = Math.max(
      gatesUnlocked > 0 || chestsCollected > 0 ? 12 : 0,
      gateCoins + chestCoins + floorBonus + comboBonus + victoryBonus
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
                    ? 'พิชิตเขาวงกตมหาปราชญ์ครบทั้ง 5 ชั้น!'
                    : `คบเพลิงดับที่ชั้นที่ ${floorIndex + 1}/${MAX_FLOORS}`}
                </h2>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-center">
                <div className="text-xs text-slate-500 font-semibold">ผ่านเขาวงกต</div>
                <div className="text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                  {floorsCleared}/{MAX_FLOORS} ชั้น
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-center">
                <div className="text-xs text-slate-500 font-semibold">ไขประตูรหัส</div>
                <div className="text-2xl font-black text-sky-700 tabular-nums mt-0.5">
                  {gatesUnlocked} ประตู
                </div>
              </div>
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 text-center">
                <div className="text-xs text-slate-500 font-semibold">หีบสมบัติลับ</div>
                <div className="text-2xl font-black text-emerald-700 tabular-nums mt-0.5">
                  {chestsCollected} หีบ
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
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700">
                <span className="inline-flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-amber-500" />
                  ใบเสร็จเหรียญและเวลาสำรวจรอบนี้
                </span>
                <span className="tabular-nums text-slate-500">
                  เล่น {activeSec} วิ · พัก {pausedSec} วิ · แม่นยำ {accuracyPct}%
                </span>
              </div>
              <div className="divide-y divide-slate-200 text-xs">
                {gateCoins > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">ไขประตูรหัสสำเร็จ ({gatesUnlocked} ประตู × 10)</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{gateCoins}</span>
                  </div>
                )}
                {chestCoins > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">เก็บหีบสมบัติลับ ({chestsCollected} หีบ × 12)</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{chestCoins}</span>
                  </div>
                )}
                {floorBonus > 0 && (
                  <div className="py-1.5 flex justify-between">
                    <span className="text-slate-600">โบนัสผ่านชั้น ({floorsCleared} ชั้น × 15)</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{floorBonus}</span>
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
                    <span className="text-slate-600">โบนัสพิชิตเขาวงกตครบ 5 ชั้น</span>
                    <span className="font-bold text-emerald-700 tabular-nums">+{victoryBonus}</span>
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
                onClick={() => startNewRun(deckKey)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                สำรวจอีกรอบ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- ACTIVE 2D MAZE BOARD ---
  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 space-y-4">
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
            <div className="text-[11px] font-bold text-emerald-700">{currentBlueprint.titleTh}</div>
            <div className="text-sm font-black text-slate-900 tabular-nums">
              ชั้น {floorIndex + 1}/{MAX_FLOORS}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold tabular-nums">
          <div
            className={`px-3 py-1.5 rounded-xl border inline-flex items-center gap-1.5 ${
              portalUnlocked
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            กุญแจ {keysOnFloor}/{currentBlueprint.requiredKeys}
          </div>

          <div
            className={`px-3 py-1.5 rounded-xl border inline-flex items-center gap-1.5 ${
              torches <= 1
                ? 'bg-rose-50 border-rose-300 text-rose-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-orange-500" />
            คบเพลิง {torches}/{MAX_TORCHES} ({torchStatusText})
          </div>

          <div className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-700 inline-flex items-center gap-1">
            <Coins className="w-3.5 h-3.5 text-amber-600" />
            หีบ {chestsCollected}
          </div>

          <div className="hidden sm:inline-flex items-center gap-1 text-slate-600">
            <Timer className="w-3.5 h-3.5" />
            {activeSec} วิ
          </div>
        </div>
      </div>

      {/* Status Guidance Strip */}
      <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-900 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
          {statusMessage}
        </span>
        {combo >= 2 && (
          <span className="px-2 py-0.5 rounded-lg bg-amber-500 text-white text-[11px] font-black shrink-0 tabular-nums">
            คอมโบ x{combo}
          </span>
        )}
      </div>

      {/* Main Layout: 2D Grid + Right Control & Legend Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-4 items-start">
        {/* Interactive 7x7 Dungeon Grid */}
        <div className="relative rounded-3xl bg-slate-900 border-2 border-slate-700 p-3 sm:p-5 shadow-md">
          <div
            className="grid grid-cols-7 gap-1.5 sm:gap-2 max-w-[490px] mx-auto"
            role="grid"
            aria-label="กระดานเขาวงกตมหาปราชญ์"
          >
            {grid.map((row, r) =>
              row.map((cell, c) => {
                const isPlayer = playerPos.r === r && playerPos.c === c;
                const dist = Math.abs(playerPos.r - r) + Math.abs(playerPos.c - c);
                const isAdjacentMovable = dist === 1 && cell !== '#' && phase === 'PLAYING' && !pendingGate;
                const isVisible =
                  dist <= 2 || visitedTiles.has(coordKey(r, c)) || cell === 'E';

                let tileClass = 'bg-slate-800/80 border-slate-700/80 text-slate-500';
                let iconNode: React.ReactNode = null;

                if (!isVisible) {
                  tileClass = 'bg-slate-950 border-slate-900 text-slate-800';
                } else if (cell === '#') {
                  tileClass = 'bg-emerald-950 border-emerald-800/80 text-emerald-700';
                  iconNode = <span className="text-base sm:text-lg select-none opacity-80">🌿</span>;
                } else if (isPlayer) {
                  tileClass =
                    'bg-sky-500 border-sky-200 text-white shadow-lg ring-2 ring-sky-300';
                  iconNode = (
                    <span className="text-lg sm:text-2xl select-none" title={petName}>
                      🐱
                    </span>
                  );
                } else if (cell === 'G') {
                  tileClass = isAdjacentMovable
                    ? 'bg-sky-900 border-sky-400 text-sky-200 hover:bg-sky-800 cursor-pointer ring-1 ring-sky-300/60'
                    : 'bg-sky-950 border-sky-700 text-sky-300';
                  iconNode = <Lock className="w-4 h-4 sm:w-5 sm:h-5" />;
                } else if (cell === 'C') {
                  tileClass = isAdjacentMovable
                    ? 'bg-amber-900/90 border-amber-400 text-amber-200 hover:bg-amber-800 cursor-pointer'
                    : 'bg-amber-950/90 border-amber-700 text-amber-300';
                  iconNode = <span className="text-base sm:text-xl select-none">💰</span>;
                } else if (cell === 'T') {
                  tileClass = isAdjacentMovable
                    ? 'bg-orange-900/90 border-orange-400 text-orange-200 hover:bg-orange-800 cursor-pointer'
                    : 'bg-orange-950/90 border-orange-700 text-orange-300';
                  iconNode = <Flame className="w-4 h-4 sm:w-5 sm:h-5 text-orange-400" />;
                } else if (cell === 'E') {
                  tileClass = portalUnlocked
                    ? 'bg-amber-400 border-amber-100 text-slate-950 shadow-md hover:bg-amber-300 cursor-pointer ring-2 ring-amber-200'
                    : 'bg-slate-800 border-amber-500/50 text-amber-400';
                  iconNode = (
                    <span className="text-base sm:text-xl select-none" title="ประตูมิติสีทอง">
                      {portalUnlocked ? '🚪' : '✨'}
                    </span>
                  );
                } else {
                  tileClass = isAdjacentMovable
                    ? 'bg-stone-700 border-emerald-400/70 hover:bg-stone-600 cursor-pointer'
                    : 'bg-stone-800 border-stone-700';
                }

                return (
                  <button
                    key={coordKey(r, c)}
                    type="button"
                    disabled={!isAdjacentMovable}
                    onClick={() => attemptMoveTo(r, c)}
                    className={`aspect-square rounded-xl border-2 flex items-center justify-center transition-all ${tileClass}`}
                    aria-label={`ช่องแถว ${r + 1} คอลัมน์ ${c + 1}`}
                  >
                    {iconNode}
                  </button>
                );
              })
            )}
          </div>

          {/* Knowledge Lock Gate Modal Overlay */}
          {pendingGate && (
            <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-xs rounded-3xl flex items-center justify-center p-4 z-20">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 max-w-lg w-full shadow-2xl space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-700">
                    <Lock className="w-4 h-4" />
                    ไขประตูรหัสความรู้ · {currentQuestion.subjectTag}
                  </span>
                  <button
                    type="button"
                    disabled={gateFeedback !== null}
                    onClick={() => setPendingGate(null)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 disabled:opacity-40"
                  >
                    ถอยกลับก่อน
                  </button>
                </div>

                <h3 className="text-base font-extrabold text-slate-900 leading-snug">
                  {currentQuestion.prompt}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {currentQuestion.choices.map((ch, idx) => {
                    const isPicked = gateFeedback?.pickedIndex === idx;
                    const isCorrectReveal =
                      gateFeedback !== null && idx === currentQuestion.correctIndex;
                    let cls =
                      'bg-slate-50 hover:bg-sky-50 border-slate-200 hover:border-sky-400 text-slate-900';
                    if (isPicked && gateFeedback.isCorrect) {
                      cls = 'bg-emerald-600 border-emerald-600 text-white';
                    } else if (isPicked && !gateFeedback.isCorrect) {
                      cls = 'bg-rose-600 border-rose-600 text-white';
                    } else if (isCorrectReveal) {
                      cls = 'bg-emerald-50 border-emerald-500 text-emerald-900';
                    }

                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={gateFeedback !== null}
                        onClick={() => handleGateChoice(idx)}
                        className={`flex items-center justify-between gap-2 text-left px-3.5 py-3 rounded-xl border-2 font-bold text-xs sm:text-sm transition-colors ${cls}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-black shrink-0 ${
                              isPicked
                                ? 'bg-white/20 text-white'
                                : 'bg-white border border-slate-300 text-slate-700'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="leading-snug">{ch}</span>
                        </div>
                        {isPicked && gateFeedback.isCorrect && <Check className="w-4 h-4 shrink-0" />}
                        {isPicked && !gateFeedback.isCorrect && <X className="w-4 h-4 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {gateFeedback && (
                  <div
                    className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                      gateFeedback.isCorrect
                        ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                        : 'bg-rose-50 text-rose-900 border border-rose-200'
                    }`}
                  >
                    {gateFeedback.isCorrect ? 'ปลดล็อกสำเร็จ! ' : 'ยังไม่ถูก (เสียคบเพลิง 1 ดวง) — '}
                    {gateFeedback.explanation}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Pause Overlay */}
          {phase === 'PAUSED' && (
            <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-xs rounded-3xl flex items-center justify-center p-4 z-20">
              <div className="bg-white rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-xl">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 mx-auto flex items-center justify-center">
                  <Pause className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900">หยุดพักสำรวจเขาวงกต</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    บันทึกเวลาพักสะสม {pausedSec} วินาที · พร้อมลุยต่อได้ทุกเมื่อ
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => setPhase('PLAYING')}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm"
                  >
                    สำรวจต่อทันที
                  </button>
                  <button
                    type="button"
                    onClick={() => startNewRun(deckKey)}
                    className="w-full py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-semibold text-xs"
                  >
                    เริ่มชั้นที่ 1 ใหม่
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

        {/* Right Side: Tactile D-Pad + Legend */}
        <div className="space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
            <div className="text-xs font-bold text-slate-700 mb-3 text-center">
              ปุ่มบังคับทิศทาง (หรือแตะช่องติดกัน)
            </div>
            <div className="grid grid-cols-3 gap-2 max-w-[180px] mx-auto">
              <div />
              <button
                type="button"
                disabled={phase !== 'PLAYING' || Boolean(pendingGate)}
                onClick={() => attemptMoveTo(playerPos.r - 1, playerPos.c)}
                className="h-12 rounded-xl bg-slate-100 hover:bg-emerald-100 active:scale-95 border border-slate-300 flex items-center justify-center text-slate-800 disabled:opacity-40"
                aria-label="เดินขึ้น"
              >
                <ArrowUp className="w-5 h-5" />
              </button>
              <div />
              <button
                type="button"
                disabled={phase !== 'PLAYING' || Boolean(pendingGate)}
                onClick={() => attemptMoveTo(playerPos.r, playerPos.c - 1)}
                className="h-12 rounded-xl bg-slate-100 hover:bg-emerald-100 active:scale-95 border border-slate-300 flex items-center justify-center text-slate-800 disabled:opacity-40"
                aria-label="เดินซ้าย"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="h-12 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center text-lg select-none">
                🐱
              </div>
              <button
                type="button"
                disabled={phase !== 'PLAYING' || Boolean(pendingGate)}
                onClick={() => attemptMoveTo(playerPos.r, playerPos.c + 1)}
                className="h-12 rounded-xl bg-slate-100 hover:bg-emerald-100 active:scale-95 border border-slate-300 flex items-center justify-center text-slate-800 disabled:opacity-40"
                aria-label="เดินขวา"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
              <div />
              <button
                type="button"
                disabled={phase !== 'PLAYING' || Boolean(pendingGate)}
                onClick={() => attemptMoveTo(playerPos.r + 1, playerPos.c)}
                className="h-12 rounded-xl bg-slate-100 hover:bg-emerald-100 active:scale-95 border border-slate-300 flex items-center justify-center text-slate-800 disabled:opacity-40"
                aria-label="เดินลง"
              >
                <ArrowDown className="w-5 h-5" />
              </button>
              <div />
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm space-y-2.5 text-xs">
            <div className="font-bold text-slate-800">สัญลักษณ์ในเขาวงกต</div>
            <div className="flex items-center gap-2.5 text-slate-600">
              <span className="w-7 h-7 rounded-lg bg-sky-900 text-sky-200 flex items-center justify-center shrink-0">
                <Lock className="w-3.5 h-3.5" />
              </span>
              <span>ประตูรหัส: ตอบถูกได้กุญแจ +10 เหรียญ</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600">
              <span className="w-7 h-7 rounded-lg bg-amber-900 text-amber-200 flex items-center justify-center shrink-0">
                💰
              </span>
              <span>หีบสมบัติลับ: รับทันที +12 เหรียญ</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600">
              <span className="w-7 h-7 rounded-lg bg-orange-900 text-orange-300 flex items-center justify-center shrink-0">
                <Flame className="w-3.5 h-3.5" />
              </span>
              <span>คบเพลิงวิเศษ: ฟื้นพลัง +2 ดวง</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600">
              <span className="w-7 h-7 rounded-lg bg-amber-400 text-slate-900 flex items-center justify-center shrink-0">
                🚪
              </span>
              <span>ประตูมิติสีทอง: เก็บกุญแจครบแล้วออกเลย!</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
