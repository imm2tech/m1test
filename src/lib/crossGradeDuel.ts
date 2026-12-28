/**
 * Cross-grade duel handicap rules shared by the React client and Node server.
 * Pure TypeScript with no browser/DOM/Node imports.
 *
 * Balance intent (8 questions, each child answers own-grade questions):
 * - P4 vs P6: P4 gets 30s/question, 5 hearts, 140 base points.
 *   P6 gets 20s/question, 3 hearts, 100 base points.
 *   At roughly 65% accuracy P4 scores about the same per question as a
 *   P6 at roughly 80% accuracy, while a fast accurate P6 still wins.
 * - One-grade gaps use a smaller 115-point base for the younger child.
 * - Speed bonus is capped at 30 for everyone and scaled by each child's
 *   own time allowance, so the older child must be both fast and accurate.
 */

export type DuelGradeLevel = 'P4' | 'P5' | 'P6';

export interface CrossGradeHandicapProfile {
  gradeLevel: DuelGradeLevel;
  thaiLabel: 'ป.4' | 'ป.5' | 'ป.6';
  gradeGap: number;
  isYounger: boolean;
  durationMs: number;
  durationSec: number;
  hearts: number;
  extraHearts: number;
  basePoints: number;
  speedBonusMax: number;
  summaryTh: string;
}

const GRADE_NUMBER: Record<DuelGradeLevel, number> = { P4: 4, P5: 5, P6: 6 };
const GRADE_LABEL: Record<DuelGradeLevel, 'ป.4' | 'ป.5' | 'ป.6'> = {
  P4: 'ป.4',
  P5: 'ป.5',
  P6: 'ป.6',
};
const GRADE_DURATION_MS: Record<DuelGradeLevel, number> = {
  P4: 30_000,
  P5: 24_000,
  P6: 20_000,
};

export function normalizeDuelGrade(raw: unknown): DuelGradeLevel {
  return raw === 'P4' || raw === 'P5' || raw === 'P6' ? raw : 'P6';
}

export function crossGradeHandicapFor(
  gradeLevel: DuelGradeLevel,
  opponentGradeLevel: DuelGradeLevel
): CrossGradeHandicapProfile {
  const gradeGap = Math.abs(GRADE_NUMBER[gradeLevel] - GRADE_NUMBER[opponentGradeLevel]);
  const isYounger = GRADE_NUMBER[gradeLevel] < GRADE_NUMBER[opponentGradeLevel];
  const extraHearts = isYounger ? gradeGap : 0;
  const basePoints = isYounger ? (gradeGap >= 2 ? 140 : 115) : 100;
  const durationMs = GRADE_DURATION_MS[gradeLevel];
  return {
    gradeLevel,
    thaiLabel: GRADE_LABEL[gradeLevel],
    gradeGap,
    isYounger,
    durationMs,
    durationSec: Math.round(durationMs / 1000),
    hearts: 3 + extraHearts,
    extraHearts,
    basePoints,
    speedBonusMax: 30,
    summaryTh:
      gradeGap === 0
        ? `โจทย์${GRADE_LABEL[gradeLevel]} · ${Math.round(durationMs / 1000)} วินาที/ข้อ · หัวใจ 3 · ถูกข้อละ ${basePoints} + โบนัสเร็วสูงสุด 30`
        : `โจทย์${GRADE_LABEL[gradeLevel]} · ${Math.round(durationMs / 1000)} วินาที/ข้อ · หัวใจ ${3 + extraHearts}${extraHearts ? ` (+${extraHearts})` : ''} · ถูกข้อละ ${basePoints} + โบนัสเร็วสูงสุด 30`,
  };
}

export function scoreCrossGradeAnswer(params: {
  gradeLevel: DuelGradeLevel;
  opponentGradeLevel: DuelGradeLevel;
  isCorrect: boolean;
  elapsedMs: number;
  speedFlagged?: boolean;
}): { points: number; speedBonus: number; profile: CrossGradeHandicapProfile } {
  const profile = crossGradeHandicapFor(params.gradeLevel, params.opponentGradeLevel);
  if (!params.isCorrect || params.speedFlagged) {
    return { points: 0, speedBonus: 0, profile };
  }
  const elapsedMs = Math.max(0, Math.min(profile.durationMs, params.elapsedMs));
  const speedBonus = Math.max(
    0,
    Math.round(((profile.durationMs - elapsedMs) / profile.durationMs) * profile.speedBonusMax)
  );
  return { points: profile.basePoints + speedBonus, speedBonus, profile };
}

