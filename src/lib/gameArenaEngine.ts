import { GradeLevel, SubjectKey } from '../types/exam';
import { getBangkokDateKey } from './dateUtils';
import { authHeaders } from './sessionToken';
import {
  reconcileBreakdownToGranted,
  resolveWalletSync,
} from './gameRewardBalance';
import {
  EXPANDED_ENGLISH_MATCH_PAIRS,
  EXPANDED_MATH_MATCH_PAIRS,
  EXPANDED_SCIENCE_MIX_MATCH_PAIRS,
} from './matchDecksExpanded';

export type PetAccessoryId =
  | 'scholar_cap'
  | 'science_goggles'
  | 'hero_cape'
  | 'onet_crown'
  | 'lucky_star'
  | 'headset_pro';

export type PowerUpKey = 'fiftyFifty' | 'heartTimeBoost' | 'hintRadar';

export type MatchDeckId = 'english_onet' | 'math_formulas' | 'science_facts';

export interface MatchPairCard {
  id: string;
  leftText: string;
  rightText: string;
  categoryTag: string;
}

export interface MatchDeckConfig {
  id: MatchDeckId;
  titleTh: string;
  subtitleTh: string;
  badgeColorClass: string;
  pairs: MatchPairCard[];
}

export interface PetEvolutionInfo {
  stage: 1 | 2 | 3;
  titleTh: string;
  perkTh: string;
  imageSrc: string;
  minLevel: number;
  nextStageLevel: number | null;
}

export interface ChestRewardResult {
  id: string;
  rarity: 'common' | 'rare' | 'epic';
  titleTh: string;
  detailTh: string;
  coinsAwarded: number;
  xpAwarded: number;
  powerUpAwarded?: Partial<Record<PowerUpKey, number>>;
  accessoryAwarded?: PetAccessoryId;
  xpBoostAdded?: number;
}

export interface ArenaBossConfig {
  id: string;
  nameTh: string;
  titleTh: string;
  subtitleTh: string;
  subject: SubjectKey | 'all';
  subjects?: SubjectKey[];
  sourceTag?: string;
  gradeLevel?: GradeLevel | 'all';
  maxHp: number;
  questionCount: number;
  rewardCoins: number;
  rewardXp: number;
  accentHex: string;
  badgeColorClass: string;
  imageSrc?: string;
  emblemType: 'owl' | 'dragon' | 'octopus' | 'thai' | 'english' | 'grand';
  tauntIntro: string;
  tauntVictory: string;
}

export interface PetAccessoryItem {
  id: PetAccessoryId;
  nameTh: string;
  descriptionTh: string;
  costCoins: number;
  visualTag: string;
}

export interface DailyQuestItem {
  id: string;
  titleTh: string;
  target: number;
  progress: number;
  rewardCoins: number;
  rewardXp: number;
  claimed: boolean;
}

export interface GameArenaProfile {
  xp: number;
  coins: number;
  petName: string;
  petMood: 'happy' | 'excited' | 'cheering' | 'proud';
  petAffection: number;
  petXpBoostRuns: number;
  equippedAccessory: PetAccessoryId | null;
  ownedAccessories: PetAccessoryId[];
  powerUps: Record<PowerUpKey, number>;
  bossDefeats: Record<string, number>;
  bossStars: Record<string, 1 | 2 | 3>;
  totalArenaCorrect: number;
  totalArenaAnswered: number;
  bestCombo: number;
  bestBlitzScore: number;
  bestTowerFloor: number;
  bestMatchScore: number;
  bestBombScore: number;
  bestCastleWave: number;
  bestMazeFloor: number;
  bestAirshipScore: number;
  bestAlchemyScore: number;
  bestIslandScore: number;
  bestStarlightScore: number;
  bestChronoScore: number;
  bestReefScore: number;
  bestVolcanoScore: number;
  bestCloudScore: number;
  lastDailyChestDate: string | null;
  dailyChestOpensToday: number;
  chestsOpened: number;
  dailyQuestDate: string;
  dailyQuests: DailyQuestItem[];
  unlockedBadges: string[];
  updatedAt: string;
}

export interface ArenaBadgeDef {
  id: string;
  titleTh: string;
  descTh: string;
  conditionCheck: (profile: GameArenaProfile) => boolean;
}

export const PET_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/arena_pet_companion_1797720608265.jpg';
export const PET_KNIGHT_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/pet_scholar_knight_1797745727958.jpg';
export const PET_SAGE_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/pet_grand_sage_1797745726978.jpg';
export const TOWER_FORTRESS_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/arena_tower_fortress_1797745724896.jpg';
export const TREASURE_CHEST_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/arena_treasure_chest_1797745726672.jpg';
export const BOMB_DEFUSAL_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/bomb_defusal_arena_1797748067509.jpg';
export const CASTLE_DEFENSE_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/castle_defense_arena_1797776162010.jpg';
export const MAZE_ESCAPE_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/scholar_maze_arena_1797830389768.jpg';
export const AIRSHIP_RACE_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/sky_airship_race_arena_1797847623351.jpg';
export const ALCHEMY_FORGE_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/alchemy_forge_arena_1797849455135.jpg';
export const TREASURE_ISLAND_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/treasure_island_expedition_1797849877787.jpg';
export const STARLIGHT_SHIELD_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/starlight_observatory_arena_1797899745859.jpg';
export const CHRONO_EXPRESS_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/chrono_express_arena_1798029004928.jpg';
export const DEEP_SEA_REEF_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/abyssal_reef_arena_1798066873371.jpg';
export const VOLCANO_ESCAPE_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/volcano_escape_arena_1798179571330.jpg';
export const CLOUD_GLIDER_IMAGE_SRC = 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/cloud_glider_arena_1798189854637.jpg';

export const PET_EVOLUTIONS: PetEvolutionInfo[] = [
  {
    stage: 1,
    titleTh: 'ร่างที่ 1 · ลูกแมวนักเรียน',
    perkTh: 'พร้อมลุยติวข้อสอบและสะสมคอมโบ',
    imageSrc: PET_IMAGE_SRC,
    minLevel: 1,
    nextStageLevel: 3,
  },
  {
    stage: 2,
    titleTh: 'ร่างที่ 2 · อัศวินเหมียวนักปราชญ์',
    perkTh: 'ปลดล็อกที่ Lv.3 · รับโบนัส +5 เหรียญเมื่อชนะบอสหรือขึ้นชั้นหอคอย',
    imageSrc: PET_KNIGHT_IMAGE_SRC,
    minLevel: 3,
    nextStageLevel: 6,
  },
  {
    stage: 3,
    titleTh: 'ร่างที่ 3 · มหาปราชญ์เหมียวเจ้าปัญญา',
    perkTh: 'ปลดล็อกที่ Lv.6 · รับโบนัส +12 เหรียญและ +10% XP ทุกรอบเกม',
    imageSrc: PET_SAGE_IMAGE_SRC,
    minLevel: 6,
    nextStageLevel: null,
  },
];

