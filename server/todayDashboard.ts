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
import { getTursoClient } from './tursoDb.ts';
import {
  getDailyPretestPolicy,
  requiredDailyPretestPassScore,
} from '../src/lib/pretestGradePolicy.ts';
import { getCurfewStatus } from './curfewService.ts';
import { foundationDailyTarget } from '../src/lib/foundationDailyTarget.ts';
import { buildP6DailyPlan } from '../src/lib/p6DailyPlan.ts';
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
  /** Recommended units for today in this subject (1), not the 8-unit permanent total. */
  todayTargetUnits: number;
  permanentUnits: number;
  totalUnits: number;
  unlocked: boolean;
}

export interface TodayStudentRow {
  uid: string;
  displayName: string;
  username: string;
  gradeLevel?: 'P4' | 'P5' | 'P6';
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
  /** Recommended total for today across subjects (3); todayUnits may exceed it. */
  foundationTodayTarget: number;
  foundationTargetLabelTh: string;
  foundationTargetNoteTh: string;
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
  p6Plan: null | {
    completedSteps: number; requiredSteps: number; complete: boolean; weekend: boolean;
    focusSubject: string; focusLabelTh: string; nearestExamLabelTh: string | null;
    bonusSetsToday: number; bonusNoteTh: string;
    steps: Array<{ key: string; titleTh: string; done: boolean; optional: boolean }>;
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
  gradeLevel?: 'P4' | 'P5' | 'P6';
}

export interface TodayDailyRow {
  id?: string;
  session_id?: string;
  student_user_id: string;
  score: number;
  total_questions: number;
  passed: number;
  created_at: string;
}

export interface TodayDashboardSource {
  /** Student roster; when omitted the legacy local users table is used. */
  students?: TodayStudentSource[];
  /** Latest Turso auth-session last_seen_at per user id (ISO string). */
  sessionLastSeenByUid?: Map<string, string>;
  /** Authoritative Turso funlab_progress data, keyed `${subject}:${uid}`. */
  foundationDataBySubjectUid?: Map<string, unknown>;
  /** Durable Daily rows restored/read from Turso (snapshot + exam history). */
  dailyRows?: TodayDailyRow[];
  /** Turso student_states.daily_pretest_json parsed per uid. */
  dailyStateByUid?: Map<string, Record<string, unknown>>;
  planSessions?: Array<{ uid: string; mode: string; title: string; score: number; totalQuestions: number; completedAt: string; subjectFilter?: string; timeLimitSec?: number | null }>;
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
      .all() as unknown as TodayStudentSource[]);

  const hiddenUidSet = new Set(students.filter((s) => s.adminHidden).map((s) => s.id));

