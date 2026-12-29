#!/usr/bin/env node
/**
 * สำรองฐานข้อมูล Turso แบบอ่านอย่างเดียว (SELECT เท่านั้น ไม่เขียนอะไรกลับ)
 * export ทุกตารางเป็น JSON ต่อตาราง + manifest.json (จำนวนแถว, sha256, เวลา)
 *
 * วิธีใช้ (บนเครื่องที่มีสิทธิ์ Turso เท่านั้น):
 *   TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... \
 *     node scripts/backup-turso.mjs --out ~/m1test-backups
 *   เพิ่ม --questions-only เพื่อสำรองเฉพาะคลังข้อสอบ (protected_questions)
 *
 * ความปลอดภัย:
 * - โฟลเดอร์ปลายทางต้องอยู่นอก repo นี้ (กันเผลอ commit ข้อมูลจริง)
 * - ไม่พิมพ์ token/URL เต็มลง log หรือ manifest
 */
import { createClient } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const questionsOnly = args.includes('--questions-only');
if (outIdx < 0 || !args[outIdx + 1]) {
  console.error('ใช้: node scripts/backup-turso.mjs --out <โฟลเดอร์นอก repo> [--questions-only]');
  process.exit(1);
}
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outBase = path.resolve(args[outIdx + 1]);
if (outBase === repoRoot || outBase.startsWith(repoRoot + path.sep)) {
  console.error('ปฏิเสธ: โฟลเดอร์สำรองต้องอยู่นอก repo เพื่อไม่ให้ข้อมูลจริงหลุดเข้า git');
  process.exit(1);
}
const url = (process.env.TURSO_DATABASE_URL || '').trim();
const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim();
if (!url) {
  console.error('ต้องตั้ง TURSO_DATABASE_URL (และ TURSO_AUTH_TOKEN สำหรับ Turso จริง) ใน environment');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(outBase, `${questionsOnly ? 'questions' : 'full'}-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });

const client = createClient({ url, authToken: authToken || undefined });
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const tableRows = questionsOnly
  ? [{ name: 'protected_questions' }]
  : (
      await client.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
    ).rows;

const manifest = {
  createdAt: new Date().toISOString(),
  kind: questionsOnly ? 'questions-only' : 'full',
  source: url.startsWith('file:') ? 'local-file' : 'turso-remote',
  tables: [],
};
for (const { name } of tableRows) {
  const schema = await client.execute({
    sql: "SELECT sql FROM sqlite_master WHERE type='table' AND name = ?",
    args: [name],
  });
  const result = await client.execute(`SELECT * FROM "${name}"`);
  const rows = result.rows.map((row) => {
    const obj = {};
    result.columns.forEach((col, i) => {
      const value = row[i];
      obj[col] = value instanceof ArrayBuffer ? Buffer.from(value).toString('base64') : value;
    });
    return obj;
  });
  const payload = JSON.stringify(
    { table: name, schema: schema.rows[0]?.sql ?? null, columns: result.columns, rows },
    null,
    0
  );
  const file = `${name}.json`;
  fs.writeFileSync(path.join(outDir, file), payload);
  manifest.tables.push({ name, file, rows: rows.length, sha256: sha256(payload) });
  console.log(`${name}: ${rows.length} แถว`);
}
manifest.totalRows = manifest.tables.reduce((sum, t) => sum + t.rows, 0);
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`สำรองเสร็จ: ${outDir} (${manifest.tables.length} ตาราง, ${manifest.totalRows} แถว)`);
console.log('เก็บโฟลเดอร์นี้ไว้นอก repo และอย่า commit ข้อมูลจริงขึ้น git');
