import type { Client } from '@libsql/client';
import type { DatabaseSync } from 'node:sqlite';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';

/**
 * Secure exam sessions (all modes incl. Daily Pretest) on Turso.
 * The full SQLite row is mirrored as JSON so in-progress answers survive
 * Render deploys/restarts. On server start rows hydrate back into the
 * ephemeral SQLite table the existing sync exam code reads/writes.
 */

export type ExamSessionRow = Record<string, unknown> & { id: string };

const COLUMNS = [
  'id','owner_user_id','mode','is_secure_mode','title','subject_filter',
  'question_ids_json','attempts_json','current_index','elapsed_sec',
  'time_limit_sec','per_question_target_sec','is_paused','status','score',
  'total_questions','accuracy','avg_time_per_question_sec','started_at',
  'updated_at','completed_at','choice_orders_json','integrity_json',
  'adaptive_meta_json','curfew_paused_at',
];

export async function saveExamSessionRow(
  row: ExamSessionRow,
  db: Client = getTursoClient()
): Promise<void> {
  await ensureTursoSchema(db);
  await db.execute({
    sql: `INSERT INTO exam_sessions (id, owner_user_id, mode, status, data_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            owner_user_id = excluded.owner_user_id,
            mode = excluded.mode,
            status = excluded.status,
            data_json = excluded.data_json,
            updated_at = excluded.updated_at
          WHERE excluded.updated_at >= exam_sessions.updated_at`,
    args: [
      String(row.id),
      String(row.owner_user_id || ''),
      String(row.mode || ''),
      String(row.status || 'in_progress'),
      JSON.stringify(row),
      String(row.updated_at || new Date().toISOString()),
    ],
  });
}

export async function deleteExamSessionRow(
  id: string,
  db: Client = getTursoClient()
): Promise<void> {
  await ensureTursoSchema(db);
  await db.execute({ sql: 'DELETE FROM exam_sessions WHERE id = ?', args: [id] });
}

export async function loadExamSessionRow(
  id: string,
  db: Client = getTursoClient()
): Promise<ExamSessionRow | null> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT data_json FROM exam_sessions WHERE id = ?',
    args: [id],
  });
  if (!res.rows[0]) return null;
  try {
    return JSON.parse(String((res.rows[0] as Record<string, unknown>).data_json)) as ExamSessionRow;
  } catch {
    return null;
  }
}

/** Mirror one session from ephemeral SQLite to Turso (or delete if gone). */
export async function mirrorExamSessionFromSqlite(
  sqlite: DatabaseSync,
  id: string,
  db: Client = getTursoClient()
): Promise<void> {
  const row = sqlite
    .prepare('SELECT * FROM secure_exam_sessions WHERE id = ?')
    .get(id) as ExamSessionRow | undefined;
  if (!row) {
    await deleteExamSessionRow(id, db);
    return;
  }
  await saveExamSessionRow(row, db);
}

/**
 * Hydrate active in-progress and recent (30-day) Turso exam sessions into
 * ephemeral SQLite inside a single transaction. Newer updated_at wins.
 */
export async function hydrateExamSessionsIntoSqlite(
  sqlite: DatabaseSync,
  db: Client = getTursoClient()
): Promise<number> {
  await ensureTursoSchema(db);
  const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const res = await db.execute({
    sql: "SELECT data_json FROM exam_sessions WHERE status = 'in_progress' OR updated_at >= ?",
    args: [cutoffIso],
  });
  let count = 0;
  const placeholders = COLUMNS.map(() => '?').join(', ');
  const updates = COLUMNS.filter((c) => c !== 'id')
    .map((c) => `${c} = excluded.${c}`)
    .join(', ');
  const stmt = sqlite.prepare(
    `INSERT INTO secure_exam_sessions (${COLUMNS.join(', ')}) VALUES (${placeholders})
     ON CONFLICT(id) DO UPDATE SET ${updates}
     WHERE excluded.updated_at >= secure_exam_sessions.updated_at`
  );
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    for (const r of res.rows) {
      try {
        const row = JSON.parse(String((r as Record<string, unknown>).data_json)) as ExamSessionRow;
        stmt.run(...COLUMNS.map((c) => (row[c] ?? null) as never));
        count += 1;
      } catch {
        /* skip corrupt row */
      }
    }
    sqlite.exec('COMMIT');
  } catch (err) {
    try {
      sqlite.exec('ROLLBACK');
    } catch {
      /* ignore rollback error */
    }
    throw err;
  }
  return count;
}
