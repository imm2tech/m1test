import type { SubjectKey } from '../types/exam.ts';

export type Sprint30TargetMode = 'm1' | 'onet' | 'mixed_boss';

export interface Sprint30DaySpec {
  day: number;
  week: 1 | 2 | 3 | 4 | 5;
  mode: Sprint30TargetMode;
  subjects: SubjectKey[];
  titleTh: string;
  shortLabelTh: string;
  focusTh: string;
  questionCount: number;
  timeLimitSec: number;
  isBoss: boolean;
}

export interface Sprint30DayRecord {
  day: number;
  bestScore: number;
  total: number;
  stars: number; // 0..3
  bestTimeSec: number;
  trapsSpotted: number;
  attempts: number;
  updatedAt: string;
}

export const SPRINT_30_DAYS: readonly Sprint30DaySpec[] = [
  // Week 1: ปูแน่น + เปิดตัว O-NET
  { day: 1, week: 1, mode: 'm1', subjects: ['math'], titleTh: 'วันที่ 1 · ม.1 คณิตเปิดสนาม', shortLabelTh: 'คณิต', focusTh: 'ฝึกโจทย์คำนวณและเศษส่วนสำคัญ', questionCount: 8, timeLimitSec: 480, isBoss: false },
  { day: 2, week: 1, mode: 'onet', subjects: ['thai'], titleTh: 'วันที่ 2 · O-NET ภาษาไทย', shortLabelTh: 'ไทย', focusTh: 'จับใจความ สำนวน และหลักภาษา O-NET', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 3, week: 1, mode: 'm1', subjects: ['science'], titleTh: 'วันที่ 3 · ม.1 วิทย์ทดลอง', shortLabelTh: 'วิทย์', focusTh: 'วิเคราะห์การทดลอง แรง ไฟฟ้า และสาร', questionCount: 8, timeLimitSec: 450, isBoss: false },
  { day: 4, week: 1, mode: 'onet', subjects: ['english'], titleTh: 'วันที่ 4 · O-NET อังกฤษ', shortLabelTh: 'อังกฤษ', focusTh: 'บทสนทนา ป้ายประกาศ และไวยากรณ์ ป.6', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 5, week: 1, mode: 'm1', subjects: ['aptitude'], titleTh: 'วันที่ 5 · ม.1 เชาวน์ปัญญา', shortLabelTh: 'เชาวน์', focusTh: 'อนุกรม มิติสัมพันธ์ และตรรกะไว', questionCount: 8, timeLimitSec: 480, isBoss: false },
  { day: 6, week: 1, mode: 'onet', subjects: ['math'], titleTh: 'วันที่ 6 · O-NET คณิต ป.6', shortLabelTh: 'คณิต', focusTh: 'โจทย์มาตรฐาน O-NET เน้นไม่สะเพร่า', questionCount: 8, timeLimitSec: 480, isBoss: false },
  { day: 7, week: 1, mode: 'mixed_boss', subjects: ['math', 'science', 'thai', 'english'], titleTh: 'วันที่ 7 · บอสสัปดาห์ที่ 1 (ม.1 + O-NET)', shortLabelTh: 'บอส 1', focusTh: 'ด่านรวม 4 วิชาหลัก จับเวลาเสมือนจริง', questionCount: 12, timeLimitSec: 660, isBoss: true },

  // Week 2: เร่งความแม่น + จับกับดัก
  { day: 8, week: 2, mode: 'm1', subjects: ['english'], titleTh: 'วันที่ 8 · ม.1 อังกฤษอ่านไว', shortLabelTh: 'อังกฤษ', focusTh: 'Reading & Grammar ระดับสอบเข้า', questionCount: 8, timeLimitSec: 450, isBoss: false },
  { day: 9, week: 2, mode: 'onet', subjects: ['science'], titleTh: 'วันที่ 9 · O-NET วิทย์ ป.6', shortLabelTh: 'วิทย์', focusTh: 'อ่านตารางข้อมูลและดาราศาสตร์ O-NET', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 10, week: 2, mode: 'm1', subjects: ['thai'], titleTh: 'วันที่ 10 · ม.1 ภาษาไทยเข้มข้น', shortLabelTh: 'ไทย', focusTh: 'สะกดคำ ราชาศัพท์ และจับกับดักคำถาม', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 11, week: 2, mode: 'onet', subjects: ['math'], titleTh: 'วันที่ 11 · O-NET คณิตรอบ 2', shortLabelTh: 'คณิต', focusTh: 'ร้อยละ เรขาคณิต และกราฟ ป.6', questionCount: 8, timeLimitSec: 480, isBoss: false },
  { day: 12, week: 2, mode: 'm1', subjects: ['social'], titleTh: 'วันที่ 12 · ม.1 สังคมศึกษา', shortLabelTh: 'สังคม', focusTh: 'ภูมิศาสตร์ อาเซียน หน้าที่พลเมือง', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 13, week: 2, mode: 'onet', subjects: ['thai', 'english'], titleTh: 'วันที่ 13 · O-NET คู่ภาษา ไทย–อังกฤษ', shortLabelTh: 'ไทย/Eng', focusTh: 'สลับโหมดภาษาเร็ว ไม่หลุดจุดลวง', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 14, week: 2, mode: 'mixed_boss', subjects: ['math', 'science', 'thai', 'english'], titleTh: 'วันที่ 14 · บอสสัปดาห์ที่ 2 (ครึ่งทาง!)', shortLabelTh: 'บอส 2', focusTh: 'ทดสอบความทนทานครึ่งทาง 12 ข้อ', questionCount: 12, timeLimitSec: 660, isBoss: true },

  // Week 3: โจทย์ประยุกต์ + บริหารเวลา
  { day: 15, week: 3, mode: 'm1', subjects: ['math'], titleTh: 'วันที่ 15 · ม.1 คณิตประยุกต์', shortLabelTh: 'คณิต', focusTh: 'ฝึกปักธงข้ามข้อยากแล้ววนกลับมาเก็บ', questionCount: 10, timeLimitSec: 540, isBoss: false },
  { day: 16, week: 3, mode: 'onet', subjects: ['english'], titleTh: 'วันที่ 16 · O-NET อังกฤษรอบ 2', shortLabelTh: 'อังกฤษ', focusTh: 'คำศัพท์ในบริบทและป้ายประกาศจริง', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 17, week: 3, mode: 'm1', subjects: ['science'], titleTh: 'วันที่ 17 · ม.1 วิทย์วิเคราะห์', shortLabelTh: 'วิทย์', focusTh: 'ตัวแปรต้น–ตาม–ควบคุม และวงจรไฟฟ้า', questionCount: 10, timeLimitSec: 510, isBoss: false },
  { day: 18, week: 3, mode: 'onet', subjects: ['math'], titleTh: 'วันที่ 18 · O-NET คณิตรอบ 3', shortLabelTh: 'คณิต', focusTh: 'แก้โจทย์ปัญหา 2 ขั้นตอนให้แม่นยำ', questionCount: 8, timeLimitSec: 480, isBoss: false },
  { day: 19, week: 3, mode: 'm1', subjects: ['aptitude'], titleTh: 'วันที่ 19 · ม.1 เชาวน์สปีด', shortLabelTh: 'เชาวน์', focusTh: 'อ่านเงื่อนไขครบ ไม่ด่วนสรุปผิด', questionCount: 8, timeLimitSec: 450, isBoss: false },
  { day: 20, week: 3, mode: 'onet', subjects: ['science'], titleTh: 'วันที่ 20 · O-NET วิทย์รอบ 2', shortLabelTh: 'วิทย์', focusTh: 'ระบบนิเวศ ร่างกาย และพลังงาน ป.6', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 21, week: 3, mode: 'mixed_boss', subjects: ['math', 'science', 'thai', 'english', 'social', 'aptitude'], titleTh: 'วันที่ 21 · บอสสัปดาห์ที่ 3 (ครบ 6 วิชา)', shortLabelTh: 'บอส 3', focusTh: 'จับเวลาเข้ม 12 ข้อ ครบทุกหมวด', questionCount: 12, timeLimitSec: 630, isBoss: true },

  // Week 4: โค้งสุดท้ายความเร็ว + ความแม่น
  { day: 22, week: 4, mode: 'm1', subjects: ['social'], titleTh: 'วันที่ 22 · ม.1 สังคมเก็บเต็ม', shortLabelTh: 'สังคม', focusTh: 'เศรษฐศาสตร์ ประวัติศาสตร์ และหลักธรรม', questionCount: 8, timeLimitSec: 390, isBoss: false },
  { day: 23, week: 4, mode: 'onet', subjects: ['thai'], titleTh: 'วันที่ 23 · O-NET ไทยโค้งสุดท้าย', shortLabelTh: 'ไทย', focusTh: 'กวาดคะแนนภาษาไทย O-NET เต็มมือ', questionCount: 8, timeLimitSec: 390, isBoss: false },
  { day: 24, week: 4, mode: 'm1', subjects: ['math'], titleTh: 'วันที่ 24 · ม.1 คณิตเร่งสปีด', shortLabelTh: 'คณิต', focusTh: 'จัดการเวลาข้อละไม่เกิน 1 นาที', questionCount: 10, timeLimitSec: 540, isBoss: false },
  { day: 25, week: 4, mode: 'onet', subjects: ['math', 'science'], titleTh: 'วันที่ 25 · O-NET วิทย์–คณิตสปีด', shortLabelTh: 'วิทย์/คณิต', focusTh: 'ซ้อมสลับสมองคำนวณและทดลอง', questionCount: 10, timeLimitSec: 510, isBoss: false },
  { day: 26, week: 4, mode: 'm1', subjects: ['english'], titleTh: 'วันที่ 26 · ม.1 อังกฤษโค้งสุดท้าย', shortLabelTh: 'อังกฤษ', focusTh: 'เก็บคะแนน Grammar & Conversation', questionCount: 8, timeLimitSec: 420, isBoss: false },
  { day: 27, week: 4, mode: 'onet', subjects: ['math', 'science', 'thai', 'english'], titleTh: 'วันที่ 27 · O-NET 4 วิชาทบทวนรวม', shortLabelTh: 'O-NET รวม', focusTh: 'เก็บบทสุดท้ายก่อนจำลองสอบใหญ่', questionCount: 10, timeLimitSec: 510, isBoss: false },
  { day: 28, week: 4, mode: 'mixed_boss', subjects: ['math', 'science', 'thai', 'english', 'social', 'aptitude'], titleTh: 'วันที่ 28 · บอสสัปดาห์ที่ 4 (ซ้อมใหญ่)', shortLabelTh: 'บอส 4', focusTh: 'ด่านรวมโค้งสุดท้าย 12 ข้อ', questionCount: 12, timeLimitSec: 600, isBoss: true },

  // Finale Days 29–30
  { day: 29, week: 5, mode: 'onet', subjects: ['math', 'science', 'thai', 'english'], titleTh: 'วันที่ 29 · ศึกจำลองใหญ่ O-NET ป.6', shortLabelTh: 'จำลอง O-NET', focusTh: 'จำลองสอบ O-NET ป.6 ครบ 4 วิชา 16 ข้อ', questionCount: 16, timeLimitSec: 840, isBoss: true },
  { day: 30, week: 5, mode: 'mixed_boss', subjects: ['math', 'science', 'thai', 'english', 'social', 'aptitude'], titleTh: 'วันที่ 30 · บอสใหญ่พิชิตประตู ม.1!', shortLabelTh: 'บอสใหญ่ ม.1', focusTh: 'ซ้อมใหญ่รอบชิงชัย ครบ 6 วิชา 16 ข้อ', questionCount: 16, timeLimitSec: 840, isBoss: true },
];

