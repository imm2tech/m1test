/**
 * Update timing policy (2027-01-02, per user request).
 *
 * The old flow checked for a new version 12 seconds after boot, so a
 * student signed in first and only then met a mandatory update modal
 * with a 15-minute deadline. The rule now is:
 *
 * 1. Boot / before sign-in, no exam in progress: apply the update
 *    first, show a short "กำลังอัปเดต" screen, then continue to the
 *    login screen or the restored session. The session cookie is
 *    never touched, so nobody signs in again because of an update.
 * 2. Signed in and not in an exam: never interrupt. Show a small
 *    floating notice and apply the update quietly on the next page
 *    navigation (or immediately when the user taps "อัปเดตเลย").
 * 3. In an exam: never force an update or a refresh, for any source
 *    including an admin immediate broadcast. Only a small corner
 *    badge; the update is offered after the set is submitted.
 * 4. Anti-loop: one attempt per update fingerprint per browser
 *    session. If that attempt already happened (or failed), stay on
 *    the current version and warn with a floating notice instead of
 *    reloading again.
 */

export type UpdatePhase = 'boot_before_login' | 'signed_in_idle' | 'in_exam';

export type UpdateAction =
  | 'none'
  | 'update_now_before_login'
  | 'quiet_apply_next_navigation'
  | 'badge_after_exam'
  | 'stay_current_warn';

export interface UpdateDecision {
  action: UpdateAction;
  /** Short Thai explanation shown to the user when relevant. */
  messageTh: string;
}

export function decideUpdateAction(params: {
  phase: UpdatePhase;
  updateAvailable: boolean;
  /** Same fingerprint already attempted in this browser session. */
  alreadyAttempted?: boolean;
  /** The apply step itself failed (network/SW error/timeout). */
  updateFailed?: boolean;
}): UpdateDecision {
  const { phase, updateAvailable, alreadyAttempted, updateFailed } = params;

  if (!updateAvailable) {
    return { action: 'none', messageTh: '' };
  }

  // An exam in progress is never interrupted, whatever the source.
  if (phase === 'in_exam') {
    return {
      action: 'badge_after_exam',
      messageTh: 'มีอัปเดตใหม่หลังส่งชุดนี้ ทำข้อสอบต่อได้เลย คำตอบปลอดภัย',
    };
  }

  if (updateFailed || alreadyAttempted) {
    return {
      action: 'stay_current_warn',
      messageTh:
        'อัปเดตเวอร์ชันใหม่ไม่สำเร็จ ใช้เวอร์ชันเดิมต่อได้เลย ระบบจะลองใหม่เมื่อเปิดเว็บครั้งถัดไป',
    };
  }

  if (phase === 'boot_before_login') {
    return {
      action: 'update_now_before_login',
      messageTh: 'กำลังอัปเดตเป็นเวอร์ชันใหม่ก่อนเข้าใช้งาน เซสชันเดิมยังอยู่ ไม่ต้องเข้าสู่ระบบซ้ำ',
    };
  }

  return {
    action: 'quiet_apply_next_navigation',
    messageTh: 'มีอัปเดตใหม่ จะใช้เวอร์ชันใหม่เมื่อเปิดหน้าถัดไป',
  };
}

/** A mandatory blocking modal is never shown for an app update. */
export function shouldShowMandatoryUpdateModal(): boolean {
  return false;
}
