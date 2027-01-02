import type { DatabaseSync } from 'node:sqlite';
import type { NextFunction, Request, Response } from 'express';

/**
 * Self-measured bandwidth counters (estimate, not Render/Turso billing).
 * Deltas accumulate in memory and flush to SQLite at most once a minute;
 * the daily table is durable-mirrored to Turso (tiny: one row per day),
 * so totals survive restarts apart from the last unflushed minute.
 */
export type BandwidthCategory =
  | 'snapshot_upload'
  | 'snapshot_download'
  | 'heartbeat'
  | 'api_other'
  | 'turso_mirror'
  | 'turso_qc_override'
  | 'turso_other';

interface DayCounters {
  snapshotUploadCount: number; snapshotUploadBytes: number;
  snapshotDownloadCount: number; snapshotDownloadBytes: number;
  heartbeatCount: number; heartbeatBytes: number;
  apiOtherBytesIn: number; apiOtherBytesOut: number;
  tursoMirrorCount: number; tursoMirrorBytes: number;
  tursoQcCount: number; tursoQcBytes: number;
  tursoOtherCount: number; tursoOtherBytes: number;
}
const empty = (): DayCounters => ({
  snapshotUploadCount: 0, snapshotUploadBytes: 0,
  snapshotDownloadCount: 0, snapshotDownloadBytes: 0,
  heartbeatCount: 0, heartbeatBytes: 0,
  apiOtherBytesIn: 0, apiOtherBytesOut: 0,
  tursoMirrorCount: 0, tursoMirrorBytes: 0,
  tursoQcCount: 0, tursoQcBytes: 0,
  tursoOtherCount: 0, tursoOtherBytes: 0,
});

// Outbound bytes to Turso by durable table since this process booted, so
// the quota panel can name the mirror table actually burning bandwidth.
const outboundByTable = new Map<string, { count: number; bytes: number }>();
export function outboundByTableSinceBoot(): Array<{ table: string; count: number; bytes: number }> {
  return [...outboundByTable.entries()]
    .map(([table, v]) => ({ table, ...v }))
    .sort((a, b) => b.bytes - a.bytes);
}
export function recordTursoOutbound(
  category: 'turso_mirror' | 'turso_qc_override',
  bytes: number,
  table?: string,
): void {
  if (!Number.isFinite(bytes) || bytes <= 0) return;
  // Daily counters are recorded once at the Turso fetch layer
  // (tursoDb.closeFetch) for every outbound request; this call only
  // attributes bytes to a table for the quota panel ranking.
  void category;
  if (table) {
    const cur = outboundByTable.get(table) ?? { count: 0, bytes: 0 };
    cur.count += 1; cur.bytes += bytes;
    outboundByTable.set(table, cur);
  }
}

export function thaiDateKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

let pending = new Map<string, DayCounters>();
let flushTimer: ReturnType<typeof setInterval> | null = null;

