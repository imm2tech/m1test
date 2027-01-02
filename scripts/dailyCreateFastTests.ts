import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  ensureProtectedQuestionBankSeeded,
  getAutomaticQuestionDecisions,
  prewarmAutomaticQuestionDecisions,
  automaticQuestionDecisionStats,
  flushAutomaticQcCache,
} from '../server/secureQuestionStore.ts';
import { selectDailyPretestQuestions } from '../server/governanceService.ts';
import { examAutoRetryWaitSec, runExamCreateWithRetry } from '../src/lib/examLaunchRetry.ts';
import { examCreateProgressLabelTh } from '../src/lib/useExamReconnecting.ts';

function makeBank7020(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE protected_questions (
      id TEXT PRIMARY KEY, code TEXT, subject TEXT, topic TEXT, subtopic TEXT,
      difficulty TEXT, pool TEXT, question_type TEXT, question_text TEXT,
      choices_json TEXT, correct_index INTEGER, accepted_answers_json TEXT,
      explanation TEXT, hint TEXT, recommended_seconds INTEGER, active INTEGER,
      illustration_type TEXT, illustration_data_json TEXT,
      explanation_illustration_data_json TEXT, qc_status TEXT, qc_notes_json TEXT,
      source_tag TEXT, created_at TEXT, updated_at TEXT, grade_level TEXT
    );
    CREATE TABLE daily_pretest_passes (
      student_user_id TEXT, bangkok_date TEXT, question_ids_json TEXT
    );
    CREATE TABLE secure_exam_sessions (
      owner_user_id TEXT, mode TEXT, started_at TEXT,
      question_ids_json TEXT, choice_orders_json TEXT
    );
  `);
  ensureProtectedQuestionBankSeeded(db);
  const seeded = Number(
    (db.prepare('SELECT COUNT(*) AS c FROM protected_questions').get() as { c: number }).c
  );
  const subjects = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
  const grades = ['P4', 'P5', 'P6'];
  const insert = db.prepare(
    'INSERT INTO protected_questions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  db.exec('BEGIN');
  for (let i = seeded; i < 7020; i += 1) {
    const subject = subjects[i % 6];
    insert.run(
      `sim${i}`, `SIM${i}`, subject, `${subject} topic ${i % 50}`, `sub ${i % 20}`,
      i % 3 ? 'NORMAL' : 'BASIC', 'SECURE_EXAM', 'mcq',
      `คำถาม ${subject} ชุดเฉพาะหมายเลข ${i} ค่าที่ต้องพิจารณาคือ ${i + 3} และเงื่อนไขเฉพาะ ${i * 7} ข้อใดถูกต้อง`,
      JSON.stringify([`${i}`, `${i + 1}`, `${i + 2}`, `${i + 3}`]), 3, null,
      `เฉลย ${i + 3}`, 'คิดตามเงื่อนไข', 60, 1, 'none', null, null,
      'APPROVED', '[]', 'SIM', '2027-01-01', '2027-01-01', grades[Math.floor(i / 6) % 3]
    );
  }
  db.exec('COMMIT');
  return db;
}

const db = makeBank7020();
assert.equal(
  Number((db.prepare('SELECT COUNT(*) AS c FROM protected_questions').get() as { c: number }).c),
  7020
);

let started = performance.now();
getAutomaticQuestionDecisions(db);
const firstCallMs = performance.now() - started;
// Bootstrap with no cache audits in background slices and must not
// block the caller with a whole-bank synchronous audit.
assert.ok(firstCallMs < 5000, `bootstrap call blocked ${firstCallMs}ms`);
while (automaticQuestionDecisionStats(db).pending > 0) {
  await new Promise((resolve) => setTimeout(resolve, 25));
}
const decisions = getAutomaticQuestionDecisions(db);
const firstAuditMs = performance.now() - started;
assert.equal(decisions.size, 7020);
flushAutomaticQcCache(db);

started = performance.now();
getAutomaticQuestionDecisions(db);
const memoryMs = performance.now() - started;
assert.ok(memoryMs < 50, `memory cache should be instant, took ${memoryMs}ms`);

started = performance.now();
const dailyP6 = selectDailyPretestQuestions(db, 'u6', 'P6', new Date(), [], 20);
const dailyP6Ms = performance.now() - started;
assert.equal(dailyP6.length, 20);
assert.equal(new Set(dailyP6.map((q) => q.id)).size, 20);
assert.equal(new Set(dailyP6.map((q) => q.subject)).size, 6);
assert.ok(dailyP6Ms < 2000, `Daily P6 selection took ${dailyP6Ms}ms`);

started = performance.now();
const dailyP4 = selectDailyPretestQuestions(db, 'u4', 'P4', new Date(), [], 12);
const dailyP4Ms = performance.now() - started;
assert.equal(dailyP4.length, 12);
assert.ok(dailyP4.every((q) => q.gradeLevel === 'P4'));
assert.ok(dailyP4Ms < 2000, `Daily P4 selection took ${dailyP4Ms}ms`);

// Simulated restart: fresh local DB, same bank content, only the compact
// signature cache row restored (as the Turso durable snapshot would).
const cacheRow = db.prepare('SELECT * FROM automatic_qc_cache').get() as {
  signature: string;
  decisions_json: string;
  question_count: number;
  updated_at: string;
};
assert.ok(cacheRow, 'persistent QC cache row must exist after first audit');
const restarted = makeBank7020();
restarted.exec(
  `CREATE TABLE IF NOT EXISTS automatic_qc_cache (
     signature TEXT PRIMARY KEY, decisions_json TEXT NOT NULL,
     question_count INTEGER NOT NULL, updated_at TEXT NOT NULL
   )`
);
restarted
  .prepare('INSERT INTO automatic_qc_cache VALUES (?, ?, ?, ?)')
  .run(cacheRow.signature, cacheRow.decisions_json, cacheRow.question_count, cacheRow.updated_at);
const warmed = prewarmAutomaticQuestionDecisions(restarted);
assert.ok(['persistent', 'incremental'].includes(warmed.source), `restart source ${warmed.source}`);
assert.equal(warmed.pending, 0);
assert.equal(warmed.questions, 7020);
assert.ok(warmed.elapsedMs < firstAuditMs, 'persistent cache must beat a full audit');
started = performance.now();
assert.equal(selectDailyPretestQuestions(restarted, 'u6', 'P6', new Date(), [], 20).length, 20);
assert.ok(performance.now() - started < 2000, 'Daily after restart must stay fast');

// Retry policy: a client timeout retries once to collect the same set,
// never three more 20s attempts; 429/502 keep their bounded behaviour.
assert.equal(examAutoRetryWaitSec('daily_pretest', 504, null, 0, 'REQUEST_TIMEOUT'), 1);
assert.equal(examAutoRetryWaitSec('daily_pretest', 504, null, 1, 'REQUEST_TIMEOUT'), null);
assert.equal(examAutoRetryWaitSec('daily_pretest', 429, 3, 0), 3);
assert.equal(examAutoRetryWaitSec('daily_pretest', 502, null, 0), 2);

let attempts = 0;
const recovered = await runExamCreateWithRetry(
  'daily_pretest',
  async () => {
    attempts += 1;
    if (attempts === 1) {
      const err = new Error('slow') as Error & { status: number; code: string };
      err.status = 504;
      err.code = 'REQUEST_TIMEOUT';
      throw err;
    }
    return 'same-set';
  },
  { sleep: async () => undefined }
);
assert.equal(recovered, 'same-set');
assert.equal(attempts, 2);

// Progress wording names the current step and elapsed time.
assert.match(
  examCreateProgressLabelTh({ stage: 'selecting', attempt: 0, startedAtMs: 0 }, 9),
  /เลือกข้อจากคลัง.*9 วินาที/
);
assert.match(
  examCreateProgressLabelTh({ stage: 'retrying', attempt: 1, startedAtMs: 0 }, 21),
  /คำขอเดิม ไม่สร้างชุดซ้ำ/
);

// Source guards for the wiring that simulation cannot see.
const client = fs.readFileSync(new URL('../src/lib/secureExamClient.ts', import.meta.url), 'utf8');
assert.match(client, /timeoutMs: 12000/);
assert.match(client, /smart-m1:exam-create-progress/);
assert.match(client, /const body = \{ \.\.\.payload, clientRequestId \}/);
const dailyView = fs.readFileSync(new URL('../src/views/V30ModulesView.tsx', import.meta.url), 'utf8');
assert.match(dailyView, /ลองใหม่ด้วยคำขอเดิม/);
assert.match(dailyView, /dailyLaunchElapsedSec >= 12/);
const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
assert.match(app, /examLaunchPromiseRef\.current\) return examLaunchPromiseRef\.current/);
const durable = fs.readFileSync(new URL('../server/tursoDurableStore.ts', import.meta.url), 'utf8');
assert.match(durable, /automatic_qc_cache/);
const server = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
assert.match(server, /prewarmAutomaticQuestionDecisions\(db\)/);

console.log(
  `dailyCreateFastTests: PASS firstAudit=${Math.round(firstAuditMs)}ms memory=${Math.round(memoryMs)}ms ` +
    `dailyP6=${Math.round(dailyP6Ms)}ms dailyP4=${Math.round(dailyP4Ms)}ms ` +
    `restartPrewarm=${warmed.elapsedMs}ms cacheBytes=${cacheRow.decisions_json.length}`
);
