// Bomb Defusal (true/false) reward balance.
// Game points are for fun/leaderboard feel only. Coins/XP are the real
// economy reward and are capped per run here and again on the server
// (MODE_REWARD_CAPS.bomb_defusal) plus the global daily caps.
export const BOMB_PER_RUN_COIN_CAP = 70;
export const BOMB_PER_RUN_XP_CAP = 100;
export const BOMB_DAILY_COIN_CAP = 140;
// Answers faster than this are treated as spam-guessing for bonus purposes.
// Genuine fast readers of short true/false statements stay above it.
export const BOMB_MIN_READING_MS = 700;

export interface BombRewardInput {
  defusedCount: number;
  attemptedCount: number;
  speedDefuses: number;
  maxCombo: number;
  wavesCleared: number;
  /** Elapsed ms per answered question, in order. */
  answerTimesMs: number[];
  /** Raw arcade points accumulated during the run (not coins). */
  gameScore: number;
}

export interface BombReward {
  gameScore: number;
  coinsEarned: number;
  xpEarned: number;
  rawCoinsBeforeCap: number;
  capped: boolean;
  spamSuspected: boolean;
  spamAnswerCount: number;
  medianAnswerMs: number;
  noticeTh: string | null;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function computeBombReward(input: BombRewardInput): BombReward {
  const defused = Math.max(0, Math.floor(input.defusedCount));
  const attempted = Math.max(defused, Math.floor(input.attemptedCount));
  const speeds = Math.max(0, Math.min(defused, Math.floor(input.speedDefuses)));
  const waves = Math.max(0, Math.floor(input.wavesCleared));
  const combo = Math.max(0, Math.floor(input.maxCombo));

  const times = input.answerTimesMs.filter((t) => Number.isFinite(t) && t >= 0);
  const spamAnswerCount = times.filter((t) => t < BOMB_MIN_READING_MS).length;
  const medianAnswerMs = median(times);
  // Spam-guessing pattern: many sub-reading-time answers. A few fast taps
  // or a genuinely fast accurate run (median above reading time) is fine.
  const spamSuspected =
    attempted >= 10 && spamAnswerCount >= Math.max(5, Math.ceil(attempted * 0.3));

  // Balanced against other Arena modes (45-110 coins/run): true/false is
  // guessable, so a perfect 50/50 fast run lands near the 70-coin cap
  // (pet bonus included by the caller), not in the thousands.
  const baseCoins = defused * 0.6;
  const bonusCoins = spamSuspected
    ? 0
    : speeds * 0.15 + waves * 1.5 + Math.min(combo, 15) * 0.4;
  const rawCoinsBeforeCap = Math.round(baseCoins + bonusCoins);
  const coinsEarned = Math.min(BOMB_PER_RUN_COIN_CAP, rawCoinsBeforeCap);

  const rawXp = Math.round(
    defused * 1.2 + (spamSuspected ? 0 : waves * 3 + speeds * 0.3)
  );
  const xpEarned = Math.min(BOMB_PER_RUN_XP_CAP, rawXp);

  const capped = rawCoinsBeforeCap > BOMB_PER_RUN_COIN_CAP || rawXp > BOMB_PER_RUN_XP_CAP;
  const noticeTh = spamSuspected
    ? 'ตอบเร็วกว่าเวลาอ่านหลายข้อ โบนัสความไว/คอมโบ/เวฟรอบนี้ไม่นับเหรียญ ได้เฉพาะเหรียญพื้นฐาน คะแนนเกมยังนับตามปกติ'
    : capped
      ? `รางวัลรอบนี้ถึงเพดานโหมดกู้ระเบิดแล้ว (สูงสุด ${BOMB_PER_RUN_COIN_CAP} เหรียญ · ${BOMB_PER_RUN_XP_CAP} XP ต่อรอบ และ ${BOMB_DAILY_COIN_CAP} เหรียญต่อวัน) คะแนนเกมยังนับเต็มตามปกติ`
      : null;

  return {
    gameScore: Math.max(0, Math.floor(input.gameScore)),
    coinsEarned,
    xpEarned,
    rawCoinsBeforeCap,
    capped,
    spamSuspected,
    spamAnswerCount,
    medianAnswerMs,
    noticeTh,
  };
}
