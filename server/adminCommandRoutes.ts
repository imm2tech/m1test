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
import { adminListUsers as adminListTursoUsers } from './tursoAdminStore.ts';
import { adminListActiveSessions } from './tursoAuth.ts';
import { listFunLabProgressRows } from './tursoFunLabStore.ts';
import { foundationCountsForStudent, isAdminOnline } from './adminCounters.ts';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import { serverErrorMessage } from './publicError.ts';
import {
  getGlobalLiveControlFromDb,
  getUserControlFromDb,
} from './userControlRoutes.ts';

interface AdminCmdReq extends Request {
  verifiedPrincipal?: VerifiedExamPrincipal;
  authSessionId?: string;
}

export interface AdminCommandRouterOptions {
  sessionCookieName: string;
  googleTokenVerifier?: typeof verifyFirebaseGoogleIdToken;
  firebasePrincipalResolver?: typeof resolveFirebaseBearerPrincipal;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const SUBJECT_META: Array<{ key: 'math' | 'science' | 'english' | 'thai' | 'social'; labelTh: string }> = [
  { key: 'math', labelTh: 'คณิตศาสตร์' },
  { key: 'science', labelTh: 'วิทยาศาสตร์' },
  { key: 'english', labelTh: 'ภาษาอังกฤษ' },
  { key: 'thai', labelTh: 'ภาษาไทย' },
  { key: 'social', labelTh: 'สังคมศึกษา' },
];

type SubjectKey = 'math' | 'science' | 'english' | 'thai' | 'social';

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

function getClientIp(req: Request): string {
  // trust proxy = 1 (server.ts): req.ip is proxy-vouched; the first
  // X-Forwarded-For entry is client-spoofable.
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function csvSafeCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  str = str.replace(/\r\n/g, ' ').replace(/[\r\n]/g, ' ');
  // Guard against spreadsheet formula injection (=, +, -, @, tab)
  if (/^[=+\-@\t]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface ParsedExamEntry {
  subjectFilter?: string;
  accuracy?: number;
  score?: number;
  totalQuestions?: number;
  completedAt?: string;
  subjectBreakdown?: Record<string, { correct?: number; total?: number; accuracy?: number }>;
  attempts?: Array<{
    subject?: string;
    topic?: string;
    isCorrect?: boolean;
  }>;
}

async function computeCohortSnapshot(db: DatabaseSync, currentSessionId?: string) {
  const nowMs = Date.now();
  const twentyFourHoursAgoMs = nowMs - 24 * 60 * 60 * 1000;
  const threeDaysAgoMs = nowMs - 3 * 24 * 60 * 60 * 1000;
  const sevenDaysAgoIso = new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date(nowMs).toISOString();

  const globalControl = getGlobalLiveControlFromDb(db);

  type CohortUserRow = {
    id: string;
    username: string;
    email: string;
    display_name: string;
    role: string;
    status: string;
    auth_provider: string;
    grade_level: string | null;
    admin_hidden: boolean;
    created_at: string;
    last_login_at: string | null;
  };
  // Phase 3: accounts live in Turso. The legacy SQLite users table is
  // ephemeral and empty after deploy, which made the overview show 0
  // students/parents. Read the real user list from Turso, falling back to
  // the legacy table only when Turso has no users (local dev).
  let allUsers: CohortUserRow[] = [];
  try {
    const turso = await adminListTursoUsers();
    allUsers = turso.users.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      display_name: u.displayName,
      role: u.role,
      status: u.status,
      auth_provider: u.authProvider,
      grade_level: u.gradeLevel ?? null,
      admin_hidden: u.adminHidden,
      created_at: u.createdAt,
      last_login_at: u.lastLoginAt,
    }));
  } catch {
    allUsers = [];
  }
  if (allUsers.length === 0) {
    allUsers = db
      .prepare(
        `SELECT id, username, email, display_name, role, status, auth_provider, NULL AS grade_level, 0 AS admin_hidden, created_at, last_login_at
         FROM users ORDER BY created_at DESC`
      )
      .all() as unknown as CohortUserRow[];
  }

  const activeSessionRows = db
    .prepare(
      `SELECT s.id, s.user_id, s.ip_address, s.user_agent, s.created_at, s.last_seen_at, s.expires_at,
              u.username, u.display_name, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.revoked_at IS NULL AND s.expires_at > ?
       ORDER BY s.last_seen_at DESC
       LIMIT 100`
    )
    .all(nowIso) as Array<{
    id: string;
    user_id: string;
    ip_address: string | null;
    user_agent: string | null;
    created_at: string;
    last_seen_at: string;
    expires_at: string;
    username: string;
    display_name: string;
    role: string;
  }>;

  const sessionCountByUser = new Map<string, number>();
  for (const s of activeSessionRows) {
    sessionCountByUser.set(s.user_id, (sessionCountByUser.get(s.user_id) ?? 0) + 1);
  }

  const presenceRows = db
    .prepare('SELECT user_id, current_label, activity_state, last_seen_at FROM user_presence')
    .all() as Array<{
    user_id: string;
    current_label: string;
    activity_state: string;
    last_seen_at: string;
  }>;
  const presenceMap = new Map(presenceRows.map((r) => [r.user_id, r]));

  const walletRows = db
    .prepare('SELECT user_id, coins, xp, level FROM user_wallets')
    .all() as Array<{ user_id: string; coins: number; xp: number; level: number }>;
  const walletMap = new Map(walletRows.map((r) => [r.user_id, r]));

  const gameRunCountRows = db
    .prepare('SELECT user_id, COUNT(*) AS cnt FROM user_game_runs GROUP BY user_id')
    .all() as Array<{ user_id: string; cnt: number }>;
  const gameRunMap = new Map(gameRunCountRows.map((r) => [r.user_id, Number(r.cnt || 0)]));

  const linkCountRows = db
    .prepare(
      `SELECT student_id, COUNT(*) AS cnt FROM parent_student_links WHERE status = 'ACTIVE' GROUP BY student_id`
    )
    .all() as Array<{ student_id: string; cnt: number }>;
  const linkedParentMap = new Map(linkCountRows.map((r) => [r.student_id, Number(r.cnt || 0)]));

