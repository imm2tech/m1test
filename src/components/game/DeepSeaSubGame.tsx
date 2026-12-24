import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  ArrowLeft,
  CheckCircle2,
  Compass,
  Flame,
  Gauge,
  Pause,
  Play,
  Radar,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Trophy,
  Waves,
  XCircle,
} from 'lucide-react';
import { DEEP_SEA_REEF_IMAGE_SRC } from '../../lib/gameArenaEngine';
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
  playTrainBrakeHiss,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteThreeOptions,
} from '../../lib/noRepeatQuestionDeck';

export type ReefDeckKey = 'all' | 'math_sci' | 'lang_soc';

export const REEF_DECK_META: Record<
  ReefDeckKey,
  { titleTh: string; subtitleTh: string; badgeText: string }
> = {
  all: {
    titleTh: 'สำรวจมหาสมุทรรวม 6 วิชา ม.1 (36 โซน)',
    subtitleTh: 'คลังโจทย์ใต้สมุทร 36 ข้อ ครบคณิต · วิทย์ · อังกฤษ · ไทย · สังคม · การคิดวิเคราะห์',
    badgeText: '36 ข้อ · รวมทุกวิชา',
  },
  math_sci: {
    titleTh: 'ร่องสมุทรคณิต–วิทย์–ระบบนิเวศ',
    subtitleTh: 'เศษส่วน ร้อยละ เรขาคณิต แรงลอยตัว แสง-เสียง ระบบนิเวศ และดาราศาสตร์ ป.6',
    badgeText: '18 ข้อ · สายวิทย์-คณิต',
  },
  lang_soc: {
    titleTh: 'แนวปะการังไทย–อังกฤษ–สังคม',
    subtitleTh: 'หลักภาษาไทย สำนวน คำศัพท์และ Tense อังกฤษ ภูมิศาสตร์ทะเลและสังคมศึกษา',
    badgeText: '18 ข้อ · สายภาษา-สังคม',
  },
};

