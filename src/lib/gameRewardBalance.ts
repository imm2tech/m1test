// Per-run reward caps mirrored from server MODE_REWARD_CAPS (economyService.ts).
// Client summary, local profile credit, ledger and server request must all use
// these caps so the number shown to the student equals what is granted.
// Pet (evo) bonus counts INSIDE the cap, never on top of it.
export const GAME_REWARD_CAPS: Record<string, { perRunCoins: number; perRunXp: number; dailyCoins: number }> = {
  boss_battle: { perRunCoins: 90, perRunXp: 140, dailyCoins: 220 },
  speed_blitz: { perRunCoins: 80, perRunXp: 120, dailyCoins: 200 },
  match_blitz: { perRunCoins: 75, perRunXp: 110, dailyCoins: 180 },
  tower_climb: { perRunCoins: 100, perRunXp: 150, dailyCoins: 240 },
  bomb_defusal: { perRunCoins: 70, perRunXp: 100, dailyCoins: 140 },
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
  quest_claim: { perRunCoins: 150, perRunXp: 150, dailyCoins: 300 },
  game_goal_bonus: { perRunCoins: 300, perRunXp: 0, dailyCoins: 300 },
  treasure_chest: { perRunCoins: 90, perRunXp: 90, dailyCoins: 270 },
};

export interface ClampedGameReward {
  coins: number;
  xp: number;
  capped: boolean;
  noticeTh: string | null;
}

export function clampGameReward(sourceType: string, coins: number, xp: number): ClampedGameReward {
  const cap = GAME_REWARD_CAPS[sourceType] ?? { perRunCoins: 90, perRunXp: 135, dailyCoins: 240 };
  const safeCoins = Math.max(0, Math.round(coins));
  const safeXp = Math.max(0, Math.round(xp));
  const finalCoins = Math.min(cap.perRunCoins, safeCoins);
  const finalXp = Math.min(cap.perRunXp, safeXp);
  const capped = finalCoins < safeCoins || finalXp < safeXp;
  return {
    coins: finalCoins,
    xp: finalXp,
    capped,
    noticeTh: capped
      ? `ถึงเพดานรางวัลต่อรอบของโหมดนี้แล้ว (สูงสุด ${cap.perRunCoins} เหรียญ · ${cap.perRunXp} XP รวมโบนัสคู่หู) เล่นซ้ำวันเดียวกันรอบที่ 4 เป็นต้นไปรางวัลลดเหลือ 60% รอบที่ 7 เป็นต้นไปเหลือ 30%`
      : null,
  };
}

export interface RewardBreakdownItem {
  label: string;
  coins: number;
}

/** Thai label for every server cap reason (economyService cappedReason). */
export function capNoticeThForReason(
  cappedReason: string | null | undefined,
  sourceType?: string
): string | null {
  if (!cappedReason) return null;
  const cap = sourceType ? GAME_REWARD_CAPS[sourceType] : undefined;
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
 * Make breakdown items sum EXACTLY to the coins that actually entered the
 * wallet. Raw sub-items stay visible; when a cap cut the total, one explicit
 * negative adjustment line carries the difference (e.g. 244+45+12 with a
 * 200-coin cap becomes 244+45+12-101 = 200) instead of silently showing
 * sub-items that add up to more than the granted amount.
 */
export function reconcileBreakdownToGranted(
  breakdown: RewardBreakdownItem[] | null | undefined,
  grantedCoins: number,
  capLabel?: string | null
): RewardBreakdownItem[] {
  const granted = Math.round(Number(grantedCoins) || 0);
  const items = (breakdown ?? [])
    .filter((b) => b && typeof b.label === 'string' && Number.isFinite(Number(b.coins)))
    .map((b) => ({ label: b.label, coins: Math.round(Number(b.coins)) }));
  const sum = items.reduce((acc, b) => acc + b.coins, 0);
  if (items.length === 0) {
    return granted !== 0 ? [{ label: 'รางวัลที่เข้ากระเป๋า', coins: granted }] : [];
  }
  if (sum === granted) return items;
  const diff = granted - sum;
  const label =
    capLabel ??
    (diff < 0
      ? 'ตัดตามเพดานรางวัล (ยอดที่เข้ากระเป๋าจริง)'
      : 'ปรับยอดให้ตรงเหรียญที่เข้ากระเป๋าจริง');
  return [...items, { label, coins: diff }];
}

export interface WalletSyncDecision {
  /** Balance every screen must show (server wallet after any migration). */
  displayCoins: number;
  /** Coins to credit to the server wallet first (legacy profile > wallet). */
  migrationCoins: number;
  migrationXp: number;
  needsMigration: boolean;
}

/**
 * Server wallet is the single source of truth, but a legacy local/Turso game
 * profile may hold MORE coins than the wallet (game rewards used to credit
 * only the profile: e.g. profile 834 vs wallet 45). Never show the lower
 * wallet number and never reduce the student retroactively: migrate the
 * difference UP into the wallet once, then display the wallet everywhere.
 * A stale local copy (older than the wallet's last update, e.g. coins were
 * spent on another device) must NOT resurrect coins, so migration only runs
 * when the legacy copy is at least as fresh as the wallet.
 */
export function resolveWalletSync(params: {
  serverCoins: number;
  serverXp?: number;
  serverUpdatedAt?: string | null;
  legacyCoins: number;
  legacyXp?: number;
  legacyUpdatedAt?: string | null;
  /** Wallet balance at the last successful sync on this device, if known. */
  lastSyncedCoins?: number | null;
}): WalletSyncDecision {
  const serverCoins = Math.max(0, Math.round(Number(params.serverCoins) || 0));
  const legacyCoins = Math.max(0, Math.round(Number(params.legacyCoins) || 0));
  const serverXp = Math.max(0, Math.round(Number(params.serverXp) || 0));
  const legacyXp = Math.max(0, Math.round(Number(params.legacyXp) || 0));
  const serverTs = Date.parse(params.serverUpdatedAt ?? '') || 0;
  const legacyTs = Date.parse(params.legacyUpdatedAt ?? '') || 0;
  const legacyIsFresh = legacyTs >= serverTs;
  // A copy that merely equals the last synced balance is stale (coins may
  // have been spent on another device); only growth since the last sync
  // (e.g. an offline reward) may migrate up.
  const grewSinceSync =
    params.lastSyncedCoins == null || legacyCoins > Math.max(0, Math.round(params.lastSyncedCoins));
  const migrationCoins =
    legacyIsFresh && grewSinceSync ? Math.max(0, legacyCoins - serverCoins) : 0;
  const migrationXp = legacyIsFresh ? Math.max(0, legacyXp - serverXp) : 0;
  return {
    displayCoins: serverCoins + migrationCoins,
    migrationCoins,
    migrationXp,
    needsMigration: migrationCoins > 0 || migrationXp > 0,
  };
}