export const ARENA_BOSSES: ArenaBossConfig[] = [
  {
    id: 'boss-onet-guardian',
    nameTh: 'มหาปราชญ์ฮูกศิลา O-NET ป.6',
    titleTh: 'ผู้พิทักษ์ 4 วิชา O-NET (400 ข้อ)',
    subtitleTh: 'คณิต · ไทย · วิทย์ · อังกฤษ ตามผัง สทศ.',
    subject: 'all',
    subjects: ['math', 'thai', 'science', 'english'],
    sourceTag: 'ONET_P6_BLUEPRINT_80',
    gradeLevel: 'P6',
    maxHp: 120,
    questionCount: 12,
    rewardCoins: 140,
    rewardXp: 180,
    accentHex: '#D97706',
    badgeColorClass: 'text-amber-700',
    imageSrc: 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/arena_boss_onet_1797720606114.jpg',
    emblemType: 'owl',
    tauntIntro: 'มาวัดฝีมือ O-NET ป.6 ครบ 4 วิชากับข้ากันเถอะ!',
    tauntVictory: 'ยอดเยี่ยมมาก! เจ้าพิชิตคลัง O-NET ป.6 ได้อย่างสง่างาม!',
  },
  {
    id: 'boss-math-dragon',
    nameTh: 'มังกรจักรกลคณิตศาสตร์',
    titleTh: 'จ้าวแห่งตัวเลขและเรขาคณิต',
    subtitleTh: 'เศษส่วน · ร้อยละ · ห.ร.ม./ค.ร.น. · พื้นที่',
    subject: 'math',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#0284C7',
    badgeColorClass: 'text-sky-700',
    imageSrc: 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/arena_boss_math_1797720606463.jpg',
    emblemType: 'dragon',
    tauntIntro: 'เตรียมลับสมองคิดเลขไวให้พร้อม ฟันเฟืองของข้าไม่เคยพลาด!',
    tauntVictory: 'พลังคณิตศาสตร์ของเจ้าแม่นยำกว่าฟันเฟืองของข้าเสียอีก!',
  },
  {
    id: 'boss-science-octopus',
    nameTh: 'หมึกน้อยนักแปรธาตุวิทย์',
    titleTh: 'เจ้าแห่งห้องทดลองและระบบนิเวศ',
    subtitleTh: 'วงจรไฟฟ้า · การแยกสาร · ดาราศาสตร์ · สารอาหาร',
    subject: 'science',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#059669',
    badgeColorClass: 'text-emerald-700',
    imageSrc: 'https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/arena_boss_science_1797720606060.jpg',
    emblemType: 'octopus',
    tauntIntro: 'ระวังน้ำยาวิทยาศาสตร์สูตรลับของข้าให้ดีนะนักสำรวจน้อย!',
    tauntVictory: 'สมองนักวิทย์ตัวจริง! เจ้าไขปริศนาห้องทดลองได้ครบทุกข้อ!',
  },
  {
    id: 'boss-thai-knight',
    nameTh: 'อัศวินอักษรศิลป์ภาษาไทย',
    titleTh: 'ผู้รักษาสำนวนและวรรณคดีไทย',
    subtitleTh: 'หลักภาษา · สำนวนสุภาษิต · อ่านจับใจความ · กาพย์กลอน',
    subject: 'thai',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#B45309',
    badgeColorClass: 'text-amber-800',
    emblemType: 'thai',
    tauntIntro: 'ภาษาไทยงดงามแต่มีกับดักซ่อนอยู่ เจ้าจะผ่านด่านข้าได้ไหม?',
    tauntVictory: 'อ่านแตก ฉะฉาน แม่นหลักภาษา ข้าขอคารวะ!',
  },
  {
    id: 'boss-english-captain',
    nameTh: 'กัปตันนักเดินทางภาษาอังกฤษ',
    titleTh: 'จ้าวแห่งบทสนทนาและ Grammar',
    subtitleTh: 'Everyday Dialogue · Vocabulary · Grammar · Reading',
    subject: 'english',
    maxHp: 100,
    questionCount: 10,
    rewardCoins: 100,
    rewardXp: 130,
    accentHex: '#4F46E5',
    badgeColorClass: 'text-indigo-700',
    emblemType: 'english',
    tauntIntro: 'Ready for takeoff? Let us see how sharp your English is!',
    tauntVictory: 'Brilliant work! You flew past every single English challenge!',
  },
  {
    id: 'boss-m1-grand',
    nameTh: 'จอมเวทหอคอยสอบเข้า ม.1',
    titleTh: 'บอสใหญ่รวมทุกวิชา (6 วิชาเต็ม)',
    subtitleTh: 'คณิต · วิทย์ · อังกฤษ · ไทย · สังคม · ความถนัด',
    subject: 'all',
    maxHp: 150,
    questionCount: 15,
    rewardCoins: 180,
    rewardXp: 240,
    accentHex: '#7C3AED',
    badgeColorClass: 'text-violet-700',
    emblemType: 'grand',
    tauntIntro: 'ด่านทดสอบสูงสุดก่อนเข้าห้องเรียน ม.1 พร้อมรับคำท้าหรือยัง?',
    tauntVictory: 'เจ้าคือผู้กล้าตัวจริง พร้อมลุยสนามสอบเข้า ม.1 แล้ว!',
  },
];

export const MATCH_DECKS: MatchDeckConfig[] = [
  {
    id: 'english_onet',
    titleTh: 'คำศัพท์อังกฤษ O-NET ป.6',
    subtitleTh: `จับคู่คำศัพท์อังกฤษออกสอบบ่อยกับความหมายภาษาไทย (${EXPANDED_ENGLISH_MATCH_PAIRS.length} คู่ไม่ซ้ำ)`,
    badgeColorClass: 'text-indigo-700',
    pairs: EXPANDED_ENGLISH_MATCH_PAIRS,
  },
  {
    id: 'math_formulas',
    titleTh: 'สูตรคณิตและคิดเลขเร็ว O-NET ป.6 & ม.1',
    subtitleTh: `จับคู่สูตรเรขาคณิต ร้อยละ สมบัติจำนวน และคิดเลขเร็ว (${EXPANDED_MATH_MATCH_PAIRS.length} คู่ไม่ซ้ำ)`,
    badgeColorClass: 'text-sky-700',
    pairs: EXPANDED_MATH_MATCH_PAIRS,
  },
  {
    id: 'science_facts',
    titleTh: 'คลังหลักการวิทย์ · ไทย · สังคม',
    subtitleTh: `จับคู่หลักวิทยาศาสตร์ สำนวนไทย และความรู้สังคมศึกษา (${EXPANDED_SCIENCE_MIX_MATCH_PAIRS.length} คู่ไม่ซ้ำ)`,
    badgeColorClass: 'text-emerald-700',
    pairs: EXPANDED_SCIENCE_MIX_MATCH_PAIRS,
  },
];

export const PET_ACCESSORIES: PetAccessoryItem[] = [
  {
    id: 'scholar_cap',
    nameTh: 'หมวกบัณฑิตน้อย',
    descriptionTh: 'หมวกสี่เหลี่ยมพู่ทองสำหรับน้องเหมียวนักปราชญ์',
    costCoins: 80,
    visualTag: 'หมวกบัณฑิต',
  },
  {
    id: 'science_goggles',
    nameTh: 'แว่นตานักทดลอง',
    descriptionTh: 'แว่นทองเหลืองส่องสูตรคณิตและห้องแล็บวิทย์',
    costCoins: 120,
    visualTag: 'แว่นนักวิทย์',
  },
  {
    id: 'hero_cape',
    nameTh: 'ผ้าคลุมผู้กล้าสีคราม',
    descriptionTh: 'ผ้าคลุมพิชิตบอส สพฐ. เพิ่มราศีแชมป์',
    costCoins: 160,
    visualTag: 'ผ้าคลุมผู้กล้า',
  },
  {
    id: 'headset_pro',
    nameTh: 'หูฟังโปรนักฟังอังกฤษ',
    descriptionTh: 'หูฟังสำหรับฝึกฟังและโต้ตอบบทสนทนาภาษาอังกฤษ',
    costCoins: 180,
    visualTag: 'หูฟังโปร',
  },
  {
    id: 'lucky_star',
    nameTh: 'เข็มกลัดดาวนำโชค',
    descriptionTh: 'ตราดาวทองคำสำหรับสายคอมโบแม่นยำต่อเนื่อง',
    costCoins: 220,
    visualTag: 'ดาวนำโชค',
  },
  {
    id: 'onet_crown',
    nameTh: 'มงกุฎแชมป์ O-NET ป.6',
    descriptionTh: 'มงกุฎเกียรติยศสูงสุดของผู้พิชิตคลังข้อสอบ O-NET',
    costCoins: 300,
    visualTag: 'มงกุฎ O-NET',
  },
];