export const SPRINT_30_WEEK_TITLES: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'สัปดาห์ที่ 1 (วัน 1–7) · ปูฐานแน่น + เปิดตัว O-NET',
  2: 'สัปดาห์ที่ 2 (วัน 8–14) · เร่งความแม่น + จับกับดัก',
  3: 'สัปดาห์ที่ 3 (วัน 15–21) · โจทย์ประยุกต์ + บริหารเวลา',
  4: 'สัปดาห์ที่ 4 (วัน 22–28) · โค้งสุดท้ายความเร็ว + ความแม่น',
  5: 'รอบชิงชัย (วัน 29–30) · จำลองสอบใหญ่ O-NET & ม.1',
};

const TRAP_PHRASE_LIST: readonly string[] = [
  'ไม่ถูกต้อง',
  'ไม่ใช่',
  'ยกเว้น',
  'ไม่รวม',
  'น้อยที่สุด',
  'มากที่สุด',
  'สั้นที่สุด',
  'ยาวที่สุด',
  'ตามลำดับ',
  'ไม่ได้',
  'ข้อใดผิด',
  'ไม่เป็น',
  'ไม่จัดเป็น',
  'ไม่ควร',
  'ข้อใดกล่าวผิด',
  'INCORRECT',
  'EXCEPT',
  'FALSE',
  'LEAST',
  'MOST',
  'NOT',
];

