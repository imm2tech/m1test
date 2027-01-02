import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getTursoClient } from './tursoDb.ts';
import {
  flushQuestionOverrideSync,
  scheduleQuestionOverrideSync,
} from './tursoQuestionQcStore.ts';

/**
 * Durable mirror for legacy SQLite tables that still hold user-visible state
 * (governance settings, wallets/coins/XP, Daily Pretest passes, learning
 * suite progress, audit logs, activity screenshots, ...).
 *
 * The SQLite file on Render's free plan is ephemeral: every deploy/restart
 * wipes it. This module snapshots each listed table into Turso
 * (`durable_snapshots`, chunked JSON) shortly after any write, and hydrates
 * the tables back from Turso on server start before routes are mounted.
 *
 * Tables already owned by Turso (users, auth_sessions, student_states,
 * exam_history, funlab_progress, exam_sessions, game_arena_*, assignments,
 * parent_links, shared_questions, venue_checklist, integrity_events,
 * secondary_admin_permissions, system_config, announcements) are NOT mirrored.
 * `protected_questions` is seeded from code on every boot, so it is not
 * snapshot-mirrored either; instead only the admin QC difference from the
 * seed is kept in Turso by tursoQuestionQcStore and re-applied after seeding.
 */

interface DurableTableSpec {
  table: string;
  /** ORDER BY clause used when applying the row cap (latest first). */
  orderBy?: string;
  /** Keep at most this many rows in the snapshot (latest first). */
  maxRows?: number;
  /** Large-row tables: mirror row by row, writing only changed rows. */
  perRow?: boolean;
}

export const DURABLE_TABLES: DurableTableSpec[] = [
  // Governance / economy
  { table: 'system_settings' },
  { table: 'system_announcements' },
  { table: 'user_wallets' },
  { table: 'user_coin_ledger', orderBy: 'created_at DESC', maxRows: 5000 },
  { table: 'user_coin_adjustments', orderBy: 'created_at DESC', maxRows: 2000 },
  { table: 'economy_idempotency', orderBy: 'created_at DESC', maxRows: 5000 },
  { table: 'daily_pretest_passes', orderBy: 'created_at DESC', maxRows: 5000 },
  { table: 'student_grade_records' },
  { table: 'parent_curfew_pins' },
  { table: 'curfew_unlocks', orderBy: 'created_at DESC', maxRows: 2000 },
  { table: 'student_curfew_settings' },
  { table: 'daily_pretest_schedule' },
  { table: 'user_controls' },
  // Learning progress
  { table: 'user_learning_suite' },
  { table: 'learning_draw_sessions', orderBy: 'created_at DESC', maxRows: 5000 },
  { table: 'funlab_stage_sessions', orderBy: 'created_at DESC', maxRows: 5000 },
  { table: 'student_seen_questions', orderBy: 'last_seen_at DESC', maxRows: 50000 },
  // Compact automatic-QC decision cache keyed by bank content signature:
  // restoring it after a restart avoids a full-bank audit on first Daily.
  { table: 'automatic_qc_cache', maxRows: 1 },
  // Activity monitor (screenshots are large: keep the latest 100 rows total)
  { table: 'user_screen_snapshots', orderBy: 'captured_at DESC', maxRows: 40, perRow: true },
  { table: 'user_activity_events', orderBy: 'created_at DESC', maxRows: 2000 },
  { table: 'bandwidth_daily', orderBy: 'date DESC', maxRows: 400 },
  // Original explanations backed up before the custom-math upgrade;
  // kept so the upgrade can be rolled back row by row.
  { table: 'explanation_upgrade_backup', orderBy: 'backed_up_at DESC', maxRows: 10000 },
  // user_presence is ephemeral heartbeat state (written every ~15s per
  // user): mirroring it only burns CPU/network on the free instance and
  // restoring stale presence after a deploy is wrong, so it is excluded.
  { table: 'anti_speed_alerts', orderBy: 'created_at DESC', maxRows: 1000 },
  // Audit + game records
  { table: 'audit_logs', orderBy: 'timestamp DESC', maxRows: 5000 },
  { table: 'user_game_runs', orderBy: 'completed_at DESC', maxRows: 2000 },
  { table: 'server_game_sessions', orderBy: 'updated_at DESC', maxRows: 500 },
  { table: 'multiplayer_leaderboard' },
];

