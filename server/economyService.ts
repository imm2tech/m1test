import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getBangkokDateKey, bangkokStartOfDayMs, bangkokEndOfDayMs } from '../src/lib/dateUtils.ts';

export const MAX_DAILY_COINS = 600;
export const MAX_DAILY_XP = 900;
export const MAX_DAILY_CHESTS = 3;

export interface WalletInventory {
  fiftyFifty: number;
  timeFreeze: number;
  hintRadar: number;
  shield: number;
}

export interface WalletEquipped {
  skin: string;
  frame: string;
  pet: string;
}

export interface ServerWalletDto {
  userId: string;
  coins: number;
  xp: number;
  level: number;
  nextLevelXp: number;
  inventory: WalletInventory;
  ownedCosmetics: string[];
  equipped: WalletEquipped;
  dailyCoinsEarned: number;
  dailyCoinsRemaining: number;
  dailyXpEarned: number;
  dailyXpRemaining: number;
  dailyCaps: {
    maxCoins: number;
    maxXp: number;
    maxChests: number;
  };
  chestsOpenedToday: number;
  chestsRemainingToday: number;
  bangkokDate: string;
  updatedAt: string;
}

export interface ShopItemSpec {
  id: string;
  category: 'powerup' | 'skin' | 'frame' | 'pet';
  nameTh: string;
  descriptionTh: string;
  priceCoins: number;
  powerupKey?: keyof WalletInventory;
  powerupQty?: number;
}

export const SERVER_SHOP_CATALOG: ShopItemSpec[] = [
  {
    id: 'pu_fifty_fifty',
    category: 'powerup',
    nameTh: 'ตัวช่วยตัดตัวเลือก 50:50',
    descriptionTh: 'ตัดตัวเลือกที่ผิดออก 2 ข้อ (ใช้ได้ 1 ครั้ง/รอบ)',
    priceCoins: 35,
    powerupKey: 'fiftyFifty',
    powerupQty: 1,
  },
  {
    id: 'pu_time_freeze',
    category: 'powerup',
    nameTh: 'นาฬิกาหยุดเวลา +15 วิ',
    descriptionTh: 'หยุดเวลาชั่วคราวหรือเพิ่มเวลาพิเศษในโหมดจับเวลา',
    priceCoins: 40,
    powerupKey: 'timeFreeze',
    powerupQty: 1,
  },
  {
    id: 'pu_hint_radar',
    category: 'powerup',
    nameTh: 'เรดาร์คำใบ้ (ไม่เฉลยคำตอบ)',
    descriptionTh: 'เปิดคำใบ้แนวคิดข้อที่ติดขัด',
    priceCoins: 30,
    powerupKey: 'hintRadar',
    powerupQty: 1,
  },
  {
    id: 'pu_shield',
    category: 'powerup',
    nameTh: 'โล่กันพลาด (Shield)',
    descriptionTh: 'ป้องกันดาเมจหรือเสียหัวใจ 1 ครั้งเมื่อตอบผิด',
    priceCoins: 50,
    powerupKey: 'shield',
    powerupQty: 1,
  },
  {
    id: 'skin_scholar_gold',
    category: 'skin',
    nameTh: 'ชุดเกราะนักปราชญ์ทองคำ',
    descriptionTh: 'สกินพิเศษสำหรับอวตารนักสู้แห่งความรู้',
    priceCoins: 240,
  },
  {
    id: 'skin_cyber_owl',
    category: 'skin',
    nameTh: 'ชุดอัศวินนกฮูกไซเบอร์',
    descriptionTh: 'สกินธีมดิจิทัลเรืองแสงระดับสูง',
    priceCoins: 320,
  },
  {
    id: 'skin_royal_m1',
    category: 'skin',
    nameTh: 'ชุดว่าที่เด็ก ม.1 กิฟเต็ด',
    descriptionTh: 'สกินเกียรติยศสำหรับผู้พิชิตโจทย์ยาก',
    priceCoins: 420,
  },
  {
    id: 'frame_emerald',
    category: 'frame',
    nameTh: 'กรอบมรกตแห่งปัญญา',
    descriptionTh: 'กรอบโปรไฟล์ประกายมรกตบนกระดานคะแนน',
    priceCoins: 180,
  },
  {
    id: 'frame_starlight',
    category: 'frame',
    nameTh: 'กรอบดาราจักรตำนาน',
    descriptionTh: 'กรอบโปรไฟล์ระดับตำนานสำหรับแชมป์อารีนา',
    priceCoins: 360,
  },
  {
    id: 'pet_dragon',
    category: 'pet',
    nameTh: 'มังกรน้อยนักคิด',
    descriptionTh: 'คู่หูสัตว์เลี้ยงสายพลังความรู้',
    priceCoins: 380,
  },
  {
    id: 'pet_fox',
    category: 'pet',
    nameTh: 'จิ้งจอกเก้าหางนักคำนวณ',
    descriptionTh: 'คู่หูสัตว์เลี้ยงสายความไวและตรรกะ',
    priceCoins: 300,
  },
];

export const MODE_REWARD_CAPS: Record<
  string,
  { perRunCoins: number; perRunXp: number; dailyCoins: number }
