import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  VISIBLE_TOAST_STACK_CLASS,
  visibleToastAutoDismissMs,
  visibleToastRequiresAction,
} from '../src/lib/visibleToastPolicy.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('src/App.tsx');
const stack = read('src/components/VisibleToastStack.tsx');
const update = read('src/components/AppUpdateOverlay.tsx');
const live = read('src/components/LiveControlOverlay.tsx');
const offline = read('src/components/PWAInstallButton.tsx');

// Fixed to the viewport: visible after scrolling down, never in document flow.
assert.match(VISIBLE_TOAST_STACK_CLASS, /fixed/);
assert.match(VISIBLE_TOAST_STACK_CLASS, /top-16/);
assert.match(VISIBLE_TOAST_STACK_CLASS, /right-3/);
assert.match(VISIBLE_TOAST_STACK_CLASS, /pointer-events-none/);
assert.match(VISIBLE_TOAST_STACK_CLASS, /\[&>\*\]:pointer-events-auto/);
assert.match(VISIBLE_TOAST_STACK_CLASS, /max-h-\[calc\(100dvh-5rem\)\]/);
assert.match(VISIBLE_TOAST_STACK_CLASS, /calc\(100vw-1\.5rem\)/);
assert.match(stack, /aria-live="polite"/);

// Every inline top-of-page banner moved into the floating stack.
assert.match(app, /<VisibleToastStack>/);
for (const marker of ['cloudSyncError', 'examErrorBanner', 'pretestFeedback', 'visibleInAppReminders', 'dismissedCurfewStage']) {
  assert.ok(app.includes(marker), marker);
}
const stackAt = app.indexOf('<VisibleToastStack>');
const mainAt = app.indexOf('<main ');
assert.ok(stackAt > mainAt, 'toast stack renders outside the scrolling main flow');
assert.doesNotMatch(app.slice(mainAt, stackAt), /cloudSyncError &&|examErrorBanner &&/);

// Auto-dismiss only non-actionable notices; action notices persist.
assert.equal(visibleToastAutoDismissMs('success'), 10_000);
assert.equal(visibleToastAutoDismissMs('info'), 12_000);
for (const kind of ['reminder', 'warning', 'error', 'action', 'curfew', 'update'] as const) {
  assert.equal(visibleToastAutoDismissMs(kind), null, kind);
  assert.equal(visibleToastRequiresAction(kind), true, kind);
}
assert.match(app, /visibleToastAutoDismissMs\('success'\)/);
assert.match(app, /if \(!pretestFeedback\?\.passed\) return;/);

// Closable with a real touch target.
assert.match(app, /aria-label="ปิดแจ้งเตือนเคอร์ฟิว"/);
assert.match(app, /min-h-\[36px\] min-w-\[36px\]/);

// Update during an exam: compact corner card, minimizable, no update-now,
// no wide top bar over the question, no forced refresh.
assert.doesNotMatch(update, /fixed inset-x-3 top-3/);
assert.match(update, /fixed bottom-3 left-3/);
assert.match(update, /มีอัปเดตใหม่หลังส่งชุดนี้/);
assert.match(update, /examNoticeMinimized/);
const deferred = update.slice(update.indexOf('// 1. Safe-exam'), update.indexOf('// 2. User clicked'));
assert.doesNotMatch(deferred, /อัปเดตตอนนี้|handleManualReload/);

// Live admin alert during an exam: corner card, not a centre modal.
assert.match(app, /isInActiveExam=\{Boolean\(runningSessionId\)\}/);
assert.match(live, /isInActiveExam/);
assert.match(live, /fixed bottom-3 right-3 z-\[115\]/);
assert.match(live, /aria-modal=\{isInActiveExam \? undefined : true\}/);

// Offline notice stays viewport-fixed and width-safe on mobile.
assert.match(offline, /fixed bottom-16 left-3/);
assert.match(offline, /max-w-\[calc\(100vw-1\.5rem\)\]/);

console.log('visibleToastTests: PASS');