const DURABLE_TABLE_NAMES = new Set(DURABLE_TABLES.map((s) => s.table));
const CHUNK_MAX_CHARS = 400_000;
const DEBOUNCE_MS = 1200;
// Large/frequently-written tables mirror less often: heartbeat-driven
// activity/snapshot writes must not queue full-table snapshots back to
// back on a 0.1-CPU free instance (event-loop stalls -> proxy 502s).
const TABLE_DEBOUNCE_MS: Record<string, number> = {
  user_screen_snapshots: 30_000,
  user_activity_events: 20_000,
  bandwidth_daily: 60_000,
  audit_logs: 10_000,
  student_seen_questions: 10_000,
};

export function durableMirrorEnabled(): boolean {
  if (process.env.DURABLE_MIRROR === 'off') return false;
  if (process.env.DURABLE_MIRROR === 'on') return true;
  return Boolean((process.env.TURSO_DATABASE_URL || '').trim());
}

/* ---------- value encoding (blobs/bigints survive JSON) ---------- */

function encodeValue(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    return { __blob: Buffer.from(value).toString('base64') };
  }
  if (typeof value === 'bigint') return { __bigint: value.toString() };
  return value;
}

function decodeValue(value: unknown): unknown {
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (typeof rec.__blob === 'string') return Buffer.from(rec.__blob, 'base64');
    if (typeof rec.__bigint === 'string') return BigInt(rec.__bigint);
  }
  return value;
}

/* ---------- snapshot write ---------- */

let mirrorQueue: Promise<void> = Promise.resolve();
const pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
// Tables with a mirror already queued or running, and tables dirtied
// again while their mirror runs. Without this, frequent writes enqueue
// unbounded full-table mirrors that backlog and starve request handling.
const mirrorActive = new Set<string>();
const mirrorDirtyAgain = new Set<string>();

function enqueueMirror(db: DatabaseSync, spec: DurableTableSpec): void {
  if (mirrorActive.has(spec.table)) {
    mirrorDirtyAgain.add(spec.table);
    return;
  }
  mirrorActive.add(spec.table);
  mirrorQueue = mirrorQueue
    .then(() => mirrorTableNow(db, spec))
    .catch((err) => {
      console.error(
        `[durable] mirror ${spec.table} failed:`,
        err instanceof Error ? err.message : err
      );
    })
    .finally(() => {
      mirrorActive.delete(spec.table);
      if (mirrorDirtyAgain.delete(spec.table)) enqueueMirror(db, spec);
    });
}

function localTableExists(db: DatabaseSync, table: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
    .get(table) as { name: string } | undefined;
  return Boolean(row);
}

const yieldEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

async function mirrorTableNow(db: DatabaseSync, spec: DurableTableSpec): Promise<void> {
  if (!localTableExists(db, spec.table)) return;
  const order = spec.orderBy ? ` ORDER BY ${spec.orderBy}` : '';
  const limit = spec.maxRows ? ` LIMIT ${spec.maxRows}` : '';
  const rows = db.prepare(`SELECT * FROM ${spec.table}${order}${limit}`).all() as Array<
    Record<string, unknown>
  >;

  if (spec.perRow) {
    await mirrorTablePerRow(db, spec, rows);
    return;
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentChars = 2;
  let rowsSinceYield = 0;
  for (const row of rows) {
    if (++rowsSinceYield >= 200) {
      rowsSinceYield = 0;
      await yieldEventLoop();
    }
    const encoded: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) encoded[key] = encodeValue(value);
    const json = JSON.stringify(encoded);
    if (current.length > 0 && currentChars + json.length + 1 > CHUNK_MAX_CHARS) {
      chunks.push(`[${current.join(',')}]`);
      current = [];
      currentChars = 2;
    }
    current.push(json);
    currentChars += json.length + 1;
  }
  chunks.push(`[${current.join(',')}]`);

  const now = new Date().toISOString();
  db.exec(`CREATE TABLE IF NOT EXISTS explanation_upgrade_backup (
    question_id TEXT PRIMARY KEY,
    migration_key TEXT NOT NULL,
    old_explanation TEXT NOT NULL,
    backed_up_at TEXT NOT NULL
  )`);

  const client = getTursoClient();
  const statements: Array<{ sql: string; args: unknown[] }> = [
    { sql: 'DELETE FROM durable_snapshots WHERE table_name = ?', args: [spec.table] },
    ...chunks.map((rowsJson, index) => ({
      sql: 'INSERT INTO durable_snapshots (table_name, chunk_index, rows_json, row_count, updated_at) VALUES (?, ?, ?, ?, ?)',
      args: [spec.table, index, rowsJson, rows.length, now],
    })),
  ];
  await client.batch(statements as never, 'write');
}