> = {
  boss_battle: { perRunCoins: 90, perRunXp: 140, dailyCoins: 220 },
  speed_blitz: { perRunCoins: 80, perRunXp: 120, dailyCoins: 200 },
  match_blitz: { perRunCoins: 75, perRunXp: 110, dailyCoins: 180 },
  tower_climb: { perRunCoins: 100, perRunXp: 150, dailyCoins: 240 },
  treasure_hunt: { perRunCoins: 85, perRunXp: 130, dailyCoins: 200 },
  castle_defense: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  maze_escape: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  airship_race: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  alchemy_forge: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  treasure_island: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  starlight_shield: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  chrono_express: { perRunCoins: 95, perRunXp: 145, dailyCoins: 220 },
  deep_sea_reef: { perRunCoins: 110, perRunXp: 160, dailyCoins: 240 },
  volcano_escape: { perRunCoins: 110, perRunXp: 165, dailyCoins: 240 },
  cloud_glider: { perRunCoins: 110, perRunXp: 165, dailyCoins: 240 },
  pvp_1v1: { perRunCoins: 110, perRunXp: 160, dailyCoins: 280 },
  cross_grade_duel: { perRunCoins: 70, perRunXp: 100, dailyCoins: 140 },
  bomb_defusal: { perRunCoins: 70, perRunXp: 100, dailyCoins: 140 },
  classroom_tournament: { perRunCoins: 130, perRunXp: 190, dailyCoins: 300 },
  team_2v2: { perRunCoins: 110, perRunXp: 160, dailyCoins: 280 },
  ai_boss_coop: { perRunCoins: 120, perRunXp: 175, dailyCoins: 280 },
  daily_pretest: { perRunCoins: 30, perRunXp: 45, dailyCoins: 30 },
  exam: { perRunCoins: 90, perRunXp: 140, dailyCoins: 260 },
  treasure_chest: { perRunCoins: 90, perRunXp: 90, dailyCoins: 270 },
  daily_quest: { perRunCoins: 50, perRunXp: 75, dailyCoins: 150 },
  quest_claim: { perRunCoins: 150, perRunXp: 150, dailyCoins: 300 },
  game_goal_bonus: { perRunCoins: 300, perRunXp: 0, dailyCoins: 300 },
  math_foundation_bonus: { perRunCoins: 150, perRunXp: 150, dailyCoins: 300 },
  english_foundation_bonus: { perRunCoins: 150, perRunXp: 150, dailyCoins: 300 },
  science_foundation_bonus: { perRunCoins: 150, perRunXp: 150, dailyCoins: 300 },
};

export interface RewardBreakdownItem {
  label: string;
  coins: number;
}

export function capNoticeThForReason(
  cappedReason: string | null | undefined,
  sourceType?: string
): string | null {
  if (!cappedReason) return null;
  const cap = sourceType ? MODE_REWARD_CAPS[sourceType] : undefined;
  switch (cappedReason) {
    case 'PER_RUN_CAP':
      return cap
        ? `เพดานต่อรอบ: สูงสุด ${cap.perRunCoins} เหรียญ · ${cap.perRunXp} XP ต่อรอบ (รวมโบนัสคู่หู)`
        : 'เพดานรางวัลต่อรอบของโหมดนี้';
    case 'MODE_DAILY_CAP_REACHED':
      return cap
        ? `เพดานรายวันของโหมดนี้: สูงสุด ${cap.dailyCoins} เหรียญ/วัน`
        : 'เพดานเหรียญรายวันของโหมดนี้';
    case 'DAILY_600_COIN_CAP_REACHED':
      return 'เพดานเหรียญรวมรายวัน: สูงสุด 600 เหรียญ/วัน';
    case 'DAILY_900_XP_CAP_REACHED':
      return 'เพดาน XP รวมรายวัน: สูงสุด 900 XP/วัน';
    case 'DIMINISHING_RETURNS_60PCT':
      return 'เล่นซ้ำโหมดเดิมวันนี้รอบที่ 4 เป็นต้นไป: รางวัลลดเหลือ 60%';
    case 'DIMINISHING_RETURNS_30PCT':
      return 'เล่นซ้ำโหมดเดิมวันนี้รอบที่ 7 เป็นต้นไป: รางวัลลดเหลือ 30%';
    case 'LEGACY_HISTORY_CAP':
      return 'เพดานประวัติรางวัลเดิม (ตัดยอดที่บันทึกไว้เกินเพดาน)';
    default:
      return null;
  }
}

/**
 * Breakdown items must sum EXACTLY to the coins that entered the wallet.
 * Raw sub-items stay visible; a cap cut becomes one explicit negative line
 * (244+45+12 capped at 200 -> 244+45+12-101 = 200).
 */
export function reconcileBreakdownToGranted(
  breakdown: RewardBreakdownItem[] | null | undefined,
  grantedCoins: number,
  capLabel?: string | null
): RewardBreakdownItem[] {
  const granted = Math.round(Number(grantedCoins) || 0);
  const items = (breakdown ?? [])
    .filter((b) => b && typeof b.label === 'string' && Number.isFinite(Number(b.coins)))
    .map((b) => ({ label: String(b.label).slice(0, 120), coins: Math.round(Number(b.coins)) }));
  const sum = items.reduce((acc, b) => acc + b.coins, 0);
  if (items.length === 0) {
    return granted !== 0 ? [{ label: 'รางวัลที่เข้ากระเป๋า', coins: granted }] : [];
  }
  if (sum === granted) return items;
  const diff = granted - sum;
  return [
    ...items,
    {
      label:
        capLabel ??
        (diff < 0
          ? 'ตัดตามเพดานรางวัล (ยอดที่เข้ากระเป๋าจริง)'
          : 'ปรับยอดให้ตรงเหรียญที่เข้ากระเป๋าจริง'),
      coins: diff,
    },
  ];
}

/** Normalize a stored breakdown_json (array, or legacy grant object) for display. */
export function normalizeStoredBreakdown(
  raw: unknown,
  deltaCoins: number
): { breakdown: RewardBreakdownItem[] | null; capNoticeTh: string | null } {
  const parsed = typeof raw === 'string' ? safeJsonParse<unknown>(raw, null) : raw;
  if (Array.isArray(parsed)) {
    const items = parsed as RewardBreakdownItem[];
    const sum = items.reduce((acc, b) => acc + (Number(b?.coins) || 0), 0);
    if (sum === deltaCoins) return { breakdown: items, capNoticeTh: null };
    // Legacy rows: activity route clamped delta to 200/300 but kept raw
    // sub-items, so the history never added up and showed no cap label.
    const notice = capNoticeThForReason('LEGACY_HISTORY_CAP');
    return {
      breakdown: reconcileBreakdownToGranted(items, deltaCoins, notice),
      capNoticeTh: notice,
    };
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const reason = typeof obj.cappedReason === 'string' ? obj.cappedReason : null;
    const notice = capNoticeThForReason(reason);
    const items = Array.isArray(obj.items) ? (obj.items as RewardBreakdownItem[]) : null;
    if (items) {
      return { breakdown: reconcileBreakdownToGranted(items, deltaCoins, notice), capNoticeTh: notice };
    }
    if (notice && Number(obj.requestedCoins) > deltaCoins) {
      return {
        breakdown: reconcileBreakdownToGranted(
          [{ label: 'รางวัลก่อนตัดเพดาน', coins: Number(obj.requestedCoins) || 0 }],
          deltaCoins,
          notice
        ),
        capNoticeTh: notice,
      };
    }
  }
  return { breakdown: null, capNoticeTh: null };
}