export interface DeepSeaSubResult {
  deckKey: ReefDeckKey;
  victory: boolean;
  score: number;
  maxDepthMeters: number;
  zonesCleared: number;
  relicsFound: string[];
  correctCount: number;
  answeredCount: number;
  maxCombo: number;
  overdriveCount: number;
  spamFlags: number;
  starsEarned: 1 | 2 | 3;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface DeepSeaSubGameProps {
  userId?: string;
  deckKey: ReefDeckKey;
  bestScore?: number;
  antiGuessingPolicy?: AntiGuessingPolicy;
  onExit: () => void;
  onComplete: (result: DeepSeaSubResult) => void;
}

interface ReefQuestion {
  id: string;
  deckGroup: 'math_sci' | 'lang_soc';
  subjectTh: string;
  prompt: string;
  gates: [string, string, string];
  correctGate: 0 | 1 | 2;
  explainTh: string;
}

const TOTAL_ZONES = 12;
const METERS_PER_ZONE = 100;
const MAX_HULL = 3;
const MAX_REEF_COINS = 110;
const MAX_REEF_XP = 160;
const GATE_TRAVEL_SEC_BASE = 22;

const SUNKEN_RELICS: readonly string[] = [
  'เข็มทิศทองเหลืองโบราณ',
  'ไข่มุกแห่งอัตราส่วน',
  'หอยสังข์อักษรไทย',
  'ผลึกแสงหักเห',
  'แผนที่กระแสน้ำโลก',
  'เหรียญทองสำรวจสมุทร',
  'แก้วโซนาร์มรกต',
  'ศิลาจารึกไวยากรณ์',
  'ปะการังคริสตัล',
  'นาฬิกาดาวทะเล',
  'กุญแจประตูบาดาล',
  'มงกุฎมหาปราชญ์ใต้สมุทร',
];

const REEF_QUESTIONS: ReefQuestion[] = [
  // ==================== MATH & SCIENCE (18) ====================
  {
    id: 'rf-1',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'เรือดำน้ำดำลงไป 45 เมตร แล้วดำลงเพิ่มอีก 3/5 ของระยะเดิม ขณะนี้อยู่ลึกกี่เมตร',
    gates: ['62 เมตร', '72 เมตร', '81 เมตร'],
    correctGate: 1,
    explainTh: '3/5 ของ 45 = 27 เมตร ดังนั้นความลึกทั้งหมด = 45 + 27 = 72 เมตร',
  },
  {
    id: 'rf-2',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ห.ร.ม. ของ 36 และ 54 มีค่าเท่ากับข้อใด',
    gates: ['9', '12', '18'],
    correctGate: 2,
    explainTh: 'ตัวหารร่วมที่มากที่สุดของ 36 (2×18) และ 54 (3×18) คือ 18',
  },
  {
    id: 'rf-3',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ค.ร.น. ของ 12, 15 และ 20 คือจำนวนใด',
    gates: ['45', '60', '120'],
    correctGate: 1,
    explainTh: '60 หารด้วย 12 (=5), 15 (=4) และ 20 (=3) ลงตัวและน้อยที่สุด',
  },
  {
    id: 'rf-4',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ถังออกซิเจนทรงสี่เหลี่ยมมุมฉาก กว้าง 4 ม. ยาว 6 ม. สูง 3 ม. มีปริมาตรกี่ ลบ.ม.',
    gates: ['48 ลบ.ม.', '64 ลบ.ม.', '72 ลบ.ม.'],
    correctGate: 2,
    explainTh: 'ปริมาตร = กว้าง × ยาว × สูง = 4 × 6 × 3 = 72 ลูกบาศก์เมตร',
  },
  {
    id: 'rf-5',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'มุมภายในทั้ง 3 มุมของรูปสามเหลี่ยมรวมกันได้กี่องศา',
    gates: ['180 องศา', '270 องศา', '360 องศา'],
    correctGate: 0,
    explainTh: 'ผลบวกมุมภายในของรูปสามเหลี่ยมทุกรูปเท่ากับ 180 องศาเสมอ',
  },
  {
    id: 'rf-6',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ซื้ออุปกรณ์ดำน้ำราคา 1,200 บาท ขายได้กำไร 15% จะขายในราคากี่บาท',
    gates: ['1,320 บาท', '1,350 บาท', '1,380 บาท'],
    correctGate: 2,
    explainTh: 'กำไร 15% ของ 1,200 = 180 บาท ราคาขาย = 1,200 + 180 = 1,380 บาท',
  },
  {
    id: 'rf-7',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'วงกลมรัศมี 7 ซม. มีเส้นรอบวงประมาณกี่ ซม. (กำหนด π ≈ 22/7)',
    gates: ['22 ซม.', '44 ซม.', '154 ซม.'],
    correctGate: 1,
    explainTh: 'เส้นรอบวง = 2πr = 2 × (22/7) × 7 = 44 เซนติเมตร',
  },
  {
    id: 'rf-8',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ถ้า 5x - 7 = 38 แล้ว x + 3 มีค่าเท่ากับข้อใด',
    gates: ['9', '11', '12'],
    correctGate: 2,
    explainTh: '5x = 45 → x = 9 ดังนั้น x + 3 = 9 + 3 = 12',
  },
  {
    id: 'rf-9',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'แผนที่มาตราส่วน 1 : 50,000 ถ้าระยะในแผนที่ 4 ซม. ระยะจริงกี่กิโลเมตร',
    gates: ['2 กิโลเมตร', '4 กิโลเมตร', '20 กิโลเมตร'],
    correctGate: 0,
    explainTh: '4 × 50,000 = 200,000 ซม. = 2,000 เมตร = 2 กิโลเมตร',
  },
  {
    id: 'rf-10',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'เพราะเหตุใดเรือดำน้ำจึงลอยตัวขึ้นสู่ผิวน้ำได้เมื่อสูบอากาศอัดเข้าถังอับเฉา',
    gates: ['แรงโน้มถ่วงหายไป', 'ความหนาแน่นรวมน้อยกว่าน้ำ', 'แรงเสียดทานเพิ่มขึ้น'],
    correctGate: 1,
    explainTh: 'เมื่อไล่น้ำออกแล้วแทนที่ด้วยอากาศ ความหนาแน่นรวมของเรือลดลงจนน้อยกว่าน้ำ จึงลอยขึ้น',
  },
  {
    id: 'rf-11',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'ระบบโซนาร์ (Sonar) ของเรือดำน้ำอาศัยสมบัติใดของคลื่นเสียง',
    gates: ['การสะท้อนของเสียง', 'การระเหิดของเสียง', 'การควบแน่นของเสียง'],
    correctGate: 0,
    explainTh: 'โซนาร์ส่งคลื่นเสียงไปกระทบวัตถุใต้น้ำแล้วจับเวลาคลื่นเสียงที่สะท้อนกลับมาเพื่อคำนวณระยะ',
  },
  {
    id: 'rf-12',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'ในห่วงโซ่อาหารทะเล: แพลงก์ตอนพืช → กุ้งเคย → ปลาทู → ฉลาม ผู้ผลิตคือสิ่งใด',
    gates: ['แพลงก์ตอนพืช', 'กุ้งเคย', 'ปลาทู'],
    correctGate: 0,
    explainTh: 'แพลงก์ตอนพืชสังเคราะห์ด้วยแสงสร้างอาหารเองได้ จึงเป็นผู้ผลิตลำดับแรกของห่วงโซ่อาหาร',
  },
  {
    id: 'rf-13',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'ความดันของน้ำทะเลจะเปลี่ยนแปลงอย่างไรเมื่อเรือดำน้ำดำลึกลงไปมากขึ้น',
    gates: ['ลดลงตามความลึก', 'คงที่ทุกระดับความลึก', 'เพิ่มขึ้นตามความลึก'],
    correctGate: 2,
    explainTh: 'ยิ่งลึกลงไป มวลน้ำที่กดทับด้านบนยิ่งมากขึ้น ทำให้ความดันของเหลวเพิ่มขึ้นตามความลึก',
  },
  {
    id: 'rf-14',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'ความสัมพันธ์ระหว่าง "ปลาการ์ตูนกับดอกไม้ทะเล" เป็นความสัมพันธ์แบบใด',
    gates: ['ภาวะพึ่งพาอาศัยกัน', 'ภาวะปรสิต', 'ภาวะล่าเหยื่อ'],
    correctGate: 0,
    explainTh: 'ปลาการ์ตูนได้หลบภัยในดอกไม้ทะเล และช่วยไล่ศัตรู/ทำความสะอาดให้ดอกไม้ทะเล (ได้ประโยชน์ทั้งคู่)',
  },
  {
    id: 'rf-15',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'ปรากฏการณ์น้ำขึ้น–น้ำลงบนโลกเกิดจากแรงดึงดูดของเทห์ฟากฟ้าใดเป็นหลัก',
    gates: ['ดาวอังคาร', 'ดวงจันทร์และดวงอาทิตย์', 'ดาวพฤหัสบดี'],
    correctGate: 1,
    explainTh: 'แรงโน้มถ่วงของดวงจันทร์ (หลัก) และดวงอาทิตย์ดึงดูดมวลน้ำบนโลกทำให้เกิดน้ำขึ้น–น้ำลง',
  },
  {
    id: 'rf-16',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'ก๊าซใดที่พืชและสาหร่ายทะเลปล่อยออกมาจากกระบวนการสังเคราะห์ด้วยแสง',
    gates: ['ออกซิเจน (O₂)', 'ไนโตรเจน (N₂)', 'คาร์บอนมอนอกไซด์'],
    correctGate: 0,
    explainTh: 'การสังเคราะห์ด้วยแสงใช้น้ำ + CO₂ + แสง ได้น้ำตาลกลูโคสและปล่อยก๊าซออกซิเจน (O₂)',
  },
  {
    id: 'rf-17',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'หากต่อหลอดไฟ 2 ดวงแบบขนาน แล้วหลอดหนึ่งขาด หลอดที่เหลือจะเป็นอย่างไร',
    gates: ['ดับไปด้วยทันที', 'ยังสว่างอยู่ตามปกติ', 'กระพริบแล้วดับ'],
    correctGate: 1,
    explainTh: 'วงจรขนานมีเส้นทางเดินกระแสไฟฟ้าแยกกัน ดังนั้นหลอดที่เหลือยังคงมีกระแสไหลผ่านและสว่างปกติ',
  },
  {
    id: 'rf-18',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'อวัยวะใดในร่างกายมนุษย์ทำหน้าที่แลกเปลี่ยนก๊าซออกซิเจนเข้าสู่กระแสเลือด',
    gates: ['ถุงลมในปอด', 'กระเพาะอาหาร', 'ตับอ่อน'],
    correctGate: 0,
    explainTh: 'ถุงลมในปอดมีผนังบางและเส้นเลือดฝอยล้อมรอบ ทำหน้าที่แลกเปลี่ยนก๊าซ O₂ และ CO₂',
  },

  // ==================== THAI, ENGLISH & SOCIAL (18) ====================
  {
    id: 'rf-19',
    deckGroup: 'lang_soc',
    subjectTh: 'ไทย',
    prompt: 'สำนวน "งมเข็มในมหาสมุทร" มีความหมายตรงกับข้อใด',
    gates: ['ทำงานอย่างรอบคอบ', 'ค้นหาสิ่งที่หายากมาก', 'เดินทางข้ามทะเลไกล'],
    correctGate: 1,
    explainTh: 'งมเข็มในมหาสมุทร หมายถึง ค้นหาสิ่งที่ยากจะพบ หรือทำกิจที่สำเร็จได้ยากยิ่ง',
  },
  {
    id: 'rf-20',
    deckGroup: 'lang_soc',
    subjectTh: 'ไทย',
    prompt: 'ประโยค "ฝูงปลาว่ายวนรอบปะการังอย่างร่าเริง" คำว่า "ฝูง" เป็นคำนามชนิดใด',
    gates: ['สมุหนาม', 'อาการนาม', 'วิสามานยนาม'],
    correctGate: 0,
    explainTh: 'สมุหนาม คือ คำนามบอกหมวดหมู่ที่วางหน้าคำนาม เช่น ฝูงปลา โขลงช้าง คณะครู',
  },
  {
    id: 'rf-21',
    deckGroup: 'lang_soc',
    subjectTh: 'ไทย',
    prompt: 'ข้อใดเขียนสะกดคำได้ถูกต้องตามพจนานุกรม',
    gates: ['อนุญาติ', 'อนุญาต', 'อณุญาต'],
    correctGate: 1,
    explainTh: 'คำที่ถูกต้องคือ "อนุญาต" (ไม่มีสระอิที่ ต) แตกต่างจาก "ญาติ" ที่หมายถึงพี่น้อง',
  },
  {
    id: 'rf-22',
    deckGroup: 'lang_soc',
    subjectTh: 'ไทย',
    prompt: '"คลื่นทะเลคำรามกึกก้องราวกับราชสีห์" ใช้โวหารภาพพจน์ใด',
    gates: ['อุปมาและบุคลาธิษฐาน', 'ปฏิพากย์', 'สัทพจน์เท่านั้น'],
    correctGate: 0,
    explainTh: 'ใช้ "ราวกับ" เปรียบเทียบ (อุปมา) และให้คลื่นคำรามเหมือนสิ่งมีชีวิต (บุคลาธิษฐาน)',
  },
  {
    id: 'rf-23',
    deckGroup: 'lang_soc',
    subjectTh: 'ไทย',
    prompt: 'คำว่า "ความพยายาม" และ "การสำรวจ" จัดเป็นคำนามชนิดใด',
    gates: ['ลักษณนาม', 'อาการนาม', 'สามานยนาม'],
    correctGate: 1,
    explainTh: 'อาการนาม คือ คำที่นำหน้าด้วย "การ" หรือ "ความ" ตามด้วยคำกริยาหรือคำวิเศษณ์',
  },
  {
    id: 'rf-24',
    deckGroup: 'lang_soc',
    subjectTh: 'ไทย',
    prompt: 'ข้อใดเป็นคำควบกล้ำแท้ทั้งหมด',
    gates: ['ปลา กราบ ควาย', 'จริง ทราย สร้อย', 'ตลาด จมูก สบาย'],
    correctGate: 0,
    explainTh: 'ปลา กราบ ควาย ออกเสียงพยัญชนะต้นทั้งสองตัวพร้อมกัน จึงเป็นคำควบกล้ำแท้ทั้งหมด',
  },
  {
    id: 'rf-25',
    deckGroup: 'lang_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'The submarine ___ deeper into the ocean right now.',
    gates: ['dives', 'is diving', 'dived'],
    correctGate: 1,
    explainTh: 'มีคำบอกเวลา "right now" ใช้ Present Continuous (is/am/are + V-ing) → is diving',
  },
  {
    id: 'rf-26',
    deckGroup: 'lang_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'Yesterday, our team ___ a rare pearl near the coral reef.',
    gates: ['find', 'finds', 'found'],
    correctGate: 2,
    explainTh: 'มีคำว่า "Yesterday" เป็นอดีต (Past Simple) กริยาช่อง 2 ของ find คือ found',
  },
  {
    id: 'rf-27',
    deckGroup: 'lang_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'A blue whale is ___ than a dolphin.',
    gates: ['much larger', 'more large', 'the largest'],
    correctGate: 0,
    explainTh: 'เปรียบเทียบขั้นกว่า (than) ของคำพยางค์เดียว large เติม -r เป็น larger (เน้นด้วย much larger)',
  },
  {
    id: 'rf-28',
    deckGroup: 'lang_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'Students ___ protect marine animals by not throwing plastic into the sea.',
    gates: ['should', 'was', 'has'],
    correctGate: 0,
    explainTh: 'should แปลว่า "ควรจะ" ตามด้วยกริยาช่อง 1 (protect) แสดงคำแนะนำที่เหมาะสม',
  },
  {
    id: 'rf-29',
    deckGroup: 'lang_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'What does the word "fragile" mean when describing coral reefs?',
    gates: ['Extremely heavy', 'Easily broken or damaged', 'Very noisy'],
    correctGate: 1,
    explainTh: 'fragile แปลว่า เปราะบาง แตกหักหรือเสียหายได้ง่าย (Easily broken or damaged)',
  },
  {
    id: 'rf-30',
    deckGroup: 'lang_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'How ___ oxygen tanks do we need for this expedition?',
    gates: ['much', 'many', 'any'],
    correctGate: 1,
    explainTh: 'oxygen tanks เป็นคำนามนับได้พหูพจน์ จึงใช้ How many',
  },
  {
    id: 'rf-31',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคม',
    prompt: 'มหาสมุทรที่มีพื้นที่กว้างใหญ่ที่สุดในโลกคือมหาสมุทรใด',
    gates: ['มหาสมุทรแอตแลนติก', 'มหาสมุทรอินเดีย', 'มหาสมุทรแปซิฟิก'],
    correctGate: 2,
    explainTh: 'มหาสมุทรแปซิฟิกมีขนาดใหญ่ที่สุดและมีจุดที่ลึกที่สุดในโลก (ร่องลึกก้นสมุทรมาเรียนา)',
  },
  {
    id: 'rf-32',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคม',
    prompt: 'ทะเลฝั่งตะวันตกของภาคใต้ประเทศไทยติดกับทะเลใด',
    gates: ['ทะเลอันดามัน', 'อ่าวไทย', 'ทะเลจีนตะวันออก'],
    correctGate: 0,
    explainTh: 'ภาคใต้ฝั่งตะวันตก (ภูเก็ต พังงา กระบี่ ตรัง สตูล ระนอง) ติดกับทะเลอันดามัน',
  },
  {
    id: 'rf-33',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคม',
    prompt: 'การที่ชุมชนชายฝั่งช่วยกันปลูกป่าชายเลนมีประโยชน์สำคัญข้อใด',
    gates: ['ป้องกันคลื่นกัดเซาะและเป็นแหล่งอนุบาลสัตว์น้ำ', 'ทำให้น้ำทะเลเค็มขึ้น', 'ลดปริมาณออกซิเจน'],
    correctGate: 0,
    explainTh: 'ป่าชายเลนช่วยลดความรุนแรงของคลื่นลม ป้องกันการกัดเซาะชายฝั่ง และเป็นแหล่งอนุบาลลูกสัตว์น้ำ',
  },
  {
    id: 'rf-34',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคม',
    prompt: 'ในแผนที่ประเทศไทย ทิศที่อยู่ตรงข้ามกับ "ทิศตะวันออกเฉียงเหนือ" คือทิศใด',
    gates: ['ทิศตะวันตกเฉียงเหนือ', 'ทิศตะวันตกเฉียงใต้', 'ทิศตะวันออกเฉียงใต้'],
    correctGate: 1,
    explainTh: 'ทิศตรงข้ามของตะวันออกเฉียงเหนือ (NE) คือ ทิศตะวันตกเฉียงใต้ (SW)',
  },
  {
    id: 'rf-35',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคม',
    prompt: 'อาณาจักรสุโขทัยมีพ่อขุนท่านใดทรงประดิษฐ์อักษรไทยเมื่อ พ.ศ. 1826',
    gates: ['พ่อขุนศรีอินทราทิตย์', 'พ่อขุนรามคำแหงมหาราช', 'พระมหาธรรมราชาที่ 1'],
    correctGate: 1,
    explainTh: 'พ่อขุนรามคำแหงมหาราชทรงประดิษฐ์ลายสือไทยขึ้นใน พ.ศ. 1826',
  },
  {
    id: 'rf-36',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคม',
    prompt: 'หลักปรัชญาเศรษฐกิจพอเพียงประกอบด้วย "3 ห่วง" ได้แก่ข้อใด',
    gates: ['พอประมาณ มีเหตุผล มีภูมิคุ้มกัน', 'ประหยัด ลงทุน แข่งขัน', 'ซื้อ ขาย เก็บออม'],
    correctGate: 0,
    explainTh: '3 ห่วงของเศรษฐกิจพอเพียง คือ ความพอประมาณ ความมีเหตุผล และการมีภูมิคุ้มกันที่ดีในตัว',
  },
];

interface BubbleParticle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  color?: string;
}

