import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import WebSocket from 'ws';
import type { MultiplayerHub } from '../server/multiplayerRoutes.ts';
import { ensureSecondaryAdminTable } from '../server/secondaryAdminService.ts';
import { getAuthDatabase, resetSingletonDbForTests } from '../server/db.ts';
import { SESSION_COOKIE_NAME, createApiRouter } from '../server/routes.ts';
import {
  ensureProtectedQuestionBankSeeded,
  getOrComputeAcademicQcReport,
  getProtectedQuestionsByIds,
  getQuestionBankAggregateStats,
} from '../server/secureQuestionStore.ts';
import {
  ScryptBusyError,
  hashPassword,
  sha256Hex,
  validateAdminPasswordStrength,
  validatePasswordForRole,
  verifyPassword,
} from '../server/authCrypto.ts';
import { createJsonBodyParser } from '../server/bodyLimits.ts';
import { publicErrorMessage, serverErrorMessage } from '../server/publicError.ts';
import { verifyBase64FileSignature } from '../server/fileSignature.ts';
import {
  OFFLINE_VAULT_ITERATIONS,
  encryptOfflineAnswerVaultServer,
} from '../server/offlinePackCrypto.ts';
import {
  claimOwnerPassword,
  issuePasswordRecoveryCode,
  loginWithPassword,
  recoverPasswordWithCode,
  registerWithPassword,
  resolveSessionUser,
  setUserPassword,
} from '../server/tursoAuth.ts';
import { adminSetUserAdminHidden } from '../server/tursoAdminStore.ts';
import { buildAdminTodayDashboard } from '../server/todayDashboard.ts';
import { grantServerReward } from '../server/economyService.ts';
import { crossGradePairRewardFactor } from '../src/lib/crossGradeDuel.ts';
import {
  decryptOfflineAnswerVault,
  decryptOfflinePayload,
  encryptOfflinePayload,
} from '../src/lib/offlineVaultCrypto.ts';
import {
  clearRateLimit,
  peekRateLimit,
  recordRateLimitHit,
} from '../server/rateLimiter.ts';
import { ensureTursoSchema, getTursoClient } from '../server/tursoDb.ts';
import { normalizeMathFoundationProgress } from '../src/lib/mathFunLabTypes.ts';
import {
  buildP4EnglishStageQuestions,
  buildP4MathStageQuestions,
  buildP4ScienceStageQuestions,
} from '../src/lib/funLabQuestionExpander.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import { evaluateIntegrity, shouldWarnBeforeUnloadOnLastRefresh } from '../src/lib/integrityPolicy.ts';
import { resolveAuthLandingModule } from '../src/lib/authLanding.ts';