async function mirrorTablePerRow(
  db: DatabaseSync,
  spec: DurableTableSpec,
  rows: Array<Record<string, unknown>>
): Promise<void> {
  const client = getTursoClient();
  // Snapshot rows are immutable once written (keyed by id): fetch existing
  // keys first and only stringify/hash rows Turso does not have yet.
  // Previously every mirror re-stringified and SHA-256 hashed all 40
  // screenshot rows synchronously, stalling the event loop for seconds
  // on the free instance and causing intermittent proxy 502s.
  const existingRs = await client.execute({
    sql: 'SELECT row_key, row_hash FROM durable_rows WHERE table_name = ?',
    args: [spec.table],
  });
  const existing = new Map(
    (existingRs.rows as unknown as Array<Record<string, unknown>>).map((r) => [
      String(r.row_key),
      String(r.row_hash),
    ])
  );
  const encodedRows: Array<{ rowKey: string; rowHash: string; json: string }> = [];
  for (const row of rows) {
    const rowKey = row.id != null ? String(row.id) : null;
    if (rowKey && existing.has(rowKey)) {
      encodedRows.push({ rowKey, rowHash: existing.get(rowKey) as string, json: '' });
      continue;
    }
    const encoded: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) encoded[key] = encodeValue(value);
    const json = JSON.stringify(encoded);
    const rowHash = crypto.createHash('sha256').update(json).digest('hex');
    encodedRows.push({ rowKey: rowKey ?? rowHash, rowHash, json });
    await yieldEventLoop();
  }
  const now = new Date().toISOString();
  const statements: Array<{ sql: string; args: unknown[] }> = [];
  const currentKeys = new Set(encodedRows.map((r) => r.rowKey));
  for (const key of existing.keys()) {
    if (!currentKeys.has(key)) {
      statements.push({
        sql: 'DELETE FROM durable_rows WHERE table_name = ? AND row_key = ?',
        args: [spec.table, key],
      });
    }
  }
  for (const row of encodedRows) {
    if (existing.get(row.rowKey) === row.rowHash) continue;
    statements.push({
      sql: `INSERT INTO durable_rows (table_name, row_key, row_hash, row_json, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(table_name, row_key) DO UPDATE SET
              row_hash = excluded.row_hash, row_json = excluded.row_json,
              updated_at = excluded.updated_at`,
      args: [spec.table, row.rowKey, row.rowHash, row.json, now],
    });
  }
  if (statements.length > 0) await client.batch(statements as never, 'write');
}

/** Schedule a debounced snapshot of one table; writes coalesce. */
export function scheduleDurableMirror(db: DatabaseSync, table: string): void {
  if (!durableMirrorEnabled() || !DURABLE_TABLE_NAMES.has(table)) return;
  const spec = DURABLE_TABLES.find((s) => s.table === table);
  if (!spec) return;
  const existing = pendingTimers.get(table);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    pendingTimers.delete(table);
    enqueueMirror(db, spec);
  }, TABLE_DEBOUNCE_MS[table] ?? DEBOUNCE_MS);
  if (typeof timer.unref === 'function') timer.unref();
  pendingTimers.set(table, timer);
}

/** Flush all pending snapshots (best effort, used on graceful shutdown). */
export async function flushDurableMirror(db: DatabaseSync): Promise<void> {
  for (const [table, timer] of pendingTimers) {
    clearTimeout(timer);
    const spec = DURABLE_TABLES.find((s) => s.table === table);
    if (spec) {
      enqueueMirror(db, spec);
    }
  }
  pendingTimers.clear();
  await mirrorQueue;
  await flushQuestionOverrideSync(db);
}

