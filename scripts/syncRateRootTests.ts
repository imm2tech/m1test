import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  SYNC_COALESCE_MS,
  clearForegroundBusy,
  isBackgroundCoolingDown,
  markBackgroundCooldown,
  markForegroundBusy,
  mergedRateNotice,
  parseLeaderRecord,
  shouldClaimLeadership,
  shouldRunBackground,
  sseReconnectDelayMs,
  syncPayloadFingerprint,
} from '../src/lib/backgroundTrafficPolicy.ts';

// Leader election: exactly one of many windows runs background polls.
const now = 1_000_000;
assert.equal(shouldClaimLeadership(null, 'a', now), true);
assert.equal(shouldClaimLeadership({ tabId: 'a', at: now }, 'b', now), false);
assert.equal(shouldClaimLeadership({ tabId: 'a', at: now - 26_000 }, 'b', now), true);
assert.deepEqual(parseLeaderRecord('{"tabId":"x","at":5}'), { tabId: 'x', at: 5 });
assert.equal(parseLeaderRecord('junk'), null);

// Background storm simulation: 5 windows, hidden tabs, foreground
// Daily create in flight, then a 429 cooldown. Background requests
// allowed must collapse to the single visible leader, and to zero
// while foreground work runs or during cooldown.
function countBackground(opts: { foreground?: boolean; cooldown?: boolean }) {
  clearForegroundBusy();
  if (opts.foreground) markForegroundBusy(60_000, now);
  if (opts.cooldown) markBackgroundCooldown(30, now);
  let allowed = 0;
  for (let w = 0; w < 5; w += 1) {
    for (const visible of [true, false]) {
      if (shouldRunBackground({ visible, isLeader: w === 0, now })) allowed += 1;
    }
  }
  return allowed;
}
assert.equal(countBackground({}), 1, 'only visible leader polls');
assert.equal(countBackground({ foreground: true }), 0, 'Daily create wins');
assert.equal(countBackground({ cooldown: true }), 0, '429 cooldown pauses background');
assert.equal(isBackgroundCoolingDown(now + 31_000), false);
clearForegroundBusy();

// Sync coalescing: unchanged payloads are skipped, changed ones differ.
const payload = { profile: { name: 'mali' }, history: [1, 2] };
assert.equal(syncPayloadFingerprint(payload), syncPayloadFingerprint(structuredClone(payload)));
assert.notEqual(syncPayloadFingerprint(payload), syncPayloadFingerprint({ ...payload, history: [1, 2, 3] }));
assert.ok(SYNC_COALESCE_MS >= 3_000, 'sync debounce coalesces bursts');

// SSE reconnect: slow backoff, Retry-After honored, never 2s storm.
assert.equal(sseReconnectDelayMs(0, null), 5_000);
assert.equal(sseReconnectDelayMs(3, null), 40_000);
assert.equal(sseReconnectDelayMs(9, null), 60_000);
assert.equal(sseReconnectDelayMs(0, 45), 45_000);

// One merged notice, data-safe wording, automatic retry, no pressing.
const merged = mergedRateNotice(
  'บันทึกขึ้นคลาวด์ยังไม่สำเร็จชั่วคราว ข้อมูลยังเก็บอยู่ในเครื่องนี้ไม่หาย ระบบจะลองซิงก์ใหม่อัตโนมัติใน 15 วินาที',
  'เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก กรุณารอสักครู่แล้วลองใหม่',
);
assert.ok(merged && merged.includes('ไม่หาย') && merged.includes('15 วินาที') && merged.includes('ไม่ต้องกดเอง'));
assert.equal(mergedRateNotice('ซิงก์ล้ม', null), null);
assert.equal(mergedRateNotice(null, 'เซิร์ฟเวอร์กำลังรับคำขอจำนวนมาก'), null);

// Source wiring: gates actually applied where the traffic originates.
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
assert.ok(app.includes('BACKGROUND_LEADER_KEY'), 'leader election wired');
assert.ok(app.includes('mergedRateNotice(cloudSyncError, examErrorBanner)'), 'single merged notice');
assert.ok(app.includes('fingerprint === lastSyncedFingerprintRef.current'), 'unchanged sync skipped');
assert.ok(app.includes('}, SYNC_COALESCE_MS);'), 'sync debounce coalesces');
const activity = readFileSync(new URL('../src/lib/activityMonitorClient.ts', import.meta.url), 'utf8');
assert.ok(activity.includes('heartbeatInFlight'), 'heartbeat deduped');
assert.ok(activity.includes('markBackgroundCooldown'), 'activity 429 cools background down');
const sse = readFileSync(new URL('../src/lib/userControlClient.ts', import.meta.url), 'utf8');
assert.ok(sse.includes('sseReconnectDelayMs'), 'SSE slow backoff');
assert.ok(!sse.includes('retryDelayMs = 2000'), 'SSE 2s reconnect storm gone');
const exam = readFileSync(new URL('../src/lib/secureExamClient.ts', import.meta.url), 'utf8');
assert.ok(exam.includes('markForegroundBusy(60_000)'), 'exam create takes foreground priority');
const turso = readFileSync(new URL('../server/tursoRoutes.ts', import.meta.url), 'utf8');
assert.ok(turso.includes('sync:v2:'), 'fresh sync bucket namespace');

console.log('syncRateRootTests: PASS');
