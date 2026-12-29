#!/usr/bin/env node
/**
 * กู้คืนไฟล์สำรองจาก backup-turso.mjs ลงฐานข้อมูลไฟล์ท้องถิ่น/ฐานทดสอบ
 * ปฏิเสธการกู้ลง Turso จริง (libsql://) โดยเด็ดขาด — ใช้ซ้อมกู้เท่านั้น
 *
 * วิธีใช้:
 *   node scripts/restore-backup.mjs --from ~/m1test-backups/full-<เวลา> \
 *     --to file:/tmp/m1test-restore-test.db
 * ตรวจ checksum และจำนวนแถวเทียบ manifest ให้อัตโนมัติ
 */
import { createClient } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const fromIdx = args.indexOf('--from');
const toIdx = args.indexOf('--to');
if (fromIdx < 0 || toIdx < 0 || !args[fromIdx + 1] || !args[toIdx + 1]) {
  console.error('ใช้: node scripts/restore-backup.mjs --from <โฟลเดอร์สำรอง> --to file:<ไฟล์.db>');
  process.exit(1);
}
const fromDir = path.resolve(args[fromIdx + 1]);
const toUrl = args[toIdx + 1].trim();
if (!toUrl.startsWith('file:')) {
  console.error('ปฏิเสธ: กู้คืนได้เฉพาะฐานไฟล์ท้องถิ่น (file:...) ห้ามกู้ทับ Turso จริงด้วยสคริปต์นี้');
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(path.join(fromDir, 'manifest.json'), 'utf8'));
const client = createClient({ url: toUrl });
let failed = false;
for (const table of manifest.tables) {
  const payload = fs.readFileSync(path.join(fromDir, table.file), 'utf8');
  const digest = crypto.createHash('sha256').update(payload).digest('hex');
  if (digest !== table.sha256) {
    console.error(`${table.name}: checksum ไม่ตรง manifest — ไฟล์สำรองเสีย หยุดกู้ตารางนี้`);
    failed = true;
    continue;
  }
  const data = JSON.parse(payload);
  if (data.schema) {
    await client.execute(`DROP TABLE IF EXISTS "${table.name}"`);
    await client.execute(data.schema);
  }
  if (data.rows.length > 0) {
    const cols = data.columns;
    const placeholders = cols.map(() => '?').join(',');
    await client.batch(
      data.rows.map((row) => ({
        sql: `INSERT INTO "${table.name}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${placeholders})`,
        args: cols.map((c) => row[c] ?? null),
      })),
      'write'
    );
  }
  const count = await client.execute(`SELECT COUNT(*) AS n FROM "${table.name}"`);
  const restored = Number(count.rows[0].n);
  const ok = restored === table.rows;
  if (!ok) failed = true;
  console.log(`${table.name}: กู้ ${restored}/${table.rows} แถว ${ok ? '✓' : '✗ ไม่ตรง manifest'}`);
}
console.log(failed ? 'กู้คืนไม่สมบูรณ์ — ตรวจข้อความด้านบน' : 'กู้คืนครบทุกตาราง จำนวนแถวตรง manifest');
process.exit(failed ? 1 : 0);
