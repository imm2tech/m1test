import type { DatabaseSync } from 'node:sqlite';
import { getBangkokDateKey } from '../src/lib/dateUtils.ts';

/**
 * Per-student whole-system curfew (เวลาเคอร์ฟิวรายคน).
 *
 * Defaults (admin-adjustable per student): enabled, 20:00–05:00 Bangkok
 * time, every day. ADMIN / SUPER_ADMIN (incl. secondary admins, whose
 * role is ADMIN) and PARENT accounts are never curfewed. An admin can
 * disable the curfew for one student, change their start/end times, or
 * exempt them permanently until the exemption is switched off. The
 * existing one-night unlock (parent PIN / admin, `curfew_unlocks`) also
 * lifts the curfew for that night, including past midnight.
 *
 * Settings live in local SQLite table `student_curfew_settings`, which
 * is in DURABLE_TABLES so it mirrors to Turso and survives deploys.
 * All evaluation uses server time converted to Asia/Bangkok; the
 * student's device clock cannot bypass it.
 */

export const CURFEW_DEFAULT_START = '20:00';
export const CURFEW_DEFAULT_END = '05:00';
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface StudentCurfewSetting {
  uid: string;
  enabled: boolean;
  startTime: string; // HH:MM Bangkok
  endTime: string; // HH:MM Bangkok
  exempt: boolean; // permanent exemption until admin turns it off
  isDefault: boolean; // true when no per-student row exists yet
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface CurfewStatus {
  /** Master switch (global governance setting) AND per-student switch. */
  enabled: boolean;
  perStudentEnabled: boolean;
  startTime: string;
  endTime: string;
  /** Permanent admin exemption for this student. */
  exempt: boolean;
  /** One-night unlock (parent PIN / admin) covering the current window. */
  unlockedTonight: boolean;
  unlockInfo: { unlockedByRole: string; reason: string; createdAt: string } | null;
  /** Inside the curfew window right now (ignoring exemptions). */
  inWindowNow: boolean;
  /** Actually blocked right now: in window, enabled, not exempt/unlocked. */
  activeNow: boolean;
  /** Role never curfewed (ADMIN/SUPER_ADMIN/PARENT). */
  isExemptRole: boolean;
  /** ISO instant the current/next window opens (system closes). */
  closesAtIso: string | null;
  /** ISO instant the current window ends (system opens again). */
  opensAtIso: string | null;
  /** Minutes until the window starts; null when already inside/disabled. */
  minutesUntilStart: number | null;
  messageTh: string | null;
}

export function isCurfewExemptRole(role: string): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'PARENT';
}

export function normalizeCurfewTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const m = value.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return m ? `${m[1]}:${m[2]}` : fallback;
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Bangkok wall-clock parts for an instant. */
export function bangkokParts(now: Date): {
  dateKey: string;
  minutes: number;
  hour: number;
  minute: number;
} {
  const shifted = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  return {
    dateKey: getBangkokDateKey(now),
    minutes: hour * 60 + minute,
    hour,
    minute,
  };
}

/** Instant (UTC Date) of a Bangkok wall time on a Bangkok date key. */
function bangkokInstant(dateKey: string, hhmm: string): Date {
  return new Date(`${dateKey}T${hhmm}:00.000+07:00`);
}

function addDays(dateKey: string, days: number): string {
  const d = new Date(`${dateKey}T00:00:00.000+07:00`);
  d.setTime(d.getTime() + days * 24 * 60 * 60 * 1000);
  return getBangkokDateKey(d);
}

export interface CurfewWindowEval {
  inWindow: boolean;
  /** Bangkok date key on which the current/next window starts. */
  windowStartDateKey: string;
  closesAt: Date;
  opensAt: Date;
  minutesUntilStart: number | null;
}

/**
 * Pure window evaluation. start > end means an overnight window
 * (20:00–05:00). start < end is a same-day window. start == end is
 * treated as no window (never blocks) so a misconfiguration cannot
 * lock a student out around the clock.
 */
