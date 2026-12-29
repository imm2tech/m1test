import type { Client } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { hashPassword, verifyPassword } from './authCrypto.ts';
import type { TursoAuthUser } from './tursoStore.ts';

const KEY = 'offline_access';
async function read(db: Client) {
  await ensureTursoSchema(db);
  const res = await db.execute({ sql: 'SELECT value_json FROM system_config WHERE key = ?', args: [KEY] });
  if (!res.rows[0]) return null;
  try { return JSON.parse(String(res.rows[0].value_json)) as { hash: string; salt: string; updatedAt?: string }; }
  catch { return null; }
}
export async function getOfflineAccessStatus(db: Client = getTursoClient()) {
  const rec = await read(db);
  return { configured: Boolean(rec?.hash) };
}
export async function setOfflineAccessCode(actor: TursoAuthUser, code: string, db: Client = getTursoClient()) {
  const clean = String(code || '').trim();
  if (clean.length < 6 || clean.length > 32) throw new Error('รหัสออฟไลน์ต้องมี 6–32 ตัวอักษร (รหัสเดียวกันใช้เข้ารหัสชุดข้อสอบและเปิดเฉลย)');
  const { hash, salt } = await hashPassword(clean); // scrypt, never store plaintext
  await ensureTursoSchema(db);
  await db.execute({
    sql: `INSERT INTO system_config (key, value_json, updated_by_uid, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by_uid = excluded.updated_by_uid, updated_at = excluded.updated_at`,
    args: [KEY, JSON.stringify({ hash, salt, updatedAt: new Date().toISOString() }), actor.id, new Date().toISOString()],
  });
  return { ok: true, configured: true };
}
export async function verifyOfflineAccessCode(code: string, db: Client = getTursoClient()): Promise<'ok' | 'wrong' | 'not_configured'> {
  const rec = await read(db);
  if (!rec?.hash || !rec?.salt) return 'not_configured';
  return (await verifyPassword(String(code || '').trim(), rec.hash, rec.salt)) ? 'ok' : 'wrong';
}
