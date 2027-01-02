import crypto from 'node:crypto';
import express from 'express';
import { requireSecondaryPermission } from './secondaryAdminService.ts';
import type { SecondaryAdminPermissionKey } from '../src/lib/secondaryAdminTypes.ts';
import type { NextFunction, Request, Response, Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import type { DbUserRow } from './db.ts';
import { sanitizeText, sha256Hex } from './authCrypto.ts';
import { verifyFirebaseGoogleIdToken } from './googleTokenVerify.ts';
import { resolveFirebaseBearerPrincipal } from './firebaseFirestoreAuthCheck.ts';
import type { VerifiedExamPrincipal } from './firebaseFirestoreAuthCheck.ts';
import { getGlobalLiveControlFromDb } from './userControlRoutes.ts';
import {
  getFunLabProgressRow,
  listFunLabProgressRows,
  saveFunLabProgressRow,
} from './tursoFunLabStore.ts';
import {
  SCIENCE_FOUNDATION_COMPLETION_BONUS_COINS,
  SCIENCE_QUEST_STAGES,
  SCIENCE_QUEST_STAGE_IDS,
  SCIENCE_VISUAL_LABS,
  SCIENCE_VISUAL_LAB_IDS,
  createDefaultScienceFoundationProgress,
  evaluateScienceFoundationGate,
  normalizeScienceFoundationProgress,
} from '../src/lib/scienceFunLabTypes.ts';
import type {
  ScienceQuestStageId,
  ScienceVisualLabId,
  UserScienceFoundationProgress,
} from '../src/lib/scienceFunLabTypes.ts';
import {
  buildScienceStageQuestions,
  computeFunLabPassMinCorrect,
  normalizeFunLabQuestionCount,
  normalizeFunLabSessionSeed,
} from '../src/lib/funLabQuestionExpander.ts';
import { resolveFunLabGradeLevel } from './funLabGradeResolver.ts';
import { checkFunLabSubmitIntegrity } from './funLabIntegrity.ts';
import { serverErrorMessage } from './publicError.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import {
  checkFunLabStageAnswer,
  createFunLabStageSession,
  scoreFunLabStageSession,
} from './funLabStageSessions.ts';
import {
  cancelActivitySession,
  checkVisualLabMission,
  claimVisualLabCompletion,
  startOrResumeVisualLabSession,
} from './activitySessionService.ts';

interface ScienceReq extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
}

export interface ScienceFoundationRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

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

/**
 * Progress is stored on Turso (funlab_progress) so passed labs/stages
 * survive deploys. The legacy SQLite user_science_foundation table is only a
 * same-deploy mirror/fallback: rows found there (e.g. written earlier in
 * this deploy lifetime) are migrated up to Turso on first read.
 */
export async function getScienceFoundationProgress(
  db: DatabaseSync,
  uid: string
): Promise<UserScienceFoundationProgress> {
  if (!VALID_UID_REGEX.test(uid)) return createDefaultScienceFoundationProgress(uid);
  try {
    const row = await getFunLabProgressRow('science', uid);
    if (row) return normalizeScienceFoundationProgress(uid, row.data);
  } catch {
    // Fall through to legacy mirror below
  }
  const legacy = getScienceFoundationFromLegacyDb(db, uid);
  const hasLegacyProgress =
    Object.values(legacy.labs).some((l) => l.passed) ||
    Object.values(legacy.stages).some((st) => st.passed || st.attempts > 0) ||
    legacy.adminBypassed;
  if (hasLegacyProgress) {
    try {
      await saveFunLabProgressRow('science', legacy as unknown as Record<string, unknown> & { uid: string });
    } catch {
      // Non-fatal; next read retries the migration
    }
  }
  return legacy;
}