export function evaluateCurfewWindow(
  startTime: string,
  endTime: string,
  now: Date
): CurfewWindowEval {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  const { dateKey, minutes } = bangkokParts(now);

  if (start === end) {
    const closesAt = bangkokInstant(addDays(dateKey, 1), startTime);
    return {
      inWindow: false,
      windowStartDateKey: addDays(dateKey, 1),
      closesAt,
      opensAt: closesAt,
      minutesUntilStart: null,
    };
  }

  if (start < end) {
    // Same-day window, e.g. 13:00–15:00.
    const inWindow = minutes >= start && minutes < end;
    const startDateKey = minutes < end ? dateKey : addDays(dateKey, 1);
    const closesAt = bangkokInstant(startDateKey, startTime);
    const opensAt = bangkokInstant(startDateKey, endTime);
    return {
      inWindow,
      windowStartDateKey: startDateKey,
      closesAt,
      opensAt,
      minutesUntilStart: inWindow
        ? null
        : Math.max(0, Math.ceil((closesAt.getTime() - now.getTime()) / 60_000)),
    };
  }

  // Overnight window, e.g. 20:00–05:00.
  if (minutes >= start) {
    // Evening side: window started today, opens tomorrow at endTime.
    return {
      inWindow: true,
      windowStartDateKey: dateKey,
      closesAt: bangkokInstant(dateKey, startTime),
      opensAt: bangkokInstant(addDays(dateKey, 1), endTime),
      minutesUntilStart: null,
    };
  }
  if (minutes < end) {
    // After-midnight side: window started yesterday.
    const startDateKey = addDays(dateKey, -1);
    return {
      inWindow: true,
      windowStartDateKey: startDateKey,
      closesAt: bangkokInstant(startDateKey, startTime),
      opensAt: bangkokInstant(dateKey, endTime),
      minutesUntilStart: null,
    };
  }
  // Daytime: next window starts today at startTime.
  const closesAt = bangkokInstant(dateKey, startTime);
  return {
    inWindow: false,
    windowStartDateKey: dateKey,
    closesAt,
    opensAt: bangkokInstant(addDays(dateKey, 1), endTime),
    minutesUntilStart: Math.max(
      0,
      Math.ceil((closesAt.getTime() - now.getTime()) / 60_000)
    ),
  };
}

export function ensureCurfewTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_curfew_settings (
      uid TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      start_time TEXT NOT NULL DEFAULT '20:00',
      end_time TEXT NOT NULL DEFAULT '05:00',
      exempt INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );
  `);
}

export function getStudentCurfewSetting(
  db: DatabaseSync,
  uid: string,
  defaultStartTime: string = CURFEW_DEFAULT_START
): StudentCurfewSetting {
  ensureCurfewTable(db);
  const row = db
    .prepare(
      'SELECT uid, enabled, start_time, end_time, exempt, updated_by, updated_at FROM student_curfew_settings WHERE uid = ?'
    )
    .get(uid) as
    | {
        uid: string;
        enabled: number;
        start_time: string;
        end_time: string;
        exempt: number;
        updated_by: string | null;
        updated_at: string;
      }
    | undefined;
  if (!row) {
    return {
      uid,
      enabled: true,
      startTime: normalizeCurfewTime(defaultStartTime, CURFEW_DEFAULT_START),
      endTime: CURFEW_DEFAULT_END,
      exempt: false,
      isDefault: true,
      updatedBy: null,
      updatedAt: null,
    };
  }
  return {
    uid: row.uid,
    enabled: row.enabled === 1,
    startTime: normalizeCurfewTime(row.start_time, CURFEW_DEFAULT_START),
    endTime: normalizeCurfewTime(row.end_time, CURFEW_DEFAULT_END),
    exempt: row.exempt === 1,
    isDefault: false,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

export function listStudentCurfewSettings(
  db: DatabaseSync
): Map<string, StudentCurfewSetting> {
  ensureCurfewTable(db);
  const rows = db
    .prepare(
      'SELECT uid, enabled, start_time, end_time, exempt, updated_by, updated_at FROM student_curfew_settings'
    )
    .all() as Array<{
    uid: string;
    enabled: number;
    start_time: string;
    end_time: string;
    exempt: number;
    updated_by: string | null;
    updated_at: string;
  }>;
  const map = new Map<string, StudentCurfewSetting>();
  for (const row of rows) {
    map.set(row.uid, {
      uid: row.uid,
      enabled: row.enabled === 1,
      startTime: normalizeCurfewTime(row.start_time, CURFEW_DEFAULT_START),
      endTime: normalizeCurfewTime(row.end_time, CURFEW_DEFAULT_END),
      exempt: row.exempt === 1,
      isDefault: false,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    });
  }
  return map;
}

export function upsertStudentCurfewSetting(
  db: DatabaseSync,
  uid: string,
  patch: {
    enabled?: boolean;
    startTime?: string;
    endTime?: string;
    exempt?: boolean;
  },
  updatedBy: string,
  defaultStartTime: string = CURFEW_DEFAULT_START
): StudentCurfewSetting {
  ensureCurfewTable(db);
  const current = getStudentCurfewSetting(db, uid, defaultStartTime);
  const next: StudentCurfewSetting = {
    ...current,
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled,
    startTime:
      patch.startTime !== undefined
        ? normalizeCurfewTime(patch.startTime, current.startTime)
        : current.startTime,
    endTime:
      patch.endTime !== undefined
        ? normalizeCurfewTime(patch.endTime, current.endTime)
        : current.endTime,
    exempt: typeof patch.exempt === 'boolean' ? patch.exempt : current.exempt,
    isDefault: false,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO student_curfew_settings (uid, enabled, start_time, end_time, exempt, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       enabled = excluded.enabled,
       start_time = excluded.start_time,
       end_time = excluded.end_time,
       exempt = excluded.exempt,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`
  ).run(
    uid,
    next.enabled ? 1 : 0,
    next.startTime,
    next.endTime,
    next.exempt ? 1 : 0,
    updatedBy,
    next.updatedAt
  );
  return next;
}