  const speedAlertRows = db
    .prepare(
      `SELECT user_id, COUNT(*) AS cnt FROM anti_speed_alerts WHERE created_at >= ? GROUP BY user_id`
    )
    .all(sevenDaysAgoIso) as Array<{ user_id: string; cnt: number }>;
  const speedAlertMap = new Map(speedAlertRows.map((r) => [r.user_id, Number(r.cnt || 0)]));
  let totalSpeedAlerts7d = 0;
  for (const r of speedAlertRows) totalSpeedAlerts7d += Number(r.cnt || 0);

  // Foundation truth is Turso funlab_progress (same rows the today
  // panel reads). Local user_*_foundation tables are ephemeral and
  // empty after deploy, which showed 0/8 for students at 24/24; they
  // remain only as a per-row fallback when Turso has no row.
  const tursoFoundationData = new Map<string, unknown>();
  try {
    for (const subject of ['math', 'english', 'science'] as const) {
      for (const row of await listFunLabProgressRows(subject)) {
        tursoFoundationData.set(`${subject}:${row.uid}`, row.data);
      }
    }
  } catch {
    // Local fallback below still applies.
  }
  const localFoundationData = new Map<string, unknown>();
  for (const [subject, table] of [
    ['math', 'user_math_foundation'],
    ['english', 'user_english_foundation'],
    ['science', 'user_science_foundation'],
  ] as const) {
    try {
      const rows = db.prepare(`SELECT uid, data_json FROM ${table}`).all() as Array<{
        uid: string;
        data_json: string;
      }>;
      for (const r of rows) {
        try {
          localFoundationData.set(`${subject}:${r.uid}`, JSON.parse(r.data_json));
        } catch {
          // ignore malformed mirror row
        }
      }
    } catch {
      // table may not exist in a fresh local DB
    }
  }
  const foundationTodayKey = getBangkokDateKey(new Date(nowMs));
  const sessionSeenByUid = new Map<string, string>();
  try {
    for (const sess of await adminListActiveSessions()) {
      const prev = sessionSeenByUid.get(sess.userId);
      if (!prev || sess.lastSeenAt > prev) sessionSeenByUid.set(sess.userId, sess.lastSeenAt);
    }
  } catch {
    // Presence heartbeat alone still drives the online count.
  }