interface MarineCritter {
  x: number;
  y: number;
  speed: number;
  size: number;
  kind: 'fish' | 'jelly' | 'manta';
  phase: number;
  hue: string;
}

interface BurstParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
}

type GamePhase = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'ROUND_SUMMARY' | 'GAME_OVER';

const LANE_RATIOS = [0.24, 0.52, 0.80] as const;
const GATE_LABELS = ['A', 'B', 'C'] as const;
const DEPTH_LABELS = ['ระดับตื้น', 'ระดับกลาง', 'ระดับลึก'] as const;

export const DeepSeaSubGame: React.FC<DeepSeaSubGameProps> = ({
  userId,
  deckKey,
  bestScore = 0,
  antiGuessingPolicy = DEFAULT_ANTI_GUESSING_POLICY,
  onExit,
  onComplete,
}) => {
  const [gameState, setGameState] = useState<GamePhase>('TITLE_MENU');
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const [questions, setQuestions] = useState<ReefQuestion[]>([]);
  const [zoneIndex, setZoneIndex] = useState(0);
  const [selectedLane, setSelectedLane] = useState<0 | 1 | 2>(1);
  const [hull, setHull] = useState(MAX_HULL);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [overdriveCount, setOverdriveCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [relicsFound, setRelicsFound] = useState<string[]>([]);

  // Dive tools
  const [sonarCharges, setSonarCharges] = useState(2);
  const [brakeCharges, setBrakeCharges] = useState(2);
  const [eliminatedGate, setEliminatedGate] = useState<number | null>(null);
  const [brakeActiveThisZone, setBrakeActiveThisZone] = useState(false);

  // Anti-guessing & feedback state
  const [readingLockSec, setReadingLockSec] = useState(0);
  const [spamNotice, setSpamNotice] = useState<string | null>(null);
  const [roundFeedback, setRoundFeedback] = useState<{
    correct: boolean;
    chosenGate: number;
    correctGate: number;
    pointsEarned: number;
    relicEarned: string | null;
    explainTh: string;
    timedOut?: boolean;
  } | null>(null);
  const [finalResult, setFinalResult] = useState<DeepSeaSubResult | null>(null);

  // Refs for 60fps canvas animation without React re-render overhead
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameMsRef = useRef<number>(0);
  const startMsRef = useRef<number>(Date.now());
  const questionShownMsRef = useRef<number>(Date.now());
  const readingLockUntilMsRef = useRef<number>(0);
  const recentChoicesRef = useRef<number[]>([]);
  const recentTimesRef = useRef<number[]>([]);
  const spamFlagsRef = useRef<number>(0);

  // Mutable animation world ref
  const worldRef = useRef({
    subYRatio: 0.52,
    targetLane: 1 as 0 | 1 | 2,
    subTilt: 0,
    propAngle: 0,
    scrollX: 0,
    gateProgress: 0, // 0 (right edge) -> 1 (submarine capture line)
    sonarWaveRadius: -1,
    sonarWaveAlpha: 0,
    shakeTime: 0,
    beamTime: 0,
    beamTargetLane: 1,
    beamColor: '#34d399',
    calloutText: '',
    calloutColor: '#fde047',
    calloutLife: 0,
    bubbles: [] as BubbleParticle[],
    critters: [] as MarineCritter[],
    bursts: [] as BurstParticle[],
  });

  const currentQuestion = questions[zoneIndex] ?? null;
  const isOverdrive = combo >= 3;
  const currentDepthMeters = (zoneIndex + 1) * METERS_PER_ZONE;
  const completedCallbackSentRef = useRef(false);

  // Keep refs synced for canvas/timer callbacks
  const stateSnapRef = useRef({
    gameState,
    zoneIndex,
    hull,
    score,
    combo,
    maxCombo,
    overdriveCount,
    correctCount,
    answeredCount,
    relicsFound,
    eliminatedGate,
    brakeActiveThisZone,
    roundFeedback,
    currentQuestion,
  });
  stateSnapRef.current = {
    gameState,
    zoneIndex,
    hull,
    score,
    combo,
    maxCombo,
    overdriveCount,
    correctCount,
    answeredCount,
    relicsFound,
    eliminatedGate,
    brakeActiveThisZone,
    roundFeedback,
    currentQuestion,
  };

  const deckQuestionsPool = useMemo(() => {
    if (deckKey === 'all') return REEF_QUESTIONS;
    return REEF_QUESTIONS.filter((q) => q.deckGroup === deckKey);
  }, [deckKey]);

  const initWorldEntities = useCallback(() => {
    const bubbles: BubbleParticle[] = Array.from({ length: 28 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.5 + Math.random() * 4,
      vy: 0.04 + Math.random() * 0.08,
      vx: (Math.random() - 0.5) * 0.012,
      alpha: 0.2 + Math.random() * 0.45,
    }));
    const critters: MarineCritter[] = [
      { x: 0.25, y: 0.2, speed: 0.032, size: 14, kind: 'fish', phase: 0.5, hue: '#38bdf8' },
      { x: 0.72, y: 0.34, speed: 0.025, size: 16, kind: 'manta', phase: 1.8, hue: '#94a3b8' },
      { x: 0.55, y: 0.72, speed: 0.018, size: 15, kind: 'jelly', phase: 2.4, hue: '#c084fc' },
      { x: 0.88, y: 0.62, speed: 0.028, size: 12, kind: 'fish', phase: 3.9, hue: '#fb923c' },
      { x: 0.14, y: 0.78, speed: 0.016, size: 13, kind: 'jelly', phase: 0.9, hue: '#22d3ee' },
    ];
    worldRef.current = {
      ...worldRef.current,
      subYRatio: LANE_RATIOS[1],
      targetLane: 1,
      subTilt: 0,
      gateProgress: 0,
      sonarWaveRadius: -1,
      sonarWaveAlpha: 0,
      shakeTime: 0,
      beamTime: 0,
      calloutText: '',
      calloutLife: 0,
      bubbles,
      critters,
      bursts: [],
    };
  }, []);

  const setupQuestionTiming = useCallback(
    (q: ReefQuestion | null) => {
      questionShownMsRef.current = Date.now();
      const lockMs = q ? computeReadingLockMs(q.prompt, antiGuessingPolicy) : 0;
      readingLockUntilMsRef.current = lockMs > 0 ? Date.now() + lockMs : 0;
      setReadingLockSec(lockMs > 0 ? Math.ceil(lockMs / 1000) : 0);
      setEliminatedGate(null);
      setBrakeActiveThisZone(false);
      worldRef.current.gateProgress = 0;
    },
    [antiGuessingPolicy]
  );

  // Reading lock countdown tick
  useEffect(() => {
    if (gameState !== 'PLAYING' || roundFeedback) return;
    const timer = window.setInterval(() => {
      const rem = readingLockUntilMsRef.current - Date.now();
      setReadingLockSec(rem > 0 ? Math.ceil(rem / 1000) : 0);
    }, 200);
    return () => window.clearInterval(timer);
  }, [gameState, roundFeedback]);

  const finishDive = useCallback(
    (params: {
      victory: boolean;
      finalScore: number;
      finalCorrect: number;
      finalAnswered: number;
      finalMaxCombo: number;
      finalOverdrive: number;
      finalRelics: string[];
      zonesDone: number;
    }) => {
      if (completedCallbackSentRef.current) return;
      completedCallbackSentRef.current = true;

      const activeSec = Math.max(8, Math.round((Date.now() - startMsRef.current) / 1000));
      const accuracy =
        params.finalAnswered > 0
          ? Math.round((params.finalCorrect / params.finalAnswered) * 100)
          : 0;
      const starsEarned: 1 | 2 | 3 =
        params.victory && accuracy >= 85 ? 3 : params.finalCorrect >= 7 ? 2 : 1;

      const baseCoins = params.finalCorrect > 0 ? params.finalCorrect * 6 : 0;
      const victoryBonus = params.victory && params.finalCorrect >= 8 ? 20 : 0;
      const comboBonus =
        params.finalCorrect >= 3 ? Math.min(18, params.finalMaxCombo * 3) : 0;
      const coinsEarned =
        params.finalCorrect <= 0
          ? 0
          : Math.min(MAX_REEF_COINS, baseCoins + victoryBonus + comboBonus);
      const xpEarned =
        params.finalCorrect <= 0
          ? 5
          : Math.min(MAX_REEF_XP, params.finalCorrect * 10 + (params.victory ? 30 : 10));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (baseCoins > 0) {
        coinBreakdown.push({
          label: `เก็บไข่มุกความรู้ (${params.finalCorrect} โซน)`,
          coins: Math.min(MAX_REEF_COINS, baseCoins),
        });
      }
      if (victoryBonus > 0) {
        coinBreakdown.push({ label: 'โบนัสพิชิตก้นสมุทร 1,200 ม.', coins: victoryBonus });
      }
      if (comboBonus > 0) {
        coinBreakdown.push({ label: `โบนัสคอมโบเรืองแสง (x${params.finalMaxCombo})`, coins: comboBonus });
      }
      if (coinsEarned === 0) {
        coinBreakdown.push({ label: 'ยังไม่มีข้อที่ตอบถูกในรอบนี้', coins: 0 });
      }

      const result: DeepSeaSubResult = {
        deckKey,
        victory: params.victory,
        score: params.finalScore,
        maxDepthMeters: params.zonesDone * METERS_PER_ZONE,
        zonesCleared: params.zonesDone,
        relicsFound: params.finalRelics,
        correctCount: params.finalCorrect,
        answeredCount: params.finalAnswered,
        maxCombo: params.finalMaxCombo,
        overdriveCount: params.finalOverdrive,
        spamFlags: spamFlagsRef.current,
        starsEarned,
        activeSec,
        coinsEarned,
        xpEarned,
        coinBreakdown,
      };

      if (params.victory) {
        playVictoryFanfare();
      }
      setFinalResult(result);
      setGameState('GAME_OVER');
      onComplete(result);
    },
    [deckKey, onComplete]
  );

  const startDive = useCallback(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'deep_sea_reef',
      deckKey,
      pool: deckQuestionsPool,
      getId: (q) => q.id,
      count: TOTAL_ZONES,
    });
    const picked: ReefQuestion[] = drawn.items.map((q) => {
      const permuted = permuteThreeOptions(q.gates, q.correctGate, drawn.getLastChoiceSlot(q.id));
      return {
        ...q,
        gates: permuted.options,
        correctGate: permuted.correctIndex,
      };
    });
    completedCallbackSentRef.current = false;
    startMsRef.current = Date.now();
    recentChoicesRef.current = [];
    recentTimesRef.current = [];
    spamFlagsRef.current = 0;

    setQuestions(picked);
    setZoneIndex(0);
    setSelectedLane(1);
    setHull(MAX_HULL);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setOverdriveCount(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setRelicsFound([]);
    setSonarCharges(2);
    setBrakeCharges(2);
    setSpamNotice(null);
    setRoundFeedback(null);
    setFinalResult(null);
    initWorldEntities();
    setupQuestionTiming(picked[0] ?? null);
    setGameState('PLAYING');
    playTrackSwitchClick();
  }, [deckKey, deckQuestionsPool, initWorldEntities, setupQuestionTiming, userId]);

  const spawnBurst = useCallback((laneIdx: number, color: string, count: number) => {
    const w = worldRef.current;
    const yRatio = LANE_RATIOS[laneIdx] ?? 0.52;
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 0.08 + Math.random() * 0.22;
      w.bursts.push({
        x: 0.28,
        y: yRatio,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.75,
        maxLife: 0.75,
        r: 2.5 + Math.random() * 3.5,
        color,
      });
    }
  }, []);

  const handleLockInGate = useCallback(
    (lane: 0 | 1 | 2, timedOut = false) => {
      const snap = stateSnapRef.current;
      if (snap.gameState !== 'PLAYING' || snap.roundFeedback || !snap.currentQuestion) return;
      if (!timedOut && snap.eliminatedGate === lane) return;

      // Respect reading lock on manual submit
      if (!timedOut && Date.now() < readingLockUntilMsRef.current) {
        return;
      }

      const q = snap.currentQuestion;
      const elapsedMs = Date.now() - questionShownMsRef.current;

      // Anti-guessing pattern check
      if (!timedOut) {
        recentChoicesRef.current = [...recentChoicesRef.current.slice(-5), lane];
        recentTimesRef.current = [...recentTimesRef.current.slice(-5), elapsedMs / 1000];
        const guard = detectGuessPattern({
          recentChoiceIndices: recentChoicesRef.current,
          recentElapsedSec: recentTimesRef.current,
          policy: antiGuessingPolicy,
        });
        if (guard.triggered && guard.messageTh) {
          spamFlagsRef.current += 1;
          setSpamNotice(guard.messageTh);
        } else {
          setSpamNotice(null);
        }
      }

      setSelectedLane(lane);
      worldRef.current.targetLane = lane;

      markQuestionCompletedInDeck({
        userId,
        modeKey: 'deep_sea_reef',
        deckKey,
        questionId: q.id,
        poolSize: deckQuestionsPool.length,
        displayedCorrectIndex: q.correctGate,
      });

      const isCorrect = !timedOut && lane === q.correctGate;
      const nextAnswered = snap.answeredCount + 1;
      setAnsweredCount(nextAnswered);

      if (isCorrect) {
        const nextCombo = snap.combo + 1;
        const nextMaxCombo = Math.max(snap.maxCombo, nextCombo);
        const speedBonus = elapsedMs <= 9000 ? 40 : 0;
        const mult = nextCombo >= 3 ? 2 : 1;
        const pts = (120 + speedBonus) * mult;
        const relic = SUNKEN_RELICS[snap.zoneIndex] ?? `ไข่มุกโซน ${snap.zoneIndex + 1}`;
        const nextRelics = [...snap.relicsFound, relic];
        const nextScore = snap.score + pts;
        const nextCorrect = snap.correctCount + 1;
        const nextOverdrive = nextCombo >= 3 ? snap.overdriveCount + 1 : snap.overdriveCount;

        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        setScore(nextScore);
        setCorrectCount(nextCorrect);
        setOverdriveCount(nextOverdrive);
        setRelicsFound(nextRelics);

        worldRef.current.beamTime = 0.45;
        worldRef.current.beamTargetLane = lane;
        worldRef.current.beamColor = nextCombo >= 3 ? '#fbbf24' : '#34d399';
        worldRef.current.calloutText =
          nextCombo >= 3 ? `OVERDRIVE ×2! +${pts}` : `+${pts} ไข่มุก!`;
        worldRef.current.calloutColor = nextCombo >= 3 ? '#fde047' : '#6ee7b7';
        worldRef.current.calloutLife = 1.2;
        spawnBurst(lane, nextCombo >= 3 ? '#fbbf24' : '#34d399', 18);

        playCorrectChime(nextCombo);
        playCoinCollect();

        setRoundFeedback({
          correct: true,
          chosenGate: lane,
          correctGate: q.correctGate,
          pointsEarned: pts,
          relicEarned: relic,
          explainTh: q.explainTh,
        });
      } else {
        const nextHull = Math.max(0, snap.hull - 1);
        setHull(nextHull);
        setCombo(0);

        worldRef.current.beamTime = 0.38;
        worldRef.current.beamTargetLane = lane;
        worldRef.current.beamColor = '#f87171';
        worldRef.current.shakeTime = 0.45;
        worldRef.current.calloutText = timedOut ? 'ชนแนวหินปะการัง! -1 เกราะ' : 'ประตูผิด! -1 เกราะ';
        worldRef.current.calloutColor = '#fca5a5';
        worldRef.current.calloutLife = 1.25;
        spawnBurst(lane, '#f87171', 16);

        playShieldImpact();
        playWrongBuzz();

        setRoundFeedback({
          correct: false,
          chosenGate: lane,
          correctGate: q.correctGate,
          pointsEarned: 0,
          relicEarned: null,
          explainTh: q.explainTh,
          timedOut,
        });
      }
      setGameState('ROUND_SUMMARY');
    },
    [antiGuessingPolicy, spawnBurst]
  );

  const handleAdvanceNextZone = useCallback(() => {
    const snap = stateSnapRef.current;
    if (snap.gameState !== 'ROUND_SUMMARY') return;

    const zonesDone = snap.zoneIndex + 1;
    if (snap.hull <= 0) {
      finishDive({
        victory: false,
        finalScore: snap.score,
        finalCorrect: snap.correctCount,
        finalAnswered: snap.answeredCount,
        finalMaxCombo: snap.maxCombo,
        finalOverdrive: snap.overdriveCount,
        finalRelics: snap.relicsFound,
        zonesDone: Math.max(0, snap.correctCount),
      });
      return;
    }

    if (zonesDone >= questions.length) {
      finishDive({
        victory: true,
        finalScore: snap.score,
        finalCorrect: snap.correctCount,
        finalAnswered: snap.answeredCount,
        finalMaxCombo: snap.maxCombo,
        finalOverdrive: snap.overdriveCount,
        finalRelics: snap.relicsFound,
        zonesDone,
      });
      return;
    }

    const nextIdx = snap.zoneIndex + 1;
    setZoneIndex(nextIdx);
    setRoundFeedback(null);
    setupQuestionTiming(questions[nextIdx] ?? null);
    setGameState('PLAYING');
    playTrackSwitchClick();
  }, [finishDive, questions, setupQuestionTiming]);

  const handleUseSonarScan = useCallback(() => {
    const snap = stateSnapRef.current;
    if (
      snap.gameState !== 'PLAYING' ||
      snap.roundFeedback ||
      !snap.currentQuestion ||
      sonarCharges <= 0 ||
      snap.eliminatedGate !== null
    ) {
      return;
    }
    const wrongGates = ([0, 1, 2] as const).filter((g) => g !== snap.currentQuestion!.correctGate);
    const toEliminate = wrongGates[Math.floor(Math.random() * wrongGates.length)];
    setEliminatedGate(toEliminate);
    setSonarCharges((c) => Math.max(0, c - 1));
    worldRef.current.sonarWaveRadius = 8;
    worldRef.current.sonarWaveAlpha = 0.95;
    worldRef.current.calloutText = `สแกนโซนาร์! ตัดประตู ${GATE_LABELS[toEliminate]}`;
    worldRef.current.calloutColor = '#6ee7b7';
    worldRef.current.calloutLife = 1.1;
    playTrackSwitchClick();
  }, [sonarCharges]);

  const handleUseCurrentBrake = useCallback(() => {
    const snap = stateSnapRef.current;
    if (
      snap.gameState !== 'PLAYING' ||
      snap.roundFeedback ||
      brakeCharges <= 0 ||
      snap.brakeActiveThisZone
    ) {
      return;
    }
    setBrakeActiveThisZone(true);
    setBrakeCharges((c) => Math.max(0, c - 1));
    worldRef.current.gateProgress = Math.max(0, worldRef.current.gateProgress - 0.18);
    worldRef.current.calloutText = 'ชะลอกระแสน้ำ -55%!';
    worldRef.current.calloutColor = '#7dd3fc';
    worldRef.current.calloutLife = 1.1;
    playTrainBrakeHiss();
  }, [brakeCharges]);

  // Keyboard shortcuts (ArrowUp/ArrowDown, 1/2/3, Space/Enter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (gameState === 'ROUND_SUMMARY') {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleAdvanceNextZone();
        }
        return;
      }
      if (gameState !== 'PLAYING') return;

      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        setSelectedLane((prev) => {
          const next = Math.max(0, prev - 1) as 0 | 1 | 2;
          worldRef.current.targetLane = next;
          playTrackSwitchClick();
          return next;
        });
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setSelectedLane((prev) => {
          const next = Math.min(2, prev + 1) as 0 | 1 | 2;
          worldRef.current.targetLane = next;
          playTrackSwitchClick();
          return next;
        });
      } else if (e.key === '1') {
        setSelectedLane(0);
        worldRef.current.targetLane = 0;
        handleLockInGate(0);
      } else if (e.key === '2') {
        setSelectedLane(1);
        worldRef.current.targetLane = 1;
        handleLockInGate(1);
      } else if (e.key === '3') {
        setSelectedLane(2);
        worldRef.current.targetLane = 2;
        handleLockInGate(2);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleLockInGate(worldRef.current.targetLane);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, handleAdvanceNextZone, handleLockInGate]);

  // Main 60fps Canvas Loop
  useEffect(() => {
    if (gameState !== 'PLAYING' && gameState !== 'ROUND_SUMMARY' && gameState !== 'PAUSED') {
      return;
    }

    const renderFrame = (ts: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(320, Math.round(rect.width));
      const height = Math.max(240, Math.round(rect.height));
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const dt = lastFrameMsRef.current ? Math.min(0.05, (ts - lastFrameMsRef.current) / 1000) : 0.016;
      lastFrameMsRef.current = ts;

      const snap = stateSnapRef.current;
      const w = worldRef.current;
      const activeMotion = snap.gameState === 'PLAYING';
      const depthRatio = Math.min(1, snap.zoneIndex / Math.max(1, TOTAL_ZONES - 1));

      // Update world simulation
      if (activeMotion) {
        const speedScale = snap.brakeActiveThisZone ? 0.45 : 1 + depthRatio * 0.25;
        const travelSec = GATE_TRAVEL_SEC_BASE / speedScale;
        w.gateProgress = Math.min(1, w.gateProgress + dt / travelSec);
        w.scrollX += dt * (72 * speedScale);
        w.propAngle += dt * 18;

        if (w.gateProgress >= 1) {
          handleLockInGate(w.targetLane, true);
        }
      } else if (snap.gameState === 'ROUND_SUMMARY') {
        w.scrollX += dt * 24;
        w.propAngle += dt * 9;
      }

      // Smooth submarine dive physics
      const desiredY = LANE_RATIOS[w.targetLane] ?? 0.52;
      const dy = desiredY - w.subYRatio;
      w.subYRatio += dy * Math.min(1, dt * 11);
      w.subTilt = Math.max(-0.28, Math.min(0.28, dy * 2.2));

      if (w.sonarWaveRadius >= 0) {
        w.sonarWaveRadius += dt * 420;
        w.sonarWaveAlpha = Math.max(0, w.sonarWaveAlpha - dt * 1.1);
        if (w.sonarWaveAlpha <= 0.02) w.sonarWaveRadius = -1;
      }
      if (w.shakeTime > 0) w.shakeTime = Math.max(0, w.shakeTime - dt);
      if (w.beamTime > 0) w.beamTime = Math.max(0, w.beamTime - dt);
      if (w.calloutLife > 0) w.calloutLife = Math.max(0, w.calloutLife - dt);

      // Update bubbles
      for (const b of w.bubbles) {
        b.y -= b.vy * dt * (activeMotion ? 1.2 : 0.5);
        b.x += b.vx * dt;
        if (b.y < -0.05) {
          b.y = 1.05;
          b.x = Math.random();
        }
      }

      // Update critters
      for (const c of w.critters) {
        c.phase += dt * 2.4;
        c.x -= c.speed * dt * (activeMotion ? 1 : 0.35);
        if (c.x < -0.1) {
          c.x = 1.12;
          c.y = 0.14 + Math.random() * 0.72;
        }
      }

      // Update bursts
      for (let i = w.bursts.length - 1; i >= 0; i -= 1) {
        const p = w.bursts[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) w.bursts.splice(i, 1);
      }

      // ==================== RENDER OCEAN CANVAS ====================
      ctx.save();
      if (w.shakeTime > 0) {
        const mag = w.shakeTime * 11;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      // 1. Dynamic Ocean Depth Gradient (Turquoise Reef -> Twilight -> Bioluminescent Abyss)
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      if (depthRatio < 0.4) {
        grad.addColorStop(0, '#0284c7');
        grad.addColorStop(0.55, '#0369a1');
        grad.addColorStop(1, '#0f2942');
      } else if (depthRatio < 0.75) {
        grad.addColorStop(0, '#0f4c81');
        grad.addColorStop(0.55, '#0c2d57');
        grad.addColorStop(1, '#081a36');
      } else {
        grad.addColorStop(0, '#0a1f44');
        grad.addColorStop(0.55, '#07142e');
        grad.addColorStop(1, '#04091a');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // 2. Volumetric Sunbeams (fading gracefully at greater depths)
      const rayAlpha = Math.max(0.03, 0.16 * (1 - depthRatio * 0.75));
      for (let i = 0; i < 4; i += 1) {
        const rx = ((i * 230 - (w.scrollX * 0.18) % 230) + width) % (width + 220) - 80;
        const rayGrad = ctx.createLinearGradient(rx, 0, rx + 70, height * 0.85);
        rayGrad.addColorStop(0, `rgba(186, 230, 253, ${rayAlpha})`);
        rayGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(rx, 0);
        ctx.lineTo(rx + 64, 0);
        ctx.lineTo(rx + 140, height);
        ctx.lineTo(rx + 42, height);
        ctx.closePath();
        ctx.fill();
      }

      // 3. Parallax Seabed & Coral Ridge Silhouettes
      const drawRidge = (speedFactor: number, baseH: number, color: string, amp: number) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, height);
        const step = 48;
        const offset = (w.scrollX * speedFactor) % step;
        for (let x = -step; x <= width + step; x += step) {
          const worldStep = Math.floor((x + w.scrollX * speedFactor) / step);
          const peak = Math.sin(worldStep * 0.9) * amp + Math.cos(worldStep * 1.7) * (amp * 0.5);
          ctx.lineTo(x - offset, height - baseH - peak);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fill();
      };
      drawRidge(0.28, height * 0.18, 'rgba(8, 47, 73, 0.55)', 18);
      drawRidge(0.55, height * 0.1, 'rgba(4, 24, 46, 0.85)', 12);

      // 4. Subtle Depth Lane Guides (3 lanes)
      for (let i = 0; i < 3; i += 1) {
        const ly = height * LANE_RATIOS[i];
        ctx.strokeStyle =
          w.targetLane === i ? 'rgba(56, 189, 248, 0.34)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = w.targetLane === i ? 1.5 : 1;
        ctx.setLineDash([8, 10]);
        ctx.beginPath();
        ctx.moveTo(width * 0.08, ly);
        ctx.lineTo(width * 0.95, ly);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 5. Ambient Marine Wildlife
      for (const c of w.critters) {
        const cx = c.x * width;
        const cy = c.y * height + Math.sin(c.phase) * 7;
        ctx.save();
        ctx.translate(cx, cy);
        if (c.kind === 'jelly') {
          ctx.fillStyle = c.hue;
          ctx.globalAlpha = 0.45 + depthRatio * 0.3;
          ctx.beginPath();
          ctx.arc(0, 0, c.size * 0.65, Math.PI, 0);
          ctx.fill();
          ctx.strokeStyle = c.hue;
          ctx.lineWidth = 1.5;
          for (let t = -1; t <= 1; t += 1) {
            ctx.beginPath();
            ctx.moveTo(t * 4, 0);
            ctx.quadraticCurveTo(t * 4 + Math.sin(c.phase + t) * 4, 9, t * 3, 17);
            ctx.stroke();
          }
        } else if (c.kind === 'manta') {
          ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
          ctx.beginPath();
          ctx.moveTo(-c.size * 1.1, 0);
          ctx.quadraticCurveTo(0, -c.size * 0.85, c.size * 0.8, 0);
          ctx.quadraticCurveTo(0, c.size * 0.85, -c.size * 1.1, 0);
          ctx.fill();
        } else {
          ctx.fillStyle = c.hue;
          ctx.globalAlpha = 0.55;
          ctx.beginPath();
          ctx.ellipse(0, 0, c.size * 0.75, c.size * 0.4, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(c.size * 0.65, 0);
          ctx.lineTo(c.size * 1.15, -c.size * 0.38);
          ctx.lineTo(c.size * 1.15, c.size * 0.38);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 6. Floating Bubbles / Bioluminescent Plankton
      for (const b of w.bubbles) {
        ctx.beginPath();
        ctx.arc(b.x * width, b.y * height, b.r, 0, Math.PI * 2);
        ctx.fillStyle =
          depthRatio > 0.6
            ? `rgba(103, 232, 249, ${b.alpha * 0.7})`
            : `rgba(224, 242, 254, ${b.alpha})`;
        ctx.fill();
      }

      // 7. Approaching 3 Relic Answer Gates
      const subX = width * 0.2;
      const subY = height * w.subYRatio;
      const gateX = width * (0.86 - w.gateProgress * 0.56);

      if (snap.currentQuestion) {
        for (let i = 0; i < 3; i += 1) {
          const gy = height * LANE_RATIOS[i];
          const isElim = snap.eliminatedGate === i;
          const isTargeted = w.targetLane === i;
          const fb = snap.roundFeedback;

          ctx.save();
          ctx.translate(gateX, gy);

          let ringColor = isTargeted ? '#38bdf8' : 'rgba(148, 163, 184, 0.55)';
          let fillColor = isTargeted ? 'rgba(14, 116, 144, 0.85)' : 'rgba(15, 23, 42, 0.72)';
          if (isElim) {
            ringColor = 'rgba(100, 116, 139, 0.3)';
            fillColor = 'rgba(15, 23, 42, 0.3)';
          } else if (fb) {
            if (i === fb.correctGate) {
              ringColor = '#34d399';
              fillColor = 'rgba(6, 95, 70, 0.9)';
            } else if (i === fb.chosenGate && !fb.correct) {
              ringColor = '#f87171';
              fillColor = 'rgba(127, 29, 29, 0.9)';
            }
          }

          // Pearl Gate Capsule
          const boxW = Math.min(200, width * 0.27);
          const boxH = 44;
          ctx.beginPath();
          ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, 12);
          ctx.fillStyle = fillColor;
          ctx.fill();
          ctx.lineWidth = isTargeted ? 2.5 : 1.5;
          ctx.strokeStyle = ringColor;
          ctx.stroke();

          // Gate Letter Badge
          ctx.beginPath();
          ctx.arc(-boxW / 2 + 20, 0, 12, 0, Math.PI * 2);
          ctx.fillStyle = isElim ? '#475569' : isTargeted ? '#0ea5e9' : '#1e293b';
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(GATE_LABELS[i], -boxW / 2 + 20, 0.5);

          // Choice Preview Text
          ctx.fillStyle = isElim ? 'rgba(148,163,184,0.45)' : '#f8fafc';
          ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'left';
          const rawLabel = isElim ? 'ตัดออกแล้ว' : snap.currentQuestion.gates[i];
          const maxChars = width < 520 ? 13 : 19;
          const displayLabel =
            rawLabel.length > maxChars ? `${rawLabel.slice(0, maxChars - 1)}…` : rawLabel;
          ctx.fillText(displayLabel, -boxW / 2 + 38, 0.5);

          ctx.restore();
        }
      }

      // 8. Sonar Scan Expanding Pulse Ring
      if (w.sonarWaveRadius >= 0) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(subX + 22, subY, w.sonarWaveRadius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(52, 211, 153, ${w.sonarWaveAlpha})`;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }

      // 9. Sonar Grapple Beam on Lock-In
      if (w.beamTime > 0) {
        const targetY = height * (LANE_RATIOS[w.beamTargetLane] ?? 0.52);
        ctx.save();
        ctx.strokeStyle = w.beamColor;
        ctx.lineWidth = 5 * (w.beamTime / 0.45);
        ctx.shadowColor = w.beamColor;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.moveTo(subX + 34, subY);
        ctx.lineTo(gateX - 30, targetY);
        ctx.stroke();
        ctx.restore();
      }

      // 10. Draw Brass & Turquoise Scholar Submarine
      ctx.save();
      ctx.translate(subX, subY + Math.sin(ts * 0.004) * 3.5);
      ctx.rotate(w.subTilt);

      // Headlamp underwater cone
      const lampGrad = ctx.createLinearGradient(28, 0, 155, 0);
      lampGrad.addColorStop(
        0,
        snap.combo >= 3 ? 'rgba(253, 224, 71, 0.34)' : 'rgba(186, 230, 253, 0.25)'
      );
      lampGrad.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = lampGrad;
      ctx.beginPath();
      ctx.moveTo(26, -6);
      ctx.lineTo(155, -36);
      ctx.lineTo(155, 36);
      ctx.lineTo(26, 6);
      ctx.closePath();
      ctx.fill();

      // Golden Overdrive Aura when combo >= 3
      if (snap.combo >= 3) {
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, 0, 44, 24, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Spinning Propeller
      ctx.fillStyle = '#f59e0b';
      const propH = 8 + Math.abs(Math.sin(w.propAngle)) * 8;
      ctx.fillRect(-44, -propH / 2, 6, propH);

      // Conning Tower & Periscope
      ctx.fillStyle = '#0f766e';
      ctx.beginPath();
      ctx.roundRect(-12, -26, 22, 14, 5);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(0, -34);
      ctx.lineTo(8, -34);
      ctx.stroke();

      // Main Hull (Brass & Teal)
      const hullGrad = ctx.createLinearGradient(0, -18, 0, 18);
      hullGrad.addColorStop(0, '#fcd34d');
      hullGrad.addColorStop(0.5, '#d97706');
      hullGrad.addColorStop(1, '#92400e');
      ctx.fillStyle = hullGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, 36, 17, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Teal Stripe
      ctx.fillStyle = '#0d9488';
      ctx.fillRect(-20, -3, 36, 6);

      // Front Glass Dome Viewport
      ctx.beginPath();
      ctx.arc(24, 0, 9.5, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Specular glass highlight
      ctx.beginPath();
      ctx.arc(27, -3, 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();

      // Side Portholes
      for (const px of [-10, 4]) {
        ctx.beginPath();
        ctx.arc(px, 0, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fef08a';
        ctx.fill();
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // 11. Burst Particles
      for (const p of w.bursts) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x * width, p.y * height, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 12. Floating Callout Text
      if (w.calloutLife > 0 && w.calloutText) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, w.calloutLife);
        ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = w.calloutColor;
        ctx.fillText(w.calloutText, subX + 90, subY - 36 - (1.25 - w.calloutLife) * 20);
        ctx.restore();
      }

      // Depth Progress Bar at very bottom of canvas
      ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.fillRect(0, height - 6, width, 6);
      ctx.fillStyle = snap.combo >= 3 ? '#fbbf24' : '#38bdf8';
      ctx.fillRect(0, height - 6, width * (1 - w.gateProgress), 6);

      ctx.restore();

      rafRef.current = window.requestAnimationFrame(renderFrame);
    };

    lastFrameMsRef.current = 0;
    rafRef.current = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [gameState, handleLockInGate]);

  /* ==================== TITLE MENU ==================== */
  if (gameState === 'TITLE_MENU') {
    const meta = REEF_DECK_META[deckKey];
    return (
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            กลับลานเกม
          </button>
          <div className="text-xs font-medium text-slate-500">
            สถิติสูงสุด <span className="font-mono font-bold tabular-nums text-slate-900">{bestScore}</span> คะแนน
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="relative h-60 w-full overflow-hidden bg-gradient-to-br from-sky-900 via-cyan-900 to-slate-950">
            {!bannerImgFailed ? (
              <img
                src={DEEP_SEA_REEF_IMAGE_SRC}
                alt="เรือดำน้ำสำรวจมหาสมุทรความรู้"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-cyan-200">
                <Compass className="h-14 w-14 opacity-70" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
            <div className="absolute right-0 bottom-0 left-0 p-6 text-white">
              <div className="text-xs font-medium text-cyan-200">
                เกมสำรวจใต้สมุทร 60fps · {meta.badgeText}
              </div>
              <h2 className="mt-1 text-2xl font-bold tracking-tight">
                เรือดำน้ำสำรวจมหาสมุทรความรู้ (Abyssal Reef Explorer)
              </h2>
              <p className="mt-1 max-w-2xl text-xs text-slate-200">{meta.subtitleTh}</p>
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold text-slate-900">1. บังคับความลึก 3 ระดับ</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  อ่านโจทย์แล้วคลิกเลือกประตูไข่มุก A / B / C (หรือกดปุ่ม 1, 2, 3 / ลูกศรขึ้น-ลง) เพื่อยิงคลื่นโซนาร์เก็บสมบัติก่อนแนวหินจะเข้าใกล้
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold text-slate-900">2. โหมดเรืองแสง Overdrive ×2</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  ตอบถูกติดกัน 3 โซนขึ้นไปเพื่อเปิดเกราะเรืองแสงคูณคะแนน 2 เท่า พร้อมสะสมสมบัติใต้สมุทรครบ 12 ชิ้นถึงความลึก 1,200 เมตร
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="text-xs font-bold text-slate-900">3. อุปกรณ์ช่วยดำน้ำ 2 ชนิด</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  ใช้ "สแกนโซนาร์" ตัดตัวเลือกผิด 1 ประตู (2 ครั้ง) และ "ชะลอกระแสน้ำ" เพิ่มเวลาคิดโจทย์ยาก (2 ครั้ง) · เพดานสูงสุด 110 เหรียญ/รอบ
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="text-xs text-slate-500">
                12 โซนความลึก (100–1,200 ม.) · เกราะความดัน 3 ดวง · พร้อมเฉลยสั้นทุกข้อ
              </div>
              <button
                type="button"
                onClick={startDive}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#0B3A63]"
              >
                <Play className="h-4 w-4" />
                เริ่มภารกิจดำน้ำ
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== GAME OVER / VICTORY SUMMARY ==================== */
  if (gameState === 'GAME_OVER' && finalResult) {
    const accuracy =
      finalResult.answeredCount > 0
        ? Math.round((finalResult.correctCount / finalResult.answeredCount) * 100)
        : 0;
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div
            className={`px-6 py-5 text-white ${
              finalResult.victory
                ? 'bg-gradient-to-r from-cyan-700 via-sky-700 to-indigo-800'
                : 'bg-gradient-to-r from-slate-800 to-slate-900'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-cyan-100">
                  {finalResult.victory ? 'พิชิตภารกิจใต้สมุทรสำเร็จ' : 'ยุติการดำน้ำฉุกเฉิน'}
                </div>
                <h2 className="mt-1 text-2xl font-bold">
                  {finalResult.victory
                    ? 'สำรวจครบ 1,200 เมตร สู่ก้นสมุทรความรู้!'
                    : `ดำน้ำถึงความลึก ${finalResult.maxDepthMeters} เมตร`}
                </h2>
              </div>
              <div className="flex items-center gap-1">
                {[1, 2, 3].map((n) => (
                  <Star
                    key={n}
                    className={`h-7 w-7 ${
                      n <= finalResult.starsEarned
                        ? 'fill-amber-300 text-amber-300'
                        : 'text-white/25'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">คะแนนรวม</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
                  {finalResult.score.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">ความแม่นยำ</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700">
                  {finalResult.correctCount}/{finalResult.answeredCount} ({accuracy}%)
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">รางวัลเหรียญ</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-amber-600">
                  +{finalResult.coinsEarned}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] text-slate-500">ค่าประสบการณ์</div>
                <div className="mt-1 font-mono text-xl font-bold tabular-nums text-sky-700">
                  +{finalResult.xpEarned} XP
                </div>
              </div>
            </div>

            {finalResult.relicsFound.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-800">
                  สมบัติใต้สมุทรที่ค้นพบ ({finalResult.relicsFound.length} ชิ้น)
                </div>
                <div className="flex flex-wrap gap-2 text-xs text-slate-700">
                  {finalResult.relicsFound.map((relic, idx) => (
                    <span
                      key={`${relic}-${idx}`}
                      className="rounded-lg border border-cyan-200 bg-cyan-50/70 px-2.5 py-1 font-medium text-cyan-950"
                    >
                      {idx + 1}. {relic}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onExit}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" />
                กลับลานเกม
              </button>
              <button
                type="button"
                onClick={startDive}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B3A63]"
              >
                <RotateCcw className="h-4 w-4" />
                เล่นรอบใหม่
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== ACTIVE GAMEPLAY & ROUND SUMMARY ==================== */
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Unobtrusive Top HUD */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            ออก
          </button>
          <span className="font-bold text-slate-900">
            โซน {zoneIndex + 1}/{TOTAL_ZONES} · ลึก {currentDepthMeters} ม.
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
            <Shield className="h-3.5 w-3.5 text-cyan-600" />
            เกราะ {hull}/{MAX_HULL}
          </span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span className="font-mono font-bold tabular-nums text-slate-900">
            {score.toLocaleString()} คะแนน
          </span>
          {combo >= 2 && (
            <>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="inline-flex items-center gap-1 font-bold text-amber-600">
                <Flame className="h-3.5 w-3.5" />
                คอมโบ x{combo} {isOverdrive ? '(Overdrive ×2)' : ''}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={gameState !== 'PLAYING' || sonarCharges <= 0 || eliminatedGate !== null}
            onClick={handleUseSonarScan}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-45"
          >
            <Radar className="h-3.5 w-3.5" />
            โซนาร์ ({sonarCharges})
          </button>
          <button
            type="button"
            disabled={gameState !== 'PLAYING' || brakeCharges <= 0 || brakeActiveThisZone}
            onClick={handleUseCurrentBrake}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-45"
          >
            <Waves className="h-3.5 w-3.5" />
            ชะลอน้ำ ({brakeCharges})
          </button>
          <button
            type="button"
            onClick={() =>
              setGameState((prev) => (prev === 'PAUSED' ? 'PLAYING' : prev === 'PLAYING' ? 'PAUSED' : prev))
            }
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {gameState === 'PAUSED' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {gameState === 'PAUSED' ? 'เล่นต่อ' : 'พัก'}
          </button>
        </div>
      </div>

      {/* 60fps Deep-Sea Canvas Viewport */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-sm">
        <canvas
          ref={canvasRef}
          className="block h-[270px] w-full sm:h-[310px]"
          aria-label="พื้นที่จำลองเรือดำน้ำสำรวจมหาสมุทร"
        />

        {gameState === 'PAUSED' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-white backdrop-blur-xs">
            <Anchor className="h-9 w-9 text-cyan-300" />
            <div className="mt-2 text-lg font-bold">หยุดพักการดำน้ำชั่วคราว</div>
            <button
              type="button"
              onClick={() => setGameState('PLAYING')}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-cyan-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400"
            >
              <Play className="h-4 w-4" />
              ดำน้ำต่อ
            </button>
          </div>
        )}
      </div>

      {/* Question Card & 3 Depth Gate Controls */}
      {currentQuestion && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              วิชา{currentQuestion.subjectTh} · สมบัติประจำโซน: {SUNKEN_RELICS[zoneIndex] ?? 'ไข่มุกความรู้'}
            </span>
            {readingLockSec > 0 && gameState === 'PLAYING' ? (
              <span className="font-semibold text-amber-700">
                กรุณาอ่านโจทย์ให้ครบก่อนเลือก ({readingLockSec} วิ)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-slate-500">
                <Gauge className="h-3.5 w-3.5" />
                คลิกประตูหรือกดปุ่ม 1 / 2 / 3
              </span>
            )}
          </div>

          <h3 className="text-base font-bold leading-relaxed text-slate-900 sm:text-lg">
            {currentQuestion.prompt}
          </h3>

          {spamNotice && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900">
              {spamNotice}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {currentQuestion.gates.map((choiceText, idx) => {
              const laneIdx = idx as 0 | 1 | 2;
              const isElim = eliminatedGate === laneIdx;
              const isSelected = selectedLane === laneIdx;
              const fb = roundFeedback;

              let cardCls =
                'border-slate-200 bg-white text-slate-900 hover:border-sky-400 hover:bg-sky-50/50';
              if (isElim) {
                cardCls = 'border-slate-200 bg-slate-100 text-slate-400 line-through opacity-55';
              } else if (fb) {
                if (laneIdx === fb.correctGate) {
                  cardCls = 'border-emerald-500 bg-emerald-50 text-emerald-950';
                } else if (laneIdx === fb.chosenGate && !fb.correct) {
                  cardCls = 'border-red-400 bg-red-50 text-red-950';
                } else {
                  cardCls = 'border-slate-200 bg-slate-50 text-slate-500';
                }
              } else if (isSelected) {
                cardCls = 'border-sky-500 bg-sky-50/70 text-slate-900 ring-2 ring-sky-200';
              }

              return (
                <button
                  key={laneIdx}
                  type="button"
                  disabled={
                    gameState !== 'PLAYING' || isElim || readingLockSec > 0
                  }
                  onMouseEnter={() => {
                    if (gameState === 'PLAYING' && !isElim) {
                      setSelectedLane(laneIdx);
                      worldRef.current.targetLane = laneIdx;
                    }
                  }}
                  onClick={() => handleLockInGate(laneIdx)}
                  className={`flex min-h-[64px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition disabled:cursor-not-allowed ${cardCls}`}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
                    {GATE_LABELS[laneIdx]}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium text-slate-500">{DEPTH_LABELS[laneIdx]}</div>
                    <div className="text-sm font-semibold leading-snug">{choiceText}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Instant Educational Explanation & Next Dive Trigger */}
          {roundFeedback && (
            <div
              className={`rounded-xl border p-4 space-y-3 ${
                roundFeedback.correct
                  ? 'border-emerald-200 bg-emerald-50/70'
                  : 'border-red-200 bg-red-50/70'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold">
                  {roundFeedback.correct ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      <span className="text-emerald-950">
                        เก็บสมบัติสำเร็จ! +{roundFeedback.pointsEarned} คะแนน
                        {roundFeedback.relicEarned ? ` · ได้รับ "${roundFeedback.relicEarned}"` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 text-red-600" />
                      <span className="text-red-950">
                        {roundFeedback.timedOut
                          ? 'หมดเวลาประจำโซน! ชนแนวปะการัง (-1 เกราะ)'
                          : `ยังไม่ถูก! คำตอบที่ถูกต้องคือประตู ${GATE_LABELS[roundFeedback.correctGate]}`}
                      </span>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleAdvanceNextZone}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  {hull <= 0 || zoneIndex + 1 >= questions.length ? (
                    <>
                      <Trophy className="h-4 w-4 text-amber-300" />
                      ดูสรุปภารกิจ
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 text-cyan-300" />
                      ดำน้ำสู่ความลึก {(zoneIndex + 2) * METERS_PER_ZONE} ม.
                    </>
                  )}
                </button>
              </div>
              <p className="text-xs leading-relaxed text-slate-700">
                <span className="font-bold">คำอธิบาย: </span>
                {roundFeedback.explainTh}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
