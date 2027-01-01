/**
 * Timer policy shared by practice / exam surfaces.
 *
 * - Practice (instant reveal): once the answer is locked and the result or
 *   explanation is on screen, BOTH the per-question clock and the set clock
 *   freeze. Reading the explanation must not inflate the child's time.
 *   Moving to the next unanswered question starts ticking again.
 * - Secure exam (Daily / full mock / speed): no result is shown mid-set, so
 *   the whole-exam clock keeps running; the UI must label it as such.
 * - Guided retry: the child is still answering, so the clock keeps running.
 */
export interface PracticeTimerFreezeInput {
  secureMode: boolean;
  guidedRetryPending: boolean;
  hasRevealedAnswer: boolean;
  hasFirstAttempt: boolean;
  revealEventCount: number;
}

export function isPracticeTimerFrozen(input: PracticeTimerFreezeInput): boolean {
  if (input.secureMode) return false;
  if (input.guidedRetryPending) return false;
  return input.hasRevealedAnswer || input.hasFirstAttempt || input.revealEventCount > 0;
}

export function questionTimerLabelTh(frozen: boolean): string {
  return frozen ? 'เวลาข้อนี้หยุดแล้ว' : 'ใช้ไปข้อนี้';
}

export function setTimerLabelTh(secureMode: boolean, frozen: boolean): string {
  if (secureMode) return 'เวลาสอบรวมยังเดิน';
  return frozen ? 'เวลารวมหยุดระหว่างอ่านเฉลย' : 'ทำไป';
}

/**
 * Average seconds per ANSWERED question, from each answered question's own
 * recorded time. Dividing total elapsed by answered count inflates the
 * average with the current unanswered question's running time
 * (e.g. 48s + 54s answered, 28s into Q3 showed 61s/question, not 51).
 */
export function averageAnsweredSeconds(
  attempts: ReadonlyArray<{ answered: boolean; timeSpentSec: number }>
): number {
  const answered = attempts.filter((a) => a.answered);
  if (answered.length === 0) return 0;
  const total = answered.reduce((sum, a) => sum + Math.max(0, a.timeSpentSec || 0), 0);
  return Math.round(total / answered.length);
}
