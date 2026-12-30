import type { GradeLevel, SubjectKey } from '../types/exam.ts';

/**
 * Daily Pretest policy by grade level (shared client + server).
 * P4: 12 questions (2/subject), pass 7  — foundation, shorter sitting
 * P5: 18 questions (3/subject), pass 11 — bridge year
 * P6: 20 questions (math/english 4, others 3), pass 14 — M.1 entrance standard
 */
export interface DailyPretestGradePolicy {
  gradeLevel: GradeLevel;
  thaiLabel: 'ป.4' | 'ป.5' | 'ป.6';
  totalQuestions: number;
  passScore: number;
  quota: Record<SubjectKey, number>;
  rewardCoins: number;
  rewardXp: number;
}

export const DAILY_PRETEST_GRADE_POLICY: Record<GradeLevel, DailyPretestGradePolicy> = {
  P4: {
    gradeLevel: 'P4',
    thaiLabel: 'ป.4',
    totalQuestions: 12,
    passScore: 7,
    quota: { math: 2, english: 2, science: 2, thai: 2, social: 2, aptitude: 2 },
    rewardCoins: 20,
    rewardXp: 30,
  },
  P5: {
    gradeLevel: 'P5',
    thaiLabel: 'ป.5',
    totalQuestions: 18,
    passScore: 11,
    quota: { math: 3, english: 3, science: 3, thai: 3, social: 3, aptitude: 3 },
    rewardCoins: 25,
    rewardXp: 38,
  },
  P6: {
    gradeLevel: 'P6',
    thaiLabel: 'ป.6',
    totalQuestions: 20,
    passScore: 14,
    quota: { math: 4, english: 4, science: 3, thai: 3, social: 3, aptitude: 3 },
    rewardCoins: 30,
    rewardXp: 45,
  },
};

/**
 * Pass score required for a Daily Pretest set of `totalQuestions`.
 * Sets shorter than the grade policy total are warm-up only and can never
 * pass (returns Infinity); longer sets scale proportionally so choosing
 * e.g. 100 questions cannot pass with the standard set's absolute score.
 */
export function requiredDailyPretestPassScore(
  policy: DailyPretestGradePolicy,
  totalQuestions: number,
  basePassScore: number = policy.passScore
): number {
  if (!Number.isFinite(totalQuestions) || totalQuestions < policy.totalQuestions) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.ceil((basePassScore * totalQuestions) / policy.totalQuestions);
}

export function getDailyPretestPolicy(
  gradeLevel: GradeLevel | string | null | undefined
): DailyPretestGradePolicy {
  if (gradeLevel === 'P4' || gradeLevel === 'ป.4') return DAILY_PRETEST_GRADE_POLICY.P4;
  if (gradeLevel === 'P5' || gradeLevel === 'ป.5') return DAILY_PRETEST_GRADE_POLICY.P5;
  return DAILY_PRETEST_GRADE_POLICY.P6;
}