export function detectTrapKeywords(questionText: string): string[] {
  const q = String(questionText || '');
  const found: string[] = [];
  for (const phrase of TRAP_PHRASE_LIST) {
    if (/^[A-Z]+$/.test(phrase)) {
      const re = new RegExp(`\\b${phrase}\\b`, 'i');
      if (re.test(q) && !found.includes(phrase)) found.push(phrase);
    } else if (q.includes(phrase) && !found.includes(phrase)) {
      found.push(phrase);
    }
    if (found.length >= 3) break;
  }
  return found;
}

export function getSprint30DaySpec(day: number): Sprint30DaySpec | null {
  const d = Math.round(Number(day));
  if (d < 1 || d > 30) return null;
  return SPRINT_30_DAYS[d - 1] ?? null;
}

export function computeSprint30Stars(score: number, total: number): number {
  if (total <= 0) return 0;
  const pct = (score / total) * 100;
  if (pct >= 85) return 3;
  if (pct >= 65) return 2;
  if (pct >= 40) return 1;
  return 0;
}

export function mergeSprint30Record(
  prev: Sprint30DayRecord | undefined,
  day: number,
  score: number,
  total: number,
  elapsedSec: number,
  trapsSpotted: number,
  nowIso: string
): Sprint30DayRecord {
  const safeTotal = Math.max(1, Math.min(30, Math.round(total)));
  const safeScore = Math.max(0, Math.min(safeTotal, Math.round(score)));
  const safeTime = Math.max(1, Math.min(3600, Math.round(elapsedSec || 1)));
  const safeTraps = Math.max(0, Math.min(30, Math.round(trapsSpotted || 0)));
  const stars = computeSprint30Stars(safeScore, safeTotal);

  if (!prev) {
    return {
      day,
      bestScore: safeScore,
      total: safeTotal,
      stars,
      bestTimeSec: safeTime,
      trapsSpotted: safeTraps,
      attempts: 1,
      updatedAt: nowIso,
    };
  }
  const betterScore = safeScore / safeTotal > prev.bestScore / Math.max(1, prev.total);
  const sameScore = safeScore / safeTotal === prev.bestScore / Math.max(1, prev.total);
  return {
    day,
    bestScore: betterScore ? safeScore : prev.bestScore,
    total: betterScore ? safeTotal : prev.total,
    stars: Math.max(prev.stars, stars),
    bestTimeSec: betterScore || sameScore ? Math.min(prev.bestTimeSec || safeTime, safeTime) : prev.bestTimeSec,
    trapsSpotted: Math.max(prev.trapsSpotted || 0, safeTraps),
    attempts: (prev.attempts || 0) + 1,
    updatedAt: nowIso,
  };
}

