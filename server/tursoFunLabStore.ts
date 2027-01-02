import type { Client } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';

/**
 * Fun Lab (math/english/science foundation) progress on Turso.
 * One row per (uid, subject); data_json is the normalized progress record
 * produced by src/lib/*FunLabTypes.ts. This replaces the ephemeral SQLite
 * user_*_foundation tables and the old Firestore math_foundation /
 * english_foundation / science_foundation collections, so passed labs and
 * stages (including bonus stages 6-10) survive Render deploys/restarts.
 */

export type FunLabSubject = 'math' | 'english' | 'science';

export interface FunLabProgressRow {
  uid: string;
  subject: FunLabSubject;
  data: Record<string, unknown>;
  completed: boolean;
  adminBypassed: boolean;
  updatedAt: string;
}

const SUBJECTS: FunLabSubject[] = ['math', 'english', 'science'];

export function isFunLabSubject(v: unknown): v is FunLabSubject {
  return v === 'math' || v === 'english' || v === 'science';
}

function parseRow(r: Record<string, unknown>): FunLabProgressRow | null {
  try {
    const data = JSON.parse(String(r.data_json || '{}')) as Record<string, unknown>;
    return {
      uid: String(r.uid),
      subject: String(r.subject) as FunLabSubject,
      data,
      completed: Number(r.completed || 0) === 1,
      adminBypassed: Number(r.admin_bypassed || 0) === 1,
      updatedAt: String(r.updated_at || ''),
    };
  } catch {
    return null;
  }
}

export async function getFunLabProgressRow(
  subject: FunLabSubject,
  uid: string,
  db: Client = getTursoClient()
): Promise<FunLabProgressRow | null> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT uid, subject, data_json, completed, admin_bypassed, updated_at FROM funlab_progress WHERE uid = ? AND subject = ?',
    args: [uid, subject],
  });
  return res.rows[0] ? parseRow(res.rows[0] as Record<string, unknown>) : null;
}