export function computeLevelFromXp(xp: number): { level: number; nextLevelXp: number } {
  const safeXp = Math.max(0, Math.floor(xp));
  // Smooth quadratic progression: Lv1=0, Lv2=120, Lv3=280, Lv4=480...
  let level = 1;
  while (level < 100) {
    const reqNext = level * 100 + level * level * 20;
    if (safeXp < reqNext) {
      return { level, nextLevelXp: reqNext };
    }
    level += 1;
  }
  return { level: 100, nextLevelXp: 100 * 100 + 100 * 100 * 20 };
}

interface WalletRow {
  user_id: string;
  coins: number;
  xp: number;
  level: number;
  inventory_json: string;
  owned_cosmetics_json: string;
  equipped_json: string;
  chests_opened_date: string;
  chests_opened_count: number;
  daily_quests_date: string;
  daily_quests_claimed_json: string;
  updated_at: string;
}

const DEFAULT_INVENTORY: WalletInventory = {
  fiftyFifty: 2,
  timeFreeze: 2,
  hintRadar: 2,
  shield: 1,
};

const DEFAULT_EQUIPPED: WalletEquipped = {
  skin: 'skin_default',
  frame: 'frame_default',
  pet: 'owl',
};

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function ensureUserWallet(db: DatabaseSync, userId: string): WalletRow {
  const existing = db
    .prepare('SELECT * FROM user_wallets WHERE user_id = ?')
    .get(userId) as unknown as WalletRow | undefined;
  if (existing) return existing;

  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO user_wallets (
      user_id, coins, xp, level, inventory_json, owned_cosmetics_json, equipped_json,
      chests_opened_date, chests_opened_count, daily_quests_date, daily_quests_claimed_json, updated_at
    ) VALUES (?, 0, 0, 1, ?, ?, ?, '', 0, '', '[]', ?)
  `).run(
    userId,
    JSON.stringify(DEFAULT_INVENTORY),
    JSON.stringify(['skin_default', 'frame_default', 'owl']),
    JSON.stringify(DEFAULT_EQUIPPED),
    nowIso
  );

  return db
    .prepare('SELECT * FROM user_wallets WHERE user_id = ?')
    .get(userId) as unknown as WalletRow;
}

export function getDailyEarnedTotals(
  db: DatabaseSync,
  userId: string,
  now: Date = new Date()
): { bangkokDate: string; coinsEarned: number; xpEarned: number } {
  const bangkokDate = getBangkokDateKey(now);
  const startIso = new Date(bangkokStartOfDayMs(bangkokDate)).toISOString();
  const endIso = new Date(bangkokEndOfDayMs(bangkokDate)).toISOString();

  const row = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN delta_coins > 0 THEN delta_coins ELSE 0 END), 0) AS total_coins,
        COALESCE(SUM(CASE WHEN delta_xp > 0 THEN delta_xp ELSE 0 END), 0) AS total_xp
      FROM user_coin_ledger
      WHERE user_id = ?
        AND direction = 'EARN'
        -- Migration/admin adjustments are balance corrections, not earnings:
        -- counting a 789-coin legacy migration would exhaust the 600/day cap
        -- and zero out the student's next real reward.
        AND source_type NOT IN ('legacy_wallet_migration', 'admin_reset')
        AND created_at >= ?
        AND created_at <= ?
    `)
    .get(userId, startIso, endIso) as { total_coins: number; total_xp: number } | undefined;

  return {
    bangkokDate,
    coinsEarned: Math.max(0, Number(row?.total_coins ?? 0)),
    xpEarned: Math.max(0, Number(row?.total_xp ?? 0)),
  };
}

function getModeDailyStats(
  db: DatabaseSync,
  userId: string,
  sourceType: string,
  bangkokDate: string
): { runsToday: number; coinsToday: number } {
  const startIso = new Date(bangkokStartOfDayMs(bangkokDate)).toISOString();
  const endIso = new Date(bangkokEndOfDayMs(bangkokDate)).toISOString();
  const row = db
    .prepare(`
      SELECT
        COUNT(*) AS cnt,
        COALESCE(SUM(CASE WHEN delta_coins > 0 THEN delta_coins ELSE 0 END), 0) AS total_coins
      FROM user_coin_ledger
      WHERE user_id = ?
        AND direction = 'EARN'
        AND source_type = ?
        AND created_at >= ?
        AND created_at <= ?
    `)
    .get(userId, sourceType, startIso, endIso) as { cnt: number; total_coins: number } | undefined;

  return {
    runsToday: Number(row?.cnt ?? 0),
    coinsToday: Math.max(0, Number(row?.total_coins ?? 0)),
  };
}

