/**
 * Backup / restore / sub-admin guard tests (สาย C).
 * Run: npx tsx scripts/backupAdminGuardTests.ts
 * Uses an in-memory libSQL database only — never touches real Turso
 * or real student data.
 */
import assert from 'node:assert/strict';
import { createClient } from '@libsql/client';
import {
  buildBackupSnapshot,
  createInitialDatabase,
  preserveSecretsOnRestore,
  stripSecretsFromBackupValue,
} from '../src/lib/storageEngine.ts';
import {
  adminGetSecuritySummary,
  adminSetUserAdminHidden,
  assertCanSetAdminHidden,
  summarizeAdminSecurityUsers,
} from '../server/tursoAdminStore.ts';
import { importFirestoreBackup } from '../server/tursoStore.ts';
import { ensureTursoSchema } from '../server/tursoDb.ts';

let passed = 0;
function ok(name: string) {
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
}

async function main() {
  // 1) Backup snapshot carries no password / PIN / admin hash anywhere.
  const db = createInitialDatabase();
  db.profile.parentPin = '9876';
  db.adminSecurity.pinHash = 'deadbeefcafe';
  (db.profile as unknown as Record<string, unknown>).password = 'hunter2-secret';
  const snap = await buildBackupSnapshot(db, 'local');
  for (const leaked of ['9876', 'deadbeefcafe', 'hunter2-secret', 'parentPin', 'adminSecurity', 'pinHash']) {
    assert.ok(!snap.payloadJson.includes(leaked), `backup leaked ${leaked}`);
  }
  const payload = JSON.parse(snap.payloadJson) as Record<string, unknown>;
  assert.equal(payload.sensitiveFieldsOmitted, true);
  assert.ok(String(payload.restoreNoteTh).includes('ไม่มีรหัสผ่าน'));
  ok('buildBackupSnapshot excludes password, parentPin and adminSecurity');

  // Deep strip used by the Firestore restore download/merge payload.
  const stripped = stripSecretsFromBackupValue({
    users: [{ uid: 'u1', password_hash: 'x', profile: { parentPin: '1111', name: 'เด็ก' } }],
    mustChangePassword: true,
  });
  assert.deepEqual(stripped, {
    users: [{ uid: 'u1', profile: { name: 'เด็ก' } }],
    mustChangePassword: true,
  });
  ok('stripSecretsFromBackupValue removes nested secrets, keeps harmless flags');

  // 2) Restore keeps the current PIN/admin security, even from an old
  // backup that still contains different secrets.
  const restored = preserveSecretsOnRestore(
    { profile: { ...db.profile, parentPin: '2468' }, adminSecurity: db.adminSecurity },
    { profile: { name: 'ชื่อจากไฟล์สำรอง', parentPin: '0000' } as never }
  );
  assert.equal(restored.profile.parentPin, '2468');
  assert.equal(restored.profile.name, 'ชื่อจากไฟล์สำรอง');
  assert.equal(restored.adminSecurity.pinHash, 'deadbeefcafe');
  assert.equal(restored.parentPinPreserved, true);
  assert.ok(restored.noteTh.includes('คง PIN เดิม'));
  const noPin = preserveSecretsOnRestore(
    { profile: { ...db.profile, parentPin: '' }, adminSecurity: db.adminSecurity },
    { profile: {} }
  );
  assert.equal(noPin.parentPinResetToDefault, true);
  assert.ok(noPin.noteTh.includes('1234'));
  ok('restore preserves current parentPin/adminSecurity and says so');

  // 3) Sub-admin cannot hide the main admin / owner (server rule),
  // but normal work still works: hide students/test, self-hide, unhide.
  const sub = { id: 'sub1', role: 'ADMIN' as const };
  const main = { id: 'main1', role: 'SUPER_ADMIN' as const, email: 'owner@example.test' };
  assert.throws(() => assertCanSetAdminHidden(sub, main, true, false), /แอดมินหลัก/);
  assert.throws(
    () => assertCanSetAdminHidden(sub, { id: 'x', role: 'ADMIN', email: 'o@e' }, true, true),
    /เจ้าของระบบ/
  );
  assertCanSetAdminHidden(main, main, true, true); // self-hide allowed
  assertCanSetAdminHidden(sub, main, false, true); // unhide always allowed
  assertCanSetAdminHidden(sub, { id: 'st1', role: 'STUDENT', email: '' }, true, false);
  ok('assertCanSetAdminHidden blocks hiding SUPER_ADMIN/owner only');

  // 4) Hidden accounts are separate, never double-counted.
  const summary = summarizeAdminSecurityUsers(
    [
      { id: 'a', role: 'STUDENT', status: 'ACTIVE', adminHidden: false },
      { id: 'b', role: 'STUDENT', status: 'SUSPENDED', adminHidden: false },
      { id: 'c', role: 'STUDENT', status: 'ACTIVE', adminHidden: true },
      { id: 'd', role: 'SUPER_ADMIN', status: 'ACTIVE', adminHidden: true },
    ],
    [
      { parentUid: 'p1', studentUid: 'a', status: 'ACTIVE' },
      { parentUid: 'p2', studentUid: 'c', status: 'ACTIVE' },
    ]
  ).summary;
  assert.equal(summary.totalUsers, 2);
  assert.equal(summary.hiddenUsers, 2);
  assert.equal(summary.totalUsersIncludingHidden, 4);
  assert.equal(summary.suspendedUsers, 1);
  assert.equal(summary.activeLinks, 1);
  assert.equal(summary.roleCounts.find((r) => r.role === 'STUDENT')?.count, 2);
  assert.equal(summary.hiddenRoleCounts.find((r) => r.role === 'SUPER_ADMIN')?.count, 1);
  ok('security summary counts visible only, hidden reported separately');

  // 5) Temp-database integration: Firestore merge does not overwrite an
  // existing student, sub-admin hide of SUPER_ADMIN is rejected by the
  // real store function, and the summary split holds end to end.
  const mem = createClient({ url: ':memory:' });
  await ensureTursoSchema(mem);
  const now = new Date().toISOString();
  const seed = async (
    uid: string, username: string, role: string, hidden: number, name: string
  ) => {
    await mem.execute({
      sql: `INSERT INTO users (uid, username, email, display_name, role, status,
              auth_provider, email_verified, admin_hidden, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'password', 1, ?, ?, ?)`,
      args: [uid, username, `${username}@example.test`, name, role, hidden, now, now],
    });
  };
  await seed('main1', 'mainadmin', 'SUPER_ADMIN', 0, 'แอดมินหลัก');
  await seed('sub1', 'subadmin', 'ADMIN', 0, 'แอดมินรอง');
  await seed('stu1', 'student1', 'STUDENT', 0, 'เด็กเดิม');
  await seed('test1', 'testacc', 'STUDENT', 1, 'บัญชีทดสอบซ่อน');
  await mem.execute({
    sql: `INSERT INTO student_states (uid, profile_json, version, updated_at)
          VALUES ('stu1', ?, 3, ?)`,
    args: [JSON.stringify({ name: 'เด็กเดิม', parentPin: '2468' }), now],
  });

  const actor = {
    id: 'sub1', username: 'subadmin', email: 'subadmin@example.test',
    displayName: 'แอดมินรอง', role: 'ADMIN', status: 'ACTIVE',
  } as never;
  await assert.rejects(
    () => adminSetUserAdminHidden(actor, 'main1', true, mem),
    /แอดมินหลัก/
  );
  const mainRow = await mem.execute("SELECT admin_hidden FROM users WHERE uid = 'main1'");
  assert.equal(Number(mainRow.rows[0].admin_hidden), 0);
  // Normal work: sub-admin can still hide a visible student account.
  const hid = await adminSetUserAdminHidden(actor, 'stu1', true, mem);
  assert.equal(hid.user.adminHidden, true);
  await adminSetUserAdminHidden(actor, 'stu1', false, mem);
  ok('server rejects sub-admin hiding SUPER_ADMIN, allows normal hiding');

  const counts = await importFirestoreBackup(
    {
      users: [
        { uid: 'stu1', username: 'student1', displayName: 'ชื่อเก่าจาก Firestore', role: 'STUDENT', status: 'SUSPENDED', parentPin: '0000', password: 'leak' },
        { uid: 'new1', username: 'newstudent', email: 'new@example.test', displayName: 'เด็กใหม่', role: 'STUDENT', status: 'ACTIVE' },
      ],
      studentStates: [
        { id: 'stu1', profile: { name: 'ทับไม่ได้', parentPin: '0000' }, updatedAt: now },
      ],
    } as never,
    mem
  );
  assert.ok(counts.skippedExisting >= 2, `expected skips, got ${JSON.stringify(counts)}`);
  const stu = await mem.execute(
    "SELECT display_name, status FROM users WHERE uid = 'stu1'"
  );
  assert.equal(String(stu.rows[0].display_name), 'เด็กเดิม');
  assert.equal(String(stu.rows[0].status), 'ACTIVE');
  const state = await mem.execute(
    "SELECT profile_json FROM student_states WHERE uid = 'stu1'"
  );
  assert.ok(String(state.rows[0].profile_json).includes('2468'));
  assert.ok(!String(state.rows[0].profile_json).includes('ทับไม่ได้'));
  const fresh = await mem.execute("SELECT uid FROM users WHERE uid = 'new1'");
  assert.equal(fresh.rows.length, 1);
  ok('Firestore merge fills missing rows, never overwrites existing student');

  const sec = await adminGetSecuritySummary(mem);
  assert.equal(sec.summary.hiddenUsers, 1);
  assert.equal(
    sec.summary.totalUsers + sec.summary.hiddenUsers,
    sec.summary.totalUsersIncludingHidden
  );
  assert.ok(
    !sec.cloudSyncMetadata.usersDirectory.some((u) => u.username === 'testacc'),
    'hidden account leaked into exported directory'
  );
  ok('adminGetSecuritySummary splits hidden accounts end to end');

  mem.close();
  console.log(`\nPASS ${passed}/${passed} backupAdminGuardTests`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