  // Daily Pretest rows for today (bangkok_date is authoritative).
  // The local daily_pretest_passes table is ephemeral on Render and is
  // only restored from the Turso durable snapshot at boot. A partial
  // restore followed by another deploy/write can therefore make a real
  // morning pass disappear from this panel ("ยังไม่เริ่ม") while the
  // student still sees Daily passed. The live builder reads the Turso
  // snapshot, Turso exam_history and Turso student state directly and
  // passes those rows in; merge every source here, de-duplicated by
  // row/session id, so a cancelled or superseded set can never replace
  // an earlier pass.
  const localDailyRows = tableExists(db, 'daily_pretest_passes')
    ? (db
        .prepare(
          `SELECT id, session_id, student_user_id, score, total_questions, passed, created_at
           FROM daily_pretest_passes WHERE bangkok_date = ?
           ORDER BY created_at ASC`
        )
        .all(dateKey) as Array<Record<string, unknown>>)
    : [];
  const gradeByUid = new Map(students.map((stu) => [stu.id, stu.gradeLevel]));
  const p6PassScore = (() => {
    try {
      if (!tableExists(db, 'system_settings')) return 14;
      const row = db
        .prepare("SELECT value_json FROM system_settings WHERE key = 'governance'")
        .get() as { value_json?: string } | undefined;
      const parsed = safeJson(row?.value_json);
      const value = Number(parsed.pretestPassScore);
      return Number.isFinite(value) && value > 0 ? value : 14;
    } catch {
      return 14;
    }
  })();
  const dailyPasses = (
    uid: string,
    score: number,
    totalQuestions: number,
    storedPassed?: unknown
  ): boolean => {
    if (Number(storedPassed) === 1) return true;
    const grade =
      gradeByUid.get(uid) ??
      (totalQuestions === 12 ? 'P4' : totalQuestions === 18 ? 'P5' : 'P6');
    const policy = getDailyPretestPolicy(grade);
    const base = grade === 'P6' ? p6PassScore : policy.passScore;
    return score >= requiredDailyPretestPassScore(policy, totalQuestions, base);
  };
  const mergedDaily = new Map<string, TodayDailyRow>();
  const addDailyRow = (raw: Record<string, unknown>) => {
    const uid = String(raw.student_user_id || raw.uid || '');
    if (!uid) return;
    const score = Number(raw.score) || 0;
    const total = Number(raw.total_questions ?? raw.questionCount) || 0;
    const createdAt = String(raw.created_at || raw.completedAt || raw.completed_at || '');
    const sessionId = String(raw.session_id || raw.sessionId || '');
    const id = String(raw.id || '');
    const row: TodayDailyRow = {
      id: id || undefined,
      session_id: sessionId || undefined,
      student_user_id: uid,
      score,
      total_questions: total,
      passed: dailyPasses(uid, score, total, raw.passed) ? 1 : 0,
      created_at: createdAt,
    };
    // Same sitting can arrive as a snapshot row (with id), a history
    // row (session only) and a student-state record (session only):
    // key by session first so attempts are never double-counted.
    const key = sessionId
      ? `session:${uid}:${sessionId}`
      : id
        ? `id:${id}`
        : `row:${uid}:${createdAt}:${score}/${total}`;
    const prev = mergedDaily.get(key);
    if (!prev || row.passed > prev.passed || (row.score > 0 && prev.score === 0)) {
      mergedDaily.set(key, { ...prev, ...row, passed: Math.max(prev?.passed ?? 0, row.passed) });
    }
  };
  for (const r of localDailyRows) addDailyRow(r);
  for (const r of source.dailyRows ?? []) addDailyRow(r as unknown as Record<string, unknown>);