function getScienceFoundationFromLegacyDb(
  db: DatabaseSync,
  uid: string
): UserScienceFoundationProgress {
  if (!VALID_UID_REGEX.test(uid)) return createDefaultScienceFoundationProgress(uid);
  const row = db
    .prepare('SELECT data_json FROM user_science_foundation WHERE uid = ?')
    .get(uid) as { data_json: string } | undefined;
  if (!row?.data_json) {
  // Carry over any previously passed Science visual labs from legacy user_learning_suite
  const base = createDefaultScienceFoundationProgress(uid);
  try {
    const legacySuite = db
      .prepare('SELECT data_json FROM user_learning_suite WHERE uid = ?')
      .get(uid) as { data_json: string } | undefined;
    if (legacySuite?.data_json) {
      const parsed = JSON.parse(legacySuite.data_json) as {
        scienceLabs?: Record<string, { passed?: boolean; challengesCleared?: number; passedAt?: string }>;
      };
      if (parsed?.scienceLabs && typeof parsed.scienceLabs === 'object') {
        for (const labId of SCIENCE_VISUAL_LAB_IDS) {
          const entry = parsed.scienceLabs[labId];
          if (entry?.passed) {
            base.labs[labId] = {
              passed: true,
              challengesCleared: Math.max(3, Number(entry.challengesCleared) || 3),
              passedAt: typeof entry.passedAt === 'string' ? entry.passedAt.slice(0, 64) : '',
              lastDailyPassedDate: '',
            };
          }
        }
      }
    }
  } catch {
    // Non-fatal
  }
  return base;
  }
  try {
    return normalizeScienceFoundationProgress(uid, JSON.parse(row.data_json));
  } catch {
    return createDefaultScienceFoundationProgress(uid);
  }
}

export async function saveScienceFoundationProgress(
  db: DatabaseSync,
  record: UserScienceFoundationProgress
): Promise<UserScienceFoundationProgress> {
  const nowIso = new Date().toISOString();
  const normalized = normalizeScienceFoundationProgress(record.uid, {
    ...record,
    updatedAt: nowIso,
  });
  if (normalized.completed && !normalized.completedAt) {
    normalized.completedAt = nowIso;
  }
  await saveFunLabProgressRow(
    'science',
    normalized as unknown as Record<string, unknown> & { uid: string }
  );
  // Best-effort mirror to legacy SQLite for same-deploy admin overview reads.
  try {
    db.prepare(
      `INSERT INTO user_science_foundation (uid, data_json, completed, admin_bypassed, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         data_json = excluded.data_json,
         completed = excluded.completed,
         admin_bypassed = excluded.admin_bypassed,
         updated_at = excluded.updated_at`
    ).run(
      normalized.uid,
      JSON.stringify(normalized),
      normalized.completed ? 1 : 0,
      normalized.adminBypassed ? 1 : 0,
      nowIso
    );
  } catch {
    // Non-fatal; Turso is authoritative
  }
  return normalized;
}

