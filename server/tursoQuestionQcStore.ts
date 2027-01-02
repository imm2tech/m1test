import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getTursoClient } from './tursoDb.ts';
import { recordTursoOutbound } from './bandwidthStats.ts';

/**
 * Durable admin QC overrides for `protected_questions`.
 *
 * The question bank is seeded from code on every boot (Render's disk is
 * ephemeral), so admin QC edits, withdrawals (active=0 / qc_status=REJECTED)
 * and admin-created questions used to reset on every deploy.
 *
 * Only the difference from the code seed is stored in Turso
 * (`protected_question_overrides`):
 *  - seeded question edited by admin  -> only the changed columns
 *  - admin-created question           -> the full row
 * On boot, after seeding, the overrides are applied back on top of the seed,
 * so seed content fixes shipped in code still flow through for every column
 * the admin did not touch.
 *
 * Boot order (server.ts): seed -> captureQuestionBaseline() ->
 * applyQuestionOverrides(). Every later write to protected_questions is
 * intercepted by the durable-mirror hook and schedules a diff sync.
 */

const TABLE = 'protected_questions';
// Generated questions arrive in bursts during set creation; coalesce
// for 15s so one sync writes the whole burst. Admin edits persist with
// the same delay, still far inside one sitting.
const DEBOUNCE_MS = 15_000;
/**
 * Cap on persisted auto-generated questions (latest first). Generation is
 * on-demand and unbounded over time; without a cap the override table and
 * every boot-time apply would grow forever. Admin-created questions are
 * never capped.
 */
const MAX_PERSISTED_DYNAMIC_QUESTIONS = 3000;

function isDynamicQuestion(row: Row): boolean {
  return String(row.source_tag ?? '').startsWith('DYNAMIC');
}
/** Volatile timestamps never count as an admin edit. */
const IGNORED_COLUMNS = new Set(['created_at', 'updated_at']);

export function questionQcMirrorEnabled(): boolean {
  if (process.env.DURABLE_MIRROR === 'off') return false;
  if (process.env.DURABLE_MIRROR === 'on') return true;
  return Boolean((process.env.TURSO_DATABASE_URL || '').trim());
}

type Row = Record<string, unknown>;

interface OverridePayload {
  /** Full row for admin-created questions (not present in the seed). */
  full?: Row;
  /** Changed columns only, for seeded questions. */
  fields?: Row;
}

/* ---------- baseline (pure seed state, captured once per boot) ---------- */

let baseline: Map<string, Row> | null = null;
/**
 * False when the local table already held rows before seeding (persistent
 * dev DB): the baseline may already contain admin edits, so sync must never
 * delete overrides in that case, only upsert new differences.
 */
let baselineTrusted = false;
/** True only after overrides were read from Turso and applied this boot. */
let overridesApplied = false;
/** Hashes Turso already holds, cached after apply/sync (single instance). */
let knownOverrideHashes: Map<string, string> | null = null;

function localTableExists(db: DatabaseSync): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?")
    .get(TABLE) as { name: string } | undefined;
  return Boolean(row);
}

function readAllQuestions(db: DatabaseSync): Row[] {
  if (!localTableExists(db)) return [];
  return db.prepare(`SELECT * FROM ${TABLE}`).all() as Row[];
}

/**
 * Capture the seed state. Call right after ensureProtectedQuestionBankSeeded
 * and before applyQuestionOverrides. `preExistingRows` is the row count from
 * before seeding; >0 means the baseline cannot be fully trusted.
 */
export function captureQuestionBaseline(db: DatabaseSync, preExistingRows: number): void {
  if (baseline) return;
  baseline = new Map(readAllQuestions(db).map((row) => [String(row.id), { ...row }]));
  baselineTrusted = preExistingRows === 0;
}

/** Test hook: forget baseline/flags so a simulated restart can re-boot. */
/** True when the id belongs to the code seed captured at boot. */
export function isSeedQuestion(id: string): boolean {
  return baseline?.has(id) ?? false;
}

export function resetQuestionQcStateForTests(): void {
  baseline = null;
  baselineTrusted = false;
  overridesApplied = false;
  knownOverrideHashes = null;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
}

/* ---------- Turso storage ---------- */

