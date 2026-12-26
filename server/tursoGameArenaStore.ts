import { getTursoClient } from './tursoDb.ts';
import type { TursoAuthUser } from './tursoStore.ts';

/**
 * Game Arena progress on Turso.
 * The whole arena profile (xp, coins, pet, best scores for every mode
 * including tower/ladder floor) used to live only in localStorage, and the
 * in-progress tower run lived only in component state, so an app update or
 * a new device wiped the child's progress. Both now live on Turso keyed by
 * account uid and survive deploy/restart and device changes.
 */

const MAX_JSON_BYTES = 512 * 1024;

function assertJsonSize(value: unknown): string {
  const json = JSON.stringify(value ?? null);
  if (json.length > MAX_JSON_BYTES) {
    throw Object.assign(new Error('ข้อมูลเกมใหญ่เกินไป'), { status: 413 });
  }
  return json;
}

export async function getGameArenaProfile(user: TursoAuthUser) {
  const db = getTursoClient();
  const res = await db.execute({
    sql: 'SELECT data_json, updated_at FROM game_arena_profiles WHERE uid = ?',
    args: [user.uid],
  });
  const row = res.rows[0] as unknown as { data_json: string; updated_at: string } | undefined;
  if (!row) return { profile: null, updatedAt: null };
  try {
    return { profile: JSON.parse(row.data_json), updatedAt: row.updated_at };
  } catch {
    return { profile: null, updatedAt: null };
  }
}

export async function saveGameArenaProfile(user: TursoAuthUser, body: { profile?: unknown }) {
  if (!body?.profile || typeof body.profile !== 'object') {
    throw Object.assign(new Error('ไม่พบข้อมูลโปรไฟล์เกม'), { status: 400 });
  }
  const db = getTursoClient();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO game_arena_profiles (uid, data_json, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(uid) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
    args: [user.uid, assertJsonSize(body.profile), now],
  });
  return { ok: true, updatedAt: now };
}

export async function getGameArenaRun(user: TursoAuthUser, mode: string) {
  const db = getTursoClient();
  const res = await db.execute({
    sql: 'SELECT data_json, updated_at FROM game_arena_runs WHERE uid = ? AND mode = ?',
    args: [user.uid, mode],
  });
  const row = res.rows[0] as unknown as { data_json: string; updated_at: string } | undefined;
  if (!row) return { run: null, updatedAt: null };
  try {
    return { run: JSON.parse(row.data_json), updatedAt: row.updated_at };
  } catch {
    return { run: null, updatedAt: null };
  }
}

export async function saveGameArenaRun(
  user: TursoAuthUser,
  mode: string,
  body: { run?: unknown }
) {
  if (!mode || !body?.run || typeof body.run !== 'object') {
    throw Object.assign(new Error('ไม่พบข้อมูลรอบเกม'), { status: 400 });
  }
  const db = getTursoClient();
  const now = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO game_arena_runs (uid, mode, data_json, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(uid, mode) DO UPDATE SET data_json = excluded.data_json, updated_at = excluded.updated_at`,
    args: [user.uid, mode, assertJsonSize(body.run), now],
  });
  return { ok: true, updatedAt: now };
}

export async function clearGameArenaRun(user: TursoAuthUser, mode: string) {
  const db = getTursoClient();
  await db.execute({
    sql: 'DELETE FROM game_arena_runs WHERE uid = ? AND mode = ?',
    args: [user.uid, mode],
  });
  return { ok: true };
}
