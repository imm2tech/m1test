import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { requireSecondaryPermission } from './secondaryAdminService.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
import type { NextFunction, Request, Response, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  normalizeGradeLevel,
  normalizeGradeLevelFilter,
} from '../src/types/exam.ts';
import type {
  AcademicQcStatus,
  Difficulty,
  GradeLevel,
  IllustrationType,
  ProtectedQuestion,
  Question,
  QuestionInputType,
  SubjectKey,
} from '../src/types/exam.ts';
import type { DbUserRow } from './db.ts';
import { sha256Hex } from './authCrypto.ts';
import {
  automaticQuestionDecisionStats,
  dedupeQuestionsForDelivery,
  ensureProtectedQuestionBankSeeded,
  getAutomaticQuestionDecisions,
  getQuestionBankAggregateStats,
  getStudentQuestionExposureMap,
  shuffleChoicesForDelivery,
} from './secureQuestionStore.ts';
import { sanitizeHint } from './questionBank/hintOverrides.ts';
import { withMathScienceIllustration } from './questionBank/questionIllustrationEnricher.ts';
import {
  resolveFirebaseBearerPrincipal,
  type VerifiedExamPrincipal,
} from './firebaseFirestoreAuthCheck.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { verifyOfflineAccessCode } from './offlineAccessStore.ts';
import {
  clearRateLimit,
  peekRateLimit,
  recordRateLimitHit,
} from './rateLimiter.ts';
import type { RateLimitDecision, RateLimitRule } from './rateLimiter.ts';
import { serverErrorMessage } from './publicError.ts';
import {
  encryptOfflineAnswerVaultServer,
  sanitizePinHint,
  validateUnlockPin,
} from './offlinePackCrypto.ts';

export interface OfflinePackRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
  /** Test seam: defaults to the Turso-backed offline code check. */
  offlineCodeVerifier?: (
    pin: string
  ) => Promise<'ok' | 'wrong' | 'not_configured'>;
  /** Test seam: defaults to the durable rateLimiter buckets. */
  bundleCodeRateLimit?: {
    peek: (bucket: string, rule: RateLimitRule) => Promise<RateLimitDecision>;
    record: (bucket: string, rule: RateLimitRule) => Promise<RateLimitDecision>;
    clear: (bucket: string) => Promise<void>;
  };
}

/**
 * Wrong offline-code guesses against POST /offline-pack/bundle.
 * The endpoint is admin-only (SUPER_ADMIN/ADMIN + canManageQuestions)
 * and the only caller is the Offline Pack studio, which verifies the
 * code first via /offline-access/verify — so a normal typo is stopped
 * there and never reaches this bucket. The bucket is per admin
 * principal (not per IP) so one admin guessing cannot lock out other
 * admins or students sharing the school NAT, and rotating IPs does
 * not reset it. Same rule as /offline-access/verify: 10 wrong codes
 * inside 5 minutes locks bundle creation for 2 minutes.
 */
export const OFFLINE_BUNDLE_CODE_RULE: RateLimitRule = {
  limit: 10,
  windowMs: 5 * 60_000,
  lockMs: 2 * 60_000,
};

interface OfflinePackReq extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

const VALID_SUBJECTS: readonly SubjectKey[] = [
  'math',
  'science',
  'english',
  'thai',
  'social',
  'aptitude',
] as const;

const VALID_PRESETS = {
  lite: 300,
  standard: 1000,
  full: 5000,
} as const;

type PackPreset = keyof typeof VALID_PRESETS;

