import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Flame,
  Gauge,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Star,
  Trophy,
  XCircle,
} from 'lucide-react';
import { VOLCANO_ESCAPE_IMAGE_SRC } from '../../lib/gameArenaEngine';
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

export type VolcanoDeckKey = 'all' | 'math_sci' | 'lang_soc';

export const VOLCANO_DECK_META: Record<
  VolcanoDeckKey,
  { titleTh: string; subtitleTh: string; badgeText: string }
> = {
  all: {
    titleTh: 'ฝ่าภูเขาไฟรวม 6 วิชา ม.1 (36 โจทย์)',
    subtitleTh: 'คลังโจทย์ลาวา 36 ข้อ ครบคณิต · วิทย์ · อังกฤษ · ไทย · สังคม · เชาวน์ปัญญา',
    badgeText: '36 ข้อ · รวมทุกวิชา',
  },
  math_sci: {
    titleTh: 'ปล่องลาวาคำนวณ คณิต–วิทย์–เชาวน์',
    subtitleTh: 'สมการ ร้อยละ เรขาคณิต ไฟฟ้า ความหนาแน่น หินแร่ และอนุกรมตัวเลข ป.6',
    badgeText: '18 ข้อ · สายวิทย์-คณิต',
  },
  lang_soc: {
    titleTh: 'สะพานคริสตัล ไทย–อังกฤษ–สังคม',
    subtitleTh: 'คำเป็นคำตาย สำนวน Tenses ไวยากรณ์ ประวัติศาสตร์ ภูมิศาสตร์ และเศรษฐศาสตร์',
    badgeText: '18 ข้อ · สายภาษา-สังคม',
  },
};