interface TestResult {
  name: string;
  ok: boolean;
  ms: number;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(name: string, fn: () => Promise<void> | void): Promise<void> {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  PASS  ${name} (${Date.now() - t0}ms)`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, ok: false, ms: Date.now() - t0, error: msg });
    console.error(`  FAIL  ${name}: ${msg}`);
  }
}

function seedTestUserWithSession(
  db: ReturnType<typeof getAuthDatabase>,
  opts: {
    id: string;
    username: string;
    email: string;
    role: 'STUDENT' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
    gradeLevel?: 'P4' | 'P5' | 'P6';
  }
): string {
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const rawToken = `tok_${crypto.randomBytes(16).toString('hex')}`;
  const tokenHash = sha256Hex(rawToken);
  const academicYear = new Date().getFullYear() + 543;

  db.prepare(
    `INSERT OR REPLACE INTO users (id, username, email, display_name, password_hash, password_salt, role, status, grade_level, grade_academic_year, grade_locked, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'test_hash', 'test_salt', ?, 'ACTIVE', ?, ?, 1, ?, ?)`
  ).run(
    opts.id,
    opts.username,
    opts.email,
    opts.username,
    opts.role,
    opts.gradeLevel ?? null,
    opts.gradeLevel ? academicYear : null,
    now,
    now
  );

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(`sess_${crypto.randomBytes(8).toString('hex')}`, opts.id, tokenHash, expiresAt, now, now);

  return rawToken;
}

function correctIndexOf(
  db: ReturnType<typeof getAuthDatabase>,
  questionId: string
): number {
  const row = db
    .prepare('SELECT correct_index FROM protected_questions WHERE id = ?')
    .get(questionId) as { correct_index: number } | undefined;
  assert.ok(row, `question ${questionId} must exist in bank`);
  return row.correct_index;
}

async function main(): Promise<void> {
  console.log('\n[1/2] Running Native Node.js v22 ESM Server & Bank Regression Suite...');
  // Isolated local Turso file so assignment tests never touch dev/prod data.
  process.env.TURSO_LOCAL_PATH = `/tmp/m1test-regression-${process.pid}.db`;
  // Regression runs against production-like headers: Preview mock must
  // stay off here (previewModeTests covers the AI Studio iframe case).
  process.env.DISABLE_PREVIEW_MOCK = '1';
  resetSingletonDbForTests();
  const db = getAuthDatabase(':memory:');
  // Time-of-day independence: disable the student curfew ONLY in this
  // in-memory test database so the suite passes at any Bangkok hour
  // (default curfew 20:00-05:00 otherwise 403s student APIs at night).
  // Production settings are untouched; curfew behaviour itself is
  // covered by scripts/curfewTests.ts.
  db.prepare(
    `INSERT INTO system_settings (key, value_json, updated_by, updated_at)
     VALUES ('governance', ?, 'regression-suite', ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
  ).run(JSON.stringify({ curfewEnabled: false }), new Date().toISOString());
  ensureProtectedQuestionBankSeeded(db);

  await runTest('Question Bank has >= 4,000 active questions across all 6 subjects & P4–P6', () => {
    const stats = getQuestionBankAggregateStats(db);
    assert.ok(
      stats.activeCount >= 4000,
      `Expected >= 4000 active questions, got ${stats.activeCount}`
    );
    for (const subj of ['math', 'science', 'english', 'thai', 'social', 'aptitude'] as const) {
      assert.ok((stats.bySubject[subj] ?? 0) > 100, `Subject ${subj} count too low`);
    }
    for (const grade of ['P4', 'P5', 'P6'] as const) {
      assert.ok((stats.byGradeLevel[grade] ?? 0) > 500, `Grade ${grade} count too low`);
    }
  });

  await runTest('Academic QC report passes with 100% APPROVED, 0 REJECTED, 0 duplicates', () => {
    const qc = getOrComputeAcademicQcReport(db, true);
    assert.equal(qc.byStatus.REJECTED, 0, `Expected 0 rejected, got ${qc.byStatus.REJECTED}`);
    assert.equal(
      qc.byStatus.REVIEW_REQUIRED,
      0,
      `Expected 0 review_required, got ${qc.byStatus.REVIEW_REQUIRED}`
    );
    assert.equal(qc.duplicateQuestions, 0, `Expected 0 duplicates, got ${qc.duplicateQuestions}`);
    assert.equal(qc.blockedFromExamCount, 0, `Expected 0 blocked, got ${qc.blockedFromExamCount}`);
    assert.equal(qc.approvedForExamCount, qc.totalQuestions, 'Not all questions are approved');
  });

  await runTest('All 4,000 illustrations have 0 empty payloads, 0 answer leaks, and cover visual subjects', () => {
    const allIds = (
      db.prepare('SELECT id FROM protected_questions WHERE active = 1').all() as Array<{ id: string }>
    ).map((r) => r.id);
    const qs = Array.from(getProtectedQuestionsByIds(db, allIds).values());
    let emptyDataCount = 0;
    let leakCount = 0;
    let mathScienceMissing = 0;
    let aptitudeWithIll = 0;
    let socialWithIll = 0;
    let englishWithIll = 0;

    for (const q of qs) {
      const hasIll = q.illustration_type && q.illustration_type !== 'none' && Boolean(q.illustration_data);
      if (q.illustration_type && q.illustration_type !== 'none' && !q.illustration_data) {
        emptyDataCount += 1;
      }
      if ((q.subject === 'math' || q.subject === 'science') && !hasIll) {
        mathScienceMissing += 1;
      }
      if (q.subject === 'aptitude' && hasIll) aptitudeWithIll += 1;
      if (q.subject === 'social' && hasIll) socialWithIll += 1;
      if (q.subject === 'english' && hasIll) englishWithIll += 1;

      if (
        hasIll &&
        q.illustration_type !== 'english_scene' &&
        q.illustration_type !== 'thai_reading' &&
        q.illustration_type !== 'chart_table'
      ) {
        const ans = (q.choices?.[q.correctIndex] || '').trim();
        if (ans.length >= 4 && !q.question.includes(ans) && JSON.stringify(q.illustration_data).includes(ans)) {
          leakCount += 1;
        }
      }
    }

    assert.equal(emptyDataCount, 0, `Found ${emptyDataCount} illustrations with empty payload`);
    assert.equal(mathScienceMissing, 0, `Found ${mathScienceMissing} math/science questions missing illustrations`);
    assert.equal(leakCount, 0, `Found ${leakCount} illustrations leaking exact answer`);
    assert.ok(aptitudeWithIll >= 150, `Expected >= 150 illustrated aptitude items, got ${aptitudeWithIll}`);
    assert.ok(socialWithIll >= 25, `Expected >= 25 illustrated social items, got ${socialWithIll}`);
    assert.ok(englishWithIll >= 55, `Expected >= 55 illustrated english items, got ${englishWithIll}`);
  });

  // Boot an ephemeral Express server on port 0 for API & security smoke tests
  const app = express();
  app.use(createJsonBodyParser());
  let mpHub: MultiplayerHub | null = null;
  app.use(
    '/api',
    createApiRouter(db, {
      onMultiplayerHubCreated: (hub) => {
        mpHub = hub;
      },
    })
  );

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  (mpHub as MultiplayerHub | null)?.attachWebSocketServer(server);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const studentToken = seedTestUserWithSession(db, {
      id: 'reg_student_1',
      username: 'reg_student',
      email: 'reg_student@example.com',
      role: 'STUDENT',
      gradeLevel: 'P6',
    });
    const parentToken = seedTestUserWithSession(db, {
      id: 'reg_parent_1',
      username: 'reg_parent',
      email: 'reg_parent@example.com',
      role: 'PARENT',
    });
    const adminToken = seedTestUserWithSession(db, {
      id: 'reg_admin_1',
      username: 'reg_admin',
      email: 'reg_admin@example.com',
      role: 'SUPER_ADMIN',
    });

    await runTest('CSRF guard blocks POST /api/printable-exam/generate without X-Requested-With (403)', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: 'general_5subj', count: 20, includeAnswerKey: true }),
      });
      assert.equal(res.status, 403);
    });

    await runTest('Unauthenticated POST /api/printable-exam/generate returns 401', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
        },
        body: JSON.stringify({ preset: 'general_5subj', count: 20, includeAnswerKey: true }),
      });
      assert.equal(res.status, 401);
    });

    await runTest('STUDENT printable exam strips answer keys for uncompleted questions', async () => {
      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Authorization: `Bearer ${studentToken}`,
        },
        body: JSON.stringify({
          preset: 'general_5subj',
          gradeLevel: 'P6',
          count: 25,
          includeAnswerKey: true,
        }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        ok: boolean;
        totalQuestions: number;
        answerKeyIncluded: boolean;
        answerKeyAuthorized: boolean;
        questions: Array<{ correctIndex?: number; explanation?: string }>;
      };
      assert.equal(data.ok, true);
      assert.equal(data.totalQuestions, 25);
      assert.equal(data.answerKeyIncluded, false);
      assert.equal(data.answerKeyAuthorized, false);
      assert.ok(
        data.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'Answer keys leaked to student printable sheet!'
      );
    });

    await runTest('PARENT printable answer key requires an ACTIVE student link', async () => {
      // Unlinked parent: sheet is generated but the key is withheld.
      const unlinkedRes = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Authorization: `Bearer ${parentToken}`,
        },
        body: JSON.stringify({
          preset: 'gifted_smte',
          gradeLevel: 'P6',
          count: 20,
          includeAnswerKey: true,
        }),
      });
      assert.equal(unlinkedRes.status, 200);
      const unlinked = (await unlinkedRes.json()) as {
        answerKeyIncluded: boolean;
        answerKeyNoticeTh: string;
        questions: Array<{ correctIndex?: number; explanation?: string }>;
      };
      assert.equal(unlinked.answerKeyIncluded, false, 'unlinked parent must not get the key');
      assert.ok(unlinked.answerKeyNoticeTh.includes('เชื่อมต่อ'), 'Thai link notice expected');
      assert.ok(
        unlinked.questions.every(
          (q) => q.correctIndex === undefined && q.explanation === undefined
        ),
        'answer key leaked to unlinked parent'
      );

      // Link the parent to the seeded student in Turso, then the key opens.
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      await tdb.execute({
        sql: `INSERT OR REPLACE INTO parent_links
              (link_id, parent_uid, student_uid, status, linked_at, updated_at)
              VALUES (?, ?, ?, 'ACTIVE', ?, ?)`,
        args: [
          'link_reg_parent_student',
          'reg_parent_1',
          'reg_student_1',
          new Date().toISOString(),
          new Date().toISOString(),
        ],
      });

      const res = await fetch(`${baseUrl}/api/printable-exam/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Authorization: `Bearer ${parentToken}`,
        },
        body: JSON.stringify({
          preset: 'gifted_smte',
          gradeLevel: 'P6',
          count: 20,
          includeAnswerKey: true,
        }),
      });
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        ok: boolean;
        totalQuestions: number;
        answerKeyIncluded: boolean;
        answerKeyAuthorized: boolean;
        questions: Array<{ correctIndex?: number; explanation?: string }>;
      };
      assert.equal(data.ok, true);
      assert.equal(data.totalQuestions, 20);
      assert.equal(data.answerKeyIncluded, true);
      assert.equal(data.answerKeyAuthorized, true);
      assert.ok(
        data.questions.every(
          (q) =>
            typeof q.correctIndex === 'number' &&
            q.correctIndex >= 0 &&
            q.correctIndex <= 3 &&
            typeof q.explanation === 'string' &&
            q.explanation.length > 0
        ),
        'Parent printable sheet missing valid answer key/explanation'
      );
    });

    await runTest('SUPER_ADMIN GET /api/admin/command/export-csv returns valid CSV', async () => {
      const res = await fetch(`${baseUrl}/api/admin/command/export-csv`, {
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
      });
      assert.equal(res.status, 200);
      const ct = res.headers.get('content-type') || '';
      assert.ok(ct.includes('text/csv'), `Expected text/csv, got ${ct}`);
      const csv = await res.text();
      assert.ok(csv.length > 20 && csv.includes(','), 'Expected non-empty CSV output');
    });

    await runTest('Autopilot Homework API blocks unauth/student & missing CSRF, allows SUPER_ADMIN update', async () => {
      const unauthRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`);
      assert.equal(unauthRes.status, 401, 'Unauthenticated request must return 401');

      const studentRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
      });
      assert.equal(studentRes.status, 403, 'Student must not access admin autopilot config');

      const noCsrfRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({ enabled: true, targetQuestions: 12 }),
      });
      assert.equal(noCsrfRes.status, 403, 'PUT without X-Requested-With CSRF header must be blocked');

      const putRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({
          enabled: true,
          targetQuestions: 12,
          targetMinAccuracyPct: 75,
          rewardCoins: 60,
        }),
      });
      assert.equal(putRes.status, 200);
      const updated = (await putRes.json()) as {
        ok: boolean;
        config: {
          enabled: boolean;
          targetQuestions: number;
          targetMinAccuracyPct: number;
          rewardCoins: number;
        };
      };
      assert.equal(updated.ok, true);
      assert.equal(updated.config.enabled, true);
      assert.equal(updated.config.targetQuestions, 12);
      assert.equal(updated.config.targetMinAccuracyPct, 75);
      assert.equal(updated.config.rewardCoins, 60);

      const getRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        headers: {
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
      });
      assert.equal(getRes.status, 200);
      const fetched = (await getRes.json()) as {
        config: { targetQuestions: number; rewardCoins: number };
      };
      assert.equal(fetched.config.targetQuestions, 12);
      assert.equal(fetched.config.rewardCoins, 60);
    });

    await runTest('GET /api/health reports bankReady=true and >= 4,000 active questions', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as {
        ok: boolean;
        bankReady: boolean;
        activeQuestions: number;
        uptimeSec: number;
      };
      assert.equal(data.ok, true);
      assert.equal(data.bankReady, true);
      assert.ok(data.activeQuestions >= 4000, `Expected >= 4000 activeQuestions, got ${data.activeQuestions}`);
      assert.ok(typeof data.uptimeSec === 'number' && data.uptimeSec >= 0);
    });

    await runTest('Security headers on API responses (CSP, nosniff, frame, HSTS only on HTTPS)', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      await res.text();
      assert.equal(res.headers.get('x-powered-by'), null);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
      assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
      const csp = res.headers.get('content-security-policy') || '';
      assert.ok(csp.includes("default-src 'self'"), 'CSP default-src');
      assert.ok(csp.includes("object-src 'none'"), 'CSP object-src');
      assert.ok(csp.includes("frame-ancestors 'self'"), 'CSP frame-ancestors');
      assert.ok(!csp.includes('aistudio.google.com'), 'production CSP must not allow AI Studio iframe');
      assert.ok(!csp.includes('unsafe-eval'), 'CSP must not allow unsafe-eval');
      assert.ok(
        !/script-src[^;]*unsafe-inline/.test(csp),
        'production CSP script-src must not allow unsafe-inline'
      );
      const permissions = res.headers.get('permissions-policy') || '';
      assert.ok(permissions.includes('camera=()'), 'camera disabled');
      assert.ok(permissions.includes('microphone=(self)'), 'microphone self only');
      // Plain http: no HSTS pinning for local development.
      assert.equal(res.headers.get('strict-transport-security'), null);
      // Behind the Render proxy (x-forwarded-proto: https) HSTS appears.
      const httpsRes = await fetch(`${baseUrl}/api/health`, {
        headers: { 'x-forwarded-proto': 'https' },
      });
      await httpsRes.text();
      assert.ok(
        (httpsRes.headers.get('strict-transport-security') || '').includes('max-age=31536000'),
        'HSTS on forwarded https'
      );
    });

    await runTest('Extra Fun Lab draw enforces auth/CSRF & returns zero overlapping questions across consecutive draws', async () => {
      const unauth = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(unauth.status, 401);

      const noCsrf = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(noCsrf.status, 403);

      const draw1Res = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(draw1Res.status, 200);
      const d1 = (await draw1Res.json()) as {
        ok: boolean;
        drawSessionId: string;
        questions: Array<{
          id: string;
          question: string;
          choices: string[];
          correctIndex?: number;
          explanation?: string;
        }>;
      };
      assert.equal(d1.ok, true);
      assert.ok(d1.drawSessionId, 'draw must return a server drawSessionId');
      assert.equal(d1.questions.length, 8);
      assert.ok(d1.questions.every((q) => q.question.length > 0 && q.choices.length === 4));
      assert.ok(
        d1.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'draw payload must not leak correctIndex/explanation before answering'
      );

      const draw2Res = await fetch(`${baseUrl}/api/learning-suite/extra-labs/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ stageId: 'apt_series', count: 8 }),
      });
      assert.equal(draw2Res.status, 200);
      const d2 = (await draw2Res.json()) as {
        ok: boolean;
        drawSessionId: string;
        questions: Array<{ id: string; correctIndex?: number; explanation?: string }>;
      };
      assert.ok(
        d2.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'second draw payload must not leak answer keys either'
      );
      const ids1 = new Set(d1.questions.map((q) => q.id));
      const overlap = d2.questions.filter((q) => ids1.has(q.id));
      assert.equal(overlap.length, 0, 'Consecutive Fun Lab draws must not repeat seen questions');

      // Mistake Fixer hydrate: must block unseen ID for STUDENT, allow seen ID from draw1
      const unseenProbeRes = await fetch(`${baseUrl}/api/learning-suite/mistake-fixer/hydrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ entries: [{ questionId: 'q-mat-001', wrongCount: 2 }] }),
      });
      assert.equal(unseenProbeRes.status, 200);
      const unseenProbe = (await unseenProbeRes.json()) as { items: Array<{ questionId: string }> };
      assert.equal(unseenProbe.items.length, 0, 'STUDENT must not hydrate answer keys for unseen questions');

      // Exposure alone must not unlock the key anymore: d1.questions[1] was
      // drawn (seen) but never answered, so hydrate returns nothing for it.
      const exposedProbeRes = await fetch(`${baseUrl}/api/learning-suite/mistake-fixer/hydrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ entries: [{ questionId: d1.questions[1].id, wrongCount: 3 }] }),
      });
      assert.equal(exposedProbeRes.status, 200);
      const exposedProbe = (await exposedProbeRes.json()) as { items: unknown[] };
      assert.equal(exposedProbe.items.length, 0, 'merely drawn questions must not hydrate answer keys');

      // Checking a question that was not issued in this session is rejected
      // (d2 question is foreign to session d1).
      const foreignCheckRes = await fetch(
        `${baseUrl}/api/learning-suite/draw-sessions/${d1.drawSessionId}/check`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
          },
          body: JSON.stringify({ questionId: d2.questions[0].id, selectedIndex: 0 }),
        }
      );
      assert.equal(foreignCheckRes.status, 400, 'foreign question check must be rejected');

      // Answer d1 Q1 wrong on purpose; re-checking with the right index must
      // keep the recorded first answer.
      const q1 = d1.questions[0];
      const q1Correct = correctIndexOf(db, q1.id);
      const q1Wrong = (q1Correct + 1) % 4;
      const checkRes = await fetch(
        `${baseUrl}/api/learning-suite/draw-sessions/${d1.drawSessionId}/check`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
          },
          body: JSON.stringify({ questionId: q1.id, selectedIndex: q1Wrong }),
        }
      );
      assert.equal(checkRes.status, 200);
      const checked = (await checkRes.json()) as {
        isCorrect: boolean;
        correctIndex: number;
        selectedIndex: number;
      };
      assert.equal(checked.isCorrect, false);
      assert.equal(checked.correctIndex, q1Correct);
      assert.equal(checked.selectedIndex, q1Wrong);

      const recheckRes = await fetch(
        `${baseUrl}/api/learning-suite/draw-sessions/${d1.drawSessionId}/check`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
          },
          body: JSON.stringify({ questionId: q1.id, selectedIndex: q1Correct }),
        }
      );
      assert.equal(recheckRes.status, 200);
      const rechecked = (await recheckRes.json()) as {
        isCorrect: boolean;
        selectedIndex: number;
        alreadyAnswered: boolean;
      };
      assert.equal(rechecked.isCorrect, false, 'first answer must stand after reveal');
      assert.equal(rechecked.selectedIndex, q1Wrong);
      assert.equal(rechecked.alreadyAnswered, true);

      // Now there is server-side wrong-answer evidence, hydrate may return it.
      const seenProbeRes = await fetch(`${baseUrl}/api/learning-suite/mistake-fixer/hydrate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ entries: [{ questionId: q1.id, wrongCount: 3 }] }),
      });
      assert.equal(seenProbeRes.status, 200);
      const seenProbe = (await seenProbeRes.json()) as { items: Array<{ questionId: string; wrongCount: number }> };
      assert.equal(seenProbe.items.length, 1);
      assert.equal(seenProbe.items[0].questionId, q1.id);
      assert.equal(seenProbe.items[0].wrongCount, 3);

      // Save with a forged perfect score: server score comes from recorded
      // first answers only (1 wrong + 7 unanswered = 0/8).
      const forgedSaveRes = await fetch(`${baseUrl}/api/learning-suite/extra-labs/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({
          stageId: 'apt_series',
          drawSessionId: d1.drawSessionId,
          score: 8,
          total: 8,
        }),
      });
      assert.equal(forgedSaveRes.status, 200);
      const forgedSave = (await forgedSaveRes.json()) as {
        score: number;
        total: number;
        records: Record<string, { bestScore: number; total: number }>;
      };
      assert.equal(forgedSave.score, 0, 'forged client score must be ignored');
      assert.equal(forgedSave.total, 8);
      assert.equal(forgedSave.records['apt_series']?.bestScore, 0);

      const noSessionSaveRes = await fetch(`${baseUrl}/api/learning-suite/extra-labs/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ stageId: 'apt_series', score: 8, total: 8 }),
      });
      assert.equal(noSessionSaveRes.status, 400, 'save without draw session must be rejected');
    });

    await runTest('Sprint 30 M.1 & O-NET campaign enforces auth/CSRF, draws real O-NET & boss sets, and persists stars', async () => {
      const unauth = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client' },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(unauth.status, 401);

      const noCsrf = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(noCsrf.status, 403);

      // Grade gate: P4 student (grade recorded in Turso) gets 403, no questions.
      const p4Token = seedTestUserWithSession(db, {
        id: 'reg_student_p4',
        username: 'reg_student_p4',
        email: 'reg_student_p4@example.com',
        role: 'STUDENT',
        gradeLevel: 'P4',
      });
      const tdbGate = getTursoClient();
      await ensureTursoSchema(tdbGate);
      await tdbGate.execute({
        sql: `INSERT OR REPLACE INTO users (uid, username, email, display_name, role, status, grade_level)
              VALUES (?, ?, ?, ?, 'STUDENT', 'ACTIVE', 'P4')`,
        args: ['reg_student_p4', 'reg_student_p4', 'reg_student_p4@example.com', 'reg_student_p4'],
      });
      const p4Res = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
        },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(p4Res.status, 403);
      const p4Body = (await p4Res.json()) as { code?: string; questions?: unknown[] };
      assert.equal(p4Body.code, 'SPRINT30_P6_ONLY');
      assert.equal(p4Body.questions, undefined);

      // Day 2 = O-NET Thai
      const day2Res = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ day: 2 }),
      });
      assert.equal(day2Res.status, 200);
      const day2 = (await day2Res.json()) as {
        ok: boolean;
        drawSessionId: string;
        questions: Array<{
          id: string;
          sourceTag: string;
          choices: string[];
          correctIndex?: number;
          explanation?: string;
        }>;
      };
      assert.equal(day2.ok, true);
      assert.ok(day2.drawSessionId, 'sprint draw must return a drawSessionId');
      assert.equal(day2.questions.length, 8);
      assert.ok(day2.questions.every((q) => q.sourceTag === 'O-NET ป.6' && q.choices.length === 4));
      assert.ok(
        day2.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'sprint draw payload must not leak answer keys'
      );

      // Day 7 = Mixed Boss (12 questions: 50% O-NET + 50% M.1)
      const day7Res = await fetch(`${baseUrl}/api/learning-suite/sprint30/draw`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ day: 7 }),
      });
      assert.equal(day7Res.status, 200);
      const day7 = (await day7Res.json()) as {
        ok: boolean;
        drawSessionId: string;
        questions: Array<{ id: string; sourceTag: string; correctIndex?: number; explanation?: string }>;
      };
      assert.ok(
        day7.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'boss draw payload must not leak answer keys'
      );
      assert.equal(day7.questions.length, 12);
      const onetInBoss = day7.questions.filter((q) => q.sourceTag === 'O-NET ป.6').length;
      const m1InBoss = day7.questions.filter((q) => q.sourceTag === 'สอบเข้า ม.1').length;
      assert.ok(onetInBoss >= 4 && m1InBoss >= 4, `Expected mixed O-NET + M.1 in boss day, got ${onetInBoss}/${m1InBoss}`);

      // 50/50 lifeline: server eliminates two wrong choices, once per session.
      const lifelineRes = await fetch(
        `${baseUrl}/api/learning-suite/draw-sessions/${day2.drawSessionId}/lifeline`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
          },
          body: JSON.stringify({ questionId: day2.questions[0].id }),
        }
      );
      assert.equal(lifelineRes.status, 200);
      const lifeline = (await lifelineRes.json()) as { eliminatedIndices: number[] };
      assert.equal(lifeline.eliminatedIndices.length, 2);
      assert.ok(
        !lifeline.eliminatedIndices.includes(correctIndexOf(db, day2.questions[0].id)),
        'lifeline must never eliminate the correct choice'
      );
      const lifeline2Res = await fetch(
        `${baseUrl}/api/learning-suite/draw-sessions/${day2.drawSessionId}/lifeline`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
          },
          body: JSON.stringify({ questionId: day2.questions[1].id }),
        }
      );
      assert.equal(lifeline2Res.status, 409, 'second lifeline in same session must be rejected');

      // Answer Day 2 through the server check endpoint: 7 correct, 1 wrong.
      for (let i = 0; i < day2.questions.length; i += 1) {
        const q = day2.questions[i];
        const correct = correctIndexOf(db, q.id);
        const pick = i === 0 ? (correct + 1) % 4 : correct;
        const chk = await fetch(
          `${baseUrl}/api/learning-suite/draw-sessions/${day2.drawSessionId}/check`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'SmartM1Client',
              Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
            },
            body: JSON.stringify({ questionId: q.id, selectedIndex: pick }),
          }
        );
        assert.equal(chk.status, 200);
        const chkBody = (await chk.json()) as { isCorrect: boolean };
        assert.equal(chkBody.isCorrect, i !== 0);
      }

      // Save Day 2 with a forged low score; server must use recorded answers.
      const saveRes = await fetch(`${baseUrl}/api/learning-suite/sprint30/save`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({
          day: 2,
          drawSessionId: day2.drawSessionId,
          score: 0,
          total: 1,
          elapsedSec: 185,
          trapsSpotted: 2,
        }),
      });
      assert.equal(saveRes.status, 200);
      const saved = (await saveRes.json()) as {
        score: number;
        total: number;
        record: { stars: number; bestScore: number };
      };
      assert.equal(saved.score, 7, 'server score must come from recorded first answers');
      assert.equal(saved.total, 8);
      assert.equal(saved.record.stars, 3);
      assert.equal(saved.record.bestScore, 7);

      const progRes = await fetch(`${baseUrl}/api/learning-suite/sprint30/progress`, {
        method: 'GET',
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
      });
      assert.equal(progRes.status, 200);
      const prog = (await progRes.json()) as { records: Record<string, { stars: number; bestScore: number }> };
      assert.equal(prog.records['2']?.stars, 3);
      assert.equal(prog.records['2']?.bestScore, 7);
    });
    await runTest('Assignment check/submit require issued draw session (no answer oracle)', async () => {
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      const assignmentId = 'hw_regression_oracle';
      const nowIso = new Date().toISOString();
      await tdb.execute({
        sql: `INSERT OR REPLACE INTO daily_assignments
          (id, title, subject, topic, target_questions, target_min_accuracy_pct, reward_coins, due_at, target_student_ids_json, note_th, active, created_by_uid, created_by_name, created_at, updated_at)
         VALUES (?, 'Regression homework', 'math', '', 5, 60, 10, '', '[]', '', 1, 'reg_admin_1', 'Regression', ?, ?)`,
        args: [assignmentId, nowIso, nowIso],
      });
      const headers = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
      };

      const qRes = await fetch(
        `${baseUrl}/api/learning-suite/assignments/${assignmentId}/questions`,
        { headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` } }
      );
      assert.equal(qRes.status, 200);
      const qBody = (await qRes.json()) as {
        drawSessionId: string;
        questions: Array<{ id: string; correctIndex?: number; explanation?: string }>;
      };
      assert.ok(qBody.drawSessionId, 'assignment questions must come with a drawSessionId');
      assert.equal(qBody.questions.length, 5);
      assert.ok(
        qBody.questions.every((q) => q.correctIndex === undefined && q.explanation === undefined),
        'assignment payload must not leak answer keys'
      );
      const issuedIds = new Set(qBody.questions.map((q) => q.id));
      const foreignRow = db
        .prepare(
          `SELECT id FROM protected_questions
           WHERE active = 1 AND qc_status != 'REJECTED' AND subject = 'math' LIMIT 50`
        )
        .all() as Array<{ id: string }>;
      const foreignId = foreignRow.map((r) => r.id).find((id) => !issuedIds.has(id));
      assert.ok(foreignId, 'need a foreign math question for oracle probe');

      // Check without a session: rejected.
      const noSessionCheck = await fetch(
        `${baseUrl}/api/learning-suite/assignments/${assignmentId}/check`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ questionId: foreignId, selectedIndex: 0 }),
        }
      );
      assert.equal(noSessionCheck.status, 400);

      // Check a foreign (not issued) question with a valid session: rejected.
      const foreignCheck = await fetch(
        `${baseUrl}/api/learning-suite/assignments/${assignmentId}/check`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            drawSessionId: qBody.drawSessionId,
            questionId: foreignId,
            selectedIndex: 0,
          }),
        }
      );
      assert.equal(foreignCheck.status, 400, 'foreign question must not reveal its key');

      // Answer the issued set correctly through check.
      for (const q of qBody.questions) {
        const chk = await fetch(
          `${baseUrl}/api/learning-suite/assignments/${assignmentId}/check`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              drawSessionId: qBody.drawSessionId,
              questionId: q.id,
              selectedIndex: correctIndexOf(db, q.id),
            }),
          }
        );
        assert.equal(chk.status, 200);
        const chkBody = (await chk.json()) as { isCorrect: boolean };
        assert.equal(chkBody.isCorrect, true);
      }

      // Submit containing a foreign question: rejected.
      const foreignSubmit = await fetch(
        `${baseUrl}/api/learning-suite/assignments/${assignmentId}/submit`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            drawSessionId: qBody.drawSessionId,
            answers: [{ questionId: foreignId, selectedIndex: correctIndexOf(db, foreignId) }],
          }),
        }
      );
      assert.equal(foreignSubmit.status, 400);

      // Submit without a session: rejected.
      const noSessionSubmit = await fetch(
        `${baseUrl}/api/learning-suite/assignments/${assignmentId}/submit`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            answers: qBody.questions.map((q) => ({
              questionId: q.id,
              selectedIndex: correctIndexOf(db, q.id),
            })),
          }),
        }
      );
      assert.equal(noSessionSubmit.status, 400);

      // Submit with changed (wrong) answers after reveal: graded on the
      // recorded first answers, total = issued set size.
      const submitRes = await fetch(
        `${baseUrl}/api/learning-suite/assignments/${assignmentId}/submit`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            drawSessionId: qBody.drawSessionId,
            answers: qBody.questions.map((q) => ({
              questionId: q.id,
              selectedIndex: (correctIndexOf(db, q.id) + 1) % 4,
            })),
          }),
        }
      );
      assert.equal(submitRes.status, 200);
      const submitted = (await submitRes.json()) as {
        score: number;
        totalQuestions: number;
        passed: boolean;
      };
      assert.equal(submitted.score, 5, 'grading must use recorded first answers');
      assert.equal(submitted.totalQuestions, 5);
      assert.equal(submitted.passed, true);
    });


    await runTest('Restricted secondary ADMIN is denied admin routes; SUPER_ADMIN and unrestricted ADMIN pass', async () => {
      const restrictedToken = seedTestUserWithSession(db, {
        id: 'reg_admin_restricted',
        username: 'reg_admin_restricted',
        email: 'reg_admin_restricted@example.com',
        role: 'ADMIN',
      });
      const unrestrictedToken = seedTestUserWithSession(db, {
        id: 'reg_admin_unrestricted',
        username: 'reg_admin_unrestricted',
        email: 'reg_admin_unrestricted@example.com',
        role: 'ADMIN',
      });
      ensureSecondaryAdminTable(db);
      const allDenied = {
        canToggleSystemLock: false,
        canManageLiveControl: false,
        canManageHomework: false,
        canManageGovernance: false,
        canManageUsers: false,
        canManageQuestions: false,
      };
      db.prepare(
        `INSERT OR REPLACE INTO secondary_admin_permissions (uid, admin_label, permissions_json, updated_by, updated_at)
         VALUES (?, 'restricted', ?, 'reg_admin_1', ?)`
      ).run('reg_admin_restricted', JSON.stringify(allDenied), new Date().toISOString());

      const representativeRoutes = [
        '/api/questions/admin/list?limit=1',
        '/api/admin/command/overview',
        '/api/admin/activity/overview',
        '/api/offline-pack/summary',
        '/api/admin/assignments',
        '/api/admin/user-controls',
      ];
      for (const route of representativeRoutes) {
        const denied = await fetch(`${baseUrl}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${restrictedToken}` },
        });
        assert.equal(denied.status, 403, `restricted ADMIN must be denied ${route}`);
        const superOk = await fetch(`${baseUrl}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
        });
        assert.equal(superOk.status, 200, `SUPER_ADMIN must pass ${route}`);
        const unrestrictedOk = await fetch(`${baseUrl}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${unrestrictedToken}` },
        });
        assert.equal(unrestrictedOk.status, 200, `unrestricted ADMIN must pass ${route}`);
      }
    });

    await runTest('Multiplayer rooms list hides other rooms; WS requires session and membership', async () => {
      const outsiderToken = seedTestUserWithSession(db, {
        id: 'reg_student_outsider',
        username: 'reg_student_outsider',
        email: 'reg_student_outsider@example.com',
        role: 'STUDENT',
      });
      // Daily Pretest gate blocks multiplayer from the effective start hour; record a
      // pass for today so this test is not time-of-day dependent.
      const bangkokDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Bangkok',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      db.prepare(
        `INSERT OR REPLACE INTO daily_pretest_passes
           (id, student_user_id, bangkok_date, session_id, score, total_questions, passed, reward_granted, question_ids_json, created_at)
         VALUES (?, 'reg_student_1', ?, 'reg_pretest_session', 20, 20, 1, 0, '[]', ?)`
      ).run(`reg_pretest_${bangkokDate}`, bangkokDate, new Date().toISOString());
      const createRes = await fetch(`${baseUrl}/api/multiplayer/rooms`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
        },
        body: JSON.stringify({ mode: 'pvp_1v1', subject: 'math', gradeLevel: 'P6' }),
      });
      assert.equal(createRes.status, 201, 'host must be able to create a room');
      const created = (await createRes.json()) as { room: { code: string } };
      const code = created.room.code;
      assert.ok(code, 'room code returned to host');

      const outsiderList = await fetch(`${baseUrl}/api/multiplayer/rooms`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${outsiderToken}` },
      });
      assert.equal(outsiderList.status, 200);
      const outsiderRooms = (await outsiderList.json()) as { rooms: Array<{ code: string }> };
      assert.ok(
        !outsiderRooms.rooms.some((r) => r.code === code),
        'rooms list must not reveal other users room codes'
      );
      const hostList = await fetch(`${baseUrl}/api/multiplayer/rooms`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
      });
      const hostRooms = (await hostList.json()) as { rooms: Array<{ code: string }> };
      assert.ok(hostRooms.rooms.some((r) => r.code === code), 'host still sees own room');

      const outsiderGet = await fetch(`${baseUrl}/api/multiplayer/rooms/${code}`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${outsiderToken}` },
      });
      assert.equal(outsiderGet.status, 403, 'non-member must not read room state');

      const tryWs = (headers?: Record<string, string>): Promise<'open' | number> =>
        new Promise((resolve) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/multiplayer?code=${code}`, {
            headers,
          });
          const timer = setTimeout(() => {
            ws.terminate();
            resolve(0);
          }, 5000);
          ws.once('open', () => {
            clearTimeout(timer);
            ws.close();
            resolve('open');
          });
          ws.once('error', (err: Error & { message: string }) => {
            clearTimeout(timer);
            const match = /Unexpected server response: (\d+)/.exec(err.message);
            resolve(match ? Number(match[1]) : 0);
          });
        });

      assert.equal(await tryWs(), 401, 'WS without session must be rejected');
      assert.equal(
        await tryWs({ Cookie: `${SESSION_COOKIE_NAME}=${outsiderToken}` }),
        403,
        'WS for non-member must be rejected'
      );
      assert.equal(
        await tryWs({
          Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
          Origin: 'http://evil.example.com',
        }),
        403,
        'WS with mismatched Origin must be rejected'
      );
      assert.equal(
        await tryWs({ Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` }),
        'open',
        'room member WS must connect'
      );
    });

    await runTest('Async scrypt verifies legacy-format hashes and sheds overload', async () => {
      // Hash produced exactly the old sync way must still verify.
      const legacySalt = crypto.randomBytes(16).toString('hex');
      const legacyHash = crypto
        .scryptSync('Legacy#123', legacySalt, 64)
        .toString('hex');
      assert.equal(await verifyPassword('Legacy#123', legacyHash, legacySalt), true);
      assert.equal(await verifyPassword('Wrong#123', legacyHash, legacySalt), false);

      const fresh = await hashPassword('Fresh#123');
      assert.match(fresh.salt, /^[0-9a-f]{32}$/);
      assert.match(fresh.hash, /^[0-9a-f]{128}$/);
      assert.equal(await verifyPassword('Fresh#123', fresh.hash, fresh.salt), true);

      // Bounded queue: flooding verify must reject excess work with
      // ScryptBusyError instead of queueing without limit.
      const settled = await Promise.allSettled(
        Array.from({ length: 60 }, () =>
          verifyPassword('Fresh#123', fresh.hash, fresh.salt)
        )
      );
      const busy = settled.filter(
        (r) => r.status === 'rejected' && r.reason instanceof ScryptBusyError
      );
      const done = settled.filter((r) => r.status === 'fulfilled');
      assert.ok(busy.length > 0, 'scrypt overload must shed load with ScryptBusyError');
      assert.ok(done.length > 0, 'accepted scrypt work must complete');
      assert.ok(
        done.every((r) => (r as PromiseFulfilledResult<boolean>).value === true),
        'accepted verifies must return the correct result'
      );
    });

    await runTest('Durable login limiter: account bucket, username/email sharing, success clears', async () => {
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      const nowIso = new Date().toISOString();
      const seedTursoUser = async (
        uid: string,
        username: string,
        role: 'STUDENT' | 'PARENT',
        password: string
      ): Promise<void> => {
        const { hash, salt } = await hashPassword(password);
        await tdb.execute({
          sql: `INSERT OR REPLACE INTO users
                (uid, username, email, display_name, role, status, grade_level, grade_academic_year,
                 password_hash, password_salt, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'P6', 2026, ?, ?, ?, ?)`,
          args: [uid, username, `${username}@example.com`, username, role, hash, salt, nowIso, nowIso],
        });
      };
      await seedTursoUser('rl_student', 'rlstudent', 'STUDENT', 'Correct#123');
      await seedTursoUser('rl_student2', 'rlstudent2', 'STUDENT', 'Correct#123');
      await seedTursoUser('rl_parent', 'rlparent', 'PARENT', 'Correct#123');
      await seedTursoUser('rl_parent2', 'rlparent2', 'PARENT', 'Correct#123');
      await seedTursoUser('rl_delete', 'rldelete', 'STUDENT', 'Correct#123');

      const post = async (
        path: string,
        body: Record<string, unknown>,
        token?: string
      ): Promise<{ status: number; data: Record<string, any> }> => {
        const res = await fetch(`${baseUrl}${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        });
        return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, any> };
      };
      const login = (identifier: string, password: string) =>
        post('/api/auth/login', { identifier, password, rememberMe: false });

      const accountBucket = 'login:account:uid:rl_student';
      const pairBucket = 'login:pair:127.0.0.1:uid:rl_student';
      const accountRule = { limit: 20, windowMs: 10 * 60_000, lockMs: 2 * 60_000 };

      // Simulate failures gathered from other IPs: 19 hits already on
      // the account bucket, then one wrong login from this IP locks
      // the account even though this IP+account pair was fresh.
      for (let i = 0; i < 19; i += 1) {
        await recordRateLimitHit(accountBucket, accountRule);
      }
      assert.equal((await login('rlstudent', 'Wrong#123')).status, 429);
      assert.equal(
        (await login('rlstudent@example.com', 'Correct#123')).status,
        429,
        'account lock must apply to email login too'
      );
      await clearRateLimit(accountBucket);
      await clearRateLimit(pairBucket);

      // Username and email share one bucket: 9 wrong by username +
      // 1 wrong by email reaches the pair limit of 10 and locks.
      for (let i = 0; i < 9; i += 1) {
        assert.equal((await login('rlstudent', 'Wrong#123')).status, 401);
      }
      assert.equal((await login('rlstudent@example.com', 'Wrong#123')).status, 429);
      assert.equal((await login('rlstudent', 'Correct#123')).status, 429);
      await clearRateLimit(accountBucket);
      await clearRateLimit(pairBucket);

      // Successful login clears the counters: 9 wrong, success, then
      // another 9 wrong must still be plain 401s, not a lock.
      for (let i = 0; i < 9; i += 1) {
        assert.equal((await login('rlstudent', 'Wrong#123')).status, 401);
      }
      const okLogin = await login('rlstudent@example.com', 'Correct#123');
      assert.equal(okLogin.status, 200);
      const rlStudentToken = String(okLogin.data.token);
      assert.ok(rlStudentToken);
      for (let i = 0; i < 9; i += 1) {
        assert.equal((await login('rlstudent', 'Wrong#123')).status, 401);
      }
      assert.equal((await login('rlstudent', 'Correct#123')).status, 200);

      // Registration attempt cap: 20 attempts allowed, 21st is 429.
      for (let i = 0; i < 20; i += 1) {
        const res = await post('/api/auth/register', {});
        assert.notEqual(res.status, 429, `register attempt ${i + 1} must not be capped yet`);
      }
      assert.equal((await post('/api/auth/register', {})).status, 429);

      // Parent invite: creating a new code revokes the previous one.
      const parentLogin = await login('rlparent', 'Correct#123');
      assert.equal(parentLogin.status, 200);
      const parentToken = String(parentLogin.data.token);
      const invite1 = await post('/api/parent/invite-code', {}, rlStudentToken);
      assert.equal(invite1.status, 200);
      const invite2 = await post('/api/parent/invite-code', {}, rlStudentToken);
      assert.equal(invite2.status, 200);
      const oldCodeRes = await post(
        '/api/parent/link',
        { code: String(invite1.data.code) },
        parentToken
      );
      assert.notEqual(oldCodeRes.status, 200, 'revoked invite code must not link');
      const linkRes = await post(
        '/api/parent/link',
        { code: String(invite2.data.code) },
        parentToken
      );
      assert.equal(linkRes.status, 200, 'newest invite code must link');

      // Atomic redeem: two parents racing for one code, exactly one wins.
      const student2Login = await login('rlstudent2', 'Correct#123');
      const student2Token = String(student2Login.data.token);
      const parent2Login = await login('rlparent2', 'Correct#123');
      const parent2Token = String(parent2Login.data.token);
      const invite3 = await post('/api/parent/invite-code', {}, student2Token);
      assert.equal(invite3.status, 200);
      const race = await Promise.all([
        post('/api/parent/link', { code: String(invite3.data.code) }, parentToken),
        post('/api/parent/link', { code: String(invite3.data.code) }, parent2Token),
      ]);
      assert.equal(
        race.filter((r) => r.status === 200).length,
        1,
        'exactly one concurrent redeem may succeed'
      );

      // Invite creation cap: student2 already created 1; 9 more are
      // allowed (10/hour), the next is 429.
      for (let i = 0; i < 9; i += 1) {
        assert.equal((await post('/api/parent/invite-code', {}, student2Token)).status, 200);
      }
      assert.equal((await post('/api/parent/invite-code', {}, student2Token)).status, 429);

      // Wrong redeem codes lock the parent account bucket.
      let sawLock = false;
      for (let i = 0; i < 12 && !sawLock; i += 1) {
        const res = await post('/api/parent/link', { code: 'ZZZZZZZZ' }, parentToken);
        if (res.status === 429) sawLock = true;
        else assert.notEqual(res.status, 200);
      }
      assert.ok(sawLock, 'repeated wrong invite codes must trigger 429');
      const invite4 = await post('/api/parent/invite-code', {}, rlStudentToken);
      assert.equal(invite4.status, 200);
      assert.equal(
        (await post('/api/parent/link', { code: String(invite4.data.code) }, parentToken)).status,
        429,
        'locked parent bucket must reject even a valid code until the lock expires'
      );
      await clearRateLimit('parent-link:user:rl_parent');

      // Account delete: 5 wrong passwords lock, correct one is then
      // refused until the bucket is cleared (lock expiry equivalent).
      const deleteLogin = await login('rldelete', 'Correct#123');
      const deleteToken = String(deleteLogin.data.token);
      for (let i = 0; i < 4; i += 1) {
        assert.notEqual(
          (await post('/api/account/delete', { password: 'Wrong#123' }, deleteToken)).status,
          429
        );
      }
      assert.equal(
        (await post('/api/account/delete', { password: 'Wrong#123' }, deleteToken)).status,
        429
      );
      assert.equal(
        (await post('/api/account/delete', { password: 'Correct#123' }, deleteToken)).status,
        429
      );
      await clearRateLimit('account-delete:user:rl_delete');
      assert.equal(
        (await post('/api/account/delete', { password: 'Correct#123' }, deleteToken)).status,
        200
      );

      // Bootstrap secret guessing: 5 wrong locks the IP for 15 min,
      // including for the correct secret, until the lock is cleared.
      process.env.INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET = 'regression-bootstrap-secret';
      process.env.DEPLOYMENT_OWNER_EMAIL = 'owner@example.com';
      try {
        for (let i = 0; i < 4; i += 1) {
          assert.equal(
            (await post('/api/auth/bootstrap-super-admin', { bootstrapSecret: 'wrong' })).status,
            403
          );
        }
        assert.equal(
          (await post('/api/auth/bootstrap-super-admin', { bootstrapSecret: 'wrong' })).status,
          429
        );
        assert.equal(
          (
            await post('/api/auth/bootstrap-super-admin', {
              bootstrapSecret: 'regression-bootstrap-secret',
              username: 'x',
              email: 'bad',
              password: 'Correct#123',
            })
          ).status,
          429
        );
        await clearRateLimit('bootstrap:ip:127.0.0.1');
        assert.equal(
          (
            await post('/api/auth/bootstrap-super-admin', {
              bootstrapSecret: 'regression-bootstrap-secret',
              username: 'x',
              email: 'bad',
              password: 'Correct#123',
            })
          ).status,
          400,
          'after lock clears, correct secret reaches normal validation'
        );
      } finally {
        delete process.env.INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET;
        delete process.env.DEPLOYMENT_OWNER_EMAIL;
        await clearRateLimit('bootstrap:ip:127.0.0.1');
      }

      // Limiter service semantics: lock at limit, peek denies, clear resets.
      const svcBucket = `regression:svc:${crypto.randomUUID()}`;
      const svcRule = { limit: 3, windowMs: 60_000, lockMs: 60_000 };
      assert.equal((await peekRateLimit(svcBucket, svcRule)).allowed, true);
      await recordRateLimitHit(svcBucket, svcRule);
      await recordRateLimitHit(svcBucket, svcRule);
      assert.equal((await recordRateLimitHit(svcBucket, svcRule)).allowed, false);
      assert.equal((await peekRateLimit(svcBucket, svcRule)).allowed, false);
      await clearRateLimit(svcBucket);
      assert.equal((await peekRateLimit(svcBucket, svcRule)).allowed, true);
    });


    await runTest('Small-fix bundle: admin passwords, remember-me, cookie auth, body limits, magic bytes, generic errors, offline PBKDF2', async () => {
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      const nowIso = new Date().toISOString();
      const seedUser = async (
        uid: string,
        username: string,
        role: string,
        password: string
      ): Promise<void> => {
        const { hash, salt } = await hashPassword(password);
        await tdb.execute({
          sql: `INSERT OR REPLACE INTO users
                (uid, username, email, display_name, role, status, grade_level, grade_academic_year,
                 password_hash, password_salt, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'P6', 2026, ?, ?, ?, ?)`,
          args: [uid, username, `${username}@example.com`, username, role, hash, salt, nowIso, nowIso],
        });
      };
      const postJson = async (
        path: string,
        body: Record<string, unknown>,
        token?: string
      ): Promise<{ status: number; data: Record<string, any>; headers: Headers }> => {
        const res = await fetch(`${baseUrl}${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(body),
        });
        return {
          status: res.status,
          data: (await res.json().catch(() => ({}))) as Record<string, any>,
          headers: res.headers,
        };
      };

      // --- Admin password policy (students keep 6) ---
      assert.ok(validateAdminPasswordStrength('Short#1'), 'admin <10 chars rejected');
      assert.ok(validateAdminPasswordStrength('password123'), 'common admin password rejected');
      assert.ok(validateAdminPasswordStrength('Admin2026!'), 'admin-variant common password rejected');
      assert.equal(validateAdminPasswordStrength('Correct-Horse#42'), null);
      assert.equal(validatePasswordForRole('abc123', 'STUDENT'), null, 'student 6 chars still ok');
      assert.ok(validatePasswordForRole('abc123', 'ADMIN'), 'admin 6 chars rejected');

      await seedUser('sf_admin', 'sfadmin', 'ADMIN', 'Initial#Admin42');
      await assert.rejects(() => setUserPassword('sf_admin', 'Short#1'), /อย่างน้อย 10/);
      await assert.rejects(() => setUserPassword('sf_admin', 'password123'), /เดาง่าย/);
      await setUserPassword('sf_admin', 'Better#Admin42');
      assert.equal(
        (await postJson('/api/auth/login', { identifier: 'sfadmin', password: 'Better#Admin42' })).status,
        200,
        'admin with compliant password can log in'
      );

      // Student self-register with a 6-character password still works,
      // and duplicate username vs duplicate email answer identically.
      await clearRateLimit('register:ip:127.0.0.1');
      const reg = await postJson('/api/auth/register', {
        username: 'sfstudent6',
        email: 'sfstudent6@example.com',
        displayName: 'SF Student',
        password: 'abc123',
        role: 'STUDENT',
        gradeLevel: 'P6',
        parentalConsentAccepted: true,
      });
      assert.equal(reg.status, 200, `student 6-char register: ${JSON.stringify(reg.data)}`);
      const dupUsername = await postJson('/api/auth/register', {
        username: 'sfstudent6',
        email: 'someone-else@example.com',
        displayName: 'Dup',
        password: 'abc123',
        role: 'STUDENT',
        gradeLevel: 'P6',
        parentalConsentAccepted: true,
      });
      const dupEmail = await postJson('/api/auth/register', {
        username: 'sfother6',
        email: 'sfstudent6@example.com',
        displayName: 'Dup',
        password: 'abc123',
        role: 'STUDENT',
        gradeLevel: 'P6',
        parentalConsentAccepted: true,
      });
      assert.equal(dupUsername.status, 409);
      assert.equal(dupEmail.status, 409);
      assert.equal(
        dupUsername.data.error,
        dupEmail.data.error,
        'duplicate username/email must not be distinguishable'
      );

      // --- Remember-me is opt-in; cookie alone authenticates ---
      await seedUser('sf_cookie', 'sfcookie', 'STUDENT', 'Correct#123');
      const shortLogin = await postJson('/api/auth/login', {
        identifier: 'sfcookie',
        password: 'Correct#123',
        // rememberMe deliberately omitted
      });
      assert.equal(shortLogin.status, 200);
      const shortCookie = shortLogin.headers.get('set-cookie') || '';
      assert.ok(shortCookie.includes('smart_m1_sid='), 'session cookie set');
      assert.ok(!/expires=/i.test(shortCookie), 'no persistent cookie without remember-me');
      const shortTtlMs = Date.parse(String(shortLogin.data.expiresAt)) - Date.now();
      assert.ok(shortTtlMs > 0 && shortTtlMs <= 13 * 60 * 60_000, `short session ttl ${shortTtlMs}`);
      const cookiePair = shortCookie.split(';')[0];
      const meRes = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookiePair } });
      assert.equal(meRes.status, 200, 'HttpOnly cookie alone must authenticate');
      await meRes.text();

      const longLogin = await postJson('/api/auth/login', {
        identifier: 'sfcookie',
        password: 'Correct#123',
        rememberMe: true,
      });
      assert.equal(longLogin.status, 200);
      assert.ok(/expires=/i.test(longLogin.headers.get('set-cookie') || ''), 'remember-me cookie persists');
      const longTtlMs = Date.parse(String(longLogin.data.expiresAt)) - Date.now();
      assert.ok(longTtlMs > 29 * 24 * 60 * 60_000, `remember-me ttl ${longTtlMs}`);

      // --- Per-route body limits + magic bytes ---
      const bigLogin = await postJson('/api/auth/login', {
        identifier: 'sfcookie',
        password: 'x'.repeat(3_000_000),
      });
      assert.equal(bigLogin.status, 413, 'general route must reject >2MB body');

      const fakePng = Buffer.from('this is definitely not a png file').toString('base64');
      assert.ok(verifyBase64FileSignature('image/png', fakePng), 'fake png rejected by signature');
      const realPngHead = Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(64),
      ]).toString('base64');
      assert.equal(verifyBase64FileSignature('image/png', realPngHead), null);
      assert.ok(verifyBase64FileSignature('application/pdf', realPngHead), 'png claiming pdf rejected');

      // Import route keeps the 16MB tier: a >2MB fake file reaches
      // signature validation (400) instead of the body cap (413).
      const bigFake = Buffer.alloc(3_000_000, 0x41).toString('base64');
      const extractRes = await postJson(
        '/api/questions/admin/extract-media',
        { fileName: 'fake.png', mimeType: 'image/png', base64Data: bigFake },
        adminToken
      );
      assert.equal(extractRes.status, 400, `import route body tier + signature: ${extractRes.status}`);
      assert.ok(String(extractRes.data.error).includes('เนื้อไฟล์'), 'signature error in Thai');

      // --- Parent answer-key daily cap ---
      const parentBucket = 'printable-answer-key:parent:reg_parent_1';
      const parentRule = { limit: 21, windowMs: 24 * 60 * 60_000 };
      for (let i = 0; i < 20; i += 1) {
        await recordRateLimitHit(parentBucket, parentRule);
      }
      const capped = await postJson(
        '/api/printable-exam/generate',
        { preset: 'general_5subj', gradeLevel: 'P6', count: 5, includeAnswerKey: true },
        parentToken
      );
      assert.equal(capped.status, 429, 'parent answer-key daily cap');
      await clearRateLimit(parentBucket);

      // --- Generic errors: raw DB text never reaches the client ---
      const rawDbError = new Error(
        'SQLITE_CONSTRAINT: UNIQUE constraint failed: users.email (libsql)'
      );
      assert.equal(
        publicErrorMessage(rawDbError, 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง'),
        'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง'
      );
      assert.equal(
        serverErrorMessage(rawDbError, 'เกิดข้อผิดพลาดภายในระบบ'),
        'เกิดข้อผิดพลาดภายในระบบ'
      );
      assert.equal(
        publicErrorMessage(new Error('รหัสผ่านเดิมไม่ถูกต้อง'), 'fallback'),
        'รหัสผ่านเดิมไม่ถูกต้อง',
        'intended Thai domain errors pass through'
      );

      // --- Claim-owner stays closed without owner email env ---
      const prevOwnerEmail = process.env.DEPLOYMENT_OWNER_EMAIL;
      const prevSetupCode = process.env.OWNER_SETUP_CODE;
      delete process.env.DEPLOYMENT_OWNER_EMAIL;
      process.env.OWNER_SETUP_CODE = 'regression-setup-code';
      try {
        await assert.rejects(
          () => claimOwnerPassword('sfadmin', 'regression-setup-code', 'Better#Admin42'),
          /DEPLOYMENT_OWNER_EMAIL/
        );
      } finally {
        if (prevOwnerEmail === undefined) delete process.env.DEPLOYMENT_OWNER_EMAIL;
        else process.env.DEPLOYMENT_OWNER_EMAIL = prevOwnerEmail;
        if (prevSetupCode === undefined) delete process.env.OWNER_SETUP_CODE;
        else process.env.OWNER_SETUP_CODE = prevSetupCode;
      }

      // --- Offline bundles: new 600k, old 100k still opens ---
      assert.equal(OFFLINE_VAULT_ITERATIONS, 600_000);
      const sampleQuestion = {
        id: 'sf_q1',
        correctIndex: 2,
        explanation: 'เพราะเหตุผลตัวอย่าง',
        hint: 'คำใบ้',
      } as never;
      const { encryptedAnswerVault } = await encryptOfflineAnswerVaultServer({
        questions: [sampleQuestion],
        pin: '246810',
        lockedBy: 'regression',
        lockedByRole: 'SUPER_ADMIN',
      });
      assert.equal(encryptedAnswerVault.iterations, 600_000);
      const opened = await decryptOfflineAnswerVault(encryptedAnswerVault, '246810');
      assert.equal(opened['sf_q1']?.correctIndex, 2);

      const buildLegacyVault = (iterations: number) => {
        const salt = crypto.randomBytes(16);
        const iv = crypto.randomBytes(16);
        const derived = crypto.pbkdf2Sync(Buffer.from('246810', 'utf8'), salt, iterations, 64, 'sha256');
        const plaintext = Buffer.from(
          JSON.stringify({ sf_q1: { correctIndex: 1, explanation: 'legacy' } }),
          'utf8'
        );
        const cipher = crypto.createCipheriv('aes-256-ctr', derived.subarray(0, 32), iv);
        const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
        const tag = crypto
          .createHmac('sha256', derived.subarray(32, 64))
          .update(Buffer.concat([Buffer.from('SMARTM1-OFFLINE-VAULT-V1|', 'utf8'), salt, iv, ct]))
          .digest();
        return {
          alg: 'PBKDF2-SHA256+AES-256-CTR+HMAC-SHA256' as const,
          kdf: 'PBKDF2-SHA256' as const,
          iterations,
          saltB64: salt.toString('base64'),
          ivB64: iv.toString('base64'),
          tagB64: tag.toString('base64'),
          ctB64: ct.toString('base64'),
          keyCount: 1,
          lockedBy: 'legacy',
          lockedByRole: 'SUPER_ADMIN',
          lockedAt: new Date().toISOString(),
        };
      };
      const legacyOpened = await decryptOfflineAnswerVault(buildLegacyVault(100_000), '246810');
      assert.equal(legacyOpened['sf_q1']?.correctIndex, 1, 'old 100k vault still opens');

      const payload = await encryptOfflinePayload('{"hello":"world"}', '246810');
      assert.equal(payload.iterations, 600_000);
      assert.equal(await decryptOfflinePayload(payload, '246810'), '{"hello":"world"}');
      const legacyPayload = (() => {
        const salt = crypto.randomBytes(16);
        const iv = crypto.randomBytes(16);
        const derived = crypto.pbkdf2Sync(Buffer.from('246810', 'utf8'), salt, 100_000, 64, 'sha256');
        const cipher = crypto.createCipheriv('aes-256-ctr', derived.subarray(0, 32), iv);
        const ct = Buffer.concat([cipher.update(Buffer.from('legacy-payload', 'utf8')), cipher.final()]);
        const tag = crypto
          .createHmac('sha256', derived.subarray(32, 64))
          .update(Buffer.concat([Buffer.from('SMARTM1-OFFLINE-VAULT-V1|', 'utf8'), salt, iv, ct]))
          .digest();
        return {
          alg: 'PBKDF2-SHA256+AES-256-CTR+HMAC-SHA256' as const,
          kdf: 'PBKDF2-SHA256' as const,
          iterations: 100_000,
          saltB64: salt.toString('base64'),
          ivB64: iv.toString('base64'),
          tagB64: tag.toString('base64'),
          ctB64: ct.toString('base64'),
        };
      })();
      assert.equal(
        await decryptOfflinePayload(legacyPayload, '246810'),
        'legacy-payload',
        'old 100k payload still opens'
      );
    });



    await runTest('Fun Lab daily reset keeps unlock; beforeunload warns only on last refresh', () => {
      const old = normalizeMathFoundationProgress('u_old', {
        stages: {
          stage_1: { passed: true, bestScore: 8, totalQuestions: 10, attempts: 1, hintsUsedTotal: 0, passedAt: '2020-01-02T10:00:00.000Z' },
        },
        labs: {
          balance_scale: { passed: true, challengesCleared: 10, passedAt: '2020-01-02T10:00:00.000Z' },
        },
      });
      assert.equal(old.stages.stage_1.passed, true, 'permanent unlock must survive');
      assert.equal(old.stages.stage_1.lastDailyPassedDate, '2020-01-02');
      assert.notEqual(old.stages.stage_1.lastDailyPassedDate, getBangkokDateKey(), 'new day = daily set available again');
      assert.equal(old.labs.balance_scale.passed, true);
      assert.equal(old.labs.balance_scale.lastDailyPassedDate, '2020-01-02');
      // refreshMax = 3: warn only at refreshCount = 2 (one refresh left)
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(0), false);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(1), false);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(2), true);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(3), false);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(undefined), false);
      // แอดมินยกเว้น: ไม่เด้งกล่อง และรีเฟรชครบเกณฑ์ไม่ยกเลิกชุด
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(2, 3, 'ADMIN'), false);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(2, 3, 'SUPER_ADMIN'), false);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(2, 3, 'STUDENT'), true);
      assert.equal(shouldWarnBeforeUnloadOnLastRefresh(2, 3, 'PARENT'), true);
      assert.equal(evaluateIntegrity({ refreshCount: 3 }).cancel, true);
      const overEveryLimit = {
        tabSwitchCount: 99, fullscreenExitCount: 99, awayMaxSec: 9999, awayTotalSec: 9999,
        copyAttemptCount: 99, pasteAttemptCount: 99, shortcutAttemptCount: 99,
        splitScreenCount: 99, rapidStreakMax: 99, rapidGuessCount: 99, rapidClickCount: 99,
        refreshCount: 99, concurrentCount: 99, cancelled: true,
      };
      assert.equal(evaluateIntegrity(overEveryLimit).cancel, true, 'student over every limit still cancelled');
      assert.equal(evaluateIntegrity(overEveryLimit, { exemptAll: true }).cancel, false, 'admin exempt from every integrity rule');
      // หน้าแรกหลังล็อกอิน/คืน session: แอดมินลง Admin Center เสมอ ไม่ค้างหน้าเดิม
      assert.equal(resolveAuthLandingModule('dashboard', 'ADMIN', false), 'admin');
      assert.equal(resolveAuthLandingModule('exam_center', 'SUPER_ADMIN', false), 'admin');
      // ลงหน้าแรกแล้ว แอดมินไปหน้าอื่นเองได้ ไม่ถูกดึงกลับ
      assert.equal(resolveAuthLandingModule('exam_center', 'ADMIN', true), 'exam_center');
      assert.equal(resolveAuthLandingModule('dashboard', 'SUPER_ADMIN', true), 'dashboard');
      // นักเรียน/ผู้ปกครองคงเดิม
      assert.equal(resolveAuthLandingModule('dashboard', 'STUDENT', false), 'dashboard');
      assert.equal(resolveAuthLandingModule('admin', 'STUDENT', false), 'dashboard');
      assert.equal(resolveAuthLandingModule('dashboard', 'PARENT', false), 'parent');
      assert.equal(resolveAuthLandingModule('parent', 'PARENT', true), 'parent');
    });

    await runTest('Fun Lab stage draw 50 fills from bank, hides keys, retry flow, daily pass, no coin farming', async () => {
      const headers = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Cookie: `${SESSION_COOKIE_NAME}=${studentToken}`,
      };
      const drawRes = await fetch(`${baseUrl}/api/math-foundation/stage-draw`, {
        method: 'POST', headers,
        body: JSON.stringify({ stageId: 'stage_1', questionCount: 50, gradeLevel: 'P6' }),
      });
      assert.equal(drawRes.status, 200);
      const draw = (await drawRes.json()) as {
        sessionId: string;
        composition: { curated: number; bank: number; generated: number };
        questions: Array<{ id: string; promptTh: string; choices: string[]; source: string; correctIndex?: number; explanationTh?: string; hints: string[] }>;
      };
      assert.equal(draw.questions.length, 50);
      assert.equal(new Set(draw.questions.map((q) => q.promptTh.trim())).size, 50, 'no duplicate prompts');
      assert.ok(draw.composition.bank >= 30, `expected bank fill, got ${JSON.stringify(draw.composition)}`);
      assert.ok(draw.questions.every((q) => q.correctIndex === undefined && q.explanationTh === undefined), 'no answer keys in draw payload');
      assert.ok(draw.questions.every((q) => q.choices.length === 4 && q.hints.length === 3));

      const row = db.prepare('SELECT items_json FROM funlab_stage_sessions WHERE id = ?').get(draw.sessionId) as { items_json: string };
      const items = JSON.parse(row.items_json) as Array<{ id: string; correctIndex: number }>;
      const keyOf = new Map(items.map((i) => [i.id, i.correctIndex]));

      const check = async (questionId: string, selectedIndex: number) => {
        const res = await fetch(`${baseUrl}/api/math-foundation/stage-check`, {
          method: 'POST', headers,
          body: JSON.stringify({ stageId: 'stage_1', drawSessionId: draw.sessionId, questionId, selectedIndex }),
        });
        assert.equal(res.status, 200);
        return (await res.json()) as { isCorrect: boolean; canRetry: boolean; final: boolean; correctIndex?: number };
      };
      const first = draw.questions[0]!;
      const wrongFirst = await check(first.id, (keyOf.get(first.id)! + 1) % 4);
      assert.equal(wrongFirst.isCorrect, false);
      assert.equal(wrongFirst.canRetry, true, 'first miss may retry');
      assert.equal(wrongFirst.correctIndex, undefined, 'first miss must not reveal key');
      const retry = await check(first.id, keyOf.get(first.id)!);
      assert.equal(retry.isCorrect, true);
      assert.equal(retry.final, true);
      assert.equal(retry.correctIndex, keyOf.get(first.id));
      for (const q of draw.questions.slice(1)) {
        const r = await check(q.id, keyOf.get(q.id)!);
        assert.equal(r.isCorrect, true);
      }
      const submitRes = await fetch(`${baseUrl}/api/math-foundation/stage-complete`, {
        method: 'POST', headers,
        body: JSON.stringify({ stageId: 'stage_1', drawSessionId: draw.sessionId, answers: {}, hintsUsed: 0, questionCount: 50, gradeLevel: 'P6', integrity: { context: { subject: 'math', kind: 'stage', unitId: 'stage_1', unitTitleTh: 'ด่าน 1', attemptId: 'reg-funlab-attempt-1' }, counts: {} }, }),
      });
      assert.equal(submitRes.status, 200);
      const submit = (await submitRes.json()) as {
        passed: boolean; correctCount: number; coinsAwarded: number;
        progress: { stages: Record<string, { passed: boolean; lastDailyPassedDate: string }> };
      };
      assert.equal(submit.correctCount, 50);
      assert.equal(submit.passed, true);
      assert.ok(submit.coinsAwarded > 0, 'first pass awards coins');
      assert.equal(submit.progress.stages.stage_1!.passed, true);
      assert.equal(submit.progress.stages.stage_1!.lastDailyPassedDate, getBangkokDateKey(), 'daily pass recorded for today (Bangkok)');

      // ทำซ้ำวันเดียวกัน/วันถัดไป: ผ่านอีกได้ แต่เหรียญไม่ซ้ำ
      const draw2Res = await fetch(`${baseUrl}/api/math-foundation/stage-draw`, {
        method: 'POST', headers,
        body: JSON.stringify({ stageId: 'stage_1', questionCount: 10, gradeLevel: 'P6' }),
      });
      const draw2 = (await draw2Res.json()) as { sessionId: string; questions: Array<{ id: string }> };
      const row2 = db.prepare('SELECT items_json FROM funlab_stage_sessions WHERE id = ?').get(draw2.sessionId) as { items_json: string };
      const items2 = JSON.parse(row2.items_json) as Array<{ id: string; correctIndex: number }>;
      for (const item of items2) {
        const res = await fetch(`${baseUrl}/api/math-foundation/stage-check`, {
          method: 'POST', headers,
          body: JSON.stringify({ stageId: 'stage_1', drawSessionId: draw2.sessionId, questionId: item.id, selectedIndex: item.correctIndex }),
        });
        assert.equal(res.status, 200);
      }
      const submit2Res = await fetch(`${baseUrl}/api/math-foundation/stage-complete`, {
        method: 'POST', headers,
        body: JSON.stringify({ stageId: 'stage_1', drawSessionId: draw2.sessionId, answers: {}, hintsUsed: 0, questionCount: 10, gradeLevel: 'P6', integrity: { context: { subject: 'math', kind: 'stage', unitId: 'stage_1', unitTitleTh: 'ด่าน 1', attemptId: 'reg-funlab-attempt-1' }, counts: {} }, }),
      });
      const submit2 = (await submit2Res.json()) as { passed: boolean; coinsAwarded: number };
      assert.equal(submit2.passed, true);
      assert.equal(submit2.coinsAwarded, 0, 'daily repeat must not farm coins');
    });

    await runTest('Fun Lab P4 draw only serves P4 BASIC/NORMAL bank questions', async () => {
      const headers = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
      };
      for (const subject of ['math', 'science', 'english'] as const) {
        const res = await fetch(`${baseUrl}/api/${subject}-foundation/stage-draw`, {
          method: 'POST', headers,
          body: JSON.stringify({ stageId: 'stage_1', questionCount: 50, gradeLevel: 'P4' }),
        });
        assert.equal(res.status, 200, subject);
        const draw = (await res.json()) as {
          composition: { curated: number; bank: number; generated: number };
          questions: Array<{ id: string; source: string; correctIndex?: number }>;
        };
        assert.equal(draw.questions.length, 50, subject);
        assert.ok(draw.composition.bank >= 20, `${subject} bank fill ${JSON.stringify(draw.composition)}`);
        assert.ok(draw.questions.every((q) => q.correctIndex === undefined));
        for (const q of draw.questions.filter((x) => x.source === 'bank')) {
          const bankId = q.id.replace(/^bank_/, '');
          const bankRow = db.prepare('SELECT grade_level, difficulty, active, qc_status FROM protected_questions WHERE id = ?').get(bankId) as
            | { grade_level: string; difficulty: string; active: number; qc_status: string }
            | undefined;
          assert.ok(bankRow, `${subject} bank question exists`);
          assert.equal(bankRow!.grade_level, 'P4', `${subject} P4 only`);
          assert.ok(['BASIC', 'NORMAL'].includes(bankRow!.difficulty), `${subject} difficulty ${bankRow!.difficulty}`);
          assert.equal(bankRow!.active, 1);
          assert.notEqual(bankRow!.qc_status, 'REJECTED');
        }
      }
    });

    await runTest('P4 distractors are plausible: numeric choices same magnitude, no fallback labels', () => {
      for (const stageId of ['stage_1', 'stage_2', 'stage_3', 'stage_4', 'stage_5'] as const) {
        for (let seed = 1; seed <= 5; seed += 1) {
          const qs = buildP4MathStageQuestions(stageId, 50, seed);
          for (const q of qs) {
            assert.ok(!q.choices.some((c) => /\(\d+\)$/.test(c.trim())), `fallback choice in ${q.promptTh}`);
            const vals = q.choices.map((c) => {
              const frac = c.trim().match(/^(\d+)\/(\d+)$/);
              if (frac) return Number(frac[1]) / Number(frac[2]);
              const m = c.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
              return m ? Number(m[0]) : null;
            });
            const allFractions = q.choices.every((c) => /^\d+\/\d+$/.test(c.trim()));
            if (!allFractions && vals.every((v) => v !== null) && vals[q.correctIndex]! > 0 && !q.promptTh.includes('องศา') && !q.choices.some((c) => c.includes('องศา'))) {
              const ans = vals[q.correctIndex]!;
              for (const [i, v] of vals.entries()) {
                if (i === q.correctIndex) continue;
                assert.ok(
                  (ans < 1 ? Math.abs(v! - ans) <= 0.31 : ans <= 2 ? Math.abs(v! - ans) <= 3 : v! / ans <= 3.01 && v! / ans >= 0.32),
                  `distractor magnitude ${q.promptTh} choices=${q.choices.join('|')} ans=${ans}`
                );
              }
            }
          }
          for (const q of buildP4ScienceStageQuestions(stageId, 50, seed)) {
            assert.ok(!q.choices.some((c) => /\(\d+\)$/.test(c.trim())), `science fallback choice ${q.promptTh}: ${q.choices.join('|')}`);
          }
          for (const q of buildP4EnglishStageQuestions(stageId, 50, seed)) {
            assert.ok(!q.choices.some((c) => /\(\d+\)$/.test(c.trim())), `english fallback choice ${q.promptTh}`);
          }
        }
      }
    });



    await runTest('Assignments by grade level: manual P6 only, autopilot grade filter, default all', async () => {
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      const gradeStudents = [
        { id: 'reg_p4_student', grade: 'P4' },
        { id: 'reg_p5_student', grade: 'P5' },
        { id: 'reg_p6_student', grade: 'P6' },
      ];
      const tokens: Record<string, string> = {};
      for (const gs of gradeStudents) {
        tokens[gs.id] = seedTestUserWithSession(db, {
          id: gs.id,
          username: gs.id,
          email: `${gs.id}@example.com`,
          role: 'STUDENT',
          gradeLevel: gs.grade as 'P4' | 'P5' | 'P6',
        });
        await tdb.execute({
          sql: `INSERT OR REPLACE INTO users (uid, username, email, display_name, role, status, grade_level, grade_academic_year)
                VALUES (?, ?, ?, ?, 'STUDENT', 'ACTIVE', ?, NULL)`,
          args: [gs.id, gs.id, `${gs.id}@example.com`, gs.id, gs.grade],
        });
      }
      const adminHeaders = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SmartM1Client',
        Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
      };
      // สั่งเฉพาะ ป.6 พร้อมรายชื่อปลอมจาก client (ต้องถูกเมิน เซิร์ฟเวอร์คัดตามชั้นจริง)
      const createRes = await fetch(`${baseUrl}/api/admin/assignments`, {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({
          title: 'การบ้านเฉพาะ ป.6 ทดสอบแยกชั้น',
          subject: 'math',
          topic: '',
          targetQuestions: 5,
          targetMinAccuracyPct: 60,
          rewardCoins: 10,
          dueAt: '',
          targetStudentIds: ['reg_p4_student'],
          targetGradeLevels: ['P6'],
          noteTh: '',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        assignment: { id: string; targetStudentIds: string[]; targetGradeLevels: string[] };
      };
      assert.deepEqual(created.assignment.targetGradeLevels, ['P6']);
      assert.ok(created.assignment.targetStudentIds.includes('reg_p6_student'));
      assert.ok(!created.assignment.targetStudentIds.includes('reg_p4_student'));
      assert.ok(!created.assignment.targetStudentIds.includes('reg_p5_student'));
      const hwId = created.assignment.id;

      for (const gs of gradeStudents) {
        const meRes = await fetch(`${baseUrl}/api/learning-suite/me`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokens[gs.id]}` },
        });
        assert.equal(meRes.status, 200);
        const me = (await meRes.json()) as { assignments: Array<{ id: string }> };
        const visible = me.assignments.some((a) => a.id === hwId);
        assert.equal(visible, gs.grade === 'P6', `${gs.grade} visibility`);
        const qRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/questions`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${tokens[gs.id]}` },
        });
        assert.equal(qRes.status, gs.grade === 'P6' ? 200 : 403, `${gs.grade} questions access`);
      }

      // สรุปแอดมินนับผู้รับตามชั้นที่สั่งจริง
      const overviewRes = await fetch(`${baseUrl}/api/admin/assignments`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${adminToken}` },
      });
      assert.equal(overviewRes.status, 200);
      const overview = (await overviewRes.json()) as {
        assignments: Array<{ id: string; totalAssigned: number; targetGradeLevels?: string[] }>;
      };
      const summary = overview.assignments.find((a) => a.id === hwId);
      assert.ok(summary);
      assert.equal(summary!.totalAssigned, created.assignment.targetStudentIds.length);
      assert.deepEqual(summary!.targetGradeLevels, ['P6']);

      // อัตโนมัติรายวันตั้งเฉพาะ ป.5: ชุดวันนี้ผู้รับเฉพาะเด็ก ป.5
      const putGradeRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ enabled: true, targetGradeLevels: ['P5'] }),
      });
      assert.equal(putGradeRes.status, 200);
      const putGrade = (await putGradeRes.json()) as {
        config: { targetGradeLevels: string[] };
        todayAssignmentId: string;
      };
      assert.deepEqual(putGrade.config.targetGradeLevels, ['P5']);
      const autoRow = (
        await tdb.execute({
          sql: 'SELECT target_student_ids_json, target_grade_levels_json FROM daily_assignments WHERE id = ?',
          args: [putGrade.todayAssignmentId],
        })
      ).rows[0] as unknown as { target_student_ids_json: string; target_grade_levels_json: string } | undefined;
      assert.ok(autoRow, 'today autopilot assignment exists');
      const autoIds = JSON.parse(autoRow!.target_student_ids_json) as string[];
      assert.ok(autoIds.includes('reg_p5_student'));
      assert.ok(!autoIds.includes('reg_p4_student') && !autoIds.includes('reg_p6_student'));
      assert.deepEqual(JSON.parse(autoRow!.target_grade_levels_json), ['P5']);

      // ค่าเริ่มต้นเดิม (ไม่เลือกชั้น) = ทุกคน
      const putAllRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
        method: 'PUT',
        headers: adminHeaders,
        body: JSON.stringify({ enabled: true, targetGradeLevels: [] }),
      });
      assert.equal(putAllRes.status, 200);
      const putAll = (await putAllRes.json()) as {
        config: { targetGradeLevels: string[] };
        todayAssignmentId: string;
      };
      assert.deepEqual(putAll.config.targetGradeLevels, []);
      const autoAllRow = (
        await tdb.execute({
          sql: 'SELECT target_student_ids_json, target_grade_levels_json FROM daily_assignments WHERE id = ?',
          args: [putAll.todayAssignmentId],
        })
      ).rows[0] as unknown as { target_student_ids_json: string; target_grade_levels_json: string };
      assert.deepEqual(JSON.parse(autoAllRow.target_student_ids_json), [], 'empty = all students (legacy default)');
      assert.deepEqual(JSON.parse(autoAllRow.target_grade_levels_json), []);
    });


    await runTest('Homework enforces grade-level separation (P4/P5/P6) and 2-chance checking without attempt-1 answer leaks', async () => {
      const p4Token = seedTestUserWithSession(db, {
        id: 'reg_student_p4',
        username: 'reg_student_p4',
        email: 'reg_student_p4@example.com',
        role: 'STUDENT',
        gradeLevel: 'P4',
      });

      const createRes = await fetch(`${baseUrl}/api/admin/assignments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
        },
        body: JSON.stringify({
          title: 'การบ้านทดสอบ ป.4 (ตอบได้ 1 ครั้ง)',
          subject: 'math',
          topic: '',
          targetGradeLevel: 'P4',
          maxAttemptsPerQuestion: 1,
          targetQuestions: 4,
          targetMinAccuracyPct: 75,
          rewardCoins: 30,
          dueAt: '',
          targetStudentIds: [],
          noteTh: 'ทดสอบแยกระดับชั้น ป.4',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        ok: boolean;
        assignment: { id: string; targetGradeLevel: string; maxAttemptsPerQuestion: number };
      };
      assert.equal(created.ok, true);
      assert.equal(created.assignment.targetGradeLevel, 'P4');
      assert.equal(created.assignment.maxAttemptsPerQuestion, 1);
      const hwId = created.assignment.id;

      try {
        // P6 student must not see P4-only assignment and must be blocked (403)
        const p6MeRes = await fetch(`${baseUrl}/api/learning-suite/me`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        });
        assert.equal(p6MeRes.status, 200);
        const p6Me = (await p6MeRes.json()) as { assignments: Array<{ id: string }> };
        assert.ok(!p6Me.assignments.some((a) => a.id === hwId), 'P6 student should not see P4 assignment');

        const p6DrawRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/questions`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${studentToken}` },
        });
        assert.equal(p6DrawRes.status, 403);

        // P4 student sees assignment and receives strictly P4 questions
        const p4MeRes = await fetch(`${baseUrl}/api/learning-suite/me`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${p4Token}` },
        });
        assert.equal(p4MeRes.status, 200);
        const p4Me = (await p4MeRes.json()) as {
          studentGradeLevel: string;
          assignments: Array<{ id: string; targetGradeLevel: string; maxAttemptsPerQuestion: number }>;
        };
        assert.equal(p4Me.studentGradeLevel, 'P4');
        const foundHw = p4Me.assignments.find((a) => a.id === hwId);
        assert.ok(foundHw, 'P4 student must see P4 assignment');
        assert.equal(foundHw.maxAttemptsPerQuestion, 1);

        const drawRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/questions`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${p4Token}` },
        });
        assert.equal(drawRes.status, 200);
        const drawn = (await drawRes.json()) as {
          ok: boolean;
          drawSessionId: string;
          effectiveGradeLevel: string;
          maxAttemptsPerQuestion: number;
          questions: Array<{ id: string; gradeLevel: string; choices: string[] }>;
        };
        assert.equal(drawn.ok, true);
        assert.ok(drawn.drawSessionId, 'draw must issue a session');
        assert.equal(drawn.effectiveGradeLevel, 'P4');
        assert.equal(drawn.maxAttemptsPerQuestion, 1);
        assert.equal(drawn.questions.length, 4);
        assert.ok(drawn.questions.every((q) => q.gradeLevel === 'P4'));
        assert.ok(
          drawn.questions.every((q) => typeof (q as { illustrationType?: string }).illustrationType === 'string'),
          'Drawn homework questions should include enriched illustrationType metadata'
        );

        // Verify 2-chance /check behavior on Q0 (wrong attempt 1 -> correct attempt 2)
        const bank = getProtectedQuestionsByIds(db, drawn.questions.map((q) => q.id));
        const q0 = bank.get(drawn.questions[0].id)!;
        const wrongChoice0 = (q0.correctIndex + 1) % 4;

        const attempt1Res = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({ drawSessionId: drawn.drawSessionId, questionId: q0.id, selectedIndex: wrongChoice0 }),
        });
        assert.equal(attempt1Res.status, 200);
        const att1 = (await attempt1Res.json()) as {
          isCorrect: boolean;
          canRetry: boolean;
          attemptNumber: number;
          attemptsRemaining: number;
          correctIndex?: number;
          explanation?: string;
        };
        assert.equal(att1.isCorrect, false);
        assert.equal(att1.canRetry, true);
        assert.equal(att1.attemptNumber, 1);
        assert.equal(att1.attemptsRemaining, 1);
        assert.equal(att1.correctIndex, undefined, 'Attempt 1 must not leak correctIndex');
        assert.equal(att1.explanation, undefined, 'Attempt 1 must not leak explanation');

        // Re-submitting the same eliminated choice must be rejected with 400
        const dupRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({ drawSessionId: drawn.drawSessionId, questionId: q0.id, selectedIndex: wrongChoice0 }),
        });
        assert.equal(dupRes.status, 400);

        // Attempt 2 with correct choice reveals answer and locks
        const attempt2Res = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({ drawSessionId: drawn.drawSessionId, questionId: q0.id, selectedIndex: q0.correctIndex }),
        });
        assert.equal(attempt2Res.status, 200);
        const att2 = (await attempt2Res.json()) as {
          isCorrect: boolean;
          canRetry: boolean;
          attemptNumber: number;
          attemptsRemaining: number;
          correctIndex?: number;
        };
        assert.equal(att2.isCorrect, true);
        assert.equal(att2.canRetry, false);
        assert.equal(att2.attemptNumber, 2);
        assert.equal(att2.attemptsRemaining, 0);
        assert.equal(att2.correctIndex, q0.correctIndex);

        // Verify Q1 wrong twice reveals answer on attempt 2
        const q1 = bank.get(drawn.questions[1].id)!;
        const q1WrongA = (q1.correctIndex + 1) % 4;
        const q1WrongB = (q1.correctIndex + 2) % 4;
        const q1Att1 = (await (
          await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'SmartM1Client',
              Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
            },
            body: JSON.stringify({ drawSessionId: drawn.drawSessionId, questionId: q1.id, selectedIndex: q1WrongA }),
          })
        ).json()) as { canRetry: boolean; correctIndex?: number };
        assert.equal(q1Att1.canRetry, true);
        assert.equal(q1Att1.correctIndex, undefined);

        const q1Att2 = (await (
          await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/check`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'SmartM1Client',
              Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
            },
            body: JSON.stringify({ drawSessionId: drawn.drawSessionId, questionId: q1.id, selectedIndex: q1WrongB }),
          })
        ).json()) as { isCorrect: boolean; canRetry: boolean; correctIndex?: number };
        assert.equal(q1Att2.isCorrect, false);
        assert.equal(q1Att2.canRetry, false);
        assert.equal(q1Att2.correctIndex, q1.correctIndex);

        // Submit final answers (3/4 correct = 75% -> passed, 1 missed queued to Mistake Fixer)
        const submitRes = await fetch(`${baseUrl}/api/learning-suite/assignments/${hwId}/submit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${p4Token}`,
          },
          body: JSON.stringify({
            drawSessionId: drawn.drawSessionId,
            answers: drawn.questions.map((q, idx) => {
              const rec = bank.get(q.id)!;
              return {
                questionId: q.id,
                selectedIndex: idx === 1 ? q1WrongB : rec.correctIndex,
              };
            }),
          }),
        });
        assert.equal(submitRes.status, 200);
        const sub = (await submitRes.json()) as {
          score: number;
          totalQuestions: number;
          passed: boolean;
          missedAddedToFixer?: number;
        };
        assert.equal(sub.score, 3);
        assert.equal(sub.totalQuestions, 4);
        assert.equal(sub.passed, true);
        assert.equal(sub.missedAddedToFixer, 1);

        // Verify missed Q1 was automatically synced into student's Mistake Fixer queue
        const afterMeRes = await fetch(`${baseUrl}/api/learning-suite/me`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${p4Token}` },
        });
        assert.equal(afterMeRes.status, 200);
        const afterMe = (await afterMeRes.json()) as {
          progress: { mistakeProgress: Record<string, { consecutiveCorrect: number }> };
        };
        assert.ok(afterMe.progress.mistakeProgress[q1.id], 'Missed homework question must enter mistakeProgress');
        assert.equal(afterMe.progress.mistakeProgress[q1.id].consecutiveCorrect, 0);

        // Verify Autopilot maxAttemptsPerQuestion updates cleanly
        const autoPutRes = await fetch(`${baseUrl}/api/admin/assignments/autopilot`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
          },
          body: JSON.stringify({
            enabled: true,
            targetQuestions: 10,
            targetMinAccuracyPct: 70,
            rewardCoins: 45,
            maxAttemptsPerQuestion: 1,
          }),
        });
        assert.equal(autoPutRes.status, 200);
        const autoPut = (await autoPutRes.json()) as {
          config: { maxAttemptsPerQuestion: number };
        };
        assert.equal(autoPut.config.maxAttemptsPerQuestion, 1);
      } finally {
        // Archive test assignment so local test DB stays clean
        await fetch(`${baseUrl}/api/admin/assignments/${hwId}`, {
          method: 'DELETE',
          headers: {
            'X-Requested-With': 'SmartM1Client',
            Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
          },
        });
      }
    });

    await runTest('Daily Pretest reuses in-progress session same day & migrates legacy CHECK constraint', async () => {
      const dailyStudentToken = seedTestUserWithSession(db, {
        id: 'reg_student_daily_cancel',
        username: 'reg_student_daily_cancel',
        email: 'reg_student_daily_cancel@example.com',
        role: 'STUDENT',
        gradeLevel: 'P6',
      });

      const firstRes = await fetch(`${baseUrl}/api/exam/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${dailyStudentToken}`,
        },
        body: JSON.stringify({
          mode: 'daily_pretest',
          title: 'Daily Pretest Attempt 1',
          subject: 'all',
          count: 20,
        }),
      });
      assert.equal(firstRes.status, 201, `First Daily Pretest must return 201, got ${firstRes.status}`);
      const firstBody = (await firstRes.json()) as { session: { id: string; status: string } };
      assert.ok(firstBody.session?.id);
      assert.equal(firstBody.session.status, 'in_progress');

      // Starting Daily again while today's set is still in_progress must
      // return the same set to continue (200 reusedExistingDaily), never
      // create a new set or cancel the existing one.
      const secondRes = await fetch(`${baseUrl}/api/exam/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'SmartM1Client',
          Cookie: `${SESSION_COOKIE_NAME}=${dailyStudentToken}`,
        },
        body: JSON.stringify({
          mode: 'daily_pretest',
          title: 'Daily Pretest Attempt 2',
          subject: 'all',
          count: 20,
        }),
      });
      assert.equal(secondRes.status, 200, `Second Daily start must reuse existing set with 200, got ${secondRes.status}`);
      const secondBody = (await secondRes.json()) as {
        session: { id: string; status: string };
        reusedExistingDaily?: boolean;
      };
      assert.equal(secondBody.reusedExistingDaily, true);
      assert.equal(secondBody.session?.id, firstBody.session.id);
      assert.equal(secondBody.session.status, 'in_progress');

      const firstRow = db
        .prepare('SELECT status FROM secure_exam_sessions WHERE id = ?')
        .get(firstBody.session.id) as { status: string } | undefined;
      assert.equal(firstRow?.status, 'in_progress', 'Existing Daily set must stay in progress, not cancelled');
      const cancelledRow = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM secure_exam_sessions WHERE owner_user_id = ? AND mode = 'daily_pretest' AND status = 'cancelled'"
        )
        .get('reg_student_daily_cancel') as { cnt: number };
      assert.equal(Number(cancelledRow.cnt), 0, 'Re-starting Daily must not add a cancelled set');

      // Verify non-destructive migration on an existing DB created with the legacy CHECK constraint
      const legacyDbPath = path.join(os.tmpdir(), `m1test-legacy-check-${process.pid}-${Date.now()}.db`);
      try {
        const legacy = new DatabaseSync(legacyDbPath);
        legacy.exec(`
          CREATE TABLE secure_exam_sessions (
            id TEXT PRIMARY KEY,
            owner_user_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            is_secure_mode INTEGER NOT NULL DEFAULT 1,
            title TEXT NOT NULL,
            subject_filter TEXT NOT NULL,
            question_ids_json TEXT NOT NULL,
            attempts_json TEXT NOT NULL,
            current_index INTEGER NOT NULL DEFAULT 0,
            elapsed_sec INTEGER NOT NULL DEFAULT 0,
            time_limit_sec INTEGER,
            per_question_target_sec INTEGER,
            is_paused INTEGER NOT NULL DEFAULT 0,
            status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
            score INTEGER NOT NULL DEFAULT 0,
            total_questions INTEGER NOT NULL,
            accuracy REAL NOT NULL DEFAULT 0,
            avg_time_per_question_sec REAL NOT NULL DEFAULT 0,
            started_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            completed_at TEXT
          );
          INSERT INTO secure_exam_sessions (
            id, owner_user_id, mode, is_secure_mode, title, subject_filter,
            question_ids_json, attempts_json, total_questions, started_at, updated_at
          ) VALUES (
            'legacy-ses-1', 'u1', 'daily_pretest', 1, 'Legacy Pretest', 'all',
            '[]', '{}', 20, '2026-12-30T00:00:00.000Z', '2026-12-30T00:00:00.000Z'
          );
        `);
        legacy.close();

        const migrated = getAuthDatabase(legacyDbPath);
        try {
          migrated
            .prepare("UPDATE secure_exam_sessions SET status = 'cancelled' WHERE id = ?")
            .run('legacy-ses-1');
          const row = migrated
            .prepare('SELECT id, title, status FROM secure_exam_sessions WHERE id = ?')
            .get('legacy-ses-1') as { id: string; title: string; status: string } | undefined;
          assert.equal(row?.id, 'legacy-ses-1');
          assert.equal(row?.title, 'Legacy Pretest');
          assert.equal(row?.status, 'cancelled');
        } finally {
          migrated.close();
        }
      } finally {
        for (const suffix of ['', '-wal', '-shm']) {
          try {
            fs.unlinkSync(`${legacyDbPath}${suffix}`);
          } catch {
            // ignore cleanup errors
          }
        }
      }
    });

    await runTest('Daily sizes by grade 12/18/20, reuse same set, admin today sees pass', async () => {
      const sizes = { P4: 12, P5: 18, P6: 20 } as const;
      for (const grade of ['P4', 'P5', 'P6'] as const) {
        const uid = `reg_daily_${grade.toLowerCase()}`;
        const token = seedTestUserWithSession(db, {
          id: uid, username: uid, email: `${uid}@example.com`, role: 'STUDENT', gradeLevel: grade,
        });
        const tdb = getTursoClient();
        await ensureTursoSchema(tdb);
        await tdb.execute({
          sql: `INSERT OR REPLACE INTO users (uid, username, email, display_name, role, status, grade_level)
                VALUES (?, ?, ?, ?, 'STUDENT', 'ACTIVE', ?)`,
          args: [uid, uid, `${uid}@example.com`, uid, grade],
        });
        const start = () => fetch(`${baseUrl}/api/exam/sessions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client', Cookie: `${SESSION_COOKIE_NAME}=${token}` },
          // Client asks for 99 on purpose: server grade policy must win.
          body: JSON.stringify({ mode: 'daily_pretest', title: 'Daily', subject: 'all', count: 99 }),
        });
        const first = await start();
        assert.equal(first.status, 201, `${grade} daily start`);
        const firstBody = (await first.json()) as { session: { id: string; totalQuestions?: number; questions?: unknown[] } };
        const total = firstBody.session.totalQuestions ?? firstBody.session.questions?.length;
        assert.equal(total, sizes[grade], `${grade} daily must be ${sizes[grade]} questions`);
        const second = await start();
        assert.equal(second.status, 200, `${grade} daily restart reuses`);
        const secondBody = (await second.json()) as { session: { id: string }; reusedExistingDaily?: boolean };
        assert.equal(secondBody.reusedExistingDaily, true);
        assert.equal(secondBody.session.id, firstBody.session.id);
      }
      // A recorded pass today must show as passed in the admin today panel
      // even though the local table is the only source seeded here.
      const dateKey = getBangkokDateKey(new Date());
      db.prepare(
        `INSERT OR REPLACE INTO daily_pretest_passes
           (id, student_user_id, bangkok_date, session_id, score, total_questions, passed, reward_granted, question_ids_json, created_at)
         VALUES (?, 'reg_daily_p4', ?, 'reg-daily-pass-session', 11, 12, 1, 1, '[]', ?)`
      ).run(`reg-daily-pass-${dateKey}`, dateKey, new Date().toISOString());
      const panel = buildAdminTodayDashboard(db, new Date(), {
        students: [{ id: 'reg_daily_p4', username: 'reg_daily_p4', display_name: 'reg_daily_p4', gradeLevel: 'P4' }],
      });
      const row = panel.students.find((r) => r.id === 'reg_daily_p4');
      assert.equal(row?.daily.state, 'passed', 'admin today panel must show the Daily pass');
    });

    await runTest('Hidden account session revoked + login blocked; recovery code single-use', async () => {
      const reg = await registerWithPassword({
        username: 'reg_hide_recover', email: 'reg_hide_recover@example.com',
        displayName: 'reg_hide_recover', password: 'First#Pass123',
        role: 'STUDENT', gradeLevel: 'P4', parentalConsentAccepted: true,
      });
      const tdb = getTursoClient();
      await tdb.execute({ sql: "UPDATE users SET status = 'ACTIVE' WHERE uid = ?", args: [reg.user.id] });
      const login = await loginWithPassword('reg_hide_recover', 'First#Pass123', true);
      assert.ok(await resolveSessionUser(login.token), 'session valid before hide');
      const adminActor = { ...reg.user, id: 'reg_admin_actor', username: 'reg_admin_actor', role: 'SUPER_ADMIN' } as never;
      await adminSetUserAdminHidden(adminActor, reg.user.id, true);
      assert.equal(await resolveSessionUser(login.token), null, 'hiding must revoke existing sessions (401 path)');
      await assert.rejects(() => loginWithPassword('reg_hide_recover', 'First#Pass123', true), /ซ่อน/);
      await adminSetUserAdminHidden(adminActor, reg.user.id, false);
      const issued = await issuePasswordRecoveryCode(reg.user.id, 'reg_admin_actor');
      await assert.rejects(
        () => recoverPasswordWithCode('reg_hide_recover', 'XXXX-XXXX-XXXX', 'Second#Pass123'),
        /รหัสกู้คืนไม่ถูกต้อง/
      );
      const recovered = await recoverPasswordWithCode('reg_hide_recover', issued.recoveryCode, 'Second#Pass123');
      assert.equal(recovered.canSignIn, true);
      await assert.rejects(
        () => recoverPasswordWithCode('reg_hide_recover', issued.recoveryCode, 'Third#Pass123'),
        /รหัสกู้คืนไม่ถูกต้อง/,
        'recovery code must be single-use'
      );
      await assert.rejects(() => loginWithPassword('reg_hide_recover', 'First#Pass123', true), /ไม่ถูกต้อง/);
      assert.ok((await loginWithPassword('reg_hide_recover', 'Second#Pass123', true)).token, 'new password signs in');
    });

    await runTest('Sprint 30 grade gate: P5 progress/draw/save all 403, no questions', async () => {
      const token = seedTestUserWithSession(db, {
        id: 'reg_student_p5_sprint', username: 'reg_student_p5_sprint',
        email: 'reg_student_p5_sprint@example.com', role: 'STUDENT', gradeLevel: 'P5',
      });
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      await tdb.execute({
        sql: `INSERT OR REPLACE INTO users (uid, username, email, display_name, role, status, grade_level)
              VALUES ('reg_student_p5_sprint', 'reg_student_p5_sprint', 'reg_student_p5_sprint@example.com', 'reg_student_p5_sprint', 'STUDENT', 'ACTIVE', 'P5')`,
        args: [],
      });
      const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'SmartM1Client', Cookie: `${SESSION_COOKIE_NAME}=${token}` };
      for (const [method, pathName, body] of [
        ['GET', '/api/learning-suite/sprint30/progress', undefined],
        ['POST', '/api/learning-suite/sprint30/draw', { day: 2 }],
        ['POST', '/api/learning-suite/sprint30/save', { day: 2, drawSessionId: 'x', score: 8, total: 8 }],
      ] as const) {
        const res = await fetch(`${baseUrl}${pathName}`, {
          method, headers, body: body ? JSON.stringify(body) : undefined,
        });
        assert.equal(res.status, 403, `P5 ${pathName} must be 403`);
        const data = (await res.json()) as { code?: string; questions?: unknown[] };
        assert.equal(data.code, 'SPRINT30_P6_ONLY');
        assert.equal(data.questions, undefined, 'no P6 questions may leak to P5');
      }
    });

    await runTest('Game rewards granted equals shown with caps; pair factor 100/50/25/0', async () => {
      assert.deepEqual([0, 1, 2, 3, 9].map(crossGradePairRewardFactor), [1, 0.5, 0.25, 0, 0]);
      const uid = 'reg_reward_wallet';
      seedTestUserWithSession(db, {
        id: uid, username: uid, email: `${uid}@example.com`, role: 'STUDENT', gradeLevel: 'P6',
      });
      const grant = (key: string, coins: number, xp: number) => grantServerReward(db, {
        userId: uid, idempotencyKey: key, sourceType: 'cross_grade_duel',
        sourceLabel: 'ดวลข้ามชั้น', requestedCoins: coins, requestedXp: xp,
        bypassMinActivityCheck: true,
      });
      const first = grant('reg-duel-1', 70, 100);
      assert.equal(first.grantedCoins, 70);
      assert.equal(first.grantedXp, 100, 'XP shown must equal XP granted (never 102)');
      assert.ok(first.wallet.coins >= 70, 'wallet must reflect granted coins');
      assert.ok(first.wallet.xp >= 100, 'wallet must reflect granted XP');
      const capped = grant('reg-duel-cap', 10_000, 10_000);
      assert.ok(capped.grantedCoins <= 600, 'daily coin cap 600');
      assert.ok(capped.grantedXp <= 900, 'daily XP cap 900');
      assert.ok(capped.cappedReason, 'capped grant must carry a reason, never silent');
      const dup = grant('reg-duel-1', 70, 100);
      assert.equal(dup.duplicate, true, 'same event must not pay twice');
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetSingletonDbForTests();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(
    `Server Regression Summary: ${results.length - failed.length}/${results.length} passed.`
  );
  if (failed.length > 0) {
    process.exit(1);
  }
}

void main();
