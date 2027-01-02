import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { bandwidthSummary, outboundByTableSinceBoot, thaiDateKey } from './bandwidthStats.ts';
import { getTursoClient } from './tursoDb.ts';

/**
 * Admin quota dashboard. Measured values come from this process / local
 * SQLite / one bounded Turso metadata read when the panel is opened.
 * Billing totals that only the provider dashboard knows are reported as
 * used=null ("ไม่ทราบ") — never as a fake 0. Env values are never exposed,
 * only whether a named variable is configured.
 */
export type QuotaStatus = 'ok' | 'warn' | 'danger' | 'unknown';
/**
 * Where the `used` number comes from, shown as its own badge so it is
 * never confused with the ok/warn/danger status:
 * - measured: read directly from this process / DB metadata / ledger.
 * - app_estimate: counted by the app itself, approximate or partial
 *   (e.g. bandwidth, request counts, assumed single Turso database).
 * - unknown: only the provider dashboard knows; used is always null
 *   and no number is ever guessed.
 */
export type QuotaSourceKind = 'measured' | 'app_estimate' | 'unknown';
export interface QuotaItem {
  id: string;
  label: string;
  used: number | null;
  limit: number | null;
  unit: string;
  percent: number | null;
  remaining: number | null;
  resetLabel: string;
  source: string;
  sourceKind: QuotaSourceKind;
  status: QuotaStatus;
  detail: string;
}
export interface QuotaGroup { id: string; title: string; note: string; items: QuotaItem[] }
export interface QuotaDashboard {
  generatedAt: string;
  sourceSummary: { measured: number; appEstimate: number; unknown: number; total: number };
  dateKey: string;
  app: { version: string; revision: string; commit: string | null; uptimeSec: number; nodeEnv: string };
  groups: QuotaGroup[];
  envConfigured: Array<{ name: string; configured: boolean }>;
}

const GB = 1024 * 1024 * 1024;
const MB = 1024 * 1024;

export function quotaItem(
  partial: Omit<QuotaItem, 'percent' | 'remaining' | 'status'> & { status?: QuotaStatus },
): QuotaItem {
  const percent = partial.used !== null && partial.limit !== null && partial.limit > 0
    ? Math.round((partial.used / partial.limit) * 10000) / 100
    : null;
  const remaining = partial.used !== null && partial.limit !== null
    ? Math.max(0, partial.limit - partial.used)
    : null;
  const status = partial.status ?? (percent === null ? 'unknown'
    : percent >= 90 ? 'danger' : percent >= 70 ? 'warn' : 'ok');
  // A missing value is unknown no matter what the item declared
  // (e.g. Turso metadata read failed, no dist build, ledger unread):
  // the badge must never claim "measured" next to ไม่ทราบ.
  const sourceKind: QuotaSourceKind = partial.used === null ? 'unknown' : partial.sourceKind;
  return { ...partial, sourceKind, percent, remaining, status };
}

function nextMonthReset(dateKey: string): string {
  const [y, m] = dateKey.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return `รีเซ็ต ${next} (ต้นเดือนถัดไป)`;
}