export const POWER_UP_SHOP: Array<{
  key: PowerUpKey;
  nameTh: string;
  shortDescTh: string;
  costCoins: number;
}> = [
  {
    key: 'fiftyFifty',
    nameTh: 'ตัดช้อยส์ 50:50',
    shortDescTh: 'ตัดตัวเลือกที่ผิดออก 2 ข้อทันที (เหลือ 2 ตัวเลือก)',
    costCoins: 35,
  },
  {
    key: 'heartTimeBoost',
    nameTh: 'หัวใจ +1 / เวลา +15 วิ',
    shortDescTh: 'ฟื้นหัวใจในโหมดบอสและหอคอย หรือบวกเวลา 15 วิใน Speed Blitz',
    costCoins: 40,
  },
  {
    key: 'hintRadar',
    nameTh: 'เรดาร์เปิดคำใบ้ฟรี',
    shortDescTh: 'เปิดคำใบ้วิธีคิดของข้อสอบทันทีโดยไม่เสียคอมโบ',
    costCoins: 25,
  },
];

export const ARENA_BADGES: ArenaBadgeDef[] = [
  {
    id: 'first-blood',
    titleTh: 'นักรบหน้าใหม่',
    descTh: 'ตอบถูกในลานเกมครบ 5 ข้อ',
    conditionCheck: (p) => p.totalArenaCorrect >= 5,
  },
  {
    id: 'combo-master',
    titleTh: 'เจ้าแห่งคอมโบ x5',
    descTh: 'ทำคอมโบตอบถูกติดกัน 5 ข้อขึ้นไป',
    conditionCheck: (p) => p.bestCombo >= 5,
  },
  {
    id: 'boss-slayer',
    titleTh: 'ผู้พิชิตบอสคนแรก',
    descTh: 'เอาชนะบอสในลานประลองอย่างน้อย 1 ตัว',
    conditionCheck: (p) => Object.values(p.bossDefeats).reduce((a, b) => a + b, 0) >= 1,
  },
  {
    id: 'onet-champion',
    titleTh: 'แชมป์พิชิต O-NET ป.6',
    descTh: 'เอาชนะบอสมหาปราชญ์ฮูกศิลา O-NET ป.6',
    conditionCheck: (p) => (p.bossDefeats['boss-onet-guardian'] ?? 0) >= 1,
  },
  {
    id: 'speed-runner',
    titleTh: 'สายฟ้า 60 วินาที',
    descTh: 'ทำคะแนน Speed Blitz ได้ตั้งแต่ 8 ข้อขึ้นไปใน 1 รอบ',
    conditionCheck: (p) => p.bestBlitzScore >= 8,
  },
  {
    id: 'tower-climber',
    titleTh: 'นักปีนหอคอยชั้น 5',
    descTh: 'พิชิตหอคอยนักปราชญ์ไปถึงชั้น 5 ขึ้นไป',
    conditionCheck: (p) => p.bestTowerFloor >= 5,
  },
  {
    id: 'tower-legend',
    titleTh: 'ตำนานหอคอยชั้น 10',
    descTh: 'พิชิตหอคอยนักปราชญ์ไปถึงชั้น 10 ขึ้นไป',
    conditionCheck: (p) => p.bestTowerFloor >= 10,
  },
  {
    id: 'match-blitz-pro',
    titleTh: 'ปรมาจารย์จับคู่ศัพท์ & สูตร',
    descTh: 'ทำคะแนนจับคู่คำศัพท์/สูตรออกสอบได้ 180 คะแนนขึ้นไป',
    conditionCheck: (p) => p.bestMatchScore >= 180,
  },
  {
    id: 'bomb-defuser',
    titleTh: 'เซียนจับผิดข้อลวง O-NET',
    descTh: 'แยกข้อลวง ถูก-ผิด O-NET/ม.1 สำเร็จตั้งแต่ 8 ข้อขึ้นไปใน 1 รอบ',
    conditionCheck: (p) => p.bestBombScore >= 8,
  },
  {
    id: 'castle-defender',
    titleTh: 'ขุนพลพิทักษ์ป้อมความรู้',
    descTh: 'ป้องกันป้อมปราการความรู้ผ่านอย่างน้อย 3 คลื่นใน 1 รอบ',
    conditionCheck: (p) => p.bestCastleWave >= 3,
  },
  {
    id: 'maze-explorer',
    titleTh: 'นักสำรวจเขาวงกตมหาปราชญ์',
    descTh: 'ผ่านเขาวงกตมหาปราชญ์ถึงชั้นที่ 3 ขึ้นไป',
    conditionCheck: (p) => p.bestMazeFloor >= 3,
  },
  {
    id: 'sky-racer',
    titleTh: 'กัปตันเรือเหาะเจ้าเวหา',
    descTh: 'ทำคะแนนโหมดเรือเหาะพิชิตฟ้าตั้งแต่ 600 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestAirshipScore >= 600,
  },
  {
    id: 'alchemy-master',
    titleTh: 'นักปรุงยาอัจฉริยะ',
    descTh: 'ทำคะแนนห้องปรุงยานักปราชญ์ตั้งแต่ 400 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestAlchemyScore >= 400,
  },
  {
    id: 'island-legend',
    titleTh: 'นักล่าขุมทรัพย์เกาะความรู้',
    descTh: 'ทำคะแนนโหมดเกาะมหาสมบัติความรู้ตั้งแต่ 500 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestIslandScore >= 500,
  },
  {
    id: 'starlight-commander',
    titleTh: 'ผู้บัญชาการหอดูดาวพิทักษ์จักรวาล',
    descTh: 'ทำคะแนนโหมดหอดูดาวพิทักษ์จักรวาลตั้งแต่ 500 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestStarlightScore >= 500,
  },
  {
    id: 'chrono-conductor',
    titleTh: 'นายสถานีรถไฟด่วนกาลเวลา',
    descTh: 'ทำคะแนนโหมดรถไฟด่วนกาลเวลา ม.1 ตั้งแต่ 600 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestChronoScore >= 600,
  },
  {
    id: 'abyssal-explorer',
    titleTh: 'กัปตันเรือดำน้ำใต้สมุทรความรู้',
    descTh: 'ทำคะแนนโหมดเรือดำน้ำใต้สมุทรความรู้ตั้งแต่ 700 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestReefScore >= 700,
  },
  {
    id: 'volcano-conqueror',
    titleTh: 'ผู้พิชิตปล่องภูเขาไฟความรู้',
    descTh: 'ทำคะแนนโหมดฝ่าภูเขาไฟลาวาความรู้ตั้งแต่ 800 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestVolcanoScore >= 800,
  },
  {
    id: 'cloud-glider-ace',
    titleTh: 'จ้าวเวหาเมืองเมฆาสายฟ้า',
    descTh: 'ทำคะแนนโหมดเมืองเมฆาพิทักษ์สายฟ้าตั้งแต่ 800 แต้มขึ้นไป',
    conditionCheck: (p) => p.bestCloudScore >= 800,
  },
  {
    id: 'arena-all-rounder',
    titleTh: 'ยอดฝีมือรอบด้าน 4 โหมดลานเกม',
    descTh: 'มีสถิติการเล่นอย่างน้อย 4 โหมดในลานเกมติวสอบเข้า ม.1 & O-NET ป.6',
    conditionCheck: (p) => {
      let played = 0;
      if (Object.values(p.bossDefeats).some((v) => v > 0)) played += 1;
      if (p.bestTowerFloor > 0) played += 1;
      if (p.bestMatchScore > 0) played += 1;
      if (p.bestBombScore > 0) played += 1;
      if (p.bestBlitzScore > 0) played += 1;
      if (p.bestCastleWave > 0) played += 1;
      if (p.bestMazeFloor > 0) played += 1;
      if (p.bestAirshipScore > 0) played += 1;
      if (p.bestAlchemyScore > 0) played += 1;
      if (p.bestIslandScore > 0) played += 1;
      if (p.bestStarlightScore > 0) played += 1;
      if (p.bestChronoScore > 0) played += 1;
      if (p.bestReefScore > 0) played += 1;
      if (p.bestVolcanoScore > 0) played += 1;
      if (p.bestCloudScore > 0) played += 1;
      return played >= 4;
    },
  },
];