interface RawProtectedQuestionRow {
  id: string;
  code: string;
  subject: string;
  topic: string;
  subtopic: string;
  difficulty: string;
  grade_level: string;
  question_type: string;
  question_text: string;
  choices_json: string;
  correct_index: number;
  accepted_answers_json: string | null;
  explanation: string;
  hint: string;
  recommended_seconds: number;
  active: number;
  illustration_type: string;
  illustration_data_json: string | null;
  explanation_illustration_data_json: string | null;
  qc_status: string;
  source_tag: string | null;
  created_at: string;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function listOfflineArtworkUrls(): string[] {
  const urls: string[] = [
    '/icon.svg',
    '/pwa-192x192.png',
    '/pwa-512x512.png',
    '/pwa-maskable-512x512.png',
    '/apple-touch-icon.png',
  ];
  try {
    const imgDir = path.resolve(process.cwd(), 'src', 'assets', 'images');
    if (fs.existsSync(imgDir)) {
      const files = fs
        .readdirSync(imgDir)
        .filter((name) => /\.(jpg|jpeg|png|webp|svg)$/i.test(name))
        .sort();
      for (const file of files) {
        // Game artwork already loads from the jsDelivr CDN in the app
        // (src/lib/gameArenaEngine.ts, same pinned commit). Point the
        // offline precache at those exact URLs: caching the Render
        // copies cost ~18 MB of the 5 GB/month free bandwidth per
        // pack AND never matched the URLs the game actually requests,
        // so the cached copies were useless offline.
        urls.push(
          `https://cdn.jsdelivr.net/gh/imm2tech/m1test@eaaeb0b9808ad9119057f3ce0dbdb98f5d7a0d29/src/assets/images/${file}`
        );
      }
    }
  } catch {
    // ignore fs read errors
  }
  return urls;
}

function rowToFullQuestion(row: RawProtectedQuestionRow): Question {
  const rawChoices = safeJsonParse<string[]>(row.choices_json, ['', '', '', '']);
  const choices: [string, string, string, string] = [
    String(rawChoices[0] ?? ''),
    String(rawChoices[1] ?? ''),
    String(rawChoices[2] ?? ''),
    String(rawChoices[3] ?? ''),
  ];
  const rawCorrect = Number(row.correct_index);
  const correctIndex: 0 | 1 | 2 | 3 =
    rawCorrect === 1 || rawCorrect === 2 || rawCorrect === 3 ? rawCorrect : 0;

  // Offline packs carry the same math/science diagrams as the online exam.
  return withMathScienceIllustration({
    id: row.id,
    code: row.code,
    subject: (VALID_SUBJECTS.includes(row.subject as SubjectKey)
      ? row.subject
      : 'math') as SubjectKey,
    topic: row.topic,
    subtopic: row.subtopic || row.topic,
    difficulty: (row.difficulty || 'NORMAL') as Difficulty,
    gradeLevel: normalizeGradeLevel(row.grade_level),
    questionType: (row.question_type || 'mcq') as QuestionInputType,
    question: row.question_text,
    choices,
    correctIndex,
    acceptedAnswers: safeJsonParse<string[] | undefined>(row.accepted_answers_json, undefined),
    explanation: row.explanation || '',
    hint: sanitizeHint(row.id, row.hint || '', choices[correctIndex], row.subject, row.question_text),
    recommendedSeconds: Number(row.recommended_seconds) || 55,
    active: Boolean(row.active),
    pool: 'OFFLINE_PRACTICE',
    qcStatus: (row.qc_status || 'APPROVED') as AcademicQcStatus,
    sourceTag: row.source_tag || undefined,
    createdAt: row.created_at,
    illustration_type: (row.illustration_type || 'none') as IllustrationType,
    illustration_data: safeJsonParse<Record<string, unknown> | undefined>(
      row.illustration_data_json,
      undefined
    ),
    explanation_illustration_data: safeJsonParse<Record<string, unknown> | undefined>(
      row.explanation_illustration_data_json,
      undefined
    ),
  });
}

function parseSubjectsParam(raw: unknown): SubjectKey[] {
  if (Array.isArray(raw)) {
    const picked = raw
      .map((s) => String(s || '').trim().toLowerCase())
      .filter((s): s is SubjectKey => (VALID_SUBJECTS as readonly string[]).includes(s));
    return picked.length > 0 ? Array.from(new Set(picked)) : [...VALID_SUBJECTS];
  }
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().toLowerCase() === 'all') {
    return [...VALID_SUBJECTS];
  }
  const picked = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is SubjectKey => (VALID_SUBJECTS as readonly string[]).includes(s));
  return picked.length > 0 ? Array.from(new Set(picked)) : [...VALID_SUBJECTS];
}

function parsePresetParam(raw: unknown): PackPreset {
  const key = String(raw || 'standard').trim().toLowerCase();
  if (key === 'lite' || key === 'standard' || key === 'full') return key;
  return 'standard';
}