export function getServerWalletDto(
  db: DatabaseSync,
  userId: string,
  now: Date = new Date()
): ServerWalletDto {
  const row = ensureUserWallet(db, userId);
  const daily = getDailyEarnedTotals(db, userId, now);
  const levelInfo = computeLevelFromXp(row.xp);
  const chestsToday = row.chests_opened_date === daily.bangkokDate ? row.chests_opened_count : 0;

  return {
    userId,
    coins: row.coins,
    xp: row.xp,
    level: levelInfo.level,
    nextLevelXp: levelInfo.nextLevelXp,
    inventory: {
      ...DEFAULT_INVENTORY,
      ...safeJsonParse<Partial<WalletInventory>>(row.inventory_json, {}),
    },
    ownedCosmetics: safeJsonParse<string[]>(row.owned_cosmetics_json, [
      'skin_default',
      'frame_default',
      'owl',
    ]),
    equipped: {
      ...DEFAULT_EQUIPPED,
      ...safeJsonParse<Partial<WalletEquipped>>(row.equipped_json, {}),
    },
    dailyCoinsEarned: daily.coinsEarned,
    dailyCoinsRemaining: Math.max(0, MAX_DAILY_COINS - daily.coinsEarned),
    dailyXpEarned: daily.xpEarned,
    dailyXpRemaining: Math.max(0, MAX_DAILY_XP - daily.xpEarned),
    dailyCaps: {
      maxCoins: MAX_DAILY_COINS,
      maxXp: MAX_DAILY_XP,
      maxChests: MAX_DAILY_CHESTS,
    },
    chestsOpenedToday: chestsToday,
    chestsRemainingToday: Math.max(0, MAX_DAILY_CHESTS - chestsToday),
    bangkokDate: daily.bangkokDate,
    updatedAt: row.updated_at,
  };
}

export interface GrantRewardInput {
  userId: string;
  displayName?: string;
  idempotencyKey: string;
  sourceType: string;
  sourceLabel: string;
  requestedCoins: number;
  requestedXp: number;
  detail?: string;
  relatedRunId?: string | null;
  abandoned?: boolean;
  answeredCount?: number;
  activeSec?: number;
  speedAlerts?: number;
  bypassMinActivityCheck?: boolean;
  breakdown?: RewardBreakdownItem[] | null;
  applyDiminishingReturns?: boolean;
  now?: Date;
}

export interface GrantRewardResult {
  duplicate: boolean;
  grantedCoins: number;
  grantedXp: number;
  requestedCoins: number;
  requestedXp: number;
  cappedReason: string | null;
  cappedReasons: string[];
  capNoticeTh: string | null;
  breakdown: RewardBreakdownItem[];
  diminishingFactor: number;
  wallet: ServerWalletDto;
  ledgerId: string | null;
}