function buildFreshDailyQuests(): DailyQuestItem[] {
  return [
    {
      id: 'dq-correct-5',
      titleTh: 'ตอบถูกในลานเกมติวสอบครบ 5 ข้อ',
      target: 5,
      progress: 0,
      rewardCoins: 60,
      rewardXp: 70,
      claimed: false,
    },
    {
      id: 'dq-combo-3',
      titleTh: 'ทำคอมโบตอบถูกติดกัน 3 ข้อ',
      target: 3,
      progress: 0,
      rewardCoins: 80,
      rewardXp: 90,
      claimed: false,
    },
    {
      id: 'dq-finish-run',
      titleTh: 'เล่นโหมดติวสอบใดก็ได้จนจบ 1 รอบ (บอส / หอคอย / จับคู่ / ข้อลวง / Speed Blitz)',
      target: 1,
      progress: 0,
      rewardCoins: 110,
      rewardXp: 120,
      claimed: false,
    },
  ];
}

export function getLevelInfo(xp: number): {
  level: number;
  titleTh: string;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
} {
  const safeXp = Number.isFinite(xp) ? Math.max(0, Math.floor(xp)) : 0;
  const level = Math.floor(safeXp / 150) + 1;
  const currentLevelXp = safeXp % 150;
  const nextLevelXp = 150;
  const titles = [
    'นักเรียนนักผจญภัย',
    'ผู้กล้าฝึกหัด',
    'นักสู้คลังโจทย์',
    'อัศวินสายฟ้า',
    'ปราชญ์น้อย ป.6',
    'ยอดฝีมือ O-NET',
    'ผู้พิชิตห้องเรียนพิเศษ',
    'ปรมาจารย์สอบเข้า ม.1',
  ];
  const titleTh = titles[Math.min(titles.length - 1, level - 1)];
  return {
    level,
    titleTh,
    currentLevelXp,
    nextLevelXp,
    progressPct: Math.min(100, Math.round((currentLevelXp / nextLevelXp) * 100)),
  };
}

export function getPetEvolution(xp: number): PetEvolutionInfo {
  const { level } = getLevelInfo(xp);
  if (level >= 6) return PET_EVOLUTIONS[2];
  if (level >= 3) return PET_EVOLUTIONS[1];
  return PET_EVOLUTIONS[0];
}

function getStorageKey(userId: string): string {
  return `smart_m1_game_arena_profile_v1_${userId || 'guest'}`;
}

export function createInitialArenaProfile(): GameArenaProfile {
  return {
    xp: 0,
    coins: 90,
    petName: 'น้องส้มนักปราชญ์',
    petMood: 'happy',
    petAffection: 40,
    petXpBoostRuns: 0,
    equippedAccessory: null,
    ownedAccessories: [],
    powerUps: {
      fiftyFifty: 2,
      heartTimeBoost: 2,
      hintRadar: 3,
    },
    bossDefeats: {},
    bossStars: {},
    totalArenaCorrect: 0,
    totalArenaAnswered: 0,
    bestCombo: 0,
    bestBlitzScore: 0,
    bestTowerFloor: 0,
    bestMatchScore: 0,
    bestBombScore: 0,
    bestCastleWave: 0,
    bestMazeFloor: 0,
    bestAirshipScore: 0,
    bestAlchemyScore: 0,
    bestIslandScore: 0,
    bestStarlightScore: 0,
    bestChronoScore: 0,
    bestReefScore: 0,
    bestVolcanoScore: 0,
    bestCloudScore: 0,
    lastDailyChestDate: null,
    dailyChestOpensToday: 0,
    chestsOpened: 0,
    dailyQuestDate: getBangkokDateKey(),
    dailyQuests: buildFreshDailyQuests(),
    unlockedBadges: [],
    updatedAt: new Date().toISOString(),
  };
}

function safeCount(value: unknown, fallback = 0, max = 10_000_000): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(max, Math.floor(value)))
    : fallback;
}

const VALID_ACCESSORY_IDS = new Set<string>(PET_ACCESSORIES.map((a) => a.id));
const VALID_BADGE_IDS = new Set<string>(ARENA_BADGES.map((b) => b.id));

function sanitizeDailyQuests(raw: unknown): DailyQuestItem[] {
  if (!Array.isArray(raw)) return buildFreshDailyQuests();
  const fresh = buildFreshDailyQuests();
  return fresh.map((def) => {
    const found = raw.find(
      (q): q is DailyQuestItem =>
        Boolean(q) && typeof q === 'object' && (q as DailyQuestItem).id === def.id
    );
    if (!found) return def;
    return {
      ...def,
      progress: Math.min(def.target, safeCount(found.progress, 0, def.target)),
      claimed: found.claimed === true,
    };
  });
}

export function loadArenaProfile(userId: string): GameArenaProfile {
  const today = getBangkokDateKey();
  if (typeof window === 'undefined') return createInitialArenaProfile();
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return createInitialArenaProfile();
    const parsed = JSON.parse(raw) as Partial<GameArenaProfile>;
    const base = createInitialArenaProfile();
    const parsedChestDate = typeof parsed.lastDailyChestDate === 'string' ? parsed.lastDailyChestDate : null;
    const resolvedDailyOpens =
      parsedChestDate === today
        ? typeof parsed.dailyChestOpensToday === 'number'
          ? Math.max(1, Math.min(MAX_DAILY_CHEST_OPENS, Math.floor(parsed.dailyChestOpensToday)))
          : 1
        : 0;
    const merged: GameArenaProfile = {
      ...base,
      ...parsed,
      xp: safeCount(parsed.xp, base.xp),
      coins: safeCount(parsed.coins, base.coins),
      petName:
        typeof parsed.petName === 'string' && parsed.petName.trim()
          ? parsed.petName.trim().slice(0, 24)
          : base.petName,
      totalArenaCorrect: safeCount(parsed.totalArenaCorrect),
      totalArenaAnswered: Math.max(
        safeCount(parsed.totalArenaCorrect),
        safeCount(parsed.totalArenaAnswered)
      ),
      bestCombo: safeCount(parsed.bestCombo, 0, 100000),
      petAffection: typeof parsed.petAffection === 'number' ? Math.max(0, Math.min(100, parsed.petAffection)) : base.petAffection,
      petXpBoostRuns: safeCount(parsed.petXpBoostRuns, 0, 5),
      bestTowerFloor: typeof parsed.bestTowerFloor === 'number' ? Math.max(0, parsed.bestTowerFloor) : 0,
      bestMatchScore: typeof parsed.bestMatchScore === 'number' ? Math.max(0, parsed.bestMatchScore) : 0,
      bestBombScore: typeof parsed.bestBombScore === 'number' ? Math.max(0, parsed.bestBombScore) : 0,
      bestCastleWave: typeof parsed.bestCastleWave === 'number' ? Math.max(0, parsed.bestCastleWave) : 0,
      bestMazeFloor: typeof parsed.bestMazeFloor === 'number' ? Math.max(0, parsed.bestMazeFloor) : 0,
      bestAirshipScore:
        typeof parsed.bestAirshipScore === 'number' ? Math.max(0, parsed.bestAirshipScore) : 0,
      bestAlchemyScore:
        typeof parsed.bestAlchemyScore === 'number' ? Math.max(0, parsed.bestAlchemyScore) : 0,
      bestIslandScore:
        typeof parsed.bestIslandScore === 'number' ? Math.max(0, parsed.bestIslandScore) : 0,
      bestStarlightScore:
        typeof parsed.bestStarlightScore === 'number' ? Math.max(0, parsed.bestStarlightScore) : 0,
      bestChronoScore:
        typeof parsed.bestChronoScore === 'number' ? Math.max(0, parsed.bestChronoScore) : 0,
      bestReefScore:
        typeof parsed.bestReefScore === 'number' ? Math.max(0, parsed.bestReefScore) : 0,
      bestVolcanoScore:
        typeof parsed.bestVolcanoScore === 'number' ? Math.max(0, parsed.bestVolcanoScore) : 0,
      bestCloudScore:
        typeof parsed.bestCloudScore === 'number' ? Math.max(0, parsed.bestCloudScore) : 0,
      chestsOpened: typeof parsed.chestsOpened === 'number' ? Math.max(0, parsed.chestsOpened) : 0,
      lastDailyChestDate: parsedChestDate,
      dailyChestOpensToday: resolvedDailyOpens,
      powerUps: {
        fiftyFifty: safeCount(parsed.powerUps?.fiftyFifty, base.powerUps.fiftyFifty, 999),
        heartTimeBoost: safeCount(parsed.powerUps?.heartTimeBoost, base.powerUps.heartTimeBoost, 999),
        hintRadar: safeCount(parsed.powerUps?.hintRadar, base.powerUps.hintRadar, 999),
      },
      bossDefeats: Object.fromEntries(
        Object.entries(parsed.bossDefeats ?? {})
          .filter(([k]) => ARENA_BOSSES.some((b) => b.id === k))
          .map(([k, v]) => [k, safeCount(v, 0, 100000)])
      ),
      bossStars: Object.fromEntries(
        Object.entries(parsed.bossStars ?? {})
          .filter(([k, v]) => ARENA_BOSSES.some((b) => b.id === k) && [1, 2, 3].includes(v as number))
          .map(([k, v]) => [k, v as 1 | 2 | 3])
      ),
      ownedAccessories: Array.isArray(parsed.ownedAccessories)
        ? (Array.from(new Set(parsed.ownedAccessories.filter((id) => VALID_ACCESSORY_IDS.has(id)))) as PetAccessoryId[])
        : [],
      equippedAccessory:
        parsed.equippedAccessory && VALID_ACCESSORY_IDS.has(parsed.equippedAccessory)
          ? parsed.equippedAccessory
          : null,
      unlockedBadges: Array.isArray(parsed.unlockedBadges)
        ? Array.from(new Set(parsed.unlockedBadges.filter((id) => VALID_BADGE_IDS.has(id))))
        : [],
      dailyQuestDate: today,
      dailyQuests:
        parsed.dailyQuestDate === today ? sanitizeDailyQuests(parsed.dailyQuests) : buildFreshDailyQuests(),
    };
    return syncBadges(merged);
  } catch {
    return createInitialArenaProfile();
  }
}

