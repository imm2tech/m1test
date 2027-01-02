import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  decideUpdateAction,
  isAttemptedUpdateStillBlocking,
  parseAttemptedUpdateRecord,
  serializeAttemptedUpdateRecord,
} from '../src/lib/updatePolicy.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('src/App.tsx');
const updater = read('src/lib/appUpdater.ts');

// Regression (real screen, 2027-01-02 21:38): the page already ran the
// new build (build time 21:35) yet showed BOTH the quiet chip
// "มีอัปเดตใหม่ · จะใช้เมื่อเปิดหน้าถัดไป" and the corner warning
// "อัปเดตเวอร์ชันใหม่ไม่สำเร็จ ...". Root causes pinned below:
// 1. The anti-loop fingerprint embeds the version tag, which is the
//    same across deploys, so a successful update still looked
//    "already attempted" on the new build and regenerated the
//    failure warning.
// 2. Accepting a pending update never cleared an earlier failure
//    warning, so the chip and the warning rendered together.

// --- Attempted-update record -------------------------------------------
const record = parseAttemptedUpdateRecord(
  serializeAttemptedUpdateRecord({
    fingerprint: 'ver_v.3.3.2 rev.22',
    clientBuildTime: '2027-01-02T14:20:00.000Z',
  })
);
assert.deepEqual(record, {
  fingerprint: 'ver_v.3.3.2 rev.22',
  clientBuildTime: '2027-01-02T14:20:00.000Z',
});
// Legacy plain-string records from before this fix still parse.
assert.deepEqual(parseAttemptedUpdateRecord('src_sw_update'), {
  fingerprint: 'src_sw_update',
  clientBuildTime: '',
});
assert.equal(parseAttemptedUpdateRecord(null), null);
assert.equal(parseAttemptedUpdateRecord(''), null);

// Attempt failed: still running the build that attempted it, same
// fingerprint -> blocking, so the anti-loop warning is correct.
assert.equal(
  isAttemptedUpdateStillBlocking({
    record,
    fingerprint: 'ver_v.3.3.2 rev.22',
    currentBuildTime: '2027-01-02T14:20:00.000Z',
  }),
  true
);
// Attempt succeeded: the page now runs a newer build (21:35) while the
// fingerprint is unchanged -> NOT blocking, no failure warning.
assert.equal(
  isAttemptedUpdateStillBlocking({
    record,
    fingerprint: 'ver_v.3.3.2 rev.22',
    currentBuildTime: '2027-01-02T14:35:00.000Z',
  }),
  false
);
// Different fingerprint on the same build (e.g. SW source after an
// auto-version attempt) is a different detection, not blocked.
assert.equal(
  isAttemptedUpdateStillBlocking({
    record,
    fingerprint: 'src_sw_update',
    currentBuildTime: '2027-01-02T14:20:00.000Z',
  }),
  false
);
// Unknown build times fall back to fingerprint equality (old behaviour).
assert.equal(
  isAttemptedUpdateStillBlocking({
    record: parseAttemptedUpdateRecord('ver_v.3.3.2 rev.22'),
    fingerprint: 'ver_v.3.3.2 rev.22',
    currentBuildTime: '2027-01-02T14:35:00.000Z',
  }),
  true
);
assert.equal(
  isAttemptedUpdateStillBlocking({
    record: null,
    fingerprint: 'ver_v.3.3.2 rev.22',
    currentBuildTime: '2027-01-02T14:35:00.000Z',
  }),
  false
);

// --- Banner mutual exclusion -------------------------------------------
// A fresh pending update / update starting now clears any earlier
// failure warning; only stay_current_warn sets the warning (and App
// clears the pending request in that branch, checked statically).
const idle = decideUpdateAction({ phase: 'signed_in_idle', updateAvailable: true });
assert.equal(idle.action, 'quiet_apply_next_navigation');
assert.equal(idle.clearFailedWarning, true);

const exam = decideUpdateAction({
  phase: 'in_exam',
  updateAvailable: true,
  alreadyAttempted: true,
});
assert.equal(exam.action, 'badge_after_exam', 'exam is never interrupted or warned mid-set');
assert.equal(exam.clearFailedWarning, true);

const boot = decideUpdateAction({ phase: 'boot_before_login', updateAvailable: true });
assert.equal(boot.action, 'update_now_before_login');
assert.equal(boot.clearFailedWarning, true);

const warn = decideUpdateAction({
  phase: 'signed_in_idle',
  updateAvailable: true,
  alreadyAttempted: true,
});
assert.equal(warn.action, 'stay_current_warn');
assert.equal(warn.clearFailedWarning, false);
assert.match(warn.messageTh, /อัปเดตเวอร์ชันใหม่ไม่สำเร็จ/);

// Observed sequence end to end: attempt on the old build, reload into
// the new build, same fingerprint detected again while signed in.
// Before the fix this produced stay_current_warn on the new build;
// now it is the quiet chip only, with the warning cleared.
const alreadyAttemptedAfterSuccess = isAttemptedUpdateStillBlocking({
  record,
  fingerprint: 'ver_v.3.3.2 rev.22',
  currentBuildTime: '2027-01-02T14:35:00.000Z',
});
const afterSuccess = decideUpdateAction({
  phase: 'signed_in_idle',
  updateAvailable: true,
  alreadyAttempted: alreadyAttemptedAfterSuccess,
});
assert.equal(afterSuccess.action, 'quiet_apply_next_navigation');
assert.equal(afterSuccess.clearFailedWarning, true);

// --- Wiring in App / appUpdater ----------------------------------------
assert.match(app, /if \(decision\.clearFailedWarning\) setUpdateFailedWarning\(null\);/);
const handler = app.slice(
  app.indexOf('const handleUpdateDetected'),
  app.indexOf('// Boot update gate: run immediately')
);
assert.ok(
  handler.indexOf('decision.clearFailedWarning') <
    handler.indexOf('setPendingAppRefresh((prev)'),
  'warning is cleared before the pending chip/badge is accepted'
);
assert.match(handler, /stay_current_warn'\) \{\s*setPendingAppRefresh\(null\);/);

assert.match(updater, /clientBuildTime: CLIENT_BUILD_INFO\.buildTime/);
assert.match(updater, /isAttemptedUpdateStillBlocking\(\{/);
assert.match(updater, /record\.clientBuildTime !== CLIENT_BUILD_INFO\.buildTime/);
assert.match(updater, /markUpdateAttempted\(options\.fingerprint\)/);
// Applying an update still never touches the session or saved answers.
assert.doesNotMatch(updater, /document\.cookie|localStorage\.clear|indexedDB\.deleteDatabase/);

console.log('updateBannerStateTests: PASS');