  // Gather exam histories from student_states AND completed secure_exam_sessions
  const stateRows = db
    .prepare('SELECT owner_user_id, history_json FROM student_states')
    .all() as Array<{ owner_user_id: string; history_json: string }>;
  const stateHistoryMap = new Map<string, ParsedExamEntry[]>();
  for (const r of stateRows) {
    try {
      const parsed = JSON.parse(r.history_json);
      if (Array.isArray(parsed)) {
        stateHistoryMap.set(r.owner_user_id, parsed as ParsedExamEntry[]);
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const secureExamRows = db
    .prepare(
      `SELECT owner_user_id, subject_filter, score, total_questions, accuracy, completed_at
       FROM secure_exam_sessions
       WHERE status = 'completed'`
    )
    .all() as Array<{
    owner_user_id: string;
    subject_filter: string;
    score: number;
    total_questions: number;
    accuracy: number;
    completed_at: string | null;
  }>;
  const secureExamByUser = new Map<string, typeof secureExamRows>();
  for (const row of secureExamRows) {
    const list = secureExamByUser.get(row.owner_user_id) ?? [];
    list.push(row);
    secureExamByUser.set(row.owner_user_id, list);
  }

  // Question bank health
  const qStatsRows = db
    .prepare(
      `SELECT qc_status, COUNT(*) AS cnt FROM protected_questions WHERE active = 1 GROUP BY qc_status`
    )
    .all() as Array<{ qc_status: string; cnt: number }>;
  let questionBankApproved = 0;
  let questionBankPending = 0;
  for (const row of qStatsRows) {
    const cnt = Number(row.cnt || 0);
    // AUTO_VALIDATED questions are usable in exams (same set secureExamRoutes
    // accepts), so they count as ready, not pending. Counting only
    // APPROVED/PUBLISHED made the ready card show 0. No seeding here: this
    // overview must stay light on the 512MB instance.
    if (row.qc_status === 'APPROVED' || row.qc_status === 'PUBLISHED' || row.qc_status === 'AUTO_VALIDATED') {
      questionBankApproved += cnt;
    } else if (row.qc_status === 'REVIEW_REQUIRED' || row.qc_status === 'DRAFT') {
      questionBankPending += cnt;
    }
  }

  // Subject cohort aggregators
  const cohortSubjTotals: Record<SubjectKey, { correct: number; total: number; attempts: number; topicStats: Map<string, { correct: number; total: number }> }> = {
    math: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    science: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    english: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    thai: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
    social: { correct: 0, total: 0, attempts: 0, topicStats: new Map() },
  };
  const studentsBelow60BySubject: Record<SubjectKey, number> = {
    math: 0,
    science: 0,
    english: 0,
    thai: 0,
    social: 0,
  };

  let activeLast24h = 0;
  let onlineNow = 0;
  let pendingApprovalsCount = 0;
  let totalParents = 0;
  let totalStudents = 0;
  let mathFoundationPassedCount = 0;
  let lockedAccountsCount = 0;
  let totalCompletedExams = 0;
  let sumExamAccuracies = 0;

  for (const u of allUsers) {
    if (u.admin_hidden) continue;
    if (u.status === 'PENDING_APPROVAL') pendingApprovalsCount++;
    if (u.role === 'PARENT') totalParents++;
    const pres = presenceMap.get(u.id);
    const lastActiveStr = pres?.last_seen_at || u.last_login_at || '';
    const lastActiveMs = lastActiveStr ? Date.parse(lastActiveStr) : NaN;
    if (Number.isFinite(lastActiveMs) && lastActiveMs >= twentyFourHoursAgoMs) {
      activeLast24h++;
    }
    // Same online definition as the today panel and homework tab:
    // fresh presence OR Turso session seen within 5 minutes. Last
    // login alone never counts as online.
    if (
      isAdminOnline({
        nowMs,
        presenceSeenAt: pres?.last_seen_at,
        presenceState: pres?.activity_state,
        sessionSeenAt: sessionSeenByUid.get(u.id),
      })
    ) {
      onlineNow++;
    }
  }

  const studentSummaries = [];

  for (const u of allUsers) {
    if (u.role !== 'STUDENT') continue;
    if (!u.admin_hidden) totalStudents++;

    const pres = presenceMap.get(u.id);
    const wallet = walletMap.get(u.id);
    const control = getUserControlFromDb(db, u.id);
    const isLocked = Boolean(control.lockScope !== 'NONE' || u.status === 'SUSPENDED');
    if (isLocked && !u.admin_hidden) lockedAccountsCount++;

    const foundation = foundationCountsForStudent(
      tursoFoundationData,
      localFoundationData,
      u.id,
      foundationTodayKey
    );
    const mfGate = {
      isPassed: foundation.math.completed,
      totalPassedUnits: foundation.math.permanentUnits,
    };
    if (mfGate.isPassed && !u.admin_hidden) mathFoundationPassedCount++;

    // Per-student exam & subject accuracy calculation
    const stateHistory = stateHistoryMap.get(u.id) ?? [];
    const secExams = secureExamByUser.get(u.id) ?? [];

    const userSubj: Record<SubjectKey, { correct: number; total: number }> = {
      math: { correct: 0, total: 0 },
      science: { correct: 0, total: 0 },
      english: { correct: 0, total: 0 },
      thai: { correct: 0, total: 0 },
      social: { correct: 0, total: 0 },
    };

    let examCount = 0;
    let examAccSum = 0;

    if (stateHistory.length > 0) {
      for (const h of stateHistory) {
        examCount++;
        const acc =
          typeof h.accuracy === 'number' && Number.isFinite(h.accuracy)
            ? h.accuracy
            : typeof h.score === 'number' && typeof h.totalQuestions === 'number' && h.totalQuestions > 0
              ? (h.score / h.totalQuestions) * 100
              : 0;
        examAccSum += acc;

        if (h.subjectBreakdown && typeof h.subjectBreakdown === 'object') {
          for (const sk of Object.keys(userSubj) as SubjectKey[]) {
            const sb = h.subjectBreakdown[sk];
            if (sb && typeof sb.total === 'number' && sb.total > 0) {
              const cor = typeof sb.correct === 'number' ? sb.correct : 0;
              userSubj[sk].correct += cor;
              userSubj[sk].total += sb.total;
              if (!u.admin_hidden) { cohortSubjTotals[sk].correct += cor; cohortSubjTotals[sk].total += sb.total; cohortSubjTotals[sk].attempts += sb.total; }
            }
          }
        } else if (Array.isArray(h.attempts) && h.attempts.length > 0) {
          for (const att of h.attempts) {
            const sk = att.subject as SubjectKey;
            if (sk && userSubj[sk]) {
              userSubj[sk].total += 1;
              if (!u.admin_hidden) {
                cohortSubjTotals[sk].total += 1;
                cohortSubjTotals[sk].attempts += 1;
              }
              if (att.isCorrect) {
                userSubj[sk].correct += 1;
                if (!u.admin_hidden) cohortSubjTotals[sk].correct += 1;
              }
              if (att.topic && !u.admin_hidden) {
                const prev = cohortSubjTotals[sk].topicStats.get(att.topic) ?? { correct: 0, total: 0 };
                prev.total += 1;
                if (att.isCorrect) prev.correct += 1;
                cohortSubjTotals[sk].topicStats.set(att.topic, prev);
              }
            }
          }
        } else if (h.subjectFilter && h.subjectFilter !== 'all' && userSubj[h.subjectFilter as SubjectKey]) {
          const sk = h.subjectFilter as SubjectKey;
          const tot = typeof h.totalQuestions === 'number' && h.totalQuestions > 0 ? h.totalQuestions : 1;
          const cor = typeof h.score === 'number' ? h.score : Math.round((acc / 100) * tot);
          userSubj[sk].correct += cor;
          userSubj[sk].total += tot;
          if (!u.admin_hidden) { cohortSubjTotals[sk].correct += cor; cohortSubjTotals[sk].total += tot; cohortSubjTotals[sk].attempts += tot; }
        }
      }
    } else if (secExams.length > 0) {
      for (const se of secExams) {
        examCount++;
        const acc = Number.isFinite(se.accuracy) ? se.accuracy : 0;
        examAccSum += acc;
        if (se.subject_filter && se.subject_filter !== 'all' && userSubj[se.subject_filter as SubjectKey]) {
          const sk = se.subject_filter as SubjectKey;
          const tot = Math.max(1, Number(se.total_questions || 1));
          const cor = Math.max(0, Number(se.score || 0));
          userSubj[sk].correct += cor;
          userSubj[sk].total += tot;
          if (!u.admin_hidden) { cohortSubjTotals[sk].correct += cor; cohortSubjTotals[sk].total += tot; cohortSubjTotals[sk].attempts += tot; }
        }
      }
    }

    if (!u.admin_hidden) {
      totalCompletedExams += examCount;
      sumExamAccuracies += examAccSum;
    }

    const avgAccuracyPct = examCount > 0 ? Math.round((examAccSum / examCount) * 10) / 10 : null;
    const subjectAccuracies: Record<SubjectKey, number | null> = {
      math: null,
      science: null,
      english: null,
      thai: null,
      social: null,
    };
    for (const sk of Object.keys(userSubj) as SubjectKey[]) {
      if (userSubj[sk].total > 0) {
        const pct = Math.round((userSubj[sk].correct / userSubj[sk].total) * 1000) / 10;
        subjectAccuracies[sk] = pct;
        if (pct < 60 && !u.admin_hidden) {
          studentsBelow60BySubject[sk] += 1;
        }
      }
    }

    const lastSeenAt = pres?.last_seen_at || u.last_login_at || null;
    const lastSeenMs = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
    const speedAlerts = speedAlertMap.get(u.id) ?? 0;

    const riskFlags: Array<{ code: string; labelTh: string; severity: 'high' | 'medium' }> = [];
    if (globalControl.mathFoundationMandatory && !mfGate.isPassed) {
      riskFlags.push({
        code: 'MATH_FOUNDATION_PENDING',
        labelTh: `คณิตพื้นฐาน ${mfGate.totalPassedUnits}/8`,
        severity: mfGate.totalPassedUnits === 0 ? 'high' : 'medium',
      });
    }
    if (subjectAccuracies.math !== null && subjectAccuracies.math < 60) {
      riskFlags.push({
        code: 'LOW_MATH_SCORE',
        labelTh: `คณิตเฉลี่ย ${subjectAccuracies.math}%`,
        severity: 'high',
      });
    }
    if (examCount === 0) {
      riskFlags.push({
        code: 'NO_EXAMS_YET',
        labelTh: 'ยังไม่เคยทำข้อสอบ',
        severity: 'medium',
      });
    }
    if (!Number.isFinite(lastSeenMs) || lastSeenMs < threeDaysAgoMs) {
      riskFlags.push({
        code: 'INACTIVE_3D',
        labelTh: 'ไม่ได้เข้าเรียนเกิน 3 วัน',
        severity: 'medium',
      });
    }
    if (speedAlerts >= 3) {
      riskFlags.push({
        code: 'SPEED_GUESSING',
        labelTh: `เตือนเดาเร็ว ${speedAlerts} ครั้ง`,
        severity: 'high',
      });
    }

    if (u.status === 'PENDING_APPROVAL') {
      riskFlags.push({ code: 'PENDING_APPROVAL', labelTh: 'รออนุมัติบัญชี', severity: 'high' });
    }
    if (u.status === 'SUSPENDED') {
      riskFlags.push({ code: 'ACCOUNT_LOCKED', labelTh: 'บัญชีถูกล็อก/ระงับ', severity: 'high' });
    }

    studentSummaries.push({
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      email: u.email,
      status: u.status,
      gradeLevel: u.grade_level === 'P4' || u.grade_level === 'P5' ? u.grade_level : 'P6',
      lastLoginAt: u.last_login_at,
      lastSeenAt,
      currentLabel: pres?.current_label ?? '',
      examCount,
      avgAccuracyPct,
      mathAccuracyPct: subjectAccuracies.math,
      subjectAccuracies,
      mathFoundationPassedUnits: foundation.math.permanentUnits,
      mathFoundationCompleted: foundation.math.completed,
      mathFoundationBypassed: foundation.math.bypassed,
      englishFoundationPassedUnits: foundation.english.permanentUnits,
      englishFoundationCompleted: foundation.english.completed,
      englishFoundationBypassed: foundation.english.bypassed,
      scienceFoundationPassedUnits: foundation.science.permanentUnits,
      scienceFoundationCompleted: foundation.science.completed,
      scienceFoundationBypassed: foundation.science.bypassed,
      foundationPermanentUnits:
        foundation.math.permanentUnits +
        foundation.english.permanentUnits +
        foundation.science.permanentUnits,
      foundationTodayUnits:
        foundation.math.todayUnits + foundation.english.todayUnits + foundation.science.todayUnits,
      allFoundationsPassed:
        foundation.math.completed && foundation.english.completed && foundation.science.completed,
      gameRunsCount: gameRunMap.get(u.id) ?? 0,
      coins: Number(wallet?.coins ?? 0),
      level: Number(wallet?.level ?? 1),
      activeSessionCount: sessionCountByUser.get(u.id) ?? 0,
      linkedParentCount: linkedParentMap.get(u.id) ?? 0,
      isLocked,
      speedAlerts7d: speedAlerts,
      adminHidden: u.admin_hidden,
      riskFlags,
    });
  }

  // Sort students: high-severity risk flags first, then risk count, then lowest math accuracy
  studentSummaries.sort((a, b) => {
    const aHigh = a.riskFlags.filter((f) => f.severity === 'high').length;
    const bHigh = b.riskFlags.filter((f) => f.severity === 'high').length;
    if (bHigh !== aHigh) return bHigh - aHigh;
    if (b.riskFlags.length !== a.riskFlags.length) return b.riskFlags.length - a.riskFlags.length;
    return (a.mathAccuracyPct ?? 999) - (b.mathAccuracyPct ?? 999);
  });

  const subjectSummary = SUBJECT_META.map((meta) => {
    const agg = cohortSubjTotals[meta.key];
    const avgAccuracyPct = agg.total > 0 ? Math.round((agg.correct / agg.total) * 1000) / 10 : null;
    let weakestTopic: string | null = null;
    let lowestTopicPct = 101;
    for (const [topic, stat] of agg.topicStats.entries()) {
      if (stat.total >= 2) {
        const pct = (stat.correct / stat.total) * 100;
        if (pct < lowestTopicPct) {
          lowestTopicPct = pct;
          weakestTopic = topic;
        }
      }
    }
    return {
      subjectKey: meta.key,
      labelTh: meta.labelTh,
      totalAttempts: agg.attempts,
      avgAccuracyPct,
      studentsBelow60: studentsBelow60BySubject[meta.key],
      weakestTopic,
    };
  });

  const hiddenUserIds = new Set(allUsers.filter((u) => u.admin_hidden).map((u) => u.id));
  const activeSessions = activeSessionRows.filter((s) => !hiddenUserIds.has(s.user_id)).slice(0, 50).map((s) => ({
    id: s.id,
    userId: s.user_id,
    username: s.username,
    displayName: s.display_name,
    role: s.role,
    ipAddress: s.ip_address || '-',
    userAgent: (s.user_agent || '-').slice(0, 120),
    createdAt: s.created_at,
    lastSeenAt: s.last_seen_at,
    expiresAt: s.expires_at,
    isCurrentSession: Boolean(currentSessionId && s.id === currentSessionId),
  }));

  return {
    generatedAt: nowIso,
    kpis: {
      totalUsers: allUsers.filter((u) => !u.admin_hidden).length,
      totalStudents,
      totalParents,
      activeLast24h,
      onlineNow,
      activeSessionsCount: activeSessionRows.filter((s) => !hiddenUserIds.has(s.user_id)).length,
      pendingApprovalsCount,
      avgExamAccuracyPct:
        totalCompletedExams > 0
          ? Math.round((sumExamAccuracies / totalCompletedExams) * 10) / 10
          : null,
      totalCompletedExams,
      mathFoundationMandatory: globalControl.mathFoundationMandatory,
      mathFoundationPassedCount,
      mathFoundationTotalStudents: totalStudents,
      lockedAccountsCount,
      questionBankApproved,
      questionBankPending,
      speedAlerts7d: totalSpeedAlerts7d,
    },
    subjectSummary,
    students: studentSummaries.filter((s) => !s.adminHidden),
    hiddenStudents: studentSummaries.filter((s) => s.adminHidden),
    hiddenCount: allUsers.filter((u) => u.admin_hidden).length,
    pendingUsers: allUsers
      .filter((u) => u.status === 'PENDING_APPROVAL' && !u.admin_hidden)
      .map((u) => ({
        id: u.id,
        username: u.username,
        email: u.email,
        displayName: u.display_name,
        role: u.role,
        status: u.status,
        authProvider: u.auth_provider,
        emailVerified: false,
        parentalConsentAccepted: false,
        parentalConsentAt: null,
        gradeLevel: u.grade_level === 'P4' || u.grade_level === 'P5' ? u.grade_level : 'P6',
        createdAt: u.created_at,
        updatedAt: u.created_at,
        lastLoginAt: u.last_login_at,
      })),
    activeSessions: activeSessions.filter((s) => !hiddenUserIds.has(s.userId)),
  };
}

export function createAdminCommandRouter(
  db: DatabaseSync,
  options: AdminCommandRouterOptions
): Router {
  const router = express.Router();
  const requirePerm = (key: SecondaryAdminPermissionKey) =>
    requireSecondaryPermission(db, key, (req: AdminCmdReq) => req.verifiedPrincipal);
  const verifyGoogleToken = options.googleTokenVerifier ?? verifyFirebaseGoogleIdToken;
  const resolveFbPrincipal = options.firebasePrincipalResolver ?? resolveFirebaseBearerPrincipal;

  const logAudit = (params: {
    actorUserId?: string | null;
    actorRole?: string | null;
    eventType: string;
    targetId?: string | null;
    status: 'SUCCESS' | 'FAILURE' | 'BLOCKED';
    ipAddress?: string;
    detail: string;
  }) => {
    try {
      db.prepare(
        `INSERT INTO audit_logs (id, timestamp, actor_user_id, actor_role, event_type, target_id, status, ip_address, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `aud_${crypto.randomUUID()}`,
        new Date().toISOString(),
        params.actorUserId ?? null,
        params.actorRole ?? null,
        params.eventType,
        params.targetId ?? null,
        params.status,
        params.ipAddress ?? 'unknown',
        params.detail.slice(0, 400)
      );
    } catch {
      // ignore audit failure
    }
  };

  // Same-origin / CSRF guard on mutating routes
  const requireCsrfHeader = (req: Request, res: Response, next: NextFunction) => {
    const xrw = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const host = (req.headers['x-forwarded-host'] || req.headers.host || '') as string;
    if (typeof xrw === 'string' && xrw.trim().length > 0) {
      return next();
    }
    if (typeof origin === 'string' && host) {
      try {
        const originHost = new URL(origin).host;
        if (originHost === host) return next();
      } catch {
        // invalid origin
      }
    }
    return res.status(403).json({ error: 'ไม่ผ่านการตรวจสอบความปลอดภัยคำขอ (CSRF protection)' });
  };

  const requireVerifiedAdmin = async (req: AdminCmdReq, res: Response, next: NextFunction) => {
    // 0) Signed Turso session token from cookie or Bearer (same token).
    // After reload only the HttpOnly cookie remains; resolving it
    // against the local SQLite sessions table always missed after
    // deploy and locked the admin out of these routes.
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[options.sessionCookieName] || '';
    const authHeaderEarly = req.headers.authorization;
    const bearerToken =
      typeof authHeaderEarly === 'string' && authHeaderEarly.startsWith('Bearer ')
        ? authHeaderEarly.slice(7).trim()
        : '';
    const signedToken = [bearerToken, cookieToken].find(
      (t) => t && t.split('.').length === 3
    );
    if (signedToken) {
      try {
        const principal = await resolveFbPrincipal(signedToken, {
          tokenVerifier: verifyGoogleToken,
        });
        if (principal && principal.status === 'ACTIVE') {
          if (principal.role !== 'ADMIN' && principal.role !== 'SUPER_ADMIN') {
            return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) เท่านั้น' });
          }
          req.verifiedPrincipal = principal;
          return next();
        }
      } catch {
        // fall through to legacy local session / Bearer handling below
      }
    }
    // 1) Try legacy SQLite session cookie
    const rawSid = cookieToken;
    if (rawSid && rawSid.length >= 16 && rawSid.split('.').length !== 3) {
      const tokenHash = sha256Hex(rawSid);
      const sess = db
        .prepare(
          `SELECT s.id AS session_id, s.expires_at, s.revoked_at, u.*
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ?`
        )
        .get(tokenHash) as (DbUserRow & { session_id: string; expires_at: string; revoked_at: string | null }) | undefined;

      if (sess && !sess.revoked_at && sess.expires_at > new Date().toISOString() && sess.status === 'ACTIVE') {
        if (sess.role !== 'ADMIN' && sess.role !== 'SUPER_ADMIN') {
          return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) เท่านั้น' });
        }
        req.authSessionId = sess.session_id;
        req.verifiedPrincipal = {
          id: sess.id,
          email: sess.email,
          displayName: sess.display_name,
          role: sess.role,
          status: sess.status,
          authSource: 'sqlite_session',
        };
        return next();
      }
    }

    // 2) Try Firebase Bearer token
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.slice(7).trim();
      if (idToken) {
        try {
          const principal = await resolveFbPrincipal(idToken, {
            tokenVerifier: verifyGoogleToken,
          });
          if (principal && principal.status === 'ACTIVE') {
            if (principal.role !== 'ADMIN' && principal.role !== 'SUPER_ADMIN') {
              return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ (ADMIN / SUPER_ADMIN) เท่านั้น' });
            }
            req.verifiedPrincipal = principal;
            return next();
          }
        } catch {
          // fall through to 401
        }
      }
    }

    return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบผู้ดูแลก่อนดำเนินการ' });
  };

  // GET /api/admin/command/overview
  router.get('/admin/command/overview', requireVerifiedAdmin, requirePerm('canManageUsers'), async (req: AdminCmdReq, res: Response) => {
    try {
      const snapshot = await computeCohortSnapshot(db, req.authSessionId);
      return res.json(snapshot);
    } catch (err) {
      return res.status(500).json({
        error: serverErrorMessage(err, 'ไม่สามารถโหลดภาพรวมผู้ดูแลระบบได้'),
      });
    }
  });

  // POST /api/admin/command/grant-coins
  router.post(
    '/admin/command/grant-coins',
    requireCsrfHeader,
    requireVerifiedAdmin, requirePerm('canManageGovernance'),
    (req: AdminCmdReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as {
        targetMode?: string;
        targetUserId?: string;
        targetDisplayName?: string;
        recipients?: Array<{ id?: unknown; displayName?: unknown }>;
        coins?: unknown;
        reason?: unknown;
      };

      const targetMode = body.targetMode;
      if (
        targetMode !== 'single' &&
        targetMode !== 'all_students' &&
        targetMode !== 'math_foundation_passed'
      ) {
        return res.status(400).json({ error: 'รูปแบบผู้รับเหรียญไม่ถูกต้อง' });
      }

      const coinsNum = Math.round(Number(body.coins));
      if (!Number.isFinite(coinsNum) || coinsNum < 1 || coinsNum > 2000) {
        return res.status(400).json({ error: 'จำนวนเหรียญรางวัลต้องอยู่ระหว่าง 1 ถึง 2,000 เหรียญ' });
      }

      const reason = sanitizeText(typeof body.reason === 'string' ? body.reason : '', 180).trim();
      if (reason.length < 2) {
        return res.status(400).json({ error: 'กรุณาระบุเหตุผลการมอบเหรียญรางวัลอย่างน้อย 2 ตัวอักษร' });
      }

      const sanitizedExtraRecipients: Array<{ id: string; display_name: string }> = Array.isArray(
        body.recipients
      )
        ? body.recipients
            .filter(
              (r): r is { id: string; displayName?: unknown } =>
                Boolean(r) && typeof r.id === 'string' && VALID_ID_REGEX.test(r.id.trim())
            )
            .slice(0, 200)
            .map((r) => ({
              id: r.id.trim(),
              display_name:
                sanitizeText(typeof r.displayName === 'string' ? r.displayName : '', 80).trim() ||
                r.id.trim(),
            }))
        : [];

      let targetUsers: Array<{ id: string; display_name: string }> = [];
      if (targetMode === 'single') {
        const uid = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
        if (!VALID_ID_REGEX.test(uid)) {
          return res.status(400).json({ error: 'รหัสผู้รับไม่ถูกต้อง' });
        }
        const row = db
          .prepare(`SELECT id, display_name, role, status FROM users WHERE id = ?`)
          .get(uid) as { id: string; display_name: string; role: string; status: string } | undefined;
        if (row) {
          targetUsers = [{ id: row.id, display_name: row.display_name }];
        } else {
          const fallbackName =
            sanitizeText(
              typeof body.targetDisplayName === 'string' ? body.targetDisplayName : '',
              80
            ).trim() ||
            sanitizedExtraRecipients.find((r) => r.id === uid)?.display_name ||
            uid;
          targetUsers = [{ id: uid, display_name: fallbackName }];
        }
      } else if (targetMode === 'all_students') {
        const sqliteUsers = db
          .prepare(`SELECT id, display_name FROM users WHERE role = 'STUDENT' AND status = 'ACTIVE'`)
          .all() as Array<{ id: string; display_name: string }>;
        const merged = new Map<string, { id: string; display_name: string }>();
        for (const u of sqliteUsers) merged.set(u.id, u);
        for (const u of sanitizedExtraRecipients) {
          if (!merged.has(u.id)) merged.set(u.id, u);
        }
        targetUsers = Array.from(merged.values());
      } else {
        const sqliteUsers = db
          .prepare(
            `SELECT u.id, u.display_name
             FROM users u
             JOIN user_math_foundation mf ON mf.uid = u.id
             WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE' AND (mf.completed = 1 OR mf.admin_bypassed = 1)`
          )
          .all() as Array<{ id: string; display_name: string }>;
        const merged = new Map<string, { id: string; display_name: string }>();
        for (const u of sqliteUsers) merged.set(u.id, u);
        for (const u of sanitizedExtraRecipients) {
          if (!merged.has(u.id)) merged.set(u.id, u);
        }
        targetUsers = Array.from(merged.values());
      }

      if (targetUsers.length === 0) {
        return res.status(400).json({ error: 'ไม่พบนักเรียนที่เข้าเงื่อนไขในกลุ่มที่เลือก' });
      }

      const nowIso = new Date().toISOString();
      const xpBonus = Math.round(coinsNum * 0.5);

      try {
        db.exec('BEGIN IMMEDIATE');
        for (const student of targetUsers) {
          const existingWallet = db
            .prepare('SELECT coins, xp, level FROM user_wallets WHERE user_id = ?')
            .get(student.id) as { coins: number; xp: number; level: number } | undefined;

          const nextCoins = Number(existingWallet?.coins ?? 0) + coinsNum;
          const nextXp = Number(existingWallet?.xp ?? 0) + xpBonus;
          const nextLevel = Math.max(1, Math.floor(nextXp / 250) + 1);

          if (existingWallet) {
            db.prepare(
              `UPDATE user_wallets SET coins = ?, xp = ?, level = ?, updated_at = ? WHERE user_id = ?`
            ).run(nextCoins, nextXp, nextLevel, nowIso, student.id);
          } else {
            db.prepare(
              `INSERT INTO user_wallets (user_id, coins, xp, level, updated_at) VALUES (?, ?, ?, ?, ?)`
            ).run(student.id, nextCoins, nextXp, nextLevel, nowIso);
          }

          db.prepare(
            `INSERT INTO user_coin_ledger
              (id, user_id, display_name, direction, source_type, source_label, delta_coins, delta_xp, balance_after, detail, breakdown_json, related_run_id, created_at)
             VALUES (?, ?, ?, 'EARN', 'system_reward', ?, ?, ?, ?, ?, ?, NULL, ?)`
          ).run(
            `cl_${crypto.randomUUID()}`,
            student.id,
            student.display_name,
            'รางวัลพิเศษจากผู้ดูแลระบบ',
            coinsNum,
            xpBonus,
            nextCoins,
            `${reason} (โดย ${admin.displayName})`,
            JSON.stringify([{ label: reason, coins: coinsNum }]),
            nowIso
          );
        }
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: serverErrorMessage(err, 'มอบเหรียญรางวัลไม่สำเร็จ'),
        });
      }

      logAudit({
        actorUserId: admin.id,
        actorRole: admin.role,
        eventType: 'ADMIN_GRANT_COINS',
        targetId: targetMode === 'single' ? targetUsers[0].id : targetMode,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Granted +${coinsNum} coins to ${targetUsers.length} user(s) [${targetMode}]: ${reason}`,
      });

      return res.json({
        ok: true,
        recipientsCount: targetUsers.length,
        coinsEach: coinsNum,
        totalCoinsGranted: coinsNum * targetUsers.length,
        recipients: targetUsers.map((u) => ({ id: u.id, displayName: u.display_name })),
      });
    }
  );

  // POST /api/admin/command/batch-approve
  router.post(
    '/admin/command/batch-approve',
    requireCsrfHeader,
    requireVerifiedAdmin, requirePerm('canManageUsers'),
    (req: AdminCmdReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { userIds?: unknown };

      let pendingRows: Array<{ id: string; username: string; role: string }>;
      if (Array.isArray(body.userIds) && body.userIds.length > 0) {
        const cleanIds = body.userIds
          .filter((x): x is string => typeof x === 'string' && VALID_ID_REGEX.test(x.trim()))
          .map((x) => x.trim())
          .slice(0, 100);
        if (cleanIds.length === 0) {
          return res.status(400).json({ error: 'รายชื่อบัญชีที่เลือกไม่ถูกต้อง' });
        }
        const placeholders = cleanIds.map(() => '?').join(',');
        pendingRows = db
          .prepare(
            `SELECT id, username, role FROM users WHERE status = 'PENDING_APPROVAL' AND id IN (${placeholders})`
          )
          .all(...cleanIds) as Array<{ id: string; username: string; role: string }>;
      } else {
        pendingRows = db
          .prepare(`SELECT id, username, role FROM users WHERE status = 'PENDING_APPROVAL'`)
          .all() as Array<{ id: string; username: string; role: string }>;
      }

      // Non-SUPER_ADMIN cannot approve ADMIN / SUPER_ADMIN accounts
      const allowedRows = pendingRows.filter(
        (r) => admin.role === 'SUPER_ADMIN' || (r.role !== 'ADMIN' && r.role !== 'SUPER_ADMIN')
      );

      if (allowedRows.length === 0) {
        return res.json({ ok: true, approvedCount: 0, approvedUserIds: [] });
      }

      const nowIso = new Date().toISOString();
      try {
        db.exec('BEGIN IMMEDIATE');
        const upd = db.prepare(
          `UPDATE users SET status = 'ACTIVE', email_verified = 1, updated_at = ? WHERE id = ?`
        );
        for (const r of allowedRows) {
          upd.run(nowIso, r.id);
        }
        db.exec('COMMIT');
      } catch (err) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
        return res.status(500).json({
          error: serverErrorMessage(err, 'อนุมัติบัญชีแบบกลุ่มไม่สำเร็จ'),
        });
      }

      logAudit({
        actorUserId: admin.id,
        actorRole: admin.role,
        eventType: 'ADMIN_BATCH_APPROVE_USERS',
        targetId: `${allowedRows.length}_users`,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `Batch approved ${allowedRows.length} pending accounts: ${allowedRows.map((r) => r.username).join(', ')}`,
      });

      return res.json({
        ok: true,
        approvedCount: allowedRows.length,
        approvedUserIds: allowedRows.map((r) => r.id),
      });
    }
  );

  // POST /api/admin/command/parent-link (Direct Admin linking between Parent and Student)
  router.post(
    '/admin/command/parent-link',
    requireCsrfHeader,
    requireVerifiedAdmin, requirePerm('canManageUsers'),
    (req: AdminCmdReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { parentId?: unknown; studentId?: unknown };
      const parentId = typeof body.parentId === 'string' ? body.parentId.trim() : '';
      const studentId = typeof body.studentId === 'string' ? body.studentId.trim() : '';

      if (!VALID_ID_REGEX.test(parentId) || !VALID_ID_REGEX.test(studentId)) {
        return res.status(400).json({ error: 'กรุณาเลือกบัญชีผู้ปกครองและบัญชีนักเรียนให้ครบถ้วน' });
      }
      if (parentId === studentId) {
        return res.status(400).json({ error: 'ไม่สามารถเชื่อมบัญชีเดียวกันได้' });
      }

      const parentRow = db
        .prepare('SELECT id, display_name, email, role FROM users WHERE id = ?')
        .get(parentId) as { id: string; display_name: string; email: string; role: string } | undefined;
      if (!parentRow || parentRow.role !== 'PARENT') {
        return res.status(400).json({ error: 'บัญชีต้นทางต้องมีบทบาทเป็น PARENT เท่านั้น' });
      }

      const studentRow = db
        .prepare('SELECT id, display_name, username, role FROM users WHERE id = ?')
        .get(studentId) as { id: string; display_name: string; username: string; role: string } | undefined;
      if (!studentRow || studentRow.role !== 'STUDENT') {
        return res.status(400).json({ error: 'บัญชีปลายทางต้องมีบทบาทเป็น STUDENT เท่านั้น' });
      }

      const nowIso = new Date().toISOString();
      const existing = db
        .prepare('SELECT id, status FROM parent_student_links WHERE parent_id = ? AND student_id = ?')
        .get(parentId, studentId) as { id: string; status: string } | undefined;

      let linkId: string;
      let reactivated = false;

      if (existing) {
        linkId = existing.id;
        if (existing.status === 'ACTIVE') {
          return res.status(409).json({
            error: `ผู้ปกครอง ${parentRow.display_name} เชื่อมต่อกับ ${studentRow.display_name} อยู่แล้ว`,
          });
        }
        reactivated = true;
        db.prepare(
          `UPDATE parent_student_links
           SET status = 'ACTIVE', linked_at = ?, revoked_at = NULL, revoked_by_user_id = NULL
           WHERE id = ?`
        ).run(nowIso, linkId);
      } else {
        linkId = `lnk_${crypto.randomUUID()}`;
        db.prepare(
          `INSERT INTO parent_student_links (id, parent_id, student_id, status, linked_at)
           VALUES (?, ?, ?, 'ACTIVE', ?)`
        ).run(linkId, parentId, studentId, nowIso);
      }

      logAudit({
        actorUserId: admin.id,
        actorRole: admin.role,
        eventType: 'ADMIN_DIRECT_PARENT_LINK',
        targetId: linkId,
        status: 'SUCCESS',
        ipAddress: getClientIp(req),
        detail: `${reactivated ? 'Reactivated' : 'Created'} parent link: ${parentRow.display_name} -> ${studentRow.display_name} (@${studentRow.username})`,
      });

      return res.json({
        ok: true,
        linkId,
        parentName: parentRow.display_name,
        studentName: studentRow.display_name,
        reactivated,
      });
    }
  );

  // POST /api/admin/command/revoke-session (Force sign-out specific session or all sessions of a user)
  router.post(
    '/admin/command/revoke-session',
    requireCsrfHeader,
    requireVerifiedAdmin, requirePerm('canManageUsers'),
    (req: AdminCmdReq, res: Response) => {
      const admin = req.verifiedPrincipal!;
      const body = (req.body ?? {}) as { sessionId?: unknown; targetUserId?: unknown };
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
      const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';

      if (!sessionId && !targetUserId) {
        return res.status(400).json({ error: 'กรุณาระบุ sessionId หรือ targetUserId' });
      }

      const nowIso = new Date().toISOString();
      let revokedCount = 0;

      if (sessionId) {
        if (!VALID_ID_REGEX.test(sessionId)) {
          return res.status(400).json({ error: 'รหัสเซสชันไม่ถูกต้อง' });
        }
        if (req.authSessionId && sessionId === req.authSessionId) {
          return res.status(400).json({ error: 'ไม่สามารถตัดเซสชันปัจจุบันที่คุณกำลังใช้งานอยู่ได้' });
        }
        const sessRow = db
          .prepare(
            `SELECT s.id, s.user_id, u.role, u.username
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.id = ? AND s.revoked_at IS NULL`
          )
          .get(sessionId) as { id: string; user_id: string; role: string; username: string } | undefined;
        if (!sessRow) {
          return res.status(404).json({ error: 'ไม่พบเซสชันที่กำลังใช้งานอยู่' });
        }
        if (admin.role !== 'SUPER_ADMIN' && (sessRow.role === 'ADMIN' || sessRow.role === 'SUPER_ADMIN')) {
          return res.status(403).json({ error: 'เฉพาะ SUPER_ADMIN เท่านั้นที่ตัดเซสชันผู้ดูแลอื่นได้' });
        }
        const r = db
          .prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
          .run(nowIso, sessionId);
        revokedCount = Number(r.changes || 0);
        logAudit({
          actorUserId: admin.id,
          actorRole: admin.role,
          eventType: 'ADMIN_REVOKE_SESSION',
          targetId: sessRow.user_id,
          status: 'SUCCESS',
          ipAddress: getClientIp(req),
          detail: `Revoked session ${sessionId} for @${sessRow.username}`,
        });
      } else {
        if (!VALID_ID_REGEX.test(targetUserId)) {
          return res.status(400).json({ error: 'รหัสผู้ใช้ไม่ถูกต้อง' });
        }
        if (targetUserId === admin.id) {
          return res.status(400).json({ error: 'ไม่สามารถบังคับออกจากระบบบัญชีของตนเองได้' });
        }
        const uRow = db
          .prepare('SELECT id, username, role FROM users WHERE id = ?')
          .get(targetUserId) as { id: string; username: string; role: string } | undefined;
        if (!uRow) {
          return res.status(404).json({ error: 'ไม่พบบัญชีผู้ใช้' });
        }
        if (admin.role !== 'SUPER_ADMIN' && (uRow.role === 'ADMIN' || uRow.role === 'SUPER_ADMIN')) {
          return res.status(403).json({ error: 'เฉพาะ SUPER_ADMIN เท่านั้นที่บังคับออกจากระบบผู้ดูแลอื่นได้' });
        }
        const r = db
          .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
          .run(nowIso, targetUserId);
        revokedCount = Number(r.changes || 0);
        logAudit({
          actorUserId: admin.id,
          actorRole: admin.role,
          eventType: 'ADMIN_FORCE_LOGOUT_USER',
          targetId: targetUserId,
          status: 'SUCCESS',
          ipAddress: getClientIp(req),
          detail: `Forced sign-out (${revokedCount} session(s)) for @${uRow.username}`,
        });
      }

      return res.json({ ok: true, revokedCount });
    }
  );

  // GET /api/admin/command/export-csv
  router.get('/admin/command/export-csv', requireVerifiedAdmin, requirePerm('canManageUsers'), async (req: AdminCmdReq, res: Response) => {
    try {
      const snapshot = await computeCohortSnapshot(db, req.authSessionId);
      const headers = [
        'ชื่อแสดงผล',
        'ชื่อผู้ใช้',
        'อีเมล',
        'สถานะบัญชี',
        'คณิตพื้นฐาน (ผ่าน/8)',
        'สถานะปลดล็อกคณิต',
        'จำนวนครั้งสอบ',
        'คะแนนเฉลี่ยรวม (%)',
        'คณิตศาสตร์ (%)',
        'วิทยาศาสตร์ (%)',
        'ภาษาอังกฤษ (%)',
        'ภาษาไทย (%)',
        'สังคมศึกษา (%)',
        'จำนวนเกมที่เล่น',
        'เหรียญคงเหลือ',
        'ผู้ปกครองที่เชื่อม',
        'แจ้งเตือนเดาเร็ว (7วัน)',
        'หมายเหตุต้องดูแล',
        'ใช้งานล่าสุด',
      ];

      const lines = [headers.map(csvSafeCell).join(',')];
      for (const s of snapshot.students) {
        const row = [
          s.displayName,
          s.username,
          s.email,
          s.isLocked ? 'LOCKED/SUSPENDED' : s.status,
          `${s.mathFoundationPassedUnits}/8`,
          s.mathFoundationCompleted
            ? s.mathFoundationBypassed
              ? 'ผ่าน (แอดมินอนุญาตพิเศษ)'
              : 'ผ่านครบแล้ว'
            : 'ยังไม่ผ่าน',
          s.examCount,
          s.avgAccuracyPct ?? '-',
          s.subjectAccuracies.math ?? '-',
          s.subjectAccuracies.science ?? '-',
          s.subjectAccuracies.english ?? '-',
          s.subjectAccuracies.thai ?? '-',
          s.subjectAccuracies.social ?? '-',
          s.gameRunsCount,
          s.coins,
          s.linkedParentCount,
          s.speedAlerts7d,
          s.riskFlags.map((f) => f.labelTh).join(' / ') || 'ปกติ',
          s.lastSeenAt || '-',
        ];
        lines.push(row.map(csvSafeCell).join(','));
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="smart-m1-cohort-report-${dateTag}.csv"`
      );
      return res.send('\uFEFF' + lines.join('\r\n'));
    } catch (err) {
      return res.status(500).json({
        error: serverErrorMessage(err, 'ไม่สามารถส่งออกรายงาน CSV ได้'),
      });
    }
  });

  return router;
}
