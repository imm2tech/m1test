#!/usr/bin/env node
/**
 * Restore-after-cutover import: sends a Firestore backup JSON to the
 * SUPER_ADMIN-only merge endpoint. Safe to run repeatedly (merge by id,
 * never overwrites newer Turso data). Do NOT run before the backup exists.
 *
 * Usage:
 *   M1TEST_BASE_URL=https://m1test.onrender.com \
 *   M1TEST_ID_TOKEN=<Firebase ID token of SUPER_ADMIN> \
 *   node scripts/import-firestore-backup.mjs backup.json
 *
 * Backup shape: { users: [], admins: [], studentStates: [], examHistory: [],
 *                 systemConfig: [], announcements: [],
 *                 mathFoundation: [], englishFoundation: [], scienceFoundation: [],
 *                 parentLinks: [], sharedQuestions: [] }
 * Foundation arrays are the Firestore math_foundation / english_foundation /
 * science_foundation collections; progress merges pass-by-pass with Turso.
 */
import fs from 'node:fs';

const file = process.argv[2];
const base = (process.env.M1TEST_BASE_URL || 'https://m1test.onrender.com').replace(/\/$/, '');
const token = process.env.M1TEST_ID_TOKEN || '';

if (!file || !token) {
  console.error('Usage: M1TEST_ID_TOKEN=<token> node scripts/import-firestore-backup.mjs backup.json');
  process.exit(1);
}

const payload = JSON.parse(fs.readFileSync(file, 'utf8'));
const res = await fetch(`${base}/api/admin/import-firestore`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify(payload),
});
const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error('Import failed:', res.status, data);
  process.exit(1);
}
console.log('Import counts:', data.counts);
