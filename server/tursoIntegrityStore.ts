import type { Client } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';

export interface IntegrityEventRow {
  id: string;
  uid: string;
  sessionId: string;
  mode: string;
  eventType: string;
  reasonCode: string | null;
  detail: string;
  countsJson: string;
  createdAt: string;
}

export async function recordIntegrityEvent(
  row: IntegrityEventRow,
  db: Client = getTursoClient()
): Promise<void> {
  await ensureTursoSchema(db);
  await db.execute({
    sql: `INSERT OR IGNORE INTO integrity_events
      (id, uid, session_id, mode, event_type, reason_code, detail, counts_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [row.id, row.uid, row.sessionId, row.mode, row.eventType, row.reasonCode, row.detail, row.countsJson, row.createdAt],
  });
}

export async function listIntegrityEvents(
  limit = 100,
  db: Client = getTursoClient()
): Promise<Array<Record<string, unknown>>> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: `SELECT e.id, e.uid, e.session_id, e.mode, e.event_type, e.reason_code,
                 e.detail, e.counts_json, e.created_at,
                 u.display_name, u.username, u.grade_level,
                 (SELECT COUNT(*) FROM integrity_events e2 WHERE e2.uid = e.uid AND e2.event_type = 'integrity_cancel') AS cancel_total
          FROM integrity_events e
          LEFT JOIN users u ON u.uid = e.uid
          ORDER BY e.created_at DESC
          LIMIT ?`,
    args: [Math.max(1, Math.min(500, Math.floor(limit)))],
  });
  return res.rows.map((r) => ({ ...(r as Record<string, unknown>) }));
}

/** เหตุการณ์ทั้งหมดของชุดเดียว (ใช้ตรวจตัวนับซ้ำก่อนบันทึกผ่าน Fun Lab) */
export async function listIntegrityEventsBySession(
  sessionId: string,
  db: Client = getTursoClient()
): Promise<Array<Record<string, unknown>>> {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: `SELECT id, uid, session_id, mode, event_type, reason_code,
                 detail, counts_json, created_at
          FROM integrity_events
          WHERE session_id = ?
          ORDER BY created_at ASC
          LIMIT 200`,
    args: [sessionId],
  });
  return res.rows.map((r) => ({ ...(r as Record<string, unknown>) }));
}
