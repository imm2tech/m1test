import { GradeLevel, SubjectKey } from '../types/exam';
import { getBangkokDateKey } from './dateUtils';

export type PetAccessoryId =
  | 'scholar_cap'
  | 'science_goggles'
  | 'hero_cape'
  | 'onet_crown'
  | 'lucky_star'
  | 'headset_pro';

export type PowerUpKey = 'fiftyFifty' | 'heartTimeBoost' | 'hintRadar';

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
  equippedAccessory: PetAccessoryId | null;
  ownedAccessories: PetAccessoryId[];
  powerUps: Record<PowerUpKey, number>;
  bossDefeats: Record<string, number>;
  totalArenaCorrect: number;
  totalArenaAnswered: number;
  bestCombo: number;
  bestBlitzScore: number;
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
    imageSrc: '/src/assets/images/arena_boss_onet_1797720606114.jpg',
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
    imageSrc: '/src/assets/images/arena_boss_math_1797720606463.jpg',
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
    imageSrc: '/src/assets/images/arena_boss_science_1797720606060.jpg',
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
    shortDescTh: 'ฟื้นหัวใจในโหมดปราบบอส หรือบวกเวลา 15 วิใน Speed Blitz',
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
    id: 'fashion-pet',
    titleTh: 'คู่หูแฟชั่นนิสต้า',
    descTh: 'ปลดล็อกไอเท็มแต่งตัวคู่หูอย่างน้อย 2 ชิ้น',
    conditionCheck: (p) => p.ownedAccessories.length >= 2,
  },
];

export const PET_IMAGE_SRC = '/src/assets/images/arena_pet_companion_1797720608265.jpg';

function buildFreshDailyQuests(): DailyQuestItem[] {
  return [
    {
      id: 'dq-correct-5',
      titleTh: 'ตอบถูกในลานเกมครบ 5 ข้อ',
      target: 5,
      progress: 0,
      rewardCoins: 60,
      rewardXp: 70,
      claimed: false,
    },
    {
      id: 'dq-combo-3',
      titleTh: 'ทำคอมโบถูกติดกัน 3 ข้อ (ปล่อยท่าไม้ตาย)',
      target: 3,
      progress: 0,
      rewardCoins: 80,
      rewardXp: 90,
      claimed: false,
    },
    {
      id: 'dq-finish-run',
      titleTh: 'พิชิตบอส 1 ตัว หรือเล่น Speed Blitz ครบ 1 รอบ',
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
  const safeXp = Math.max(0, Math.floor(xp));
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

function getStorageKey(userId: string): string {
  return `smart_m1_game_arena_profile_v1_${userId || 'guest'}`;
}

export function createInitialArenaProfile(): GameArenaProfile {
  return {
    xp: 0,
    coins: 90, // Starter welcome coins so students can try a power-up or save for first hat
    petName: 'น้องส้มนักปราชญ์',
    petMood: 'happy',
    equippedAccessory: null,
    ownedAccessories: [],
    powerUps: {
      fiftyFifty: 2,
      heartTimeBoost: 2,
      hintRadar: 3,
    },
    bossDefeats: {},
    totalArenaCorrect: 0,
    totalArenaAnswered: 0,
    bestCombo: 0,
    bestBlitzScore: 0,
    dailyQuestDate: getBangkokDateKey(),
    dailyQuests: buildFreshDailyQuests(),
    unlockedBadges: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadArenaProfile(userId: string): GameArenaProfile {
  const today = getBangkokDateKey();
  if (typeof window === 'undefined') return createInitialArenaProfile();
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return createInitialArenaProfile();
    const parsed = JSON.parse(raw) as Partial<GameArenaProfile>;
    const base = createInitialArenaProfile();
    const merged: GameArenaProfile = {
      ...base,
      ...parsed,
      powerUps: { ...base.powerUps, ...(parsed.powerUps ?? {}) },
      bossDefeats: { ...(parsed.bossDefeats ?? {}) },
      ownedAccessories: Array.isArray(parsed.ownedAccessories) ? parsed.ownedAccessories : [],
      unlockedBadges: Array.isArray(parsed.unlockedBadges) ? parsed.unlockedBadges : [],
      dailyQuestDate: parsed.dailyQuestDate === today ? today : today,
      dailyQuests:
        parsed.dailyQuestDate === today && Array.isArray(parsed.dailyQuests) && parsed.dailyQuests.length > 0
          ? parsed.dailyQuests
          : buildFreshDailyQuests(),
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
  return synced;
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
  params: { isCorrect: boolean; currentCombo: number }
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

  const earnedCoins = params.isCorrect ? (params.currentCombo >= 3 ? 12 : 8) : 0;
  const earnedXp = params.isCorrect ? (params.currentCombo >= 3 ? 18 : 12) : 2;

  return syncBadges({
    ...profile,
    xp: profile.xp + earnedXp,
    coins: profile.coins + earnedCoins,
    totalArenaAnswered: profile.totalArenaAnswered + 1,
    totalArenaCorrect: profile.totalArenaCorrect + (params.isCorrect ? 1 : 0),
    bestCombo: Math.max(profile.bestCombo, params.currentCombo),
    petMood: params.isCorrect ? (params.currentCombo >= 3 ? 'excited' : 'cheering') : 'happy',
    dailyQuestDate: today,
    dailyQuests: nextQuests,
  });
}

export function applyArenaRunCompletion(
  profile: GameArenaProfile,
  params: {
    kind: 'boss_victory' | 'boss_defeat' | 'blitz_finish';
    bossId?: string;
    bonusCoins: number;
    bonusXp: number;
    blitzScore?: number;
  }
): GameArenaProfile {
  const today = getBangkokDateKey();
  const baseQuests =
    profile.dailyQuestDate === today ? profile.dailyQuests : buildFreshDailyQuests();

  const countsForQuest = params.kind === 'boss_victory' || params.kind === 'blitz_finish';
  const nextQuests = baseQuests.map((q) => {
    if (q.id === 'dq-finish-run' && countsForQuest) {
      return { ...q, progress: Math.min(q.target, q.progress + 1) };
    }
    return q;
  });

  const nextBossDefeats = { ...profile.bossDefeats };
  if (params.kind === 'boss_victory' && params.bossId) {
    nextBossDefeats[params.bossId] = (nextBossDefeats[params.bossId] ?? 0) + 1;
  }

  return syncBadges({
    ...profile,
    xp: profile.xp + Math.max(0, params.bonusXp),
    coins: profile.coins + Math.max(0, params.bonusCoins),
    bossDefeats: nextBossDefeats,
    bestBlitzScore:
      params.blitzScore !== undefined
        ? Math.max(profile.bestBlitzScore, params.blitzScore)
        : profile.bestBlitzScore,
    petMood: params.kind === 'boss_victory' || params.kind === 'blitz_finish' ? 'proud' : 'happy',
    dailyQuestDate: today,
    dailyQuests: nextQuests,
  });
}
