/**
 * Admin "วันนี้" dashboard: per-student snapshot of today (Bangkok date) —
 * Daily Pretest pass state, Fun Lab foundation progress today vs permanent
 * unlock, live presence, curfew, today's sets/cancellations/study time.
 * Read-only aggregation over existing tables; no new storage, no polling
 * of its own (the Admin panel refreshes on the existing 60s cycle).
 */
import type { DatabaseSync } from 'node:sqlite';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
import { adminListUsers as adminListTursoUsers } from './tursoAdminStore.ts';
import { adminListActiveSessions } from './tursoAuth.ts';
import { listFunLabProgressRows } from './tursoFunLabStore.ts';
import { getCurfewStatus } from './curfewService.ts';
import {
  normalizeMathFoundationProgress,
  evaluateMathFoundationGate,
} from '../src/lib/mathFunLabTypes.ts';
import {
  normalizeEnglishFoundationProgress,
  evaluateEnglishFoundationGate,
} from '../src/lib/englishFunLabTypes.ts';
import {
  normalizeScienceFoundationProgress,
  evaluateScienceFoundationGate,
} from '../src/lib/scienceFunLabTypes.ts';

export interface TodayFoundationSubject {
  subject: 'math' | 'science' | 'english';
  labelTh: string;
  todayUnits: number;
  permanentUnits: number;
  totalUnits: number;
  unlocked: boolean;
}

export interface TodayStudentRow {
  uid: string;
  displayName: string;
  username: string;
  daily: {
    state: 'passed' | 'attempted' | 'in_progress' | 'not_started';
    score: number | null;
    totalQuestions: number | null;
    passedAt: string | null;
    attemptsToday: number;
    streak: number;
  };
  foundation: TodayFoundationSubject[];
  foundationTodayTotal: number;
  foundationPermanentTotal: number;
  foundationTodayMax: number;
  presence: {
    state: 'ONLINE' | 'PAUSED' | 'OFFLINE';
    currentLabel: string;
    lastSeenAt: string | null;
    lastActivityTitle: string | null;
    lastActivityAt: string | null;
  };
  curfew: {
    startTime: string;
    endTime: string;
    exempt: boolean;
    unlockedTonight: boolean;
    disabled: boolean;
    activeNow: boolean;
  };
  activity: {
    setsCompletedToday: number;
    setsInProgress: number;
    latestScore: number | null;
    latestTotal: number | null;
    latestMode: string | null;
    latestTitle: string | null;
    latestAt: string | null;
    cancelledToday: Array<{
      title: string;
      reasonTh: string;
      at: string;
      kind: 'integrity' | 'superseded';
    }>;
    studySecToday: number;
  };
}

export interface AdminTodayDashboard {
  dateKey: string;
  generatedAt: string;
  summary: {
    studentsTotal: number;
    dailyPassed: number;
    dailyNotPassed: number;
    foundationCompleteToday: number;
    foundationCompletePermanent: number;
    onlineNow: number;
  };
  students: TodayStudentRow[];
  hiddenStudents: TodayStudentRow[];
  hiddenCount: number;
}

function tableExists(db: DatabaseSync, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
    .get(name);
  return Boolean(row);
}

