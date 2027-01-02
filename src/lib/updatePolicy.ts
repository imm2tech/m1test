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
  /**
   * True when this decision replaces any earlier "update failed"
   * warning: the quiet chip / exam badge / updating screen and the
   * failed warning must never be visible at the same time (they say
   * opposite things and render in the same corner).
   */
  clearFailedWarning: boolean;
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
    return { action: 'none', messageTh: '', clearFailedWarning: true };
  }

  // An exam in progress is never interrupted, whatever the source.
  if (phase === 'in_exam') {
    return {
      action: 'badge_after_exam',
      messageTh: 'มีอัปเดตใหม่หลังส่งชุดนี้ ทำข้อสอบต่อได้เลย คำตอบปลอดภัย',
      clearFailedWarning: true,
    };
  }

  if (updateFailed || alreadyAttempted) {
    return {
      action: 'stay_current_warn',
      messageTh:
        'อัปเดตเวอร์ชันใหม่ไม่สำเร็จ ใช้เวอร์ชันเดิมต่อได้เลย ระบบจะลองใหม่เมื่อเปิดเว็บครั้งถัดไป',
      clearFailedWarning: false,
    };
  }

  if (phase === 'boot_before_login') {
    return {
      action: 'update_now_before_login',
      messageTh: 'กำลังอัปเดตเป็นเวอร์ชันใหม่ก่อนเข้าใช้งาน เซสชันเดิมยังอยู่ ไม่ต้องเข้าสู่ระบบซ้ำ',
      clearFailedWarning: true,
    };
  }

  return {
    action: 'quiet_apply_next_navigation',
    messageTh: 'มีอัปเดตใหม่ จะใช้เวอร์ชันใหม่เมื่อเปิดหน้าถัดไป',
    clearFailedWarning: true,
  };
}

/** A mandatory blocking modal is never shown for an app update. */
export function shouldShowMandatoryUpdateModal(): boolean {
  return false;
}

/**
 * Anti-loop attempted-update record (2027-01-02 fix).
 *
 * The fingerprint alone cannot tell "the update failed, we are still
 * on the old build" from "the update succeeded and this page already
 * runs the new build": the version tag in the fingerprint
 * (e.g. "v.3.3.2 rev.22") is identical across deploys, and a waiting
 * service worker keeps reporting an update even on the newest build.
 * The old code therefore regenerated the "อัปเดต...ไม่สำเร็จ" warning
 * on a page that was already running the new build.
 *
 * Recording the client build time at attempt time fixes that: if the
 * running build differs from the build that attempted the update, the
 * attempt produced a new build and must not block or warn again. If
 * the build is unchanged, the attempt really did not take effect and
 * the anti-loop warning still applies. Legacy plain-string records
 * (fingerprint only, no build time) keep the old behaviour.
 */
export interface AttemptedUpdateRecord {
  fingerprint: string;
  /** Client build time when the attempt was made; '' when unknown. */
  clientBuildTime: string;
}

export function serializeAttemptedUpdateRecord(record: AttemptedUpdateRecord): string {
  return JSON.stringify(record);
}

export function parseAttemptedUpdateRecord(
  raw: string | null | undefined
): AttemptedUpdateRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AttemptedUpdateRecord>;
    if (parsed && typeof parsed.fingerprint === 'string' && parsed.fingerprint) {
      return {
        fingerprint: parsed.fingerprint,
        clientBuildTime:
          typeof parsed.clientBuildTime === 'string' ? parsed.clientBuildTime : '',
      };
    }
  } catch {
    // Legacy record: the raw fingerprint string itself.
  }
  return { fingerprint: raw, clientBuildTime: '' };
}

export function isAttemptedUpdateStillBlocking(params: {
  record: AttemptedUpdateRecord | null;
  fingerprint: string;
  currentBuildTime: string;
}): boolean {
  const { record, fingerprint, currentBuildTime } = params;
  if (!record || !fingerprint) return false;
  // The attempt led to a different (newer) build than the one that
  // attempted it: the update took effect, so it is not a failure and
  // must not block a later detection in this session.
  if (record.clientBuildTime && currentBuildTime && record.clientBuildTime !== currentBuildTime) {
    return false;
  }
  return record.fingerprint === fingerprint;
}
