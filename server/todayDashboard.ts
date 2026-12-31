/**
 * Admin "วันนี้" dashboard: per-student snapshot of today (Bangkok date) —
 * Daily Pretest pass state, Fun Lab foundation progress today vs permanent
 * unlock, live presence, curfew, today's sets/cancellations/study time.
 * Read-only aggregation over existing tables; no new storage, no polling
 * of its own (the Admin panel refreshes on the existing 60s cycle).
 */
import type { DatabaseSync } from 'node:sqlite';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';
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
    cancelledToday: Array<{ title: string; reasonTh: string; at: string }>;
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
    onlineNow: number;
  };
  students: TodayStudentRow[];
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

export function buildAdminTodayDashboard(
  db: DatabaseSync,
  now: Date = new Date()
): AdminTodayDashboard {
  const dateKey = getBangkokDateKey(now);
  const { startIso, endIso } = bangkokDayBoundsIso(dateKey);

  const students = db
    .prepare(
      `SELECT id, username, display_name FROM users
       WHERE role = 'STUDENT' AND status = 'ACTIVE'
       ORDER BY display_name ASC`
    )
    .all() as Array<{ id: string; username: string; display_name: string }>;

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
      const raw = byUid.get(stu.id);
      const progress = src.normalize(stu.id, raw ? safeJson(raw) : null);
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
    latestAt: string;
    cancelled: Array<{ title: string; reasonTh: string; at: string }>;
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
        }
      } else if (status === 'in_progress') {
        agg.inProgress += 1;
        if (String(r.mode) === 'daily_pretest') agg.dailyInProgress = true;
      } else if (status === 'cancelled') {
        const integrity = safeJson(r.integrity_json);
        const reasonTh =
          typeof integrity.cancelReasonTh === 'string' && integrity.cancelReasonTh
            ? integrity.cancelReasonTh
            : 'ถูกยกเลิก (ไม่ระบุเหตุผล)';
        agg.cancelled.push({
          title: String(r.title || r.mode || 'ชุดข้อสอบ'),
          reasonTh,
          at: String(r.updated_at || r.started_at || ''),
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
    const foundationTodayMax = foundation.reduce((sum, f) => sum + f.totalUnits, 0);

    const presence = presenceByUid.get(stu.id);
    const lastSeenAt = presence ? String(presence.last_seen_at || '') : null;
    const rawState = presence ? String(presence.activity_state || '') : '';
    const msSinceSeen = lastSeenAt ? nowMs - Date.parse(lastSeenAt) : Number.POSITIVE_INFINITY;
    const isOnline = msSinceSeen <= (rawState === 'PAUSED' ? 150_000 : 65_000);
    const presenceState: TodayStudentRow['presence']['state'] = !isOnline
      ? 'OFFLINE'
      : rawState === 'PAUSED'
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
      foundationTodayMax,
      presence: {
        state: presenceState,
        currentLabel: presence ? String(presence.current_label || '') : '',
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
        cancelledToday: sessions?.cancelled ?? [],
        studySecToday: sessions?.studySec ?? 0,
      },
    };
  });

  return {
    dateKey,
    generatedAt: now.toISOString(),
    summary: {
      studentsTotal: rows.length,
      dailyPassed: rows.filter((r) => r.daily.state === 'passed').length,
      dailyNotPassed: rows.filter((r) => r.daily.state !== 'passed').length,
      foundationCompleteToday: rows.filter(
        (r) => r.foundationTodayMax > 0 && r.foundationTodayTotal >= r.foundationTodayMax
      ).length,
      onlineNow: rows.filter((r) => r.presence.state !== 'OFFLINE').length,
    },
    students: rows,
  };
}
