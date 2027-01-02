/**
 * Smart Mistake Fixer security tests.
 *
 * Run:  tsx scripts/mistakeFixerSecurityTests.ts
 *   or: node scripts/mistakeFixerSecurityTests.ts   (Node >= 22 type stripping)
 *
 * The real server/learningSuiteRoutes.ts is transpiled in a temp dir with
 * its imports stubbed (express, question bank, auth, Turso, ...) and the
 * real src/lib/learningSuiteTypes.ts, then driven through its actual
 * hydrate/check/record handlers against an in-memory SQLite database.
 * Bangkok "next day" is simulated by offsetting Date by +24h steps.
 */
// @ts-nocheck -- harness stubs untyped server dependencies at runtime
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRepo = (rel: string) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

let passed = 0;
const check = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
};

/* ---------------- static leak checks ---------------- */
const serverSrc = readRepo('server/learningSuiteRoutes.ts');
const panelSrc = readRepo('src/components/learning/SmartMistakeFixerPanel.tsx');
const typesSrc = readRepo('src/lib/learningSuiteTypes.ts');
const clientSrc = readRepo('src/lib/learningSuiteClient.ts');

check('hydrate handler sends no correctIndex/explanation', () => {
  const start = serverSrc.indexOf("'/learning-suite/mistake-fixer/hydrate'");
  const end = serverSrc.indexOf("'/learning-suite/assignments/:id/questions'", start);
  const block = serverSrc.slice(start, end);
  assert.ok(start > 0 && end > start);
  assert.ok(!/correctIndex\s*:/.test(block), 'hydrate must not send correctIndex');
  assert.ok(!/explanationTh\s*:/.test(block), 'hydrate must not send explanationTh');
  assert.ok(!/q\.explanation/.test(block), 'hydrate hints must not derive from explanation');
});

check('panel has no local answer key', () => {
  assert.ok(!/\.correctIndex/.test(panelSrc), 'panel must not read correctIndex');
  assert.ok(!/currentItem\.explanation/.test(panelSrc));
  assert.ok(panelSrc.includes('checkMistakeFixerAnswer'));
});

check('public MistakeFixerItem type has no answer key; client exposes check', () => {
  const iface = typesSrc.slice(
    typesSrc.indexOf('export interface MistakeFixerItem'),
    typesSrc.indexOf('export interface MistakeFixerFallbackItem')
  );
  assert.ok(!iface.includes('correctIndex') && !iface.includes('explanationTh'));
  assert.ok(clientSrc.includes("'/api/learning-suite/mistake-fixer/check'"));
});

