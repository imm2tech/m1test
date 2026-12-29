import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';
import {
  DEFAULT_SECONDARY_ADMIN_PERMISSIONS,
  SECONDARY_ADMIN_PERMISSION_META,
  normalizeSecondaryAdminPermissions,
  resolveEffectiveAdminPermissions,
  sanitizeAdminLabel,
  type SecondaryAdminPermissionKey,
  type SecondaryAdminPermissions,
  type SecondaryAdminRecord,
} from '../src/lib/secondaryAdminTypes.ts';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

let hydratePromise: Promise<void> | null = null;

/**
 * Secondary-admin permissions used to live only in the ephemeral local
 * SQLite file, so every deploy/restart silently reset restrictions set by
 * the SUPER_ADMIN back to the all-true defaults. Turso is now the durable
 * store: saves write through, and the local table is hydrated from Turso
 * once per process (existing local rows are migrated up if Turso is empty).
 */
export function hydrateSecondaryAdminRecords(db: DatabaseSync): Promise<void> {
  if (!hydratePromise) {
    hydratePromise = (async () => {
      const tdb = getTursoClient();
      await ensureTursoSchema(tdb);
      const res = await tdb.execute(
        'SELECT uid, admin_label, permissions_json, updated_by, updated_at FROM secondary_admin_permissions'
      );
      if (res.rows.length === 0) {
        const local = listSecondaryAdminRecords(db);
        for (const rec of Object.values(local)) {
          await persistSecondaryAdminRecordToTurso(rec);
        }
        return;
      }
      const stmt = db.prepare(`
        INSERT INTO secondary_admin_permissions (uid, admin_label, permissions_json, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(uid) DO UPDATE SET
          admin_label = excluded.admin_label,
          permissions_json = excluded.permissions_json,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `);
      for (const row of res.rows) {
        stmt.run(
          String(row.uid),
          String(row.admin_label || ''),
          String(row.permissions_json || '{}'),
          String(row.updated_by || ''),
          String(row.updated_at || '')
        );
      }
    })().catch(() => {
      hydratePromise = null;
    });
  }
  return hydratePromise;
}

export async function persistSecondaryAdminRecordToTurso(
  record: SecondaryAdminRecord
): Promise<void> {
  const tdb = getTursoClient();
  await ensureTursoSchema(tdb);
  await tdb.execute({
    sql: `INSERT INTO secondary_admin_permissions (uid, admin_label, permissions_json, updated_by, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(uid) DO UPDATE SET
            admin_label = excluded.admin_label,
            permissions_json = excluded.permissions_json,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at`,
    args: [
      record.uid,
      record.adminLabel,
      JSON.stringify(record.permissions),
      record.updatedByUid,
      record.updatedAt,
    ],
  });
}

/** Durable permissions for one ADMIN from Turso; null = no record (defaults). */
export async function getSecondaryAdminPermissionsFromTurso(
  uid: string
): Promise<SecondaryAdminPermissions | null> {
  if (!VALID_UID_REGEX.test(uid)) return null;
  const tdb = getTursoClient();
  await ensureTursoSchema(tdb);
  const res = await tdb.execute({
    sql: 'SELECT permissions_json FROM secondary_admin_permissions WHERE uid = ?',
    args: [uid],
  });
  const row = res.rows[0];
  if (!row) return null;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(String(row.permissions_json || ''));
  } catch {
    parsed = null;
  }
  return normalizeSecondaryAdminPermissions(parsed, DEFAULT_SECONDARY_ADMIN_PERMISSIONS);
}