export interface CrossGradeOutcomePlayer {
  userId: string;
  score: number;
  correctCount: number;
  hearts: number;
  integrityCancelled?: boolean;
}

export function resolveCrossGradeOutcome(
  players: CrossGradeOutcomePlayer[]
): { winnerUserId: string | null; isDraw: boolean; finishReason: string } {
  const humans = players.slice(0, 2);
  if (humans.length < 2) {
    return { winnerUserId: humans[0]?.userId ?? null, isDraw: false, finishReason: 'opponent_left' };
  }
  const [a, b] = humans;
  if (a.integrityCancelled && !b.integrityCancelled) {
    return { winnerUserId: b.userId, isDraw: false, finishReason: 'integrity' };
  }
  if (b.integrityCancelled && !a.integrityCancelled) {
    return { winnerUserId: a.userId, isDraw: false, finishReason: 'integrity' };
  }
  if (a.hearts <= 0 && b.hearts > 0) {
    return { winnerUserId: b.userId, isDraw: false, finishReason: 'hearts' };
  }
  if (b.hearts <= 0 && a.hearts > 0) {
    return { winnerUserId: a.userId, isDraw: false, finishReason: 'hearts' };
  }
  if (a.score !== b.score) {
    return {
      winnerUserId: a.score > b.score ? a.userId : b.userId,
      isDraw: false,
      finishReason: 'score',
    };
  }
  if (a.correctCount !== b.correctCount) {
    return {
      winnerUserId: a.correctCount > b.correctCount ? a.userId : b.userId,
      isDraw: false,
      finishReason: 'correct_count_tiebreak',
    };
  }
  if (a.hearts !== b.hearts) {
    return {
      winnerUserId: a.hearts > b.hearts ? a.userId : b.userId,
      isDraw: false,
      finishReason: 'hearts_tiebreak',
    };
  }
  return { winnerUserId: null, isDraw: true, finishReason: 'draw' };
}

/**
 * Same-pair reward diminishing returns within one Bangkok day.
 * Match 1: 100%, match 2: 50%, match 3: 25%, match 4+: play for fun only.
 * This sits on top of the economy service daily/per-mode caps.
 */
export function crossGradePairRewardFactor(priorMatchesToday: number): number {
  if (priorMatchesToday <= 0) return 1;
  if (priorMatchesToday === 1) return 0.5;
  if (priorMatchesToday === 2) return 0.25;
  return 0;
}

export interface CrossGradeInviteAccessInput {
  role: string;
  globalMultiplayerEnabled: boolean;
  systemLocked?: boolean;
  globalGameKillSwitch?: boolean;
  userLockScope?: string | null;
  userGameArenaEnabled?: boolean;
  userCustomAccess?: boolean;
  userCustomMultiplayerEnabled?: boolean;
  gradeArenaEnabled: boolean;
}

/**
 * Invite-only cross-grade rooms are the single exception to a grade policy
 * that hides regular live duel (for example the P4/P5 recommended presets).
 * Global off, system/game kill switches, a disabled grade arena, a per-user
 * lock, and an explicit per-user custom policy without multiplayer still win.
 */
export function canUseCrossGradeInvite(input: CrossGradeInviteAccessInput): boolean {
  if (input.role === 'ADMIN' || input.role === 'SUPER_ADMIN') return true;
  if (!input.globalMultiplayerEnabled) return false;
  if (input.systemLocked || input.globalGameKillSwitch) return false;
  if (!input.gradeArenaEnabled) return false;
  if (input.userLockScope === 'FULL_APP' || input.userLockScope === 'GAME_ONLY') return false;
  if (input.userGameArenaEnabled === false) return false;
  if (input.userCustomAccess && input.userCustomMultiplayerEnabled === false) return false;
  return true;
}