function awardOneTimeScienceCoins(
  db: DatabaseSync,
  params: {
    userId: string;
    displayName: string;
    relatedKey: string;
    sourceLabel: string;
    detail: string;
    coins: number;
    nowIso: string;
  }
): { awarded: number; balanceAfter: number } {
  const existing = db
    .prepare(
      `SELECT id, balance_after FROM user_coin_ledger
       WHERE user_id = ? AND source_type = 'science_foundation_bonus' AND related_run_id = ?
       LIMIT 1`
    )
    .get(params.userId, params.relatedKey) as { id?: string; balance_after?: number } | undefined;

  if (existing?.id) {
    return { awarded: 0, balanceAfter: Number(existing.balance_after || 0) };
  }

  const latest = db
    .prepare(
      `SELECT balance_after FROM user_coin_ledger
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(params.userId) as { balance_after?: number } | undefined;

  const coins = Math.max(1, Math.min(200, Math.round(params.coins)));
  const prevBalance = Math.max(0, Number(latest?.balance_after || 0));
  const balanceAfter = prevBalance + coins;

  db.prepare(
    `INSERT INTO user_coin_ledger (
      id, user_id, display_name, direction, source_type, source_label,
      delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at
    ) VALUES (?, ?, ?, 'EARN', 'science_foundation_bonus', ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `sfb_${crypto.randomBytes(8).toString('hex')}`,
    params.userId,
    sanitizeText(params.displayName || 'นักเรียน', 80),
    sanitizeText(params.sourceLabel, 120),
    coins,
    Math.round(coins * 1.5),
    balanceAfter,
    sanitizeText(params.detail, 280),
    JSON.stringify([{ label: params.sourceLabel, coins }]),
    params.relatedKey,
    params.nowIso
  );

  return { awarded: coins, balanceAfter };
}

export function createScienceFoundationRouter(
  db: DatabaseSync,
  options: ScienceFoundationRouterOptions
): Router {
  const router = express.Router();
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: ScienceReq) => req.verifiedPrincipal);
  const resolveFirebasePrincipal =
    options.firebasePrincipalResolver ??
    ((token: string, opts?: { bypassCache?: boolean }) =>
      resolveFirebaseBearerPrincipal(token, {
        ...opts,
        tokenVerifier: options.googleTokenVerifier,
      }));

  const requireCsrfHeader = (req: Request, res: Response, next: NextFunction) => {
    const xrw = String(req.headers['x-requested-with'] || '').trim();
    if (xrw === 'SmartM1Client' || xrw === 'SmartM1Exam') {
      return next();
    }
    const origin = String(req.headers.origin || '').trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim();
    if (origin && host) {
      try {
        const u = new URL(origin);
        if (u.host === host) return next();
      } catch {
        // invalid origin
      }
    }
    return res.status(403).json({ error: 'Missing required CSRF protection header' });
  };

  const requireVerifiedUser = async (req: ScienceReq, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    let rawToken = '';
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      rawToken = cookies[options.sessionCookieName] || '';
    }
    if (!rawToken) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (rawToken.split('.').length === 3) {
      try {
        const principal = await resolveFirebasePrincipal(rawToken);
        if (principal.status !== 'ACTIVE') {
          return res.status(403).json({ error: 'Account is not active' });
        }
        req.verifiedPrincipal = principal;
        return next();
      } catch {
        return res.status(401).json({ error: 'Invalid or expired authentication token' });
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
      return res.status(401).json({ error: 'Invalid or expired session' });
    }

    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ?')
      .get(sessionRow.user_id) as unknown as DbUserRow | undefined;

    if (!userRow || userRow.status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is not active' });
    }

    req.verifiedPrincipal = {
      id: userRow.id,
      email: userRow.email,
      displayName: userRow.display_name,
      role: userRow.role,
      status: userRow.status,
      authSource: 'sqlite_session',
    };
    return next();
  };

  const requireAdmin = (req: ScienceReq, res: Response, next: NextFunction) => {
    const p = req.verifiedPrincipal;
    if (!p) return res.status(401).json({ error: 'Authentication required' });
    if (p.role !== 'ADMIN' && p.role !== 'SUPER_ADMIN') {
      return res.status(403).json({ error: 'Administrator privileges required' });
    }
    return next();
  };

  /* ==================== STUDENT SCIENCE FOUNDATION PROGRESS ==================== */

  router.get('/science-foundation/me', requireVerifiedUser, async (req: ScienceReq, res) => {
    const p = req.verifiedPrincipal!;
    const progress = await getScienceFoundationProgress(db, p.id);
    const globalControl = getGlobalLiveControlFromDb(db);
    const gate = evaluateScienceFoundationGate({
      role: p.role,
      progress,
      mandatoryEnabled: globalControl.scienceFoundationMandatory,
      mandatoryMessageTh: globalControl.scienceFoundationMessageTh,
    });
    return res.json({
      ok: true,
      progress,
      gate,
      serverTime: new Date().toISOString(),
    });
  });

    // ชุดภารกิจห้องทดลองภาพที่เซิร์ฟเวอร์ออกให้: เริ่ม/คืนชุดเดิมเมื่อรีเฟรช
  // คำตอบแรกของแต่ละภารกิจถูกล็อกฝั่งเซิร์ฟเวอร์ตอน lab-check
  router.post('/science-foundation/lab-session', requireCsrfHeader, requireVerifiedUser, async (req: ScienceReq, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { labId?: string; missionCount?: number; forceNew?: boolean };
    const labId = String(body.labId || '').trim() as ScienceVisualLabId;
    if (!SCIENCE_VISUAL_LAB_IDS.includes(labId)) {
      return res.status(400).json({ error: 'Invalid visual science lab ID' });
    }
    const result = startOrResumeVisualLabSession(db, {
      userId: p.id,
      subject: 'science',
      labId,
      missionCount: body.missionCount,
      forceNew: body.forceNew === true,
    });
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  });

  // ตรวจภารกิจทีละข้อฝั่งเซิร์ฟเวอร์: ครั้งแรกถูกล็อกเป็นคะแนน ลองแก้เพื่อเรียนรู้ได้แต่คะแนนไม่เปลี่ยน
  router.post('/science-foundation/lab-check', requireCsrfHeader, requireVerifiedUser, async (req: ScienceReq, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      labId?: string;
      sessionId?: string;
      missionId?: number;
      answer?: unknown;
    };
    const labId = String(body.labId || '').trim() as ScienceVisualLabId;
    if (!SCIENCE_VISUAL_LAB_IDS.includes(labId)) {
      return res.status(400).json({ error: 'Invalid visual science lab ID' });
    }
    const result = checkVisualLabMission(db, {
      userId: p.id,
      subject: 'science',
      labId,
      sessionId: body.sessionId,
      missionId: body.missionId,
      answer: body.answer,
    });
    if (!result.ok) return res.status(result.status).json({ error: result.error, code: result.code });
    return res.json(result);
  });

  router.post('/science-foundation/lab-complete', requireCsrfHeader, requireVerifiedUser, async (req: ScienceReq, res) => {
    const p = req.verifiedPrincipal!;
    // คะแนน/ผ่าน/เหรียญมาจากคำตอบแรกที่ล็อกใน activity session เท่านั้น
    // challengesCleared / missionCount / correctCount จาก client ถูกละเว้นทั้งหมด
    const body = (req.body ?? {}) as {
      labId?: string;
      sessionId?: string;
      activitySessionId?: string;
    };
    const labId = String(body.labId || '').trim() as ScienceVisualLabId;
    if (!SCIENCE_VISUAL_LAB_IDS.includes(labId)) {
      return res.status(400).json({ error: 'Invalid visual science lab ID' });
    }
    const sessionId = body.sessionId || body.activitySessionId;
    if (!sessionId) {
      return res.status(400).json({
        error: 'ต้องเริ่มห้องทดลองจากชุดที่เซิร์ฟเวอร์ออกให้ก่อน กรุณารีเฟรชหน้าเว็บแล้วเริ่มใหม่',
        code: 'ACTIVITY_SESSION_REQUIRED',
      });
    }
    const labMeta = SCIENCE_VISUAL_LABS.find((l) => l.id === labId)!;
    // กันทุจริต Fun Lab: เกินเกณฑ์เดียวกับข้อสอบหลัก = ไม่บันทึกผ่าน ไม่ให้เหรียญ
    const labIntegrityVerdict = await checkFunLabSubmitIntegrity({
      uid: p.id,
      subject: 'science',
      kind: 'visual_lab',
      unitId: labId,
      unitTitleTh: labMeta.titleTh,
      integrity: (body as { integrity?: unknown }).integrity,
      role: p.role,
    });
    if (labIntegrityVerdict.cancel) {
      cancelActivitySession(db, { sessionId, userId: p.id, kind: 'visual_lab' });
      return res.status(409).json({
        error: `ภารกิจห้องทดลองถูกยกเลิก: ${labIntegrityVerdict.reasonTh} ไม่บันทึกผ่าน กรุณาเริ่มภารกิจใหม่`,
        code: 'INTEGRITY_CANCELLED',
        integrityCancelled: true,
        reasonCode: labIntegrityVerdict.reasonCode,
        reasonTh: labIntegrityVerdict.reasonTh,
      });
    }
    const nowIso = new Date().toISOString();
    try {
      // เคลมผลครั้งเดียวแบบ atomic: ส่งพร้อมกัน/ส่งซ้ำ เหรียญออกครั้งเดียว
      const claim = claimVisualLabCompletion(
        db,
        { userId: p.id, subject: 'science', labId, sessionId },
        (score) =>
          awardOneTimeScienceCoins(db, {
            userId: p.id,
            displayName: p.displayName || p.email || 'นักเรียน',
            relatedKey: `science_lab:${labId}`,
            sourceLabel: `ผ่านห้องทดลองวิทย์: ${labMeta.shortTitleTh}`,
            detail: `ตอบถูกครั้งแรก ${score.correctCount}/${score.totalQuestions} ภารกิจใน${labMeta.titleTh}`,
            coins: labMeta.rewardCoins,
            nowIso,
          }).awarded
      );
      if (!claim.ok) return res.status(claim.status).json({ error: claim.error, code: claim.code });
      const { score } = claim;
      let coinsAwarded = claim.claimed ? score.coinsAwarded : 0;
      let completionBonusAwarded = 0;
      let finalRecord = await getScienceFoundationProgress(db, p.id);
      if (score.passed) {
        const current = finalRecord;
        const next: UserScienceFoundationProgress = {
          ...current,
          labs: {
            ...current.labs,
            [labId]: {
              passed: true,
              challengesCleared: Math.max(current.labs[labId].challengesCleared, claim.missionCount),
              passedAt: current.labs[labId].passedAt || nowIso,
              lastDailyPassedDate: getBangkokDateKey(),
            },
          },
        };
        finalRecord = await saveScienceFoundationProgress(db, next);
        if (finalRecord.completed && !finalRecord.completionBonusClaimed) {
          const bonusRes = awardOneTimeScienceCoins(db, {
            userId: p.id,
            displayName: p.displayName || p.email || 'นักเรียน',
            relatedKey: 'science_foundation:completed',
            sourceLabel: 'โบนัสผ่านวิทย์สนุกปูพื้นฐานครบทุกด่าน',
            detail: 'ผ่านครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับวิทยาศาสตร์ ปลดล็อกลานเกมและห้องสอบแล้ว!',
            coins: SCIENCE_FOUNDATION_COMPLETION_BONUS_COINS,
            nowIso,
          });
          completionBonusAwarded = bonusRes.awarded;
          coinsAwarded += bonusRes.awarded;
          finalRecord = await saveScienceFoundationProgress(db, {
            ...finalRecord,
            completionBonusClaimed: true,
            completedAt: finalRecord.completedAt || nowIso,
          });
        }
      }
      const globalControl = getGlobalLiveControlFromDb(db);
      const gate = evaluateScienceFoundationGate({
        role: p.role,
        progress: finalRecord,
        mandatoryEnabled: globalControl.scienceFoundationMandatory,
        mandatoryMessageTh: globalControl.scienceFoundationMessageTh,
      });
      return res.json({
        ok: true,
        labId,
        passed: score.passed,
        correctCount: score.correctCount,
        totalQuestions: score.totalQuestions,
        clearedCount: score.clearedCount,
        passMinCorrect: score.passMinCorrect,
        alreadyCompleted: !claim.claimed,
        coinsAwarded,
        completionBonusAwarded,
        progress: finalRecord,
        gate,
      });
    } catch (err) {
      return res.status(500).json({
        error: serverErrorMessage(err, 'บันทึกผลการทดลองวิทย์ไม่สำเร็จ'),
      });
    }
  });

  // ชุดข้อที่เซิร์ฟเวอร์ออกให้: ข้อประจำด่าน + ข้อจริงจากคลังหลัก (ไม่มีเฉลยใน payload)
  router.post('/science-foundation/stage-draw', requireCsrfHeader, requireVerifiedUser, async (req: ScienceReq, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as { stageId?: string; questionCount?: number; gradeLevel?: string };
    const stageId = String(body.stageId || '').trim() as ScienceQuestStageId;
    if (!SCIENCE_QUEST_STAGE_IDS.includes(stageId)) {
      return res.status(400).json({ error: 'Invalid science quest stage ID' });
    }
    try {
      const gradeLevel = await resolveFunLabGradeLevel(db, p, body.gradeLevel);
      const draw = createFunLabStageSession(db, {
        userId: p.id,
        subject: 'science',
        stageId,
        count: body.questionCount,
        gradeLevel,
      });
      return res.json({ ok: true, stageId, ...draw });
    } catch (err) {
      return res.status(500).json({ error: serverErrorMessage(err, 'สร้างชุดข้อวิทยาศาสตร์ไม่สำเร็จ') });
    }
  });

  // ตรวจทีละข้อฝั่งเซิร์ฟเวอร์: ผิดครั้งแรกยังไม่เฉลย (ลองใหม่ได้ 1 ครั้ง) ครั้งสุดท้ายจึงเปิดเฉลย
  router.post('/science-foundation/stage-check', requireCsrfHeader, requireVerifiedUser, async (req: ScienceReq, res) => {
    const p = req.verifiedPrincipal!;
    const body = (req.body ?? {}) as {
      stageId?: string;
      drawSessionId?: string;
      questionId?: string;
      selectedIndex?: number;
    };
    const stageId = String(body.stageId || '').trim() as ScienceQuestStageId;
    if (!SCIENCE_QUEST_STAGE_IDS.includes(stageId)) {
      return res.status(400).json({ error: 'Invalid science quest stage ID' });
    }
    const result = checkFunLabStageAnswer(db, {
      userId: p.id,
      subject: 'science',
      stageId,
      sessionId: body.drawSessionId,
      questionId: body.questionId,
      selectedIndex: body.selectedIndex,
    });
    if (!result.ok) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  });

  router.post(
    '/science-foundation/stage-complete',
    requireCsrfHeader,
    requireVerifiedUser,
    async (req: ScienceReq, res) => {
      const p = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        stageId?: string;
        answers?: Record<string, number>;
        hintsUsed?: number;
        questionCount?: number;
        sessionSeed?: number;
      drawSessionId?: string;
        gradeLevel?: string;
      };
      const stageId = String(body.stageId || '').trim() as ScienceQuestStageId;
      if (!SCIENCE_QUEST_STAGE_IDS.includes(stageId)) {
        return res.status(400).json({ error: 'Invalid Science quest stage ID' });
      }
      const stageMeta = SCIENCE_QUEST_STAGES.find((s) => s.id === stageId)!;
    // กันทุจริต Fun Lab: เกินเกณฑ์เดียวกับข้อสอบหลัก = ยกเลิกชุด ไม่ให้คะแนน ไม่ผ่านด่าน
    const stageIntegrityVerdict = await checkFunLabSubmitIntegrity({
      uid: p.id,
      subject: 'science',
      kind: 'stage',
      unitId: stageId,
      unitTitleTh: stageMeta.titleTh,
      integrity: (body as { integrity?: unknown }).integrity,
      role: p.role,
    });
    if (stageIntegrityVerdict.cancel) {
      return res.status(409).json({
        error: `ชุดด่านถูกยกเลิก: ${stageIntegrityVerdict.reasonTh} ไม่ให้คะแนน ไม่ผ่านด่าน กรุณาทำชุดใหม่`,
        code: 'INTEGRITY_CANCELLED',
        integrityCancelled: true,
        reasonCode: stageIntegrityVerdict.reasonCode,
        reasonTh: stageIntegrityVerdict.reasonTh,
      });
    }
      const rawAnswers = body.answers && typeof body.answers === 'object' ? body.answers : {};
      const hintsUsed = Math.max(0, Math.min(120, Math.floor(Number(body.hintsUsed) || 0)));

    // คะแนนจาก session ที่เซิร์ฟเวอร์ออกให้เท่านั้น คำตอบแรกถูกล็อกตอน stage-check
    // ไม่มี drawSessionId = ไม่คิดคะแนน (กันส่งคำตอบรวดเดียวหลังจำเฉลย/รีเฟรช)
    let gradeLevel = await resolveFunLabGradeLevel(db, p, body.gradeLevel);
    let correctCount = 0;
    let totalQuestions = 0;
    let passMinCorrect = 0;
    let questionResults: Record<string, boolean> = {};
    if (body.drawSessionId) {
      const scored = scoreFunLabStageSession(db, {
        userId: p.id,
        subject: 'science',
        stageId,
        sessionId: body.drawSessionId,
      });
      if (!scored.ok) return res.status(scored.status).json({ error: scored.error });
      correctCount = scored.score.correctCount;
      totalQuestions = scored.score.totalQuestions;
      passMinCorrect = scored.score.passMinCorrect;
      questionResults = scored.score.questionResults;
      gradeLevel = scored.score.gradeLevel;
    } else {
      return res.status(400).json({
        error: 'ต้องเริ่มด่านจากชุดที่เซิร์ฟเวอร์ออกให้ก่อน กรุณารีเฟรชหน้าเว็บแล้วเริ่มด่านใหม่',
        code: 'DRAW_SESSION_REQUIRED',
      });
    }
    const passedNow = correctCount >= passMinCorrect;
      const nowIso = new Date().toISOString();
      try {
        const current = await getScienceFoundationProgress(db, p.id);
        const prevStage = current.stages[stageId];
        const prevTotal = Math.max(5, prevStage.totalQuestions || 5);
        const prevRatio = prevStage.bestScore / prevTotal;
        const newRatio = totalQuestions > 0 ? correctCount / totalQuestions : 0;
        const shouldUpdateBest =
          prevStage.attempts === 0 ||
          newRatio > prevRatio ||
          (Math.abs(newRatio - prevRatio) < 1e-6 && totalQuestions >= prevTotal);
        const nextBestScore = shouldUpdateBest ? correctCount : prevStage.bestScore;
        const nextBestTotal = shouldUpdateBest ? totalQuestions : prevTotal;

        const next: UserScienceFoundationProgress = {
          ...current,
          stages: {
            ...current.stages,
            [stageId]: {
              passed: prevStage.passed || passedNow,
              bestScore: nextBestScore,
              totalQuestions: nextBestTotal,
              attempts: Math.min(999, prevStage.attempts + 1),
              hintsUsedTotal: Math.min(9999, prevStage.hintsUsedTotal + hintsUsed),
              passedAt: prevStage.passedAt || (passedNow ? nowIso : ''),
            lastDailyPassedDate: passedNow ? getBangkokDateKey() : prevStage.lastDailyPassedDate,
            },
          },
        };

        const savedBeforeBonus = await saveScienceFoundationProgress(db, next);

        let coinsAwarded = 0;
        let completionBonusAwarded = 0;
        let finalRecord = savedBeforeBonus;

        if (passedNow) {
          const stageReward = awardOneTimeScienceCoins(db, {
            userId: p.id,
            displayName: p.displayName || p.email || 'นักเรียน',
            relatedKey: `science_stage:${stageId}`,
            sourceLabel: `ผ่านด่านวิทย์: ${stageMeta.shortTitleTh}`,
            detail: `ทำได้ ${correctCount}/${totalQuestions} ข้อใน${stageMeta.titleTh}`,
            coins: stageMeta.rewardCoins,
            nowIso,
          });
          coinsAwarded += stageReward.awarded;

          if (savedBeforeBonus.completed && !savedBeforeBonus.completionBonusClaimed) {
            const bonusRes = awardOneTimeScienceCoins(db, {
              userId: p.id,
              displayName: p.displayName || p.email || 'นักเรียน',
              relatedKey: 'science_foundation:completed',
              sourceLabel: 'โบนัสผ่านวิทย์สนุกปูพื้นฐานครบทุกด่าน',
              detail:
                'ผ่านครบ 3 ห้องทดลองภาพ และ 5 ด่านไต่ระดับวิทยาศาสตร์เรียบร้อยแล้ว!',
              coins: SCIENCE_FOUNDATION_COMPLETION_BONUS_COINS,
              nowIso,
            });
            completionBonusAwarded = bonusRes.awarded;
            coinsAwarded += bonusRes.awarded;
            finalRecord = await saveScienceFoundationProgress(db, {
              ...savedBeforeBonus,
              completionBonusClaimed: true,
              completedAt: savedBeforeBonus.completedAt || nowIso,
            });
          }
        }

        const globalControl = getGlobalLiveControlFromDb(db);
        const gate = evaluateScienceFoundationGate({
          role: p.role,
          progress: finalRecord,
          mandatoryEnabled: globalControl.scienceFoundationMandatory,
          mandatoryMessageTh: globalControl.scienceFoundationMessageTh,
        });

        return res.json({
          ok: true,
          stageId,
          correctCount,
          totalQuestions,
          passMinCorrect,
        gradeLevel,
          passed: passedNow,
          questionResults,
          coinsAwarded,
          completionBonusAwarded,
          progress: finalRecord,
          gate,
        });
      } catch (err) {
        return res.status(500).json({
          error: serverErrorMessage(err, 'ตรวจและบันทึกผลด่านวิทยาศาสตร์ไม่สำเร็จ'),
        });
      }
    }
  );

  /* ==================== ADMIN OVERVIEW & OVERRIDE ==================== */

  router.get(
    '/admin/science-foundation/overview',
    requireVerifiedUser,
    requireAdmin, requirePerm('canManageLiveControl'),
    async (_req: ScienceReq, res) => {
      const rows = await listFunLabProgressRows('science');
      const progressByUid: Record<string, UserScienceFoundationProgress> = {};
      for (const row of rows) {
        progressByUid[row.uid] = normalizeScienceFoundationProgress(row.uid, row.data);
      }
      const globalControl = getGlobalLiveControlFromDb(db);
      return res.json({
        ok: true,
        mandatoryEnabled: globalControl.scienceFoundationMandatory,
        mandatoryMessageTh: globalControl.scienceFoundationMessageTh,
        progressByUid,
        serverTime: new Date().toISOString(),
      });
    }
  );

  router.post(
    '/admin/science-foundation/:targetUid/action',
    requireCsrfHeader,
    requireVerifiedUser,
    requireAdmin, requirePerm('canManageLiveControl'),
    async (req: ScienceReq, res) => {
      const actor = req.verifiedPrincipal!;
      const targetUid = sanitizeText(String(req.params.targetUid || ''), 128);
      if (!VALID_UID_REGEX.test(targetUid)) {
        return res.status(400).json({ error: 'Invalid target user ID' });
      }
      const body = (req.body ?? {}) as { action?: 'bypass' | 'unbypass' | 'reset' };
      const action = body.action;
      if (action !== 'bypass' && action !== 'unbypass' && action !== 'reset') {
        return res
          .status(400)
          .json({ error: 'Invalid action (must be bypass, unbypass, or reset)' });
      }

      const nowIso = new Date().toISOString();
      const current = await getScienceFoundationProgress(db, targetUid);
      let next: UserScienceFoundationProgress;

      if (action === 'reset') {
        next = createDefaultScienceFoundationProgress(targetUid);
      } else if (action === 'bypass') {
        next = {
          ...current,
          adminBypassed: true,
          adminBypassByUid: actor.id,
          adminBypassAt: nowIso,
        };
      } else {
        next = {
          ...current,
          adminBypassed: false,
          adminBypassByUid: '',
          adminBypassAt: '',
        };
      }

      const saved = await saveScienceFoundationProgress(db, next);

      try {
        db.prepare(
          `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, ip_address, status, detail)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?)`
        ).run(
          `aud_${crypto.randomBytes(8).toString('hex')}`,
          nowIso,
          actor.id,
          actor.role,
          'ADMIN_SCIENCE_FOUNDATION_ACTION',
          targetUid,
          String(req.ip || ''),
          `action=${action}`
        );
      } catch {
        // Non-fatal
      }

      return res.json({
        ok: true,
        action,
        progress: saved,
      });
    }
  );

  return router;
}
