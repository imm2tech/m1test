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