export async function saveFunLabProgressRow(
  subject: FunLabSubject,
  record: Record<string, unknown> & { uid: string },
  db: Client = getTursoClient()
): Promise<void> {
  await ensureTursoSchema(db);
  const updatedAt =
    typeof record.updatedAt === 'string' && record.updatedAt
      ? record.updatedAt
      : new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO funlab_progress (uid, subject, data_json, completed, admin_bypassed, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(uid, subject) DO UPDATE SET
            data_json = excluded.data_json,
            completed = excluded.completed,
            admin_bypassed = excluded.admin_bypassed,
            updated_at = excluded.updated_at`,
    args: [
      record.uid,
      subject,
      JSON.stringify(record),
      record.completed ? 1 : 0,
      record.adminBypassed ? 1 : 0,
      updatedAt,
    ],
  });
}

export async function listFunLabProgressRows(
  subject: FunLabSubject,
  db: Client = getTursoClient()
): Promise<FunLabProgressRow[]> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT uid, subject, data_json, completed, admin_bypassed, updated_at FROM funlab_progress WHERE subject = ? ORDER BY updated_at DESC LIMIT 500',
    args: [subject],
  });
  return res.rows
    .map((r) => parseRow(r as Record<string, unknown>))
    .filter((r): r is FunLabProgressRow => r !== null);
}

/* ==================== FIRESTORE RESTORE MERGE ==================== */

type Rec = Record<string, unknown>;

function asRec(v: unknown): Rec {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {};
}
function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
/** Latest YYYY-MM-DD daily-pass marker from either side (never drops today's pass). */
function laterDailyDate(a: unknown, b: unknown): string {
  const da = /^\d{4}-\d{2}-\d{2}$/.test(str(a)) ? str(a) : '';
  const db = /^\d{4}-\d{2}-\d{2}$/.test(str(b)) ? str(b) : '';
  return da >= db ? da : db;
}

/**
 * Merge two progress records without ever losing a pass: labs/stages keep
 * passed=true if either side passed, best score keeps the better ratio,
 * attempts/hints keep the max. Used by the Firestore restore import so old
 * Firestore progress and newer Turso progress combine instead of clobbering.
 */
export function mergeFunLabProgressData(uid: string, a: Rec, b: Rec): Rec {
  const out: Rec = { ...a, ...b, uid };
  const labs: Rec = {};
  const labIds = new Set([...Object.keys(asRec(a.labs)), ...Object.keys(asRec(b.labs))]);
  for (const id of labIds) {
    const la = asRec(asRec(a.labs)[id]);
    const lb = asRec(asRec(b.labs)[id]);
    labs[id] = {
      passed: Boolean(la.passed || lb.passed),
      challengesCleared: Math.max(num(la.challengesCleared), num(lb.challengesCleared)),
      passedAt: str(la.passedAt) || str(lb.passedAt),
      lastDailyPassedDate: laterDailyDate(la.lastDailyPassedDate, lb.lastDailyPassedDate),
    };
  }
  out.labs = labs;

  const stages: Rec = {};
  const stageIds = new Set([...Object.keys(asRec(a.stages)), ...Object.keys(asRec(b.stages))]);
  for (const id of stageIds) {
    const sa = asRec(asRec(a.stages)[id]);
    const sb = asRec(asRec(b.stages)[id]);
    const ta = Math.max(5, num(sa.totalQuestions) || 5);
    const tb = Math.max(5, num(sb.totalQuestions) || 5);
    const ra = num(sa.bestScore) / ta;
    const rb = num(sb.bestScore) / tb;
    const pickB = rb > ra || (Math.abs(rb - ra) < 1e-6 && tb > ta);
    stages[id] = {
      passed: Boolean(sa.passed || sb.passed),
      bestScore: pickB ? num(sb.bestScore) : num(sa.bestScore),
      totalQuestions: pickB ? tb : ta,
      attempts: Math.max(num(sa.attempts), num(sb.attempts)),
      hintsUsedTotal: Math.max(num(sa.hintsUsedTotal), num(sb.hintsUsedTotal)),
      passedAt: str(sa.passedAt) || str(sb.passedAt),
      lastDailyPassedDate: laterDailyDate(sa.lastDailyPassedDate, sb.lastDailyPassedDate),
    };
  }
  out.stages = stages;

  const aMs = Date.parse(str(a.updatedAt)) || 0;
  const bMs = Date.parse(str(b.updatedAt)) || 0;
  const newer = bMs > aMs ? b : a;
  out.adminBypassed = Boolean(newer.adminBypassed);
  out.adminBypassByUid = str(newer.adminBypassByUid);
  out.adminBypassAt = str(newer.adminBypassAt);
  out.completionBonusClaimed = Boolean(a.completionBonusClaimed || b.completionBonusClaimed);
  const requiredStages = ['stage_1', 'stage_2', 'stage_3', 'stage_4', 'stage_5'];
  // Every subject has exactly 3 visual labs; an empty/partial labs map must
  // not count as "all labs passed" (Array.every on [] is true).
  const labEntries = Object.values(labs);
  out.completed =
    labEntries.length >= 3 &&
    labEntries.every((l) => Boolean(asRec(l).passed)) &&
    requiredStages.every((id) => Boolean(asRec(stages[id]).passed));
  out.completedAt = out.completed
    ? str(a.completedAt) || str(b.completedAt) || new Date().toISOString()
    : '';
  out.updatedAt = str(newer.updatedAt) || new Date().toISOString();
  return out;
}

/**
 * Import Firestore foundation docs ({ uid/id, labs, stages, ... }) for one
 * subject, merging with whatever is already on Turso. Idempotent.
 * Returns the number of rows merged.
 */
export async function importFunLabProgressRows(
  subject: FunLabSubject,
  rows: Array<Record<string, unknown>>,
  db: Client = getTursoClient()
): Promise<number> {
  await ensureTursoSchema(db);
  let merged = 0;
  for (const raw of rows || []) {
    const uid = String(raw.uid || raw.id || '');
    if (!uid) continue;
    // Firestore serverTimestamp may arrive as { _seconds } or ISO string.
    const rec: Rec = { ...raw, uid };
    const upd = raw.updatedAt as Rec | string | undefined;
    if (upd && typeof upd === 'object' && typeof upd._seconds === 'number') {
      rec.updatedAt = new Date(upd._seconds * 1000).toISOString();
    }
    const existing = await getFunLabProgressRow(subject, uid, db);
    const final = existing ? mergeFunLabProgressData(uid, existing.data, rec) : rec;
    await saveFunLabProgressRow(subject, final as Rec & { uid: string }, db);
    merged += 1;
  }
  return merged;
}

export { SUBJECTS as FUNLAB_SUBJECTS };