let tableReady: Promise<void> | null = null;
function ensureOverrideTable(): Promise<void> {
  if (!tableReady) {
    tableReady = getTursoClient()
      .execute(
        `CREATE TABLE IF NOT EXISTS protected_question_overrides (
           question_id TEXT PRIMARY KEY,
           override_json TEXT NOT NULL,
           override_hash TEXT NOT NULL,
           updated_at TEXT NOT NULL
         )`
      )
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

const OVERRIDE_PAGE_SIZE = 50;

async function readOverrides(): Promise<Map<string, { payload: OverridePayload; hash: string }>> {
  await ensureOverrideTable();
  // Page through overrides: with 3,000 persisted dynamic questions the
  // single-query payload is several MB and the Turso socket repeatedly
  // closed mid-read at boot, leaving the bank at seed size. Small pages
  // with a per-page retry keep each response well under that failure.
  const rows: Row[] = [];
  for (let offset = 0; ; offset += OVERRIDE_PAGE_SIZE) {
    let page: Row[] | null = null;
    for (let attempt = 0; attempt < 3 && !page; attempt += 1) {
      try {
        const rs = await getTursoClient().execute({
          sql: `SELECT question_id, override_json, override_hash
                FROM protected_question_overrides
                ORDER BY question_id LIMIT ? OFFSET ?`,
          args: [OVERRIDE_PAGE_SIZE, offset],
        });
        page = rs.rows as unknown as Row[];
      } catch (err) {
        // Never close/reset the shared Turso client here: this read also
        // runs during live override sync, and closing the shared client
        // fails every concurrent user request with "Client is closed"
        // (seen 2026-12-31 07:47). The client's closeFetch already uses a
        // fresh socket per request, so a plain retry is enough.
        if (attempt === 2) throw err;
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
      }
    }
    rows.push(...(page ?? []));
    // No periodic client rotation: getTursoClient() forces a fresh socket
    // per request (connection: close), so no connection carries the whole
    // table, and closing the shared client mid-sync would break live
    // user requests that are using it at the same time.
    if (!page || page.length < OVERRIDE_PAGE_SIZE) break;
  }
  const map = new Map<string, { payload: OverridePayload; hash: string }>();
  for (const row of rows) {
    try {
      map.set(String(row.question_id), {
        payload: JSON.parse(String(row.override_json)) as OverridePayload,
        hash: String(row.override_hash),
      });
    } catch {
      console.error(`[qc-durable] corrupt override for ${String(row.question_id)} skipped`);
    }
  }
  return map;
}

/* ---------- apply on boot ---------- */

export interface ApplyOverridesSummary {
  applied: number;
  inserted: number;
  skippedMissingSeed: number;
}

/**
 * Apply stored admin overrides on top of the freshly seeded bank.
 * Must run after captureQuestionBaseline so the baseline stays pure seed.
 */
export async function applyQuestionOverrides(
  db: DatabaseSync
): Promise<ApplyOverridesSummary> {
  const summary: ApplyOverridesSummary = { applied: 0, inserted: 0, skippedMissingSeed: 0 };
  if (!questionQcMirrorEnabled() || !localTableExists(db)) return summary;

  const overrides = await readOverrides();
  overridesApplied = true;
  knownOverrideHashes = new Map(
    [...overrides.entries()].map(([id, v]) => [id, v.hash]),
  );
  if (overrides.size === 0) return summary;

  const localColumns = new Set(
    (db.prepare(`PRAGMA table_info(${TABLE})`).all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  const existsStmt = db.prepare(`SELECT id FROM ${TABLE} WHERE id = ?`);

  db.exec('BEGIN');
  try {
    for (const [questionId, { payload }] of overrides) {
      const exists = Boolean(existsStmt.get(questionId));
      if (payload.full) {
        const columns = Object.keys(payload.full).filter((c) => localColumns.has(c));
        if (columns.length === 0) continue;
        if (exists) {
          const sets = columns.filter((c) => c !== 'id').map((c) => `${c} = ?`).join(', ');
          db.prepare(`UPDATE ${TABLE} SET ${sets} WHERE id = ?`).run(
            ...(columns.filter((c) => c !== 'id').map((c) => payload.full![c] ?? null) as never[]),
            questionId as never
          );
          summary.applied += 1;
        } else {
          db.prepare(
            `INSERT OR IGNORE INTO ${TABLE} (${columns.join(', ')}) VALUES (${columns
              .map(() => '?')
              .join(', ')})`
          ).run(...(columns.map((c) => payload.full![c] ?? null) as never[]));
          summary.inserted += 1;
        }
      } else if (payload.fields) {
        if (!exists) {
          // Seed question removed in a newer code version; keep the override
          // stored (a withdrawal must not silently resurrect as active).
          summary.skippedMissingSeed += 1;
          continue;
        }
        const columns = Object.keys(payload.fields).filter(
          (c) => localColumns.has(c) && c !== 'id'
        );
        if (columns.length === 0) continue;
        const sets = columns.map((c) => `${c} = ?`).join(', ');
        db.prepare(`UPDATE ${TABLE} SET ${sets} WHERE id = ?`).run(
          ...(columns.map((c) => payload.fields![c] ?? null) as never[]),
          questionId as never
        );
        summary.applied += 1;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
  if (summary.applied + summary.inserted > 0) {
    console.log(
      `[qc-durable] applied admin overrides: edited=${summary.applied} custom=${summary.inserted}` +
        (summary.skippedMissingSeed
          ? ` skippedMissingSeed=${summary.skippedMissingSeed}`
          : '')
    );
  }
  return summary;
}

/* ---------- diff sync after admin writes ---------- */

function diffAgainstBaseline(row: Row): OverridePayload | null {
  const seed = baseline?.get(String(row.id));
  if (!seed) {
    // Admin-created and auto-generated (DYNAMIC_*) questions both persist:
    // generated questions students have already seen must survive a deploy,
    // otherwise the bank shrinks back to the seed and seen-question history
    // points at questions that no longer exist.
    const full: Row = {};
    for (const [key, value] of Object.entries(row)) full[key] = value ?? null;
    return { full };
  }
  const fields: Row = {};
  for (const [key, value] of Object.entries(row)) {
    if (IGNORED_COLUMNS.has(key)) continue;
    if (!Object.is(value ?? null, seed[key] ?? null)) fields[key] = value ?? null;
  }
  return Object.keys(fields).length > 0 ? { fields } : null;
}

async function syncOverridesNow(db: DatabaseSync): Promise<void> {
  if (!baseline || !localTableExists(db)) return;
  // Reuse hashes from boot apply / last sync instead of re-reading all
  // ~3,000 override rows from Turso on every generated-question burst.
  const existing: Map<string, { payload: OverridePayload; hash: string }> =
    knownOverrideHashes
      ? new Map([...knownOverrideHashes.entries()].map(([id, hash]) => [id, { payload: {}, hash }]))
      : await readOverrides();
  const now = new Date().toISOString();
  const statements: Array<{ sql: string; args: unknown[] }> = [];
  const seen = new Set<string>();

  const allRows = readAllQuestions(db);
  const persistedDynamicIds = new Set(
    allRows
      .filter((row) => !baseline?.has(String(row.id)) && isDynamicQuestion(row))
      .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')))
      .slice(0, MAX_PERSISTED_DYNAMIC_QUESTIONS)
      .map((row) => String(row.id))
  );

  for (const row of allRows) {
    const questionId = String(row.id);
    seen.add(questionId);
    if (
      !baseline?.has(questionId) &&
      isDynamicQuestion(row) &&
      !persistedDynamicIds.has(questionId)
    ) {
      // Beyond the cap: stop persisting the oldest generated questions.
      // The local row stays usable until the next restart.
      if (existing.has(questionId) && baselineTrusted && overridesApplied) {
        statements.push({
          sql: 'DELETE FROM protected_question_overrides WHERE question_id = ?',
          args: [questionId],
        });
      }
      continue;
    }
    const payload = diffAgainstBaseline(row);
    if (!payload) {
      // Back to pure seed: drop the override, but only when this boot both
      // captured a trusted baseline and actually applied stored overrides.
      // Otherwise a failed boot-time apply would wipe other admins' edits.
      if (existing.has(questionId) && baselineTrusted && overridesApplied) {
        statements.push({
          sql: 'DELETE FROM protected_question_overrides WHERE question_id = ?',
          args: [questionId],
        });
      }
      continue;
    }
    const json = JSON.stringify(payload);
    const hash = crypto.createHash('sha256').update(json).digest('hex');
    if (existing.get(questionId)?.hash === hash) continue;
    statements.push({
      sql: `INSERT INTO protected_question_overrides (question_id, override_json, override_hash, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(question_id) DO UPDATE SET
              override_json = excluded.override_json,
              override_hash = excluded.override_hash,
              updated_at = excluded.updated_at`,
      args: [questionId, json, hash, now],
    });
  }

  // Overrides whose question is absent locally are kept as-is: they may be
  // admin-created questions from a boot whose apply step failed, or seed
  // questions removed from code. Deleting them here could lose a withdrawal.
  void seen;

  if (statements.length > 0) {
    await getTursoClient().batch(statements as never, 'write');
    recordTursoOutbound(
      'turso_qc_override',
      statements.reduce(
        (sum, st) => sum + st.args.reduce(
          (a, v) => a + (typeof v === 'string' ? Buffer.byteLength(v) : 0), 0),
        0),
      'protected_question_overrides',
    );
    console.log(`[qc-durable] synced ${statements.length} admin override change(s) to Turso`);
  }
  // Refresh the hash cache from what we just proved Turso holds.
  knownOverrideHashes = new Map(
    [...existing.entries()].map(([id, v]) => [id, v.hash]),
  );
  for (const st of statements) {
    if (st.sql.startsWith('DELETE')) knownOverrideHashes.delete(String(st.args[0]));
    else knownOverrideHashes.set(String(st.args[0]), String(st.args[2]));
  }
}

let syncQueue: Promise<void> = Promise.resolve();
let pendingTimer: ReturnType<typeof setTimeout> | null = null;

/** Schedule a debounced diff sync; called by the durable-mirror write hook. */
export function scheduleQuestionOverrideSync(db: DatabaseSync): void {
  if (!questionQcMirrorEnabled() || !baseline) return;
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    syncQueue = syncQueue.then(() => syncOverridesNow(db)).catch((err) => {
      console.error(
        '[qc-durable] override sync failed:',
        err instanceof Error ? err.message : err
      );
    });
  }, DEBOUNCE_MS);
  if (typeof pendingTimer.unref === 'function') pendingTimer.unref();
}

/** Flush any pending override sync (graceful shutdown / tests). */
export async function flushQuestionOverrideSync(db: DatabaseSync): Promise<void> {
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    pendingTimer = null;
    syncQueue = syncQueue.then(() => syncOverridesNow(db)).catch(() => undefined);
  }
  await syncQueue;
}