export function normalizeSprint30Records(raw: unknown): Record<string, Sprint30DayRecord> {
  const out: Record<string, Sprint30DayRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const day = Number(k);
    if (!Number.isInteger(day) || day < 1 || day > 30 || !v || typeof v !== 'object') continue;
    const obj = v as Record<string, unknown>;
    const total = Math.max(1, Math.min(30, Math.round(Number(obj.total) || 8)));
    const bestScore = Math.max(0, Math.min(total, Math.round(Number(obj.bestScore) || 0)));
    const stars = Math.max(computeSprint30Stars(bestScore, total), Math.min(3, Math.max(0, Math.round(Number(obj.stars) || 0))));
    out[String(day)] = {
      day,
      bestScore,
      total,
      stars,
      bestTimeSec: Math.max(0, Math.min(3600, Math.round(Number(obj.bestTimeSec) || 0))),
      trapsSpotted: Math.max(0, Math.min(30, Math.round(Number(obj.trapsSpotted) || 0))),
      attempts: Math.max(1, Math.round(Number(obj.attempts) || 1)),
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt.slice(0, 40) : '',
    };
  }
  return out;
}

export interface Sprint30RankInfo {
  tier: number;
  titleTh: string;
  minStars: number;
  nextStars: number | null;
}

const SPRINT_30_RANKS: readonly Sprint30RankInfo[] = [
  { tier: 1, titleTh: 'นักสำรวจปูฐาน ป.6', minStars: 0, nextStars: 12 },
  { tier: 2, titleTh: 'นักล่าจุดลวง', minStars: 12, nextStars: 30 },
  { tier: 3, titleTh: 'ผู้พิทักษ์ O-NET', minStars: 30, nextStars: 54 },
  { tier: 4, titleTh: 'จอมยุทธ์สอบเข้า ม.1', minStars: 54, nextStars: 78 },
  { tier: 5, titleTh: 'แชมป์สองสนาม ม.1 & O-NET', minStars: 78, nextStars: null },
];