function localSqliteBytes(db: DatabaseSync): { bytes: number | null; tables: number | null } {
  try {
    const pageCount = Number((db.prepare('PRAGMA page_count').get() as { page_count: number }).page_count);
    const pageSize = Number((db.prepare('PRAGMA page_size').get() as { page_size: number }).page_size);
    const tables = Number((db.prepare(
      "SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    ).get() as { c: number }).c);
    return { bytes: pageCount * pageSize, tables };
  } catch { return { bytes: null, tables: null }; }
}

function distStats(): { bytes: number | null; files: number | null; precacheEntries: number | null } {
  try {
    const dist = path.resolve(process.cwd(), 'dist');
    let bytes = 0; let files = 0; let precacheEntries: number | null = null;
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else {
          files += 1; bytes += fs.statSync(p).size;
          if (e.name === 'sw.js') {
            const sw = fs.readFileSync(p, 'utf8');
            precacheEntries = (sw.match(/"url":/g) || []).length || null;
          }
        }
      }
    };
    walk(dist);
    return { bytes, files, precacheEntries };
  } catch { return { bytes: null, files: null, precacheEntries: null }; }
}

async function tursoStats(): Promise<{
  configured: boolean; bytes: number | null; tables: number | null;
  rows: Array<{ table: string; rows: number }>; error: string | null;
}> {
  const configured = Boolean((process.env.TURSO_DATABASE_URL || '').trim());
  if (!configured) return { configured, bytes: null, tables: null, rows: [], error: null };
  try {
    const client = getTursoClient();
    const pc = await client.execute('PRAGMA page_count');
    const ps = await client.execute('PRAGMA page_size');
    const pageCount = Number(pc.rows[0]?.page_count ?? pc.rows[0]?.[0]);
    const pageSize = Number(ps.rows[0]?.page_size ?? ps.rows[0]?.[0]);
    const bytes = Number.isFinite(pageCount * pageSize) && pageCount > 0 ? pageCount * pageSize : null;
    const t = await client.execute(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    );
    const names = t.rows.map((r) => String(r.name ?? r[0]));
    const wanted = ['users', 'student_states', 'exam_history', 'exam_sessions', 'auth_sessions',
      'funlab_progress', 'game_arena_profiles', 'durable_rows', 'durable_snapshots',
      'protected_question_overrides', 'audit_logs', 'integrity_events'];
    const rows: Array<{ table: string; rows: number }> = [];
    for (const name of wanted.filter((n) => names.includes(n))) {
      const r = await client.execute(`SELECT COUNT(*) AS c FROM "${name}"`);
      rows.push({ table: name, rows: Number(r.rows[0]?.c ?? r.rows[0]?.[0] ?? 0) });
    }
    return { configured, bytes, tables: names.length, rows, error: null };
  } catch (err) {
    return { configured, bytes: null, tables: null, rows: [],
      error: err instanceof Error ? err.message.slice(0, 160) : 'อ่าน Turso ไม่สำเร็จ' };
  }
}

interface EconomyToday {
  maxCoins: number;
  maxXp: number;
  atCoinCap: number;
  atXpCap: number;
  users: number;
  source: string;
}

interface CoinLedgerRow {
  id?: unknown;
  user_id?: unknown;
  direction?: unknown;
  source_type?: unknown;
  delta_coins?: unknown;
  delta_xp?: unknown;
  created_at?: unknown;
}

function economyFromRows(
  rows: CoinLedgerRow[],
  startIso: string,
  endIso: string,
  source: string
): EconomyToday {
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const byUser = new Map<string, { coins: number; xp: number }>();
  for (const row of rows) {
    if (String(row.direction || '') !== 'EARN') continue;
    const sourceType = String(row.source_type || '');
    if (sourceType === 'legacy_wallet_migration' || sourceType === 'admin_reset') continue;
    const createdMs = Date.parse(String(row.created_at || ''));
    if (!Number.isFinite(createdMs) || createdMs < startMs || createdMs > endMs) continue;
    const userId = String(row.user_id || '');
    if (!userId) continue;
    const entry = byUser.get(userId) ?? { coins: 0, xp: 0 };
    entry.coins += Math.max(0, Number(row.delta_coins) || 0);
    entry.xp += Math.max(0, Number(row.delta_xp) || 0);
    byUser.set(userId, entry);
  }
  let maxCoins = 0;
  let maxXp = 0;
  let atCoinCap = 0;
  let atXpCap = 0;
  for (const entry of byUser.values()) {
    maxCoins = Math.max(maxCoins, entry.coins);
    maxXp = Math.max(maxXp, entry.xp);
    if (entry.coins >= 600) atCoinCap += 1;
    if (entry.xp >= 900) atXpCap += 1;
  }
  return { maxCoins, maxXp, atCoinCap, atXpCap, users: byUser.size, source };
}

function economyLocalRows(db: DatabaseSync, startIso: string, endIso: string): CoinLedgerRow[] {
  try {
    return db.prepare(
      `SELECT id, user_id, direction, source_type, delta_coins, delta_xp, created_at
       FROM user_coin_ledger
       WHERE created_at >= ? AND created_at <= ?`
    ).all(startIso, endIso) as unknown as CoinLedgerRow[];
  } catch {
    return [];
  }
}

/**
 * Today's coin/XP maxima. The durable copy lives in Turso
 * (durable_snapshots of user_coin_ledger, mirrored by
 * tursoDurableStore); the local SQLite table is ephemeral on Render
 * and reads empty after a deploy, which used to zero this panel.
 * Read Turso first, then merge any local rows that have not been
 * mirrored yet (deduplicated by ledger id, local copy wins).
 */
async function economyToday(db: DatabaseSync, dateKey: string): Promise<EconomyToday | null> {
  const start = new Date(`${dateKey}T00:00:00+07:00`).toISOString();
  const end = new Date(`${dateKey}T23:59:59.999+07:00`).toISOString();
  const localRows = economyLocalRows(db, start, end);
  const tursoConfigured = Boolean((process.env.TURSO_DATABASE_URL || '').trim());
  if (tursoConfigured) {
    try {
      const client = getTursoClient();
      const snap = await client.execute({
        sql: 'SELECT rows_json FROM durable_snapshots WHERE table_name = ? ORDER BY chunk_index ASC',
        args: ['user_coin_ledger'],
      });
      const merged = new Map<string, CoinLedgerRow>();
      let snapshotRows = 0;
      for (const chunk of snap.rows as unknown as Array<Record<string, unknown>>) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(chunk.rows_json || '[]'));
        } catch {
          continue;
        }
        if (!Array.isArray(parsed)) continue;
        for (const row of parsed as CoinLedgerRow[]) {
          snapshotRows += 1;
          const key = row.id ? `id:${String(row.id)}` : `row:${snapshotRows}`;
          merged.set(key, row);
        }
      }
      for (const row of localRows) {
        const key = row.id ? `id:${String(row.id)}` : `local:${merged.size}`;
        merged.set(key, row);
      }
      return economyFromRows(
        [...merged.values()],
        start,
        end,
        snapshotRows > 0
          ? 'บัญชีเหรียญถาวรใน Turso (durable_snapshots) รวมแถวในเครื่องที่ยังไม่ sync'
          : 'บัญชีเหรียญในเครื่อง (Turso ยังไม่มี snapshot ของวันนี้)'
      );
    } catch {
      // Turso read failed: local rows are the fallback below.
    }
  }
  try {
    return economyFromRows(localRows, start, end, 'บัญชีเหรียญในเครื่อง');
  } catch {
    return null;
  }
}

