// Source guard: mobile layout positions (สาย A, 2027-01-02).
// Run: node --experimental-strip-types scripts/mobileLayoutGuardTests.ts
//  or: npx tsx scripts/mobileLayoutGuardTests.ts
// Checks the actual classes/conditions in source; it does NOT prove the
// 360px screen visually — that still needs a real-device pass.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string): string => readFileSync(join(root, p), 'utf8');
let pass = 0;
let fail = 0;
function check(name: string, ok: boolean): void {
  if (ok) { pass += 1; console.log(`PASS ${name}`); }
  else { fail += 1; console.log(`FAIL ${name}`); }
}

const update = read('src/components/AppUpdateOverlay.tsx');
const live = read('src/components/LiveControlOverlay.tsx');
const problem = read('src/components/ProblemReportButton.tsx');
const app = read('src/App.tsx');
const admin = read('src/views/AdminCenterView.tsx');

// 1. Idle (not-in-exam) update chip: bottom-left + safe-area, never
//    bottom-right over the help/comfort stack. Exam branch stays left,
//    minimizable, and never forces a refresh mid-exam.
check('update idle chip bottom-left safe-area',
  update.includes('bottom-[calc(0.75rem_+_env(safe-area-inset-bottom))] left-3 z-[95]'));
check('update overlay has no bottom-right chip',
  !/fixed bottom[^"]*right-3/.test(update));
check('update exam notice still bottom-left + minimizable',
  update.includes('fixed bottom-3 left-3 z-[105]') &&
  update.includes('setExamNoticeMinimized(true)'));
check('update deferred-by-user still renders nothing (no forced refresh)',
  update.includes('if (isDeferredByUser) return null;'));

// 1b. Failed-update toast in App.tsx had the same bottom-right overlap.
check('app failed-update toast bottom-left safe-area',
  app.includes('bottom-[calc(0.75rem_+_env(safe-area-inset-bottom))] left-3 z-[96]'));

// 2. Problem-report button: exam+mobile bottom-left (same height above
//    bottom nav), desktop and non-exam keep bottom-right; App passes state.
check('problem button accepts isInActiveExam', problem.includes('isInActiveExam = false'));
check('problem button exam mobile left / desktop right',
  problem.includes("isInActiveExam ? 'left-3 sm:left-auto sm:right-3' : 'right-3'"));
check('problem button keeps nav clearance + safe-area',
  problem.includes('bottom-[calc(6.75rem_+_env(safe-area-inset-bottom))]') &&
  problem.includes('sm:bottom-[calc(5.5rem_+_env(safe-area-inset-bottom))]'));
check('app passes running-session state to problem button',
  app.includes('<ProblemReportButton\n        isInActiveExam={Boolean(runningSessionId)}'));

// 3. Admin urgent alert: top banner in both exam and idle states, no
//    centre modal, no bottom-right over submit, acknowledge dismisses.
//    System/account lock overlays intentionally remain modal.
check('live alert is top banner with safe-area',
  live.includes('fixed inset-x-3 top-[calc(0.75rem_+_env(safe-area-inset-top))] z-[115]'));
check('live alert not centre modal / not bottom-right',
  !live.includes("fixed bottom-3 right-3 z-[115]") &&
  !live.includes('fixed inset-0 z-[100] flex items-center justify-center'));
check('live alert non-modal + acknowledge dismisses',
  live.includes('aria-modal={false}') && live.includes('onAcknowledgeAlert(activeAlert)'));
check('live alert body shorter during exam',
  live.includes("isInActiveExam ? 'max-h-[25dvh]' : 'max-h-[40dvh]'"));
check('lock overlays remain modal (unchanged)',
  live.includes('fixed inset-0 z-[92]') && live.includes('fixed inset-0 z-[90]'));

// 4. Admin Center tab bar: horizontal scroll on narrow screens, labels
//    never shrink/truncate, desktop wrap unchanged.
check('admin tab bar scrolls horizontally on narrow screens',
  admin.includes('flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto') &&
  admin.includes('sm:w-fit sm:flex-wrap sm:overflow-x-visible'));
check('admin tab buttons shrink-0 + nowrap + tab semantics',
  admin.includes('min-h-[38px] shrink-0 rounded-md') &&
  admin.includes('role="tab"') && admin.includes('aria-selected={tab === item.key}'));

console.log(`\nmobileLayoutGuardTests: ${pass} pass, ${fail} fail`);
if (fail > 0) process.exit(1);
