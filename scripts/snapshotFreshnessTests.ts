/**
 * เทสต์เส้นทาง fail/retry ของภาพหน้าจอ + ป้ายอายุภาพ
 * รัน: npx tsx scripts/snapshotFreshnessTests.ts
 */
import {
  isSnapshotStaleWhileOnline,
  shouldAttemptSnapshot,
  snapshotAgeLabel,
  presenceDisplayState,
  snapshotReasonLabelTh,
} from '../src/lib/snapshotFreshness.ts';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) { failures += 1; console.error('FAIL:', msg); }
}

const t0 = Date.parse('2026-12-30T15:00:00+07:00');

// ปกติ (ลดแบนด์วิดท์): ภาพสำเร็จล่าสุดไม่ถึง ~115 วิ ยังไม่ถ่ายซ้ำ; ครบ 120 วิถ่ายรอบใหม่
check(!shouldAttemptSnapshot({ lastSuccessAtMs: t0, lastAttemptAtMs: t0, consecutiveFailures: 0 }, t0 + 30_000), 'no early recapture');
check(!shouldAttemptSnapshot({ lastSuccessAtMs: t0, lastAttemptAtMs: t0, consecutiveFailures: 0 }, t0 + 60_000), 'no periodic at 60s (bandwidth)');
check(shouldAttemptSnapshot({ lastSuccessAtMs: t0, lastAttemptAtMs: t0, consecutiveFailures: 0 }, t0 + 120_000), 'periodic at 120s');
// fail ครั้งแรก: retry ใน 45 วิ ไม่รอครบรอบ 120 วิจาก attempt
check(!shouldAttemptSnapshot({ lastSuccessAtMs: t0 - 120_000, lastAttemptAtMs: t0, consecutiveFailures: 1 }, t0 + 10_000), 'retry waits 45s');
check(shouldAttemptSnapshot({ lastSuccessAtMs: t0 - 120_000, lastAttemptAtMs: t0, consecutiveFailures: 1 }, t0 + 45_000), 'retry after 45s on failure');
check(shouldAttemptSnapshot({ lastSuccessAtMs: t0 - 120_000, lastAttemptAtMs: t0, consecutiveFailures: 3 }, t0 + 45_000), 'retry fast up to 3 failures');
// fail ซ้ำเกิน 3: ถอยเป็น 120 วิ กันยิงถี่ตอนเซิร์ฟเวอร์พัง
check(!shouldAttemptSnapshot({ lastSuccessAtMs: t0 - 300_000, lastAttemptAtMs: t0, consecutiveFailures: 4 }, t0 + 15_000), 'backoff after 3 failures');
check(shouldAttemptSnapshot({ lastSuccessAtMs: t0 - 300_000, lastAttemptAtMs: t0, consecutiveFailures: 4 }, t0 + 120_000), 'backoff retry at 120s');
// ไม่เคยสำเร็จเลย (เพิ่งล็อกอิน): ถ่ายได้ทันทีเมื่อ attempt ล่าสุดนานพอ
check(shouldAttemptSnapshot({ lastSuccessAtMs: 0, lastAttemptAtMs: 0, consecutiveFailures: 0 }, t0), 'first capture allowed');

// ป้ายอายุภาพ
check(snapshotAgeLabel(new Date(t0).toISOString(), t0 + 45_000) === 'ภาพเมื่อ 45 วินาทีที่แล้ว', 'age seconds');
check(snapshotAgeLabel(new Date(t0).toISOString(), t0 + 24 * 60_000) === 'ภาพเมื่อ 24 นาทีที่แล้ว', 'age 24 min (เคสที่รายงาน)');
check(snapshotAgeLabel(new Date(t0).toISOString(), t0 + 125 * 60_000) === 'ภาพเมื่อ 2 ชม. 5 นาทีที่แล้ว', 'age hours');
check(snapshotAgeLabel(null, t0) === 'ยังไม่มีภาพหน้าจอ', 'age none');

// เตือนเมื่อออนไลน์แต่ภาพเก่าเกิน 5 นาที (รอบภาพ 120 วิ)
check(isSnapshotStaleWhileOnline('ONLINE', new Date(t0).toISOString(), t0 + 24 * 60_000), 'online + 24min stale');
check(!isSnapshotStaleWhileOnline('ONLINE', new Date(t0).toISOString(), t0 + 60_000), 'online + fresh ok');
check(!isSnapshotStaleWhileOnline('ONLINE', new Date(t0).toISOString(), t0 + 300_000), 'exactly 5min not stale yet');
check(isSnapshotStaleWhileOnline('ONLINE', new Date(t0).toISOString(), t0 + 301_000), 'over 5min stale');
check(isSnapshotStaleWhileOnline('IN_EXAM', null, t0), 'in exam + no snapshot stale');
check(!isSnapshotStaleWhileOnline('PAUSED', new Date(t0).toISOString(), t0 + 24 * 60_000), 'paused not warned');
check(!isSnapshotStaleWhileOnline('OFFLINE', new Date(t0).toISOString(), t0 + 24 * 60_000), 'offline not warned');

// สาเหตุภาษาไทย
check(snapshotReasonLabelTh({ state: 'failed', reason: 'capture_timeout', at: '', consecutiveFailures: 2, lastSuccessAt: null })?.includes('หมดเวลา') === true, 'reason timeout');
check(snapshotReasonLabelTh({ state: 'skipped', reason: 'tab_hidden', at: '', consecutiveFailures: 0, lastSuccessAt: null })?.includes('แท็บถูกพัก') === true, 'reason hidden');
check(snapshotReasonLabelTh({ state: 'ok', reason: 'uploaded', at: '', consecutiveFailures: 0, lastSuccessAt: null }) === null, 'reason ok null');
check(snapshotReasonLabelTh(null) === null, 'reason null');

// แยกแท็บเปิดค้าง/พัก ออกจากออนไลน์กำลังใช้งาน (เคส 14:53 พักแท็บ ภาพหยุด 15:17 ยังออนไลน์)
const caseSnap = new Date(t0).toISOString();
check(presenceDisplayState({ liveStatus: 'ONLINE', activityState: 'ACTIVE', snapshotCapturedAt: caseSnap, lastEventAt: caseSnap }, t0 + 24 * 60_000).kind === 'idle_tab', 'idle tab when stale snapshot + no events');
check(presenceDisplayState({ liveStatus: 'PAUSED', activityState: 'PAUSED', snapshotCapturedAt: caseSnap, lastEventAt: caseSnap }, t0 + 24 * 60_000).label === 'แท็บพัก / สลับหน้าจอ', 'paused tab label');
check(presenceDisplayState({ liveStatus: 'ONLINE', activityState: 'ACTIVE', snapshotCapturedAt: caseSnap, lastEventAt: new Date(t0 + 23 * 60_000).toISOString() }, t0 + 24 * 60_000).kind === 'stale_snapshot', 'active but stale snapshot');
check(presenceDisplayState({ liveStatus: 'ONLINE', activityState: 'ACTIVE', snapshotCapturedAt: new Date(t0 + 23 * 60_000).toISOString(), lastEventAt: new Date(t0 + 23 * 60_000).toISOString() }, t0 + 24 * 60_000).kind === 'active', 'fresh active');
check(presenceDisplayState({ liveStatus: 'OFFLINE' }, t0).kind === 'offline', 'offline kind');

console.log(failures === 0 ? 'snapshotFreshnessTests: PASS' : `snapshotFreshnessTests: ${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