export function ensureBandwidthTable(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS bandwidth_daily (
    date TEXT PRIMARY KEY,
    snapshot_upload_count INTEGER NOT NULL DEFAULT 0,
    snapshot_upload_bytes INTEGER NOT NULL DEFAULT 0,
    snapshot_download_count INTEGER NOT NULL DEFAULT 0,
    snapshot_download_bytes INTEGER NOT NULL DEFAULT 0,
    heartbeat_count INTEGER NOT NULL DEFAULT 0,
    heartbeat_bytes INTEGER NOT NULL DEFAULT 0,
    api_other_bytes_in INTEGER NOT NULL DEFAULT 0,
    api_other_bytes_out INTEGER NOT NULL DEFAULT 0,
    turso_mirror_count INTEGER NOT NULL DEFAULT 0,
    turso_mirror_bytes INTEGER NOT NULL DEFAULT 0,
    turso_qc_count INTEGER NOT NULL DEFAULT 0,
    turso_qc_bytes INTEGER NOT NULL DEFAULT 0,
    turso_other_count INTEGER NOT NULL DEFAULT 0,
    turso_other_bytes INTEGER NOT NULL DEFAULT 0
  )`);
  // Older local/hydrated tables predate the outbound columns.
  const cols = new Set(
    (db.prepare('PRAGMA table_info(bandwidth_daily)').all() as Array<{ name: string }>)
      .map((c) => c.name),
  );
  for (const col of ['turso_mirror_count', 'turso_mirror_bytes', 'turso_qc_count', 'turso_qc_bytes', 'turso_other_count', 'turso_other_bytes']) {
    if (!cols.has(col)) {
      db.exec(`ALTER TABLE bandwidth_daily ADD COLUMN ${col} INTEGER NOT NULL DEFAULT 0`);
    }
  }
}

export function recordBandwidth(
  category: BandwidthCategory, bytesIn: number, bytesOut: number,
  dateKey = thaiDateKey(),
): void {
  const c = pending.get(dateKey) ?? empty();
  if (category === 'snapshot_upload') { c.snapshotUploadCount += 1; c.snapshotUploadBytes += bytesIn; }
  else if (category === 'snapshot_download') { c.snapshotDownloadCount += 1; c.snapshotDownloadBytes += bytesOut; }
  else if (category === 'heartbeat') { c.heartbeatCount += 1; c.heartbeatBytes += bytesIn + bytesOut; }
  else if (category === 'turso_mirror') { c.tursoMirrorCount += 1; c.tursoMirrorBytes += bytesOut; }
  else if (category === 'turso_qc_override') { c.tursoQcCount += 1; c.tursoQcBytes += bytesOut; }
  else if (category === 'turso_other') { c.tursoOtherCount += 1; c.tursoOtherBytes += bytesOut; }
  else { c.apiOtherBytesIn += bytesIn; c.apiOtherBytesOut += bytesOut; }
  pending.set(dateKey, c);
}

export function flushBandwidth(db: DatabaseSync): void {
  if (pending.size === 0) return;
  ensureBandwidthTable(db);
  const stmt = db.prepare(`INSERT INTO bandwidth_daily
      (date, snapshot_upload_count, snapshot_upload_bytes, snapshot_download_count,
       snapshot_download_bytes, heartbeat_count, heartbeat_bytes,
       api_other_bytes_in, api_other_bytes_out,
       turso_mirror_count, turso_mirror_bytes, turso_qc_count, turso_qc_bytes,
       turso_other_count, turso_other_bytes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(date) DO UPDATE SET
      snapshot_upload_count = snapshot_upload_count + excluded.snapshot_upload_count,
      snapshot_upload_bytes = snapshot_upload_bytes + excluded.snapshot_upload_bytes,
      snapshot_download_count = snapshot_download_count + excluded.snapshot_download_count,
      snapshot_download_bytes = snapshot_download_bytes + excluded.snapshot_download_bytes,
      heartbeat_count = heartbeat_count + excluded.heartbeat_count,
      heartbeat_bytes = heartbeat_bytes + excluded.heartbeat_bytes,
      api_other_bytes_in = api_other_bytes_in + excluded.api_other_bytes_in,
      api_other_bytes_out = api_other_bytes_out + excluded.api_other_bytes_out,
      turso_mirror_count = turso_mirror_count + excluded.turso_mirror_count,
      turso_mirror_bytes = turso_mirror_bytes + excluded.turso_mirror_bytes,
      turso_qc_count = turso_qc_count + excluded.turso_qc_count,
      turso_qc_bytes = turso_qc_bytes + excluded.turso_qc_bytes,
      turso_other_count = turso_other_count + excluded.turso_other_count,
      turso_other_bytes = turso_other_bytes + excluded.turso_other_bytes`);
  for (const [date, c] of pending) {
    stmt.run(date, c.snapshotUploadCount, c.snapshotUploadBytes,
      c.snapshotDownloadCount, c.snapshotDownloadBytes,
      c.heartbeatCount, c.heartbeatBytes, c.apiOtherBytesIn, c.apiOtherBytesOut,
      c.tursoMirrorCount, c.tursoMirrorBytes, c.tursoQcCount, c.tursoQcBytes,
      c.tursoOtherCount, c.tursoOtherBytes);
  }
  pending = new Map();
}

function classify(method: string, path: string): BandwidthCategory {
  if (method === 'POST' && path === '/activity/snapshot') return 'snapshot_upload';
  if (method === 'GET' && /^\/admin\/activity\/snapshot\/[^/]+\/image$/.test(path)) return 'snapshot_download';
  if (method === 'POST' && path === '/activity/heartbeat') return 'heartbeat';
  return 'api_other';
}

export function createBandwidthMiddleware(db: DatabaseSync) {
  ensureBandwidthTable(db);
  if (!flushTimer) {
    flushTimer = setInterval(() => { try { flushBandwidth(db); } catch { /* retry next tick */ } }, 60_000);
    flushTimer.unref?.();
  }
  return (req: Request, res: Response, next: NextFunction) => {
    const category = classify(req.method, req.path);
    const bytesIn = Number(req.headers['content-length'] || 0) || 0;
    let bytesOut = 0;
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const count = (chunk: unknown) => {
      if (!chunk) return;
      bytesOut += typeof chunk === 'string' ? Buffer.byteLength(chunk)
        : Buffer.isBuffer(chunk) ? chunk.length
        : chunk instanceof Uint8Array ? chunk.byteLength : 0;
    };
    res.write = ((chunk: unknown, ...args: unknown[]) => {
      count(chunk);
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
    }) as typeof res.write;
    res.end = ((chunk?: unknown, ...args: unknown[]) => {
      if (chunk && typeof chunk !== 'function') count(chunk);
      return (origEnd as (...a: unknown[]) => Response)(chunk, ...args);
    }) as typeof res.end;
    res.on('finish', () => {
      // Only count successful snapshot transfers; other categories count all.
      if ((category === 'snapshot_upload' || category === 'snapshot_download') && res.statusCode >= 400) {
        recordBandwidth('api_other', bytesIn, bytesOut);
      } else {
        recordBandwidth(category, bytesIn, bytesOut);
      }
    });
    next();
  };
}

export interface BandwidthSummary {
  date: string; month: string; quotaBytes: number;
  today: DayCounters & { totalBytes: number };
  monthTotals: DayCounters & { totalBytes: number };
  monthPercentOfQuota: number;
  avgBytesPerDay: number;
  trailing7AvgBytesPerDay: number;
  trailing7Days: number;
  forecastMonthBytes: number;
  todayRateExceedsQuota: boolean;
  daysElapsedInMonth: number; daysInMonth: number;
  note: string;
}

const totalOf = (c: DayCounters) =>
  c.snapshotUploadBytes + c.snapshotDownloadBytes + c.heartbeatBytes +
  c.apiOtherBytesIn + c.apiOtherBytesOut +
  c.tursoMirrorBytes + c.tursoQcBytes + c.tursoOtherBytes;

export function bandwidthSummary(db: DatabaseSync, now = new Date()): BandwidthSummary {
  flushBandwidth(db);
  ensureBandwidthTable(db);
  const date = thaiDateKey(now);
  const month = date.slice(0, 7);
  const rows = db.prepare(
    'SELECT * FROM bandwidth_daily WHERE date LIKE ? ORDER BY date',
  ).all(`${month}-%`) as Array<Record<string, number | string>>;
  // Trailing completed days (may cross into last month) for a forecast
  // that does not multiply the 1st of the month by 31.
  const trailingRows = db.prepare(
    'SELECT * FROM bandwidth_daily WHERE date < ? ORDER BY date DESC LIMIT 7',
  ).all(date) as Array<Record<string, number | string>>;
  const sum = (list: typeof rows): DayCounters => {
    const c = empty();
    for (const r of list) {
      c.snapshotUploadCount += Number(r.snapshot_upload_count || 0);
      c.snapshotUploadBytes += Number(r.snapshot_upload_bytes || 0);
      c.snapshotDownloadCount += Number(r.snapshot_download_count || 0);
      c.snapshotDownloadBytes += Number(r.snapshot_download_bytes || 0);
      c.heartbeatCount += Number(r.heartbeat_count || 0);
      c.heartbeatBytes += Number(r.heartbeat_bytes || 0);
      c.apiOtherBytesIn += Number(r.api_other_bytes_in || 0);
      c.apiOtherBytesOut += Number(r.api_other_bytes_out || 0);
      c.tursoMirrorCount += Number(r.turso_mirror_count || 0);
      c.tursoMirrorBytes += Number(r.turso_mirror_bytes || 0);
      c.tursoQcCount += Number(r.turso_qc_count || 0);
      c.tursoQcBytes += Number(r.turso_qc_bytes || 0);
      c.tursoOtherCount += Number(r.turso_other_count || 0);
      c.tursoOtherBytes += Number(r.turso_other_bytes || 0);
    }
    return c;
  };
  const todayC = sum(rows.filter((r) => r.date === date));
  const monthC = sum(rows);
  const [y, m, d] = date.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const quotaBytes = 5 * 1024 * 1024 * 1024;
  const monthTotal = totalOf(monthC);
  const avg = d > 0 ? monthTotal / d : 0;
  const trailingTotals = trailingRows.map((r) => totalOf(sum([r])));
  const trailing7Avg = trailingTotals.length
    ? trailingTotals.reduce((a, b) => a + b, 0) / trailingTotals.length
    : 0;
  // Forecast = actual month-to-date + trailing-7-day average for the
  // remaining days. With no completed-day history yet, fall back to
  // today's actual only (no x31 extrapolation) and say so in the panel.
  const remainingDays = Math.max(0, daysInMonth - d);
  const forecast = trailingTotals.length
    ? monthTotal + trailing7Avg * remainingDays
    : monthTotal;
  return {
    date, month, quotaBytes,
    today: { ...todayC, totalBytes: totalOf(todayC) },
    monthTotals: { ...monthC, totalBytes: monthTotal },
    monthPercentOfQuota: (monthTotal / quotaBytes) * 100,
    avgBytesPerDay: Math.round(avg),
    trailing7AvgBytesPerDay: Math.round(trailing7Avg),
    trailing7Days: trailingTotals.length,
    forecastMonthBytes: Math.round(forecast),
    todayRateExceedsQuota: totalOf(todayC) * daysInMonth > quotaBytes,
    daysElapsedInMonth: d, daysInMonth,
    note: 'ค่าประมาณที่ระบบนับเองจากข้อมูล API ที่ผ่านเซิร์ฟเวอร์ ไม่ใช่ตัวเลขทางการของ Render/Turso (ไม่รวมไฟล์หน้าเว็บจาก Cloudflare, header และข้อมูลที่แคชในเบราว์เซอร์)',
  };
}