/* ---------- write interception ---------- */

const MUTATION_RE =
  /^\s*(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update(?:\s+or\s+\w+)?|delete\s+from)\s+"?([a-zA-Z_][a-zA-Z0-9_]*)"?/i;

export function mutatedDurableTable(sql: string): string | null {
  const match = MUTATION_RE.exec(sql);
  if (!match) return null;
  const table = match[1].toLowerCase();
  return DURABLE_TABLE_NAMES.has(table) ? table : null;
}

function mutatedTableName(sql: string): string | null {
  const match = MUTATION_RE.exec(sql);
  return match ? match[1].toLowerCase() : null;
}

const installedDbs = new WeakSet<DatabaseSync>();

/**
 * Wrap prepare/exec so every write to a durable table schedules a Turso
 * snapshot. Reads pass through untouched. Safe to call once per db handle.
 */
export function installDurableMirror(db: DatabaseSync): void {
  if (!durableMirrorEnabled() || installedDbs.has(db)) return;
  installedDbs.add(db);

  const originalPrepare = db.prepare.bind(db);
  const originalExec = db.exec.bind(db);

  (db as { prepare: unknown }).prepare = (sql: string) => {
    const statement = originalPrepare(sql) as unknown as Record<string, unknown>;
    const mutated = mutatedTableName(sql);
    const table = mutated && DURABLE_TABLE_NAMES.has(mutated) ? mutated : null;
    const isQuestionWrite = mutated === 'protected_questions';
    if (!table && !isQuestionWrite) return statement;
    const originalRun = (statement.run as (...args: unknown[]) => unknown).bind(statement);
    statement.run = (...args: unknown[]) => {
      const result = originalRun(...args);
      if (table) scheduleDurableMirror(db, table);
      // Admin QC edit / withdrawal / custom question: sync only the
      // difference from the code seed (no-op until baseline is captured,
      // so the seeding writes themselves never schedule a sync).
      if (isQuestionWrite) scheduleQuestionOverrideSync(db);
      return result;
    };
    return statement;
  };

  (db as { exec: unknown }).exec = (sql: string) => {
    const result = originalExec(sql);
    // Multi-statement exec: check each statement; COMMIT flushes tables
    // written inside a transaction (debounce already covers ordering).
    for (const part of sql.split(';')) {
      const mutated = mutatedTableName(part);
      if (mutated && DURABLE_TABLE_NAMES.has(mutated)) scheduleDurableMirror(db, mutated);
      if (mutated === 'protected_questions') scheduleQuestionOverrideSync(db);
    }
    return result;
  };
}

/* ---------- hydration on boot ---------- */

export interface HydrateSummary {
  restored: Record<string, number>;
  skippedNonEmpty: string[];
  missingSnapshot: string[];
}

/**
 * Restore durable tables from Turso into the (fresh) local SQLite file.
 * Only empty local tables are restored; a non-empty local table is treated
 * as the newer source and mirrored back up to Turso instead.
 */