export function getSprint30Rank(totalStars: number): Sprint30RankInfo {
  const safe = Math.max(0, Math.round(totalStars || 0));
  let current = SPRINT_30_RANKS[0];
  for (const r of SPRINT_30_RANKS) {
    if (safe >= r.minStars) current = r;
  }
  return current;
}

export interface Sprint30TrackSummary {
  m1Cleared: number;
  m1Total: number;
  onetCleared: number;
  onetTotal: number;
  bossCleared: number;
  bossTotal: number;
  totalStars: number;
  totalTrapsSpotted: number;
}

export function computeSprint30TrackSummary(
  records: Record<string, Sprint30DayRecord>
): Sprint30TrackSummary {
  let m1Cleared = 0;
  let m1Total = 0;
  let onetCleared = 0;
  let onetTotal = 0;
  let bossCleared = 0;
  let bossTotal = 0;
  let totalStars = 0;
  let totalTrapsSpotted = 0;

  for (const d of SPRINT_30_DAYS) {
    const rec = records[String(d.day)];
    const stars = rec?.stars ?? 0;
    const cleared = stars >= 1;
    totalStars += stars;
    totalTrapsSpotted += rec?.trapsSpotted ?? 0;
    if (d.isBoss) {
      bossTotal += 1;
      if (cleared) bossCleared += 1;
    } else if (d.mode === 'onet') {
      onetTotal += 1;
      if (cleared) onetCleared += 1;
    } else {
      m1Total += 1;
      if (cleared) m1Cleared += 1;
    }
  }

  return {
    m1Cleared,
    m1Total,
    onetCleared,
    onetTotal,
    bossCleared,
    bossTotal,
    totalStars,
    totalTrapsSpotted,
  };
}

export function computeSprint30BossDamage(
  isCorrect: boolean,
  combo: number,
  trapSpotted: boolean,
  totalQuestions: number
): number {
  if (!isCorrect) return 0;
  const base = Math.ceil(100 / Math.max(1, totalQuestions));
  const comboBonus = combo >= 3 ? 6 : combo === 2 ? 3 : 0;
  const trapBonus = trapSpotted ? 5 : 0;
  return base + comboBonus + trapBonus;
}

