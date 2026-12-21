import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Beaker,
  Check,
  Coins,
  Eraser,
  Flame,
  FlaskConical,
  Heart,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Timer,
  Trophy,
  X,
} from 'lucide-react';
import { ALCHEMY_FORGE_IMAGE_SRC } from '../../lib/gameArenaEngine';
import { CoinBreakdownItem } from '../../lib/activityMonitorClient';
import {
  playCoinCollect,
  playPotionBrew,
  playPotionFizzle,
  playPowerUpSound,
  playVialDrop,
  playVictoryFanfare,
} from '../../lib/gameSoundFx';

export type AlchemyDeckKey = 'all' | 'math_brew' | 'science_lab' | 'english_potion';

export interface AlchemyForgeResult {
  deckKey: AlchemyDeckKey;
  deckTitleTh: string;
  potionsBrewed: number;
  goldenBrews: number;
  alchemyScore: number;
  stars: 1 | 2 | 3;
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

interface AlchemyForgeGameProps {
  initialDeck: AlchemyDeckKey;
  bestAlchemyScore: number;
  petName: string;
  onComplete: (result: AlchemyForgeResult) => void;
  onExit: () => void;
}

export const ALCHEMY_DECK_META: Array<{
  key: AlchemyDeckKey;
  titleTh: string;
  subtitleTh: string;
}> = [
  {
    key: 'all',
    titleTh: 'หอปรุงยารวม 3 ศาสตร์ ม.1',
    subtitleTh: 'ผสมวัตถุดิบคณิต · วิทยาศาสตร์ · ประโยคอังกฤษ ครบทุกสูตร (36 สูตร)',
  },
  {
    key: 'math_brew',
    titleTh: 'หม้อปรุงยาคณิตศาสตร์',
    subtitleTh: 'เลือกขวดตัวเลข-สูตร 2 ขวดมาผสมให้ได้ค่าเป้าหมายเป๊ะๆ',
  },
  {
    key: 'science_lab',
    titleTh: 'ห้องทดลองวิทยาศาสตร์',
    subtitleTh: 'ผสมสารและปัจจัยทางวิทย์ 2 ขวดให้เกิดปรากฏการณ์ที่ถูกต้อง',
  },
  {
    key: 'english_potion',
    titleTh: 'น้ำยาปรุงประโยคอังกฤษ',
    subtitleTh: 'เรียงขวดคำศัพท์-ไวยากรณ์ 3 ขวดตามลำดับให้เป็นประโยคสมบูรณ์',
  },
];

interface VialItem {
  id: string;
  label: string;
  tint: 'emerald' | 'sky' | 'amber' | 'violet' | 'rose' | 'teal';
}

interface AlchemyRecipe {
  id: string;
  deck: 'math_brew' | 'science_lab' | 'english_potion';
  subjectTag: string;
  orderTitleTh: string;
  targetPromptTh: string;
  requiredSlots: 2 | 3;
  orderMatters: boolean;
  vials: [VialItem, VialItem, VialItem, VialItem, VialItem, VialItem];
  /** Array of valid ID combinations (unordered set if orderMatters=false, exact sequence if true) */
  validCombos: string[][];
  explanationTh: string;
}

const ALCHEMY_RECIPES: AlchemyRecipe[] = [
  // ==================== MATH BREW (12) ====================
  {
    id: 'alc-m1',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'น้ำยาพลังคูณ 36',
    targetPromptTh: 'เลือก 2 ขวดที่ “คูณกัน” ได้ผลลัพธ์เท่ากับ 36',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '4', tint: 'sky' },
      { id: 'b', label: '9', tint: 'emerald' },
      { id: 'c', label: '7', tint: 'amber' },
      { id: 'd', label: '5', tint: 'rose' },
      { id: 'e', label: '8', tint: 'violet' },
      { id: 'f', label: '11', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '4 × 9 = 36 พอดี',
  },
  {
    id: 'alc-m2',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'ยาเสริมเศษส่วนเต็มหนึ่ง (1)',
    targetPromptTh: 'เลือก 2 ขวดที่ “บวกกัน” แล้วเท่ากับ 1 พอดี',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '3/8', tint: 'sky' },
      { id: 'b', label: '5/8', tint: 'emerald' },
      { id: 'c', label: '1/4', tint: 'amber' },
      { id: 'd', label: '1/2', tint: 'violet' },
      { id: 'e', label: '2/5', tint: 'rose' },
      { id: 'f', label: '1/3', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '3/8 + 5/8 = 8/8 = 1 พอดี',
  },
  {
    id: 'alc-m3',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'น้ำยาร้อยละค่าเท่ากัน',
    targetPromptTh: 'เลือก 2 ขวดที่มีค่า “เท่ากัน” ทุกประการ',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '75%', tint: 'amber' },
      { id: 'b', label: '3/4', tint: 'emerald' },
      { id: 'c', label: '0.25', tint: 'sky' },
      { id: 'd', label: '2/5', tint: 'violet' },
      { id: 'e', label: '0.6', tint: 'rose' },
      { id: 'f', label: '4/5', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '3/4 = 0.75 = 75%',
  },
  {
    id: 'alc-m4',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'ยาคู่จำนวนเฉพาะบวกได้ 20',
    targetPromptTh: 'เลือก “จำนวนเฉพาะ” 2 ขวดที่บวกกันได้ 20',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '7', tint: 'emerald' },
      { id: 'b', label: '13', tint: 'sky' },
      { id: 'c', label: '9', tint: 'rose' },
      { id: 'd', label: '11', tint: 'violet' },
      { id: 'e', label: '15', tint: 'amber' },
      { id: 'f', label: '5', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '7 และ 13 เป็นจำนวนเฉพาะทั้งคู่ และ 7 + 13 = 20 (9 กับ 15 ไม่ใช่จำนวนเฉพาะ)',
  },
  {
    id: 'alc-m5',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'น้ำยาพื้นที่สามเหลี่ยม 30 ตร.ซม.',
    targetPromptTh: 'เลือก “ฐาน” และ “สูง” ที่ทำให้พื้นที่สามเหลี่ยม = 30 ตร.ซม.',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ฐาน 10 ซม.', tint: 'sky' },
      { id: 'b', label: 'สูง 6 ซม.', tint: 'emerald' },
      { id: 'c', label: 'สูง 3 ซม.', tint: 'amber' },
      { id: 'd', label: 'ฐาน 8 ซม.', tint: 'violet' },
      { id: 'e', label: 'สูง 5 ซม.', tint: 'rose' },
      { id: 'f', label: 'สูง 9 ซม.', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'พื้นที่สามเหลี่ยม = 1/2 × 10 × 6 = 30 ตร.ซม.',
  },
  {
    id: 'alc-m6',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'สูตรคู่ ห.ร.ม. = 6',
    targetPromptTh: 'เลือก 2 จำนวนที่มี ห.ร.ม. เท่ากับ 6',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '18', tint: 'emerald' },
      { id: 'b', label: '24', tint: 'sky' },
      { id: 'c', label: '15', tint: 'amber' },
      { id: 'd', label: '25', tint: 'rose' },
      { id: 'e', label: '14', tint: 'violet' },
      { id: 'f', label: '21', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ห.ร.ม. ของ 18 และ 24 คือ 6 (18 = 6×3, 24 = 6×4)',
  },
  {
    id: 'alc-m7',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'ยาคู่ทศนิยมรวมได้ 10.0',
    targetPromptTh: 'เลือก 2 ขวดที่ “บวกกัน” ได้เท่ากับ 10.0 พอดี',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '3.75', tint: 'sky' },
      { id: 'b', label: '6.25', tint: 'emerald' },
      { id: 'c', label: '4.15', tint: 'amber' },
      { id: 'd', label: '5.75', tint: 'rose' },
      { id: 'e', label: '6.35', tint: 'violet' },
      { id: 'f', label: '2.85', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '3.75 + 6.25 = 10.00 พอดี',
  },
  {
    id: 'alc-m8',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'น้ำยามุมฉากคู่ประชิด 180°',
    targetPromptTh: 'เลือกมุม 2 ขวดที่รวมกันได้ขนาด “มุมตรง (180°)”',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '115°', tint: 'amber' },
      { id: 'b', label: '65°', tint: 'emerald' },
      { id: 'c', label: '75°', tint: 'sky' },
      { id: 'd', label: '55°', tint: 'rose' },
      { id: 'e', label: '120°', tint: 'violet' },
      { id: 'f', label: '45°', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '115° + 65° = 180° เท่ากับขนาดมุมตรงพอดี',
  },
  {
    id: 'alc-m9',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'น้ำยาลดราคา 20%',
    targetPromptTh: 'จับคู่ “ราคาป้าย” กับ “ราคาหลังลด 20%” ที่ถูกต้อง',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ป้าย 400 บ.', tint: 'sky' },
      { id: 'b', label: 'จ่าย 320 บ.', tint: 'emerald' },
      { id: 'c', label: 'จ่าย 380 บ.', tint: 'rose' },
      { id: 'd', label: 'จ่าย 300 บ.', tint: 'amber' },
      { id: 'e', label: 'ป้าย 250 บ.', tint: 'violet' },
      { id: 'f', label: 'จ่าย 220 บ.', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ลด 20% ของ 400 บาท คือ 80 บาท จึงจ่าย 400 − 80 = 320 บาท',
  },
  {
    id: 'alc-m10',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'ยาคู่สมการ 2x = 18',
    targetPromptTh: 'เลือก “สมการ” และ “ค่า x” ที่ตรงกัน',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '2x + 4 = 22', tint: 'violet' },
      { id: 'b', label: 'x = 9', tint: 'emerald' },
      { id: 'c', label: 'x = 13', tint: 'rose' },
      { id: 'd', label: 'x = 7', tint: 'amber' },
      { id: 'e', label: '3x = 15', tint: 'sky' },
      { id: 'f', label: 'x = 11', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '2x + 4 = 22 → 2x = 18 → x = 9',
  },
  {
    id: 'alc-m11',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'น้ำยาค่าเฉลี่ย 15',
    targetPromptTh: 'เลือก 2 จำนวนที่มี “ค่าเฉลี่ย” เท่ากับ 15',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '12', tint: 'sky' },
      { id: 'b', label: '18', tint: 'emerald' },
      { id: 'c', label: '20', tint: 'amber' },
      { id: 'd', label: '14', tint: 'rose' },
      { id: 'e', label: '22', tint: 'violet' },
      { id: 'f', label: '11', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: '(12 + 18) ÷ 2 = 30 ÷ 2 = 15',
  },
  {
    id: 'alc-m12',
    deck: 'math_brew',
    subjectTag: 'คณิต',
    orderTitleTh: 'ยาอัตราส่วน 2 : 5',
    targetPromptTh: 'เลือกอัตราส่วน 2 ขวดที่มีค่า “เท่ากัน”',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: '2 : 5', tint: 'emerald' },
      { id: 'b', label: '8 : 20', tint: 'sky' },
      { id: 'c', label: '6 : 10', tint: 'rose' },
      { id: 'd', label: '4 : 15', tint: 'amber' },
      { id: 'e', label: '10 : 15', tint: 'violet' },
      { id: 'f', label: '5 : 12', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'นำ 4 คูณทั้งสองจำนวนของ 2 : 5 จะได้ 8 : 20',
  },

  // ==================== SCIENCE LAB (12) ====================
  {
    id: 'alc-s1',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'น้ำยาสังเคราะห์ด้วยแสง',
    targetPromptTh: 'ผสม “วัตถุดิบหลัก” 2 ขวดที่พืชใช้สร้างอาหารด้วยแสงแดด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'แก๊ส CO₂', tint: 'emerald' },
      { id: 'b', label: 'น้ำ (H₂O)', tint: 'sky' },
      { id: 'c', label: 'แก๊สไนโตรเจน', tint: 'violet' },
      { id: 'd', label: 'เกลือแกง', tint: 'amber' },
      { id: 'e', label: 'ผงเหล็ก', tint: 'rose' },
      { id: 'f', label: 'น้ำมันพืช', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'พืชใช้แก๊สคาร์บอนไดออกไซด์ (CO₂) และน้ำ ร่วมกับแสงแดดและคลอโรฟิลล์ในการสังเคราะห์ด้วยแสง',
  },
  {
    id: 'alc-s2',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'ชุดแยกผงเหล็กออกจากทราย',
    targetPromptTh: 'เลือก “สารผสม” และ “วิธีแยกสารที่เหมาะที่สุด” 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ผงเหล็ก + ทราย', tint: 'amber' },
      { id: 'b', label: 'ใช้แม่เหล็กดูด', tint: 'sky' },
      { id: 'c', label: 'การระเหยแห้ง', tint: 'rose' },
      { id: 'd', label: 'กระดาษกรอง', tint: 'violet' },
      { id: 'e', label: 'น้ำเชื่อมใส', tint: 'teal' },
      { id: 'f', label: 'การกลั่นลำดับส่วน', tint: 'emerald' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ผงเหล็กเป็นสารแม่เหล็ก จึงใช้แม่เหล็กดูดแยกออกจากทรายได้ทันที',
  },
  {
    id: 'alc-s3',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'น้ำยาวงจรไฟฟ้านำกระแส',
    targetPromptTh: 'เลือก “ตัวนำไฟฟ้า” 2 ขวดเพื่อทำให้หลอดไฟสว่าง',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ลวดทองแดง', tint: 'amber' },
      { id: 'b', label: 'ไส้ดินสอแกรไฟต์', tint: 'emerald' },
      { id: 'c', label: 'ยางลบ', tint: 'rose' },
      { id: 'd', label: 'ไม้แห้ง', tint: 'violet' },
      { id: 'e', label: 'หลอดพลาสติก', tint: 'sky' },
      { id: 'f', label: 'ผ้าฝ้ายแห้ง', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'โลหะทองแดงและแกรไฟต์ยอมให้กระแสไฟฟ้าไหลผ่านได้ดี ส่วนยาง ไม้ พลาสติก ผ้าแห้ง เป็นฉนวนไฟฟ้า',
  },
  {
    id: 'alc-s4',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'สูตรแยกเกลือออกจากน้ำทะเล',
    targetPromptTh: 'เลือก “สารละลาย” และ “วิธีแยกเพื่อให้ได้เกล็ดเกลือ” 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'น้ำเกลือทะเล', tint: 'sky' },
      { id: 'b', label: 'การระเหยแห้ง', tint: 'amber' },
      { id: 'c', label: 'การร่อนตะแกรง', tint: 'rose' },
      { id: 'd', label: 'การใช้แม่เหล็ก', tint: 'violet' },
      { id: 'e', label: 'การหยิบออก', tint: 'teal' },
      { id: 'f', label: 'การฝัดด้วยลม', tint: 'emerald' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'การระเหยแห้งทำให้น้ำกลายเป็นไอ เหลือผลึกเกลือแกงไว้ เช่น การทำนาเกลือ',
  },
  {
    id: 'alc-s5',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'น้ำยาเกิดหยดน้ำข้างแก้วเย็น',
    targetPromptTh: 'เลือก “สถานะตั้งต้น” และ “ชื่อปรากฏการณ์” ของการเกิดหยดน้ำข้างแก้วเย็น',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ไอน้ำในอากาศ', tint: 'sky' },
      { id: 'b', label: 'การควบแน่น', tint: 'emerald' },
      { id: 'c', label: 'การระเหิด', tint: 'rose' },
      { id: 'd', label: 'การหลอมเหลว', tint: 'amber' },
      { id: 'e', label: 'น้ำแข็งแห้ง', tint: 'violet' },
      { id: 'f', label: 'การเผาไหม้', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ไอน้ำ (แก๊ส) กระทบผิวแก้วเย็นจึงคายความร้อนเปลี่ยนเป็นหยดน้ำ เรียกว่า การควบแน่น',
  },
  {
    id: 'alc-s6',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'ชุดย่อยและดูดซึมสารอาหาร',
    targetPromptTh: 'เลือก “สารอาหารให้พลังงานสูง” และ “อวัยวะดูดซึมหลัก” 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ไขมัน', tint: 'amber' },
      { id: 'b', label: 'ลำไส้เล็ก', tint: 'emerald' },
      { id: 'c', label: 'หลอดลม', tint: 'rose' },
      { id: 'd', label: 'หัวใจห้องบน', tint: 'violet' },
      { id: 'e', label: 'เกลือแร่', tint: 'sky' },
      { id: 'f', label: 'หลอดอาหาร', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ไขมันให้พลังงานสูง 9 kcal/กรัม และลำไส้เล็กทำหน้าที่ย่อยและดูดซึมสารอาหารมากที่สุด',
  },
  {
    id: 'alc-s7',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'น้ำยาดาราศาสตร์สุริยุปราคา',
    targetPromptTh: 'เลือก “ผู้บังแสงอาทิตย์” และ “ช่วงเวลาที่เกิดสุริยุปราคา” 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ดวงจันทร์อยู่ตรงกลาง', tint: 'violet' },
      { id: 'b', label: 'เวลากลางวัน (แรม 15 ค่ำ)', tint: 'amber' },
      { id: 'c', label: 'โลกอยู่ตรงกลาง', tint: 'rose' },
      { id: 'd', label: 'เวลากลางคืน (ขึ้น 15 ค่ำ)', tint: 'sky' },
      { id: 'e', label: 'ดาวอังคารบังแสง', tint: 'teal' },
      { id: 'f', label: 'ดาวศุกร์บังโลก', tint: 'emerald' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'สุริยุปราคาเกิดตอนกลางวัน (แรม 15 ค่ำ) เมื่อดวงจันทร์โคจรมาอยู่ระหว่างดวงอาทิตย์กับโลก',
  },
  {
    id: 'alc-s8',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'สูตรทดสอบกรดด้วยกระดาษลิตมัส',
    targetPromptTh: 'เลือก “สารที่มีฤทธิ์กรด” และ “สีกระดาษลิตมัสที่เปลี่ยน” 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'น้ำมะนาว', tint: 'amber' },
      { id: 'b', label: 'น้ำเงิน → แดง', tint: 'rose' },
      { id: 'c', label: 'น้ำสบู่', tint: 'sky' },
      { id: 'd', label: 'แดง → น้ำเงิน', tint: 'violet' },
      { id: 'e', label: 'น้ำปูนใส', tint: 'teal' },
      { id: 'f', label: 'ไม่เปลี่ยนสีทั้งคู่', tint: 'emerald' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'น้ำมะนาวมีกรดซิตริก จึงเปลี่ยนกระดาษลิตมัสจากสีน้ำเงินเป็นสีแดง',
  },
  {
    id: 'alc-s9',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'น้ำยาการเดินทางของเสียง',
    targetPromptTh: 'เลือก “ตัวกลางที่เสียงเดินทางเร็วที่สุด” และ “บริเวณที่เสียงเดินทางไม่ได้”',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ของแข็ง (เหล็ก)', tint: 'emerald' },
      { id: 'b', label: 'สุญญากาศ (อวกาศ)', tint: 'violet' },
      { id: 'c', label: 'อากาศร้อน', tint: 'amber' },
      { id: 'd', label: 'น้ำทะเลลึก', tint: 'sky' },
      { id: 'e', label: 'เมฆฝนฟ้าคะนอง', tint: 'rose' },
      { id: 'f', label: 'ไอน้ำเดือด', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'อนุภาคในของแข็งชิดกันมากเสียงจึงเดินทางเร็วที่สุด ส่วนสุญญากาศไม่มีตัวกลาง เสียงจึงเดินทางไม่ได้',
  },
  {
    id: 'alc-s10',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'ยาสมดุลโซ่อาหาร',
    targetPromptTh: 'เลือก “ผู้ผลิต” และ “ผู้บริโภคพืช” ในโซ่อาหาร 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ต้นข้าว (พืชสีเขียว)', tint: 'emerald' },
      { id: 'b', label: 'ตั๊กแตน', tint: 'amber' },
      { id: 'c', label: 'เหยี่ยว', tint: 'rose' },
      { id: 'd', label: 'งูเห่า', tint: 'violet' },
      { id: 'e', label: 'เห็ดรา (ผู้ย่อยสลาย)', tint: 'teal' },
      { id: 'f', label: 'เสือโคร่ง', tint: 'sky' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ต้นข้าวสร้างอาหารเองจึงเป็นผู้ผลิต และตั๊กแตนกินใบข้าวเป็นผู้บริโภคลำดับที่ 1 (กินพืช)',
  },
  {
    id: 'alc-s11',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'ชุดเพิ่มแรงเสียดทานปลอดภัย',
    targetPromptTh: 'เลือก 2 วิธีที่ช่วย “เพิ่มแรงเสียดทาน” ป้องกันการลื่นล้ม',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ดอกยางรถยนต์', tint: 'emerald' },
      { id: 'b', label: 'พื้นรองเท้ายางมีลาย', tint: 'sky' },
      { id: 'c', label: 'หยอดน้ำมันหล่อลื่น', tint: 'rose' },
      { id: 'd', label: 'ใช้ลูกปืนล้อ', tint: 'violet' },
      { id: 'e', label: 'ขัดพื้นให้มันเงา', tint: 'amber' },
      { id: 'f', label: 'เทน้ำสบู่บนพื้น', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'ดอกยางและลายพื้นรองเท้าช่วยเพิ่มความขรุขระ ทำให้เกิดแรงเสียดทานยึดเกาะพื้นได้ดีขึ้น',
  },
  {
    id: 'alc-s12',
    deck: 'science_lab',
    subjectTag: 'วิทย์',
    orderTitleTh: 'น้ำยาไฟฟ้าในบ้านแบบขนาน',
    targetPromptTh: 'เลือก “การต่อวงจรไฟในบ้าน” และ “ข้อดีสำคัญ” 2 ขวด',
    requiredSlots: 2,
    orderMatters: false,
    vials: [
      { id: 'a', label: 'ต่อแบบขนาน', tint: 'sky' },
      { id: 'b', label: 'หลอดหนึ่งดับ อีกหลอดยังติด', tint: 'emerald' },
      { id: 'c', label: 'ต่อแบบอนุกรม', tint: 'rose' },
      { id: 'd', label: 'ดับพร้อมกันทั้งบ้าน', tint: 'amber' },
      { id: 'e', label: 'เปิดวงจรทิ้งไว้', tint: 'violet' },
      { id: 'f', label: 'ไม่ใช้สายดิน', tint: 'teal' },
    ],
    validCombos: [['a', 'b']],
    explanationTh: 'เครื่องใช้ไฟฟ้าในบ้านต่อแบบขนาน เพื่อให้แยกเปิด-ปิดอิสระ และหากหลอดหนึ่งเสีย หลอดอื่นยังใช้งานได้',
  },

  // ==================== ENGLISH POTION (12 — 3-Slot Order Matters!) ====================
  {
    id: 'alc-e1',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยา Present Simple (กิจวัตร)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “เธอเดินไปโรงเรียนทุกวัน”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'She', tint: 'sky' },
      { id: 'b', label: 'walks to school', tint: 'emerald' },
      { id: 'c', label: 'every day.', tint: 'amber' },
      { id: 'd', label: 'walk to school', tint: 'rose' },
      { id: 'e', label: 'yesterday.', tint: 'violet' },
      { id: 'f', label: 'walking', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'ประธานเอกพจน์ She + กริยาเติม s (walks to school) + คำบอกกิจวัตร every day.',
  },
  {
    id: 'alc-e2',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยา Past Simple (อดีต)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “เมื่อวานพวกเราไปพิพิธภัณฑ์”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'We', tint: 'sky' },
      { id: 'b', label: 'visited the museum', tint: 'emerald' },
      { id: 'c', label: 'yesterday.', tint: 'amber' },
      { id: 'd', label: 'visit the museum', tint: 'rose' },
      { id: 'e', label: 'tomorrow.', tint: 'violet' },
      { id: 'f', label: 'visiting', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'เหตุการณ์ในอดีต (yesterday) ใช้กริยาช่อง 2: We visited the museum yesterday.',
  },
  {
    id: 'alc-e3',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยา Present Continuous (กำลังทำ)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “ตอนนี้พวกเขากำลังอ่านหนังสือ”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'They', tint: 'sky' },
      { id: 'b', label: 'are reading books', tint: 'emerald' },
      { id: 'c', label: 'right now.', tint: 'amber' },
      { id: 'd', label: 'is reading books', tint: 'rose' },
      { id: 'e', label: 'reads books', tint: 'violet' },
      { id: 'f', label: 'last night.', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'They ใช้คู่กับ are + V.ing (are reading books) กับคำว่า right now.',
  },
  {
    id: 'alc-e4',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาเปรียบเทียบขั้นกว่า',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “ช้างตัวใหญ่กว่าม้า”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'An elephant', tint: 'sky' },
      { id: 'b', label: 'is bigger', tint: 'emerald' },
      { id: 'c', label: 'than a horse.', tint: 'amber' },
      { id: 'd', label: 'is biggest', tint: 'rose' },
      { id: 'e', label: 'more big', tint: 'violet' },
      { id: 'f', label: 'of a horse.', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'ขั้นกว่าของ big คือ bigger ตามด้วย than: An elephant is bigger than a horse.',
  },
  {
    id: 'alc-e5',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาคำถามปริมาณ (Uncountable)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “ในขวดมีน้ำตาลอยู่เท่าไร?”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'How much', tint: 'sky' },
      { id: 'b', label: 'sugar is there', tint: 'emerald' },
      { id: 'c', label: 'in the jar?', tint: 'amber' },
      { id: 'd', label: 'How many', tint: 'rose' },
      { id: 'e', label: 'sugar are there', tint: 'violet' },
      { id: 'f', label: 'on the jar?', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'sugar เป็นคำนามนับไม่ได้ ใช้ How much + is there: How much sugar is there in the jar?',
  },
  {
    id: 'alc-e6',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาคำแนะนำ (Modal should)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “คุณควรดื่มน้ำสะอาดเยอะๆ”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'You should', tint: 'sky' },
      { id: 'b', label: 'drink', tint: 'emerald' },
      { id: 'c', label: 'plenty of water.', tint: 'amber' },
      { id: 'd', label: 'drinks', tint: 'rose' },
      { id: 'e', label: 'to drink', tint: 'violet' },
      { id: 'f', label: 'drinking', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'หลัง Modal Verb (should) ต้องตามด้วยกริยาช่อง 1 ไม่ผัน: You should drink plenty of water.',
  },
  {
    id: 'alc-e7',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาแผนอนาคต (going to)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “พรุ่งนี้เขาจะไปเยี่ยมคุณยาย”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'He is', tint: 'sky' },
      { id: 'b', label: 'going to visit', tint: 'emerald' },
      { id: 'c', label: 'his grandma tomorrow.', tint: 'amber' },
      { id: 'd', label: 'going to visited', tint: 'rose' },
      { id: 'e', label: 'He are', tint: 'violet' },
      { id: 'f', label: 'yesterday.', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'He is + going to + V.1 (visit) + tomorrow: He is going to visit his grandma tomorrow.',
  },
  {
    id: 'alc-e8',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยา Preposition of Time',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “เรามีเรียนวิทยาศาสตร์วันจันทร์”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'We have', tint: 'sky' },
      { id: 'b', label: 'science class', tint: 'emerald' },
      { id: 'c', label: 'on Monday.', tint: 'amber' },
      { id: 'd', label: 'in Monday.', tint: 'rose' },
      { id: 'e', label: 'at Monday.', tint: 'violet' },
      { id: 'f', label: 'We has', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'หน้าวันในสัปดาห์ (Monday) ใช้บุพบท on เสมอ: We have science class on Monday.',
  },
  {
    id: 'alc-e9',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาขั้นสูงสุด (Superlative)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “ดอยอินทนนท์เป็นภูเขาที่สูงที่สุดในไทย”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'Doi Inthanon', tint: 'sky' },
      { id: 'b', label: 'is the highest', tint: 'emerald' },
      { id: 'c', label: 'mountain in Thailand.', tint: 'amber' },
      { id: 'd', label: 'is higher', tint: 'rose' },
      { id: 'e', label: 'is most high', tint: 'violet' },
      { id: 'f', label: 'than Thailand.', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'ขั้นสูงสุดต้องมี the + adj-est: Doi Inthanon is the highest mountain in Thailand.',
  },
  {
    id: 'alc-e10',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาประโยคขอความช่วยเหลือสุภาพ',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “ช่วยเปิดหน้าต่างให้หน่อยได้ไหมครับ?”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'Could you', tint: 'sky' },
      { id: 'b', label: 'please open', tint: 'emerald' },
      { id: 'c', label: 'the window?', tint: 'amber' },
      { id: 'd', label: 'please opened', tint: 'rose' },
      { id: 'e', label: 'Does you', tint: 'violet' },
      { id: 'f', label: 'opening', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'Could you please + V.1 เป็นรูปขอความช่วยเหลือสุภาพมาตรฐาน: Could you please open the window?',
  },
  {
    id: 'alc-e11',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาปฏิเสธ Present Simple',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “น้องชายของฉันไม่ชอบกินผักเผ็ด”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'My brother', tint: 'sky' },
      { id: 'b', label: "doesn't like", tint: 'emerald' },
      { id: 'c', label: 'spicy food.', tint: 'amber' },
      { id: 'd', label: "don't like", tint: 'rose' },
      { id: 'e', label: "doesn't likes", tint: 'violet' },
      { id: 'f', label: "isn't like", tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'My brother เป็นเอกพจน์ ใช้ doesn’t + กริยาช่อง 1 ไม่เติม s: My brother doesn’t like spicy food.',
  },
  {
    id: 'alc-e12',
    deck: 'english_potion',
    subjectTag: 'อังกฤษ',
    orderTitleTh: 'น้ำยาคำนามพหูพจน์ (There are)',
    targetPromptTh: 'เรียง 3 ขวดตามลำดับ: “มีหนังสือ 5 เล่มวางอยู่บนโต๊ะ”',
    requiredSlots: 3,
    orderMatters: true,
    vials: [
      { id: 'a', label: 'There are', tint: 'sky' },
      { id: 'b', label: 'five books', tint: 'emerald' },
      { id: 'c', label: 'on the desk.', tint: 'amber' },
      { id: 'd', label: 'There is', tint: 'rose' },
      { id: 'e', label: 'five book', tint: 'violet' },
      { id: 'f', label: 'at the desk.', tint: 'teal' },
    ],
    validCombos: [['a', 'b', 'c']],
    explanationTh: 'คำนามพหูพจน์ (five books) ใช้คู่กับ There are และวางบนผิวโต๊ะใช้ on: There are five books on the desk.',
  },
];

const SHIFT_DURATION_SEC = 90;
const TARGET_POTIONS_WIN = 10;
const MAX_HEARTS = 3;

const VIAL_STYLES: Record<
  VialItem['tint'],
  { border: string; bg: string; liquid: string; text: string }
> = {
  emerald: {
    border: 'border-emerald-300',
    bg: 'bg-emerald-50/70 hover:bg-emerald-100/70',
    liquid: '#10B981',
    text: 'text-emerald-950',
  },
  sky: {
    border: 'border-sky-300',
    bg: 'bg-sky-50/70 hover:bg-sky-100/70',
    liquid: '#0EA5E9',
    text: 'text-sky-950',
  },
  amber: {
    border: 'border-amber-300',
    bg: 'bg-amber-50/70 hover:bg-amber-100/70',
    liquid: '#F59E0B',
    text: 'text-amber-950',
  },
  violet: {
    border: 'border-violet-300',
    bg: 'bg-violet-50/70 hover:bg-violet-100/70',
    liquid: '#8B5CF6',
    text: 'text-violet-950',
  },
  rose: {
    border: 'border-rose-300',
    bg: 'bg-rose-50/70 hover:bg-rose-100/70',
    liquid: '#F43F5E',
    text: 'text-rose-950',
  },
  teal: {
    border: 'border-teal-300',
    bg: 'bg-teal-50/70 hover:bg-teal-100/70',
    liquid: '#14B8A6',
    text: 'text-teal-950',
  },
};

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Custom SVG Brass Cauldron that shifts liquid color & bubbles based on game state. */
const AlchemyCauldronSvg: React.FC<{
  filledCount: number;
  requiredCount: number;
  isGolden: boolean;
  brewState: 'idle' | 'success' | 'dud';
}> = ({ filledCount, requiredCount, isGolden, brewState }) => {
  const liquidColor =
    brewState === 'dud'
      ? '#9333EA'
      : brewState === 'success' || isGolden
      ? '#FBBF24'
      : filledCount >= requiredCount
      ? '#38BDF8'
      : '#10B981';

  const glowColor =
    brewState === 'dud'
      ? '#C084FC'
      : brewState === 'success' || isGolden
      ? '#FEF08A'
      : '#6EE7B7';

  return (
    <svg
      viewBox="0 0 180 140"
      className={`h-28 w-36 sm:h-32 sm:w-44 overflow-visible transition-transform duration-200 ${
        brewState === 'success' ? 'scale-105' : brewState === 'dud' ? '-rotate-3' : ''
      }`}
      aria-hidden="true"
    >
      {/* Rising Magical Bubbles */}
      <circle cx="74" cy="24" r={filledCount > 0 ? 5.5 : 3.5} fill={glowColor} opacity="0.8" />
      <circle cx="94" cy="14" r={isGolden ? 7 : 4.5} fill={glowColor} opacity="0.9" />
      <circle cx="110" cy="28" r={filledCount >= requiredCount ? 5 : 3} fill={glowColor} opacity="0.75" />

      {/* Glowing Liquid Surface */}
      <ellipse cx="90" cy="48" rx="46" ry="12" fill={liquidColor} />
      <ellipse cx="86" cy="46" rx="28" ry="5" fill={glowColor} opacity="0.55" />

      {/* Brass Cauldron Rim */}
      <ellipse
        cx="90"
        cy="48"
        rx="52"
        ry="14"
        fill="none"
        stroke="#D97706"
        strokeWidth="6"
      />

      {/* Cauldron Belly */}
      <path
        d="M 40 52 C 34 86, 52 114, 90 114 C 128 114, 146 86, 140 52 Z"
        fill="#1E293B"
        stroke="#B45309"
        strokeWidth="3.5"
      />
      {/* Metallic Highlight */}
      <path
        d="M 55 66 C 53 84, 62 98, 74 103"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.45"
      />

      {/* Side Handles */}
      <circle cx="38" cy="70" r="8" fill="none" stroke="#D97706" strokeWidth="3.5" />
      <circle cx="142" cy="70" r="8" fill="none" stroke="#D97706" strokeWidth="3.5" />

      {/* Warm Hearth Flame */}
      <path d="M 70 124 Q 80 108 90 124 Q 100 108 110 124 Z" fill="#F97316" opacity="0.9" />
      <path d="M 78 126 Q 90 112 102 126 Z" fill="#FDE047" />

      {/* Brass Tripod Feet */}
      <line x1="60" y1="111" x2="50" y2="128" stroke="#92400E" strokeWidth="5" strokeLinecap="round" />
      <line x1="120" y1="111" x2="130" y2="128" stroke="#92400E" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
};

type GamePhase = 'TITLE_MENU' | 'PLAYING' | 'PAUSED' | 'ROUND_SUMMARY';

export const AlchemyForgeGame: React.FC<AlchemyForgeGameProps> = ({
  initialDeck,
  bestAlchemyScore,
  petName,
  onComplete,
  onExit,
}) => {
  const [phase, setPhase] = useState<GamePhase>('TITLE_MENU');
  const [deckKey, setDeckKey] = useState<AlchemyDeckKey>(initialDeck);
  const [bannerFailed, setBannerFailed] = useState(false);

  // Active Shift State
  const [recipes, setRecipes] = useState<AlchemyRecipe[]>([]);
  const [recipeIndex, setRecipeIndex] = useState(0);
  const [shuffledVials, setShuffledVials] = useState<VialItem[]>([]);
  const [selectedVialIds, setSelectedVialIds] = useState<string[]>([]);
  const [hintVialId, setHintVialId] = useState<string | null>(null);
  const [hintsRemaining, setHintsRemaining] = useState(3);

  const [timeLeftSec, setTimeLeftSec] = useState(SHIFT_DURATION_SEC);
  const [hearts, setHearts] = useState(MAX_HEARTS);
  const [score, setScore] = useState(0);
  const [potionsBrewed, setPotionsBrewed] = useState(0);
  const [goldenBrews, setGoldenBrews] = useState(0);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [totalAttempted, setTotalAttempted] = useState(0);
  const [brewFeedback, setBrewFeedback] = useState<{
    status: 'success' | 'dud';
    pointsDelta: number;
    isGolden: boolean;
    explanationTh: string;
    correctLabels: string[];
  } | null>(null);

  const [finalResult, setFinalResult] = useState<AlchemyForgeResult | null>(null);

  // Refs for clean timing & completion
  const activeSecRef = useRef(0);
  const pausedMsRef = useRef(0);
  const pauseStartRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const pendingTimeoutRef = useRef<number | null>(null);
  const statsRef = useRef({
    score: 0,
    potionsBrewed: 0,
    goldenBrews: 0,
    maxCombo: 0,
    totalAttempted: 0,
  });

  useEffect(() => {
    return () => {
      if (pendingTimeoutRef.current !== null) {
        window.clearTimeout(pendingTimeoutRef.current);
        pendingTimeoutRef.current = null;
      }
    };
  }, []);

  const activeDeckMeta = useMemo(
    () => ALCHEMY_DECK_META.find((d) => d.key === deckKey) ?? ALCHEMY_DECK_META[0],
    [deckKey]
  );

  const currentRecipe = useMemo(() => {
    if (recipes.length === 0) return ALCHEMY_RECIPES[0];
    return recipes[recipeIndex % recipes.length];
  }, [recipes, recipeIndex]);

  const isGoldenFever = combo >= 3;

  const prepareRecipeVials = useCallback((rec: AlchemyRecipe) => {
    setShuffledVials(shuffleArray([...rec.vials]));
    setSelectedVialIds([]);
    setHintVialId(null);
  }, []);

  const finishShift = useCallback(
    (wonByQuota: boolean) => {
      if (completedRef.current) return;
      completedRef.current = true;
      if (pendingTimeoutRef.current !== null) {
        window.clearTimeout(pendingTimeoutRef.current);
        pendingTimeoutRef.current = null;
      }

      const st = statsRef.current;
      const accuracy =
        st.totalAttempted > 0 ? Math.round((st.potionsBrewed / st.totalAttempted) * 100) : 0;
      const victory = wonByQuota || st.potionsBrewed >= 6;
      const stars: 1 | 2 | 3 =
        st.potionsBrewed >= 8 && accuracy >= 80
          ? 3
          : st.potionsBrewed >= 5 && accuracy >= 60
          ? 2
          : 1;

      // Honest anti-farm coin breakdown (capped at 95 coins / 145 XP matching server MODE_REWARD_CAPS)
      const coinBreakdown: CoinBreakdownItem[] = [];
      if (st.potionsBrewed > 0) {
        coinBreakdown.push({
          label: `ปรุงยาสำเร็จ ${st.potionsBrewed} ขวด (ขวดละ 6 เหรียญ)`,
          coins: Math.min(60, st.potionsBrewed * 6),
        });
      }
      if (st.goldenBrews > 0) {
        coinBreakdown.push({
          label: `หม้อทองคำ Fever ×2 (${st.goldenBrews} ครั้ง)`,
          coins: Math.min(20, st.goldenBrews * 5),
        });
      }
      if (wonByQuota) {
        coinBreakdown.push({
          label: 'โบนัสพิชิตครบ 10 สูตรปรมาจารย์',
          coins: 15,
        });
      }

      const coinsEarned = Math.min(
        95,
        coinBreakdown.reduce((acc, item) => acc + item.coins, 0)
      );
      const xpEarned = Math.min(
        145,
        Math.max(10, st.potionsBrewed * 12 + st.goldenBrews * 8 + (wonByQuota ? 25 : 0))
      );

      if (victory) {
        playVictoryFanfare();
      } else {
        playCoinCollect();
      }

      const res: AlchemyForgeResult = {
        deckKey,
        deckTitleTh: activeDeckMeta.titleTh,
        potionsBrewed: st.potionsBrewed,
        goldenBrews: st.goldenBrews,
        alchemyScore: st.score,
        stars,
        totalAttempted: st.totalAttempted,
        correctCount: st.potionsBrewed,
        accuracy,
        maxCombo: st.maxCombo,
        victory,
        activeSec: Math.max(5, activeSecRef.current),
        pausedSec: Math.round(pausedMsRef.current / 1000),
        coinsEarned,
        xpEarned,
        coinBreakdown,
      };

      setFinalResult(res);
      setPhase('ROUND_SUMMARY');
      onComplete(res);
    },
    [activeDeckMeta.titleTh, deckKey, onComplete]
  );

  const startShift = useCallback(
    (selectedDeck: AlchemyDeckKey = deckKey) => {
      if (pendingTimeoutRef.current !== null) {
        window.clearTimeout(pendingTimeoutRef.current);
        pendingTimeoutRef.current = null;
      }
      setDeckKey(selectedDeck);
      const filtered =
        selectedDeck === 'all'
          ? ALCHEMY_RECIPES
          : ALCHEMY_RECIPES.filter((r) => r.deck === selectedDeck);
      const pool = shuffleArray(filtered);
      setRecipes(pool);
      setRecipeIndex(0);
      prepareRecipeVials(pool[0]);

      activeSecRef.current = 0;
      pausedMsRef.current = 0;
      pauseStartRef.current = null;
      completedRef.current = false;
      statsRef.current = {
        score: 0,
        potionsBrewed: 0,
        goldenBrews: 0,
        maxCombo: 0,
        totalAttempted: 0,
      };

      setTimeLeftSec(SHIFT_DURATION_SEC);
      setHearts(MAX_HEARTS);
      setScore(0);
      setPotionsBrewed(0);
      setGoldenBrews(0);
      setCombo(0);
      setMaxCombo(0);
      setTotalAttempted(0);
      setHintsRemaining(3);
      setBrewFeedback(null);
      setFinalResult(null);

      playPowerUpSound();
      setPhase('PLAYING');
    },
    [deckKey, prepareRecipeVials]
  );

  // Countdown Shift Timer (1s tick)
  useEffect(() => {
    if (phase !== 'PLAYING') return;
    const id = window.setInterval(() => {
      if (completedRef.current) return;
      activeSecRef.current += 1;
      setTimeLeftSec((prev) => {
        if (prev <= 1) {
          finishShift(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [finishShift, phase]);

  // Toggle Vial into/out of Cauldron
  const handleToggleVial = useCallback(
    (vialId: string) => {
      if (phase !== 'PLAYING' || brewFeedback !== null || completedRef.current) return;
      setSelectedVialIds((prev) => {
        if (prev.includes(vialId)) {
          return prev.filter((id) => id !== vialId);
        }
        if (prev.length >= currentRecipe.requiredSlots) {
          return prev;
        }
        playVialDrop();
        return [...prev, vialId];
      });
    },
    [brewFeedback, currentRecipe.requiredSlots, phase]
  );

  // Reveal 1 guaranteed-correct ingredient vial (up to 3 clues per shift)
  const handleUseClue = useCallback(() => {
    if (phase !== 'PLAYING' || brewFeedback !== null || hintsRemaining <= 0) return;
    const targetCombo = currentRecipe.validCombos[0];
    const unpicked = targetCombo.find((id) => !selectedVialIds.includes(id)) ?? targetCombo[0];
    setHintVialId(unpicked);
    setHintsRemaining((prev) => Math.max(0, prev - 1));
    playPowerUpSound();
  }, [brewFeedback, currentRecipe.validCombos, hintsRemaining, phase, selectedVialIds]);

  // Evaluate Brew in Cauldron
  const handleBrewPotion = useCallback(() => {
    if (
      phase !== 'PLAYING' ||
      brewFeedback !== null ||
      completedRef.current ||
      selectedVialIds.length < currentRecipe.requiredSlots
    ) {
      return;
    }

    const isMatch = currentRecipe.validCombos.some((valid) => {
      if (valid.length !== selectedVialIds.length) return false;
      if (currentRecipe.orderMatters) {
        return valid.every((id, idx) => selectedVialIds[idx] === id);
      }
      const setA = new Set(valid);
      return selectedVialIds.every((id) => setA.has(id));
    });

    const nextAttempted = statsRef.current.totalAttempted + 1;
    statsRef.current.totalAttempted = nextAttempted;
    setTotalAttempted(nextAttempted);

    const correctLabels = currentRecipe.validCombos[0].map(
      (id) => currentRecipe.vials.find((v) => v.id === id)?.label ?? id
    );

    if (isMatch) {
      const goldenNow = combo >= 3;
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      if (nextCombo > statsRef.current.maxCombo) {
        statsRef.current.maxCombo = nextCombo;
        setMaxCombo(nextCombo);
      }

      const pointsDelta = (goldenNow ? 100 : 50) + Math.min(30, nextCombo * 5);
      statsRef.current.score += pointsDelta;
      statsRef.current.potionsBrewed += 1;
      if (goldenNow) {
        statsRef.current.goldenBrews += 1;
        setGoldenBrews(statsRef.current.goldenBrews);
        setTimeLeftSec((t) => Math.min(120, t + 5));
      }

      setScore(statsRef.current.score);
      setPotionsBrewed(statsRef.current.potionsBrewed);
      playPotionBrew(goldenNow);

      setBrewFeedback({
        status: 'success',
        pointsDelta,
        isGolden: goldenNow,
        explanationTh: currentRecipe.explanationTh,
        correctLabels,
      });

      const reachedTarget = statsRef.current.potionsBrewed >= TARGET_POTIONS_WIN;
      pendingTimeoutRef.current = window.setTimeout(() => {
        pendingTimeoutRef.current = null;
        if (completedRef.current) return;
        if (reachedTarget) {
          finishShift(true);
          return;
        }
        setBrewFeedback(null);
        const nextIdx = recipeIndex + 1;
        let nextPool = recipes;
        if (nextIdx >= recipes.length) {
          nextPool = shuffleArray(recipes);
          setRecipes(nextPool);
        }
        const resolvedIdx = nextIdx % nextPool.length;
        setRecipeIndex(resolvedIdx);
        prepareRecipeVials(nextPool[resolvedIdx]);
      }, 950);
    } else {
      setCombo(0);
      playPotionFizzle();
      const nextHearts = Math.max(0, hearts - 1);
      setHearts(nextHearts);

      setBrewFeedback({
        status: 'dud',
        pointsDelta: 0,
        isGolden: false,
        explanationTh: currentRecipe.explanationTh,
        correctLabels,
      });

      pendingTimeoutRef.current = window.setTimeout(() => {
        pendingTimeoutRef.current = null;
        if (completedRef.current) return;
        if (nextHearts <= 0) {
          finishShift(false);
          return;
        }
        setBrewFeedback(null);
        const nextIdx = recipeIndex + 1;
        let nextPool = recipes;
        if (nextIdx >= recipes.length) {
          nextPool = shuffleArray(recipes);
          setRecipes(nextPool);
        }
        const resolvedIdx = nextIdx % nextPool.length;
        setRecipeIndex(resolvedIdx);
        prepareRecipeVials(nextPool[resolvedIdx]);
      }, 1500);
    }
  }, [
    brewFeedback,
    combo,
    currentRecipe,
    finishShift,
    hearts,
    phase,
    prepareRecipeVials,
    recipeIndex,
    recipes,
    selectedVialIds,
  ]);

  const handleTogglePause = useCallback(() => {
    if (phase === 'PLAYING') {
      pauseStartRef.current = Date.now();
      setPhase('PAUSED');
    } else if (phase === 'PAUSED') {
      if (pauseStartRef.current !== null) {
        pausedMsRef.current += Date.now() - pauseStartRef.current;
        pauseStartRef.current = null;
      }
      setPhase('PLAYING');
    }
  }, [phase]);

  // Keyboard shortcuts: 1-6 toggle vials, Enter brew, Backspace clear, P pause
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (phase === 'PLAYING') {
        if (e.key >= '1' && e.key <= '6') {
          const idx = Number(e.key) - 1;
          if (shuffledVials[idx]) handleToggleVial(shuffledVials[idx].id);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          handleBrewPotion();
        } else if (e.key === 'Backspace') {
          if (selectedVialIds.length > 0 && brewFeedback === null) {
            e.preventDefault();
            setSelectedVialIds((prev) => prev.slice(0, -1));
          }
        } else if (e.key.toLowerCase() === 'p') {
          handleTogglePause();
        }
      } else if (phase === 'PAUSED' && e.key.toLowerCase() === 'p') {
        handleTogglePause();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    brewFeedback,
    handleBrewPotion,
    handleTogglePause,
    handleToggleVial,
    phase,
    selectedVialIds.length,
    shuffledVials,
  ]);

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
            คะแนนปรุงยาสูงสุด: <span className="font-mono font-bold text-teal-700">{bestAlchemyScore}</span> แต้ม
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="relative h-52 w-full bg-slate-900 sm:h-64">
            {!bannerFailed && (
              <img
                src={ALCHEMY_FORGE_IMAGE_SRC}
                alt="ห้องปรุงยาแห่งนักปราชญ์"
                referrerPolicy="no-referrer"
                onError={() => setBannerFailed(true)}
                className="h-full w-full object-cover opacity-90"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-900/45 to-transparent" />
            <div className="absolute bottom-5 left-6 right-6 text-white">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-300">
                <FlaskConical className="h-4 w-4" />
                <span>โหมดปรุงสูตร 2D ใหม่ล่าสุด · ภารกิจปรุงน้ำยา 10 ขวดใน 90 วินาที</span>
              </div>
              <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
                ห้องปรุงยาแห่งนักปราชญ์ (Scholar&apos;s Alchemy Forge)
              </h1>
              <p className="mt-1.5 max-w-2xl text-xs text-slate-200 sm:text-sm">
                ช่วย {petName} หยิบขวดวัตถุดิบลงหม้อทองเหลืองให้ตรงตามสูตรคณิต วิทย์ และประโยคอังกฤษ! ปรุงถูกติดกัน 3 ขวด ปลดล็อกหม้อทองคำ ×2 พร้อมโบนัสเวลา +5 วิ
              </p>
            </div>
          </div>

          <div className="space-y-5 p-6">
            <div>
              <h2 className="text-sm font-bold text-slate-900">เลือกตำรับปรุงยาที่ต้องการฝึก</h2>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ALCHEMY_DECK_META.map((deck) => {
                  const selected = deckKey === deck.key;
                  return (
                    <button
                      key={deck.key}
                      type="button"
                      onClick={() => setDeckKey(deck.key)}
                      className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-colors ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70'
                          : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">{deck.titleTh}</span>
                        {selected && <Check className="h-4 w-4 shrink-0 text-teal-600" />}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600">{deck.subtitleTh}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3">
              <div className="flex items-start gap-2 text-xs text-slate-600">
                <Beaker className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                <span>
                  <strong className="text-slate-900">หยิบขวด (ปุ่ม 1–6):</strong> เลือกวัตถุดิบ 2 หรือ 3 ขวดลงหม้อแล้วกด Enter เพื่อปรุงยา
                </span>
              </div>
              <div className="flex items-start gap-2 text-xs text-slate-600">
                <Flame className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <span>
                  <strong className="text-slate-900">หม้อทองคำ ×2:</strong> ปรุงถูกติดกัน 3 ครั้ง ได้คะแนนคูณสองและบวกเวลา +5 วิ
                </span>
              </div>
              <div className="flex items-start gap-2 text-xs text-slate-600">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                <span>
                  <strong className="text-slate-900">ตะเกียงคำใบ้ (3 ครั้ง):</strong> ส่องไฟชี้วัตถุดิบที่ถูกต้อง 1 ขวดโดยไม่เสียคอมโบ
                </span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => startShift(deckKey)}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-700 whitespace-nowrap"
              >
                <FlaskConical className="h-4 w-4" />
                จุดเตาปรุงยา · เริ่มภารกิจ!
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  /* ==================== ROUND SUMMARY ==================== */
  if (phase === 'ROUND_SUMMARY' && finalResult) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center sm:p-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-50 text-teal-600">
            <Trophy className="h-9 w-9 text-amber-500" />
          </div>

          <div className="mt-3 flex items-center justify-center gap-1.5">
            {[1, 2, 3].map((n) => (
              <Star
                key={n}
                className={`h-6 w-6 ${
                  n <= finalResult.stars ? 'fill-amber-400 text-amber-500' : 'text-slate-200'
                }`}
              />
            ))}
          </div>

          <p className="mt-3 text-xs font-semibold text-teal-700">
            สรุปผลห้องปรุงยาแห่งนักปราชญ์ · {finalResult.deckTitleTh}
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-900">
            {finalResult.potionsBrewed >= TARGET_POTIONS_WIN
              ? 'ยอดเยี่ยม! พิชิตครบ 10 สูตรปรมาจารย์!'
              : `ปรุงน้ำยาสำเร็จ ${finalResult.potionsBrewed} ขวด!`}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            คะแนนรวม <span className="font-mono font-bold text-slate-900 tabular-nums">{finalResult.alchemyScore}</span> แต้ม · หม้อทองคำ ×2 จำนวน{' '}
            <span className="font-mono font-bold text-amber-600 tabular-nums">{finalResult.goldenBrews}</span> ครั้ง
          </p>

          <div className="mt-6 grid grid-cols-2 gap-4 border-y border-slate-200 py-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">ปรุงสำเร็จ</div>
              <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                {finalResult.potionsBrewed}/{finalResult.totalAttempted}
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
              <div className="text-xs text-slate-500">เวลาที่ใช้</div>
              <div className="mt-1 font-mono text-xl font-bold text-teal-700 tabular-nums">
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
              onClick={() => startShift(deckKey)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-teal-700 whitespace-nowrap"
            >
              <RotateCcw className="h-4 w-4" />
              ปรุงยารอบใหม่
            </button>
            <button
              type="button"
              onClick={() => setPhase('TITLE_MENU')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <FlaskConical className="h-4 w-4" />
              เปลี่ยนตำรับวิชา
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

  /* ==================== ACTIVE ALCHEMY LAB STAGE ==================== */
  const canBrew =
    selectedVialIds.length === currentRecipe.requiredSlots &&
    brewFeedback === null &&
    phase === 'PLAYING';

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Unobtrusive Top Lab HUD */}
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
              {phase === 'PAUSED' ? 'ปรุงต่อ (P)' : 'พัก (P)'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-semibold tabular-nums sm:gap-5">
            <div className="flex items-center gap-1.5 text-teal-300">
              <FlaskConical className="h-4 w-4" />
              <span>
                ปรุงแล้ว {potionsBrewed}/{TARGET_POTIONS_WIN} ขวด
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-amber-300">
              <Coins className="h-4 w-4" />
              <span>{score} แต้ม</span>
            </div>
            <div className="flex items-center gap-1.5 text-orange-300">
              <Flame className="h-4 w-4" />
              <span>คอมโบ x{combo}{isGoldenFever ? ' · ทองคำ ×2' : ''}</span>
            </div>
            <div className="flex items-center gap-1 text-rose-400">
              <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
              <span>
                {hearts}/{MAX_HEARTS}
              </span>
            </div>
            <div
              className={`flex items-center gap-1 font-mono ${
                timeLeftSec <= 15 ? 'text-rose-400' : 'text-sky-300'
              }`}
            >
              <Timer className="h-4 w-4" />
              <span>{timeLeftSec} วิ</span>
            </div>
          </div>
        </div>
      </div>

      {/* Center Cauldron & Order Scroll Stage */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-gradient-to-b from-[#0F2937] via-[#153A4B] to-[#1E293B] p-5 text-white">
        <div className="flex flex-col items-center gap-5 md:flex-row md:items-center md:justify-between">
          {/* Left: Current Order Scroll */}
          <div className="flex-1 space-y-2 text-center md:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-teal-300 md:justify-start">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <span>
                วิชา{currentRecipe.subjectTag} · {currentRecipe.orderTitleTh}
              </span>
              {currentRecipe.orderMatters && (
                <span className="text-amber-200">(เรียงลำดับ 1 → 2 → 3)</span>
              )}
            </div>
            <h2 className="text-xl font-bold leading-snug text-white sm:text-2xl">
              {currentRecipe.targetPromptTh}
            </h2>

            {/* Active Cauldron Recipe Slots */}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-2 md:justify-start">
              {Array.from({ length: currentRecipe.requiredSlots }).map((_, slotIdx) => {
                const vialId = selectedVialIds[slotIdx];
                const vial = vialId
                  ? currentRecipe.vials.find((v) => v.id === vialId) ?? null
                  : null;
                return (
                  <React.Fragment key={slotIdx}>
                    <button
                      type="button"
                      disabled={!vial || brewFeedback !== null}
                      onClick={() => vial && handleToggleVial(vial.id)}
                      className={`flex min-h-[46px] min-w-[116px] items-center justify-center gap-1.5 rounded-xl border-2 px-3.5 py-2 text-sm font-bold transition-colors ${
                        vial
                          ? 'border-amber-300 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
                          : 'border-dashed border-slate-500 bg-slate-900/50 text-slate-400'
                      }`}
                    >
                      {vial ? (
                        <>
                          <span>{vial.label}</span>
                          <X className="h-3.5 w-3.5 opacity-75" />
                        </>
                      ) : (
                        <span>
                          {currentRecipe.orderMatters ? `ช่องที่ ${slotIdx + 1}` : `วัตถุดิบ ${slotIdx + 1}`}
                        </span>
                      )}
                    </button>
                    {slotIdx < currentRecipe.requiredSlots - 1 && (
                      <span className="font-mono text-sm font-bold text-teal-300">
                        {currentRecipe.orderMatters ? '→' : '+'}
                      </span>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Right: Bubbling Brass Cauldron SVG */}
          <div className="flex shrink-0 flex-col items-center">
            <AlchemyCauldronSvg
              filledCount={selectedVialIds.length}
              requiredCount={currentRecipe.requiredSlots}
              isGolden={isGoldenFever}
              brewState={brewFeedback?.status ?? 'idle'}
            />
            <span className="mt-1 text-[11px] font-semibold text-teal-200/90">
              {isGoldenFever
                ? 'หม้อทองคำ Fever ×2 พร้อมเดือด!'
                : `ใส่แล้ว ${selectedVialIds.length}/${currentRecipe.requiredSlots} ขวด`}
            </span>
          </div>
        </div>

        {/* Action Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/10 pt-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={hintsRemaining <= 0 || brewFeedback !== null || phase !== 'PLAYING'}
              onClick={handleUseClue}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/15 px-3.5 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              <Lightbulb className="h-3.5 w-3.5" />
              ตะเกียงคำใบ้ ({hintsRemaining})
            </button>
            <button
              type="button"
              disabled={selectedVialIds.length === 0 || brewFeedback !== null}
              onClick={() => setSelectedVialIds([])}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-600 bg-slate-800/70 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
            >
              <Eraser className="h-3.5 w-3.5" />
              ล้างหม้อ (Backspace)
            </button>
          </div>

          <button
            type="button"
            disabled={!canBrew}
            onClick={handleBrewPotion}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-5 py-2 text-sm font-bold transition-colors whitespace-nowrap ${
              canBrew
                ? isGoldenFever
                  ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                  : 'bg-teal-400 text-slate-950 hover:bg-teal-300'
                : 'cursor-not-allowed bg-slate-800 text-slate-400'
            }`}
          >
            <FlaskConical className="h-4 w-4" />
            {canBrew ? 'ปรุงน้ำยาเลย! (Enter)' : `เลือกให้ครบ ${currentRecipe.requiredSlots} ขวด`}
          </button>
        </div>

        {/* Pause Overlay */}
        {phase === 'PAUSED' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-slate-950/85 p-6 text-center backdrop-blur-xs">
            <Pause className="h-10 w-10 text-teal-300" />
            <h3 className="mt-2 text-xl font-bold text-white">พักเตาปรุงยาชั่วคราว</h3>
            <p className="mt-1 text-xs text-slate-300">
              เวลาถูกหยุดไว้แล้ว กดปุ่มด้านล่างหรือกด P เพื่อปรุงต่อ
            </p>
            <button
              type="button"
              onClick={handleTogglePause}
              className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-500 px-5 py-2 text-sm font-bold text-slate-950 transition-colors hover:bg-teal-400 whitespace-nowrap"
            >
              <Play className="h-4 w-4" />
              ปรุงยาต่อ
            </button>
          </div>
        )}
      </div>

      {/* Workbench Ingredient Shelf (6 Glass Potion Vials) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
          <div className="text-xs font-bold text-slate-700">
            ชั้นวัตถุดิบปรุงยา (แตะเลือกหรือกดปุ่ม 1–6)
          </div>
          <span className="text-xs text-slate-500">
            แตะขวดเดิมซ้ำเพื่อหยิบออกจากหม้อได้ทันที
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {shuffledVials.map((vial, idx) => {
            const slotOrder = selectedVialIds.indexOf(vial.id);
            const isSelected = slotOrder !== -1;
            const isHinted = hintVialId === vial.id && !isSelected;
            const style = VIAL_STYLES[vial.tint];

            return (
              <button
                key={vial.id}
                type="button"
                disabled={brewFeedback !== null || phase !== 'PLAYING'}
                onClick={() => handleToggleVial(vial.id)}
                className={`relative flex min-h-[68px] items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition-all ${
                  isSelected
                    ? 'border-teal-600 bg-teal-50 text-teal-950 ring-2 ring-teal-500/20'
                    : isHinted
                    ? 'border-amber-500 bg-amber-50 text-amber-950 ring-2 ring-amber-400/30'
                    : `${style.border} ${style.bg} ${style.text}`
                }`}
              >
                {/* Mini SVG Glass Vial Icon */}
                <svg viewBox="0 0 28 36" className="h-8 w-6 shrink-0" aria-hidden="true">
                  <rect x="9" y="2" width="10" height="5" rx="1.5" fill="#92400E" />
                  <path
                    d="M 11 7 L 11 13 L 4 27 C 3 30, 5 33, 8 33 L 20 33 C 23 33, 25 30, 24 27 L 17 13 L 17 7 Z"
                    fill="#FFFFFF"
                    stroke="#334155"
                    strokeWidth="1.8"
                  />
                  <path
                    d="M 7 22 L 21 22 L 23 27 C 24 29.5, 22 32, 20 32 L 8 32 C 6 32, 4 29.5, 5 27 Z"
                    fill={style.liquid}
                    opacity="0.88"
                  />
                </svg>

                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-mono font-semibold text-slate-500">
                    ขวด #{idx + 1}
                    {isHinted && ' · คำใบ้'}
                  </div>
                  <div className="truncate text-sm font-bold leading-snug sm:text-base">
                    {vial.label}
                  </div>
                </div>

                {isSelected && (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-600 font-mono text-xs font-bold text-white">
                    {currentRecipe.orderMatters ? slotOrder + 1 : <Check className="h-3.5 w-3.5" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Instant Brew Result & Explanation Strip */}
        {brewFeedback && (
          <div
            className={`mt-4 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
              brewFeedback.status === 'success'
                ? 'border-emerald-200 bg-emerald-50/80 text-emerald-950'
                : 'border-rose-200 bg-rose-50/80 text-rose-950'
            }`}
          >
            <div className="font-bold">
              {brewFeedback.status === 'success'
                ? brewFeedback.isGolden
                  ? `หม้อทองคำ ×2 สำเร็จ! รับ +${brewFeedback.pointsDelta} แต้ม และโบนัสเวลา +5 วิ!`
                  : `ปรุงน้ำยาสำเร็จ! รับ +${brewFeedback.pointsDelta} แต้ม`
                : `สูตรยังไม่ลงตัว! สูตรที่ถูกต้องคือ: ${brewFeedback.correctLabels.join(
                    currentRecipe.orderMatters ? ' → ' : ' + '
                  )}`}
            </div>
            <p className="mt-0.5 text-slate-700">{brewFeedback.explanationTh}</p>
          </div>
        )}
      </div>
    </div>
  );
};