/* ---------------- transpile harness ---------------- */
const stripImports = (src: string): string => {
  const out: string[] = [];
  let inImport = false;
  for (const line of src.split('\n')) {
    if (!inImport && /^import[\s{]/.test(line)) {
      inImport = !line.trimEnd().endsWith(';');
      continue;
    }
    if (inImport) {
      if (line.trimEnd().endsWith(';')) inImport = false;
      continue;
    }
    out.push(line);
  }
  return out.join('\n');
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-tests-'));
try {
  // Real shared types (fallback bank, progress normalize), sprint30 stubbed.
  const typesModule = path.join(tmp, 'learningSuiteTypes.ts');
  fs.writeFileSync(
    typesModule,
    'const normalizeSprint30Records = (raw: unknown) => (raw && typeof raw === "object" ? raw : {});\n' +
      stripImports(typesSrc)
  );
  const types = (await import(pathToFileURL(typesModule).href)) as Record<string, unknown>;

  // Question bank fixture: q1/q2 evidenced per-student, q3 never evidenced.
  const bank = new Map<string, Record<string, unknown>>([
    ['q1', { id: 'q1', subject: 'math', topic: 't1', question: '1+1?', choices: ['1', '2', '3', '4'], correctIndex: 1, hint: 'นับนิ้ว', explanation: 'SECRET_EXPLANATION_Q1', active: true }],
    ['q2', { id: 'q2', subject: 'math', topic: 't2', question: '2+2?', choices: ['3', '4', '5', '6'], correctIndex: 1, hint: 'บวกซ้ำ', explanation: 'SECRET_EXPLANATION_Q2', active: true }],
    ['q3', { id: 'q3', subject: 'math', topic: 't3', question: '3+3?', choices: ['5', '6', '7', '8'], correctIndex: 1, hint: 'h', explanation: 'SECRET_EXPLANATION_Q3', active: true }],
  ]);

  const routes = new Map<string, Array<(...args: never[]) => unknown>>();
  const routerStub = {
    post: (p: string, ...h: Array<(...args: never[]) => unknown>) => routes.set(`POST ${p}`, h),
    get: (p: string, ...h: Array<(...args: never[]) => unknown>) => routes.set(`GET ${p}`, h),
    put: (p: string, ...h: Array<(...args: never[]) => unknown>) => routes.set(`PUT ${p}`, h),
    patch: (p: string, ...h: Array<(...args: never[]) => unknown>) => routes.set(`PATCH ${p}`, h),
    delete: (p: string, ...h: Array<(...args: never[]) => unknown>) => routes.set(`DELETE ${p}`, h),
    use: () => undefined,
  };

  const bangkokKey = (d: Date = new Date()): string =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);

  (globalThis as Record<string, unknown>).__mfDeps = {
    types,
    bank,
    routerStub,
    bangkokKey,
  };

  const prelude = `
import crypto from 'node:crypto';
const __deps = globalThis.__mfDeps;
const express = { Router: () => __deps.routerStub };
const sanitizeText = (v, max) => String(v ?? '').slice(0, max);
const sha256Hex = (v) => v;
const verifyFirebaseGoogleIdToken = async () => null;
const resolveFirebaseBearerPrincipal = async () => null;
const checkAdminPermissionAsync = async () => false;
const getStudentGradeRecord = () => ({ effectiveGrade: 'P6' });
const ensureTursoSchema = async () => {};
const getTursoClient = () => { throw new Error('turso stub'); };
const adminListActiveSessions = async () => [];
const homeworkCountsForStudent = () => ({});
const isAdminOnline = () => false;
const parseAssignmentDueMs = () => null;
const getBangkokDateKey = __deps.bangkokKey;
const areQuestionStemsNearDuplicates = () => false;
const getAutomaticQuestionDecisions = () => new Map();
const getProtectedQuestionsByIds = (_db, ids) => new Map(ids.filter((id) => __deps.bank.has(id)).map((id) => [id, __deps.bank.get(id)]));
const getStudentQuestionExposureMap = () => new Map();
const isQuestionAllowedForUsage = () => true;
const recordStudentSeenQuestions = () => {};
const shuffleChoicesForDelivery = (choices, correctIndex) => {
  const order = [1, 2, 3, 0];
  return { choices: order.map((i) => choices[i]), correctIndex: order.indexOf(correctIndex), choiceOrder: order };
};
const sanitizeHint = (_id, hint) => hint || '';
const withMathScienceIllustration = (q) => q;
const detectTrapKeywords = () => [];
const getSprint30DaySpec = () => null;
const mergeSprint30Record = (a) => a;
const {
  ASSIGNMENT_GRADE_SHORT_LABELS, EXTRA_FUN_LAB_STAGE_IDS, FORMULA_FLASHCARDS,
  MISTAKE_FIXER_FALLBACK_ITEMS, SCIENCE_ALL_LABS_BONUS_COINS,
  SCIENCE_LAB_REWARD_COINS, SCIENCE_VISUAL_LABS, SCIENCE_VISUAL_LAB_IDS,
  createDefaultLearningSuiteProgress, mergeExtraFunLabRecord,
  normalizeLearningSuiteProgress,
} = __deps.types;
`;
  const serverModule = path.join(tmp, 'learningSuiteRoutes.ts');
  fs.writeFileSync(serverModule, prelude + stripImports(serverSrc));
  const server = (await import(pathToFileURL(serverModule).href)) as {
    createLearningSuiteRouter: (db: unknown, opts: unknown) => unknown;
  };

  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE user_learning_suite (uid TEXT PRIMARY KEY, data_json TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE user_wallets (user_id TEXT PRIMARY KEY, coins INTEGER NOT NULL, xp INTEGER NOT NULL, level INTEGER NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE user_coin_ledger (
      id TEXT PRIMARY KEY, user_id TEXT, display_name TEXT, direction TEXT,
      source_type TEXT, source_label TEXT, delta_coins INTEGER, delta_xp INTEGER,
      balance_after INTEGER, detail TEXT, breakdown_json TEXT,
      related_run_id TEXT, created_at TEXT);
    CREATE TABLE audit_logs (
      id TEXT PRIMARY KEY, timestamp TEXT, actor_user_id TEXT, actor_role TEXT,
      event_type TEXT, target_id TEXT, status TEXT, ip_address TEXT, detail TEXT);
  `);

  const principals: Record<string, Record<string, unknown>> = {
    s1: { id: 's1', role: 'STUDENT', status: 'ACTIVE', displayName: 'S1', email: 's1@x' },
    s2: { id: 's2', role: 'STUDENT', status: 'ACTIVE', displayName: 'S2', email: 's2@x' },
    s3: { id: 's3', role: 'STUDENT', status: 'ACTIVE', displayName: 'S3', email: 's3@x' },
  };
  server.createLearningSuiteRouter(db, {
    sessionCookieName: 'sid',
    firebasePrincipalResolver: async (token: string) => principals[token.split('.')[0]] ?? null,
    googleTokenVerifier: async () => null,
  });

  const evidence = (uid: string, qid: string) =>
    db
      .prepare(
        `INSERT OR IGNORE INTO learning_suite_wrong_evidence
         (user_id, question_id, first_wrong_at, last_wrong_at) VALUES (?, ?, ?, ?)`
      )
      .run(uid, qid, new Date().toISOString(), new Date().toISOString());

  interface Resp { status: number; body: Record<string, never> & Record<string, unknown> }
  const call = async (route: string, uid: string, body: unknown): Promise<Resp> => {
    const handlers = routes.get(route);
    assert.ok(handlers, `route ${route} registered`);
    const req = {
      headers: { authorization: `Bearer ${uid}.x.y`, 'x-requested-with': 'test' },
      body,
      params: {},
      query: {},
    };
    let status = 200;
    let payload: Record<string, unknown> = {};
    const res = {
      status(code: number) { status = code; return res; },
      json(data: Record<string, unknown>) { payload = data; return res; },
    };
    let idx = 0;
    const next = async (): Promise<void> => {
      const handler = handlers[idx++];
      if (handler) await (handler as (...a: unknown[]) => unknown)(req, res, next);
    };
    await next();
    return { status, body: payload as Resp['body'] };
  };
  const hydrate = (uid: string, ids: string[]) =>
    call('POST /learning-suite/mistake-fixer/hydrate', uid, {
      entries: ids.map((questionId) => ({ questionId, wrongCount: 2 })),
    });
  const checkAns = (uid: string, questionId: string, selectedChoiceText: string) =>
    call('POST /learning-suite/mistake-fixer/check', uid, { questionId, selectedChoiceText });
  const record = (uid: string, results: Array<{ questionId: string; selectedChoiceText: string }>) =>
    call('POST /learning-suite/mistake-fixer/record', uid, { results });
  const wallet = (uid: string): number =>
    Number(
      (db.prepare('SELECT coins FROM user_wallets WHERE user_id = ?').get(uid) as { coins?: number } | undefined)
        ?.coins ?? 0
    );
  const progressOf = (body: Record<string, unknown>, qid: string) =>
    (body.progress as { mistakeProgress: Record<string, { consecutiveCorrect: number; totalAttempts: number; graduated: boolean }> })
      .mistakeProgress[qid];

  // Bangkok next-day simulation: offset every new Date()/Date.now() by days.
  const RealDate = Date;
  let dayOffsetMs = 0;
  class OffsetDate extends RealDate {
    constructor(...args: never[]) {
      if (args.length === 0) super(RealDate.now() + dayOffsetMs);
      else super(...(args as [never]));
    }
    static now(): number { return RealDate.now() + dayOffsetMs; }
  }
  globalThis.Date = OffsetDate as DateConstructor;
  const nextDay = () => { dayOffsetMs += 24 * 60 * 60 * 1000; };

  /* ---- hydrate evidence gate + no leak ---- */
  let r = await hydrate('s1', ['q1']);
  check('hydrate without wrong evidence -> 403, no answer material', () => {
    assert.equal(r.status, 403);
    assert.ok(!JSON.stringify(r.body).includes('SECRET_EXPLANATION'));
  });

  evidence('s1', 'q1');
  evidence('s1', 'q2');
  r = await hydrate('s1', ['q1', 'q3']);
  check('hydrate mixed batch returns only evidenced item, without key/explanation', () => {
    assert.equal(r.status, 200);
    const items = r.body.items as Array<Record<string, unknown>>;
    assert.equal(items.length, 1);
    assert.equal(items[0].questionId, 'q1');
    assert.ok(!('correctIndex' in items[0]));
    assert.ok(!('explanationTh' in items[0]));
    assert.ok(!JSON.stringify(items).includes('SECRET_EXPLANATION'));
    assert.equal(items[0].answeredToday, false);
  });

  /* ---- check/record evidence gate ---- */
  r = await checkAns('s1', 'q3', '6');
  check('check without wrong evidence -> 403', () => assert.equal(r.status, 403));
  r = await record('s1', [{ questionId: 'q3', selectedChoiceText: '6' }]);
  check('record without wrong evidence -> 403, no coins', () => {
    assert.equal(r.status, 403);
    assert.equal(wallet('s1'), 0);
  });
  r = await checkAns('s1', 'nope_q', 'x');
  check('check unknown question -> 403', () => assert.equal(r.status, 403));
  r = await checkAns('s1', 'q1', 'not-a-choice');
  check('check non-choice text -> 400 and does not lock', () => assert.equal(r.status, 400));

  /* ---- first-answer lock across check/record (wrong first) ---- */
  r = await checkAns('s1', 'q1', '1'); // wrong (correct is '2')
  check('check wrong first answer reveals only after locking', () => {
    assert.equal(r.status, 200);
    assert.equal(r.body.isCorrect, false);
    assert.equal(r.body.alreadyAnswered, false);
    assert.equal(r.body.correctChoiceText, '2');
    assert.equal(r.body.explanationTh, 'SECRET_EXPLANATION_Q1');
  });
  r = await checkAns('s1', 'q1', '2'); // retry correct same day
  check('check retry same day returns locked wrong answer', () => {
    assert.equal(r.body.alreadyAnswered, true);
    assert.equal(r.body.isCorrect, false);
    assert.equal(r.body.selectedChoiceText, '1');
  });
  r = await record('s1', [{ questionId: 'q1', selectedChoiceText: '2' }]);
  check('record same day applies locked wrong answer (streak 0, no coins)', () => {
    assert.equal(r.status, 200);
    assert.equal(progressOf(r.body, 'q1').consecutiveCorrect, 0);
    assert.equal(progressOf(r.body, 'q1').totalAttempts, 1);
    assert.equal(r.body.coinsAwarded, 0);
  });
  r = await record('s1', [{ questionId: 'q1', selectedChoiceText: '2' }]);
  check('record repeat same day does not re-apply', () => {
    assert.equal(progressOf(r.body, 'q1').totalAttempts, 1);
    assert.equal((r.body.results as Array<{ alreadyApplied: boolean }>)[0].alreadyApplied, true);
  });
  r = await hydrate('s1', ['q1']);
  check('hydrate flags answeredToday after lock', () => {
    assert.equal((r.body.items as Array<{ answeredToday: boolean }>)[0].answeredToday, true);
  });

  /* ---- next day correct -> streak 1, same-day repeat no growth ---- */
  nextDay();
  r = await checkAns('s1', 'q1', '2');
  assert.equal(r.body.isCorrect, true);
  r = await record('s1', [
    { questionId: 'q1', selectedChoiceText: '2' },
    { questionId: 'q1', selectedChoiceText: '2' },
  ]);
  check('next-day correct -> streak 1, duplicate in batch counted once, no graduation', () => {
    assert.equal(progressOf(r.body, 'q1').consecutiveCorrect, 1);
    assert.equal(progressOf(r.body, 'q1').totalAttempts, 2);
    assert.equal(r.body.newlyGraduatedCount, 0);
    assert.equal(r.body.coinsAwarded, 0);
  });
  r = await record('s1', [{ questionId: 'q1', selectedChoiceText: '2' }]);
  check('same-day correct repeat does not increase streak or graduate', () => {
    assert.equal(progressOf(r.body, 'q1').consecutiveCorrect, 1);
    assert.equal(progressOf(r.body, 'q1').graduated, false);
    assert.equal(r.body.coinsAwarded, 0);
  });

  /* ---- following day correct -> graduate + coins exactly once ---- */
  nextDay();
  const concurrent = await Promise.all(
    Array.from({ length: 5 }, () => record('s1', [{ questionId: 'q1', selectedChoiceText: '2' }]))
  );
  check('concurrent record submissions graduate/credit exactly once', () => {
    assert.equal(concurrent.reduce((a, c) => a + Number(c.body.coinsAwarded), 0), 15);
    assert.equal(concurrent.reduce((a, c) => a + Number(c.body.newlyGraduatedCount), 0), 1);
    assert.equal(wallet('s1'), 15);
  });
  r = await checkAns('s1', 'q1', '1');
  check('check after record returns locked correct answer', () => {
    assert.equal(r.body.alreadyAnswered, true);
    assert.equal(r.body.isCorrect, true);
    assert.equal(r.body.selectedChoiceText, '2');
  });
  nextDay();
  r = await record('s1', [{ questionId: 'q1', selectedChoiceText: '2' }]);
  check('already-graduated question never re-credits', () => {
    assert.equal(r.body.coinsAwarded, 0);
    assert.equal(wallet('s1'), 15);
  });

  /* ---- batch atomicity: one forbidden item rejects all ---- */
  evidence('s2', 'q2');
  r = await record('s2', [
    { questionId: 'q2', selectedChoiceText: '4' },
    { questionId: 'q3', selectedChoiceText: '6' },
  ]);
  check('record batch with no-evidence item -> 403 atomic', () => assert.equal(r.status, 403));
  r = await record('s2', [{ questionId: 'q2', selectedChoiceText: '4' }]);
  check('valid item was not locked/applied by rejected batch', () => {
    assert.equal(r.status, 200);
    assert.equal(progressOf(r.body, 'q2').consecutiveCorrect, 1);
    assert.equal(progressOf(r.body, 'q2').totalAttempts, 1);
  });

  /* ---- concurrent check with different answers: one lock wins ---- */
  evidence('s3', 'q1');
  const checks = await Promise.all([
    checkAns('s3', 'q1', '1'),
    checkAns('s3', 'q1', '2'),
    checkAns('s3', 'q1', '3'),
  ]);
  check('concurrent check submissions share one locked first answer', () => {
    const lockedTexts = new Set(checks.map((c) => c.body.selectedChoiceText));
    assert.equal(lockedTexts.size, 1);
    assert.equal(checks.filter((c) => c.body.alreadyAnswered === false).length, 1);
  });

  /* ---- fallback trap: no evidence needed, still daily lock + coins once ---- */
  r = await checkAns('s2', 'trap_math_01', '10');
  assert.equal(r.body.isCorrect, true);
  r = await record('s2', [{ questionId: 'trap_math_01', selectedChoiceText: '10' }]);
  check('fallback trap day 1 -> streak 1', () => {
    assert.equal(progressOf(r.body, 'trap_math_01').consecutiveCorrect, 1);
    assert.equal(r.body.coinsAwarded, 0);
  });
  r = await record('s2', [{ questionId: 'trap_math_01', selectedChoiceText: '10' }]);
  check('fallback trap same-day repeat -> no streak growth', () => {
    assert.equal(progressOf(r.body, 'trap_math_01').consecutiveCorrect, 1);
  });
  nextDay();
  const trapConcurrent = await Promise.all(
    Array.from({ length: 4 }, () =>
      record('s2', [{ questionId: 'trap_math_01', selectedChoiceText: '10' }])
    )
  );
  check('fallback trap next day graduates, coins once under concurrency', () => {
    assert.equal(trapConcurrent.reduce((a, c) => a + Number(c.body.coinsAwarded), 0), 15);
    assert.equal(wallet('s2'), 15);
  });

  globalThis.Date = RealDate;
  console.log(`\nPASS ${passed} mistake-fixer security checks (run id ${crypto.randomBytes(3).toString('hex')})`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