export function ensureSecondaryAdminTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS secondary_admin_permissions (
      uid TEXT PRIMARY KEY,
      admin_label TEXT NOT NULL DEFAULT '',
      permissions_json TEXT NOT NULL,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
  `);
  void hydrateSecondaryAdminRecords(db);
}

export function getSecondaryAdminRecord(db: DatabaseSync, uid: string): SecondaryAdminRecord | null {
  if (!VALID_UID_REGEX.test(uid)) return null;
  ensureSecondaryAdminTable(db);
  const row = db
    .prepare(
      'SELECT uid, admin_label, permissions_json, updated_by, updated_at FROM secondary_admin_permissions WHERE uid = ?'
    )
    .get(uid) as
    | {
        uid: string;
        admin_label: string;
        permissions_json: string;
        updated_by: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(row.permissions_json);
  } catch {
    parsed = null;
  }
  return {
    uid: row.uid,
    adminLabel: sanitizeAdminLabel(row.admin_label),
    permissions: normalizeSecondaryAdminPermissions(parsed, DEFAULT_SECONDARY_ADMIN_PERMISSIONS),
    updatedByUid: row.updated_by || '',
    updatedAt: row.updated_at || '',
  };
}

export function listSecondaryAdminRecords(db: DatabaseSync): Record<string, SecondaryAdminRecord> {
  ensureSecondaryAdminTable(db);
  const rows = db
    .prepare(
      'SELECT uid, admin_label, permissions_json, updated_by, updated_at FROM secondary_admin_permissions ORDER BY updated_at DESC LIMIT 200'
    )
    .all() as Array<{
    uid: string;
    admin_label: string;
    permissions_json: string;
    updated_by: string;
    updated_at: string;
  }>;
  const out: Record<string, SecondaryAdminRecord> = {};
  for (const row of rows) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.permissions_json);
    } catch {
      parsed = null;
    }
    out[row.uid] = {
      uid: row.uid,
      adminLabel: sanitizeAdminLabel(row.admin_label),
      permissions: normalizeSecondaryAdminPermissions(parsed, DEFAULT_SECONDARY_ADMIN_PERMISSIONS),
      updatedByUid: row.updated_by || '',
      updatedAt: row.updated_at || '',
    };
  }
  return out;
}

export function saveSecondaryAdminRecord(
  db: DatabaseSync,
  params: {
    uid: string;
    adminLabel?: string;
    permissions: Partial<SecondaryAdminPermissions>;
    updatedByUid: string;
  }
): SecondaryAdminRecord {
  if (!VALID_UID_REGEX.test(params.uid)) {
    throw new Error('รหัสผู้ใช้แอดมินรองไม่ถูกต้อง');
  }
  ensureSecondaryAdminTable(db);
  const existing = getSecondaryAdminRecord(db, params.uid);
  const cleanLabel =
    typeof params.adminLabel === 'string'
      ? sanitizeAdminLabel(params.adminLabel)
      : existing?.adminLabel ?? '';
  const mergedPermissions = normalizeSecondaryAdminPermissions(
    params.permissions,
    existing?.permissions ?? DEFAULT_SECONDARY_ADMIN_PERMISSIONS
  );
  const nowIso = new Date().toISOString();
  db.prepare(`
    INSERT INTO secondary_admin_permissions (uid, admin_label, permissions_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      admin_label = excluded.admin_label,
      permissions_json = excluded.permissions_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(params.uid, cleanLabel, JSON.stringify(mergedPermissions), params.updatedByUid, nowIso);

  const record: SecondaryAdminRecord = {
    uid: params.uid,
    adminLabel: cleanLabel,
    permissions: mergedPermissions,
    updatedByUid: params.updatedByUid,
    updatedAt: nowIso,
  };
  void persistSecondaryAdminRecordToTurso(record).catch(() => undefined);
  return record;
}

export function getEffectivePermissionsForPrincipal(
  db: DatabaseSync,
  principal: { id: string; role: string }
): {
  adminLabel: string;
  permissions: SecondaryAdminPermissions;
} {
  if (principal.role === 'SUPER_ADMIN') {
    return {
      adminLabel: 'แอดมินหลัก (SUPER_ADMIN)',
      permissions: resolveEffectiveAdminPermissions('SUPER_ADMIN'),
    };
  }
  if (principal.role === 'ADMIN') {
    const rec = getSecondaryAdminRecord(db, principal.id);
    return {
      adminLabel: rec?.adminLabel || 'แอดมินรอง (ADMIN)',
      permissions: resolveEffectiveAdminPermissions('ADMIN', rec?.permissions),
    };
  }
  return {
    adminLabel: '',
    permissions: resolveEffectiveAdminPermissions(principal.role),
  };
}

/**
 * Authoritative, fail-closed permission check for ADMIN principals.
 *
 * Turso is the durable store, so it is read on every check instead of
 * trusting the local SQLite copy (hydrated once per process and therefore
 * potentially stale). The local record is still consulted and the most
 * restrictive result wins: if a restriction was saved locally but its
 * write-through to Turso failed, the restriction still applies. If the
 * Turso lookup itself fails, the ADMIN is denied (503) rather than let
 * through — a restriction must never silently evaporate because the
 * permission store hiccuped. SUPER_ADMIN always passes; an ADMIN with no
 * record in either store keeps the legacy all-true defaults.
 */
export async function checkAdminPermissionAsync(
  db: DatabaseSync,
  principal: { id: string; role: string },
  permissionKey: SecondaryAdminPermissionKey
): Promise<{ allowed: true } | { allowed: false; status: number; error: string }> {
  if (principal.role === 'SUPER_ADMIN') {
    return { allowed: true };
  }
  if (principal.role !== 'ADMIN') {
    return { allowed: false, status: 403, error: 'ต้องมีสิทธิ์ผู้ดูแลระบบเท่านั้น' };
  }
  let tursoPerms: SecondaryAdminPermissions | null;
  try {
    tursoPerms = await getSecondaryAdminPermissionsFromTurso(principal.id);
  } catch {
    return {
      allowed: false,
      status: 503,
      error: 'ไม่สามารถยืนยันสิทธิ์แอดมินรองได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
    };
  }
  const localPerms = getSecondaryAdminRecord(db, principal.id)?.permissions ?? null;
  const denied =
    (tursoPerms !== null && !tursoPerms[permissionKey]) ||
    (localPerms !== null && !localPerms[permissionKey]);
  if (!denied) {
    return { allowed: true };
  }
  const meta = SECONDARY_ADMIN_PERMISSION_META.find((m) => m.key === permissionKey);
  return {
    allowed: false,
    status: 403,
    error: `บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์ "${meta?.labelTh ?? permissionKey}" จากแอดมินหลัก`,
  };
}

/**
 * Express middleware factory enforcing one secondary-admin permission.
 * Mount AFTER the router's own authentication + admin-role guard;
 * `getPrincipal` extracts that router's principal shape from the request.
 */
export function requireSecondaryPermission<Req extends Request>(
  db: DatabaseSync,
  permissionKey: SecondaryAdminPermissionKey,
  getPrincipal: (req: Req) => { id: string; role: string } | undefined
) {
  return async (req: Req, res: Response, next: NextFunction) => {
    const principal = getPrincipal(req);
    if (!principal) {
      return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อน' });
    }
    const check = await checkAdminPermissionAsync(db, principal, permissionKey);
    if (!check.allowed) {
      return res.status(check.status).json({ error: check.error });
    }
    return next();
  };
}
