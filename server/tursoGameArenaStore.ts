import { getTursoClient } from './tursoDb.ts';
import type { TursoAuthUser } from './tursoStore.ts';

/**
 * Game Arena progress on Turso.
 * The whole arena profile (xp, coins, pet, best scores for every mode
 * including tower/ladder floor) used to live only in localStorage, and the
 * in-progress tower run lived only in component state, so an app update or
 * a new device wiped the child's progress. Both now live on Turso keyed by
 * account uid and survive deploy/restart and device changes.
 */

const MAX_JSON_BYTES = 512 * 1024;

function assertJsonSize(value: unknown): string {
  const json = JSON.stringify(value ?? null);
  if (json.length > MAX_JSON_BYTES) {
    throw Object.assign(new Error('ข้อมูลเกมใหญ่เกินไป'), { status: 413 });
  }
  return json;
}


const ACCESSORY_IDS = new Set([
  'scholar_cap', 'science_goggles', 'hero_cape', 'onet_crown', 'lucky_star', 'headset_pro',
]);
const BADGE_IDS = new Set([
  'first-blood', 'combo-master', 'boss-slayer', 'onet-champion', 'speed-runner',
  'tower-climber', 'tower-legend', 'match-blitz-pro', 'bomb-defuser', 'castle-defender',
  'maze-explorer', 'sky-racer', 'alchemy-master', 'island-legend', 'starlight-commander',
  'chrono-conductor', 'abyssal-explorer', 'volcano-conqueror', 'cloud-glider-ace',
  'arena-all-rounder',
]);
const BOSS_IDS = new Set([
  'boss-onet-guardian', 'boss-math-dragon', 'boss-science-octopus',
  'boss-thai-knight', 'boss-english-captain', 'boss-m1-grand',
]);
const QUEST_DEFS = [
  { id: 'dq-correct-5', target: 5, rewardCoins: 60, rewardXp: 70 },
  { id: 'dq-combo-3', target: 3, rewardCoins: 80, rewardXp: 90 },
  { id: 'dq-finish-run', target: 1, rewardCoins: 110, rewardXp: 120 },
] as const;
const ARENA_RUN_MODES = new Set(['tower']);

