/**
 * Weak Point buttons "กดแล้วไม่ไป" (2027-01-01 screenshot).
 * Root cause: buttons fired launchServerExam void with no loading or
 * disabled state; create-session timed out at 12s while the server was
 * slow after deploy, and the only error was a banner far above the
 * button with no retry. Child saw a silent no-op.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dedupeQuestionIds, describeWeakPointLaunchError } from '../src/lib/weakPointLaunch.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(import.meta.dirname, '..', rel), 'utf8');
const app = read('src/App.tsx');
const card = read('src/components/SmartRevisionCard.tsx');
const view = read('src/views/LearningModulesView.tsx');
const client = read('src/lib/secureExamClient.ts');
const store = read('server/secureQuestionStore.ts');

// Error classification: timeout / 401 / 429 / 500 / success-path helper.
const timeout = describeWeakPointLaunchError({ status: 504, code: 'REQUEST_TIMEOUT' });
assert.equal(timeout.retryable, true);
assert.match(timeout.messageTh, /ลองใหม่/);
const expired = describeWeakPointLaunchError({ status: 401, code: 'SESSION_EXPIRED' });
assert.equal(expired.sessionExpired, true);
assert.equal(expired.retryable, false);
const limited = describeWeakPointLaunchError({ status: 429, data: { retryAfterSec: 42 } });
assert.match(limited.messageTh, /42 วินาที/);
assert.equal(describeWeakPointLaunchError({ status: 503 }).retryable, true);
assert.deepEqual(dedupeQuestionIds(['a', 'a', 'b', '']), ['a', 'b']);

// Simulated launch: slow API succeeds once, double-click is ignored,
// failure is reported (not silent) and a manual retry can succeed.
async function simulateLaunch(api: () => Promise<boolean>) {
  let inFlight = false;
  let calls = 0;
  const launch = async (): Promise<boolean> => {
    if (inFlight) return false;
    inFlight = true;
    calls += 1;
    try { return await api(); } finally { inFlight = false; }
  };
  const first = launch();
  const second = launch();
  assert.equal(await second, false, 'double click ignored while loading');
  return { started: await first, calls, launch };
}
const slow = await simulateLaunch(
  () => new Promise<boolean>((resolve) => setTimeout(() => resolve(true), 30))
);
assert.equal(slow.started, true, 'slow API still starts the set');
assert.equal(slow.calls, 1, 'exactly one create request');
let attempts = 0;
const flaky = await simulateLaunch(async () => { attempts += 1; return attempts > 1; });
assert.equal(flaky.started, false, 'first failure is surfaced, not silent');
assert.equal(await flaky.launch(), true, 'manual retry succeeds');

// Buttons show loading, disable repeat clicks, error + retry inline.
for (const [name, src] of [['SmartRevisionCard', card], ['WeakPointView', view]] as const) {
  assert.match(src, /กำลังสร้างชุด…/, `${name}: loading label`);
  assert.match(src, /disabled=\{launching/, `${name}: disabled while launching`);
  assert.match(src, /ลองใหม่/, `${name}: inline retry`);
  assert.match(src, /role="alert"/, `${name}: inline error`);
}
assert.match(card, /handleLaunch\(10\)/, '10-question button wired');
assert.match(card, /handleLaunch\(5\)/, '5-question button wired');
assert.match(view, /launchDrill\(\s*'main'/, '15-question button wired');

// App launch returns a result, guards duplicates, banner has retry.
assert.match(app, /examLaunchInFlightRef/, 'duplicate launch guard');
assert.match(app, /Promise<boolean>/, 'launch result propagated');
assert.match(app, /examLaunchRetry/, 'banner retry stored');

// Create-session timeout no longer kills a slow-but-alive server at 12s,
// and a real 401 sends the shell to login instead of a contradictory box.
assert.match(client, /timeoutMs: 45000/, 'create session timeout 45s');
assert.match(client, /smart-m1:session-expired/, '401 dispatches session-expired');

// Server tops a requested Weak Point set back up to the promised size
// from the same quality tier/grade, deduped, practice-only allowed in
// practice tier only.
assert.match(store, /ordered\.length < safeCount/, 'top-up to promised size');
assert.match(store, /usageTier,\n      \}\)\.filter/, 'top-up respects quality tier');
assert.match(store, /dedupeQuestionsForDelivery\(\[\.\.\.ordered, candidate\]\)/, 'top-up dedupes stems');

console.log('weakPointButtonsTests: PASS');
