import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import {
  bandwidthSummary, flushBandwidth, recordBandwidth, thaiDateKey,
} from '../server/bandwidthStats.ts';

const db = new DatabaseSync(':memory:');
const today = thaiDateKey();
recordBandwidth('snapshot_upload', 150_000, 100, today);
recordBandwidth('snapshot_upload', 150_000, 100, today);
recordBandwidth('snapshot_download', 0, 140_000, today);
recordBandwidth('heartbeat', 300, 50, today);
recordBandwidth('api_other', 1_000, 5_000, today);
let s = bandwidthSummary(db);
assert.equal(s.today.snapshotUploadCount, 2);
assert.equal(s.today.snapshotUploadBytes, 300_000);
assert.equal(s.today.snapshotDownloadBytes, 140_000);
assert.equal(s.today.heartbeatCount, 1);
assert.equal(s.today.heartbeatBytes, 350);
assert.equal(s.today.totalBytes, 300_000 + 140_000 + 350 + 6_000);
assert.equal(s.monthTotals.totalBytes, s.today.totalBytes);
assert.ok(s.monthPercentOfQuota > 0 && s.monthPercentOfQuota < 1);
assert.ok(s.forecastMonthBytes >= s.monthTotals.totalBytes);
// second flush with no pending is a no-op (no double count)
flushBandwidth(db);
s = bandwidthSummary(db);
assert.equal(s.today.snapshotUploadCount, 2);
console.log('bandwidthStatsTests: PASS');

// Forecast: trailing completed days, never today x days-in-month.
{
  const db2 = new DatabaseSync(':memory:');
  const now = new Date('2027-01-08T05:00:00Z'); // 12:00 Bangkok, Jan 8
  for (let d = 1; d <= 7; d += 1) {
    recordBandwidth('api_other', 0, 100 * 1024 * 1024, `2027-01-0${d}`);
  }
  recordBandwidth('api_other', 0, 600 * 1024 * 1024, '2027-01-08');
  const f = bandwidthSummary(db2, now);
  assert.equal(f.trailing7Days, 7);
  assert.equal(f.trailing7AvgBytesPerDay, 100 * 1024 * 1024);
  // month-to-date 1300 MB + 100 MB x 23 remaining days
  assert.equal(f.forecastMonthBytes, (1300 + 2300) * 1024 * 1024);
  assert.equal(f.todayRateExceedsQuota, true); // 600 MB x 31 > 5 GB
  console.log('bandwidth forecast tests: PASS');
}
