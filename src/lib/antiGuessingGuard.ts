/**
 * Shared Anti-Guessing Policy & Guard Engine
 * Imported by both Express governance service and React client (ExamRunner + Game Arena).
 * Pure TypeScript — zero DOM or Node-only dependencies.
 */

export interface AntiGuessingPolicy {
  /** Master switch for the entire Anti-Guessing Protection Suite */
  enabled: boolean;
  /** Brief reading lock before choices unlock on new questions (skipped in speed drills) */
  readingLockEnabled: boolean;
  /** Base reading lock duration in seconds (0..6). Adds +1s for long passages (>140 chars). */
  readingLockSec: number;
  /** Brief reflection lock on "Next" button after answering wrong so students read the explanation */
  wrongReflectionEnabled: boolean;
  /** Wrong-answer reflection lock duration in seconds (0..10) */
  wrongReflectionSec: number;
  /** Require minimum accuracy percentage to earn bonus coins in game/quiz runs */
  accuracyGateEnabled: boolean;
  /** Minimum accuracy percent required to receive bonus coins (0..90) */
  minAccuracyForCoinsPct: number;
  /** Detect rapid clicking or repeated same-choice spam and enforce a short cooldown */
  spamGuardEnabled: boolean;
  /** Answer speed threshold in seconds considered "rapid" (1..5) */
  rapidAnswerThresholdSec: number;
  /** Cooldown seconds imposed when spam/guessing pattern is triggered (2..15) */
  spamCooldownSec: number;
}

export type AntiGuessingPresetId = 'standard' | 'strict' | 'off';

export const DEFAULT_ANTI_GUESSING_POLICY: AntiGuessingPolicy = {
  enabled: true,
  readingLockEnabled: true,
  readingLockSec: 2,
  wrongReflectionEnabled: true,
  wrongReflectionSec: 3,
  accuracyGateEnabled: true,
  minAccuracyForCoinsPct: 50,
  spamGuardEnabled: true,
  rapidAnswerThresholdSec: 2.5,
  spamCooldownSec: 5,
};

export const STRICT_ANTI_GUESSING_POLICY: AntiGuessingPolicy = {
  enabled: true,
  readingLockEnabled: true,
  readingLockSec: 3,
  wrongReflectionEnabled: true,
  wrongReflectionSec: 5,
  accuracyGateEnabled: true,
  minAccuracyForCoinsPct: 60,
  spamGuardEnabled: true,
  rapidAnswerThresholdSec: 3,
  spamCooldownSec: 8,
};

export const OFF_ANTI_GUESSING_POLICY: AntiGuessingPolicy = {
  enabled: false,
  readingLockEnabled: false,
  readingLockSec: 2,
  wrongReflectionEnabled: false,
  wrongReflectionSec: 3,
  accuracyGateEnabled: false,
  minAccuracyForCoinsPct: 50,
  spamGuardEnabled: false,
  rapidAnswerThresholdSec: 2.5,
  spamCooldownSec: 5,
};

function clampNumber(value: unknown, min: number, max: number, fallback: number, decimals = 0): number {
  const num = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  if (decimals <= 0) return Math.round(clamped);
  const factor = Math.pow(10, decimals);
  return Math.round(clamped * factor) / factor;
}

export function normalizeAntiGuessingPolicy(
  raw: unknown,
  fallback: AntiGuessingPolicy = DEFAULT_ANTI_GUESSING_POLICY,
): AntiGuessingPolicy {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : fallback.enabled,
    readingLockEnabled:
      typeof src.readingLockEnabled === 'boolean'
        ? src.readingLockEnabled
        : fallback.readingLockEnabled,
    readingLockSec: clampNumber(src.readingLockSec, 0, 6, fallback.readingLockSec, 0),
    wrongReflectionEnabled:
      typeof src.wrongReflectionEnabled === 'boolean'
        ? src.wrongReflectionEnabled
        : fallback.wrongReflectionEnabled,
    wrongReflectionSec: clampNumber(src.wrongReflectionSec, 0, 10, fallback.wrongReflectionSec, 0),
    accuracyGateEnabled:
      typeof src.accuracyGateEnabled === 'boolean'
        ? src.accuracyGateEnabled
        : fallback.accuracyGateEnabled,
    minAccuracyForCoinsPct: clampNumber(
      src.minAccuracyForCoinsPct,
      0,
      90,
      fallback.minAccuracyForCoinsPct,
      0,
    ),
    spamGuardEnabled:
      typeof src.spamGuardEnabled === 'boolean' ? src.spamGuardEnabled : fallback.spamGuardEnabled,
    rapidAnswerThresholdSec: clampNumber(
      src.rapidAnswerThresholdSec,
      1,
      5,
      fallback.rapidAnswerThresholdSec,
      1,
    ),
    spamCooldownSec: clampNumber(src.spamCooldownSec, 2, 15, fallback.spamCooldownSec, 0),
  };
}

