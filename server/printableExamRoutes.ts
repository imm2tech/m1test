import crypto from 'node:crypto';
import express from 'express';
import { checkAdminPermissionAsync } from './secondaryAdminService.ts';
import type { NextFunction, Request, Response, Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import {
  GRADE_LEVEL_ORDER,
  normalizeGradeLevel,
  normalizeGradeLevelFilter,
} from '../src/types/exam.ts';
import type {
  GradeLevel,
  IllustrationType,
  ProtectedQuestion,
  SubjectKey,
} from '../src/types/exam.ts';
import type { DbUserRow } from './db.ts';
import { sha256Hex } from './authCrypto.ts';
import {
  dedupeQuestionsForDelivery,
  ensureProtectedQuestionBankSeeded,
  getProtectedQuestionsByIds,
  getStudentQuestionExposureMap,
  isQuestionAllowedForUsage,
  recordStudentSeenQuestions,
  selectQuestionsWithShortfallAnalysis,
  shuffleChoicesForDelivery,
} from './secureQuestionStore.ts';
import {
  resolveFirebaseBearerPrincipal,
  type VerifiedExamPrincipal,
} from './firebaseFirestoreAuthCheck.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { recordRateLimitHit } from './rateLimiter.ts';
import { getStudentGradeRecord } from './governanceService.ts';

export interface PrintableExamRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

interface PrintableReq extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface PrintableExamQuestionItem {
  number: number;
  id: string;
  code: string;
  subject: SubjectKey;
  topic: string;
  subtopic: string;
  difficulty: string;
  gradeLevel: GradeLevel;
  question: string;
  choices: [string, string, string, string];
  recommendedSeconds: number;
  illustration_type: IllustrationType;
  illustration_data?: Record<string, unknown>;
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
}

const VALID_SUBJECTS: readonly SubjectKey[] = [
  'math',
  'science',
  'english',
  'thai',
  'social',
  'aptitude',
] as const;

const VALID_TRACKS = new Set(['all', 'pretest', 'general', 'gifted']);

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

function getStudentCompletedQuestionIds(db: DatabaseSync, userId: string): Set<string> {
  const allowed = new Set<string>();
  try {
    const rows = db
      .prepare(
        "SELECT question_ids_json FROM secure_exam_sessions WHERE owner_user_id = ? AND status = 'completed'"
      )
      .all(userId) as Array<{ question_ids_json: string }>;
    for (const r of rows) {
      try {
        const ids = JSON.parse(r.question_ids_json);
        if (Array.isArray(ids)) {
          for (const id of ids) {
            if (typeof id === 'string') allowed.add(id);
          }
        }
      } catch {
        // ignore malformed row
      }
    }
  } catch {
    // table may not exist in minimal unit-test DBs
  }
  return allowed;
}

function buildPresetQuotas(
  preset: string,
  count: number
): Partial<Record<SubjectKey, number>> | undefined {
  if (preset === 'general_5subj') {
    const weights: Array<[SubjectKey, number]> = [
      ['math', 0.25],
      ['science', 0.25],
      ['english', 0.2],
      ['thai', 0.15],
      ['social', 0.15],
    ];
    return allocateQuotas(weights, count);
  }
  if (preset === 'gifted_smte') {
    const weights: Array<[SubjectKey, number]> = [
      ['math', 0.4],
      ['science', 0.35],
      ['english', 0.15],
      ['aptitude', 0.1],
    ];
    return allocateQuotas(weights, count);
  }
  if (preset === 'ep_program') {
    const weights: Array<[SubjectKey, number]> = [
      ['english', 0.45],
      ['math', 0.3],
      ['science', 0.25],
    ];
    return allocateQuotas(weights, count);
  }
  return undefined;
}

function allocateQuotas(
  weights: Array<[SubjectKey, number]>,
  total: number
): Partial<Record<SubjectKey, number>> {
  const quotas: Partial<Record<SubjectKey, number>> = {};
  let assigned = 0;
  for (let i = 0; i < weights.length; i += 1) {
    const [subj, ratio] = weights[i];
    const q = i === weights.length - 1 ? Math.max(1, total - assigned) : Math.max(1, Math.round(total * ratio));
    quotas[subj] = q;
    assigned += q;
  }
  // Normalize sum strictly to total
  while (assigned > total) {
    const maxKey = weights
      .map(([s]) => s)
      .sort((a, b) => (quotas[b] ?? 0) - (quotas[a] ?? 0))[0];
    if ((quotas[maxKey] ?? 0) <= 1) break;
    quotas[maxKey] = (quotas[maxKey] ?? 1) - 1;
    assigned -= 1;
  }
  while (assigned < total) {
    const firstKey = weights[0][0];
    quotas[firstKey] = (quotas[firstKey] ?? 0) + 1;
    assigned += 1;
  }
  return quotas;
}

export function createPrintableExamRouter(
  db: DatabaseSync,
  options: PrintableExamRouterOptions
): Router {
  const router = express.Router();
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;

  const requireActiveUser = async (
    req: PrintableReq,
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
      return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนสร้างชุดข้อสอบพิมพ์กระดาษ' });
    }

    if (rawToken.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(
          rawToken,
          options.googleTokenVerifier ? { tokenVerifier: options.googleTokenVerifier } : undefined
        );
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'บัญชีนี้ยังไม่เปิดใช้งาน' });
        }
        req.verifiedPrincipal = principal;
        return next();
      } catch {
        return res.status(401).json({ error: 'โทเค็นยืนยันตัวตนไม่ถูกต้องหรือหมดอายุ' });
      }
    }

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
      .prepare('SELECT id, email, display_name, role, status FROM users WHERE id = ?')
      .get(sessionRow.user_id) as Pick<DbUserRow, 'id' | 'email' | 'display_name' | 'role' | 'status'> | undefined;

    if (!userRow || userRow.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'บัญชีนี้ไม่มีสิทธิ์ใช้งานระบบ' });
    }

    req.verifiedPrincipal = {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role as VerifiedExamPrincipal['role'],
      status: 'ACTIVE',
      authSource: 'sqlite_session',
    };
    return next();
  };

  router.post(
    '/printable-exam/generate',
    requireActiveUser,
    async (req: PrintableReq, res: Response) => {
      ensureProtectedQuestionBankSeeded(db);

      const principal = req.verifiedPrincipal!;
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

      const preset = typeof body.preset === 'string' ? body.preset.trim() : 'general_5subj';
      const rawCount = Number(body.count ?? 25);
      const count = Number.isFinite(rawCount)
        ? Math.max(5, Math.min(100, Math.round(rawCount)))
        : 25;

      const rawSubject = typeof body.subject === 'string' ? body.subject.trim() : 'all';
      const subject: SubjectKey | 'all' =
        rawSubject === 'all' || (VALID_SUBJECTS as readonly string[]).includes(rawSubject)
          ? (rawSubject as SubjectKey | 'all')
          : 'all';

      const requestedGradeLevel = normalizeGradeLevelFilter(
        typeof body.gradeLevel === 'string' ? body.gradeLevel : 'P6'
      );

      // Server-side grade ceiling for students: the client grade
      // selector must never pull questions above the student's own
      // grade (a P4 student asking for P6/'all' gets a P4 sheet).
      // Asking for a lower grade stays allowed (revision). Parents
      // and admins keep the requested grade. The recorded grade is
      // the source; the verified principal's grade only fills in
      // when no grade record exists yet (record default is P6).
      let studentGradeCeiling: GradeLevel | null = null;
      if (principal.role === 'STUDENT') {
        try {
          const record = getStudentGradeRecord(db, principal.id);
          studentGradeCeiling = record.isRecorded
            ? record.effectiveGrade
            : (principal.gradeLevel ?? record.effectiveGrade);
        } catch {
          studentGradeCeiling = principal.gradeLevel ?? null;
        }
      }
      const gradeLevel: GradeLevel | 'all' =
        studentGradeCeiling === null
          ? requestedGradeLevel
          : requestedGradeLevel === 'all'
            ? studentGradeCeiling === 'P6'
              ? 'all'
              : studentGradeCeiling
            : GRADE_LEVEL_ORDER[
                Math.min(
                  GRADE_LEVEL_ORDER.indexOf(requestedGradeLevel),
                  GRADE_LEVEL_ORDER.indexOf(studentGradeCeiling)
                )
              ];
      const withinStudentGrade = (q: ProtectedQuestion): boolean =>
        studentGradeCeiling === null ||
        GRADE_LEVEL_ORDER.indexOf(normalizeGradeLevel(q.gradeLevel)) <=
          GRADE_LEVEL_ORDER.indexOf(studentGradeCeiling);

      const rawTrack = typeof body.examTrack === 'string' ? body.examTrack.trim() : 'all';
      const examTrack = (VALID_TRACKS.has(rawTrack) ? rawTrack : 'all') as
        | 'all'
        | 'pretest'
        | 'general'
        | 'gifted';

      const rawTitle = typeof body.title === 'string' ? body.title.trim().slice(0, 120) : '';
      const requestAnswerKey = body.includeAnswerKey !== false;

      // Parent answer-key gate: a PARENT account may only receive an
      // answer key when it is linked (ACTIVE) to a student — the
      // specific student when the client names one, otherwise any
      // linked child. Without a link the sheet is still generated,
      // just without the key, with a Thai notice the modal shows.
      // Linked parents are also capped per day so a parent account
      // cannot harvest the whole bank key-by-key. Students and admins
      // keep their existing behaviour below.
      let parentAnswerKeyAllowed = false;
      let parentNoticeTh = '';
      if (principal.role === 'PARENT' && requestAnswerKey) {
        const requestedStudentId =
          typeof body.studentId === 'string' ? body.studentId.trim().slice(0, 128) : '';
        try {
          const tdb = getTursoClient();
          await ensureTursoSchema(tdb);
          const link = requestedStudentId
            ? await tdb.execute({
                sql: `SELECT link_id FROM parent_links
                      WHERE parent_uid = ? AND student_uid = ? AND status = 'ACTIVE' LIMIT 1`,
                args: [principal.id, requestedStudentId],
              })
            : await tdb.execute({
                sql: `SELECT link_id FROM parent_links
                      WHERE parent_uid = ? AND status = 'ACTIVE' LIMIT 1`,
                args: [principal.id],
              });
          parentAnswerKeyAllowed = Boolean(link.rows[0]);
        } catch (err) {
          // Fail closed for the key, not for the sheet itself.
          console.error('[printable-exam] parent link check failed:', err);
          parentAnswerKeyAllowed = false;
        }
        if (!parentAnswerKeyAllowed) {
          parentNoticeTh =
            'บัญชีผู้ปกครองต้องเชื่อมต่อกับบัญชีนักเรียนก่อนจึงจะพิมพ์พร้อมเฉลยได้ กรุณาเชื่อมต่อด้วยรหัสเชิญจากนักเรียนก่อน ชุดนี้จึงไม่มีแผ่นเฉลย';
        } else {
          const decision = await recordRateLimitHit(
            `printable-answer-key:parent:${principal.id}`,
            // Attempt cap: 20 answer-key sheets per day (limit = max + 1).
            { limit: 21, windowMs: 24 * 60 * 60_000 }
          );
          if (!decision.allowed) {
            res.setHeader('Retry-After', String(decision.retryAfterSeconds));
            return res.status(429).json({
              error: 'ขอชุดข้อสอบพร้อมเฉลยครบจำนวนสูงสุดของวันนี้แล้ว กรุณาลองใหม่พรุ่งนี้',
              retryAfterSeconds: decision.retryAfterSeconds,
            });
          }
        }
      }

      const requestedQuestionIds: string[] = Array.isArray(body.questionIds)
        ? body.questionIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .slice(0, 100)
        : [];

      let selected: ProtectedQuestion[] = [];
      if (requestedQuestionIds.length > 0) {
        const byId = getProtectedQuestionsByIds(db, requestedQuestionIds);
        const requestedTier = preset === 'wrong_book' ? 'practice' : 'exam';
        for (const id of requestedQuestionIds) {
          const found = byId.get(id);
          // Explicit ids are not a way around the grade ceiling:
          // above-grade ids are refused (dropped), the rest serve.
          if (
            found &&
            withinStudentGrade(found) &&
            isQuestionAllowedForUsage(db, found, requestedTier)
          ) {
            selected.push(found);
          }
          if (selected.length >= count) break;
        }
        selected = dedupeQuestionsForDelivery(selected);
      } else {
        const quotas = buildPresetQuotas(preset, count);
        const subjectsFilter = quotas
          ? (Object.keys(quotas) as SubjectKey[])
          : subject === 'all'
            ? undefined
            : [subject];

        const effectiveTrack =
          preset === 'gifted_smte' ? 'gifted' : examTrack;

        const exposureMap =
          principal.role === 'STUDENT' ? getStudentQuestionExposureMap(db, principal.id) : undefined;
        const result = selectQuestionsWithShortfallAnalysis(db, {
          mode: 'exam',
          subject: subjectsFilter && subjectsFilter.length === 1 ? subjectsFilter[0] : 'all',
          subjects: subjectsFilter,
          difficulty: 'all',
          gradeLevel,
          examTrack: effectiveTrack,
          count,
          subjectQuotas: quotas,
          seenQuestionIds: exposureMap ? new Set(exposureMap.keys()) : new Set<string>(),
          exposureMap,
          shortfallResolution: 'include_review_repeats',
          usageTier: preset === 'wrong_book' ? 'practice' : 'exam',
        });
        selected = result.selected;
        if (principal.role === 'STUDENT' && selected.length > 0) {
          recordStudentSeenQuestions(db, principal.id, selected.map((q) => q.id));
        }
      }

      // Defense in depth: whatever path selected the set (quotas,
      // track, fresh generation), a student sheet never carries an
      // above-grade question.
      if (studentGradeCeiling !== null) {
        selected = selected.filter(withinStudentGrade);
      }

      if (selected.length === 0) {
        return res.status(404).json({
          error: 'ไม่พบข้อสอบที่ตรงกับเงื่อนไขที่เลือก กรุณาปรับตัวกรองแล้วลองใหม่',
        });
      }

      // Role-based Answer Key Safeguard:
      // PARENT / SUPER_ADMIN always authorized for Answer Keys; a secondary
      // ADMIN needs canManageQuestions. STUDENT may only receive Answer
      // Keys for questions already completed in their own exam history.
      const isPrivilegedRole =
        (principal.role === 'PARENT' && parentAnswerKeyAllowed) ||
        principal.role === 'SUPER_ADMIN' ||
        (principal.role === 'ADMIN' &&
          (await checkAdminPermissionAsync(db, principal, 'canManageQuestions')).allowed);

      let answerKeyAuthorized = isPrivilegedRole;
      let answerKeyNoticeTh = '';

      if (!isPrivilegedRole && requestAnswerKey) {
        const completedIds = getStudentCompletedQuestionIds(db, principal.id);
        const allAlreadyCompleted = selected.every((q) => completedIds.has(q.id));
        if (allAlreadyCompleted) {
          answerKeyAuthorized = true;
        } else {
          answerKeyAuthorized = false;
          answerKeyNoticeTh =
            parentNoticeTh ||
            'เพื่อคงมาตรฐานความปลอดภัยข้อสอบ ระบบจะซ่อนแผ่นเฉลยสำหรับข้อที่ยังไม่เคยส่งตรวจ (ผู้ปกครองหรือผู้ดูแลระบบสามารถพิมพ์พร้อมเฉลยแยกหน้าได้ทันที)';
        }
      }

      const includeKeyNow = requestAnswerKey && answerKeyAuthorized;
      const totalSeconds = selected.reduce(
        (sum, q) => sum + Math.max(40, q.recommendedSeconds || 60),
        0
      );
      const estimatedMinutes = Math.max(10, Math.round(totalSeconds / 60));

      const items: PrintableExamQuestionItem[] = selected.map((q, idx) => {
        const shuffled = shuffleChoicesForDelivery(q.choices, q.correctIndex);
        const base: PrintableExamQuestionItem = {
          number: idx + 1,
          id: q.id,
          code: q.code,
          subject: q.subject,
          topic: q.topic,
          subtopic: q.subtopic,
          difficulty: q.difficulty,
          gradeLevel: q.gradeLevel ?? 'P6',
          question: q.question,
          choices: shuffled.choices,
          recommendedSeconds: q.recommendedSeconds || 60,
          illustration_type: q.illustration_type ?? 'none',
          illustration_data: q.illustration_data,
        };
        if (includeKeyNow) {
          base.correctIndex = shuffled.correctIndex;
          base.explanation = q.explanation;
        }
        return base;
      });

      const presetTitles: Record<string, string> = {
        general_5subj: 'ชุดข้อสอบจำลองเข้า ม.1 รอบทั่วไป (5 วิชา)',
        gifted_smte: 'ชุดข้อสอบจำลองเข้า ม.1 ห้องเรียนพิเศษ Gifted / SMTE',
        ep_program: 'ชุดข้อสอบจำลองเข้า ม.1 ห้องเรียนพิเศษ EP',
        wrong_book: 'ชุดฝึกซ่อมทบทวนจุดอ่อนเฉพาะบุคคล',
        custom: 'ชุดข้อสอบฝึกทำลงกระดาษ',
      };

      const title = rawTitle || presetTitles[preset] || 'ชุดข้อสอบจำลองเตรียมสอบเข้า ม.1';

      return res.json({
        ok: true,
        sheetId: `PRINT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        generatedAt: new Date().toISOString(),
        title,
        preset,
        gradeLevel,
        examTrack,
        totalQuestions: items.length,
        estimatedMinutes,
        answerKeyIncluded: includeKeyNow,
        answerKeyAuthorized,
        answerKeyNoticeTh,
        questions: items,
      });
    }
  );

  return router;
}