export function saveArenaProfile(userId: string, profile: GameArenaProfile): GameArenaProfile {
  const synced = syncBadges({
    ...profile,
    updatedAt: new Date().toISOString(),
  });
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getStorageKey(userId), JSON.stringify(synced));
    } catch {
      // ignore storage quota
    }
  }
  scheduleArenaProfilePush(synced);
  return synced;
}

/* ===== Turso sync: arena profile survives app updates and devices ===== */

let arenaPushTimer: number | null = null;
let arenaPushPending: GameArenaProfile | null = null;
let arenaPushChain: Promise<void> = Promise.resolve();

function arenaApi(path: string, init?: RequestInit): Promise<Response> {
  return fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'SmartM1Client',
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
}

function scheduleArenaProfilePush(profile: GameArenaProfile): void {
  if (typeof window === 'undefined') return;
  arenaPushPending = profile;
  if (arenaPushTimer !== null) window.clearTimeout(arenaPushTimer);
  arenaPushTimer = window.setTimeout(() => {
    arenaPushTimer = null;
    const pending = arenaPushPending;
    arenaPushPending = null;
    if (!pending) return;
    arenaPushChain = arenaPushChain
      .then(() =>
        arenaApi('/api/game-arena/profile', {
          method: 'PUT',
          body: JSON.stringify({ profile: pending }),
        })
      )
      .then(() => undefined)
      .catch(() => {
        // Offline: localStorage copy remains and the next save retries.
      });
  }, 800);
}

const ARENA_MAX_FIELDS = [
  'xp', 'totalArenaCorrect',
  'totalArenaAnswered', 'bestCombo', 'bestBlitzScore', 'bestTowerFloor',
  'bestMatchScore', 'bestBombScore', 'bestCastleWave', 'bestMazeFloor',
  'bestAirshipScore', 'bestAlchemyScore', 'bestIslandScore',
  'bestStarlightScore', 'bestChronoScore', 'bestReefScore',
  'bestVolcanoScore', 'bestCloudScore', 'chestsOpened',
] as const;

/** Merge local + server profile keeping the best of both, never losing progress. */
export function mergeArenaProfiles(
  local: GameArenaProfile,
  server: Partial<GameArenaProfile> | null
): GameArenaProfile {
  if (!server) return local;
  const merged: GameArenaProfile = { ...local, ...server } as GameArenaProfile;
  for (const field of ARENA_MAX_FIELDS) {
    const a = safeCount(local[field] as number, 0);
    const b = safeCount(server[field] as number, 0);
    (merged as unknown as Record<string, number>)[field] = Math.max(a, b);
  }
  merged.ownedAccessories = Array.from(
    new Set([...(local.ownedAccessories ?? []), ...(server.ownedAccessories ?? [])])
  );
  merged.unlockedBadges = Array.from(
    new Set([...(local.unlockedBadges ?? []), ...(server.unlockedBadges ?? [])])
  );
  merged.bossDefeats = { ...(server.bossDefeats ?? {}), ...(local.bossDefeats ?? {}) };
  for (const [k, v] of Object.entries(server.bossDefeats ?? {})) {
    merged.bossDefeats[k] = Math.max(safeCount(merged.bossDefeats[k], 0, 100000), safeCount(v, 0, 100000));
  }
  merged.bossStars = { ...(local.bossStars ?? {}), ...(server.bossStars ?? {}) };
  for (const [k, v] of Object.entries(local.bossStars ?? {})) {
    merged.bossStars[k] = Math.min(3, Math.max(safeCount(merged.bossStars[k], 0, 3), safeCount(v, 0, 3))) as 1 | 2 | 3;
  }
  // Spendable state (coins, power-ups, chest quota, daily quests, pet) must
  // follow whichever copy was updated last; taking the max resurrects coins
  // and items that were already spent on the other device.
  const localTs = Date.parse(local.updatedAt ?? '') || 0;
  const serverTs = Date.parse(server.updatedAt ?? '') || 0;
  const newer: Partial<GameArenaProfile> = serverTs > localTs ? server : local;
  merged.coins = safeCount(newer.coins, local.coins);
  merged.petAffection = Math.max(0, Math.min(100, safeCount(newer.petAffection, local.petAffection, 100)));
  merged.petXpBoostRuns = safeCount(newer.petXpBoostRuns, local.petXpBoostRuns, 5);
  merged.petName =
    typeof newer.petName === 'string' && newer.petName.trim() ? newer.petName : local.petName;
  merged.equippedAccessory = newer.equippedAccessory ?? local.equippedAccessory ?? null;
  merged.powerUps = {
    fiftyFifty: safeCount(newer.powerUps?.fiftyFifty, local.powerUps?.fiftyFifty ?? 0, 999),
    heartTimeBoost: safeCount(newer.powerUps?.heartTimeBoost, local.powerUps?.heartTimeBoost ?? 0, 999),
    hintRadar: safeCount(newer.powerUps?.hintRadar, local.powerUps?.hintRadar ?? 0, 999),
  };
  const today = getBangkokDateKey();
  const chestOf = (p: Partial<GameArenaProfile>) =>
    p.lastDailyChestDate === today ? safeCount(p.dailyChestOpensToday, 0, MAX_DAILY_CHEST_OPENS) : 0;
  const chestUsed = Math.max(chestOf(local), chestOf(server));
  merged.lastDailyChestDate = chestUsed > 0 ? today : (newer.lastDailyChestDate ?? local.lastDailyChestDate);
  merged.dailyChestOpensToday = chestUsed;
  if (newer.dailyQuestDate === today) {
    merged.dailyQuestDate = today;
    merged.dailyQuests = sanitizeDailyQuests(newer.dailyQuests);
  } else if (local.dailyQuestDate === today) {
    merged.dailyQuestDate = today;
    merged.dailyQuests = sanitizeDailyQuests(local.dailyQuests);
  } else {
    merged.dailyQuestDate = today;
    merged.dailyQuests = buildFreshDailyQuests();
  }
  merged.ownedAccessories = merged.ownedAccessories.filter((id) => VALID_ACCESSORY_IDS.has(id));
  merged.unlockedBadges = merged.unlockedBadges.filter((id) => VALID_BADGE_IDS.has(id));
  merged.totalArenaAnswered = Math.max(merged.totalArenaAnswered, merged.totalArenaCorrect);
  return syncBadges(merged);
}

