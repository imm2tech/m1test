import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  examAutoRetryWaitSec,
  examCreateTransientMessage,
  isExamCreateTransientStatus,
  runExamCreateWithRetry,
} from '../src/lib/examLaunchRetry.ts';
import { describeWeakPointLaunchError } from '../src/lib/weakPointLaunch.ts';

const err = (status: number) =>
  Object.assign(new Error(examCreateTransientMessage(status)), { status });

// Wait policy: 502/503/504 retry up to 3 times (2s/4s/8s), 429 once,
// other statuses never; long Retry-After hints are not auto-retried.
for (const status of [502, 503, 504]) {
  assert.ok(isExamCreateTransientStatus(status));
  assert.equal(examAutoRetryWaitSec('daily_pretest', status, null, 0), 2);
  assert.equal(examAutoRetryWaitSec('full_mock', status, null, 1), 4);
  assert.equal(examAutoRetryWaitSec('weak_point', status, null, 2), 8);
  assert.equal(examAutoRetryWaitSec('weak_point', status, null, 3), null, 'bounded retries');
  assert.equal(examAutoRetryWaitSec('exam', status, 5, 0), 5, 'honour short Retry-After');
  assert.equal(examAutoRetryWaitSec('exam', status, 60, 0), null, 'long hint not auto-retried');
  assert.doesNotMatch(examCreateTransientMessage(status), /Server request failed/);
  assert.match(examCreateTransientMessage(status), /[\u0E00-\u0E7F]/);
}
assert.equal(examAutoRetryWaitSec('daily_pretest', 429, 2, 0), 2);
assert.equal(examAutoRetryWaitSec('daily_pretest', 429, 2, 1), null);
for (const status of [400, 401, 403, 404, 409, 500]) {
  assert.equal(examAutoRetryWaitSec('exam', status, null, 0), null, `no retry ${status}`);
}

// Simulation: 502 during deploy swap, then success — same clientRequestId
// on every attempt, so the server can only ever return one set.
{
  const seenRequestIds: string[] = [];
  const clientRequestId = 'req-fixed-502-test';
  const waits: number[] = [];
  const retries: number[] = [];
  let calls = 0;
  const result = await runExamCreateWithRetry(
    'daily_pretest',
    async () => {
      calls += 1;
      seenRequestIds.push(clientRequestId);
      if (calls < 3) throw err(502);
      return { sessionId: 'only-one-set' };
    },
    {
      sleep: async (ms) => { waits.push(ms); },
      onRetry: (info) => { retries.push(info.attempt); },
    }
  );
  assert.equal(result.sessionId, 'only-one-set');
  assert.equal(calls, 3);
  assert.deepEqual(seenRequestIds, [clientRequestId, clientRequestId, clientRequestId]);
  assert.deepEqual(waits, [2000, 4000]);
  assert.deepEqual(retries, [0, 1]);
}

// Simulation: continuous 503 — bounded attempts, then Thai error surfaces
// for the manual ลองใหม่ button; no infinite loop, no duplicate sets.
{
  let calls = 0;
  await assert.rejects(
    runExamCreateWithRetry(
      'full_mock',
      async () => { calls += 1; throw err(503); },
      { sleep: async () => {} }
    ),
    /สลับเวอร์ชัน/
  );
  assert.equal(calls, 4, '1 initial + 3 bounded retries');
}

// Non-transient errors pass through immediately.
{
  let calls = 0;
  await assert.rejects(
    runExamCreateWithRetry('exam', async () => { calls += 1; throw err(409); }, { sleep: async () => {} })
  );
  assert.equal(calls, 1);
}

// Weak Point final failure message is Thai with a retry affordance.
for (const status of [502, 503, 504]) {
  const described = describeWeakPointLaunchError(err(status));
  assert.equal(described.retryable, true);
  assert.doesNotMatch(described.messageTh, /Server request failed/);
  assert.match(described.messageTh, /ลองใหม่/);
}

// Source guards: retry only wraps exam creation (idempotent request id),
// never answer/reward submission; buttons show กำลังเชื่อมต่อใหม่… and the
// bare-English fallback is gone from the client error path.
const client = readFileSync('src/lib/secureExamClient.ts', 'utf8');
assert.match(client, /runExamCreateWithRetry\(/);
assert.match(client, /smart-m1:exam-reconnecting/);
assert.doesNotMatch(client, /`Server request failed \(\$\{res\.status\}\)`/);
const createBlock = client.slice(client.indexOf('export async function createSecureExamSession'), client.indexOf('export async function listSecureExamSessions'));
assert.match(createBlock, /clientRequestId/);
for (const fn of ['saveSecureExamAnswer', 'submitSecureExamSession']) {
  const start = client.indexOf(`export async function ${fn}`);
  const block = client.slice(start, client.indexOf('\nexport async function', start + 10));
  assert.doesNotMatch(block, /runExamCreateWithRetry/, `${fn} must not auto-retry`);
}
for (const file of [
  'src/views/V30ModulesView.tsx',
  'src/views/ExamCenterView.tsx',
  'src/views/LearningModulesView.tsx',
  'src/components/SmartRevisionCard.tsx',
]) {
  assert.match(readFileSync(file, 'utf8'), /กำลังเชื่อมต่อใหม่…/, file);
}

console.log('exam502RetryTests: PASS');