export function grantServerReward(db: DatabaseSync, input: GrantRewardInput): GrantRewardResult {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const safeKey = input.idempotencyKey.trim().slice(0, 160);
  if (!safeKey) {
    throw new Error('idempotencyKey is required');
  }

  // Idempotency guard: never double-pay the same event/run
  const existingIdem = db
    .prepare('SELECT delta_coins, delta_xp, response_json FROM economy_idempotency WHERE idempotency_key = ?')
    .get(safeKey) as { delta_coins: number; delta_xp: number; response_json: string } | undefined;

  if (existingIdem) {
    const cached = safeJsonParse<Partial<GrantRewardResult>>(existingIdem.response_json, {});
    return {
      duplicate: true,
      grantedCoins: existingIdem.delta_coins,
      grantedXp: existingIdem.delta_xp,
      requestedCoins: cached.requestedCoins ?? existingIdem.delta_coins,
      requestedXp: cached.requestedXp ?? existingIdem.delta_xp,
      cappedReason: cached.cappedReason ?? 'ALREADY_GRANTED',
      cappedReasons: cached.cappedReasons ?? (cached.cappedReason ? [cached.cappedReason] : []),
      capNoticeTh: cached.capNoticeTh ?? capNoticeThForReason(cached.cappedReason, input.sourceType),
      breakdown: cached.breakdown ?? [],
      diminishingFactor: cached.diminishingFactor ?? 1,
      wallet: getServerWalletDto(db, input.userId, now),
      ledgerId: cached.ledgerId ?? null,
    };
  }

  const walletRow = ensureUserWallet(db, input.userId);
  const daily = getDailyEarnedTotals(db, input.userId, now);

  let rawCoins = Math.max(0, Math.floor(input.requestedCoins));
  let rawXp = Math.max(0, Math.floor(input.requestedXp));
  let cappedReason: string | null = null;
  const cappedReasons: string[] = [];
  const noteCap = (reason: string) => {
    if (!cappedReasons.includes(reason)) cappedReasons.push(reason);
    cappedReason = cappedReason ?? reason;
  };
  let diminishingFactor = 1;

  // Anti-farm zero-reward gate
  if (!input.bypassMinActivityCheck) {
    if (input.abandoned) {
      rawCoins = 0;
      rawXp = 0;
      noteCap('ABANDONED_NO_REWARD');
    } else if (typeof input.speedAlerts === 'number' && input.speedAlerts >= 3) {
      rawCoins = 0;
      rawXp = 0;
      noteCap('ANTI_SPEED_NO_REWARD');
    } else if (typeof input.answeredCount === 'number' && input.answeredCount < 3) {
      rawCoins = 0;
      rawXp = 0;
      noteCap('TOO_FEW_ANSWERS_NO_REWARD');
    } else if (typeof input.activeSec === 'number' && input.activeSec < 10) {
      rawCoins = 0;
      rawXp = 0;
      noteCap('RUN_TOO_SHORT_NO_REWARD');
    }
  }

  // Per-mode per-run & daily caps + diminishing returns
  const modeCap = MODE_REWARD_CAPS[input.sourceType] ?? {
    perRunCoins: 90,
    perRunXp: 135,
    dailyCoins: 240,
  };
  const modeStats = getModeDailyStats(db, input.userId, input.sourceType, daily.bangkokDate);

  if (rawCoins > 0 || rawXp > 0) {
    if (input.applyDiminishingReturns !== false && input.sourceType !== 'daily_pretest') {
      if (modeStats.runsToday >= 6) {
        diminishingFactor = 0.3;
      } else if (modeStats.runsToday >= 3) {
        diminishingFactor = 0.6;
      }
      if (diminishingFactor < 1) {
        rawCoins = Math.floor(rawCoins * diminishingFactor);
        rawXp = Math.floor(rawXp * diminishingFactor);
        noteCap(`DIMINISHING_RETURNS_${Math.round(diminishingFactor * 100)}PCT`);
      }
    }

    if (rawCoins > modeCap.perRunCoins) {
      rawCoins = modeCap.perRunCoins;
      noteCap('PER_RUN_CAP');
    }
    if (rawXp > modeCap.perRunXp) {
      rawXp = modeCap.perRunXp;
      noteCap('PER_RUN_CAP');
    }

    const modeDailyCoinsRemaining = Math.max(0, modeCap.dailyCoins - modeStats.coinsToday);
    if (rawCoins > modeDailyCoinsRemaining) {
      rawCoins = modeDailyCoinsRemaining;
      cappedReason = 'MODE_DAILY_CAP_REACHED';
      if (!cappedReasons.includes(cappedReason)) cappedReasons.push(cappedReason);
    }

    const globalCoinsRemaining = Math.max(0, MAX_DAILY_COINS - daily.coinsEarned);
    const globalXpRemaining = Math.max(0, MAX_DAILY_XP - daily.xpEarned);

    if (rawCoins > globalCoinsRemaining) {
      rawCoins = globalCoinsRemaining;
      cappedReason = 'DAILY_600_COIN_CAP_REACHED';
      if (!cappedReasons.includes(cappedReason)) cappedReasons.push(cappedReason);
    }
    if (rawXp > globalXpRemaining) {
      rawXp = globalXpRemaining;
      noteCap('DAILY_900_XP_CAP_REACHED');
    }
  }

  const capNoticeTh = capNoticeThForReason(cappedReason, input.sourceType);
  const reconciledBreakdown = reconcileBreakdownToGranted(
    input.breakdown,
    rawCoins,
    capNoticeTh ? `ตัดตาม${capNoticeTh}` : null
  );
  const nextCoins = Math.max(0, walletRow.coins + rawCoins);
  const nextXp = Math.max(0, walletRow.xp + rawXp);
  const { level: nextLevel } = computeLevelFromXp(nextXp);
  const ledgerId = `ecl_${crypto.randomUUID()}`;

  db.prepare(`
    UPDATE user_wallets
    SET coins = ?, xp = ?, level = ?, updated_at = ?
    WHERE user_id = ?
  `).run(nextCoins, nextXp, nextLevel, nowIso, input.userId);

  db.prepare(`
    INSERT INTO user_coin_ledger (
      id, user_id, display_name, direction, source_type, source_label,
      delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
    ) VALUES (?, ?, ?, 'EARN', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    ledgerId,
    input.userId,
    (input.displayName || '').slice(0, 80),
    (input.sourceType || 'reward').slice(0, 40),
    (input.sourceLabel || input.sourceType || 'reward').slice(0, 120),
    rawCoins,
    rawXp,
    nextCoins,
    (input.detail || '').slice(0, 400),
    JSON.stringify({
      items: reconciledBreakdown,
      requestedCoins: input.requestedCoins,
      requestedXp: input.requestedXp,
      grantedCoins: rawCoins,
      grantedXp: rawXp,
      diminishingFactor,
      cappedReason,
      cappedReasons,
      capNoticeTh,
      bangkokDate: daily.bangkokDate,
    }),
    input.relatedRunId ?? null,
    nowIso
  );

  const responseMeta = {
    cappedReason,
    cappedReasons,
    capNoticeTh,
    breakdown: reconciledBreakdown,
    requestedCoins: input.requestedCoins,
    requestedXp: input.requestedXp,
    diminishingFactor,
    ledgerId,
  };
  db.prepare(`
    INSERT INTO economy_idempotency (idempotency_key, user_id, delta_coins, delta_xp, source_type, response_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(safeKey, input.userId, rawCoins, rawXp, input.sourceType, JSON.stringify(responseMeta), nowIso);

  return {
    duplicate: false,
    grantedCoins: rawCoins,
    grantedXp: rawXp,
    requestedCoins: input.requestedCoins,
    requestedXp: input.requestedXp,
    cappedReason,
    cappedReasons,
    capNoticeTh,
    breakdown: reconciledBreakdown,
    diminishingFactor,
    wallet: getServerWalletDto(db, input.userId, now),
    ledgerId,
  };
}

export function purchaseShopItemServer(
  db: DatabaseSync,
  params: {
    userId: string;
    displayName?: string;
    itemId: string;
    idempotencyKey?: string;
    now?: Date;
  }
): { ok: boolean; item: ShopItemSpec; wallet: ServerWalletDto } {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const item = SERVER_SHOP_CATALOG.find((i) => i.id === params.itemId);
  if (!item) {
    throw new Error('ไม่พบสินค้าที่เลือกในร้านค้าเซิร์ฟเวอร์');
  }

  const idemKey = params.idempotencyKey?.trim()
    ? `shop:${params.userId}:${params.idempotencyKey.trim().slice(0, 100)}`
    : null;
  if (idemKey) {
    const existing = db
      .prepare('SELECT idempotency_key FROM economy_idempotency WHERE idempotency_key = ?')
      .get(idemKey);
    if (existing) {
      return { ok: true, item, wallet: getServerWalletDto(db, params.userId, now) };
    }
  }

  const row = ensureUserWallet(db, params.userId);
  const owned = safeJsonParse<string[]>(row.owned_cosmetics_json, ['skin_default', 'frame_default', 'owl']);
  const inv: WalletInventory = {
    ...DEFAULT_INVENTORY,
    ...safeJsonParse<Partial<WalletInventory>>(row.inventory_json, {}),
  };

  if (item.category !== 'powerup' && owned.includes(item.id)) {
    throw new Error('คุณมีไอเทมนี้ในกระเป๋าอยู่แล้ว');
  }
  if (row.coins < item.priceCoins) {
    throw new Error(`เหรียญไม่เพียงพอ (ต้องการ ${item.priceCoins} เหรียญ แต่มี ${row.coins} เหรียญ)`);
  }

  const nextCoins = row.coins - item.priceCoins;
  if (nextCoins < 0) {
    throw new Error('ยอดเหรียญไม่สามารถติดลบได้');
  }

  if (item.category === 'powerup' && item.powerupKey) {
    inv[item.powerupKey] = Math.min(99, (inv[item.powerupKey] || 0) + (item.powerupQty || 1));
  } else {
    owned.push(item.id);
  }

  db.prepare(`
    UPDATE user_wallets
    SET coins = ?, inventory_json = ?, owned_cosmetics_json = ?, updated_at = ?
    WHERE user_id = ?
  `).run(nextCoins, JSON.stringify(inv), JSON.stringify(owned), nowIso, params.userId);

  db.prepare(`
    INSERT INTO user_coin_ledger (
      id, user_id, display_name, direction, source_type, source_label,
      delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
    ) VALUES (?, ?, ?, 'SPEND', 'shop_purchase', ?, ?, 0, ?, ?, ?, NULL, ?)
  `).run(
    `ecl_${crypto.randomUUID()}`,
    params.userId,
    (params.displayName || '').slice(0, 80),
    `ซื้อไอเทม: ${item.nameTh}`,
    -item.priceCoins,
    nextCoins,
    `ซื้อ ${item.nameTh} ราคา ${item.priceCoins} เหรียญ (ตรวจสอบราคาฝั่งเซิร์ฟเวอร์)`,
    JSON.stringify({ itemId: item.id, category: item.category, serverPrice: item.priceCoins }),
    nowIso
  );

  if (idemKey) {
    db.prepare(`
      INSERT INTO economy_idempotency (idempotency_key, user_id, delta_coins, delta_xp, source_type, response_json, created_at)
      VALUES (?, ?, ?, 0, 'shop_purchase', ?, ?)
    `).run(idemKey, params.userId, -item.priceCoins, JSON.stringify({ itemId: item.id }), nowIso);
  }

  return { ok: true, item, wallet: getServerWalletDto(db, params.userId, now) };
}

export function consumeServerPowerup(
  db: DatabaseSync,
  userId: string,
  powerupKey: keyof WalletInventory
): { ok: boolean; remaining: number; wallet: ServerWalletDto } {
  const row = ensureUserWallet(db, userId);
  const inv: WalletInventory = {
    ...DEFAULT_INVENTORY,
    ...safeJsonParse<Partial<WalletInventory>>(row.inventory_json, {}),
  };
  const current = inv[powerupKey] || 0;
  if (current <= 0) {
    throw new Error('ไอเทมตัวช่วยหมดแล้ว สามารถซื้อเพิ่มได้ที่ร้านค้า');
  }
  inv[powerupKey] = current - 1;
  db.prepare('UPDATE user_wallets SET inventory_json = ?, updated_at = ? WHERE user_id = ?').run(
    JSON.stringify(inv),
    new Date().toISOString(),
    userId
  );
  return { ok: true, remaining: inv[powerupKey], wallet: getServerWalletDto(db, userId) };
}

export function equipCosmeticServer(
  db: DatabaseSync,
  userId: string,
  slot: keyof WalletEquipped,
  itemId: string
): ServerWalletDto {
  const row = ensureUserWallet(db, userId);
  const owned = safeJsonParse<string[]>(row.owned_cosmetics_json, ['skin_default', 'frame_default', 'owl']);
  if (!owned.includes(itemId)) {
    throw new Error('คุณยังไม่ได้เป็นเจ้าของไอเทมนี้');
  }
  const equipped: WalletEquipped = {
    ...DEFAULT_EQUIPPED,
    ...safeJsonParse<Partial<WalletEquipped>>(row.equipped_json, {}),
    [slot]: itemId,
  };
  db.prepare('UPDATE user_wallets SET equipped_json = ?, updated_at = ? WHERE user_id = ?').run(
    JSON.stringify(equipped),
    new Date().toISOString(),
    userId
  );
  return getServerWalletDto(db, userId);
}

export function openServerTreasureChest(
  db: DatabaseSync,
  params: { userId: string; displayName?: string; now?: Date }
): {
  ok: boolean;
  chestNumberToday: number;
  rewardCoins: number;
  rewardXp: number;
  bonusPowerup: keyof WalletInventory | null;
  rarity: 'COMMON' | 'RARE' | 'EPIC';
  wallet: ServerWalletDto;
} {
  const now = params.now ?? new Date();
  const bangkokDate = getBangkokDateKey(now);
  const row = ensureUserWallet(db, params.userId);
  const openedToday = row.chests_opened_date === bangkokDate ? row.chests_opened_count : 0;

  if (openedToday >= MAX_DAILY_CHESTS) {
    throw new Error(`เปิดหีบสมบัติครบโควตาสูงสุด ${MAX_DAILY_CHESTS} หีบ/วันแล้ว กลับมาใหม่พรุ่งนี้นะ`);
  }

  // Server-authoritative RNG
  const roll = crypto.randomInt(1, 101);
  const rarity: 'COMMON' | 'RARE' | 'EPIC' = roll >= 90 ? 'EPIC' : roll >= 60 ? 'RARE' : 'COMMON';
  const rawCoins = rarity === 'EPIC' ? 45 : rarity === 'RARE' ? 28 : 15;
  const rawXp = rarity === 'EPIC' ? 50 : rarity === 'RARE' ? 30 : 18;
  const bonusKeys: Array<keyof WalletInventory> = ['fiftyFifty', 'timeFreeze', 'hintRadar', 'shield'];
  const bonusPowerup = rarity === 'EPIC' ? bonusKeys[crypto.randomInt(0, bonusKeys.length)] : null;

  const nextCount = openedToday + 1;
  const inv: WalletInventory = {
    ...DEFAULT_INVENTORY,
    ...safeJsonParse<Partial<WalletInventory>>(row.inventory_json, {}),
  };
  if (bonusPowerup) {
    inv[bonusPowerup] = Math.min(99, (inv[bonusPowerup] || 0) + 1);
  }

  db.prepare(`
    UPDATE user_wallets
    SET chests_opened_date = ?, chests_opened_count = ?, inventory_json = ?, updated_at = ?
    WHERE user_id = ?
  `).run(bangkokDate, nextCount, JSON.stringify(inv), now.toISOString(), params.userId);

  const grant = grantServerReward(db, {
    userId: params.userId,
    displayName: params.displayName,
    idempotencyKey: `chest:${params.userId}:${bangkokDate}:${nextCount}`,
    sourceType: 'treasure_chest',
    sourceLabel: `หีบสมบัติเซิร์ฟเวอร์ #${nextCount} (${rarity})`,
    requestedCoins: rawCoins,
    requestedXp: rawXp,
    detail: `เปิดหีบสมบัติรายวันครั้งที่ ${nextCount}/${MAX_DAILY_CHESTS} (RNG ฝั่งเซิร์ฟเวอร์)`,
    bypassMinActivityCheck: true,
    applyDiminishingReturns: false,
    now,
  });

  return {
    ok: true,
    chestNumberToday: nextCount,
    rewardCoins: grant.grantedCoins,
    rewardXp: grant.grantedXp,
    bonusPowerup,
    rarity,
    wallet: grant.wallet,
  };
}

export interface ServerDailyQuestStatus {
  id: string;
  titleTh: string;
  target: number;
  progress: number;
  completed: boolean;
  claimed: boolean;
  rewardCoins: number;
  rewardXp: number;
}

export function getServerDailyQuests(
  db: DatabaseSync,
  userId: string,
  now: Date = new Date()
): ServerDailyQuestStatus[] {
  const bangkokDate = getBangkokDateKey(now);
  const startIso = new Date(bangkokStartOfDayMs(bangkokDate)).toISOString();
  const endIso = new Date(bangkokEndOfDayMs(bangkokDate)).toISOString();
  const row = ensureUserWallet(db, userId);
  const claimedIds =
    row.daily_quests_date === bangkokDate
      ? safeJsonParse<string[]>(row.daily_quests_claimed_json, [])
      : [];

  const pretestRow = db
    .prepare(
      'SELECT COUNT(*) AS cnt FROM daily_pretest_passes WHERE student_user_id = ? AND bangkok_date = ? AND passed = 1'
    )
    .get(userId, bangkokDate) as { cnt: number };

  const gameRunsRow = db
    .prepare(
      'SELECT COUNT(*) AS cnt FROM user_game_runs WHERE user_id = ? AND completed_at >= ? AND completed_at <= ?'
    )
    .get(userId, startIso, endIso) as { cnt: number };

  const examRunsRow = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM secure_exam_sessions WHERE owner_user_id = ? AND status = 'completed' AND completed_at >= ? AND completed_at <= ?"
    )
    .get(userId, startIso, endIso) as { cnt: number };

  const pretestDone = Math.min(1, Number(pretestRow?.cnt ?? 0));
  const gamesDone = Number(gameRunsRow?.cnt ?? 0);
  const examsDone = Number(examRunsRow?.cnt ?? 0);

  return [
    {
      id: 'q_daily_pretest',
      titleTh: 'ผ่าน Daily Pretest 20 ข้อวันนี้',
      target: 1,
      progress: pretestDone,
      completed: pretestDone >= 1,
      claimed: claimedIds.includes('q_daily_pretest'),
      rewardCoins: 30,
      rewardXp: 45,
    },
    {
      id: 'q_play_2_games',
      titleTh: 'เล่นโหมดเกมความรู้จบ 2 รอบวันนี้',
      target: 2,
      progress: Math.min(2, gamesDone),
      completed: gamesDone >= 2,
      claimed: claimedIds.includes('q_play_2_games'),
      rewardCoins: 40,
      rewardXp: 60,
    },
    {
      id: 'q_complete_exam',
      titleTh: 'ส่งชุดข้อสอบจบอย่างน้อย 1 ชุดวันนี้',
      target: 1,
      progress: Math.min(1, examsDone),
      completed: examsDone >= 1,
      claimed: claimedIds.includes('q_complete_exam'),
      rewardCoins: 50,
      rewardXp: 75,
    },
  ];
}

export function claimServerDailyQuest(
  db: DatabaseSync,
  params: { userId: string; displayName?: string; questId: string; now?: Date }
): { ok: boolean; grantedCoins: number; grantedXp: number; wallet: ServerWalletDto } {
  const now = params.now ?? new Date();
  const bangkokDate = getBangkokDateKey(now);
  const quests = getServerDailyQuests(db, params.userId, now);
  const targetQuest = quests.find((q) => q.id === params.questId);
  if (!targetQuest) {
    throw new Error('ไม่พบภารกิจรายวันที่ต้องการรับรางวัล');
  }
  if (!targetQuest.completed) {
    throw new Error('ภารกิจนี้ยังไม่สำเร็จตามเงื่อนไขฝั่งเซิร์ฟเวอร์');
  }
  if (targetQuest.claimed) {
    throw new Error('รับรางวัลภารกิจนี้ของวันนี้ไปแล้ว');
  }

  const row = ensureUserWallet(db, params.userId);
  const claimedIds =
    row.daily_quests_date === bangkokDate
      ? safeJsonParse<string[]>(row.daily_quests_claimed_json, [])
      : [];
  const nextClaimed = Array.from(new Set([...claimedIds, targetQuest.id]));

  db.prepare(
    'UPDATE user_wallets SET daily_quests_date = ?, daily_quests_claimed_json = ?, updated_at = ? WHERE user_id = ?'
  ).run(bangkokDate, JSON.stringify(nextClaimed), now.toISOString(), params.userId);

  const grant = grantServerReward(db, {
    userId: params.userId,
    displayName: params.displayName,
    idempotencyKey: `quest:${params.userId}:${bangkokDate}:${targetQuest.id}`,
    sourceType: 'daily_quest',
    sourceLabel: `ภารกิจรายวัน: ${targetQuest.titleTh}`,
    requestedCoins: targetQuest.rewardCoins,
    requestedXp: targetQuest.rewardXp,
    detail: `ยืนยันความสำเร็จภารกิจฝั่งเซิร์ฟเวอร์วันที่ ${bangkokDate}`,
    bypassMinActivityCheck: true,
    applyDiminishingReturns: false,
    now,
  });

  return {
    ok: true,
    grantedCoins: grant.grantedCoins,
    grantedXp: grant.grantedXp,
    wallet: grant.wallet,
  };
}

/**
 * One-way upward migration: game rewards historically credited only the
 * local/Turso arena profile, so it can hold more coins/XP than the server
 * wallet (e.g. profile 834 vs wallet 45). Credit the difference into the
 * wallet so every screen can read the wallet alone. Never reduces a
 * balance; calling again with the same legacy totals is a no-op.
 */
export function reconcileLegacyWallet(
  db: DatabaseSync,
  params: {
    userId: string;
    displayName?: string;
    legacyCoins: number;
    legacyXp?: number;
    now?: Date;
  }
): { migratedCoins: number; migratedXp: number; wallet: ServerWalletDto } {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const row = ensureUserWallet(db, params.userId);
  const legacyCoins = Math.min(10_000_000, Math.max(0, Math.floor(Number(params.legacyCoins) || 0)));
  const legacyXp = Math.min(10_000_000, Math.max(0, Math.floor(Number(params.legacyXp) || 0)));
  const migratedCoins = Math.max(0, legacyCoins - row.coins);
  const migratedXp = Math.max(0, legacyXp - row.xp);
  if (migratedCoins === 0 && migratedXp === 0) {
    return { migratedCoins: 0, migratedXp: 0, wallet: getServerWalletDto(db, params.userId, now) };
  }
  const nextCoins = row.coins + migratedCoins;
  const nextXp = row.xp + migratedXp;
  const { level: nextLevel } = computeLevelFromXp(nextXp);
  db.prepare('UPDATE user_wallets SET coins = ?, xp = ?, level = ?, updated_at = ? WHERE user_id = ?').run(
    nextCoins,
    nextXp,
    nextLevel,
    nowIso,
    params.userId
  );
  db.prepare(`
    INSERT INTO user_coin_ledger (
      id, user_id, display_name, direction, source_type, source_label,
      delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
    ) VALUES (?, ?, ?, 'EARN', 'legacy_wallet_migration', ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    `ecl_${crypto.randomUUID()}`,
    params.userId,
    (params.displayName || '').slice(0, 80),
    'ย้ายยอดเหรียญเดิมจากโปรไฟล์เกมเข้ากระเป๋าเซิร์ฟเวอร์',
    migratedCoins,
    migratedXp,
    nextCoins,
    `ยอดเดิมในโปรไฟล์เกม ${legacyCoins} เหรียญ · กระเป๋าเซิร์ฟเวอร์เดิม ${row.coins} เหรียญ · ย้ายส่วนต่างเข้าโดยไม่ลดยอดเดิม`,
    JSON.stringify({
      items: [
        { label: 'ยอดเหรียญเดิมในโปรไฟล์เกม', coins: legacyCoins },
        { label: 'หักยอดที่มีอยู่แล้วในกระเป๋าเซิร์ฟเวอร์', coins: -row.coins },
      ],
      requestedCoins: migratedCoins,
      grantedCoins: migratedCoins,
      cappedReason: null,
      capNoticeTh: null,
    }),
    nowIso
  );
  return { migratedCoins, migratedXp, wallet: getServerWalletDto(db, params.userId, now) };
}

/** Spend from the server wallet (shop/pet/chest fee). Actual delta is ledgered. */
export function spendServerCoins(
  db: DatabaseSync,
  params: {
    userId: string;
    displayName?: string;
    sourceType: string;
    sourceLabel: string;
    amountCoins: number;
    detail?: string;
    breakdown?: RewardBreakdownItem[] | null;
    now?: Date;
  }
): { spentCoins: number; wallet: ServerWalletDto; ledgerId: string } {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const row = ensureUserWallet(db, params.userId);
  const requested = Math.max(0, Math.floor(Number(params.amountCoins) || 0));
  const spentCoins = Math.min(row.coins, requested);
  const nextCoins = row.coins - spentCoins;
  const ledgerId = `ecl_${crypto.randomUUID()}`;
  db.prepare('UPDATE user_wallets SET coins = ?, updated_at = ? WHERE user_id = ?').run(
    nextCoins,
    nowIso,
    params.userId
  );
  db.prepare(`
    INSERT INTO user_coin_ledger (
      id, user_id, display_name, direction, source_type, source_label,
      delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
    ) VALUES (?, ?, ?, 'SPEND', ?, ?, ?, 0, ?, ?, ?, NULL, ?)
  `).run(
    ledgerId,
    params.userId,
    (params.displayName || '').slice(0, 80),
    (params.sourceType || 'shop_purchase').slice(0, 40),
    (params.sourceLabel || params.sourceType).slice(0, 120),
    -spentCoins,
    nextCoins,
    (params.detail || '').slice(0, 400),
    JSON.stringify({
      items: reconcileBreakdownToGranted(params.breakdown, -spentCoins),
      requestedCoins: -requested,
      grantedCoins: -spentCoins,
      cappedReason: spentCoins < requested ? 'INSUFFICIENT_WALLET_BALANCE' : null,
      capNoticeTh: spentCoins < requested ? 'เหรียญในกระเป๋าไม่พอสำหรับรายการนี้' : null,
    }),
    nowIso
  );
  return { spentCoins, wallet: getServerWalletDto(db, params.userId, now), ledgerId };
}

/** Admin-only absolute set (coin reset). Returns delta vs the wallet itself. */
export function setServerWalletCoinsForAdmin(
  db: DatabaseSync,
  userId: string,
  targetCoins: number
): { wallet: ServerWalletDto; deltaFromWallet: number } {
  const row = ensureUserWallet(db, userId);
  const target = Math.max(0, Math.floor(Number(targetCoins) || 0));
  db.prepare('UPDATE user_wallets SET coins = ?, updated_at = ? WHERE user_id = ?').run(
    target,
    new Date().toISOString(),
    userId
  );
  return { wallet: getServerWalletDto(db, userId), deltaFromWallet: target - row.coins };
}