export interface SyncedWalletBalance {
  coins: number;
  xp: number;
  updatedAt?: string;
  migratedCoins: number;
}

/**
 * Server wallet = single source of truth for coins on every screen.
 * On load, migrate any higher legacy profile balance UP into the wallet
 * first (profile 834 vs wallet 45 -> wallet becomes 834, never a cut),
 * then overwrite the profile copy with the wallet balance and broadcast it.
 * Returns null offline (callers keep the local copy until reconnect).
 */
export async function syncWalletBalance(
  userId: string,
  legacyProfile?: GameArenaProfile
): Promise<SyncedWalletBalance | null> {
  try {
    const legacy = legacyProfile ?? loadArenaProfile(userId);
    const res = await arenaApi('/api/economy/wallet');
    if (!res.ok) return null;
    const data = (await res.json()) as {
      wallet: { coins: number; xp: number; updatedAt?: string };
    };
    let wallet = data.wallet;
    const syncedKey = `smart_m1_wallet_synced_${userId || 'guest'}`;
    let lastSyncedCoins: number | null = null;
    try {
      const raw = window.localStorage.getItem(syncedKey);
      lastSyncedCoins = raw === null ? null : Number(raw);
      if (!Number.isFinite(lastSyncedCoins)) lastSyncedCoins = null;
    } catch {
      lastSyncedCoins = null;
    }
    const decision = resolveWalletSync({
      lastSyncedCoins,
      serverCoins: wallet.coins,
      serverXp: wallet.xp,
      serverUpdatedAt: wallet.updatedAt,
      legacyCoins: legacy.coins,
      legacyXp: legacy.xp,
      legacyUpdatedAt: legacy.updatedAt,
    });
    let migratedCoins = 0;
    if (decision.needsMigration) {
      const migRes = await arenaApi('/api/economy/wallet/reconcile-legacy', {
        method: 'POST',
        body: JSON.stringify({
          // Target balances from the sync decision, not raw legacy totals:
          // a stale copy must not resurrect coins spent on another device.
          legacyCoins: wallet.coins + decision.migrationCoins,
          legacyXp: wallet.xp + decision.migrationXp,
        }),
      });
      if (migRes.ok) {
        const mig = (await migRes.json()) as {
          migratedCoins: number;
          wallet: { coins: number; xp: number; updatedAt?: string };
        };
        wallet = mig.wallet;
        migratedCoins = mig.migratedCoins;
      }
    }
    if (legacy.coins !== wallet.coins) {
      saveArenaProfile(userId, { ...legacy, coins: wallet.coins });
    }
    try {
      window.localStorage.setItem(syncedKey, String(wallet.coins));
    } catch {
      // ignore storage quota
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('smart-m1:wallet-updated', {
          detail: { wallet, kind: 'wallet-sync' },
        })
      );
    }
    return { coins: wallet.coins, xp: wallet.xp, updatedAt: wallet.updatedAt, migratedCoins };
  } catch {
    return null;
  }
}

/** Fetch the Turso profile, merge with local, persist merged copy both sides. */
export async function syncArenaProfileFromServer(
  userId: string
): Promise<GameArenaProfile | null> {
  try {
    const res = await arenaApi('/api/game-arena/profile');
    if (!res.ok) return null;
    const data = (await res.json()) as { profile: Partial<GameArenaProfile> | null };
    const local = loadArenaProfile(userId);
    const merged = mergeArenaProfiles(local, data.profile);
    // Coins come from the server wallet alone (legacy balance migrates up).
    const synced = await syncWalletBalance(userId, merged);
    const finalProfile = synced ? { ...merged, coins: synced.coins } : merged;
    saveArenaProfile(userId, finalProfile);
    return finalProfile;
  } catch {
    return null;
  }
}

const arenaRunChains = new Map<string, Promise<void>>();

function queueArenaRunOp(mode: string, op: () => Promise<unknown>): Promise<void> {
  const next = (arenaRunChains.get(mode) ?? Promise.resolve())
    .then(op)
    .then(() => undefined)
    .catch(() => undefined);
  arenaRunChains.set(mode, next);
  return next;
}

export async function saveArenaRun(mode: string, run: unknown): Promise<void> {
  // Serialized so an older in-flight save cannot land after a newer one
  // (or after clearArenaRun) and resurrect a finished tower run.
  await queueArenaRunOp(mode, () =>
    arenaApi(`/api/game-arena/run/${encodeURIComponent(mode)}`, {
      method: 'PUT',
      body: JSON.stringify({ run }),
    })
  );
}

