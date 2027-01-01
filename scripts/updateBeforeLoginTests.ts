import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  decideUpdateAction,
  shouldShowMandatoryUpdateModal,
} from '../src/lib/updatePolicy.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('src/App.tsx');
const overlay = read('src/components/AppUpdateOverlay.tsx');
const updater = read('src/lib/appUpdater.ts');
const main = read('src/main.tsx');

// 1. Boot / before sign-in with an update: update first, then login or
//    the restored session. No sign-in is repeated (cookie untouched).
const boot = decideUpdateAction({ phase: 'boot_before_login', updateAvailable: true });
assert.equal(boot.action, 'update_now_before_login');
assert.match(boot.messageTh, /ไม่ต้องเข้าสู่ระบบซ้ำ/);
assert.match(app, /bootUpdatePhase !== 'done'/);
assert.match(app, /กำลังอัปเดตเป็นเวอร์ชันใหม่ก่อนเข้าใช้งาน/);
assert.match(app, /กำลังตรวจเวอร์ชันล่าสุดก่อนเข้าใช้งาน/);
// Boot check runs immediately (bounded race), not after a 12s delay
// that let the student sign in before the update prompt appeared.
assert.doesNotMatch(app, /initialTimer/);
assert.match(app, /Promise\.race\(\[\s*checkForServerAppUpdate\(\)/);
assert.match(app, /5_000/);
// Applying an update never touches the session cookie / local data.
assert.doesNotMatch(updater, /document\.cookie|localStorage\.clear|indexedDB\.deleteDatabase/);

// 2. Signed in and idle: quiet chip, applied on next navigation,
//    never a mandatory modal or deadline after login.
const idle = decideUpdateAction({ phase: 'signed_in_idle', updateAvailable: true });
assert.equal(idle.action, 'quiet_apply_next_navigation');
assert.equal(shouldShowMandatoryUpdateModal(), false);
assert.doesNotMatch(overlay, /role=\"alertdialog\"|aria-modal|deadlineAtMs|FINAL_AUTO_RELOAD|isMandatoryRefreshNow/);
assert.match(overlay, /จะใช้เมื่อเปิดหน้าถัดไป/);
assert.match(overlay, /อัปเดตเลย/);
assert.match(app, /apply it quietly when/);

// 3. In an exam: badge only, for every source including an admin
//    immediate broadcast; never forced, never refreshed mid-set.
const exam = decideUpdateAction({ phase: 'in_exam', updateAvailable: true });
assert.equal(exam.action, 'badge_after_exam');
assert.match(overlay, /มีอัปเดตใหม่หลังส่งชุดนี้/);
assert.match(overlay, /fixed bottom-3 left-3/);
const examBranch = overlay.slice(
  overlay.indexOf('// 1. Safe-exam'),
  overlay.indexOf('// 2. User clicked')
);
assert.doesNotMatch(examBranch, /อัปเดตเลย|handleManualReload/);
// Policy checks the exam phase before any immediate-apply branch.
const policy = read('src/lib/updatePolicy.ts');
assert.ok(
  policy.indexOf("phase === 'in_exam'") < policy.indexOf("phase === 'boot_before_login'"),
  'exam guard wins over boot/idle apply'
);

// 4. Update failed or already attempted: stay on the current version
//    with a floating warning; never reload in a loop.
assert.equal(
  decideUpdateAction({ phase: 'boot_before_login', updateAvailable: true, updateFailed: true })
    .action,
  'stay_current_warn'
);
assert.equal(
  decideUpdateAction({ phase: 'signed_in_idle', updateAvailable: true, alreadyAttempted: true })
    .action,
  'stay_current_warn'
);
assert.equal(
  decideUpdateAction({ phase: 'boot_before_login', updateAvailable: false }).action,
  'none'
);
assert.match(updater, /UPDATE_ATTEMPTED_FINGERPRINT_KEY/);
assert.match(updater, /hasAttemptedUpdate/);
assert.match(updater, /markUpdateAttempted\(options\.fingerprint\)/);
assert.match(app, /updateFailedWarningToast/);
assert.match(app, /ใช้เวอร์ชันเดิมต่อได้เลย/);

// Service worker wiring: main registers the updater, App decides when.
assert.match(main, /registerServiceWorkerUpdater\(updateSW\)/);
assert.match(updater, /reg\?\.waiting/);
assert.match(updater, /applyAppUpdate/);

console.log('updateBeforeLoginTests: PASS');