export async function hydrateDurableTables(db: DatabaseSync): Promise<HydrateSummary> {
  const summary: HydrateSummary = { restored: {}, skippedNonEmpty: [], missingSnapshot: [] };
  if (!durableMirrorEnabled()) return summary;

  // student_seen_questions is created lazily by secureQuestionStore; make
  // sure it exists so exposure history can be restored before first use.
  db.exec(`CREATE TABLE IF NOT EXISTS student_seen_questions (
    owner_user_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    seen_count INTEGER NOT NULL DEFAULT 1,
    last_seen_at TEXT NOT NULL,
    PRIMARY KEY (owner_user_id, question_id)
  )`);

  db.exec(`CREATE TABLE IF NOT EXISTS automatic_qc_cache (
    signature TEXT PRIMARY KEY,
    decisions_json TEXT NOT NULL,
    question_count INTEGER NOT NULL,
    updated_at TEXT NOT NULL
  )`);

  db.exec(`CREATE TABLE IF NOT EXISTS bandwidth_daily (
    date TEXT PRIMARY KEY,
    snapshot_upload_count INTEGER NOT NULL DEFAULT 0,
    snapshot_upload_bytes INTEGER NOT NULL DEFAULT 0,
    snapshot_download_count INTEGER NOT NULL DEFAULT 0,
    snapshot_download_bytes INTEGER NOT NULL DEFAULT 0,
    heartbeat_count INTEGER NOT NULL DEFAULT 0,
    heartbeat_bytes INTEGER NOT NULL DEFAULT 0,
    api_other_bytes_in INTEGER NOT NULL DEFAULT 0,
    api_other_bytes_out INTEGER NOT NULL DEFAULT 0
  )`);

  const client = getTursoClient();
  for (const spec of DURABLE_TABLES) {
    if (!localTableExists(db, spec.table)) continue;
    const countRow = db.prepare(`SELECT COUNT(*) AS c FROM ${spec.table}`).get() as { c: number };
    // daily_pretest_passes must merge, never skip: a partial local table
    // (one new attempt written after a failed/empty restore) previously
    // counted as "newer", skipped the Turso snapshot, and then mirrored
    // the partial table back over the snapshot — erasing real Daily
    // passes from the admin panel after later deploys. INSERT OR IGNORE
    // below unions snapshot rows into local rows by primary key.
    const mergeDailyPasses = spec.table === 'daily_pretest_passes';
    if (Number(countRow.c) > 0 && !mergeDailyPasses) {
      summary.skippedNonEmpty.push(spec.table);
      scheduleDurableMirror(db, spec.table);
      continue;
    }
    let chunks: Array<Record<string, unknown>>;
    try {
      const rs = spec.perRow
        ? await client.execute({
            sql: 'SELECT row_json AS rows_json FROM durable_rows WHERE table_name = ?',
            args: [spec.table],
          })
        : await client.execute({
            sql: 'SELECT rows_json FROM durable_snapshots WHERE table_name = ? ORDER BY chunk_index ASC',
            args: [spec.table],
          });
      chunks = rs.rows as unknown as Array<Record<string, unknown>>;
    } catch (err) {
      console.error(
        `[durable] hydrate ${spec.table} read failed:`,
        err instanceof Error ? err.message : err
      );
      continue;
    }
    if (chunks.length === 0) {
      summary.missingSnapshot.push(spec.table);
      continue;
    }
    const rows: Array<Record<string, unknown>> = [];
    for (const chunk of chunks) {
      try {
        const parsed = JSON.parse(String(chunk.rows_json)) as
          | Array<Record<string, unknown>>
          | Record<string, unknown>;
        if (Array.isArray(parsed)) rows.push(...parsed);
        else rows.push(parsed);
      } catch {
        console.error(`[durable] hydrate ${spec.table}: corrupt chunk skipped`);
      }
    }
    if (rows.length === 0) {
      summary.restored[spec.table] = 0;
      continue;
    }
    const localColumns = (
      db.prepare(`PRAGMA table_info(${spec.table})`).all() as Array<{ name: string }>
    ).map((c) => c.name);
    const columns = localColumns.filter((col) => col in rows[0]);
    if (columns.length === 0) continue;
    const placeholders = columns.map(() => '?').join(', ');
    const insert = db.prepare(
      `INSERT OR IGNORE INTO ${spec.table} (${columns.join(', ')}) VALUES (${placeholders})`
    );
    let inserted = 0;
    db.exec('BEGIN');
    try {
      for (const row of rows) {
        const values = columns.map((col) => decodeValue(row[col] ?? null));
        const result = insert.run(...(values as never[])) as { changes: number };
        inserted += Number(result.changes || 0);
      }
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      console.error(
        `[durable] hydrate ${spec.table} insert failed:`,
        err instanceof Error ? err.message : err
      );
      continue;
    }
    summary.restored[spec.table] = inserted;
    if (mergeDailyPasses && Number(countRow.c) > 0) {
      // Persist the union back so the snapshot can never shrink to the
      // partial local table that existed before this boot.
      scheduleDurableMirror(db, spec.table);
    }
  }
  const restoredTables = Object.entries(summary.restored).filter(([, n]) => n > 0);
  if (restoredTables.length > 0) {
    console.log(
      '[durable] restored from Turso:',
      restoredTables.map(([t, n]) => `${t}=${n}`).join(' ')
    );
  }
  return summary;
}
