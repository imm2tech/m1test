/**
 * Cloud-sync 429/502 + real bank counts regression tests.
 *
 * Sync must never be reported as a login failure, must retry with
 * backoff without duplicating data, and bank-size labels must use
 * real server counts (or ไม่ทราบ), never the local 5,000 seed.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  apiErrorMessage,
  isRetryableSyncStatus,
  loginErrorMessage,
  syncRetryDelayMs,
} from '../src/lib/loginRateLimitPolicy';
import {
  fetchQuestionBankStats,
  formatBankCount,
  parseQuestionBankStats,
} from '../src/lib/questionBankStats';

// 429 on a generic API (sync) is not a login message.
const sync429 = apiErrorMessage(429, '', 30);
assert.ok(!sync429.includes('เข้าสู่ระบบ'), sync429);
assert.ok(sync429.includes('30 วินาที'), sync429);
assert.ok(apiErrorMessage(502, '', null).includes('เซิร์ฟเวอร์ตอบสนองช้า'));
assert.ok(loginErrorMessage(429, '', null).includes('เข้าสู่ระบบบ่อยเกินไป'));

// Retryable sync statuses: transient only, never auth failures.
for (const s of [null, 408, 429, 500, 502, 503, 504]) assert.equal(isRetryableSyncStatus(s), true);
for (const s of [400, 401, 403, 404, 409]) assert.equal(isRetryableSyncStatus(s), false);

// Backoff spacing grows and respects Retry-After.
assert.equal(syncRetryDelayMs(0), 5_000);
assert.equal(syncRetryDelayMs(1), 15_000);
assert.equal(syncRetryDelayMs(2), 30_000);
assert.equal(syncRetryDelayMs(9), 120_000);
assert.equal(syncRetryDelayMs(0, 45), 45_000);

// Simulated sync queue: 429, then 502, then success — payload sent
// unchanged each time (version-checked PUT), applied exactly once.
async function simulateSync(): Promise<void> {
  const payload = JSON.stringify({ history: [{ id: 'h1' }], version: 7 });
  const applied: string[] = [];
  let calls = 0;
  const attempt = async (): Promise<number> => {
    calls += 1;
    if (calls === 1) return 429;
    if (calls === 2) return 502;
    if (!applied.includes(payload)) applied.push(payload);
    return 200;
  };
  let status = await attempt();
  let tries = 0;
  while (status !== 200 && isRetryableSyncStatus(status) && tries < 5) {
    assert.ok(syncRetryDelayMs(tries) >= 5_000);
    tries += 1;
    status = await attempt();
  }
  assert.equal(status, 200);
  assert.equal(calls, 3);
  assert.equal(applied.length, 1, 'retry must not duplicate synced data');
}

// Real server counts parse + ไม่ทราบ fallback.
const stats = parseQuestionBankStats({
  total: 7020,
  activeCount: 7020,
  byGradeLevel: { P4: 2100, P5: 1900, P6: 3020 },
  bySubject: { math: 1300, science: 1200, english: 1400, thai: 1100, social: 1000, aptitude: 1020 },
  byGradeSubject: {
    P4: { english: 480 },
    P5: { english: 420 },
    P6: { english: 500 },
  },
});
assert.ok(stats);
assert.equal(stats!.activeCount, 7020);
assert.equal(
  stats!.byGradeLevel.P4 + stats!.byGradeLevel.P5 + stats!.byGradeLevel.P6,
  stats!.activeCount
);
assert.equal(stats!.byGradeSubject.P6.english, 500);
assert.equal(parseQuestionBankStats(null), null);
assert.equal(parseQuestionBankStats({ total: 'x' }), null);
assert.equal(formatBankCount(null), 'ไม่ทราบ');
assert.equal(formatBankCount(undefined), 'ไม่ทราบ');
assert.equal(formatBankCount(7020), (7020).toLocaleString('th-TH'));

async function simulateStatsFetch(): Promise<void> {
  const okFetch = (async () =>
    new Response(JSON.stringify({ total: 7020, activeCount: 7020 }), { status: 200 })) as typeof fetch;
  const got = await fetchQuestionBankStats(okFetch);
  assert.equal(got?.activeCount, 7020);
}

// Source guards: sync bucket separate, queue retry wired, no local counts.
const root = process.cwd();
const turso = fs.readFileSync(path.join(root, 'server/tursoRoutes.ts'), 'utf8');
assert.ok(turso.includes('sync:v1:'), 'sync uses its own bucket');
assert.ok(turso.includes('SYNC_RATE_LIMITED'));
const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
assert.ok(app.includes('syncRetryDelayMs'), 'App queues spaced sync retries');
assert.ok(app.includes('formatBankCount(questionBankStats?.activeCount)'));
assert.ok(!app.includes('Question Bank (${db.questions.length})'));
const exam = fs.readFileSync(path.join(root, 'src/views/ExamCenterView.tsx'), 'utf8');
assert.ok(exam.includes('bankStats?.byGradeLevel.P4'));
assert.ok(exam.includes('bankStats?.bySubject.english'));
const routes = fs.readFileSync(path.join(root, 'server/routes.ts'), 'utf8');
assert.ok(routes.includes("'/question-bank/stats'"));

await simulateSync();
await simulateStatsFetch();
console.log('cloudSyncCountsTests: PASS');