export function createOfflinePackRouter(
  db: DatabaseSync,
  options: OfflinePackRouterOptions
): Router {
  const router = express.Router();
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: OfflinePackReq) => req.verifiedPrincipal);
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;

  /**
   * Strict authentication & RBAC guard:
   * ONLY Primary Admin (SUPER_ADMIN) and Secondary Admin (ADMIN) with ACTIVE status
   * may access Offline Pack & Go summary or generate encrypted offline exam bundles.
   */
  const requireAdminPrincipal = async (
    req: OfflinePackReq,
    res: Response,
    next: NextFunction
  ) => {
    const authHeader = req.headers.authorization;
    let rawToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';

    if (!rawToken) {
      const cookies = parseCookies(req.headers.cookie);
      rawToken = cookies[options.sessionCookieName] || '';
    }

    if (!rawToken) {
      return res.status(401).json({
        error: 'กรุณาเข้าสู่ระบบด้วยบัญชีแอดมินหลักหรือแอดมินรองก่อนใช้งาน Offline Pack & Go',
      });
    }

    let principal: VerifiedExamPrincipal | null = null;

    if (rawToken.split('.').length === 3) {
      try {
        principal = await resolveFirebasePrincipal(
          rawToken,
          options.googleTokenVerifier ? { tokenVerifier: options.googleTokenVerifier } : undefined
        );
      } catch {
        return res.status(401).json({ error: 'โทเค็นยืนยันตัวตนไม่ถูกต้องหรือหมดอายุ' });
      }
    } else {
      const tokenHash = sha256Hex(rawToken);
      const sessionRow = db
        .prepare('SELECT id, user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?')
        .get(tokenHash) as
        | { id: string; user_id: string; expires_at: string; revoked_at: string | null }
        | undefined;

      if (
        !sessionRow ||
        sessionRow.revoked_at ||
        new Date(sessionRow.expires_at).getTime() <= Date.now()
      ) {
        return res.status(401).json({ error: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง' });
      }

      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(sessionRow.user_id) as unknown as DbUserRow | undefined;

      if (!userRow) {
        return res.status(401).json({ error: 'ไม่พบบัญชีผู้ใช้' });
      }

      principal = {
        id: userRow.id,
        email: userRow.email,
        displayName: userRow.display_name,
        role: userRow.role,
        status: userRow.status,
        authSource: 'sqlite_session',
      };
    }

    if (!principal || principal.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'บัญชีนี้ไม่ได้เปิดใช้งาน' });
    }

    if (principal.role !== 'SUPER_ADMIN' && principal.role !== 'ADMIN') {
      return res.status(403).json({
        error: 'เฉพาะแอดมินหลัก (SUPER_ADMIN) และแอดมินรอง (ADMIN) เท่านั้นที่ใช้งานระบบ Offline Pack & Go ได้',
      });
    }

    req.verifiedPrincipal = principal;
    return next();
  };

  /**
   * GET /api/offline-pack/summary
   * Admin-only (SUPER_ADMIN + ADMIN) summary for Offline Pack & Go studio.
   */
  router.get('/offline-pack/summary', requireAdminPrincipal, requirePerm('canManageQuestions'), (_req: OfflinePackReq, res: Response) => {
    try {
      ensureProtectedQuestionBankSeeded(db);
      const stats = getQuestionBankAggregateStats(db);
      const artworkUrls = listOfflineArtworkUrls();
      const totalApproved = stats.activeCount || stats.total;
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        serverTime: new Date().toISOString(),
        totalQuestionsAvailable: totalApproved,
        bySubject: stats.bySubject,
        byGradeLevel: stats.byGradeLevel ?? {},
        artworkCount: artworkUrls.length,
        artworkUrls,
        encryptionRequired: true,
        presets: [
          {
            key: 'lite',
            labelTh: 'ชุดพกพากะทัดรัด (Lite)',
            targetCount: Math.min(VALID_PRESETS.lite, totalApproved),
            estimatedMb: 1.4,
            descTh: 'คัดสมดุลครบ 6 วิชา ~300 ข้อ พร้อมเข้ารหัสเฉลย AES-256 เหมาะสำหรับมือถือพื้นที่น้อย',
          },
          {
            key: 'standard',
            labelTh: 'ชุดติวเข้มมาตรฐาน (Standard)',
            targetCount: Math.min(VALID_PRESETS.standard, totalApproved),
            estimatedMb: 3.2,
            descTh: 'คัดครบทุกหัวข้อออกสอบ ป.4–ป.6 และ ม.1 จำนวน 1,000 ข้อ พร้อมล็อกเฉลยด้วย PIN',
          },
          {
            key: 'full',
            labelTh: 'ครบทั้งคลังข้อสอบ (Full Pack & Go)',
            targetCount: totalApproved,
            estimatedMb: 6.8,
            descTh: `โหลดครบทั้งคลัง ${totalApproved.toLocaleString()} ข้อ + แผนภาพ SVG + เข้ารหัสเฉลย AES-256 ปลอดภัย 100%`,
          },
        ],
      });
    } catch (err) {
      res.status(500).json({
        error: serverErrorMessage(err, 'ไม่สามารถอ่านสรุปชุดออฟไลน์ได้'),
      });
    }
  });

  /**
   * Block legacy unencrypted GET /api/offline-pack/bundle requests explicitly.
   */
  router.get('/offline-pack/bundle', requireAdminPrincipal, requirePerm('canManageQuestions'), (_req: OfflinePackReq, res: Response) => {
    res.status(405).json({
      error: 'กรุณาใช้ POST /api/offline-pack/bundle พร้อมรหัสปลดล็อก (unlockPin) เพื่อสร้างชุดข้อสอบออฟไลน์แบบเข้ารหัสเฉลย',
    });
  });

  /**
   * POST /api/offline-pack/bundle
   * Body: { preset, grade, subjects, unlockPin, pinHint? }
   * Admin-only (SUPER_ADMIN + ADMIN).
   * Encrypts ALL answer keys, explanations, hints, and explanation diagrams using AES-256-CTR + HMAC-SHA256
   * keyed by PBKDF2-SHA256(unlockPin). NEVER returns plaintext answers in the bundle!
   */
  router.post('/offline-pack/bundle', requireAdminPrincipal, requirePerm('canManageQuestions'), async (req: OfflinePackReq, res: Response) => {
    try {
      const principal = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as Record<string, unknown>;

      const pinCheck = validateUnlockPin(body.unlockPin);
      if (!pinCheck.ok) {
        return res.status(400).json({ error: pinCheck.error });
      }
      const pinHint = sanitizePinHint(body.pinHint);

      // Only a definitively wrong code counts (see below): a malformed
      // pin (400 above), a not-configured code (404) and server errors
      // never lock the admin out. Peek first so a locked bucket answers
      // 429 without spending a scrypt verification.
      const rateLimit = options.bundleCodeRateLimit ?? {
        peek: peekRateLimit,
        record: recordRateLimitHit,
        clear: clearRateLimit,
      };
      const codeBucket = `offline-pack-bundle:admin:${principal.id}`;
      const peek = await rateLimit.peek(codeBucket, OFFLINE_BUNDLE_CODE_RULE);
      if (!peek.allowed) {
        res.setHeader('Retry-After', String(peek.retryAfterSeconds));
        return res.status(429).json({
          error: `กรอกรหัสออฟไลน์ผิดหลายครั้ง กรุณารออีก ${peek.retryAfterSeconds} วินาทีแล้วลองใหม่`,
          code: 'OFFLINE_BUNDLE_CODE_RATE_LIMITED',
          retryAfterSeconds: peek.retryAfterSeconds,
        });
      }

      // Single-code invariant, enforced server-side (not just by the
      // client verifying first): the pack/answer vault must be keyed
      // by the admin offline code, or offline unlock with that code
      // could never open the answers.
      const codeCheck = await (options.offlineCodeVerifier ?? verifyOfflineAccessCode)(
        pinCheck.pin
      );
      if (codeCheck === 'not_configured') {
        return res.status(404).json({
          error: 'ผู้ดูแลระบบยังไม่ได้ตั้งรหัสออฟไลน์ กรุณาตั้งรหัสใน Admin Center ก่อนแพ็กชุดข้อสอบ',
        });
      }
      if (codeCheck !== 'ok') {
        const hit = await rateLimit.record(codeBucket, OFFLINE_BUNDLE_CODE_RULE);
        if (!hit.allowed) {
          res.setHeader('Retry-After', String(hit.retryAfterSeconds));
          return res.status(429).json({
            error: `กรอกรหัสออฟไลน์ผิดหลายครั้ง กรุณารออีก ${hit.retryAfterSeconds} วินาทีแล้วลองใหม่`,
            code: 'OFFLINE_BUNDLE_CODE_RATE_LIMITED',
            retryAfterSeconds: hit.retryAfterSeconds,
          });
        }
        return res.status(401).json({
          error: 'รหัสออฟไลน์ไม่ถูกต้อง ชุดข้อสอบต้องเข้ารหัสด้วยรหัสออฟไลน์ของแอดมินรหัสเดียวกันกับหน้าเข้าสู่ระบบ',
        });
      }
      // A correct code clears earlier typos so they cannot accumulate
      // across successful packs inside the window.
      try {
        await rateLimit.clear(codeBucket);
      } catch {
        // best-effort; the fixed window expires on its own
      }

      ensureProtectedQuestionBankSeeded(db);

      const preset = parsePresetParam(body.preset);
      const gradeFilter = normalizeGradeLevelFilter(
        typeof body.grade === 'string' ? body.grade : 'all'
      );
      const subjects = parseSubjectsParam(body.subjects);
      const targetCap = VALID_PRESETS[preset];

      const subjectPlaceholders = subjects.map(() => '?').join(',');
      const whereParts = [
        'active = 1',
        `qc_status != 'REJECTED'`,
        `subject IN (${subjectPlaceholders})`,
      ];
      const sqlParams: Array<string | number> = [...subjects];

      if (gradeFilter !== 'all') {
        whereParts.push('grade_level = ?');
        sqlParams.push(gradeFilter);
      }

      const rows = db
        .prepare(
          `SELECT id, code, subject, topic, subtopic, difficulty, grade_level, question_type,
                  question_text, choices_json, correct_index, accepted_answers_json,
                  explanation, hint, recommended_seconds, active,
                  illustration_type, illustration_data_json, explanation_illustration_data_json,
                  qc_status, source_tag, created_at
           FROM protected_questions
           WHERE ${whereParts.join(' AND ')}
           ORDER BY
             CASE WHEN source_tag LIKE 'M1_CURATED%' THEN 0 WHEN source_tag LIKE 'ONET%' THEN 1 ELSE 2 END,
             id ASC`
        )
        .all(...sqlParams) as unknown as RawProtectedQuestionRow[];

      const decisions = getAutomaticQuestionDecisions(db);
      const eligibleRows = rows.filter((r) => decisions.get(r.id)?.examEligible);
      if (eligibleRows.length === 0) {
        // Never answer 200 with a 0-question pack: the client would
        // install it over the previous pack. Right after a deploy the
        // automatic-QC cache can still be warming (large diff audited
        // in background slices, pending questions excluded), which
        // makes every row ineligible for a short while — that is a
        // retryable 503, not an empty pack. Existing clients already
        // surface `error` for any non-2xx bundle response, so this
        // does not break them; it stops the silent empty install.
        if (rows.length > 0) {
          const qcStats = automaticQuestionDecisionStats(db);
          res.setHeader('Retry-After', '30');
          return res.status(503).json({
            error:
              'ระบบกำลังตรวจคุณภาพคลังข้อสอบหลังเริ่มเครื่องใหม่ ชุดออฟไลน์ยังไม่พร้อม กรุณารอประมาณ 30 วินาทีแล้วกดแพ็กใหม่อีกครั้ง (ชุดเดิมในเครื่องยังใช้ได้ตามปกติ)',
            code: 'OFFLINE_PACK_QC_WARMING',
            retryAfterSeconds: 30,
            qcPending: qcStats.pending,
          });
        }
        return res.status(404).json({
          error: 'ไม่พบข้อสอบที่ตรงกับระดับชั้นและวิชาที่เลือก กรุณาปรับตัวกรองแล้วลองใหม่',
          code: 'OFFLINE_PACK_NO_QUESTIONS',
        });
      }
      const exposureMap = getStudentQuestionExposureMap(db, principal.id);
      let selectedRows: RawProtectedQuestionRow[];
      if (preset === 'full' || eligibleRows.length <= targetCap) {
        selectedRows = eligibleRows;
      } else {
        const buckets = new Map<string, RawProtectedQuestionRow[]>();
        for (const subj of subjects) buckets.set(subj, []);
        for (const r of eligibleRows) {
          const list = buckets.get(r.subject);
          if (list) list.push(r);
        }
        // Unseen-first per subject bucket (keeping curated order as tiebreaker)
        for (const list of buckets.values()) {
          list.sort((a, b) => {
            const ea = exposureMap.get(a.id);
            const eb = exposureMap.get(b.id);
            const aSeen = ea ? 1 : 0;
            const bSeen = eb ? 1 : 0;
            if (aSeen !== bSeen) return aSeen - bSeen;
            if (ea && eb) {
              const cntDiff = ea.seenCount - eb.seenCount;
              if (cntDiff !== 0) return cntDiff;
              const orderDiff = ea.lastSeenOrder - eb.lastSeenOrder;
              if (orderDiff !== 0) return orderDiff;
            }
            return 0; // preserve SQL curated + id order
          });
        }
        selectedRows = [];
        let idx = 0;
        let exhausted = false;
        while (selectedRows.length < targetCap && !exhausted) {
          exhausted = true;
          for (const subj of subjects) {
            const list = buckets.get(subj);
            if (list && idx < list.length) {
              selectedRows.push(list[idx]);
              exhausted = false;
              if (selectedRows.length >= targetCap) break;
            }
          }
          idx += 1;
        }
      }

      const fullQuestions = dedupeQuestionsForDelivery(
        selectedRows.map(rowToFullQuestion) as unknown as ProtectedQuestion[]
      ).map((q) => {
        const shuffled = shuffleChoicesForDelivery(q.choices, q.correctIndex);
        return { ...q, choices: shuffled.choices, correctIndex: shuffled.correctIndex };
      });
      if (fullQuestions.length === 0) {
        res.setHeader('Retry-After', '30');
        return res.status(503).json({
          error:
            'ระบบกำลังตรวจคุณภาพคลังข้อสอบหลังเริ่มเครื่องใหม่ ชุดออฟไลน์ยังไม่พร้อม กรุณารอประมาณ 30 วินาทีแล้วกดแพ็กใหม่อีกครั้ง (ชุดเดิมในเครื่องยังใช้ได้ตามปกติ)',
          code: 'OFFLINE_PACK_QC_WARMING',
          retryAfterSeconds: 30,
        });
      }
      const { sanitizedQuestions, encryptedAnswerVault } = await encryptOfflineAnswerVaultServer({
        questions: fullQuestions,
        pin: pinCheck.pin,
        pinHint,
        lockedBy: principal.displayName || principal.email || principal.id,
        lockedByRole: principal.role,
      });

      const bySubject: Record<SubjectKey, number> = {
        math: 0,
        science: 0,
        english: 0,
        thai: 0,
        social: 0,
        aptitude: 0,
      };
      const byGrade: Record<GradeLevel, number> = { P4: 0, P5: 0, P6: 0 };
      for (const q of sanitizedQuestions) {
        bySubject[q.subject] = (bySubject[q.subject] ?? 0) + 1;
        const g = q.gradeLevel ?? 'P6';
        byGrade[g] = (byGrade[g] ?? 0) + 1;
      }

      const createdAt = new Date().toISOString();
      const checksum = crypto
        .createHash('sha256')
        .update(
          `ENC:${preset}:${gradeFilter}:${subjects.join(',')}:${sanitizedQuestions.length}:${encryptedAnswerVault.tagB64}`
        )
        .digest('hex')
        .slice(0, 16);

      const artworkUrls = listOfflineArtworkUrls();

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        meta: {
          packId: `SMARTM1-LOCKED-${preset.toUpperCase()}-${checksum.slice(0, 8).toUpperCase()}`,
          version: '3.7.0-offline-encrypted',
          preset,
          gradeFilter,
          subjects,
          totalQuestions: sanitizedQuestions.length,
          bySubject,
          byGrade,
          artworkCount: artworkUrls.length,
          checksum,
          createdAt,
          isEncrypted: true,
          ...(pinHint ? { pinHint } : {}),
          lockedBy: encryptedAnswerVault.lockedBy,
          lockedByRole: encryptedAnswerVault.lockedByRole,
        },
        artworkUrls,
        questions: sanitizedQuestions,
        encryptedAnswerVault,
      });
    } catch (err) {
      res.status(500).json({
        error: serverErrorMessage(err, 'ไม่สามารถสร้างชุดข้อสอบออฟไลน์แบบเข้ารหัสได้'),
      });
    }
  });

  return router;
}
