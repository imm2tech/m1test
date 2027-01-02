import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  automaticQuestionDecisionStats,
  ensureProtectedQuestionBankSeeded,
  flushAutomaticQcCache,
  getAutomaticQuestionDecisions,
  isQuestionAllowedForUsage,
  selectQuestionsWithShortfallAnalysis,
} from '../server/secureQuestionStore.ts';
import { selectDailyPretestQuestions } from '../server/governanceService.ts';

function makeBank(target = 7020): DatabaseSync {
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
  for (let i = seeded; i < target; i += 1) {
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

function insertDynamic(db: DatabaseSync, start: number, count: number): string[] {
  const subjects = ['math', 'science', 'english', 'thai', 'social', 'aptitude'];
  const insert = db.prepare(
    'INSERT INTO protected_questions VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  const ids: string[] = [];
  db.exec('BEGIN');
  for (let n = 0; n < count; n += 1) {
    const i = start + n;
    const subject = subjects[i % 6];
    const id = `q-dyn-sim-${i}`;
    ids.push(id);
    insert.run(
      id, `DYN-SIM-${i}`, subject, `${subject} dynamic ${i % 30}`, 'dyn',
      'NORMAL', 'SECURE_EXAM', 'mcq',
      `ข้อสร้างใหมระหว่างวัน ${subject} หมายเลข ${i} ค่าเฉพาะ ${i + 11} เงื่อนไข ${i * 13} ข้อใดถูกต้อง`,
      JSON.stringify([`${i}`, `${i + 1}`, `${i + 2}`, `${i + 11}`]), 3, null,
      `เฉลย ${i + 11}`, 'คิดตามเงื่อนไข', 60, 1, 'none', null, null,
      'REVIEW_REQUIRED', '[]', 'DYNAMIC_FRESH_GEN', '2027-01-02', '2027-01-02', 'P6'
    );
  }
  db.exec('COMMIT');
  return ids;
}

async function waitPending(db: DatabaseSync): Promise<void> {
  const deadline = Date.now() + 120_000;
  while (automaticQuestionDecisionStats(db).pending > 0) {
    assert.ok(Date.now() < deadline, 'background incremental audit did not finish');
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const db = makeBank();
let started = performance.now();
getAutomaticQuestionDecisions(db);
const bootstrapCallMs = performance.now() - started;
assert.ok(bootstrapCallMs < 5000, `bootstrap blocked ${bootstrapCallMs}ms`);
await waitPending(db);
assert.equal(getAutomaticQuestionDecisions(db).size, 7020);
flushAutomaticQcCache(db);

// Small diff during the day (dynamic generation inside selection):
// audits inline, Daily stays fast and complete.
const smallIds = insertDynamic(db, 10000, 16);
started = performance.now();
const afterSmall = getAutomaticQuestionDecisions(db);
const smallMs = performance.now() - started;
assert.ok(smallMs < 2000, `small incremental audit took ${smallMs}ms`);
for (const id of smallIds) assert.ok(afterSmall.has(id), `new question ${id} must be audited`);
started = performance.now();
const daily = selectDailyPretestQuestions(db, 'u6', 'P6', new Date(), [], 20);
const dailyMs = performance.now() - started;
assert.equal(daily.length, 20);
assert.equal(new Set(daily.map((q) => q.subject)).size, 6);
assert.ok(dailyMs < 2000, `Daily after bank change took ${dailyMs}ms`);

// Large diff: returns immediately, pending questions stay out of
// decisive sets, unchanged pool keeps serving complete sets.
const largeIds = insertDynamic(db, 20000, 200);
started = performance.now();
const duringLarge = getAutomaticQuestionDecisions(db);
const largeCallMs = performance.now() - started;
assert.ok(largeCallMs < 2000, `large diff blocked caller ${largeCallMs}ms`);
assert.ok(automaticQuestionDecisionStats(db).pending > 0, 'large diff must queue background audit');
for (const id of largeIds.slice(0, 20)) {
  assert.ok(!duringLarge.has(id), `pending question ${id} must not serve before audit`);
}
started = performance.now();
assert.equal(selectDailyPretestQuestions(db, 'u6b', 'P6', new Date(), [], 20).length, 20);
assert.ok(performance.now() - started < 2000, 'Daily during background audit must stay fast');
await waitPending(db);
const afterLarge = getAutomaticQuestionDecisions(db);
for (const id of largeIds) assert.ok(afterLarge.has(id), `audited question ${id} must join pool`);

// One edited question re-audits inline; stale decision never serves.
const editId = smallIds[0];
db.prepare('UPDATE protected_questions SET question_text = ? WHERE id = ?').run(
  'ข้อที่แก้เนื้อหาระหว่างวัน ค่าเฉพาะ 99991 เงื่อนไขใหม่ทั้งหมด ข้อใดถูกต้อง',
  editId
);
started = performance.now();
assert.ok(getAutomaticQuestionDecisions(db).has(editId));
assert.ok(performance.now() - started < 2000, 'single edit re-audit must stay fast');

// Every central selection path stays fast after bank changes.
const paths: Array<[string, () => number]> = [
  ['exam20', () => selectQuestionsWithShortfallAnalysis(db, {
    mode: 'exam', subject: 'all', count: 20, gradeLevel: 'P6',
    shortfallResolution: 'include_review_repeats',
  }).selected.length],
  ['fullMock80', () => selectQuestionsWithShortfallAnalysis(db, {
    mode: 'full_mock', subject: 'all', count: 80, gradeLevel: 'P6',
    shortfallResolution: 'include_review_repeats',
  }).selected.length],
  ['weakPointTopUp10', () => selectQuestionsWithShortfallAnalysis(db, {
    mode: 'weak_point', subject: 'all', count: 10, gradeLevel: 'P6',
    requestedQuestionIds: smallIds.slice(0, 3),
  }).selected.length],
  ['practice20', () => selectQuestionsWithShortfallAnalysis(db, {
    mode: 'practice', subject: 'all', count: 20, gradeLevel: 'P4',
    shortfallResolution: 'include_review_repeats',
  }).selected.length],
];
const pathMs: Record<string, number> = {};
for (const [name, run] of paths) {
  started = performance.now();
  const count = run();
  pathMs[name] = Math.round(performance.now() - started);
  assert.ok(count > 0, `${name} returned no questions`);
  assert.ok(pathMs[name] < 5000, `${name} took ${pathMs[name]}ms`);
}
assert.equal(paths[2][1](), 10, 'weak point top-up must complete 10');

// Usage gate reads the same incremental map.
const sample = selectDailyPretestQuestions(db, 'u4', 'P4', new Date(), [], 12);
assert.equal(sample.length, 12);
assert.ok(sample.every((q) => isQuestionAllowedForUsage(db, q, 'exam')));

// Legacy whole-bank cache migration: existing decisions serve at once,
// brand-new ids stay out, background re-verification completes.
flushAutomaticQcCache(db);
const legacyRow = db
  .prepare('SELECT decisions_json FROM automatic_qc_cache WHERE signature = ?')
  .get('incremental-v3') as { decisions_json: string };
const legacyEntries = (JSON.parse(legacyRow.decisions_json) as {
  entries: Array<[string, string, unknown]>;
}).entries;
const legacyDb = makeBank();
const legacyNewIds = insertDynamic(legacyDb, 30000, 8);
legacyDb.exec(
  `CREATE TABLE IF NOT EXISTS automatic_qc_cache (
     signature TEXT PRIMARY KEY, decisions_json TEXT NOT NULL,
     question_count INTEGER NOT NULL, updated_at TEXT NOT NULL
   )`
);
legacyDb
  .prepare('INSERT INTO automatic_qc_cache VALUES (?, ?, ?, ?)')
  .run(
    'v2:7020:dead:beef',
    JSON.stringify(legacyEntries.map((entry) => entry[2])),
    legacyEntries.length,
    '2027-01-02T00:00:00.000Z'
  );
started = performance.now();
const legacyDecisions = getAutomaticQuestionDecisions(legacyDb);
assert.ok(performance.now() - started < 5000, 'legacy migration must not block');
assert.ok(legacyDecisions.size > 6000, 'legacy decisions must serve immediately');
for (const id of legacyNewIds) {
  // Small brand-new diff audits inline before serving.
  assert.ok(legacyDecisions.has(id), 'brand-new id must be audited before serving');
}
assert.ok(
  automaticQuestionDecisionStats(legacyDb).pending > 0,
  'legacy decisions must queue background re-verification'
);
assert.equal(
  selectDailyPretestQuestions(legacyDb, 'u6c', 'P6', new Date(), [], 20).length,
  20,
  'Daily must complete during legacy re-verification'
);
await waitPending(legacyDb);
for (const id of legacyNewIds) {
  assert.ok(getAutomaticQuestionDecisions(legacyDb).has(id));
}

// Source guards: every creation surface has progress/timeout wiring.
const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
assert.match(read('../src/views/ExamCenterView.tsx'), /ExamCreateProgressBanner/);
assert.match(read('../src/views/LearningModulesView.tsx'), /ExamCreateProgressBanner/);
assert.match(read('../src/components/SmartRevisionCard.tsx'), /ExamCreateProgressBanner/);
assert.match(read('../src/lib/learningSuiteClient.ts'), /isDraw \? 12000 : 15000/);
assert.match(read('../src/lib/funLabStageClient.ts'), /isDraw \? 12000 : 15000/);
assert.match(read('../src/lib/printableExamBuilder.ts'), /controller\.abort\(\), 20000/);
assert.match(read('../src/lib/offlinePackStore.ts'), /AbortSignal\.timeout\(30000\)/);
assert.match(read('../src/App.tsx'), /clientRequestId: launchClientRequestId/);
assert.match(read('../src/lib/secureExamClient.ts'), /timeoutMs: 12000/);
const store = read('../server/secureQuestionStore.ts');
assert.match(store, /INCREMENTAL_INLINE_LIMIT/);
assert.match(store, /automatic_qc_dirty/);
assert.doesNotMatch(store, /full automatic audit/);

console.log(
  `incrementalQcTests: PASS bootstrapCall=${Math.round(bootstrapCallMs)}ms ` +
    `smallDiff=${Math.round(smallMs)}ms daily=${Math.round(dailyMs)}ms ` +
    `largeDiffCall=${Math.round(largeCallMs)}ms paths=${JSON.stringify(pathMs)}`
);