function findTonightUnlock(
  db: DatabaseSync,
  uid: string,
  windowStartDateKey: string,
  todayKey: string
): { unlocked_by_role: string; reason: string; created_at: string } | undefined {
  try {
    return db
      .prepare(
        `SELECT unlocked_by_role, reason, created_at FROM curfew_unlocks
         WHERE student_user_id = ? AND bangkok_date IN (?, ?)
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(uid, windowStartDateKey, todayKey) as
      | { unlocked_by_role: string; reason: string; created_at: string }
      | undefined;
  } catch {
    return undefined;
  }
}

export function getCurfewStatus(
  db: DatabaseSync,
  params: {
    uid: string;
    role: string;
    now?: Date;
    /** Global master switch + default start from governance settings. */
    masterEnabled?: boolean;
    defaultStartTime?: string;
  }
): CurfewStatus {
  const now = params.now ?? new Date();
  const setting = getStudentCurfewSetting(db, params.uid, params.defaultStartTime);
  const masterEnabled = params.masterEnabled !== false;
  const enabled = masterEnabled && setting.enabled;
  const isExemptRole = isCurfewExemptRole(params.role);
  const win = evaluateCurfewWindow(setting.startTime, setting.endTime, now);
  const { dateKey } = bangkokParts(now);
  const unlockRow = findTonightUnlock(db, params.uid, win.windowStartDateKey, dateKey);
  const unlockedTonight = Boolean(unlockRow);
  const activeNow =
    enabled && !isExemptRole && !setting.exempt && !unlockedTonight && win.inWindow;

  return {
    enabled,
    perStudentEnabled: setting.enabled,
    startTime: setting.startTime,
    endTime: setting.endTime,
    exempt: setting.exempt,
    unlockedTonight,
    unlockInfo: unlockRow
      ? {
          unlockedByRole: unlockRow.unlocked_by_role,
          reason: unlockRow.reason,
          createdAt: unlockRow.created_at,
        }
      : null,
    inWindowNow: win.inWindow,
    activeNow,
    isExemptRole,
    closesAtIso: win.closesAt.toISOString(),
    opensAtIso: win.opensAt.toISOString(),
    minutesUntilStart: enabled && !setting.exempt && !isExemptRole ? win.minutesUntilStart : null,
    messageTh: activeNow
      ? `ถึงเวลาเคอร์ฟิวแล้ว ระบบปิดตั้งแต่ ${setting.startTime} น. ถึง ${setting.endTime} น. (เวลาไทย) เปิดให้ใช้งานอีกครั้งเวลา ${setting.endTime} น. ชุดที่ทำค้างไว้ถูกบันทึกและพักไว้ให้แล้ว กลับมาทำต่อได้เมื่อระบบเปิดครับ`
      : null,
  };
}

/**
 * When curfew starts mid-set: freeze every in-progress exam session of
 * the student (answers are already saved server-side per question) and
 * remember when the freeze began so the timed-exam deadline can be
 * shifted by the frozen duration on resume. Idempotent.
 */
export function pauseStudentSessionsForCurfew(
  db: DatabaseSync,
  uid: string,
  now: Date = new Date()
): number {
  try {
    const result = db
      .prepare(
        `UPDATE secure_exam_sessions
         SET is_paused = 1, curfew_paused_at = ?, updated_at = ?
         WHERE owner_user_id = ? AND status = 'in_progress' AND curfew_paused_at IS NULL`
      )
      .run(now.toISOString(), now.toISOString(), uid);
    return Number(result.changes ?? 0);
  } catch {
    return 0;
  }
}

/**
 * On the first allowed request after curfew (or after an unlock):
 * unfreeze sessions and shift started_at forward by the frozen
 * duration so a timed exam does not expire while the student was
 * locked out. Scores/answers are untouched. Idempotent.
 */
export function resumeStudentSessionsAfterCurfew(
  db: DatabaseSync,
  uid: string,
  now: Date = new Date()
): number {
  try {
    const rows = db
      .prepare(
        `SELECT id, started_at, curfew_paused_at FROM secure_exam_sessions
         WHERE owner_user_id = ? AND status = 'in_progress' AND curfew_paused_at IS NOT NULL`
      )
      .all(uid) as Array<{ id: string; started_at: string; curfew_paused_at: string }>;
    let resumed = 0;
    for (const row of rows) {
      const pausedMs = now.getTime() - Date.parse(row.curfew_paused_at);
      const startedMs = Date.parse(row.started_at);
      const shiftedStart =
        Number.isFinite(pausedMs) && pausedMs > 0 && Number.isFinite(startedMs)
          ? new Date(startedMs + pausedMs).toISOString()
          : row.started_at;
      db.prepare(
        `UPDATE secure_exam_sessions
         SET is_paused = 0, curfew_paused_at = NULL, started_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(shiftedStart, now.toISOString(), row.id);
      resumed += 1;
    }
    return resumed;
  } catch {
    return 0;
  }
}