function num(value: unknown, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(max, Math.floor(value)))
    : 0;
}
function str(value: unknown, maxLen: number): string {
  return typeof value === 'string' ? value.slice(0, maxLen) : '';
}
function dateKey(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

/**
 * Whitelist + clamp the client-supplied arena profile. The profile is
 * client-authoritative by design (offline play), but unbounded values
 * (coins: 1e9, negative counts, unknown ids) must not persist or sync
 * to other devices.
 */
export function sanitizeGameArenaProfile(raw: Record<string, unknown>): Record<string, unknown> {
  const powerUps = (raw.powerUps ?? {}) as Record<string, unknown>;
  const bossDefeats: Record<string, number> = {};
  for (const [k, v] of Object.entries((raw.bossDefeats ?? {}) as Record<string, unknown>)) {
    if (BOSS_IDS.has(k)) bossDefeats[k] = num(v, 100000);
  }
  const bossStars: Record<string, number> = {};
  for (const [k, v] of Object.entries((raw.bossStars ?? {}) as Record<string, unknown>)) {
    if (BOSS_IDS.has(k) && (v === 1 || v === 2 || v === 3)) bossStars[k] = v;
  }
  const owned = Array.isArray(raw.ownedAccessories)
    ? Array.from(new Set(raw.ownedAccessories.filter((id): id is string => typeof id === 'string' && ACCESSORY_IDS.has(id))))
    : [];
  const questsRaw = Array.isArray(raw.dailyQuests) ? raw.dailyQuests : [];
  const dailyQuests = QUEST_DEFS.map((def) => {
    const found = questsRaw.find(
      (q): q is Record<string, unknown> =>
        Boolean(q) && typeof q === 'object' && (q as Record<string, unknown>).id === def.id
    );
    return {
      id: def.id,
      target: def.target,
      rewardCoins: def.rewardCoins,
      rewardXp: def.rewardXp,
      progress: Math.min(def.target, num(found?.progress, def.target)),
      claimed: found?.claimed === true,
    };
  });
  const totalCorrect = num(raw.totalArenaCorrect, 10_000_000);
  return {
    xp: num(raw.xp, 10_000_000),
    coins: num(raw.coins, 1_000_000),
    petName: str(raw.petName, 24) || 'น้องส้มนักปราชญ์',
    petMood: ['happy', 'excited', 'cheering', 'proud'].includes(String(raw.petMood)) ? raw.petMood : 'happy',
    petAffection: num(raw.petAffection, 100),
    petXpBoostRuns: num(raw.petXpBoostRuns, 5),
    equippedAccessory:
      typeof raw.equippedAccessory === 'string' && ACCESSORY_IDS.has(raw.equippedAccessory)
        ? raw.equippedAccessory
        : null,
    ownedAccessories: owned,
    powerUps: {
      fiftyFifty: num(powerUps.fiftyFifty, 999),
      heartTimeBoost: num(powerUps.heartTimeBoost, 999),
      hintRadar: num(powerUps.hintRadar, 999),
    },
    bossDefeats,
    bossStars,
    totalArenaCorrect: totalCorrect,
    totalArenaAnswered: Math.max(totalCorrect, num(raw.totalArenaAnswered, 10_000_000)),
    bestCombo: num(raw.bestCombo, 100000),
    bestBlitzScore: num(raw.bestBlitzScore, 1000000),
    bestTowerFloor: num(raw.bestTowerFloor, 100000),
    bestMatchScore: num(raw.bestMatchScore, 1000000),
    bestBombScore: num(raw.bestBombScore, 1000000),
    bestCastleWave: num(raw.bestCastleWave, 100000),
    bestMazeFloor: num(raw.bestMazeFloor, 100000),
    bestAirshipScore: num(raw.bestAirshipScore, 1000000),
    bestAlchemyScore: num(raw.bestAlchemyScore, 1000000),
    bestIslandScore: num(raw.bestIslandScore, 1000000),
    bestStarlightScore: num(raw.bestStarlightScore, 1000000),
    bestChronoScore: num(raw.bestChronoScore, 1000000),
    bestReefScore: num(raw.bestReefScore, 1000000),
    bestVolcanoScore: num(raw.bestVolcanoScore, 1000000),
    bestCloudScore: num(raw.bestCloudScore, 1000000),
    lastDailyChestDate: dateKey(raw.lastDailyChestDate),
    dailyChestOpensToday: num(raw.dailyChestOpensToday, 3),
    chestsOpened: num(raw.chestsOpened, 1000000),
    dailyQuestDate: dateKey(raw.dailyQuestDate) ?? '',
    dailyQuests,
    unlockedBadges: Array.isArray(raw.unlockedBadges)
      ? Array.from(new Set(raw.unlockedBadges.filter((id): id is string => typeof id === 'string' && BADGE_IDS.has(id))))
      : [],
    updatedAt: str(raw.updatedAt, 40),
  };
}

function sanitizeTowerRun(raw: Record<string, unknown>): Record<string, unknown> {
  const questions = Array.isArray(raw.questions) ? raw.questions.slice(0, 25) : [];
  const correctCount = num(raw.correctCount, 10000);
  return {
    subjectFilter: str(raw.subjectFilter, 32),
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId.slice(0, 128) : null,
    isOfflineRun: raw.isOfflineRun === true,
    questions,
    currentIdx: Math.min(num(raw.currentIdx, 10000), Math.max(0, questions.length - 1)),
    floor: Math.max(1, num(raw.floor, 10000)),
    floorsCleared: num(raw.floorsCleared, 10000),
    hearts: num(raw.hearts, 10),
    combo: num(raw.combo, 10000),
    maxCombo: num(raw.maxCombo, 10000),
    correctCount,
    totalAnswered: Math.max(correctCount, num(raw.totalAnswered, 10000)),
    vaultCoins: num(raw.vaultCoins, 120),
    vaultXp: num(raw.vaultXp, 180),
    multiplier: Math.max(1, Math.min(2, typeof raw.multiplier === 'number' && Number.isFinite(raw.multiplier) ? raw.multiplier : 1)),
  };
}

export async function getGameArenaProfile(user: TursoAuthUser) {
  const db = getTursoClient();
  const res = await db.execute({
    sql: 'SELECT data_json, updated_at FROM game_arena_profiles WHERE uid = ?',
    args: [user.id],
  });
  const row = res.rows[0] as unknown as { data_json: string; updated_at: string } | undefined;
  if (!row) return { profile: null, updatedAt: null };
  try {
    return { profile: JSON.parse(row.data_json), updatedAt: row.updated_at };
  } catch {
    return { profile: null, updatedAt: null };
  }
}

export async function saveGameArenaProfile(user: TursoAuthUser, body: { profile?: unknown }) {
  if (!body?.profile || typeof body.profile !== 'object' || Array.isArray(body.profile)) {
    throw Object.assign(new Error('ไม่พบข้อมูลโปรไฟล์เกม'), { status: 400 });
  }
  const db = getTursoClient();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO game_arena_profiles (uid, data_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(uid) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
    args: [user.id, assertJsonSize(sanitizeGameArenaProfile(body.profile as Record<string, unknown>)), now],
  });
  return { ok: true, updatedAt: now };
}

export async function getGameArenaRun(user: TursoAuthUser, mode: string) {
  const db = getTursoClient();
  const res = await db.execute({
    sql: 'SELECT data_json, updated_at FROM game_arena_runs WHERE uid = ? AND mode = ?',
    args: [user.id, mode],
  });
  const row = res.rows[0] as unknown as { data_json: string; updated_at: string } | undefined;
  if (!row) return { run: null, updatedAt: null };
  try {
    return { run: JSON.parse(row.data_json), updatedAt: row.updated_at };
  } catch {
    return { run: null, updatedAt: null };
  }
}

export async function saveGameArenaRun(
  user: TursoAuthUser,
  mode: string,
  body: { run?: unknown }
) {
  if (!ARENA_RUN_MODES.has(mode)) {
    throw Object.assign(new Error('โหมดเกมนี้ไม่รองรับการบันทึกความคืบหน้า'), { status: 400 });
  }
  if (!body?.run || typeof body.run !== 'object' || Array.isArray(body.run)) {
    throw Object.assign(new Error('ไม่พบข้อมูลรอบเกม'), { status: 400 });
  }
  const db = getTursoClient();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO game_arena_runs (uid, mode, data_json, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(uid, mode) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
    args: [user.id, mode, assertJsonSize(sanitizeTowerRun(body.run as Record<string, unknown>)), now],
  });
  return { ok: true, updatedAt: now };
}

export async function clearGameArenaRun(user: TursoAuthUser, mode: string) {
  const db = getTursoClient();
  await db.execute({
    sql: 'DELETE FROM game_arena_runs WHERE uid = ? AND mode = ?',
    args: [user.id, mode],
  });
  return { ok: true };
}