function safeJson(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Bangkok day bounds as UTC ISO strings (Bangkok = UTC+7, no DST). */
export function bangkokDayBoundsIso(dateKey: string): { startIso: string; endIso: string } {
  const start = new Date(`${dateKey}T00:00:00.000+07:00`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

const FOUNDATION_SOURCES = [
  {
    subject: 'math' as const,
    labelTh: 'คณิตสนุก',
    table: 'user_math_foundation',
    normalize: normalizeMathFoundationProgress,
    evaluate: evaluateMathFoundationGate,
  },
  {
    subject: 'science' as const,
    labelTh: 'วิทย์สนุก',
    table: 'user_science_foundation',
    normalize: normalizeScienceFoundationProgress,
    evaluate: evaluateScienceFoundationGate,
  },
  {
    subject: 'english' as const,
    labelTh: 'อังกฤษสนุก',
    table: 'user_english_foundation',
    normalize: normalizeEnglishFoundationProgress,
    evaluate: evaluateEnglishFoundationGate,
  },
];

export interface TodayStudentSource {
  id: string;
  username: string;
  display_name: string;
  adminHidden?: boolean;
}

export interface TodayDashboardSource {
  /** Student roster; when omitted the legacy local users table is used. */
  students?: TodayStudentSource[];
  /** Latest Turso auth-session last_seen_at per user id (ISO string). */
  sessionLastSeenByUid?: Map<string, string>;
  /** Authoritative Turso funlab_progress data, keyed `${subject}:${uid}`. */
  foundationDataBySubjectUid?: Map<string, unknown>;
}

export function buildAdminTodayDashboard(
  db: DatabaseSync,
  now: Date = new Date(),
  source: TodayDashboardSource = {}
): AdminTodayDashboard {
  const dateKey = getBangkokDateKey(now);
  const { startIso, endIso } = bangkokDayBoundsIso(dateKey);

  // Accounts live in Turso (Phase 3); the legacy local users table is
  // ephemeral and empty after a deploy, which made this panel show
  // 0 students while the cohort panel below it (Turso roster) showed
  // every student. The live route passes the Turso roster in; the
  // local table remains only as a local-dev fallback. No status
  // filter: the cohort panel counts every STUDENT account (locked /
  // suspended included), so both panels must count the same roster.
  const students =
    source.students ??
    (db
      .prepare(
        `SELECT id, username, display_name FROM users
         WHERE role = 'STUDENT'
         ORDER BY display_name ASC`
      )
      .all() as TodayStudentSource[]);

  const hiddenUidSet = new Set(students.filter((s) => s.adminHidden).map((s) => s.id));

  // Daily Pretest rows for today (bangkok_date is authoritative).
  const dailyRows = tableExists(db, 'daily_pretest_passes')
    ? (db
        .prepare(
          `SELECT student_user_id, score, total_questions, passed, created_at
           FROM daily_pretest_passes WHERE bangkok_date = ?
           ORDER BY created_at ASC`
        )
        .all(dateKey) as Array<Record<string, unknown>>)
    : [];
  const dailyByUid = new Map<string, Array<Record<string, unknown>>>();
  for (const r of dailyRows) {
    const uid = String(r.student_user_id);
    if (!dailyByUid.has(uid)) dailyByUid.set(uid, []);
    dailyByUid.get(uid)!.push(r);
  }

  // Streak from student state (client-maintained currentStreak).
  const streakByUid = new Map<string, number>();
  if (tableExists(db, 'student_states')) {
    const rows = db
      .prepare('SELECT owner_user_id, daily_pretest_json FROM student_states')
      .all() as Array<Record<string, unknown>>;
    for (const r of rows) {
      const parsed = safeJson(r.daily_pretest_json);
      const streak = Number(parsed.currentStreak);
      if (Number.isFinite(streak) && streak > 0) {
        streakByUid.set(String(r.owner_user_id), Math.floor(streak));
      }
    }
  }

  // Foundation progress per subject.
  const foundationByUid = new Map<string, TodayFoundationSubject[]>();
  for (const src of FOUNDATION_SOURCES) {
    const rows = tableExists(db, src.table)
      ? (db.prepare(`SELECT uid, data_json FROM ${src.table}`).all() as Array<
          Record<string, unknown>
        >)
      : [];
    const byUid = new Map(rows.map((r) => [String(r.uid), r.data_json]));
    for (const stu of students) {
      const tursoRaw = source.foundationDataBySubjectUid?.get(`${src.subject}:${stu.id}`);
      const raw = byUid.get(stu.id);
      const progress = src.normalize(
        stu.id,
        tursoRaw && typeof tursoRaw === 'object' ? tursoRaw : raw ? safeJson(raw) : null
      );
      // Each subject's normalize/evaluate pair is matched in
      // FOUNDATION_SOURCES; the union type needs a narrow cast here.
      const evaluate = src.evaluate as (params: {
        role: string;
        progress: unknown;
        todayKey: string;
      }) => {
        totalTodayUnits: number;
        totalPassedUnits: number;
        totalRequiredUnits: number;
        isPassed: boolean;
      };
      const gate = evaluate({ role: 'STUDENT', progress, todayKey: dateKey });
      const entry: TodayFoundationSubject = {
        subject: src.subject,
        labelTh: src.labelTh,
        todayUnits: gate.totalTodayUnits,
        permanentUnits: gate.totalPassedUnits,
        totalUnits: gate.totalRequiredUnits,
        unlocked: gate.isPassed,
      };
      if (!foundationByUid.has(stu.id)) foundationByUid.set(stu.id, []);
      foundationByUid.get(stu.id)!.push(entry);
    }
  }

  // Presence + latest activity event.
  const presenceByUid = new Map<string, Record<string, unknown>>();
  if (tableExists(db, 'user_presence')) {
    const rows = db
      .prepare(
        'SELECT user_id, current_label, activity_state, last_seen_at FROM user_presence'
      )
      .all() as Array<Record<string, unknown>>;
    for (const r of rows) presenceByUid.set(String(r.user_id), r);
  }
  const lastEventByUid = new Map<string, Record<string, unknown>>();
  if (tableExists(db, 'user_activity_events')) {
    const rows = db
      .prepare(
        `SELECT user_id, title, created_at FROM user_activity_events
         WHERE created_at >= ? AND created_at < ?
         ORDER BY created_at DESC`
      )
      .all(startIso, endIso) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const uid = String(r.user_id);
      if (!lastEventByUid.has(uid)) lastEventByUid.set(uid, r);
    }
  }

  // Today's exam sessions: completed count, latest score, cancellations,
  // study seconds, daily in-progress detection.
  interface SessionAgg {
    completed: number;
    inProgress: number;
    dailyInProgress: boolean;
    latestScore: number | null;
    latestTotal: number | null;
    latestMode: string | null;
    latestTitle: string | null;
    latestAt: string;
    cancelled: Array<{
      title: string;
      reasonTh: string;
      at: string;
      kind: 'integrity' | 'superseded';
    }>;
    studySec: number;
  }
  const sessionByUid = new Map<string, SessionAgg>();
  if (tableExists(db, 'secure_exam_sessions')) {
    const rows = db
      .prepare(
        `SELECT owner_user_id, mode, title, status, score, total_questions,
                elapsed_sec, started_at, updated_at, completed_at, integrity_json
         FROM secure_exam_sessions
         WHERE started_at >= ? AND started_at < ?
         ORDER BY started_at ASC`
      )
      .all(startIso, endIso) as Array<Record<string, unknown>>;
    for (const r of rows) {
      const uid = String(r.owner_user_id);
      if (!sessionByUid.has(uid)) {
        sessionByUid.set(uid, {
          completed: 0,
          inProgress: 0,
          dailyInProgress: false,
          latestScore: null,
          latestTotal: null,
          latestMode: null,
          latestTitle: null,
          latestAt: '',
          cancelled: [],
          studySec: 0,
        });
      }
      const agg = sessionByUid.get(uid)!;
      const status = String(r.status || '');
      const elapsed = Number(r.elapsed_sec) || 0;
      if (status === 'completed') {
        agg.completed += 1;
        agg.studySec += Math.max(0, Math.min(elapsed, 4 * 60 * 60));
        const at = String(r.completed_at || r.updated_at || '');
        if (at >= agg.latestAt) {
          agg.latestAt = at;
          agg.latestScore = Number(r.score) || 0;
          agg.latestTotal = Number(r.total_questions) || 0;
          agg.latestMode = String(r.mode || '');
          agg.latestTitle = String(r.title || r.mode || '');
        }
      } else if (status === 'in_progress') {
        agg.inProgress += 1;
        if (String(r.mode) === 'daily_pretest') agg.dailyInProgress = true;
      } else if (status === 'cancelled') {
        const integrity = safeJson(r.integrity_json);
        const storedReason =
          typeof integrity.cancelReasonTh === 'string' ? integrity.cancelReasonTh.trim() : '';
        const evidence = Array.isArray(integrity.evidenceLog) ? integrity.evidenceLog : [];
        const superseded = integrity.cancelReasonCode === 'superseded_daily';
        const integrityCancelled =
          !superseded &&
          (integrity.cancelled === true ||
            evidence.some(
              (e) => e && typeof e === 'object' && (e as Record<string, unknown>).type === 'integrity_cancel'
            ));
        const reasonTh =
          storedReason && storedReason !== 'ชุดข้อสอบถูกยกเลิกแล้ว'
            ? storedReason
            : integrityCancelled
              ? 'ยกเลิกตามเกณฑ์กันทุจริต (ชุดเก่าไม่ได้บันทึกเหตุผลละเอียด)'
              : String(r.mode) === 'daily_pretest'
                ? 'ชุด Daily ค้างเดิมถูกปิดเมื่อเริ่มชุดใหม่หรือส่งชุดล่าสุด (ไม่ใช่กันทุจริต)'
                : 'ชุดค้างเดิมถูกปิดโดยระบบ (ไม่ใช่กันทุจริต)';
        agg.cancelled.push({
          title: String(r.title || r.mode || 'ชุดข้อสอบ'),
          reasonTh,
          at: String(r.updated_at || r.started_at || ''),
          kind: integrityCancelled ? 'integrity' : 'superseded',
        });
      }
    }
  }

  const nowMs = now.getTime();
  const rows: TodayStudentRow[] = students.map((stu) => {
    const dailyList = dailyByUid.get(stu.id) ?? [];
    const passedRow = dailyList.find((r) => Number(r.passed) === 1);
    const latestDaily = dailyList[dailyList.length - 1];
    const sessions = sessionByUid.get(stu.id);
    const dailyState: TodayStudentRow['daily']['state'] = passedRow
      ? 'passed'
      : sessions?.dailyInProgress
        ? 'in_progress'
        : dailyList.length > 0
          ? 'attempted'
          : 'not_started';

    const foundation = foundationByUid.get(stu.id) ?? [];
    const foundationTodayTotal = foundation.reduce((sum, f) => sum + f.todayUnits, 0);
    const foundationPermanentTotal = foundation.reduce((sum, f) => sum + f.permanentUnits, 0);
    const foundationTodayMax = foundation.reduce((sum, f) => sum + f.totalUnits, 0);

    const presence = presenceByUid.get(stu.id);
    const presenceSeenAt = presence ? String(presence.last_seen_at || '') : '';
    const rawState = presence ? String(presence.activity_state || '') : '';
    const msSincePresence = presenceSeenAt
      ? nowMs - Date.parse(presenceSeenAt)
      : Number.POSITIVE_INFINITY;
    const presenceFresh = msSincePresence <= (rawState === 'PAUSED' ? 150_000 : 65_000);
    // Presence heartbeat rows are ephemeral and vanish on deploy; the
    // cohort panel therefore treats a Turso auth session seen within
    // 5 minutes as online. Use the same truth here so the two panels
    // agree on the online count.
    const sessionSeenAt = source.sessionLastSeenByUid?.get(stu.id) ?? '';
    const msSinceSession = sessionSeenAt
      ? nowMs - Date.parse(sessionSeenAt)
      : Number.POSITIVE_INFINITY;
    const sessionFresh = msSinceSession <= 5 * 60_000;
    const isOnline = presenceFresh || sessionFresh;
    const lastSeenAt =
      [presenceSeenAt, sessionSeenAt].filter(Boolean).sort().pop() ?? null;
    const presenceState: TodayStudentRow['presence']['state'] = !isOnline
      ? 'OFFLINE'
      : presenceFresh && rawState === 'PAUSED'
        ? 'PAUSED'
        : 'ONLINE';
    const lastEvent = lastEventByUid.get(stu.id);

    let curfew: TodayStudentRow['curfew'] = {
      startTime: '20:00',
      endTime: '05:00',
      exempt: false,
      unlockedTonight: false,
      disabled: false,
      activeNow: false,
    };
    try {
      const status = getCurfewStatus(db, { uid: stu.id, role: 'STUDENT', now });
      curfew = {
        startTime: status.startTime,
        endTime: status.endTime,
        exempt: status.exempt,
        unlockedTonight: status.unlockedTonight,
        disabled: !status.perStudentEnabled || !status.enabled,
        activeNow: status.activeNow,
      };
    } catch {
      // Curfew tables may not exist in a fresh DB; defaults above apply.
    }

    return {
      uid: stu.id,
      displayName: stu.display_name,
      username: stu.username,
      daily: {
        state: dailyState,
        score: latestDaily ? Number(latestDaily.score) || 0 : null,
        totalQuestions: latestDaily ? Number(latestDaily.total_questions) || 0 : null,
        passedAt: passedRow ? String(passedRow.created_at || '') : null,
        attemptsToday: dailyList.length,
        streak: streakByUid.get(stu.id) ?? 0,
      },
      foundation,
      foundationTodayTotal,
      foundationPermanentTotal,
      foundationTodayMax,
      presence: {
        state: presenceState,
        currentLabel: presenceFresh ? String(presence?.current_label || '') : '',
        lastSeenAt: lastSeenAt || null,
        lastActivityTitle: lastEvent ? String(lastEvent.title || '') : null,
        lastActivityAt: lastEvent ? String(lastEvent.created_at || '') : null,
      },
      curfew,
      activity: {
        setsCompletedToday: sessions?.completed ?? 0,
        setsInProgress: sessions?.inProgress ?? 0,
        latestScore: sessions?.latestScore ?? null,
        latestTotal: sessions?.latestTotal ?? null,
        latestMode: sessions?.latestMode ?? null,
        latestTitle: sessions?.latestTitle ?? null,
        latestAt: sessions?.latestAt || null,
        cancelledToday: sessions?.cancelled ?? [],
        studySecToday: sessions?.studySec ?? 0,
      },
    };
  });

  const visibleRows = visibleRows.filter((r) => !hiddenUidSet.has(r.uid));
  const hiddenRows = visibleRows.filter((r) => hiddenUidSet.has(r.uid));
  return {
    dateKey,
    generatedAt: now.toISOString(),
    summary: {
      studentsTotal: visibleRows.length,
      dailyPassed: visibleRows.filter((r) => r.daily.state === 'passed').length,
      dailyNotPassed: visibleRows.filter((r) => r.daily.state !== 'passed').length,
      foundationCompleteToday: visibleRows.filter(
        (r) => r.foundationTodayMax > 0 && r.foundationTodayTotal >= r.foundationTodayMax
      ).length,
      foundationCompletePermanent: visibleRows.filter(
        (r) => r.foundationTodayMax > 0 && r.foundationPermanentTotal >= r.foundationTodayMax
      ).length,
      onlineNow: visibleRows.filter((r) => r.presence.state !== 'OFFLINE').length,
    },
    students: visibleRows,
    hiddenStudents: hiddenRows,
    hiddenCount: hiddenRows.length,
  };
}

/**
 * Live builder used by the admin route: roster and online truth come
 * from Turso — the same source as the cohort panel below this one
 * (adminListUsers + adminListActiveSessions) and foundation progress
 * from Turso funlab_progress — the same authoritative rows the student
 * top bar reads. The legacy local user_*_foundation tables are only a
 * same-deploy mirror and are empty after a deploy, so reading them here
 * showed permanent unlock 0/8 for students who had already passed.
 * Today's Daily / activity detail comes from the local tables that are
 * mirrored/restored from Turso. Falls back to the legacy local users
 * table only when Turso has no users at all (local dev), mirroring
 * computeCohortSnapshot in adminCommandRoutes.ts.
 */
export async function buildAdminTodayDashboardLive(
  db: DatabaseSync,
  now: Date = new Date()
): Promise<AdminTodayDashboard> {
  let students: TodayStudentSource[] | undefined;
  try {
    const turso = await adminListTursoUsers();
    if (turso.users.length > 0) {
      students = turso.users
        .filter((u) => u.role === 'STUDENT')
        .map((u) => ({
          id: u.id,
          username: u.username,
          display_name: u.displayName || u.username,
          adminHidden: u.adminHidden,
        }))
        .sort((a, b) => a.display_name.localeCompare(b.display_name, 'th'));
    }
  } catch {
    students = undefined;
  }

  const sessionLastSeenByUid = new Map<string, string>();
  try {
    for (const sess of await adminListActiveSessions()) {
      const prev = sessionLastSeenByUid.get(sess.userId);
      if (!prev || sess.lastSeenAt > prev) {
        sessionLastSeenByUid.set(sess.userId, sess.lastSeenAt);
      }
    }
  } catch {
    // Presence heartbeat alone still drives the online count.
  }

  const foundationDataBySubjectUid = new Map<string, unknown>();
  try {
    for (const subject of ['math', 'english', 'science'] as const) {
      for (const row of await listFunLabProgressRows(subject)) {
        foundationDataBySubjectUid.set(`${subject}:${row.uid}`, row.data);
      }
    }
  } catch {
    // Legacy local mirror remains the fallback inside the builder.
  }

  return buildAdminTodayDashboard(db, now, {
    students,
    sessionLastSeenByUid,
    foundationDataBySubjectUid,
  });
}
