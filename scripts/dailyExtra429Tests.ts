import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  examAutoRetryWaitSec,
  examCreateBucket,
  examCreateRateLimitMessage,
  examCreateRule,
  parseExamRetryAfterSeconds,
} from '../src/lib/examLaunchRetry.ts';

// 429 with real wait from body/header; bare proxy 429 still Thai, never English
assert.equal(parseExamRetryAfterSeconds({ retryAfterSeconds: 7 }, null), 7);
assert.equal(parseExamRetryAfterSeconds(null, '3'), 3);
assert.match(examCreateRateLimitMessage(65), /รออีก 1 นาที 5 วินาที/);
assert.doesNotMatch(examCreateRateLimitMessage(null), /Server request failed/);

// One safe auto-retry for Daily extra round AND every Exam Center mock
// mode (idempotent clientRequestId), only on 429, only short waits.
for (const mode of ['daily_pretest', 'full_mock', 'exam', 'practice', 'speed']) {
  assert.equal(examAutoRetryWaitSec(mode, 429, 2, 0), 2, mode);
  assert.equal(examAutoRetryWaitSec(mode, 429, null, 0), 2, mode);
  assert.equal(examAutoRetryWaitSec(mode, 429, 2, 1), null, `${mode} second retry`);
  assert.equal(examAutoRetryWaitSec(mode, 500, 2, 0), null, `${mode} non-429`);
  assert.equal(examAutoRetryWaitSec(mode, 429, 60, 0), null, `${mode} long wait`);
}

// Buckets separate per child and per mode: shared proxy IP / heartbeat /
// snapshot traffic can never lock another child or another mode.
assert.notEqual(examCreateBucket('mali', 'daily_pretest'), examCreateBucket('mung', 'daily_pretest'));
assert.notEqual(examCreateBucket('mali', 'daily_pretest'), examCreateBucket('mali', 'full_mock'));
assert.ok(examCreateRule('daily_pretest').limit > examCreateRule('full_mock').limit);

// Source guards: loading state, double-tap guard, idempotent retry,
// server dedupe + per-user bucket + JSON 429 with real wait.
const client = readFileSync('src/lib/secureExamClient.ts', 'utf8');
assert.match(client, /clientRequestId/);
assert.match(client, /examAutoRetryWaitSec/);
assert.match(client, /examCreateRateLimitMessage/);
const v30 = readFileSync('src/views/V30ModulesView.tsx', 'utf8');
assert.match(v30, /กำลังสร้างชุด…/);
assert.match(v30, /disabled=\{dailyLaunching\}/);
const center = readFileSync('src/views/ExamCenterView.tsx', 'utf8');
assert.match(center, /<fieldset disabled=\{examLaunching\}/);
assert.match(center, /กำลังสร้างชุดข้อสอบ…/);
const app = readFileSync('src/App.tsx', 'utf8');
assert.match(app, /examLaunching=\{examLaunching\}/);
assert.match(app, /setExamLaunching\(true\)/);
const routes = readFileSync('server/secureExamRoutes.ts', 'utf8');
assert.match(routes, /reusedExistingRequest: true/);
assert.match(routes, /examCreateBucket\(principal\.id, mode\)/);
assert.match(routes, /code: 'RATE_LIMITED'/);
assert.match(routes, /retryAfterSeconds: createDecision\.retryAfterSeconds/);
const db = readFileSync('server/db.ts', 'utf8');
assert.match(db, /ADD COLUMN client_request_id/);

console.log('dailyExtra429Tests: PASS');