export async function buildQuotaDashboard(db: DatabaseSync, now = new Date()): Promise<QuotaDashboard> {
  const dateKey = thaiDateKey(now);
  const monthReset = nextMonthReset(dateKey);
  const bw = bandwidthSummary(db, now);
  const mem = process.memoryUsage();
  const cpu = process.cpuUsage();
  const uptimeSec = Math.round(process.uptime());
  const dist = distStats();
  const local = localSqliteBytes(db);
  const turso = await tursoStats();
  const eco = await economyToday(db, dateKey);
  const envNames = ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'SESSION_SECRET', 'PRETEST_PASS_SECRET',
    'GEMINI_API_KEY', 'APP_URL', 'DEPLOYMENT_OWNER_EMAIL', 'OWNER_SETUP_CODE',
    'INITIAL_SUPER_ADMIN_BOOTSTRAP_SECRET', 'AUTH_DB_PATH', 'DURABLE_MIRROR'];
  const geminiConfigured = Boolean((process.env.GEMINI_API_KEY || '').trim());
  const outboundTop = outboundByTableSinceBoot().slice(0, 5)
    .map((t) => `${t.table} ${(t.bytes / MB).toFixed(2)} MB/${t.count} ครั้ง`).join(' · ');
  const requestsToday = bw.today.snapshotUploadCount + bw.today.snapshotDownloadCount + bw.today.heartbeatCount;
  const rowsDetail = turso.rows.length
    ? turso.rows.map((r) => `${r.table} ${r.rows.toLocaleString('th-TH')} แถว`).join(' · ')
    : 'ยังอ่านจำนวนแถวรายตารางไม่ได้';

  const groups: QuotaGroup[] = [
    { id: 'render', title: 'Render (เว็บเซิร์ฟเวอร์)', note: 'เพดานที่แสดงคือแผน Free/Hobby ถ้าเปลี่ยนเป็นแผนเสียเงิน ตัวเลขเพดานจริงให้ยึด Render dashboard ยอด billing จริงระบบดึงเองไม่ได้', items: [
      quotaItem({ id: 'render-bandwidth', sourceKind: 'app_estimate', label: 'Bandwidth เดือนนี้ (ระบบนับเองโดยประมาณ)', used: bw.monthTotals.totalBytes, limit: 5 * GB, unit: 'bytes', resetLabel: monthReset, source: 'ตัวนับในแอป (bandwidth_daily) ไม่ใช่ยอดทางการของ Render', status: bw.todayRateExceedsQuota ? 'warn' : undefined, detail: `วันนี้ ${(bw.today.totalBytes / MB).toFixed(2)} MB (ภาพขึ้น ${(bw.today.snapshotUploadBytes / MB).toFixed(2)} MB · ภาพลง ${(bw.today.snapshotDownloadBytes / MB).toFixed(2)} MB · heartbeat ${(bw.today.heartbeatBytes / MB).toFixed(2)} MB · API อื่น ${((bw.today.apiOtherBytesIn + bw.today.apiOtherBytesOut) / MB).toFixed(2)} MB · ส่งไป Turso mirror ${(bw.today.tursoMirrorBytes / MB).toFixed(2)} MB/${bw.today.tursoMirrorCount} ครั้ง · QC override ${(bw.today.tursoQcBytes / MB).toFixed(2)} MB/${bw.today.tursoQcCount} ครั้ง · เดือนนี้ mirror ${(bw.monthTotals.tursoMirrorBytes / MB).toFixed(2)} MB QC ${(bw.monthTotals.tursoQcBytes / MB).toFixed(2)} MB · Turso อื่นวันนี้ ${(bw.today.tursoOtherBytes / MB).toFixed(2)} MB/${bw.today.tursoOtherCount} ครั้ง${outboundTop ? ` · ตารางที่ส่งมากสุดตั้งแต่เปิดเครื่อง: ${outboundTop}` : ''}) · ${bw.trailing7Days > 0 ? `เฉลี่ย 7 วันล่าสุด ${(bw.trailing7AvgBytesPerDay / MB).toFixed(2)} MB/วัน (${bw.trailing7Days} วัน) · คาดการณ์สิ้นเดือน ${(bw.forecastMonthBytes / GB).toFixed(2)} GB` : 'ยังไม่มีข้อมูลวันก่อนหน้า คาดการณ์สิ้นเดือนยังไม่แสดงแบบขยายวันเดียว'}${bw.todayRateExceedsQuota ? ' · ⚠️ อัตราวันนี้ถ้าใช้เท่านี้ทุกวันจะเกินเพดาน 5 GB' : ''} · ${bw.note}` }),
      quotaItem({ id: 'render-instance-hours', sourceKind: 'unknown', label: 'ชั่วโมง instance ต่อเดือน (Free)', used: null, limit: 750, unit: 'ชั่วโมง', resetLabel: monthReset, source: 'Render dashboard เท่านั้น', detail: `โปรเซสปัจจุบันทำงานต่อเนื่อง ${uptimeSec.toLocaleString('th-TH')} วินาที แต่ยอดสะสมทั้ง workspace เดือนนี้แอปไม่ทราบ` }),
      quotaItem({ id: 'render-build-minutes', sourceKind: 'unknown', label: 'Build minutes ต่อเดือน (Hobby)', used: null, limit: 500, unit: 'นาที', resetLabel: monthReset, source: 'Render dashboard เท่านั้น', detail: 'จำนวน deploy/build ที่ใช้ไปจริงแอปไม่ทราบ' }),
      quotaItem({ id: 'render-memory', sourceKind: 'measured', label: 'หน่วยความจำโปรเซสตอนนี้ (RSS) เทียบเพดาน Free 512 MB', used: mem.rss, limit: 512 * MB, unit: 'bytes', resetLabel: 'ค่าขณะนี้ ไม่รีเซ็ต', source: 'วัดจากโปรเซส Node', detail: `heap ใช้ ${(mem.heapUsed / MB).toFixed(1)} MB / heap รวม ${(mem.heapTotal / MB).toFixed(1)} MB · external ${(mem.external / MB).toFixed(1)} MB` }),
      quotaItem({ id: 'render-cpu', sourceKind: 'measured', label: 'เวลา CPU สะสมของโปรเซสนี้ (Free 0.1 CPU)', used: Math.round((cpu.user + cpu.system) / 1e6), limit: null, unit: 'วินาที CPU', resetLabel: 'เริ่มนับใหม่ทุก deploy/restart', source: 'วัดจากโปรเซส Node', detail: `load average 1/5/15 นาที ${os.loadavg().map((n) => n.toFixed(2)).join(' / ')} · uptime ${uptimeSec.toLocaleString('th-TH')} วินาที` }),
      quotaItem({ id: 'render-requests', sourceKind: 'app_estimate', label: 'คำขอที่นับได้วันนี้ (ภาพหน้าจอ+heartbeat)', used: requestsToday, limit: null, unit: 'ครั้ง', resetLabel: 'รีเซ็ตเที่ยงคืนเวลาไทย', source: 'ตัวนับในแอป', detail: `ภาพส่งขึ้น ${bw.today.snapshotUploadCount} · แอดมินดาวน์โหลดภาพ ${bw.today.snapshotDownloadCount} · heartbeat ${bw.today.heartbeatCount} · API อื่นนับเฉพาะไบต์ ไม่นับจำนวนครั้ง` }),
      quotaItem({ id: 'session-secret', sourceKind: 'measured', label: 'SESSION_SECRET บน Render', used: (process.env.SESSION_SECRET || '').trim() ? 1 : 0, limit: 1, unit: 'ตั้งค่าแล้ว', resetLabel: 'ไม่รีเซ็ต', source: 'ตรวจเฉพาะว่าตั้งค่าหรือไม่ ไม่แสดงค่า', status: (process.env.SESSION_SECRET || '').trim() ? 'ok' : 'warn', detail: (process.env.SESSION_SECRET || '').trim() ? 'ตั้งค่าแล้ว แยกหมุนกุญแจเซสชันได้อิสระ' : '⚠️ ยังไม่ตั้ง SESSION_SECRET ระบบยังทำงานโดยใช้ PRETEST_PASS_SECRET แทนชั่วคราว ควรตั้งค่าแยกบน Render (Environment) เป็นข้อความสุ่มยาว แล้ว deploy ใหม่ เด็กอาจต้องล็อกอินใหม่หนึ่งครั้งหลังเปลี่ยนกุญแจ' }),
      quotaItem({ id: 'bundle-size', sourceKind: 'measured', label: 'ขนาดไฟล์เว็บที่ build แล้ว (dist ทั้งหมด)', used: dist.bytes, limit: null, unit: 'bytes', resetLabel: 'เปลี่ยนทุก deploy', source: 'วัดจากไฟล์บนเซิร์ฟเวอร์', detail: dist.files === null ? 'ไม่พบโฟลเดอร์ dist (อาจรันโหมดพัฒนา)' : `${dist.files} ไฟล์ · precache ใน service worker ${dist.precacheEntries ?? 'ไม่ทราบ'} รายการ · ไฟล์ต่อรายการเพดานแคช 6 MB ตาม vite config` }),
    ]},
    { id: 'turso', title: 'Turso (ฐานข้อมูลหลัก)', note: 'เพดานแผน Free: 100 ฐานข้อมูล · พื้นที่ 5 GB · อ่าน 500 ล้านแถว/เดือน · เขียน 10 ล้านแถว/เดือน · sync 3 GB/เดือน ยอดอ่าน/เขียน/sync จริงต้องดู Turso dashboard', items: [
      quotaItem({ id: 'turso-storage', sourceKind: 'measured', label: 'พื้นที่ฐานข้อมูลที่ใช้ (ประมาณจาก page_count × page_size)', used: turso.bytes, limit: 5 * GB, unit: 'bytes', resetLabel: 'ไม่รีเซ็ต เป็นพื้นที่สะสม', source: 'อ่าน metadata จาก Turso ตอนเปิดแผง', detail: turso.error ? `อ่านไม่สำเร็จ: ${turso.error}` : turso.configured ? `ตารางทั้งหมด ${turso.tables ?? 'ไม่ทราบ'} ตาราง` : 'ไม่ได้ตั้งค่า TURSO_DATABASE_URL ใช้ไฟล์ในเครื่องแทน' }),
      quotaItem({ id: 'turso-databases', sourceKind: 'app_estimate', label: 'จำนวนฐานข้อมูล', used: turso.configured ? 1 : null, limit: 100, unit: 'ฐานข้อมูล', resetLabel: 'เพดานจำนวน ไม่รีเซ็ต', source: 'แอปเชื่อมฐานข้อมูลเดียวตาม env', detail: 'ถ้าองค์กรมีฐานข้อมูลอื่นนอกแอปนี้ แอปไม่ทราบ ต้องดู Turso dashboard' }),
      quotaItem({ id: 'turso-rows-read', sourceKind: 'unknown', label: 'แถวที่อ่านเดือนนี้', used: null, limit: 500_000_000, unit: 'แถว', resetLabel: monthReset, source: 'Turso dashboard เท่านั้น', detail: rowsDetail }),
      quotaItem({ id: 'turso-rows-written', sourceKind: 'unknown', label: 'แถวที่เขียนเดือนนี้', used: null, limit: 10_000_000, unit: 'แถว', resetLabel: monthReset, source: 'Turso dashboard เท่านั้น', detail: 'รวมการเขียน index ตามวิธีนับของ Turso' }),
      quotaItem({ id: 'turso-sync', sourceKind: 'unknown', label: 'ปริมาณ sync เดือนนี้', used: null, limit: 3 * GB, unit: 'bytes', resetLabel: monthReset, source: 'Turso dashboard เท่านั้น', detail: 'แอปใช้การเชื่อมต่อระยะไกล ไม่ได้ใช้ embedded replica sync โดยตรง' }),
    ]},
    { id: 'github', title: 'GitHub (โค้ดและ CI)', note: 'แอปบน Render ไม่ได้เรียก GitHub API เอง ตัวเลขใช้จริงต้องดู GitHub billing/settings', items: [
      quotaItem({ id: 'github-actions', sourceKind: 'unknown', label: 'GitHub Actions นาที Linux (แผน Free repo ส่วนตัว)', used: null, limit: 2000, unit: 'นาที/เดือน', resetLabel: monthReset, source: 'GitHub billing เท่านั้น', detail: 'มี workflow ci.yml 1 ไฟล์ ถ้า repo เป็นสาธารณะ runner มาตรฐานไม่คิดนาทีโควตานี้' }),
      quotaItem({ id: 'github-api', sourceKind: 'unknown', label: 'GitHub API rate limit (ผู้ใช้ที่ล็อกอิน)', used: null, limit: 5000, unit: 'คำขอ/ชั่วโมง', resetLabel: 'รีเซ็ตทุกชั่วโมงตาม token', source: 'GitHub API headers ตอนเรียกจริง', detail: 'การ push/deploy จากเครื่องมือภายนอกใช้โควตานี้ แอปเด็กไม่ได้ใช้' }),
      quotaItem({ id: 'github-artifacts', sourceKind: 'unknown', label: 'พื้นที่ artifact ของ Actions (แผน Free)', used: null, limit: 500 * MB, unit: 'bytes', resetLabel: 'พื้นที่สะสม ลบตามอายุ artifact', source: 'GitHub billing เท่านั้น', detail: 'cache ต่อ repo เพดาน 10 GB' }),
    ]},
    { id: 'google', title: 'Google / Firebase / Gemini', note: 'Firestore เป็นระบบเดิมสำหรับกู้ข้อมูล Google Drive/Sheets ใช้สิทธิ์บัญชีผู้ใช้ในเบราว์เซอร์ Gemini ใช้เฉพาะนำเข้า/สร้างข้อสอบฝั่งแอดมิน', items: [
      quotaItem({ id: 'firestore-reads', sourceKind: 'unknown', label: 'Firestore อ่านเอกสารต่อวัน (Free)', used: null, limit: 50_000, unit: 'ครั้ง/วัน', resetLabel: 'รีเซ็ตเที่ยงคืนเวลาแปซิฟิก', source: 'Firebase console เท่านั้น (ตัวนับในเบราว์เซอร์นับเฉพาะเครื่องนั้น)', detail: 'เขียน/ลบเพดานอย่างละ 20,000 ครั้ง/วัน · พื้นที่ 1 GiB · egress 10 GiB/เดือน' }),
      quotaItem({ id: 'gemini', sourceKind: 'unknown', label: 'Gemini API', used: null, limit: null, unit: 'คำขอ', resetLabel: 'ตามรุ่นโมเดลและระดับบัญชี', source: geminiConfigured ? 'ตั้งค่า GEMINI_API_KEY แล้ว แต่ยอดใช้จริงดู Google AI Studio/Cloud console' : 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY', detail: 'เพดานขึ้นกับโมเดลและ tier จึงไม่ใส่ตัวเลขเดา' }),
      quotaItem({ id: 'google-workspace', sourceKind: 'unknown', label: 'Google Drive / Sheets API', used: null, limit: null, unit: 'คำขอ', resetLabel: 'ตามโควตาโปรเจกต์ Google Cloud', source: 'Google Cloud console เท่านั้น', detail: 'สิทธิ์ที่ใช้ drive.file และ spreadsheets ผ่านบัญชีผู้ใช้ ไม่มี env ฝั่งเซิร์ฟเวอร์ให้วัด' }),
    ]},
    { id: 'local', title: 'พื้นที่ในเครื่องและแคชเบราว์เซอร์', note: 'SQLite ในเครื่องบน Render เป็นข้อมูลชั่วคราว หายเมื่อ deploy/restart ข้อมูลถาวรอยู่ Turso', items: [
      quotaItem({ id: 'local-sqlite', sourceKind: 'measured', label: 'ขนาด SQLite ชั่วคราวในเครื่อง', used: local.bytes, limit: null, unit: 'bytes', resetLabel: 'หาย/สร้างใหม่เมื่อ deploy', source: 'PRAGMA ของฐานข้อมูลในเครื่อง', detail: `ตารางในเครื่อง ${local.tables ?? 'ไม่ทราบ'} ตาราง` }),
      quotaItem({ id: 'pwa-cache', sourceKind: 'measured', label: 'PWA precache', used: dist.precacheEntries, limit: null, unit: 'รายการ', resetLabel: 'อัปเดตเมื่อมีเวอร์ชันใหม่', source: 'service worker ของ build ปัจจุบัน', detail: 'เพดานไฟล์ต่อรายการ 6 MB · แคชจริงในเครื่องเด็กแต่ละเครื่องแอปวัดจากเซิร์ฟเวอร์ไม่ได้' }),
    ]},
    { id: 'economy', title: 'โควตาในระบบ (เหรียญ/XP รายวัน)', note: 'แยกจากโควตาบริการภายนอก เป็นเพดานรางวัลต่อเด็กต่อวัน', items: [
      quotaItem({ id: 'coins-today-max', sourceKind: 'measured', label: 'เหรียญสูงสุดที่เด็กหนึ่งคนได้วันนี้ เทียบเพดาน 600/วัน', used: eco?.maxCoins ?? null, limit: 600, unit: 'เหรียญ', resetLabel: 'รีเซ็ตเที่ยงคืนเวลาไทย', source: eco ? `${eco.source} (ไม่รวมการย้ายยอดเดิม/แอดมินปรับยอด)` : 'บัญชีเหรียญในระบบ', detail: eco ? `เด็กที่มีรายได้วันนี้ ${eco.users} คน · ถึงเพดานแล้ว ${eco.atCoinCap} คน` : 'อ่านบัญชีเหรียญไม่ได้' }),
      quotaItem({ id: 'xp-today-max', sourceKind: 'measured', label: 'XP สูงสุดที่เด็กหนึ่งคนได้วันนี้ เทียบเพดาน 900/วัน', used: eco?.maxXp ?? null, limit: 900, unit: 'XP', resetLabel: 'รีเซ็ตเที่ยงคืนเวลาไทย', source: eco ? eco.source : 'บัญชีเหรียญในระบบ', detail: eco ? `ถึงเพดานแล้ว ${eco.atXpCap} คน` : 'อ่านบัญชีเหรียญไม่ได้' }),
    ]},
  ];

  const allItems = groups.flatMap((g) => g.items);
  return {
    generatedAt: now.toISOString(),
    sourceSummary: {
      measured: allItems.filter((i) => i.sourceKind === 'measured').length,
      appEstimate: allItems.filter((i) => i.sourceKind === 'app_estimate').length,
      unknown: allItems.filter((i) => i.sourceKind === 'unknown').length,
      total: allItems.length,
    },
    dateKey,
    app: {
      version: process.env.npm_package_version || 'ไม่ทราบ',
      revision: process.env.APP_REVISION || 'rev.22',
      commit: (process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || null,
      uptimeSec,
      nodeEnv: process.env.NODE_ENV || 'ไม่ทราบ',
    },
    groups,
    envConfigured: envNames.map((name) => ({ name, configured: Boolean((process.env[name] || '').trim()) })),
  };
}
