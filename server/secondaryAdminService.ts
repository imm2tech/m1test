import type { DatabaseSync } from 'node:sqlite';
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

const VALID_UID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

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

  return {
    uid: params.uid,
    adminLabel: cleanLabel,
    permissions: mergedPermissions,
    updatedByUid: params.updatedByUid,
    updatedAt: nowIso,
  };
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

export function checkAdminPermission(
  db: DatabaseSync,
  principal: { id: string; role: string },
  permissionKey: SecondaryAdminPermissionKey
): { allowed: true } | { allowed: false; error: string } {
  if (principal.role === 'SUPER_ADMIN') {
    return { allowed: true };
  }
  if (principal.role !== 'ADMIN') {
    return { allowed: false, error: 'ต้องมีสิทธิ์ผู้ดูแลระบบเท่านั้น' };
  }
  const { permissions } = getEffectivePermissionsForPrincipal(db, principal);
  if (permissions[permissionKey]) {
    return { allowed: true };
  }
  const meta = SECONDARY_ADMIN_PERMISSION_META.find((m) => m.key === permissionKey);
  return {
    allowed: false,
    error: `บัญชีแอดมินรองของคุณไม่ได้รับสิทธิ์ "${meta?.labelTh ?? permissionKey}" จากแอดมินหลัก`,
  };
}