export async function loadArenaRun<T>(mode: string): Promise<T | null> {
  try {
    const res = await arenaApi(`/api/game-arena/run/${encodeURIComponent(mode)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { run: T | null };
    return data.run ?? null;
  } catch {
    return null;
  }
}

export async function clearArenaRun(mode: string): Promise<void> {
  await queueArenaRunOp(mode, () =>
    arenaApi(`/api/game-arena/run/${encodeURIComponent(mode)}`, { method: 'DELETE' })
  );
}

export function syncBadges(profile: GameArenaProfile): GameArenaProfile {
  const unlocked = new Set(profile.unlockedBadges);
  for (const badge of ARENA_BADGES) {
    if (badge.conditionCheck(profile)) {
      unlocked.add(badge.id);
    }
  }
  return {
    ...profile,
    unlockedBadges: Array.from(unlocked),
  };
}

export function applyArenaAnswerProgress(
  profile: GameArenaProfile,
  params: { isCorrect: boolean; currentCombo: number; speedCrit?: boolean; skipCoinGrant?: boolean }
): GameArenaProfile {
  const today = getBangkokDateKey();
  const baseQuests =
    profile.dailyQuestDate === today ? profile.dailyQuests : buildFreshDailyQuests();

  const nextQuests = baseQuests.map((q) => {
    if (q.id === 'dq-correct-5' && params.isCorrect) {
      return { ...q, progress: Math.min(q.target, q.progress + 1) };
    }
    if (q.id === 'dq-combo-3' && params.isCorrect) {
      return { ...q, progress: Math.min(q.target, Math.max(q.progress, params.currentCombo)) };
    }
    return q;
  });

  const speedBonus = params.isCorrect && params.speedCrit ? 4 : 0;
  const earnedCoins =
    params.skipCoinGrant
      ? 0
      : params.isCorrect
        ? (params.currentCombo >= 3 ? 12 : 8) + speedBonus
        : 0;
  const earnedXp = params.isCorrect ? (params.currentCombo >= 3 ? 18 : 12) + speedBonus : 2;

  return syncBadges({
    ...profile,
    xp: profile.xp + earnedXp,
    coins: profile.coins + earnedCoins,
    totalArenaAnswered: profile.totalArenaAnswered + 1,
    totalArenaCorrect: profile.totalArenaCorrect + (params.isCorrect ? 1 : 0),
    bestCombo: Math.max(profile.bestCombo, safeCount(params.currentCombo, 0, 100000)),
    petMood: params.isCorrect ? (params.currentCombo >= 3 ? 'excited' : 'cheering') : 'happy',
    dailyQuestDate: today,
    dailyQuests: nextQuests,
  });
}

export function applyArenaRunCompletion(
  profile: GameArenaProfile,
  params: {
    kind:
      | 'boss_victory'
      | 'boss_defeat'
      | 'blitz_finish'
      | 'tower_finish'
      | 'match_finish'
      | 'bomb_finish'
      | 'castle_finish'
      | 'maze_finish'
      | 'airship_finish'
      | 'alchemy_finish'
      | 'island_finish'
      | 'starlight_finish'
      | 'chrono_finish'
      | 'reef_finish'
      | 'volcano_finish'
      | 'cloud_finish';
    bossId?: string;
    bossStarsEarned?: 1 | 2 | 3;
    bonusCoins: number;
    bonusXp: number;
    blitzScore?: number;
    towerFloor?: number;
    matchScore?: number;
    bombScore?: number;
    castleWave?: number;
    mazeFloor?: number;
    airshipScore?: number;
    alchemyScore?: number;
    islandScore?: number;
    starlightScore?: number;
    chronoScore?: number;
    reefScore?: number;
    volcanoScore?: number;
    cloudScore?: number;
    correctDelta?: number;
    answeredDelta?: number;
    maxComboInRun?: number;
  }
): GameArenaProfile {
  const today = getBangkokDateKey();
  const baseQuests =
    profile.dailyQuestDate === today ? profile.dailyQuests : buildFreshDailyQuests();

  const correctDeltaEarly = safeCount(params.correctDelta, 0, 1000);
  const countsForQuest = params.kind !== 'boss_defeat';
  const nextQuests = baseQuests.map((q) => {
    if (q.id === 'dq-finish-run' && countsForQuest) {
      return { ...q, progress: Math.min(q.target, q.progress + 1) };
    }
    if (q.id === 'dq-correct-5' && correctDeltaEarly > 0) {
      return { ...q, progress: Math.min(q.target, q.progress + correctDeltaEarly) };
    }
    if (q.id === 'dq-combo-3' && params.maxComboInRun && params.maxComboInRun > 0) {
      return { ...q, progress: Math.min(q.target, Math.max(q.progress, params.maxComboInRun)) };
    }
    return q;
  });

  const nextBossDefeats = { ...profile.bossDefeats };
  const nextBossStars = { ...profile.bossStars };
  if (params.kind === 'boss_victory' && params.bossId) {
    nextBossDefeats[params.bossId] = (nextBossDefeats[params.bossId] ?? 0) + 1;
    if (params.bossStarsEarned) {
      const prevStars = nextBossStars[params.bossId] ?? 0;
      nextBossStars[params.bossId] = Math.max(prevStars, params.bossStarsEarned) as 1 | 2 | 3;
    }
  }

  const correctDelta = safeCount(params.correctDelta, 0, 1000);
  const answeredDelta = Math.max(correctDelta, safeCount(params.answeredDelta, correctDelta, 1000));
  const bonusCoins = Math.min(220, safeCount(params.bonusCoins, 0, 220));
  // Pet XP boost (+25% for the runs bought with treats/chests) and the
  // stage-3 evolution perk (+10% XP) are applied here, once per finished run.
  const xpMultiplier =
    (profile.petXpBoostRuns > 0 ? 1.25 : 1) * (getPetEvolution(profile.xp).stage === 3 ? 1.1 : 1);
  const finalBonusXp = Math.min(
    400,
    Math.round(safeCount(params.bonusXp, 0, 400) * xpMultiplier)
  );

  return syncBadges({
    ...profile,
    xp: profile.xp + finalBonusXp,
    coins: profile.coins + bonusCoins,
    petXpBoostRuns: Math.max(0, profile.petXpBoostRuns - (profile.petXpBoostRuns > 0 ? 1 : 0)),
    bossDefeats: nextBossDefeats,
    bossStars: nextBossStars,
    bestBlitzScore:
      params.blitzScore !== undefined
        ? Math.max(profile.bestBlitzScore, safeCount(params.blitzScore, 0, 1000000))
        : profile.bestBlitzScore,
    bestTowerFloor:
      params.towerFloor !== undefined
        ? Math.max(profile.bestTowerFloor, safeCount(params.towerFloor, 0, 1000000))
        : profile.bestTowerFloor,
    bestMatchScore:
      params.matchScore !== undefined
        ? Math.max(profile.bestMatchScore, safeCount(params.matchScore, 0, 1000000))
        : profile.bestMatchScore,
    bestBombScore:
      params.bombScore !== undefined
        ? Math.max(profile.bestBombScore, safeCount(params.bombScore, 0, 1000000))
        : profile.bestBombScore,
    bestCastleWave:
      params.castleWave !== undefined
        ? Math.max(profile.bestCastleWave, safeCount(params.castleWave, 0, 1000000))
        : profile.bestCastleWave,
    bestMazeFloor:
      params.mazeFloor !== undefined
        ? Math.max(profile.bestMazeFloor, safeCount(params.mazeFloor, 0, 1000000))
        : profile.bestMazeFloor,
    bestAirshipScore:
      params.airshipScore !== undefined
        ? Math.max(profile.bestAirshipScore, safeCount(params.airshipScore, 0, 1000000))
        : profile.bestAirshipScore,
    bestAlchemyScore:
      params.alchemyScore !== undefined
        ? Math.max(profile.bestAlchemyScore, safeCount(params.alchemyScore, 0, 1000000))
        : profile.bestAlchemyScore,
    bestIslandScore:
      params.islandScore !== undefined
        ? Math.max(profile.bestIslandScore, safeCount(params.islandScore, 0, 1000000))
        : profile.bestIslandScore,
    bestStarlightScore:
      params.starlightScore !== undefined
        ? Math.max(profile.bestStarlightScore, safeCount(params.starlightScore, 0, 1000000))
        : profile.bestStarlightScore,
    bestChronoScore:
      params.chronoScore !== undefined
        ? Math.max(profile.bestChronoScore, safeCount(params.chronoScore, 0, 1000000))
        : profile.bestChronoScore,
    bestReefScore:
      params.reefScore !== undefined
        ? Math.max(profile.bestReefScore, safeCount(params.reefScore, 0, 1000000))
        : profile.bestReefScore,
    bestVolcanoScore:
      params.volcanoScore !== undefined
        ? Math.max(profile.bestVolcanoScore, safeCount(params.volcanoScore, 0, 1000000))
        : profile.bestVolcanoScore,
    bestCloudScore:
      params.cloudScore !== undefined
        ? Math.max(profile.bestCloudScore, safeCount(params.cloudScore, 0, 1000000))
        : profile.bestCloudScore,
    bestCombo:
      params.maxComboInRun !== undefined
        ? Math.max(profile.bestCombo, safeCount(params.maxComboInRun, 0, 100000))
        : profile.bestCombo,
    totalArenaCorrect: profile.totalArenaCorrect + correctDelta,
    totalArenaAnswered: profile.totalArenaAnswered + answeredDelta,
    petMood: countsForQuest ? 'proud' : 'happy',
    dailyQuestDate: today,
    dailyQuests: nextQuests,
  });
}

export function feedOrPlayWithPet(
  profile: GameArenaProfile,
  action: 'pet' | 'feed'
): { ok: boolean; reason?: string; nextProfile: GameArenaProfile } {
  if (action === 'pet') {
    const nextAffection = Math.min(100, profile.petAffection + 10);
    return {
      ok: true,
      nextProfile: syncBadges({
        ...profile,
        petAffection: nextAffection,
        petMood: 'cheering',
      }),
    };
  }

  const TREAT_COST = 25;
  if (profile.coins < TREAT_COST) {
    return {
      ok: false,
      reason: `ต้องใช้ ${TREAT_COST} เหรียญสำหรับขนมปลาคู่หู`,
      nextProfile: profile,
    };
  }

  return {
    ok: true,
    nextProfile: syncBadges({
      ...profile,
      coins: profile.coins - TREAT_COST,
      xp: profile.xp + 15,
      petAffection: Math.min(100, profile.petAffection + 30),
      petXpBoostRuns: Math.min(5, profile.petXpBoostRuns + 1),
      petMood: 'excited',
    }),
  };
}

export const CHEST_SPIN_COST = 80;
export const MAX_DAILY_CHEST_OPENS = 3; // 1 ฟรีประจำวัน + เปิดเพิ่มด้วยเหรียญสูงสุด 2 ครั้ง/วัน

export function getDailyChestQuota(profile: GameArenaProfile): {
  usedToday: number;
  maxPerDay: number;
  remainingToday: number;
  freeAvailable: boolean;
} {
  const today = getBangkokDateKey();
  const usedToday =
    profile.lastDailyChestDate === today
      ? Math.max(1, Math.min(MAX_DAILY_CHEST_OPENS, Math.floor(profile.dailyChestOpensToday || 1)))
      : 0;
  return {
    usedToday,
    maxPerDay: MAX_DAILY_CHEST_OPENS,
    remainingToday: Math.max(0, MAX_DAILY_CHEST_OPENS - usedToday),
    freeAvailable: usedToday === 0,
  };
}

export function isDailyFreeChestAvailable(profile: GameArenaProfile): boolean {
  return getDailyChestQuota(profile).freeAvailable;
}

export function openArenaTreasureChest(
  profile: GameArenaProfile
): {
  ok: boolean;
  reason?: string;
  nextProfile: GameArenaProfile;
  reward?: ChestRewardResult;
  usedFreeDaily?: boolean;
  costPaid?: number;
} {
  const today = getBangkokDateKey();
  const quota = getDailyChestQuota(profile);
  if (quota.remainingToday <= 0) {
    return {
      ok: false,
      reason: `เปิดหีบสมบัติครบโควตาสูงสุด ${MAX_DAILY_CHEST_OPENS} ครั้งของวันนี้แล้ว กลับมาเปิดใหม่พรุ่งนี้นะครับ`,
      nextProfile: profile,
    };
  }

  const isFree = quota.freeAvailable;
  if (!isFree && profile.coins < CHEST_SPIN_COST) {
    return {
      ok: false,
      reason: `ต้องใช้ ${CHEST_SPIN_COST} เหรียญเพื่อเปิดหีบสมบัติเพิ่ม (หรือรอรับฟรีพรุ่งนี้)`,
      nextProfile: profile,
    };
  }

  const costPaid = isFree ? 0 : CHEST_SPIN_COST;
  const baseCoins = Math.max(0, safeCount(profile.coins) - costPaid);
  const unownedAccessories = PET_ACCESSORIES.filter(
    (acc) => !profile.ownedAccessories.includes(acc.id)
  );
  const roll = Math.random();

  let reward: ChestRewardResult;
  const nextPowerUps = { ...profile.powerUps };
  let nextOwnedAccessories = [...profile.ownedAccessories];
  let nextXpBoost = profile.petXpBoostRuns;
  let nextAffection = profile.petAffection;

  if (roll < 0.16) {
    if (unownedAccessories.length > 0) {
      const picked = unownedAccessories[Math.floor(Math.random() * unownedAccessories.length)];
      nextOwnedAccessories = [...nextOwnedAccessories, picked.id];
      reward = {
        id: `acc-${picked.id}`,
        rarity: 'epic',
        titleTh: `สมบัติระดับตำนาน! ปลดล็อก “${picked.nameTh}”`,
        detailTh: 'ใส่ให้คู่หูได้ทันทีในตู้เสื้อผ้า + รับโบนัส 30 XP',
        coinsAwarded: 0,
        xpAwarded: 30,
        accessoryAwarded: picked.id,
      };
    } else {
      nextPowerUps.fiftyFifty += 2;
      nextPowerUps.heartTimeBoost += 2;
      reward = {
        id: 'epic-powerup-crate',
        rarity: 'epic',
        titleTh: 'ลังยุทธภัณฑ์ระดับตำนาน!',
        detailTh: 'รับ ตัดช้อยส์ 50:50 ×2 + หัวใจ/เวลา ×2 + 25 เหรียญ + 25 XP',
        coinsAwarded: 25,
        xpAwarded: 25,
        powerUpAwarded: { fiftyFifty: 2, heartTimeBoost: 2 },
      };
    }
  } else if (roll < 0.26) {
    reward = {
      id: 'jackpot-coins',
      rarity: 'epic',
      titleTh: 'ถุงทองคำมหาปราชญ์! (+90 เหรียญ)',
      detailTh: 'แจ็คพอตหายาก 10%! รับเหรียญทอง 90 เหรียญ + 30 XP',
      coinsAwarded: 90,
      xpAwarded: 30,
    };
  } else if (roll < 0.52) {
    nextPowerUps.fiftyFifty += 2;
    nextPowerUps.heartTimeBoost += 1;
    reward = {
      id: 'powerup-pro-pack',
      rarity: 'rare',
      titleTh: 'ชุดยุทธภัณฑ์พิชิตบอส!',
      detailTh: 'รับ ตัดช้อยส์ 50:50 ×2 + หัวใจ/เวลา ×1 + 20 เหรียญ + 20 XP',
      coinsAwarded: 20,
      xpAwarded: 20,
      powerUpAwarded: { fiftyFifty: 2, heartTimeBoost: 1 },
    };
  } else if (roll < 0.78) {
    nextXpBoost = Math.min(5, nextXpBoost + 2);
    nextAffection = Math.min(100, nextAffection + 35);
    reward = {
      id: 'royal-treat',
      rarity: 'rare',
      titleTh: 'ชุดขนมปลาทองคำคู่หู!',
      detailTh: 'รับบัฟ XP +25% นาน 2 รอบ + ความผูกพันคู่หู +35 + 25 เหรียญ + 25 XP',
      coinsAwarded: 25,
      xpAwarded: 25,
      xpBoostAdded: 2,
    };
  } else {
    nextPowerUps.hintRadar += 2;
    reward = {
      id: 'coins-and-radar',
      rarity: 'common',
      titleTh: 'หีบเหรียญและเรดาร์คำใบ้!',
      detailTh: 'รับ 35 เหรียญ + เรดาร์เปิดคำใบ้ ×2 + 15 XP',
      coinsAwarded: 35,
      xpAwarded: 15,
      powerUpAwarded: { hintRadar: 2 },
    };
  }

  const nextProfile = syncBadges({
    ...profile,
    coins: baseCoins + reward.coinsAwarded,
    xp: profile.xp + reward.xpAwarded,
    powerUps: nextPowerUps,
    ownedAccessories: nextOwnedAccessories,
    petXpBoostRuns: nextXpBoost,
    petAffection: nextAffection,
    lastDailyChestDate: today,
    dailyChestOpensToday: quota.usedToday + 1,
    chestsOpened: profile.chestsOpened + 1,
    petMood: reward.rarity === 'epic' ? 'excited' : 'proud',
  });

  return { ok: true, nextProfile, reward, usedFreeDaily: isFree, costPaid };
}

export interface LocalCoinLedgerEntry {
  id: string;
  direction: 'EARN' | 'SPEND';
  sourceType: string;
  sourceLabel: string;
  deltaCoins: number;
  deltaXp: number;
  balanceAfter: number;
  detail: string;
  breakdown: Array<{ label: string; coins: number }> | null;
  createdAt: string;
}

function getLocalLedgerKey(userId: string): string {
  return `smart_m1_coin_ledger_v1_${userId || 'guest'}`;
}

export function loadLocalCoinLedger(userId: string): LocalCoinLedgerEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getLocalLedgerKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalCoinLedgerEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendLocalCoinLedger(
  userId: string,
  entry: Omit<LocalCoinLedgerEntry, 'id' | 'direction' | 'createdAt'>
): LocalCoinLedgerEntry {
  const full: LocalCoinLedgerEntry = {
    id: `lcoin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    direction: entry.deltaCoins < 0 ? 'SPEND' : 'EARN',
    ...entry,
    breakdown: entry.breakdown
      ? reconcileBreakdownToGranted(entry.breakdown, entry.deltaCoins)
      : entry.breakdown,
    createdAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      const prev = loadLocalCoinLedger(userId);
      const next = [full, ...prev].slice(0, 200);
      window.localStorage.setItem(getLocalLedgerKey(userId), JSON.stringify(next));
    } catch {
      // ignore quota
    }
  }
  return full;
}