  // Turso student state is the same dailyPretest object the student
  // dashboard reads (records + passTokenDate). Use it as a durable
  // fallback when the snapshot/history rows are missing, and for streak.
  const streakByUid = new Map<string, number>();
  for (const [uid, state] of source.dailyStateByUid ?? []) {
    const streak = Number(state.currentStreak);
    if (Number.isFinite(streak) && streak > 0) {
      streakByUid.set(uid, Math.floor(streak));
    }
    const records = Array.isArray(state.records) ? state.records : [];
    for (const rec of records) {
      if (!rec || typeof rec !== 'object') continue;
      const r = rec as Record<string, unknown>;
      if (String(r.date || '') !== dateKey) continue;
      addDailyRow({
        student_user_id: uid,
        session_id: r.sessionId,
        score: r.score,
        total_questions: r.questionCount,
        created_at: r.completedAt,
      });
    }
    if (String(state.passTokenDate || '') === dateKey && typeof state.passToken === 'string') {
      const already = [...mergedDaily.values()].some(
        (r) => r.student_user_id === uid && r.passed === 1
      );
      if (!already) {
        // Token date is UTC-sliced in the client, so only trust it when
        // it also matches the Bangkok date key checked above.
        addDailyRow({
          id: `pass-token:${uid}:${dateKey}`,
          student_user_id: uid,
          score: 0,
          total_questions: 0,
          passed: 1,
          created_at: '',
        });
      }
    }
  }
  if (tableExists(db, 'student_states')) {
    const rows = db
      .prepare('SELECT owner_user_id, daily_pretest_json FROM student_states')
      .all() as Array<Record<string, unknown>>;
    for (const r of rows) {
      const uid = String(r.owner_user_id);
      if (streakByUid.has(uid)) continue;
      const parsed = safeJson(r.daily_pretest_json);
      const streak = Number(parsed.currentStreak);
      if (Number.isFinite(streak) && streak > 0) {
        streakByUid.set(uid, Math.floor(streak));
      }
    }
  }
  const dailyByUid = new Map<string, TodayDailyRow[]>();
  for (const r of [...mergedDaily.values()].sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  )) {
    if (!dailyByUid.has(r.student_user_id)) dailyByUid.set(r.student_user_id, []);
    dailyByUid.get(r.student_user_id)!.push(r);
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
        todayTargetUnits: foundationDailyTarget(stu.gradeLevel).perSubject,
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
    const foundationTarget = foundationDailyTarget(stu.gradeLevel);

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

    const planSessions = (source.planSessions ?? []).filter((x) => x.uid === stu.id);
    const weakQuestionsDone = planSessions.filter((x) => getBangkokDateKey(new Date(x.completedAt)) === dateKey && (x.mode === 'weak_point' || x.mode === 'wrong_book' || /จุดอ่อน|ข้อผิด/.test(x.title))).reduce((sum, x) => sum + x.totalQuestions, 0);
    const timedDoneThisWeekend = planSessions.some((x) => (x.mode === 'exam' || x.mode === 'full_mock') && Boolean(x.timeLimitSec) && Math.abs(Date.parse(x.completedAt) - nowMs) <= 2 * 86400000);
    const bonusSetsToday = planSessions.filter((x) => getBangkokDateKey(new Date(x.completedAt)) === dateKey && !['daily_pretest','weak_point','wrong_book'].includes(x.mode)).length;
    const subjectAgg = new Map<string, { attempted: number; correct: number }>();
    for (const x of planSessions) {
      if (!x.subjectFilter || x.subjectFilter === 'all') continue;
      const agg = subjectAgg.get(x.subjectFilter) ?? { attempted: 0, correct: 0 };
      agg.attempted += x.totalQuestions; agg.correct += x.score; subjectAgg.set(x.subjectFilter, agg);
    }
    const p6 = stu.gradeLevel === 'P6' ? buildP6DailyPlan({
      dateKey, dailyDone: dailyState === 'passed' || dailyState === 'attempted', weakQuestionsDone,
      foundationTodayBySubject: Object.fromEntries(foundation.map((f) => [f.subject, f.todayUnits])),
      timedDoneThisWeekend,
      subjectStats: [...subjectAgg.entries()].map(([subject, a]) => ({ subject, attempted: a.attempted, accuracy: a.attempted ? (a.correct / a.attempted) * 100 : 0 })),
      bonusSetsToday,
    }) : null;
    return {
      uid: stu.id,
      displayName: stu.display_name,
      username: stu.username,
      gradeLevel: stu.gradeLevel,
      daily: {
        state: dailyState,
        score: passedRow
          ? Number(passedRow.score) || null
          : latestDaily
            ? Number(latestDaily.score) || 0
            : null,
        totalQuestions: passedRow
          ? Number(passedRow.total_questions) || null
          : latestDaily
            ? Number(latestDaily.total_questions) || 0
            : null,
        passedAt: passedRow ? String(passedRow.created_at || '') : null,
        attemptsToday: dailyList.length,
        streak: streakByUid.get(stu.id) ?? 0,
      },
      foundation,
      p6Plan: p6 ? { completedSteps: p6.completedSteps, requiredSteps: p6.requiredSteps, complete: p6.complete, weekend: p6.weekend, focusSubject: p6.focusSubject, focusLabelTh: p6.focusLabelTh, nearestExamLabelTh: p6.nearestExam ? `${p6.nearestExam.labelTh} อีก ${p6.nearestExam.daysLeft} วัน` : null, bonusSetsToday, bonusNoteTh: p6.bonusNoteTh, steps: p6.steps.map((step) => ({ key: step.key, titleTh: step.titleTh, done: step.done, optional: step.optional })) } : null,
      foundationTodayTotal,
      foundationTodayTarget: foundationTarget.total,
      foundationTargetLabelTh: foundationTarget.labelTh,
      foundationTargetNoteTh: foundationTarget.noteTh,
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

  const visibleRows = rows.filter((r) => !hiddenUidSet.has(r.uid));
  const hiddenRows = rows.filter((r) => hiddenUidSet.has(r.uid));
  return {
    dateKey,
    generatedAt: now.toISOString(),
    summary: {
      studentsTotal: visibleRows.length,
      dailyPassed: visibleRows.filter((r) => r.daily.state === 'passed').length,
      dailyNotPassed: visibleRows.filter((r) => r.daily.state !== 'passed').length,
      foundationCompleteToday: visibleRows.filter(
        (r) => r.foundationTodayTarget > 0 && r.foundationTodayTotal >= r.foundationTodayTarget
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
 * Today's Daily pass state is read from Turso durable sources
 * (snapshot, exam history, student state) merged with the local
 * restored table; activity detail comes from local session tables. Falls back to the legacy local users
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
          gradeLevel: u.gradeLevel,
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

  // Durable Daily truth from Turso, read directly instead of trusting
  // the ephemeral local table restored at boot:
  // 1) durable_snapshots copy of daily_pretest_passes,
  // 2) exam_history completed Daily sets today (same fallback the
  //    access gate uses),
  // 3) student_states.daily_pretest_json (same object the student
  //    dashboard reads).
  const dateKey = getBangkokDateKey(now);
  const { startIso, endIso } = bangkokDayBoundsIso(dateKey);
  const dailyRows: TodayDailyRow[] = [];
  const planSessions: NonNullable<TodayDashboardSource['planSessions']> = [];
  const dailyStateByUid = new Map<string, Record<string, unknown>>();
  try {
    const client = getTursoClient();
    try {
      const snap = await client.execute({
        sql: 'SELECT rows_json FROM durable_snapshots WHERE table_name = ? ORDER BY chunk_index ASC',
        args: ['daily_pretest_passes'],
      });
      for (const chunk of snap.rows as unknown as Array<Record<string, unknown>>) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(chunk.rows_json || '[]'));
        } catch {
          continue;
        }
        if (!Array.isArray(parsed)) continue;
        for (const r of parsed as Array<Record<string, unknown>>) {
          if (String(r.bangkok_date || '') !== dateKey) continue;
          dailyRows.push({
            id: r.id ? String(r.id) : undefined,
            session_id: r.session_id ? String(r.session_id) : undefined,
            student_user_id: String(r.student_user_id || ''),
            score: Number(r.score) || 0,
            total_questions: Number(r.total_questions) || 0,
            passed: Number(r.passed) || 0,
            created_at: String(r.created_at || ''),
          });
        }
      }
    } catch {
      // Snapshot may not exist yet; history/state below still apply.
    }
    try {
      const hist = await client.execute({
        sql: `SELECT uid, session_id, score, total_questions, completed_at
              FROM exam_history
              WHERE mode = 'daily_pretest' AND completed_at >= ? AND completed_at < ?
              ORDER BY completed_at ASC`,
        args: [startIso, endIso],
      });
      for (const r of hist.rows as unknown as Array<Record<string, unknown>>) {
        dailyRows.push({
          session_id: r.session_id ? String(r.session_id) : undefined,
          student_user_id: String(r.uid || ''),
          score: Number(r.score) || 0,
          total_questions: Number(r.total_questions) || 0,
          passed: 0,
          created_at: String(r.completed_at || ''),
        });
      }
    } catch {
      // History is a fallback only.
    }
    try {
      const since = new Date(now.getTime() - 14 * 86400000).toISOString();
      const hist = await client.execute({ sql: 'SELECT uid, mode, title, score, total_questions, completed_at, session_json FROM exam_history WHERE completed_at >= ? ORDER BY completed_at ASC LIMIT 2000', args: [since] });
      for (const r of hist.rows as unknown as Array<Record<string, unknown>>) {
        const sess = safeJson(r.session_json);
        planSessions.push({ uid: String(r.uid || ''), mode: String(r.mode || sess.mode || ''), title: String(r.title || sess.title || ''), score: Number(r.score) || 0, totalQuestions: Number(r.total_questions) || 0, completedAt: String(r.completed_at || ''), subjectFilter: typeof sess.subjectFilter === 'string' ? sess.subjectFilter : undefined, timeLimitSec: typeof sess.timeLimitSec === 'number' ? sess.timeLimitSec : null });
      }
    } catch {}
    try {
      const states = await client.execute(
        'SELECT uid, daily_pretest_json FROM student_states LIMIT 2000'
      );
      for (const r of states.rows as unknown as Array<Record<string, unknown>>) {
        dailyStateByUid.set(String(r.uid), safeJson(r.daily_pretest_json));
      }
    } catch {
      // Local table remains the fallback inside the builder.
    }
  } catch {
    // Turso unavailable: local restored tables still drive the panel.
  }

  return buildAdminTodayDashboard(db, now, {
    students,
    sessionLastSeenByUid,
    foundationDataBySubjectUid,
    dailyRows,
    dailyStateByUid,
    planSessions,
  });
}