export interface VolcanoEscapeResult {
  deckKey: VolcanoDeckKey;
  victory: boolean;
  score: number;
  maxAltitudeMeters: number;
  platformsCleared: number;
  crystalsFound: string[];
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

interface VolcanoEscapeGameProps {
  userId?: string;
  deckKey: VolcanoDeckKey;
  bestScore?: number;
  antiGuessingPolicy?: AntiGuessingPolicy;
  onExit: () => void;
  onComplete: (result: VolcanoEscapeResult) => void;
}

interface VolcanoQuestion {
  id: string;
  deckGroup: 'math_sci' | 'lang_soc';
  subjectTh: string;
  prompt: string;
  gates: [string, string, string];
  correctGate: 0 | 1 | 2;
  explainTh: string;
}

const TOTAL_PLATFORMS = 12;
const METERS_PER_PLATFORM = 120;
const MAX_SHIELD = 3;
const MAX_VOLCANO_COINS = 110;
const MAX_VOLCANO_XP = 165;
const LAVA_TIMER_BASE_SEC = 24;

const VOLCANIC_CRYSTALS: readonly string[] = [
  'ผลึกออบซิเดียนแห่งตรรกะ',
  'ทับทิมอัตราส่วน',
  'มรกตวงจรไฟฟ้า',
  'ไพลินไวยากรณ์',
  'อำพันประวัติศาสตร์',
  'เพชรเรขาคณิต',
  'โอปอลแรงลัพธ์',
  'บุษราคัมคำประพันธ์',
  'นิลกาฬอนุกรม',
  'หยกภูมิศาสตร์ไทย',
  'คริสตัลสุริยุปราคา',
  'หัวใจภูเขาไฟความรู้',
];

const VOLCANO_QUESTION_POOL: readonly VolcanoQuestion[] = [
  // ==================== MATH + SCIENCE + APTITUDE (18 ข้อ) ====================
  {
    id: 'vol-ms-01',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'สินค้าราคา 800 บาท ลดราคา 15% ต้องจ่ายเงินกี่บาท',
    gates: ['660 บาท', '680 บาท', '700 บาท'],
    correctGate: 1,
    explainTh: 'ลด 15% ของ 800 = 120 บาท จึงเหลือต้องจ่าย 800 − 120 = 680 บาท',
  },
  {
    id: 'vol-ms-02',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ถ้า 3x − 7 = 20 แล้วค่าของ x เท่ากับข้อใด',
    gates: ['7', '8', '9'],
    correctGate: 2,
    explainTh: '3x = 20 + 7 = 27 ดังนั้น x = 27 ÷ 3 = 9',
  },
  {
    id: 'vol-ms-03',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'รูปสามเหลี่ยมมีฐานยาว 16 ซม. สูง 9 ซม. มีพื้นที่กี่ ตร.ซม.',
    gates: ['64 ตร.ซม.', '72 ตร.ซม.', '144 ตร.ซม.'],
    correctGate: 1,
    explainTh: 'พื้นที่สามเหลี่ยม = 1/2 × ฐาน × สูง = 1/2 × 16 × 9 = 72 ตร.ซม.',
  },
  {
    id: 'vol-ms-04',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ค.ร.น. ของ 8, 12 และ 16 มีค่าเท่าใด',
    gates: ['32', '48', '64'],
    correctGate: 1,
    explainTh: '48 หารด้วย 8, 12 และ 16 ลงตัวและมีค่าน้อยที่สุด',
  },
  {
    id: 'vol-ms-05',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ค่าของ 3/4 + 5/8 เท่ากับเศษส่วนข้อใด',
    gates: ['11/8', '8/12', '13/8'],
    correctGate: 0,
    explainTh: '3/4 = 6/8 เมื่อบวก 5/8 จะได้ 11/8 (หรือ 1 3/8)',
  },
  {
    id: 'vol-ms-06',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'รถไฟแล่นด้วยอัตราเร็ว 90 กม./ชม. เป็นเวลา 2 ชั่วโมง 30 นาที ได้ระยะทางกี่ กม.',
    gates: ['210 กม.', '225 กม.', '240 กม.'],
    correctGate: 1,
    explainTh: 'ระยะทาง = 90 × 2.5 = 225 กิโลเมตร',
  },
  {
    id: 'vol-ms-07',
    deckGroup: 'math_sci',
    subjectTh: 'คณิตศาสตร์',
    prompt: 'ผลบวกมุมภายในของรูปห้าเหลี่ยมมีค่ากี่องศา',
    gates: ['360°', '540°', '720°'],
    correctGate: 1,
    explainTh: '(5 − 2) × 180° = 3 × 180° = 540 องศา',
  },
  {
    id: 'vol-ms-08',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'หินที่เกิดจากการเย็นตัวและแข็งตัวของแมกมาหรือลาวาจากภูเขาไฟคือหินชนิดใด',
    gates: ['หินอัคนี', 'หินตะกอน', 'หินแปร'],
    correctGate: 0,
    explainTh: 'แมกมาหรือลาวาเย็นตัวแข็งจะกลายเป็นหินอัคนี เช่น หินแกรนิต หินบะซอลต์ หินออบซิเดียน',
  },
  {
    id: 'vol-ms-09',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'วัตถุมวล 150 กรัม ปริมาตร 50 ลบ.ซม. มีความหนาแน่นกี่ ก./ลบ.ซม.',
    gates: ['2.5 ก./ลบ.ซม.', '3.0 ก./ลบ.ซม.', '3.5 ก./ลบ.ซม.'],
    correctGate: 1,
    explainTh: 'ความหนาแน่น = มวล ÷ ปริมาตร = 150 ÷ 50 = 3.0 ก./ลบ.ซม.',
  },
  {
    id: 'vol-ms-10',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'แก๊สใดมีสัดส่วนมากที่สุดในอากาศแห้งรอบตัวเรา (ประมาณ 78%)',
    gates: ['แก๊สออกซิเจน', 'แก๊สไนโตรเจน', 'แก๊สคาร์บอนไดออกไซด์'],
    correctGate: 1,
    explainTh: 'บรรยากาศโลกประกอบด้วยแก๊สไนโตรเจนมากที่สุดประมาณ 78% และออกซิเจนประมาณ 21%',
  },
  {
    id: 'vol-ms-11',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'การถ่ายโอนความร้อนที่เกิดขึ้นได้ดีที่สุดในโลหะที่เป็นของแข็งคือแบบใด',
    gates: ['การนำความร้อน', 'การพาความร้อน', 'การแผ่รังสีความร้อน'],
    correctGate: 0,
    explainTh: 'ของแข็งโดยเฉพาะโลหะส่งผ่านความร้อนจากอนุภาคหนึ่งไปยังอนุภาคข้างเคียงด้วยการนำความร้อน',
  },
  {
    id: 'vol-ms-12',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'อวัยวะใดทำหน้าที่ดูดซึมสารอาหารส่วนใหญ่เข้าสู่กระแสเลือดมากที่สุด',
    gates: ['กระเพาะอาหาร', 'ลำไส้เล็ก', 'ลำไส้ใหญ่'],
    correctGate: 1,
    explainTh: 'ผนังลำไส้เล็กมีวิลไล (Villi) ช่วยเพิ่มพื้นที่ผิวในการดูดซึมสารอาหารมากที่สุด',
  },
  {
    id: 'vol-ms-13',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'ปรากฏการณ์จันทรุปราคาเกิดขึ้นเมื่อใด และโลกอยู่ตำแหน่งใด',
    gates: ['วันขึ้น 15 ค่ำ โลกอยู่ตรงกลาง', 'วันแรม 15 ค่ำ ดวงจันทร์อยู่ตรงกลาง', 'วันขึ้น 8 ค่ำ ดวงอาทิตย์อยู่ตรงกลาง'],
    correctGate: 0,
    explainTh: 'จันทรุปราคาเกิดในคืนวันเพ็ญ (ขึ้น 15 ค่ำ) เมื่อโลกอยู่ตรงกลางบังแสงอาทิตย์ไม่ให้ตกกระทบดวงจันทร์',
  },
  {
    id: 'vol-ms-14',
    deckGroup: 'math_sci',
    subjectTh: 'วิทยาศาสตร์',
    prompt: 'วัสดุในข้อใดจัดเป็นตัวนำไฟฟ้าได้ดีทั้งคู่',
    gates: ['ทองแดง และ อะลูมิเนียม', 'ยางพารา และ แก้ว', 'พลาสติก และ ไม้แห้ง'],
    correctGate: 0,
    explainTh: 'โลหะอย่างทองแดงและอะลูมิเนียมมีอิเล็กตรอนอิสระ จึงนำกระแสไฟฟ้าได้ดีมาก',
  },
  {
    id: 'vol-ms-15',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'อนุกรมตัวเลข: 4, 9, 16, 25, 36, ? ตัวเลขถัดไปคือข้อใด',
    gates: ['45', '49', '54'],
    correctGate: 1,
    explainTh: 'เป็นเลขกำลังสองเรียงกัน 2², 3², 4², 5², 6² ดังนั้นพจน์ถัดไปคือ 7² = 49',
  },
  {
    id: 'vol-ms-16',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'อนุกรมตัวเลข: 5, 11, 23, 47, ? ตัวเลขถัดไปคือข้อใด',
    gates: ['91', '95', '99'],
    correctGate: 1,
    explainTh: 'แต่ละตัวเกิดจาก (ตัวก่อนหน้า × 2) + 1 ดังนั้น (47 × 2) + 1 = 94 + 1 = 95',
  },
  {
    id: 'vol-ms-17',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'ถ้าวันนี้เป็นวันพุธ อีก 15 วันข้างหน้าจะตรงกับวันใด',
    gates: ['วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์'],
    correctGate: 1,
    explainTh: '15 ÷ 7 = 2 สัปดาห์ เหลือเศษ 1 วัน นับต่อจากวันพุธไป 1 วันคือวันพฤหัสบดี',
  },
  {
    id: 'vol-ms-18',
    deckGroup: 'math_sci',
    subjectTh: 'เชาวน์ปัญญา',
    prompt: 'กำหนด a ◆ b = 2a + 3b จงหาค่าของ 5 ◆ 4',
    gates: ['20', '22', '24'],
    correctGate: 1,
    explainTh: 'แทนค่า a=5, b=4 → 2(5) + 3(4) = 10 + 12 = 22',
  },

  // ==================== THAI + ENGLISH + SOCIAL (18 ข้อ) ====================
  {
    id: 'vol-ls-01',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'She ______ to the science museum with her class yesterday.',
    gates: ['go', 'went', 'gone'],
    correctGate: 1,
    explainTh: 'มีคำบอกเวลาอดีต yesterday จึงใช้กริยาช่อง 2 (Past Simple) คือ went',
  },
  {
    id: 'vol-ls-02',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'There is not ______ milk left in the refrigerator.',
    gates: ['many', 'much', 'a few'],
    correctGate: 1,
    explainTh: 'milk เป็นคำนามนับไม่ได้ ในประโยคปฏิเสธใช้ much (not much milk)',
  },
  {
    id: 'vol-ls-03',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'My brother is interested ______ learning robotics.',
    gates: ['in', 'on', 'at'],
    correctGate: 0,
    explainTh: 'โครงสร้างมาตรฐานคือ be interested in + นาม/V-ing แปลว่าสนใจในเรื่อง...',
  },
  {
    id: 'vol-ls-04',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'This puzzle is ______ than the one we solved last week.',
    gates: ['easy', 'easier', 'easiest'],
    correctGate: 1,
    explainTh: 'มีคำว่า than แสดงการเปรียบเทียบขั้นกว่า easy เปลี่ยน y เป็น i แล้วเติม er → easier',
  },
  {
    id: 'vol-ls-05',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'We have lived in Bangkok ______ ten years.',
    gates: ['since', 'for', 'during'],
    correctGate: 1,
    explainTh: 'ten years เป็นช่วงระยะเวลา จึงใช้ for (ส่วน since ใช้กับจุดเริ่มต้นเวลา)',
  },
  {
    id: 'vol-ls-06',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาอังกฤษ',
    prompt: 'Which word means the opposite of "generous" (ใจกว้าง/เอื้อเฟื้อ)?',
    gates: ['selfish', 'polite', 'careful'],
    correctGate: 0,
    explainTh: 'selfish แปลว่าเห็นแก่ตัว ซึ่งเป็นคำตรงข้ามกับ generous (เอื้อเฟื้อเผื่อแผ่)',
  },
  {
    id: 'vol-ls-07',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'คำใดต่อไปนี้เป็น "คำตาย"',
    gates: ['ดาว', 'นก', 'ลม'],
    correctGate: 1,
    explainTh: 'นก สะกดด้วยแม่ กก (กบด) จึงเป็นคำตาย ส่วน ดาว (แม่ เกอว) และ ลม (แม่ กม) เป็นคำเป็น',
  },
  {
    id: 'vol-ls-08',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'สำนวน "น้ำขึ้นให้รีบตัก" มีความหมายตรงกับข้อใด',
    gates: ['เมื่อมีโอกาสดีควรรีบลงมือทำ', 'ทำสิ่งเกินกำลังตนเอง', 'แก้ปัญหาเมื่อสายเกินไป'],
    correctGate: 0,
    explainTh: 'น้ำขึ้นให้รีบตัก หมายถึง เมื่อมีโอกาสหรือจังหวะดีเข้ามาควรรีบฉวยโอกาสลงมือทำทันที',
  },
  {
    id: 'vol-ls-09',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'ข้อใดเป็นคำควบกล้ำแท้ทั้งหมด',
    gates: ['กราบ ควาย ปลา', 'จริง ทราย สร้าง', 'ตลาด สบาย อย่า'],
    correctGate: 0,
    explainTh: 'กราบ ควาย ปลา ออกเสียงพยัญชนะต้นควบกล้ำกับ ร ล ว พร้อมกันชัดเจน',
  },
  {
    id: 'vol-ls-10',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'ข้อใดสะกดคำได้ถูกต้องตามพจนานุกรม',
    gates: ['อนุญาติ', 'สังเกตุ', 'สังเกต'],
    correctGate: 2,
    explainTh: 'คำที่ถูกต้องคือ สังเกต (ไม่มีสระอุ) และ อนุญาต (ไม่มีสระอิ)',
  },
  {
    id: 'vol-ls-11',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'กาพย์ยานี 11 วรรคหน้าและวรรคหลังมีจำนวนคำกี่คำตามลำดับ',
    gates: ['5 คำ และ 6 คำ', '6 คำ และ 5 คำ', '4 คำ และ 7 คำ'],
    correctGate: 0,
    explainTh: 'กาพย์ยานี 11 มีวรรคหน้า 5 คำ วรรคหลัง 6 คำ รวม 11 คำต่อบาท',
  },
  {
    id: 'vol-ls-12',
    deckGroup: 'lang_soc',
    subjectTh: 'ภาษาไทย',
    prompt: 'คำราชาศัพท์ของคำว่า "นอน" สำหรับพระมหากษัตริย์คือข้อใด',
    gates: ['เสวย', 'บรรทม', 'ประพาส'],
    correctGate: 1,
    explainTh: 'บรรทม แปลว่า นอน (เสวย = กิน, ประพาส = ท่องเที่ยว)',
  },
  {
    id: 'vol-ls-13',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'ราชธานีแรกของชนชาติไทยที่พ่อขุนศรีอินทราทิตย์ทรงสถาปนาคือข้อใด',
    gates: ['กรุงสุโขทัย', 'กรุงศรีอยุธยา', 'กรุงธนบุรี'],
    correctGate: 0,
    explainTh: 'กรุงสุโขทัยได้รับการสถาปนาขึ้นราว พ.ศ. 1792 โดยมีพ่อขุนศรีอินทราทิตย์เป็นปฐมกษัตริย์',
  },
  {
    id: 'vol-ls-14',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'ประเทศสมาชิกอาเซียนประเทศใดไม่มีพรมแดนติดทะเล',
    gates: ['กัมพูชา', 'สปป.ลาว', 'เวียดนาม'],
    correctGate: 1,
    explainTh: 'สปป.ลาวเป็นประเทศเดียวในอาเซียนที่ถูกล้อมด้วยแผ่นดินทั้งหมด (Landlocked)',
  },
  {
    id: 'vol-ls-15',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'อำนาจในการออกกฎหมายตามระบอบประชาธิปไตยเป็นหน้าที่ของฝ่ายใด',
    gates: ['ฝ่ายนิติบัญญัติ', 'ฝ่ายบริหาร', 'ฝ่ายตุลาการ'],
    correctGate: 0,
    explainTh: 'ฝ่ายนิติบัญญัติ (รัฐสภา) มีหน้าที่ตราและแก้ไขกฎหมาย',
  },
  {
    id: 'vol-ls-16',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'ยอดเขาที่สูงที่สุดในประเทศไทยคือยอดดอยใด',
    gates: ['ดอยสุเทพ', 'ดอยอินทนนท์', 'ดอยอ่างขาง'],
    correctGate: 1,
    explainTh: 'ดอยอินทนนท์ จังหวัดเชียงใหม่ สูงประมาณ 2,565 เมตรจากระดับน้ำทะเลปานกลาง',
  },
  {
    id: 'vol-ls-17',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'วันสำคัญทางพระพุทธศาสนาที่มีพระสงฆ์ 1,250 รูปมาประชุมพร้อมกันคือวันใด',
    gates: ['วันมาฆบูชา', 'วันวิสาขบูชา', 'วันอาสาฬหบูชา'],
    correctGate: 0,
    explainTh: 'วันมาฆบูชา (ขึ้น 15 ค่ำ เดือน 3) เกิดเหตุการณ์จาตุรงคสันนิบาตและแสดงโอวาทปาติโมกข์',
  },
  {
    id: 'vol-ls-18',
    deckGroup: 'lang_soc',
    subjectTh: 'สังคมศึกษา',
    prompt: 'หลักการนำขวดพลาสติกที่ใช้แล้วไปแปรรูปเป็นเส้นใยผลิตเสื้อผ้าตรงกับหลัก 3R ข้อใด',
    gates: ['Reduce', 'Reuse', 'Recycle'],
    correctGate: 2,
    explainTh: 'Recycle คือการนำวัสดุใช้แล้วเข้าสู่กระบวนการแปรรูปกลับมาเป็นผลิตภัณฑ์ใหม่',
  },
];

interface ShuffledVolcanoQuestion {
  source: VolcanoQuestion;
  options: [string, string, string];
  correctIdx: 0 | 1 | 2;
}

export const VolcanoEscapeGame: React.FC<VolcanoEscapeGameProps> = ({
  userId,
  deckKey,
  bestScore = 0,
  antiGuessingPolicy = DEFAULT_ANTI_GUESSING_POLICY,
  onExit,
  onComplete,
}) => {
  const [phase, setPhase] = useState<'READY' | 'PLAYING' | 'PAUSED' | 'FINISHED'>('READY');
  const [queue, setQueue] = useState<ShuffledVolcanoQuestion[]>([]);
  const [stepIdx, setStepIdx] = useState(0);
  const [shields, setShields] = useState(MAX_SHIELD);
  const [score, setScore] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [overdriveCount, setOverdriveCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [crystalsFound, setCrystalsFound] = useState<string[]>([]);
  const [lavaTimerSec, setLavaTimerSec] = useState(LAVA_TIMER_BASE_SEC);
  const [readingLockSec, setReadingLockSec] = useState(0);
  const [spamFlags, setSpamFlags] = useState(0);
  const [spamNotice, setSpamNotice] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    pickedIdx: number | null;
    explainTh: string;
    pointsDelta: number;
    crystalUnlocked?: string;
  } | null>(null);
  const [finalResult, setFinalResult] = useState<VolcanoEscapeResult | null>(null);

  const startedAtMsRef = useRef<number>(Date.now());
  const questionStartMsRef = useRef<number>(Date.now());
  const recentChoicesRef = useRef<number[]>([]);
  const recentAnswerMsRef = useRef<number[]>([]);
  const completedRef = useRef(false);

  const deckPool = useMemo(() => {
    if (deckKey === 'all') return [...VOLCANO_QUESTION_POOL];
    return VOLCANO_QUESTION_POOL.filter((q) => q.deckGroup === deckKey);
  }, [deckKey]);

  const currentItem = queue[stepIdx] ?? null;
  const isOverdrive = combo >= 3;
  const altitudeMeters = correctCount * METERS_PER_PLATFORM;

  const finalizeRun = useCallback(
    (params: {
      victory: boolean;
      finalScore: number;
      finalCorrect: number;
      finalAnswered: number;
      finalMaxCombo: number;
      finalOverdrive: number;
      finalCrystals: string[];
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
      const crystalBonus = Math.min(10, params.finalCrystals.length * 2);
      const spamPenalty = params.finalSpamFlags >= 2 ? Math.round((baseCoins + victoryBonus) * 0.4) : 0;
      const coinsEarned = Math.max(
        5,
        Math.min(MAX_VOLCANO_COINS, baseCoins + victoryBonus + comboBonus + crystalBonus - spamPenalty)
      );
      const xpEarned = Math.max(
        15,
        Math.min(MAX_VOLCANO_XP, params.finalCorrect * 10 + (params.victory ? 35 : 0) + params.finalMaxCombo * 3)
      );

      const coinBreakdown: Array<{ label: string; coins: number }> = [
        { label: `ก้าวข้ามแท่นลาวาถูก ${params.finalCorrect} ข้อ`, coins: baseCoins },
      ];
      if (victoryBonus > 0) coinBreakdown.push({ label: 'โบนัสพิชิตยอดปล่องภูเขาไฟ', coins: victoryBonus });
      if (comboBonus > 0) coinBreakdown.push({ label: `โบนัสคอมโบสูงสุด x${params.finalMaxCombo}`, coins: comboBonus });
      if (crystalBonus > 0) coinBreakdown.push({ label: `สะสมผลึกคริสตัล ${params.finalCrystals.length} ชิ้น`, coins: crystalBonus });
      if (spamPenalty > 0) coinBreakdown.push({ label: 'ปรับลดจากการกดตอบเร็วผิดปกติ', coins: -spamPenalty });

      const result: VolcanoEscapeResult = {
        deckKey,
        victory: params.victory,
        score: params.finalScore,
        maxAltitudeMeters: params.finalCorrect * METERS_PER_PLATFORM,
        platformsCleared: params.finalCorrect,
        crystalsFound: params.finalCrystals,
        correctCount: params.finalCorrect,
        answeredCount: params.finalAnswered,
        maxCombo: params.finalMaxCombo,
        overdriveCount: params.finalOverdrive,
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
      modeKey: 'volcano_escape',
      deckKey,
      pool: deckPool,
      getId: (item) => item.id,
      count: TOTAL_PLATFORMS,
    });
    const prepared: ShuffledVolcanoQuestion[] = drawn.items.map((source) => {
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
    setCrystalsFound([]);
    setLavaTimerSec(LAVA_TIMER_BASE_SEC);
    setSpamFlags(0);
    setSpamNotice(null);
    setFeedback(null);
    setFinalResult(null);
    setPhase('PLAYING');
    playTrackSwitchClick();
  }, [deckKey, deckPool, userId]);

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
      nextCrystals: string[];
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
          finalCrystals: nextState.nextCrystals,
          finalSpamFlags: nextState.nextSpamFlags,
          finalShields: nextState.shieldsLeft,
        });
        return;
      }
      setStepIdx((i) => i + 1);
      setFeedback(null);
      setLavaTimerSec(Math.max(15, LAVA_TIMER_BASE_SEC - Math.floor((stepIdx + 1) / 3)));
    },
    [finalizeRun, queue.length, stepIdx]
  );

  const handleSelectOption = useCallback(
    (pickedIdx: number | null) => {
      if (phase !== 'PLAYING' || !currentItem || feedback) return;
      if (pickedIdx !== null && readingLockSec > 0) return;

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
          setSpamNotice(guard.messageTh || 'กรุณาอ่านโจทย์ให้ครบก่อนเลือกคำตอบนะครับ');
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
      let nextCrystals = crystalsFound;
      let crystalUnlocked: string | undefined;

      if (isCorrect) {
        nextCorrect += 1;
        nextCombo += 1;
        nextMaxCombo = Math.max(maxCombo, nextCombo);
        const overdriveActive = nextCombo >= 3;
        if (nextCombo === 3) nextOverdrive += 1;
        const speedBonus = Math.min(35, lavaTimerSec * 2);
        const rawPts = 100 + speedBonus + nextCombo * 15;
        pointsDelta = overdriveActive ? Math.round(rawPts * 1.35) : rawPts;
        nextScore += pointsDelta;

        if (nextCorrect % 2 === 0) {
          const relic = VOLCANIC_CRYSTALS[(nextCorrect - 1) % VOLCANIC_CRYSTALS.length];
          if (!nextCrystals.includes(relic)) {
            nextCrystals = [...nextCrystals, relic];
            crystalUnlocked = relic;
          }
        }

        markQuestionCompletedInDeck({
          userId: userId || 'guest',
          modeKey: 'volcano_escape',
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
      setCrystalsFound(nextCrystals);
      setFeedback({
        correct: isCorrect,
        pickedIdx,
        explainTh: currentItem.source.explainTh,
        pointsDelta,
        crystalUnlocked,
      });

      window.setTimeout(() => {
        advanceNextStep({
          shieldsLeft: nextShields,
          nextScore,
          nextCorrect,
          nextAnswered,
          nextMaxCombo,
          nextOverdrive,
          nextCrystals,
          nextSpamFlags,
        });
      }, isCorrect ? 1250 : 2100);
    },
    [
      advanceNextStep,
      answeredCount,
      antiGuessingPolicy,
      combo,
      correctCount,
      crystalsFound,
      currentItem,
      deckKey,
      feedback,
      lavaTimerSec,
      maxCombo,
      overdriveCount,
      phase,
      readingLockSec,
      score,
      shields,
      spamFlags,
      userId,
    ]
  );

  // Rising lava countdown timer
  useEffect(() => {
    if (phase !== 'PLAYING' || feedback) return;
    const interval = window.setInterval(() => {
      setLavaTimerSec((prev) => {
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

  // Keyboard shortcuts (1/2/3 + Space)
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
  }, [feedback, handleSelectOption, phase]);

  const deckInfo = VOLCANO_DECK_META[deckKey];
  const progressPct = Math.min(100, Math.round((correctCount / TOTAL_PLATFORMS) * 100));
  const lavaThreatPct = Math.min(
    100,
    Math.max(8, Math.round(((LAVA_TIMER_BASE_SEC - lavaTimerSec) / LAVA_TIMER_BASE_SEC) * 100))
  );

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
            <h2 className="text-sm font-bold text-slate-900">ฝ่าภูเขาไฟลาวาความรู้ (Volcano Core Escape)</h2>
            <p className="text-[11px] text-slate-500">{deckInfo.titleTh}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums">
          <span className="font-semibold text-amber-700">สถิติสูงสุด {bestScore}</span>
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
              เล่นต่อ
            </button>
          )}
        </div>
      </div>

      {/* READY SCREEN */}
      {phase === 'READY' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-56 w-full bg-slate-900 sm:h-64">
            <img
              src={VOLCANO_ESCAPE_IMAGE_SRC}
              alt="ฝ่าภูเขาไฟลาวาความรู้"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/35 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <div className="text-xs font-semibold text-amber-300">{deckInfo.badgeText}</div>
              <h3 className="mt-1 text-xl font-bold sm:text-2xl">{deckInfo.titleTh}</h3>
              <p className="mt-1 text-xs text-slate-200">{deckInfo.subtitleTh}</p>
            </div>
          </div>

          <div className="space-y-4 p-5 sm:p-6">
            <div className="grid grid-cols-1 gap-3 text-xs text-slate-700 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="font-bold text-slate-900">ไต่สะพานคริสตัล 12 แท่น</div>
                <p className="mt-1 text-slate-600">
                  ตอบโจทย์ให้ถูกก่อนระดับลาวาพุ่งขึ้น เพื่อกระโดดข้ามสะพานออบซิเดียนสู่ปากปล่อง
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="font-bold text-slate-900">เกราะกันความร้อน 3 ชั้น</div>
                <p className="mt-1 text-slate-600">
                  ตอบถูกติดกัน 3 ข้อปลดล็อกโหมดคริสตัลโอเวอร์ไดรฟ์ รับคะแนนคูณ 1.35 เท่า
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="font-bold text-slate-900">รองรับกระดาษทด & คีย์ลัด</div>
                <p className="mt-1 text-slate-600">
                  กดปุ่ม 1, 2, 3 เพื่อเลือกคำตอบเร็ว หรือกดปุ่มกระดาษทดด้านบนช่วยคำนวณได้ทันที
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <span className="text-xs text-slate-500">
                รางวัลสูงสุดต่อรอบ: +{MAX_VOLCANO_COINS} เหรียญ · +{MAX_VOLCANO_XP} XP
              </span>
              <button
                type="button"
                onClick={startRun}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-orange-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-orange-700"
              >
                <Flame className="h-4 w-4" />
                เริ่มภารกิจฝ่าภูเขาไฟ!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ACTIVE GAMEPLAY */}
      {(phase === 'PLAYING' || phase === 'PAUSED') && currentItem && (
        <div className="space-y-4">
          {/* HUD & Live 2D Volcanic Ascent Visualization */}
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 text-white">
            {/* HUD Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-bold text-cyan-300">
                  <Mountain className="h-4 w-4" />
                  แท่นที่ {stepIdx + 1}/{queue.length} ({altitudeMeters} ม.)
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-amber-300">
                  <Trophy className="h-3.5 w-3.5" />
                  {score} คะแนน
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    isOverdrive ? 'text-fuchsia-300' : 'text-orange-300'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  คอมโบ x{combo} {isOverdrive ? '(OVERDRIVE x1.35!)' : ''}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1" title="เกราะกันความร้อนคงเหลือ">
                  {Array.from({ length: MAX_SHIELD }).map((_, i) => (
                    <Shield
                      key={i}
                      className={`h-4 w-4 ${
                        i < shields ? 'fill-cyan-400 text-cyan-300' : 'text-slate-700'
                      }`}
                    />
                  ))}
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono font-bold tabular-nums ${
                    lavaTimerSec <= 6 ? 'text-red-400' : 'text-amber-300'
                  }`}
                >
                  <Gauge className="h-3.5 w-3.5" />
                  {feedback ? `เวลาข้อนี้หยุดแล้ว เหลือ ${lavaTimerSec} วิ` : `เวลาข้อนี้เหลือ ${lavaTimerSec} วิ`}
                </span>
              </div>
            </div>

            {/* 2D Interactive SVG Volcanic Ascent Stage */}
            <div className="relative h-40 w-full overflow-hidden sm:h-48">
              <img
                src={VOLCANO_ESCAPE_IMAGE_SRC}
                alt=""
                aria-hidden="true"
                className="h-full w-full object-cover opacity-45"
              />
              <svg
                viewBox="0 0 800 200"
                className="absolute inset-0 h-full w-full"
                aria-label="ความคืบหน้าการไต่สะพานภูเขาไฟ"
              >
                <defs>
                  <linearGradient id="volcanoLavaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#F97316" stopOpacity="0.88" />
                    <stop offset="100%" stopColor="#B91C1C" stopOpacity="0.96" />
                  </linearGradient>
                  <linearGradient id="crystalBridgeGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#38BDF8" />
                    <stop offset="100%" stopColor="#A855F7" />
                  </linearGradient>
                </defs>

                {/* Rising magma floor indicator */}
                <rect
                  x="0"
                  y={200 - Math.round((lavaThreatPct / 100) * 56)}
                  width="800"
                  height="65"
                  fill="url(#volcanoLavaGrad)"
                />

                {/* Ascending crystal stepping path */}
                <polyline
                  fill="none"
                  stroke="url(#crystalBridgeGrad)"
                  strokeWidth="3"
                  strokeDasharray="6 6"
                  strokeOpacity="0.65"
                  points={Array.from({ length: TOTAL_PLATFORMS })
                    .map((_, idx) => {
                      const x = 60 + idx * 62;
                      const y = 148 - idx * 8.5;
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />

                {/* 12 Obsidian Crystal Stepping Stones */}
                {Array.from({ length: TOTAL_PLATFORMS }).map((_, idx) => {
                  const x = 60 + idx * 62;
                  const y = 148 - idx * 8.5;
                  const cleared = idx < correctCount;
                  const active = idx === stepIdx;
                  return (
                    <g key={idx}>
                      <rect
                        x={x - 18}
                        y={y - 6}
                        width="36"
                        height="12"
                        rx="4"
                        fill={
                          cleared
                            ? '#10B981'
                            : active
                              ? isOverdrive
                                ? '#E879F9'
                                : '#38BDF8'
                              : '#334155'
                        }
                        stroke={active ? '#FFFFFF' : '#94A3B8'}
                        strokeWidth={active ? '2' : '1'}
                      />
                      <text
                        x={x}
                        y={y + 3}
                        textAnchor="middle"
                        fontSize="8"
                        fontWeight="bold"
                        fill="#FFFFFF"
                      >
                        {idx + 1}
                      </text>
                    </g>
                  );
                })}

                {/* Explorer Hover-Pod positioned above current platform */}
                {(() => {
                  const clamped = Math.min(TOTAL_PLATFORMS - 1, stepIdx);
                  const px = 60 + clamped * 62;
                  const py = 122 - clamped * 8.5;
                  return (
                    <g>
                      {isOverdrive && (
                        <circle
                          cx={px}
                          cy={py}
                          r="20"
                          fill="#E879F9"
                          fillOpacity="0.28"
                          stroke="#F0ABFC"
                          strokeWidth="1.5"
                        />
                      )}
                      <circle cx={px} cy={py} r="13" fill="#0F4C81" stroke="#38BDF8" strokeWidth="2.5" />
                      <circle cx={px} cy={py - 1} r="5" fill="#FDE047" />
                    </g>
                  );
                })()}
              </svg>

              {/* Progress Caption */}
              <div className="absolute bottom-2 right-3 rounded-md bg-slate-950/80 px-2.5 py-1 font-mono text-[11px] text-cyan-200 tabular-nums">
                ความสูงพิชิตแล้ว {progressPct}% · ผลึก {crystalsFound.length} ชิ้น
              </div>
            </div>
          </div>

          {phase === 'PAUSED' ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-4">
              <Pause className="mx-auto h-10 w-10 text-[#0F4C81]" />
              <h3 className="text-lg font-bold text-slate-900">พักการสำรวจชั่วคราว</h3>
              <p className="text-xs text-slate-600">
                เวลาลาวาหยุดเดินแล้ว พร้อมเมื่อไหร่กดปุ่มด้านล่างหรือกด Spacebar เพื่อลุยต่อ
              </p>
              <button
                type="button"
                onClick={() => setPhase('PLAYING')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2 text-sm font-bold text-white hover:bg-[#0B3A63]"
              >
                <Play className="h-4 w-4" />
                ลุยต่อเลย
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-[#0F4C81]">{currentItem.source.subjectTh}</span>
                {readingLockSec > 0 && !feedback ? (
                  <span className="font-mono font-semibold text-amber-700 tabular-nums">
                    อ่านโจทย์ให้ครบ ({readingLockSec} วิ)
                  </span>
                ) : (
                  <span>เลือกสะพานคริสตัลที่ถูกต้อง (กดคีย์ 1, 2 หรือ 3 ได้)</span>
                )}
              </div>

              <h3 className="text-base font-bold leading-relaxed text-slate-900 sm:text-lg">
                <MathText text={currentItem.source.prompt} />
              </h3>

              {spamNotice && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                  {spamNotice}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {currentItem.options.map((opt, idx) => {
                  const isCorrectOpt = idx === currentItem.correctIdx;
                  const isPicked = feedback?.pickedIdx === idx;
                  let btnClass =
                    'border-slate-200 bg-white text-slate-900 hover:border-orange-500 hover:bg-orange-50/50';
                  if (feedback) {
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
                      disabled={Boolean(feedback) || readingLockSec > 0}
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
                          กระโดดข้ามแท่นสำเร็จ! (+{feedback.pointsDelta} คะแนน)
                        </>
                      ) : (
                        <>
                          <XCircle className="h-4 w-4 text-red-600" />
                          {feedback.pickedIdx === null
                            ? 'หมดเวลา! เกราะกันความร้อนลดลง 1 ชั้น'
                            : 'ยังไม่ถูกต้อง! เกราะกันความร้อนลดลง 1 ชั้น'}
                        </>
                      )}
                    </span>
                    {feedback.crystalUnlocked && (
                      <span className="inline-flex items-center gap-1 text-fuchsia-700">
                        <Sparkles className="h-3.5 w-3.5" />
                        พบผลึก: {feedback.crystalUnlocked}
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
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 text-center">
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
            <h3 className="text-xl font-bold text-slate-900">
              {finalResult.victory
                ? 'ภารกิจสำเร็จ! พิชิตยอดปล่องภูเขาไฟความรู้แล้ว!'
                : 'จบรอบสำรวจภูเขาไฟ — ลองท้าทายอีกครั้ง!'}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              ตอบถูก {finalResult.correctCount}/{finalResult.answeredCount} ข้อ · ความสูงสูงสุด{' '}
              {finalResult.maxAltitudeMeters} เมตร · คอมโบสูงสุด x{finalResult.maxCombo}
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

          {finalResult.crystalsFound.length > 0 && (
            <div className="rounded-xl border border-fuchsia-200 bg-fuchsia-50/70 p-4 text-left text-xs text-fuchsia-950">
              <div className="font-bold">ผลึกภูเขาไฟที่ค้นพบรอบนี้ ({finalResult.crystalsFound.length} ชิ้น)</div>
              <div className="mt-1.5 text-fuchsia-900">
                {finalResult.crystalsFound.join(' · ')}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={startRun}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-orange-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-orange-700"
            >
              <RotateCcw className="h-4 w-4" />
              เล่นใหม่อีกรอบ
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
