import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  FastForward,
  Flame,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  TrainFront,
  Trophy,
  Wind,
  XCircle,
} from 'lucide-react';
import { CHRONO_EXPRESS_IMAGE_SRC } from '../../lib/gameArenaEngine';
import {
  playCoinCollect,
  playCorrectChime,
  playShieldImpact,
  playTrackSwitchClick,
  playTrainBrakeHiss,
  playTrainWhistle,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import {
  drawNonRepeatingItems,
  markQuestionCompletedInDeck,
  permuteThreeOptions,
} from '../../lib/noRepeatQuestionDeck';

export type ChronoDeckKey = 'all' | 'math_sci' | 'thai_eng_soc';

export const CHRONO_DECK_META: Record<
  ChronoDeckKey,
  { titleTh: string; subtitleTh: string; badgeText: string }
> = {
  all: {
    titleTh: 'เส้นทางรวม 6 วิชา ม.1 (36 สถานี)',
    subtitleTh: 'คลังโจทย์รถไฟด่วน 36 สถานี คณิต · วิทย์ · อังกฤษ · ไทย · สังคม · มิติสัมพันธ์',
    badgeText: '36 สถานี · ครบทุกวิชา',
  },
  math_sci: {
    titleTh: 'สายด่วนคณิต–วิทย์–มิติสัมพันธ์',
    subtitleTh: 'อัตราส่วน ร้อยละ ปริมาตร สมการ แรง-ไฟฟ้า ระบบร่างกาย และพันธุกรรม',
    badgeText: '18 สถานี · สายวิทย์-คณิต',
  },
  thai_eng_soc: {
    titleTh: 'สายด่วนไทย–อังกฤษ–สังคม',
    subtitleTh: 'ชนิดของคำ โวหารภาพพจน์ Grammar/Prepositions ประวัติศาสตร์และภูมิศาสตร์',
    badgeText: '18 สถานี · สายภาษา-สังคม',
  },
};

export interface ChronoTrainResult {
  deckKey: ChronoDeckKey;
  victory: boolean;
  score: number;
  stationsCleared: number;
  expressBridgesCleared: number;
  correctCount: number;
  answeredCount: number;
  maxCombo: number;
  turboCount: number;
  starsEarned: 1 | 2 | 3;
  activeSec: number;
  coinsEarned: number;
  xpEarned: number;
  coinBreakdown: Array<{ label: string; coins: number }>;
}

interface ChronoTrainGameProps {
  userId?: string;
  deckKey: ChronoDeckKey;
  bestScore?: number;
  onExit: () => void;
  onComplete: (result: ChronoTrainResult) => void;
}

interface RailQuestion {
  id: string;
  deckGroup: 'math_sci' | 'thai_eng_soc';
  subjectTh: string;
  prompt: string;
  tracks: [string, string, string];
  correctTrack: 0 | 1 | 2;
  explainTh: string;
}

const RAIL_QUESTIONS: RailQuestion[] = [
  // ==================== MATH & SCIENCE (18) ====================
  {
    id: 'ch-1',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'อัตราส่วน 3 : 5 เท่ากับ 18 : ___',
    tracks: ['25', '30', '35'],
    correctTrack: 1,
    explainTh: '3 × 6 = 18 ดังนั้น 5 × 6 = 30',
  },
  {
    id: 'ch-2',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ลูกบาศก์ยาวด้านละ 5 ซม. มีปริมาตรกี่ ลบ.ซม.',
    tracks: ['75 ลบ.ซม.', '125 ลบ.ซม.', '150 ลบ.ซม.'],
    correctTrack: 1,
    explainTh: 'ปริมาตรลูกบาศก์ = 5 × 5 × 5 = 125 ลบ.ซม.',
  },
  {
    id: 'ch-3',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ลดราคา 25% จากราคาป้าย 800 บาท ต้องจ่ายกี่บาท',
    tracks: ['550 บาท', '600 บาท', '650 บาท'],
    correctTrack: 1,
    explainTh: 'ลด 25% = 200 บาท จึงจ่าย 800 - 200 = 600 บาท',
  },
  {
    id: 'ch-4',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ถ้า 3(x + 2) = 27 ค่า x เท่ากับข้อใด',
    tracks: ['7', '8', '9'],
    correctTrack: 0,
    explainTh: 'x + 2 = 27 ÷ 3 = 9 ดังนั้น x = 9 - 2 = 7',
  },
  {
    id: 'ch-5',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ผลบวกของจำนวนเฉพาะ 3 ตัวแรกคือข้อใด',
    tracks: ['6', '9', '10'],
    correctTrack: 2,
    explainTh: 'จำนวนเฉพาะ 3 ตัวแรกคือ 2, 3, 5 รวมเป็น 2 + 3 + 5 = 10',
  },
  {
    id: 'ch-6',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'สามเหลี่ยมฐาน 14 ซม. สูง 10 ซม. มีพื้นที่เท่าไร',
    tracks: ['70 ตร.ซม.', '120 ตร.ซม.', '140 ตร.ซม.'],
    correctTrack: 0,
    explainTh: 'พื้นที่สามเหลี่ยม = ½ × 14 × 10 = 70 ตร.ซม.',
  },
  {
    id: 'ch-7',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'รถไฟแล่นด้วยอัตราเร็ว 90 กม./ชม. นาน 2.5 ชม. ได้ระยะทางกี่ กม.',
    tracks: ['200 กม.', '225 กม.', '240 กม.'],
    correctTrack: 1,
    explainTh: 'ระยะทาง = 90 × 2.5 = 225 กิโลเมตร',
  },
  {
    id: 'ch-8',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'ค่าเฉลี่ยของ 12, 18, 24 และ 26 คือข้อใด',
    tracks: ['18', '20', '22'],
    correctTrack: 1,
    explainTh: '(12 + 18 + 24 + 26) ÷ 4 = 80 ÷ 4 = 20',
  },
  {
    id: 'ch-9',
    deckGroup: 'math_sci',
    subjectTh: 'คณิต',
    prompt: 'มุมตรงข้ามที่เกิดจากเส้นตรง 2 เส้นตัดกันมีขนาดเป็นอย่างไร',
    tracks: ['เท่ากันเสมอ', 'รวมกันได้ 90°', 'ต่างกัน 45°'],
    correctTrack: 0,
    explainTh: 'สมบัติเรขาคณิต: มุมตรงข้ามจะมีขนาดเท่ากันเสมอ',
  },
  {
    id: 'ch-10',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'อวัยวะใดทำหน้าที่สูบฉีดเลือดไปเลี้ยงทั่วร่างกาย',
    tracks: ['ปอด', 'หัวใจ', 'ตับ'],
    correctTrack: 1,
    explainTh: 'หัวใจทำหน้าที่บีบตัวสูบฉีดเลือดผ่านหลอดเลือดทั่วร่างกาย',
  },
  {
    id: 'ch-11',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'วัสดุใดนำไฟฟ้าได้ดีที่สุดในกลุ่มนี้',
    tracks: ['ทองแดง', 'ยางพารา', 'แก้ว'],
    correctTrack: 0,
    explainTh: 'ทองแดงเป็นโลหะตัวนำไฟฟ้าที่ดี นิยมใช้ทำสายไฟ',
  },
  {
    id: 'ch-12',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'การแยกผงตะไบเหล็กออกจากทรายควรใช้วิธีใด',
    tracks: ['ใช้แม่เหล็กดูด', 'การกรอง', 'การระเหยแห้ง'],
    correctTrack: 0,
    explainTh: 'ผงเหล็กเป็นสารแม่เหล็ก จึงใช้แม่เหล็กดูดแยกออกได้ทันที',
  },
  {
    id: 'ch-13',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'พืชสังเคราะห์ด้วยแสงแล้วปล่อยแก๊สใดออกมา',
    tracks: ['ไนโตรเจน', 'ออกซิเจน', 'มีเทน'],
    correctTrack: 1,
    explainTh: 'การสังเคราะห์ด้วยแสงใช้น้ำ+CO₂+แสง ได้น้ำตาลและแก๊สออกซิเจน',
  },
  {
    id: 'ch-14',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'เงามืดและเงามัวเกิดขึ้นเพราะสมบัติใดของแสง',
    tracks: ['แสงเดินทางเป็นเส้นตรง', 'แสงหักเหในน้ำ', 'แสงกระจายสี'],
    correctTrack: 0,
    explainTh: 'เมื่อวัตถุทึบแสงขวางทางเดินตรงของแสงจะเกิดเงามืดและเงามัว',
  },
  {
    id: 'ch-15',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'หินแกรนิตจัดเป็นหินประเภทใด',
    tracks: ['หินอัคนี', 'หินตะกอน', 'หินแปร'],
    correctTrack: 0,
    explainTh: 'หินแกรนิตเกิดจากการเย็นตัวของแมกมาใต้เปลือกโลก (หินอัคนีแทรกซอน)',
  },
  {
    id: 'ch-16',
    deckGroup: 'math_sci',
    subjectTh: 'วิทย์',
    prompt: 'เสียงไม่สามารถเดินทางผ่านตัวกลางใดได้',
    tracks: ['น้ำทะเล', 'แท่งเหล็ก', 'สุญญากาศ'],
    correctTrack: 2,
    explainTh: 'คลื่นเสียงเป็นคลื่นกล ต้องอาศัยตัวกลาง จึงเดินทางในสุญญากาศไม่ได้',
  },
  {
    id: 'ch-17',
    deckGroup: 'math_sci',
    subjectTh: 'มิติสัมพันธ์',
    prompt: 'อนุกรม 3, 6, 11, 18, 27, ___ ตัวถัดไปคือ',
    tracks: ['36', '38', '40'],
    correctTrack: 1,
    explainTh: 'ผลต่างเพิ่มขึ้นทีละ 2 (+3, +5, +7, +9, +11) → 27 + 11 = 38',
  },
  {
    id: 'ch-18',
    deckGroup: 'math_sci',
    subjectTh: 'มิติสัมพันธ์',
    prompt: 'ลูกเต๋ามาตรฐานด้านตรงข้ามรวมกันได้ 7 ถ้าหงายหน้า 2 ด้านล่างคือ',
    tracks: ['4', '5', '6'],
    correctTrack: 1,
    explainTh: '7 - 2 = 5 ด้านตรงข้ามของหน้า 2 คือหน้า 5',
  },

  // ==================== THAI, ENGLISH & SOCIAL (18) ====================
  {
    id: 'ch-19',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'ไทย',
    prompt: 'ข้อใดเป็นคำประสมทั้งหมด',
    tracks: ['แม่น้ำ พ่อค้า', 'สวย งาม', 'กระโดด วิ่ง'],
    correctTrack: 0,
    explainTh: 'แม่+น้ำ และ พ่อ+ค้า เกิดจากการนำคำมูลมาประสมกันเกิดความหมายใหม่',
  },
  {
    id: 'ch-20',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'ไทย',
    prompt: 'ประโยค "ลมหายใจของป่าค่อยๆ แผ่วลง" ใช้โวหารภาพพจน์ใด',
    tracks: ['บุคลาธิษฐาน', 'อุปมา', 'อติพจน์'],
    correctTrack: 0,
    explainTh: 'บุคลาธิษฐาน คือการสมมุติสิ่งไม่มีชีวิตให้มีกิริยาเหมือนมนุษย์ (หายใจ)',
  },
  {
    id: 'ch-21',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'ไทย',
    prompt: 'คำว่า "อัศจรรย์" อ่านออกเสียงอย่างไรจึงถูกต้อง',
    tracks: ['อัด-สะ-จัน', 'อัด-จัน', 'อะ-สะ-จัน'],
    correctTrack: 0,
    explainTh: 'อัศจรรย์ อ่านว่า อัด-สะ-จัน (ร หัน มี ย การันต์ออกเสียงแม่กน)',
  },
  {
    id: 'ch-22',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'ไทย',
    prompt: 'สำนวน "น้ำขึ้นให้รีบตัก" มีความหมายตรงกับข้อใด',
    tracks: ['มีโอกาสดีให้รีบทำ', 'ประหยัดน้ำหน้าแล้ง', 'ทำงานแบบเร่งรีบ'],
    correctTrack: 0,
    explainTh: 'น้ำขึ้นให้รีบตัก หมายถึงเมื่อมีโอกาสดีเข้ามาควรรีบฉวยโอกาสลงมือทำ',
  },
  {
    id: 'ch-23',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'ไทย',
    prompt: 'กาพย์ยานี 11 วรรคหน้าและวรรคหลังมีกี่คำ',
    tracks: ['วรรคหน้า 5 หลัง 6', 'วรรคหน้า 6 หลัง 5', 'วรรคหน้า 4 หลัง 6'],
    correctTrack: 0,
    explainTh: 'กาพย์ยานี 11: วรรคหน้า 5 คำ วรรคหลัง 6 คำ รวมบาทละ 11 คำ',
  },
  {
    id: 'ch-24',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'ไทย',
    prompt: 'คำใดสะกดถูกต้องตามพจนานุกรม',
    tracks: ['อนุญาติ', 'อนุญาต', 'อณุญาต'],
    correctTrack: 1,
    explainTh: 'คำที่สะกดถูกต้องคือ "อนุญาต" (ไม่มีสระอิที่ ต)',
  },
  {
    id: 'ch-25',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'The train arrives ___ 7:30 a.m. every day.',
    tracks: ['in', 'on', 'at'],
    correctTrack: 2,
    explainTh: 'ใช้ "at" นำหน้าเวลาที่ระบุชั่วโมงชัดเจน เช่น at 7:30 a.m.',
  },
  {
    id: 'ch-26',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'If it rains tomorrow, we ___ stay at home.',
    tracks: ['will', 'would', 'did'],
    correctTrack: 0,
    explainTh: 'First Conditional (If + Present Simple, S + will + V1)',
  },
  {
    id: 'ch-27',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'There isn\'t ___ milk left in the fridge.',
    tracks: ['some', 'any', 'many'],
    correctTrack: 1,
    explainTh: 'ประโยคปฏิเสธกับคำนามนับไม่ได้ (milk) ใช้ "any"',
  },
  {
    id: 'ch-28',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'Choose the synonym (คำเหมือน) of "begin".',
    tracks: ['start', 'finish', 'pause'],
    correctTrack: 0,
    explainTh: '"start" มีความหมายเหมือน "begin" (เริ่มต้น)',
  },
  {
    id: 'ch-29',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'A: "Thank you for your help!"  B: "___"',
    tracks: ['You\'re welcome.', 'Never mind it.', 'Yes, I do.'],
    correctTrack: 0,
    explainTh: 'การตอบรับคำขอบคุณอย่างสุภาพใช้ "You\'re welcome."',
  },
  {
    id: 'ch-30',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'อังกฤษ',
    prompt: 'This book is ___ interesting than that movie.',
    tracks: ['more', 'most', 'very'],
    correctTrack: 0,
    explainTh: 'ขั้นกว่าของคำคุณศัพท์หลายพยางค์ใช้ "more + adj + than"',
  },
  {
    id: 'ch-31',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'สังคม',
    prompt: 'พ่อขุนรามคำแหงมหาราชทรงประดิษฐ์อักษรไทยในปี พ.ศ. ใด',
    tracks: ['พ.ศ. 1826', 'พ.ศ. 1893', 'พ.ศ. 2325'],
    correctTrack: 0,
    explainTh: 'ทรงประดิษฐ์ลายสือไทยใน พ.ศ. 1826 สมัยกรุงสุโขทัย',
  },
  {
    id: 'ch-32',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'สังคม',
    prompt: 'ทิวเขาใดกั้นพรมแดนระหว่างภาคกลางกับภาคตะวันออกเฉียงเหนือ',
    tracks: ['ทิวเขาเพชรบูรณ์', 'ทิวเขาถนนธงชัย', 'ทิวเขาสันกาลาคีรี'],
    correctTrack: 0,
    explainTh: 'ทิวเขาเพชรบูรณ์และดงพญาเย็นกั้นระหว่างภาคกลางกับภาคอีสาน',
  },
  {
    id: 'ch-33',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'สังคม',
    prompt: 'หลักเศรษฐกิจพอเพียงประกอบด้วย "3 ห่วง" ข้อใดไม่ใช่ 3 ห่วง',
    tracks: ['พอประมาณ', 'มีเหตุผล', 'แข่งขันสูงสุด'],
    correctTrack: 2,
    explainTh: '3 ห่วงคือ พอประมาณ มีเหตุผล และมีภูมิคุ้มกันที่ดีในตัว',
  },
  {
    id: 'ch-34',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'สังคม',
    prompt: 'อาเซียน (ASEAN) ก่อตั้งขึ้นเมื่อวันที่ 8 สิงหาคม พ.ศ. 2510 ที่ใด',
    tracks: ['กรุงเทพมหานคร', 'จาการ์ตา', 'กัวลาลัมเปอร์'],
    correctTrack: 0,
    explainTh: 'ลงนามปฏิญญากรุงเทพฯ (Bangkok Declaration) ณ วังสราญรมย์ กรุงเทพฯ',
  },
  {
    id: 'ch-35',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'สังคม',
    prompt: 'วันวิสาขบูชาตรงกับวันขึ้น 15 ค่ำ เดือนใด',
    tracks: ['เดือน 3', 'เดือน 6', 'เดือน 8'],
    correctTrack: 1,
    explainTh: 'วันวิสาขบูชาตรงกับวันเพ็ญขึ้น 15 ค่ำ เดือน 6 (ประสูติ ตรัสรู้ ปรินิพพาน)',
  },
  {
    id: 'ch-36',
    deckGroup: 'thai_eng_soc',
    subjectTh: 'สังคม',
    prompt: 'องค์กรใดทำหน้าที่ออกกฎหมาย (อำนาจนิติบัญญัติ) ของไทย',
    tracks: ['รัฐสภา', 'คณะรัฐมนตรี', 'ศาลยุติธรรม'],
    correctTrack: 0,
    explainTh: 'รัฐสภาใช้อำนาจนิติบัญญัติ, คณะรัฐมนตรีบริหาร, ศาลตุลาการ',
  },
];

const TOTAL_STATIONS = 12;
const MAX_CARRIAGES = 4;
const TRACK_LABELS: readonly ['ราง A', 'ราง B', 'ราง C'] = ['ราง A', 'ราง B', 'ราง C'];

export const ChronoTrainGame: React.FC<ChronoTrainGameProps> = ({
  userId,
  deckKey,
  bestScore = 0,
  onExit,
  onComplete,
}) => {
  const deckMeta = CHRONO_DECK_META[deckKey];
  const [runSeed, setRunSeed] = useState(0);
  const deckPool = useMemo(
    () =>
      deckKey === 'all'
        ? RAIL_QUESTIONS
        : RAIL_QUESTIONS.filter((q) => q.deckGroup === deckKey),
    [deckKey]
  );
  const stationDeck = useMemo(() => {
    const drawn = drawNonRepeatingItems({
      userId,
      modeKey: 'chrono_express',
      deckKey,
      pool: deckPool,
      getId: (q) => q.id,
      count: TOTAL_STATIONS,
    });
    return drawn.items.map((q) => {
      const permuted = permuteThreeOptions(q.tracks, q.correctTrack, drawn.getLastChoiceSlot(q.id));
      return {
        ...q,
        tracks: permuted.options,
        correctTrack: permuted.correctIndex,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deckKey, deckPool, runSeed, userId]);

  const [station, setStation] = useState(1);
  const [carriages, setCarriages] = useState(MAX_CARRIAGES);
  const [selectedTrack, setSelectedTrack] = useState<0 | 1 | 2>(1);
  const [trainProgress, setTrainProgress] = useState(0); // 0..100 toward the switch junction
  const [scrollOffset, setScrollOffset] = useState(0);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [turboCharge, setTurboCharge] = useState(0); // 0..3
  const [turboStationsLeft, setTurboStationsLeft] = useState(0);
  const [turboCount, setTurboCount] = useState(0);
  const [brakeCharges, setBrakeCharges] = useState(2);
  const [brakeSecLeft, setBrakeSecLeft] = useState(0);
  const [expressBridgesCleared, setExpressBridgesCleared] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [paused, setPaused] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [bannerImgFailed, setBannerImgFailed] = useState(false);
  const [feedback, setFeedback] = useState<{
    isCorrect: boolean;
    chosenTrack: number;
    correctTrack: number;
    headline: string;
    explainTh: string;
    pointsDelta: number;
  } | null>(null);
  const [finalResult, setFinalResult] = useState<ChronoTrainResult | null>(null);

  const startMsRef = useRef(Date.now());
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const resolvingRef = useRef(false);
  const finishedRef = useRef(false);

  const stateRef = useRef({
    station,
    carriages,
    selectedTrack,
    score,
    combo,
    maxCombo,
    turboCharge,
    turboStationsLeft,
    turboCount,
    brakeSecLeft,
    expressBridgesCleared,
    correctCount,
    answeredCount,
  });
  stateRef.current = {
    station,
    carriages,
    selectedTrack,
    score,
    combo,
    maxCombo,
    turboCharge,
    turboStationsLeft,
    turboCount,
    brakeSecLeft,
    expressBridgesCleared,
    correctCount,
    answeredCount,
  };

  const currentQuestion = stationDeck[(station - 1) % stationDeck.length];
  const isExpressBridge = station % 4 === 0;
  const isTurboActive = turboStationsLeft > 0;

  const finalizeGame = useCallback(
    (
      victory: boolean,
      overrides?: Partial<{
        score: number;
        stationsCleared: number;
        expressBridgesCleared: number;
        correctCount: number;
        answeredCount: number;
        maxCombo: number;
        turboCount: number;
        carriagesLeft: number;
      }>
    ) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      const snap = stateRef.current;
      const finalScore = overrides?.score ?? snap.score;
      const stationsCleared = overrides?.stationsCleared ?? (victory ? TOTAL_STATIONS : Math.max(0, snap.station - 1));
      const bridgesCleared = overrides?.expressBridgesCleared ?? snap.expressBridgesCleared;
      const finalCorrect = overrides?.correctCount ?? snap.correctCount;
      const finalAnswered = overrides?.answeredCount ?? snap.answeredCount;
      const finalMaxCombo = overrides?.maxCombo ?? snap.maxCombo;
      const finalTurboCount = overrides?.turboCount ?? snap.turboCount;
      const carriagesLeft = overrides?.carriagesLeft ?? snap.carriages;
      const activeSec = Math.max(8, Math.round((Date.now() - startMsRef.current) / 1000));

      const baseCoins = Math.min(55, finalCorrect * 5);
      const bridgeCoins = bridgesCleared * 8;
      const victoryBonus = victory ? 25 : 0;
      const totalCoins = Math.min(95, Math.max(10, baseCoins + bridgeCoins + victoryBonus));
      const totalXp = Math.min(145, Math.max(20, finalCorrect * 9 + bridgesCleared * 12 + (victory ? 25 : 0)));

      const coinBreakdown: Array<{ label: string; coins: number }> = [];
      if (baseCoins > 0) {
        coinBreakdown.push({ label: `สับรางผ่านสถานี (${finalCorrect} ข้อ)`, coins: baseCoins });
      }
      if (bridgeCoins > 0) {
        coinBreakdown.push({ label: `ข้ามสะพานด่วนพิเศษ (${bridgesCleared} แห่ง)`, coins: bridgeCoins });
      }
      if (victoryBonus > 0) {
        coinBreakdown.push({ label: 'โบนัสถึงวิหารปลายทาง ม.1', coins: victoryBonus });
      }

      const starsEarned: 1 | 2 | 3 =
        victory && carriagesLeft >= 3 ? 3 : victory || finalCorrect >= 7 ? 2 : 1;

      if (victory) {
        playVictoryFanfare();
      } else {
        playCoinCollect();
      }

      const result: ChronoTrainResult = {
        deckKey,
        victory,
        score: finalScore,
        stationsCleared,
        expressBridgesCleared: bridgesCleared,
        correctCount: finalCorrect,
        answeredCount: finalAnswered,
        maxCombo: finalMaxCombo,
        turboCount: finalTurboCount,
        starsEarned,
        activeSec,
        coinsEarned: totalCoins,
        xpEarned: totalXp,
        coinBreakdown,
      };
      setFinalResult(result);
      onComplete(result);
    },
    [deckKey, onComplete]
  );

  const resolveJunction = useCallback(
    (chosenTrack: 0 | 1 | 2, earlyExpressBonus: boolean) => {
      if (resolvingRef.current || finishedRef.current || !currentQuestion) return;
      resolvingRef.current = true;

      const snap = stateRef.current;
      markQuestionCompletedInDeck({
        userId,
        modeKey: 'chrono_express',
        deckKey,
        questionId: currentQuestion.id,
        poolSize: deckPool.length,
        displayedCorrectIndex: currentQuestion.correctTrack,
      });
      const isCorrect = chosenTrack === currentQuestion.correctTrack;
      const nextAnswered = snap.answeredCount + 1;
      const turboNow = snap.turboStationsLeft > 0;
      const expressNow = snap.station % 4 === 0;

      if (isCorrect) {
        const nextCombo = snap.combo + 1;
        const nextMaxCombo = Math.max(snap.maxCombo, nextCombo);
        const basePts = expressNow ? 120 : 70;
        const speedPts = earlyExpressBonus ? 30 : 0;
        const comboPts = Math.min(60, (nextCombo - 1) * 15);
        const mult = turboNow ? 2 : 1;
        const gained = (basePts + speedPts + comboPts) * mult;
        const nextScore = snap.score + gained;
        const nextCorrect = snap.correctCount + 1;
        const nextBridges = snap.expressBridgesCleared + (expressNow ? 1 : 0);

        let nextTurboCharge = turboNow ? 0 : snap.turboCharge + 1;
        let nextTurboStations = turboNow ? Math.max(0, snap.turboStationsLeft - 1) : 0;
        let nextTurboCount = snap.turboCount;
        let triggeredTurbo = false;

        if (!turboNow && nextTurboCharge >= 3) {
          nextTurboCharge = 0;
          nextTurboStations = 2;
          nextTurboCount += 1;
          triggeredTurbo = true;
        }

        if (triggeredTurbo || expressNow) {
          playTrainWhistle(triggeredTurbo);
        } else {
          playCorrectChime(nextCombo);
        }

        setScore(nextScore);
        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        setCorrectCount(nextCorrect);
        setAnsweredCount(nextAnswered);
        setExpressBridgesCleared(nextBridges);
        setTurboCharge(nextTurboCharge);
        setTurboStationsLeft(nextTurboStations);
        setTurboCount(nextTurboCount);
        setFeedback({
          isCorrect: true,
          chosenTrack,
          correctTrack: currentQuestion.correctTrack,
          headline: triggeredTurbo
            ? `เปิดโหมด Golden Express ×2! (+${gained} แต้ม)`
            : expressNow
            ? `พุ่งข้ามสะพานด่วนพิเศษสำเร็จ! (+${gained} แต้ม)`
            : earlyExpressBonus
            ? `สับรางไวสุดเฉียบ! (+${gained} แต้ม)`
            : `ผ่านสถานี ${snap.station} สำเร็จ! (+${gained} แต้ม)`,
          explainTh: currentQuestion.explainTh,
          pointsDelta: gained,
        });

        window.setTimeout(() => {
          if (finishedRef.current) return;
          if (snap.station >= TOTAL_STATIONS) {
            finalizeGame(true, {
              score: nextScore,
              stationsCleared: TOTAL_STATIONS,
              expressBridgesCleared: nextBridges,
              correctCount: nextCorrect,
              answeredCount: nextAnswered,
              maxCombo: nextMaxCombo,
              turboCount: nextTurboCount,
              carriagesLeft: snap.carriages,
            });
            return;
          }
          setFeedback(null);
          setStation((s) => s + 1);
          setTrainProgress(0);
          resolvingRef.current = false;
        }, 1050);
      } else {
        // Turbo shield absorbs 1 mistake without losing a carriage!
        const shieldSaved = turboNow;
        const nextCarriages = shieldSaved ? snap.carriages : Math.max(0, snap.carriages - 1);
        if (shieldSaved) {
          playShieldImpact();
        } else {
          playWrongBuzz();
        }
        setShaking(true);
        window.setTimeout(() => setShaking(false), 320);

        setCarriages(nextCarriages);
        setCombo(0);
        setTurboCharge(0);
        setTurboStationsLeft(0);
        setAnsweredCount(nextAnswered);
        setFeedback({
          isCorrect: false,
          chosenTrack,
          correctTrack: currentQuestion.correctTrack,
          headline: shieldSaved
            ? `เกราะ Golden Express กันชนแทนให้! (รางที่ถูกคือ ${TRACK_LABELS[currentQuestion.correctTrack]})`
            : `สับรางพลาด! เสียตู้ขบวน 1 ตู้ (รางที่ถูกคือ ${TRACK_LABELS[currentQuestion.correctTrack]})`,
          explainTh: currentQuestion.explainTh,
          pointsDelta: 0,
        });

        window.setTimeout(() => {
          if (finishedRef.current) return;
          if (nextCarriages <= 0) {
            finalizeGame(false, {
              score: snap.score,
              stationsCleared: Math.max(0, snap.station - 1),
              expressBridgesCleared: snap.expressBridgesCleared,
              correctCount: snap.correctCount,
              answeredCount: nextAnswered,
              maxCombo: snap.maxCombo,
              turboCount: snap.turboCount,
              carriagesLeft: 0,
            });
            return;
          }
          if (snap.station >= TOTAL_STATIONS) {
            finalizeGame(true, {
              score: snap.score,
              stationsCleared: TOTAL_STATIONS,
              expressBridgesCleared: snap.expressBridgesCleared,
              correctCount: snap.correctCount,
              answeredCount: nextAnswered,
              maxCombo: snap.maxCombo,
              turboCount: snap.turboCount,
              carriagesLeft: nextCarriages,
            });
            return;
          }
          setFeedback(null);
          setStation((s) => s + 1);
          setTrainProgress(0);
          resolvingRef.current = false;
        }, 1650);
      }
    },
    [currentQuestion, finalizeGame]
  );

  // 60fps animation loop advancing the train toward the next 3-way junction
  useEffect(() => {
    if (paused || feedback || finalResult) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    lastFrameRef.current = performance.now();
    const tick = (now: number) => {
      const dtSec = Math.min(0.1, Math.max(0, (now - lastFrameRef.current) / 1000));
      lastFrameRef.current = now;

      const snap = stateRef.current;
      // Gentle speed ramp: ~13s per early station, ~9s on late Express Bridges
      const baseRatePctPerSec = 7.4 + (snap.station - 1) * 0.34 + (snap.station % 4 === 0 ? 1.1 : 0);
      const brakeFactor = snap.brakeSecLeft > 0 ? 0.45 : 1;
      const effectiveRate = baseRatePctPerSec * brakeFactor;

      if (snap.brakeSecLeft > 0) {
        setBrakeSecLeft((prev) => Math.max(0, prev - dtSec));
      }

      setScrollOffset((prev) => (prev + dtSec * (snap.brakeSecLeft > 0 ? 55 : 120)) % 120);
      setTrainProgress((prev) => {
        const next = prev + dtSec * effectiveRate;
        if (next >= 100) {
          window.setTimeout(() => resolveJunction(stateRef.current.selectedTrack, false), 0);
          return 100;
        }
        return next;
      });

      rafRef.current = window.requestAnimationFrame(tick);
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [paused, feedback, finalResult, resolveJunction]);

  const handleSelectTrack = useCallback(
    (track: 0 | 1 | 2) => {
      if (paused || feedback || finalResult) return;
      if (track !== stateRef.current.selectedTrack) {
        playTrackSwitchClick();
        setSelectedTrack(track);
      }
    },
    [paused, feedback, finalResult]
  );

  const handleCommitExpressPass = useCallback(() => {
    if (paused || feedback || finalResult) return;
    resolveJunction(stateRef.current.selectedTrack, trainProgress < 80);
  }, [paused, feedback, finalResult, resolveJunction, trainProgress]);

  const handleTriggerBrake = useCallback(() => {
    if (paused || feedback || finalResult) return;
    if (brakeCharges <= 0 || brakeSecLeft > 0) return;
    playTrainBrakeHiss();
    setBrakeCharges((b) => Math.max(0, b - 1));
    setBrakeSecLeft(6);
  }, [paused, feedback, finalResult, brakeCharges, brakeSecLeft]);

  const handleRestart = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    finishedRef.current = false;
    resolvingRef.current = false;
    startMsRef.current = Date.now();
    setRunSeed((s) => s + 1);
    setStation(1);
    setCarriages(MAX_CARRIAGES);
    setSelectedTrack(1);
    setTrainProgress(0);
    setScrollOffset(0);
    setScore(0);
    setCombo(0);
    setMaxCombo(0);
    setTurboCharge(0);
    setTurboStationsLeft(0);
    setTurboCount(0);
    setBrakeCharges(2);
    setBrakeSecLeft(0);
    setExpressBridgesCleared(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setPaused(false);
    setFeedback(null);
    setFinalResult(null);
    playTrainWhistle(false);
  };

  // Keyboard shortcuts: 1/2/3 or Up/Down switch track, Enter/Space express pass, B brake, P pause
  useEffect(() => {
    if (finalResult) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1') {
        e.preventDefault();
        handleSelectTrack(0);
      } else if (e.key === '2') {
        e.preventDefault();
        handleSelectTrack(1);
      } else if (e.key === '3') {
        e.preventDefault();
        handleSelectTrack(2);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleSelectTrack(Math.max(0, stateRef.current.selectedTrack - 1) as 0 | 1 | 2);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleSelectTrack(Math.min(2, stateRef.current.selectedTrack + 1) as 0 | 1 | 2);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleCommitExpressPass();
      } else if (e.key.toLowerCase() === 'b') {
        e.preventDefault();
        handleTriggerBrake();
      } else if (e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [finalResult, handleSelectTrack, handleCommitExpressPass, handleTriggerBrake]);

  // ==================== SUMMARY SCREEN ====================
  if (finalResult) {
    const accuracy =
      finalResult.answeredCount > 0
        ? Math.round((finalResult.correctCount / finalResult.answeredCount) * 100)
        : 0;
    const isNewRecord = finalResult.score > bestScore;

    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-44 w-full bg-slate-900">
            {!bannerImgFailed && (
              <img
                src={CHRONO_EXPRESS_IMAGE_SRC}
                alt="รถไฟด่วนกาลเวลา ม.1"
                referrerPolicy="no-referrer"
                onError={() => setBannerImgFailed(true)}
                className="h-full w-full object-cover opacity-75"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/50 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 flex flex-wrap items-end justify-between gap-3 text-white">
              <div>
                <div className="text-xs font-semibold text-amber-300">
                  {finalResult.victory
                    ? 'ภารกิจสำเร็จ · เทียบชานชาลาวิหารสอบเข้า ม.1'
                    : 'สิ้นสุดการเดินทาง · พักเติมไอน้ำแล้วลุยใหม่'}
                </div>
                <h2 className="mt-1 text-2xl font-bold">
                  รถไฟด่วนกาลเวลา — {deckMeta.titleTh}
                </h2>
              </div>
              <div className="flex items-center gap-1">
                {[1, 2, 3].map((s) => (
                  <Star
                    key={s}
                    className={`h-6 w-6 ${
                      s <= finalResult.starsEarned
                        ? 'fill-amber-400 text-amber-400'
                        : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">คะแนนรวม</div>
                <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {finalResult.score}
                </div>
                {isNewRecord && (
                  <div className="mt-0.5 text-[11px] font-semibold text-amber-700">สถิติใหม่!</div>
                )}
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">ผ่านสถานี</div>
                <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                  {finalResult.stationsCleared}/{TOTAL_STATIONS}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">แม่นยำ {accuracy}%</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-xs text-slate-500">คอมโบสูงสุด</div>
                <div className="mt-1 font-mono text-2xl font-bold text-orange-600 tabular-nums">
                  x{finalResult.maxCombo}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  Turbo {finalResult.turboCount} ครั้ง
                </div>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5">
                <div className="text-xs text-amber-800">รางวัลที่ได้รับ</div>
                <div className="mt-1 font-mono text-xl font-bold text-amber-900 tabular-nums">
                  +{finalResult.coinsEarned} เหรียญ
                </div>
                <div className="mt-0.5 font-mono text-xs font-semibold text-sky-700 tabular-nums">
                  +{finalResult.xpEarned} XP
                </div>
              </div>
            </div>

            {finalResult.coinBreakdown.length > 0 && (
              <div className="border-t border-slate-100 pt-4">
                <div className="text-xs font-semibold text-slate-700">รายละเอียดเหรียญรางวัล</div>
                <div className="mt-2 space-y-1.5 text-xs text-slate-600">
                  {finalResult.coinBreakdown.map((item, i) => (
                    <div key={i} className="flex items-center justify-between tabular-nums">
                      <span>{item.label}</span>
                      <span className="font-mono font-semibold text-amber-700">
                        +{item.coins} เหรียญ
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={onExit}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ArrowLeft className="h-4 w-4" />
                กลับลานเกม
              </button>
              <button
                type="button"
                onClick={handleRestart}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                เดินรถรอบใหม่
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==================== ACTIVE 2D RAILWAY STAGE ====================
  // Compute train coordinates along the SVG track (0..100 progress)
  const trainX = 72 + (trainProgress / 100) * 350;
  const trackYPositions = [58, 120, 182] as const;
  const activeTrackY = trackYPositions[selectedTrack];
  // Train smoothly curves onto the chosen track after x=260 (progress > 54%)
  const switchLerp = Math.max(0, Math.min(1, (trainProgress - 48) / 30));
  const trainY = 120 + (activeTrackY - 120) * switchLerp;
  const trainAngle = switchLerp > 0 && switchLerp < 1 ? (activeTrackY - 120) * 0.14 : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Compact Top HUD */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 px-4 py-3.5 text-slate-100 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              กลับลานเกม
            </button>
            <div className="hidden sm:block">
              <div className="text-xs font-semibold text-amber-300">{deckMeta.titleTh}</div>
              <div className="text-[11px] text-slate-400">
                คีย์ลัด: 1 / 2 / 3 สับราง · Enter พุ่งผ่าน · B เบรกไอน้ำ
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums">
            <span className="text-slate-200">
              สถานี {station}/{TOTAL_STATIONS}
              {isExpressBridge ? ' (สะพานด่วน ×2)' : ''}
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="inline-flex items-center gap-1 text-amber-300">
              <Trophy className="h-3.5 w-3.5" />
              {score} แต้ม
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <Shield className="h-3.5 w-3.5" />
              ตู้ขบวน {carriages}/{MAX_CARRIAGES}
            </span>
            {combo >= 2 && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="inline-flex items-center gap-1 text-orange-300">
                  <Flame className="h-3.5 w-3.5" />
                  x{combo}
                </span>
              </>
            )}
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0"
            >
              {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {paused ? 'เล่นต่อ' : 'พัก'}
            </button>
          </div>
        </div>

        {/* Station Progress & Turbo / Brake Status Strip */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3 text-xs">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300 tabular-nums">
              <Sparkles className="h-3.5 w-3.5" />
              {isTurboActive
                ? `Golden Express ×2 (เหลือ ${turboStationsLeft} สถานี + เกราะกันชน)`
                : `เกจ Golden Turbo: ${turboCharge}/3`}
            </span>
            <div className="flex items-center gap-1">
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className={`h-2 w-6 rounded-full transition-colors ${
                    isTurboActive || idx < turboCharge ? 'bg-amber-400' : 'bg-slate-700'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={paused || Boolean(feedback) || brakeCharges <= 0 || brakeSecLeft > 0}
              onClick={handleTriggerBrake}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-950/70 px-3 py-1 text-xs font-semibold text-sky-200 hover:bg-sky-900 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              <Wind className="h-3.5 w-3.5" />
              {brakeSecLeft > 0
                ? `กำลังชะลอ (${Math.ceil(brakeSecLeft)} วิ)`
                : `เบรกไอน้ำ (${brakeCharges})`}
            </button>
            <button
              type="button"
              disabled={paused || Boolean(feedback)}
              onClick={handleCommitExpressPass}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1 text-xs font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 whitespace-nowrap"
            >
              <FastForward className="h-3.5 w-3.5" />
              พุ่งผ่านราง {['A', 'B', 'C'][selectedTrack]} (+30 โบนัสไว)
            </button>
          </div>
        </div>
      </div>

      {/* Interactive 2D SVG Railway Canvas */}
      <div
        className={`relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 transition-transform duration-150 ${
          shaking ? 'translate-x-1.5' : 'translate-x-0'
        }`}
      >
        <svg
          viewBox="0 0 760 240"
          className="block h-56 w-full select-none sm:h-64"
          role="img"
          aria-label="สนามรถไฟด่วนกาลเวลา 3 ราง"
        >
          <defs>
            <linearGradient id="chronoSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={isExpressBridge ? '#1E1B4B' : '#0F172A'} />
              <stop offset="65%" stopColor={isExpressBridge ? '#312E81' : '#1E293B'} />
              <stop offset="100%" stopColor="#064E3B" />
            </linearGradient>
            <linearGradient id="goldenBeam" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.05" />
              <stop offset="100%" stopColor="#FDE68A" stopOpacity="0.65" />
            </linearGradient>
          </defs>

          {/* Sky & Rolling Parallax Hills */}
          <rect width="760" height="240" fill="url(#chronoSky)" />
          <g transform={`translate(${-scrollOffset * 0.5}, 0)`} opacity="0.35">
            <path d="M0 195 Q110 135 220 190 T440 185 T660 190 T880 185 L880 240 L0 240 Z" fill="#10B981" />
          </g>
          <g transform={`translate(${-scrollOffset}, 0)`} opacity="0.22">
            {[0, 120, 240, 360, 480, 600, 720, 840].map((x) => (
              <rect key={x} x={x} y="198" width="44" height="42" rx="4" fill="#94A3B8" />
            ))}
          </g>

          {/* Wooden Sleepers along Main Track */}
          <g transform={`translate(${-(scrollOffset % 24)}, 0)`} opacity="0.55">
            {Array.from({ length: 14 }).map((_, i) => (
              <rect key={i} x={i * 24} y="110" width="6" height="20" rx="1" fill="#78350F" />
            ))}
          </g>

          {/* Main Incoming Track (Left -> Junction at x=255) */}
          <line x1="0" y1="115" x2="260" y2="115" stroke="#CBD5E1" strokeWidth="3.5" />
          <line x1="0" y1="125" x2="260" y2="125" stroke="#CBD5E1" strokeWidth="3.5" />

          {/* 3 Branching Tracks (A=58, B=120, C=182) */}
          {trackYPositions.map((ty, idx) => {
            const isChosen = selectedTrack === idx;
            const isCorrectReveal = feedback && feedback.correctTrack === idx;
            const isWrongReveal = feedback && !feedback.isCorrect && feedback.chosenTrack === idx;
            const strokeColor = isCorrectReveal
              ? '#34D399'
              : isWrongReveal
              ? '#FB7185'
              : isChosen
              ? '#FBBF24'
              : '#475569';
            const trackPath = `M 255 120 C 315 120, 330 ${ty}, 395 ${ty} L 745 ${ty}`;

            return (
              <g
                key={idx}
                onClick={() => handleSelectTrack(idx as 0 | 1 | 2)}
                className="cursor-pointer"
              >
                {/* Invisible wider hit zone for easy mouse/touch click */}
                <path d={trackPath} fill="none" stroke="transparent" strokeWidth="36" />
                <path
                  d={trackPath}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isChosen || isCorrectReveal ? 8 : 5}
                  strokeLinecap="round"
                />
                <path
                  d={trackPath}
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth="2"
                  strokeDasharray="10 8"
                />

                {/* Signal Gate Lamp & Track Label Box at Right */}
                <g transform={`translate(455, ${ty - 21})`}>
                  <rect
                    width="286"
                    height="42"
                    rx="10"
                    fill={
                      isCorrectReveal
                        ? '#065F46'
                        : isWrongReveal
                        ? '#881337'
                        : isChosen
                        ? '#1E293B'
                        : '#0F172A'
                    }
                    stroke={strokeColor}
                    strokeWidth={isChosen || isCorrectReveal ? 2.5 : 1.5}
                  />
                  {/* Signal Light */}
                  <circle
                    cx="20"
                    cy="21"
                    r="7"
                    fill={
                      isCorrectReveal
                        ? '#34D399'
                        : isWrongReveal
                        ? '#FB7185'
                        : isChosen
                        ? '#FBBF24'
                        : '#334155'
                    }
                  />
                  <text
                    x="36"
                    y="25"
                    fill="#F8FAFC"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="sans-serif"
                  >
                    {['A', 'B', 'C'][idx]} · {(currentQuestion?.tracks[idx] ?? '').slice(0, 26)}
                  </text>
                </g>
              </g>
            );
          })}

          {/* Junction Brass Switch Box */}
          <g transform="translate(245, 108)">
            <rect width="22" height="24" rx="5" fill="#B45309" stroke="#FDE68A" strokeWidth="1.5" />
            <circle cx="11" cy="12" r="4" fill="#FEF3C7" />
          </g>

          {/* Golden Turbo Aura Behind Train */}
          {isTurboActive && (
            <rect
              x={Math.max(0, trainX - 110)}
              y={trainY - 18}
              width="110"
              height="36"
              rx="18"
              fill="url(#goldenBeam)"
            />
          )}

          {/* Express Locomotive & Carriages */}
          <g transform={`translate(${trainX}, ${trainY}) rotate(${trainAngle})`}>
            {/* Steam Puffs */}
            <circle cx="-18" cy="-22" r="6" fill="#E2E8F0" opacity="0.7" />
            <circle cx="-30" cy="-28" r="8" fill="#CBD5E1" opacity="0.45" />
            <circle cx="-46" cy="-31" r="6" fill="#94A3B8" opacity="0.28" />

            {/* Trailing Carriages (visible based on remaining carriage integrity) */}
            {Array.from({ length: Math.max(0, carriages - 1) }).map((_, ci) => (
              <g key={ci} transform={`translate(${-(ci + 1) * 34 - 20}, -11)`}>
                <rect
                  width="28"
                  height="18"
                  rx="4"
                  fill={isTurboActive ? '#D97706' : '#1E3A8A'}
                  stroke="#FBBF24"
                  strokeWidth="1.4"
                />
                <rect x="5" y="4" width="7" height="6" rx="1" fill="#FEF08A" />
                <rect x="16" y="4" width="7" height="6" rx="1" fill="#FEF08A" />
                <circle cx="7" cy="20" r="3.5" fill="#94A3B8" />
                <circle cx="21" cy="20" r="3.5" fill="#94A3B8" />
              </g>
            ))}

            {/* Main Brass & Navy Locomotive */}
            <rect
              x="-24"
              y="-14"
              width="48"
              height="24"
              rx="6"
              fill={isTurboActive ? '#B45309' : '#0F4C81'}
              stroke="#FBBF24"
              strokeWidth="2"
            />
            {/* Brass Chimney */}
            <rect x="6" y="-22" width="8" height="9" rx="2" fill="#F59E0B" />
            {/* Cab Window */}
            <rect x="-18" y="-9" width="12" height="9" rx="2" fill="#FEF08A" />
            {/* Cowcatcher */}
            <polygon points="24,10 34,10 24,-2" fill="#F59E0B" />
            {/* Headlight Beam */}
            <polygon points="26,-4 66,-16 66,8" fill="#FEF08A" opacity="0.25" />
            {/* Wheels */}
            <circle cx="-12" cy="12" r="5" fill="#F59E0B" stroke="#0F172A" strokeWidth="1.5" />
            <circle cx="4" cy="12" r="5" fill="#F59E0B" stroke="#0F172A" strokeWidth="1.5" />
            <circle cx="17" cy="12" r="4" fill="#CBD5E1" stroke="#0F172A" strokeWidth="1.5" />
          </g>
        </svg>

        {/* Bottom Distance Progress Bar */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-800 bg-slate-900/95 px-4 py-2 text-[11px] text-slate-300 tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
            <Gauge className="h-3.5 w-3.5" />
            ระยะเข้าสู่ประแจสับราง: {Math.min(100, Math.round(trainProgress))}%
          </span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-75 ${
                trainProgress >= 75
                  ? 'bg-rose-500'
                  : isTurboActive
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.min(100, trainProgress)}%` }}
            />
          </div>
          <span className="font-semibold text-slate-200">
            รางที่ตั้งไว้: {TRACK_LABELS[selectedTrack]}
          </span>
        </div>

        {/* Pause Overlay */}
        {paused && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 p-6 text-center text-white">
            <TrainFront className="h-10 w-10 text-amber-400" />
            <h3 className="mt-2 text-lg font-bold">หยุดพักขบวนรถไฟชั่วคราว</h3>
            <p className="mt-1 text-xs text-slate-300">กดปุ่มด้านล่างหรือกดปุ่ม P เพื่อเดินทางต่อ</p>
            <button
              type="button"
              onClick={() => setPaused(false)}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-400 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-300"
            >
              <Play className="h-4 w-4" />
              เดินรถต่อ
            </button>
          </div>
        )}
      </div>

      {/* Question Prompt & Large Tactile 3-Track Switch Controls */}
      {currentQuestion && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">{currentQuestion.subjectTh}</span>
              <span aria-hidden="true">·</span>
              <span>
                สถานีที่ {station} จาก {TOTAL_STATIONS}
              </span>
              {isExpressBridge && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-amber-700">สะพานด่วนพิเศษ (คะแนน ×2)</span>
                </>
              )}
            </div>
            <span className="text-[11px] text-slate-500">
              แตะรางเพื่อสับประแจ หรือกดซ้ำรางเดิมเพื่อพุ่งผ่านทันที
            </span>
          </div>

          <h3 className="mt-2.5 text-lg font-bold leading-snug text-slate-900 sm:text-xl">
            {currentQuestion.prompt}
          </h3>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {currentQuestion.tracks.map((label, idx) => {
              const trackIdx = idx as 0 | 1 | 2;
              const isSelected = selectedTrack === trackIdx;
              const isCorrectReveal = feedback && feedback.correctTrack === trackIdx;
              const isWrongReveal =
                feedback && !feedback.isCorrect && feedback.chosenTrack === trackIdx;

              let styleClass =
                'border-slate-200 bg-slate-50/70 text-slate-900 hover:border-amber-400 hover:bg-amber-50/50';
              if (isCorrectReveal) {
                styleClass = 'border-emerald-500 bg-emerald-50 text-emerald-950';
              } else if (isWrongReveal) {
                styleClass = 'border-rose-500 bg-rose-50 text-rose-950';
              } else if (isSelected) {
                styleClass = 'border-amber-500 bg-amber-50 text-slate-950 ring-2 ring-amber-200';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  disabled={paused || Boolean(feedback)}
                  onClick={() => {
                    if (selectedTrack === trackIdx) {
                      handleCommitExpressPass();
                    } else {
                      handleSelectTrack(trackIdx);
                    }
                  }}
                  className={`flex min-h-[58px] items-center justify-between gap-3 rounded-xl border-2 px-4 py-3 text-left transition-all duration-150 ${styleClass}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-sm font-bold ${
                        isSelected
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {['A', 'B', 'C'][idx]}
                    </span>
                    <span className="text-sm font-bold leading-snug">{label}</span>
                  </div>
                  {isSelected && !feedback && (
                    <span className="text-[11px] font-bold text-amber-800 whitespace-nowrap shrink-0">
                      รางนี้ · แตะซ้ำพุ่งผ่าน
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {feedback && (
            <div
              className={`mt-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                feedback.isCorrect
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-rose-200 bg-rose-50 text-rose-950'
              }`}
            >
              {feedback.isCorrect ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              )}
              <div>
                <div className="font-bold">{feedback.headline}</div>
                <div className="mt-0.5 text-slate-700">{feedback.explainTh}</div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
