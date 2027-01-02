/**
 * Offline pack + printable exam security guards.
 * Covers: bundle wrong-code rate limit (10/5min, lock 2min, only
 * definitive wrong codes count, per-admin bucket), 503 instead of a
 * 200 0-question pack while the automatic-QC cache warms, on-device
 * offline-code lock (5/5min, lock 2min), strict import envelopes for
 * encryptedQuestions + encryptedAnswerVault (legacy/tampered packs
 * refused), student printable grade ceiling via gradeLevel and
 * questionIds, answer key hidden for never-completed questions, and
 * OMR rows matching the question count. No camera OMR scan exists in
 * this repo, so none is claimed here.
 * รัน: npx tsx scripts/offlinePrintSecurityTests.ts
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { getAuthDatabase, resetSingletonDbForTests } from '../server/db.ts';
import { sha256Hex } from '../server/authCrypto.ts';
import { createOfflinePackRouter } from '../server/offlinePackRoutes.ts';
import { createPrintableExamRouter } from '../server/printableExamRoutes.ts';
import { automaticQuestionDecisionStats } from '../server/secureQuestionStore.ts';
import { encryptOfflineAnswerVaultServer } from '../server/offlinePackCrypto.ts';
import { getBangkokAcademicYear } from '../src/lib/gradePolicy.ts';
import { buildPrintableExamHtml } from '../src/lib/printableExamBuilder.ts';
import { encryptOfflinePayload } from '../src/lib/offlineVaultCrypto.ts';
import {
  applyOfflineCodeFailure,
  assertValidOfflinePackEnvelopes,
  clearOfflineCodeFailures,
  evaluateOfflineCodeLock,
  fetchOfflinePackBundleFromServer,
  importOfflinePackFromJsonFile,
  verifyOfflineAccessCode,
} from '../src/lib/offlinePackStore.ts';
import type { Question } from '../src/types/exam.ts';

// Isolated local Turso file: rate-limit buckets never touch prod.
process.env.TURSO_LOCAL_PATH = `/tmp/m1test-offline-print-${process.pid}.db`;
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}
async function checkAsync(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const CODE = 'correct-code-123';

function seedUser(
  db: ReturnType<typeof getAuthDatabase>,
  opts: { id: string; role: string; gradeLevel?: 'P4' | 'P5' | 'P6' }
): string {
  const now = new Date().toISOString();
  const rawToken = `tok_${crypto.randomBytes(16).toString('hex')}`;
  db.prepare(
    `INSERT OR REPLACE INTO users (id, username, email, display_name, password_hash, password_salt, role, status, grade_level, grade_academic_year, grade_locked, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'test_hash', 'test_salt', ?, 'ACTIVE', ?, ?, 1, ?, ?)`
  ).run(
    opts.id,
    opts.id,
    `${opts.id}@example.com`,
    opts.id,
    opts.role,
    opts.gradeLevel ?? null,
    opts.gradeLevel ? getBangkokAcademicYear() : null,
    now,
    now
  );
  if (opts.gradeLevel) {
    db.prepare(
      `INSERT OR REPLACE INTO student_grade_records (user_id, grade_level, academic_year, locked, updated_by, updated_at)
       VALUES (?, ?, ?, 1, 'test', ?)`
    ).run(opts.id, opts.gradeLevel, getBangkokAcademicYear(), now);
  }
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    `sess_${crypto.randomBytes(8).toString('hex')}`,
    opts.id,
    sha256Hex(rawToken),
    new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    now,
    now
  );
  return rawToken;
}

async function main(): Promise<void> {
  /* ---------- on-device lock: pure transitions ---------- */
  check('local lock: 5 failures in 5min lock 2min, then expire', () => {
    const t0 = 1_700_000_000_000;
    let state = { failures: [] as number[], lockedUntil: 0 };
    for (let i = 0; i < 4; i += 1) state = applyOfflineCodeFailure(state, t0 + i * 1000);
    assert.equal(evaluateOfflineCodeLock(state, t0 + 4000).locked, false);
    state = applyOfflineCodeFailure(state, t0 + 4000);
    const locked = evaluateOfflineCodeLock(state, t0 + 5000);
    assert.equal(locked.locked, true);
    assert.ok(locked.retryAfterSeconds > 100 && locked.retryAfterSeconds <= 120);
    assert.equal(evaluateOfflineCodeLock(state, t0 + 4000 + 2 * 60_000).locked, false);
    // Failures older than the window do not accumulate.
    let spread = { failures: [] as number[], lockedUntil: 0 };
    for (let i = 0; i < 5; i += 1) {
      spread = applyOfflineCodeFailure(spread, t0 + i * 2 * 60_000);
    }
    assert.equal(evaluateOfflineCodeLock(spread, t0 + 8 * 60_000).locked, false);
  });

  /* ---------- import envelopes ---------- */
  const sampleQuestions = [1, 2].map(
    (n) =>
      ({
        id: `q-test-${n}`,
        code: `TEST-${n}`,
        subject: 'math',
        topic: 'ทดสอบ',
        subtopic: 'ทดสอบ',
        difficulty: 'NORMAL',
        gradeLevel: 'P4',
        questionType: 'mcq',
        question: `โจทย์ทดสอบข้อ ${n} ค่าเท่าใด`,
        choices: ['หนึ่ง', 'สอง', 'สาม', 'สี่'],
        correctIndex: 0,
        explanation: 'เฉลยทดสอบ',
        hint: '',
        recommendedSeconds: 60,
        active: true,
        illustration_type: 'none',
      }) as unknown as Question
  );
  const encryptedQuestions = await encryptOfflinePayload(
    JSON.stringify(sampleQuestions),
    CODE
  );
  const { encryptedAnswerVault } = await encryptOfflineAnswerVaultServer({
    questions: sampleQuestions,
    pin: CODE,
    lockedBy: 'test',
    lockedByRole: 'SUPER_ADMIN',
  });
  const goodPack = {
    meta: { packId: 'TEST-PACK', totalQuestions: 2 },
    artworkUrls: [],
    encryptedQuestions,
    encryptedAnswerVault,
  };
  check('envelope: real encrypted pack passes both envelopes', () => {
    const out = assertValidOfflinePackEnvelopes(structuredClone(goodPack) as never);
    assert.equal(out.encryptedQuestions.ctB64, encryptedQuestions.ctB64);
    assert.equal(out.encryptedAnswerVault.ctB64, encryptedAnswerVault.ctB64);
  });
  check('envelope: legacy plaintext / missing / malformed parts refused', () => {
    const cases: Array<Record<string, unknown>> = [
      { questions: sampleQuestions }, // legacy plaintext, no envelopes
      { ...goodPack, questions: sampleQuestions }, // plaintext riding along
      { encryptedAnswerVault }, // missing encryptedQuestions
      { encryptedQuestions }, // missing vault
      {
        ...goodPack,
        encryptedQuestions: { ...encryptedQuestions, saltB64: undefined },
      },
      { ...goodPack, encryptedQuestions: { ...encryptedQuestions, alg: 'none' } },
      { ...goodPack, encryptedAnswerVault: { ...encryptedAnswerVault, ivB64: '' } },
      {
        ...goodPack,
        encryptedAnswerVault: { ...encryptedAnswerVault, tagB64: 'AAAA' },
      },
      {
        ...goodPack,
        encryptedQuestions: { ...encryptedQuestions, ctB64: 'not!base64!' },
      },
      {
        ...goodPack,
        encryptedAnswerVault: { ...encryptedAnswerVault, iterations: 9_999_999 },
      },
      { ...goodPack, encryptedQuestions: { ...encryptedQuestions, kdf: 'MD5' } },
    ];
    for (const c of cases) {
      assert.throws(
        () => assertValidOfflinePackEnvelopes(c as never),
        /ปฏิเสธการนำเข้า/
      );
    }
  });

  /* ---------- client: local lock + import tamper + empty bundle ---------- */
  const storage = new Map<string, string>();
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
  };
  const realFetch = globalThis.fetch;
  let fetchCalls = 0;
  let fetchResponder: () => { status: number; body: unknown } = () => ({
    status: 401,
    body: { error: 'รหัสออฟไลน์ไม่ถูกต้อง' },
  });
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    const { status, body } = fetchResponder();
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    };
  }) as unknown as typeof fetch;

  await checkAsync('local lock: 5 wrong codes lock the 6th even if correct', async () => {
    clearOfflineCodeFailures();
    fetchResponder = () => ({ status: 401, body: { error: 'รหัสออฟไลน์ไม่ถูกต้อง' } });
    for (let i = 0; i < 5; i += 1) {
      await assert.rejects(() => verifyOfflineAccessCode('wrong-code'), /ไม่ถูกต้อง/);
    }
    const callsBefore = fetchCalls;
    fetchResponder = () => ({ status: 200, body: { ok: true } });
    await assert.rejects(() => verifyOfflineAccessCode(CODE), /ผิดหลายครั้ง/);
    assert.equal(fetchCalls, callsBefore, 'locked attempt must not hit the server');
    clearOfflineCodeFailures();
    await verifyOfflineAccessCode(CODE); // sets in-memory code for import tests
  });

  const tamperCt = (ctB64: string) =>
    (ctB64.startsWith('A') ? 'B' : 'A') + ctB64.slice(1);
  const fakeFile = (pack: unknown) =>
    ({ text: async () => JSON.stringify(pack) }) as File;
  await checkAsync('import: tampered ciphertext in either part refused', async () => {
    await assert.rejects(
      () =>
        importOfflinePackFromJsonFile(
          fakeFile({
            ...goodPack,
            encryptedQuestions: {
              ...encryptedQuestions,
              ctB64: tamperCt(encryptedQuestions.ctB64),
            },
          })
        ),
      /ปฏิเสธการนำเข้า/
    );
    await assert.rejects(
      () =>
        importOfflinePackFromJsonFile(
          fakeFile({
            ...goodPack,
            encryptedAnswerVault: {
              ...encryptedAnswerVault,
              ctB64: tamperCt(encryptedAnswerVault.ctB64),
            },
          })
        ),
      /ปฏิเสธการนำเข้า/
    );
    await assert.rejects(
      () => importOfflinePackFromJsonFile(fakeFile({ questions: sampleQuestions })),
      /ปฏิเสธการนำเข้า/
    );
  });

  await checkAsync('bundle client: 503 error and 200-empty both refused', async () => {
    fetchResponder = () => ({
      status: 503,
      body: { error: 'ระบบกำลังตรวจคุณภาพคลังข้อสอบ', code: 'OFFLINE_PACK_QC_WARMING' },
    });
    await assert.rejects(
      () =>
        fetchOfflinePackBundleFromServer({
          preset: 'lite',
          grade: 'P4',
          subjects: ['math'],
          unlockPin: CODE,
        }),
      /ตรวจคุณภาพ/
    );
    fetchResponder = () => ({
      status: 200,
      body: { ok: true, meta: {}, artworkUrls: [], questions: [], encryptedAnswerVault },
    });
    await assert.rejects(
      () =>
        fetchOfflinePackBundleFromServer({
          preset: 'lite',
          grade: 'P4',
          subjects: ['math'],
          unlockPin: CODE,
        }),
      /ชุดว่าง/
    );
  });
  globalThis.fetch = realFetch;

  /* ---------- server: bundle rate limit + QC-warming 503 ---------- */
  resetSingletonDbForTests();
  const db = getAuthDatabase(':memory:');
  const adminToken = seedUser(db, { id: `off_admin_${process.pid}`, role: 'SUPER_ADMIN' });
  const admin2Token = seedUser(db, { id: `off_admin2_${process.pid}`, role: 'SUPER_ADMIN' });
  const studentToken = seedUser(db, {
    id: `off_student_p4_${process.pid}`,
    role: 'STUDENT',
    gradeLevel: 'P4',
  });

  const app = express();
  app.use(express.json());
  app.use(
    '/api',
    createOfflinePackRouter(db, {
      sessionCookieName: 'smart_m1_sid',
      offlineCodeVerifier: async (pin) =>
        pin === CODE ? 'ok' : pin === 'not-configured-code' ? 'not_configured' : 'wrong',
    })
  );
  app.use('/api', createPrintableExamRouter(db, { sessionCookieName: 'smart_m1_sid' }));
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, token: string, body: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `smart_m1_sid=${token}`,
      },
      body: JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, data: await res.json() };
  };
  const bundleBody = (unlockPin: string) => ({
    preset: 'lite',
    grade: 'P4',
    subjects: ['math'],
    unlockPin,
  });

  try {
    // First bundle call on a cold QC cache: decisions are still
    // pending in background slices, so this must be a retryable 503,
    // never a 200 pack with 0 questions.
    await checkAsync('bundle: QC warming answers 503, not 200 with 0 questions', async () => {
      const r = await post('/api/offline-pack/bundle', adminToken, bundleBody(CODE));
      assert.equal(r.status, 503);
      assert.equal(r.data.code, 'OFFLINE_PACK_QC_WARMING');
      assert.equal(r.headers.get('retry-after'), '30');
      assert.equal(r.data.questions, undefined);
    });

    await checkAsync('bundle: only wrong codes count; 10th locks 2min with 429', async () => {
      // Malformed pin and not-configured do not count toward the lock.
      assert.equal((await post('/api/offline-pack/bundle', adminToken, bundleBody('x'))).status, 400);
      assert.equal(
        (await post('/api/offline-pack/bundle', adminToken, bundleBody('not-configured-code'))).status,
        404
      );
      for (let i = 0; i < 9; i += 1) {
        const r = await post('/api/offline-pack/bundle', adminToken, bundleBody('wrong-code'));
        assert.equal(r.status, 401, `wrong #${i + 1}`);
      }
      const tenth = await post('/api/offline-pack/bundle', adminToken, bundleBody('wrong-code'));
      assert.equal(tenth.status, 429);
      assert.equal(tenth.data.code, 'OFFLINE_BUNDLE_CODE_RATE_LIMITED');
      const retryAfter = Number(tenth.headers.get('retry-after'));
      assert.ok(retryAfter > 0 && retryAfter <= 120, `Retry-After ${retryAfter}`);
      // Even the correct code is refused while locked...
      const locked = await post('/api/offline-pack/bundle', adminToken, bundleBody(CODE));
      assert.equal(locked.status, 429);
    });

    // Wait for the background QC audit to finish, then a different
    // admin (per-principal bucket: not locked by the first admin)
    // packs successfully.
    const deadline = Date.now() + 90_000;
    while (automaticQuestionDecisionStats(db).decisions === 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
    }
    assert.ok(automaticQuestionDecisionStats(db).decisions > 0, 'QC cache warmed');

    await checkAsync('bundle: other admin not locked; pack has questions, no answers', async () => {
      const r = await post('/api/offline-pack/bundle', admin2Token, bundleBody(CODE));
      assert.equal(r.status, 200);
      assert.ok(r.data.questions.length > 0);
      assert.equal(r.data.meta.totalQuestions, r.data.questions.length);
      assert.ok(r.data.questions.every((q: Record<string, unknown>) => !('correctIndex' in q)));
      for (const field of ['alg', 'saltB64', 'ivB64', 'tagB64', 'ctB64']) {
        assert.ok(r.data.encryptedAnswerVault[field], `vault.${field}`);
      }
    });

    /* ---------- printable: grade ceiling + answer key + OMR ---------- */
    await checkAsync('printable: P4 student asking P6 gets a P4 sheet, key hidden', async () => {
      const r = await post('/api/printable-exam/generate', studentToken, {
        preset: 'general_5subj',
        gradeLevel: 'P6',
        count: 10,
        includeAnswerKey: true,
      });
      assert.equal(r.status, 200);
      assert.equal(r.data.gradeLevel, 'P4');
      assert.equal(r.data.totalQuestions, r.data.questions.length);
      assert.ok(r.data.questions.length > 0);
      assert.ok(r.data.questions.every((q: { gradeLevel: string }) => q.gradeLevel === 'P4'));
      assert.deepEqual(
        r.data.questions.map((q: { number: number }) => q.number),
        r.data.questions.map((_: unknown, i: number) => i + 1)
      );
      // Never-completed questions: no answer key leaks.
      assert.equal(r.data.answerKeyIncluded, false);
      assert.ok(
        r.data.questions.every(
          (q: Record<string, unknown>) => !('correctIndex' in q) && !('explanation' in q)
        )
      );
      const html = buildPrintableExamHtml(r.data, {
        includeOmrSheet: true,
        includeAnswerKey: true,
      });
      const omrRows = html.split('class="omr-row"').length - 1;
      assert.equal(omrRows, r.data.totalQuestions, 'OMR rows match question count');
      assert.ok(!html.includes('แผ่นเฉลยและคำอธิบายละเอียด'), 'no answer key section');
    });

    await checkAsync('printable: P4 student asking all also lands on P4', async () => {
      const r = await post('/api/printable-exam/generate', studentToken, {
        preset: 'custom',
        subject: 'math',
        gradeLevel: 'all',
        count: 5,
        includeAnswerKey: false,
      });
      assert.equal(r.status, 200);
      assert.equal(r.data.gradeLevel, 'P4');
      assert.ok(r.data.questions.every((q: { gradeLevel: string }) => q.gradeLevel === 'P4'));
    });

    await checkAsync('printable: questionIds above grade refused, own grade serves', async () => {
      const p6 = db
        .prepare(
          "SELECT id FROM protected_questions WHERE grade_level = 'P6' AND active = 1 LIMIT 3"
        )
        .all() as Array<{ id: string }>;
      const p4 = db
        .prepare(
          "SELECT id FROM protected_questions WHERE grade_level = 'P4' AND active = 1 AND subject = 'math' LIMIT 10"
        )
        .all() as Array<{ id: string }>;
      assert.ok(p6.length > 0 && p4.length > 0);
      const mixed = await post('/api/printable-exam/generate', studentToken, {
        preset: 'custom',
        gradeLevel: 'P6',
        count: 10,
        includeAnswerKey: true,
        questionIds: [...p6.map((r) => r.id), ...p4.map((r) => r.id)],
      });
      assert.equal(mixed.status, 200);
      assert.ok(mixed.data.questions.length > 0);
      assert.ok(
        mixed.data.questions.every((q: { gradeLevel: string }) => q.gradeLevel === 'P4')
      );
      assert.ok(
        mixed.data.questions.every(
          (q: { id: string }) => !p6.some((r) => r.id === q.id)
        )
      );
      const onlyP6 = await post('/api/printable-exam/generate', studentToken, {
        preset: 'custom',
        gradeLevel: 'P6',
        count: 5,
        includeAnswerKey: true,
        questionIds: p6.map((r) => r.id),
      });
      assert.equal(onlyP6.status, 404);
    });

    await checkAsync('printable: admin still gets P6 sheet with answer key', async () => {
      const r = await post('/api/printable-exam/generate', admin2Token, {
        preset: 'custom',
        subject: 'math',
        gradeLevel: 'P6',
        count: 5,
        includeAnswerKey: true,
      });
      assert.equal(r.status, 200);
      assert.equal(r.data.gradeLevel, 'P6');
      assert.equal(r.data.answerKeyIncluded, true);
      assert.ok(
        r.data.questions.every((q: Record<string, unknown>) => 'correctIndex' in q)
      );
    });
  } finally {
    server.close();
  }

  console.log(`\nofflinePrintSecurityTests: ${passed} passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