export function detectAntiGuessingPreset(policy: AntiGuessingPolicy): AntiGuessingPresetId | 'custom' {
  if (!policy.enabled) return 'off';
  const matches = (target: AntiGuessingPolicy) =>
    policy.readingLockEnabled === target.readingLockEnabled &&
    policy.readingLockSec === target.readingLockSec &&
    policy.wrongReflectionEnabled === target.wrongReflectionEnabled &&
    policy.wrongReflectionSec === target.wrongReflectionSec &&
    policy.accuracyGateEnabled === target.accuracyGateEnabled &&
    policy.minAccuracyForCoinsPct === target.minAccuracyForCoinsPct &&
    policy.spamGuardEnabled === target.spamGuardEnabled &&
    Math.abs(policy.rapidAnswerThresholdSec - target.rapidAnswerThresholdSec) < 0.05 &&
    policy.spamCooldownSec === target.spamCooldownSec;

  if (matches(DEFAULT_ANTI_GUESSING_POLICY)) return 'standard';
  if (matches(STRICT_ANTI_GUESSING_POLICY)) return 'strict';
  return 'custom';
}

/**
 * Computes reading lock duration in milliseconds for a given question prompt.
 * Scales +1s (capped at 6s) for longer passages (>140 chars) so students have time to scan.
 */
export function computeReadingLockMs(
  questionText: string | undefined | null,
  policy: AntiGuessingPolicy,
  options?: { isSpeedDrill?: boolean },
): number {
  if (options?.isSpeedDrill) return 0;
  if (!policy.enabled || !policy.readingLockEnabled || policy.readingLockSec <= 0) return 0;
  const len = (questionText ?? '').trim().length;
  const extraSec = len > 140 ? 1 : 0;
  const totalSec = Math.min(6, policy.readingLockSec + extraSec);
  return totalSec * 1000;
}

/**
 * Computes wrong-answer reflection cooldown in milliseconds.
 */
export function computeWrongReflectionMs(policy: AntiGuessingPolicy): number {
  if (!policy.enabled || !policy.wrongReflectionEnabled || policy.wrongReflectionSec <= 0) return 0;
  return policy.wrongReflectionSec * 1000;
}

export interface CoinAccuracyGateInput {
  coins: number;
  correctCount: number;
  answeredCount: number;
  policy: AntiGuessingPolicy;
  spamFlags?: number;
}

export interface CoinAccuracyGateResult {
  finalCoins: number;
  blocked: boolean;
  accuracyPct: number;
  requiredPct: number;
  reasonTh: string | null;
}

/**
 * Evaluates whether a finished game/quiz run meets the accuracy gate to earn bonus coins.
 * Runs with fewer than 3 answered questions are not penalized (to avoid false positives on short tries).
 */
export function evaluateCoinAccuracyGate(input: CoinAccuracyGateInput): CoinAccuracyGateResult {
  const safeCoins = Math.max(0, Math.round(input.coins));
  const safeAnswered = Math.max(0, Math.round(input.answeredCount));
  const safeCorrect = Math.max(0, Math.min(safeAnswered, Math.round(input.correctCount)));
  const accuracyPct = safeAnswered > 0 ? Math.round((safeCorrect / safeAnswered) * 100) : 0;
  const requiredPct = input.policy.minAccuracyForCoinsPct;

  if (!input.policy.enabled || !input.policy.accuracyGateEnabled || requiredPct <= 0) {
    return {
      finalCoins: safeCoins,
      blocked: false,
      accuracyPct,
      requiredPct,
      reasonTh: null,
    };
  }

  if (safeAnswered >= 3 && accuracyPct < requiredPct) {
    return {
      finalCoins: 0,
      blocked: true,
      accuracyPct,
      requiredPct,
      reasonTh: `ความแม่นยำ ${accuracyPct}% ต่ำกว่าเกณฑ์รับเหรียญ (${requiredPct}%) — งดเหรียญโบนัสเพื่อป้องกันการเดาสุ่ม (ยังเก็บ XP และเฉลยได้ปกติ)`,
    };
  }

  // Additional penalty if severe rapid-spam occurred multiple times even above threshold
  if (input.policy.spamGuardEnabled && (input.spamFlags ?? 0) >= 3 && safeCoins > 0) {
    const reduced = Math.floor(safeCoins * 0.5);
    return {
      finalCoins: reduced,
      blocked: true,
      accuracyPct,
      requiredPct,
      reasonTh: `ตรวจพบการกดตอบเร็วผิดปกติ ${input.spamFlags} ครั้ง — ลดเหรียญโบนัสลง 50% (เหลือ ${reduced} เหรียญ)`,
    };
  }

  return {
    finalCoins: safeCoins,
    blocked: false,
    accuracyPct,
    requiredPct,
    reasonTh: null,
  };
}

