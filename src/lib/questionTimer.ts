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
