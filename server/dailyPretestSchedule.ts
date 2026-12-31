import type { DatabaseSync } from 'node:sqlite';

/**
 * Daily Pretest start-hour schedule.
 *
 * Default (governance `pretestStartHour`, migrated to 05:00): the Daily
 * requirement applies from early morning, so students can clear it any
 * time after curfew ends instead of waiting for the evening.
 *
 * Admins can override the start hour for specific Bangkok dates (school
 * days vs school-closed / term-break days differ). An override wins over
 * the default for that date only; deleting it falls back to the default.
 * Rows live in `daily_pretest_schedule`, mirrored to Turso via
 * DURABLE_TABLES so they survive deploys/restarts.
 *
 * Curfew still wins over any Daily start hour: the curfew middleware and
 * gate run first, so an override earlier than curfew end changes nothing
 * until the system opens.
 */

export type DailyPretestPresetKey = 'all_day' | 'school_day' | 'holiday' | 'custom';

export interface DailyPretestPreset {
  key: DailyPretestPresetKey;
  labelTh: string;
  startHour: number;
}

export const DAILY_PRETEST_PRESETS: DailyPretestPreset[] = [
  { key: 'all_day', labelTh: 'ทั้งวันตั้งแต่เช้า', startHour: 5 },
  { key: 'school_day', labelTh: 'วันเรียนปกติ', startHour: 18 },
  { key: 'holiday', labelTh: 'วันหยุด / ปิดเทอม', startHour: 8 },
];

export function presetStartHour(key: string): number | null {
  const found = DAILY_PRETEST_PRESETS.find((p) => p.key === key);
  return found ? found.startHour : null;
}

export function presetLabelTh(key: string): string {
  if (key === 'custom') return 'กำหนดเอง';
  return DAILY_PRETEST_PRESETS.find((p) => p.key === key)?.labelTh ?? 'กำหนดเอง';
}

export interface DailyPretestScheduleRow {
  date: string; // Bangkok YYYY-MM-DD
  startHour: number;
  preset: DailyPretestPresetKey;
  presetLabelTh: string;
  note: string;
  updatedBy: string | null;
  updatedAt: string;
}

export function ensureDailyPretestScheduleTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS daily_pretest_schedule (
      date TEXT PRIMARY KEY,
      start_hour INTEGER NOT NULL,
      preset TEXT NOT NULL DEFAULT 'custom',
      note TEXT NOT NULL DEFAULT '',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );
  `);
}

function toRow(r: Record<string, unknown>): DailyPretestScheduleRow {
  const preset = String(r.preset || 'custom') as DailyPretestPresetKey;
  return {
    date: String(r.date),
    startHour: Math.max(0, Math.min(23, Math.floor(Number(r.start_hour) || 0))),
    preset,
    presetLabelTh: presetLabelTh(preset),
    note: String(r.note || ''),
    updatedBy: r.updated_by ? String(r.updated_by) : null,
    updatedAt: String(r.updated_at || ''),
  };
}

export function getDailyPretestOverride(
  db: DatabaseSync,
  bangkokDate: string
): DailyPretestScheduleRow | null {
  try {
    ensureDailyPretestScheduleTable(db);
    const row = db
      .prepare('SELECT * FROM daily_pretest_schedule WHERE date = ?')
      .get(bangkokDate) as Record<string, unknown> | undefined;
    return row ? toRow(row) : null;
  } catch {
    return null;
  }
}

/** Effective start hour for a Bangkok date: date override wins over default. */
export function resolveDailyPretestStartHour(
  db: DatabaseSync,
  bangkokDate: string,
  defaultStartHour: number
): { startHour: number; override: DailyPretestScheduleRow | null } {
  const override = getDailyPretestOverride(db, bangkokDate);
  return { startHour: override ? override.startHour : defaultStartHour, override };
}

export function listDailyPretestSchedule(
  db: DatabaseSync,
  fromDate: string,
  limit = 120
): DailyPretestScheduleRow[] {
  ensureDailyPretestScheduleTable(db);
  const rows = db
    .prepare(
      'SELECT * FROM daily_pretest_schedule WHERE date >= ? ORDER BY date ASC LIMIT ?'
    )
    .all(fromDate, Math.max(1, Math.min(366, limit))) as Array<Record<string, unknown>>;
  return rows.map(toRow);
}

export function upsertDailyPretestSchedule(
  db: DatabaseSync,
  params: {
    date: string;
    startHour: number;
    preset: DailyPretestPresetKey;
    note?: string;
    updatedBy: string;
  }
): DailyPretestScheduleRow {
  ensureDailyPretestScheduleTable(db);
  const startHour = Math.max(0, Math.min(23, Math.floor(params.startHour)));
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO daily_pretest_schedule (date, start_hour, preset, note, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET
       start_hour = excluded.start_hour,
       preset = excluded.preset,
       note = excluded.note,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`
  ).run(params.date, startHour, params.preset, params.note ?? '', params.updatedBy, nowIso);
  return getDailyPretestOverride(db, params.date)!;
}

export function deleteDailyPretestSchedule(db: DatabaseSync, date: string): boolean {
  ensureDailyPretestScheduleTable(db);
  const result = db.prepare('DELETE FROM daily_pretest_schedule WHERE date = ?').run(date);
  return Number(result.changes) > 0;
}

export function isValidScheduleDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