export interface GuessPatternInput {
  /** Most recent selected choice indices (oldest -> newest) */
  recentChoiceIndices: number[];
  /** Most recent answer durations in seconds (oldest -> newest) */
  recentElapsedSec: number[];
  policy: AntiGuessingPolicy;
}

export interface GuessPatternResult {
  triggered: boolean;
  reason: 'rapid_streak' | 'same_choice_streak' | 'combined' | null;
  cooldownSec: number;
  messageTh: string | null;
}

/**
 * Detects guessing patterns in real time:
 * 1) Rapid Streak: 2+ consecutive answers faster than rapidAnswerThresholdSec
 * 2) Same-Choice Streak: 3+ consecutive identical choice indices (e.g., A-A-A or ก-ก-ก) when also answered quickly (<= 6s)
 */
export function detectGuessPattern(input: GuessPatternInput): GuessPatternResult {
  if (!input.policy.enabled || !input.policy.spamGuardEnabled) {
    return { triggered: false, reason: null, cooldownSec: 0, messageTh: null };
  }

  const threshold = input.policy.rapidAnswerThresholdSec;
  const elapsed = input.recentElapsedSec;
  const choices = input.recentChoiceIndices;

  // Check rapid streak: last 2 answers both <= threshold
  const rapidStreak =
    elapsed.length >= 2 &&
    elapsed[elapsed.length - 1] <= threshold &&
    elapsed[elapsed.length - 2] <= threshold;

  // Check same-choice streak: last 3 choices identical AND average time <= 6s (so deliberate identical correct answers don't false-trigger)
  let sameChoiceStreak = false;
  if (choices.length >= 3) {
    const last3 = choices.slice(-3);
    const allSame = last3[0] >= 0 && last3[0] === last3[1] && last3[1] === last3[2];
    if (allSame) {
      const last3Times = elapsed.slice(-3);
      const avgTime =
        last3Times.length > 0
          ? last3Times.reduce((acc, v) => acc + v, 0) / last3Times.length
          : 0;
      if (avgTime <= Math.max(5, threshold * 2.2)) {
        sameChoiceStreak = true;
      }
    }
  }

  if (rapidStreak && sameChoiceStreak) {
    return {
      triggered: true,
      reason: 'combined',
      cooldownSec: input.policy.spamCooldownSec,
      messageTh: `ตรวจพบการกดตัวเลือกซ้ำและกดเร็วผิดปกติ — พักอ่านโจทย์สัก ${input.policy.spamCooldownSec} วินาทีนะครับ`,
    };
  }
  if (rapidStreak) {
    return {
      triggered: true,
      reason: 'rapid_streak',
      cooldownSec: input.policy.spamCooldownSec,
      messageTh: `กดตอบเร็วเกินไปติดต่อกัน (ต่ำกว่า ${threshold} วิ) — ค่อยๆ อ่านโจทย์และคิดทีละข้อนะครับ`,
    };
  }
  if (sameChoiceStreak) {
    return {
      triggered: true,
      reason: 'same_choice_streak',
      cooldownSec: input.policy.spamCooldownSec,
      messageTh: `เลือกตัวเลือกตำแหน่งเดิมซ้ำติดกัน 3 ข้อ — ลองเช็กโจทย์ให้ชัวร์ก่อนกดตอบนะครับ`,
    };
  }

  return { triggered: false, reason: null, cooldownSec: 0, messageTh: null };
}
