import crypto from 'node:crypto';
import type { Client } from '@libsql/client';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { getStudentState, getTursoUser } from './tursoStore.ts';
import type { TursoAuthUser } from './tursoStore.ts';
import { sha256Hex, verifyPassword } from './authCrypto.ts';

/**
 * Parent links + own-account export/delete on Turso.
 * Final sweep of the Firestore migration: no phase-2 stubs remain.
 * Tables parent_links / parent_invites already exist in the schema.
 */

const INVITE_TTL_MINUTES = 30;

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

async function writeAudit(
  db: Client,
  actor: TursoAuthUser,
  eventType: string,
  targetId: string,
  detail: string
): Promise<void> {
  await db.execute({
    sql: `INSERT INTO audit_logs (id, actor_uid, actor_role, event_type, target_id, status, detail, created_at)
          VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?, ?)`,
    args: [newId('audit'), actor.id, actor.role, eventType, targetId, detail, nowIso()],
  });
}

/* ==================== STUDENT SIDE ==================== */

/** Student creates a one-time invite code for a parent to link. */
export async function createStudentInviteCode(
  actor: TursoAuthUser,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (actor.role !== 'STUDENT' && actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะบัญชีนักเรียนเท่านั้นที่สร้างรหัสเชิญผู้ปกครองได้');
  }
  // 8-char unambiguous code, stored only as a hash.
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i += 1) code += alphabet[crypto.randomInt(alphabet.length)];
  const inviteId = newId('invite');
  const expiresAt = new Date(Date.now() + INVITE_TTL_MINUTES * 60_000).toISOString();
  // Only the newest code stays valid: revoke every still-unused code
  // for this student in the same batch, so old codes a student shared
  // (or an attacker harvested) cannot be redeemed later.
  await db.batch(
    [
      {
        sql: 'DELETE FROM parent_invites WHERE student_uid = ? AND used_at IS NULL',
        args: [actor.id],
      },
      {
        sql: `INSERT INTO parent_invites (code_hash, student_uid, created_by_uid, expires_at, created_at)
              VALUES (?, ?, ?, ?, ?)`,
        args: [sha256Hex(code), actor.id, actor.id, expiresAt, nowIso()],
      },
    ],
    'write'
  );
  await writeAudit(db, actor, 'PARENT_INVITE_CREATE', inviteId, 'Created parent invite code');
  return { inviteId, code, expiresAt, ttlMinutes: INVITE_TTL_MINUTES };
}

/** Links where the actor is the student. */
export async function getStudentLinks(
  actor: TursoAuthUser,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: `SELECT link_id, parent_uid, parent_name, parent_email, linked_at
          FROM parent_links WHERE student_uid = ? AND status = 'ACTIVE'
          ORDER BY linked_at DESC`,
    args: [actor.id],
  });
  return {
    links: res.rows.map((r) => ({
      id: String(r.link_id),
      parentId: String(r.parent_uid),
      parentName: String(r.parent_name || ''),
      parentEmail: String(r.parent_email || ''),
      linkedAt: String(r.linked_at || ''),
    })),
  };
}

/* ==================== PARENT SIDE ==================== */

/** Parent redeems a student invite code to link accounts. */
export async function linkParentWithCode(
  actor: TursoAuthUser,
  codeRaw: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (actor.role !== 'PARENT' && actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
    throw new Error('เฉพาะบัญชีผู้ปกครองเท่านั้นที่เชื่อมบัญชีนักเรียนด้วยรหัสเชิญได้');
  }
  const code = String(codeRaw || '').trim().toUpperCase();
  if (!code) throw new Error('กรุณากรอกรหัสเชิญ');
  const invite = await db.execute({
    sql: 'SELECT * FROM parent_invites WHERE code_hash = ?',
    args: [sha256Hex(code)],
  });
  const row = invite.rows[0];
  if (!row || row.used_at) throw new Error('ไม่พบรหัสเชิญนี้ หรือรหัสถูกใช้ไปแล้ว');
  if (row.expires_at && new Date(String(row.expires_at)).getTime() <= Date.now()) {
    throw new Error('รหัสเชิญหมดอายุแล้ว กรุณาให้นักเรียนสร้างรหัสใหม่');
  }
  const student = await getTursoUser(String(row.student_uid), db);
  if (!student) throw new Error('ไม่พบบัญชีนักเรียนของรหัสเชิญนี้');
  if (student.id === actor.id) throw new Error('ไม่สามารถเชื่อมบัญชีกับตัวเองได้');

  const existing = await db.execute({
    sql: `SELECT link_id FROM parent_links
          WHERE parent_uid = ? AND student_uid = ? AND status = 'ACTIVE'`,
    args: [actor.id, student.id],
  });
  if (existing.rows[0]) {
    return {
      ok: true,
      linkId: String(existing.rows[0].link_id),
      alreadyLinked: true,
      student: { id: student.id, displayName: student.displayName, username: student.username },
    };
  }

  const linkId = newId('link');
  const ts = nowIso();
  // Claim the code and create the link in one transaction. The claim
  // is conditional (used_at IS NULL, not expired) and its row count is
  // checked, so two parents redeeming the same code concurrently
  // cannot both succeed — the loser rolls back with no link created.
  const tx = await db.transaction('write');
  try {
    const claim = await tx.execute({
      sql: `UPDATE parent_invites SET used_by_uid = ?, used_at = ?
            WHERE code_hash = ? AND used_at IS NULL
              AND (expires_at IS NULL OR expires_at > ?)`,
      args: [actor.id, ts, sha256Hex(code), ts],
    });
    if (Number(claim.rowsAffected || 0) === 0) {
      throw new Error('ไม่พบรหัสเชิญนี้ หรือรหัสถูกใช้ไปแล้ว');
    }
    await tx.execute({
      sql: `INSERT INTO parent_links
            (link_id, parent_uid, parent_name, parent_email, student_uid, student_name, student_username, status, linked_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
      args: [
        linkId, actor.id, actor.displayName, actor.email,
        student.id, student.displayName, student.username, ts, ts,
      ],
    });
    await tx.commit();
  } catch (err) {
    try {
      await tx.rollback();
    } catch {
      // transaction already closed
    }
    throw err;
  }
  await writeAudit(db, actor, 'PARENT_LINK_CREATE', linkId, `Linked to student ${student.username}`);
  return {
    ok: true,
    linkId,
    student: { id: student.id, displayName: student.displayName, username: student.username },
  };
}

/** Children linked to the actor (parent), with learning state summaries. */
export async function getParentChildren(
  actor: TursoAuthUser,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: `SELECT link_id, student_uid, linked_at FROM parent_links
          WHERE parent_uid = ? AND status = 'ACTIVE' ORDER BY linked_at DESC`,
    args: [actor.id],
  });
  const children = [];
  for (const r of res.rows) {
    const student = await getTursoUser(String(r.student_uid), db);
    if (!student) continue;
    const state = await getStudentState(student.id, 100, db);
    children.push({
      linkId: String(r.link_id),
      linkedAt: String(r.linked_at || ''),
      studentId: student.id,
      username: student.username,
      displayName: student.displayName,
      lastLoginAt: student.lastLoginAt,
      profile: state.profile,
      history: state.history,
      historyScope: state.historyScope,
      activeSessions: state.activeSessions,
      dailyPretest: state.dailyPretest,
      studyPlan: state.studyPlan,
      wrongBook: state.wrongBook,
    });
  }
  return { children };
}

async function requireActiveLink(
  db: Client,
  actor: TursoAuthUser,
  studentUid: string
): Promise<string> {
  const res = await db.execute({
    sql: `SELECT link_id FROM parent_links
          WHERE parent_uid = ? AND student_uid = ? AND status = 'ACTIVE'`,
    args: [actor.id, studentUid],
  });
  if (!res.rows[0]) throw new Error('ไม่พบการเชื่อมต่อกับนักเรียนคนนี้');
  return String(res.rows[0].link_id);
}

/** Parent updates goals inside the child's study plan / target schools. */
export async function updateParentChildGoals(
  actor: TursoAuthUser,
  studentUid: string,
  payload: { targetSchool?: string; dailyGoalQuestions?: number; examDate?: string },
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  await requireActiveLink(db, actor, studentUid);
  const state = await getStudentState(studentUid, 1, db);
  const studyPlan = {
    ...(state.studyPlan as Record<string, unknown>),
    ...(payload.dailyGoalQuestions !== undefined
      ? { dailyGoalQuestions: Math.max(0, Math.floor(Number(payload.dailyGoalQuestions) || 0)) }
      : {}),
    ...(payload.examDate ? { examDate: String(payload.examDate) } : {}),
  };
  const targetSchools = payload.targetSchool
    ? [String(payload.targetSchool)]
    : (state.targetSchools as unknown[]);
  await db.execute({
    sql: `UPDATE student_states
          SET study_plan_json = ?, target_schools_json = ?, version = version + 1, updated_at = ?
          WHERE uid = ?`,
    args: [JSON.stringify(studyPlan), JSON.stringify(targetSchools), nowIso(), studentUid],
  });
  await writeAudit(db, actor, 'PARENT_UPDATE_GOALS', studentUid, 'Updated child goals');
  return { ok: true };
}

/** Either side (or admin) can revoke a link. */
export async function revokeParentStudentLink(
  actor: TursoAuthUser,
  linkId: string,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const res = await db.execute({
    sql: 'SELECT * FROM parent_links WHERE link_id = ?',
    args: [linkId],
  });
  const row = res.rows[0];
  if (!row) throw new Error('ไม่พบการเชื่อมต่อนี้');
  const isParty = row.parent_uid === actor.id || row.student_uid === actor.id;
  const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN';
  if (!isParty && !isAdmin) throw new Error('เฉพาะคู่ที่เชื่อมต่อหรือผู้ดูแลระบบเท่านั้นที่ยกเลิกได้');
  await db.execute({
    sql: "UPDATE parent_links SET status = 'REVOKED', updated_at = ? WHERE link_id = ?",
    args: [nowIso(), linkId],
  });
  await writeAudit(db, actor, 'PARENT_LINK_REVOKE', linkId, 'Revoked parent-student link');
  return { ok: true };
}

/* ==================== OWN ACCOUNT ==================== */

/** Export everything Turso holds about the actor. No password material. */
export async function exportMyAccountData(
  actor: TursoAuthUser,
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  const state = await getStudentState(actor.id, 1000, db);
  const links = await db.execute({
    sql: `SELECT link_id, parent_uid, student_uid, status, linked_at FROM parent_links
          WHERE parent_uid = ? OR student_uid = ?`,
    args: [actor.id, actor.id],
  });
  await writeAudit(db, actor, 'ACCOUNT_EXPORT', actor.id, 'Exported own account data');
  return {
    exportedAt: nowIso(),
    source: 'turso',
    account: {
      id: actor.id,
      username: actor.username,
      email: actor.email,
      displayName: actor.displayName,
      role: actor.role,
      status: actor.status,
      gradeLevel: actor.gradeLevel || null,
      createdAt: actor.createdAt,
      lastLoginAt: actor.lastLoginAt,
    },
    studentState: state,
    parentLinks: links.rows.map((r) => ({
      linkId: String(r.link_id),
      parentId: String(r.parent_uid),
      studentId: String(r.student_uid),
      status: String(r.status),
      linkedAt: String(r.linked_at || ''),
    })),
  };
}

/**
 * Delete own account permanently. Requires current password when the
 * account has one, plus the confirm phrase the UI collects.
 * Owner / last SUPER_ADMIN cannot self-delete (use admin transfer first).
 */
export async function deleteMyAccount(
  actor: TursoAuthUser,
  payload: { password?: string; confirmPhrase?: string },
  db: Client = getTursoClient()
) {
  await ensureTursoSchema(db);
  if (actor.role === 'SUPER_ADMIN') {
    const res = await db.execute(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'SUPER_ADMIN' AND status = 'ACTIVE'"
    );
    if (Number(res.rows[0]?.n || 0) <= 1) {
      throw new Error('ไม่สามารถลบบัญชีเจ้าของระบบคนสุดท้ายได้');
    }
  }
  const cred = await db.execute({
    sql: 'SELECT password_hash, password_salt FROM users WHERE uid = ?',
    args: [actor.id],
  });
  const hash = cred.rows[0]?.password_hash;
  if (hash) {
    const ok = await verifyPassword(
      String(payload.password || ''),
      String(hash),
      String(cred.rows[0].password_salt || '')
    );
    if (!ok) throw new Error('รหัสผ่านไม่ถูกต้อง ไม่สามารถลบบัญชีได้');
  } else if (!String(payload.confirmPhrase || '').trim()) {
    throw new Error('กรุณายืนยันการลบบัญชี');
  }
  await db.batch(
    [
      { sql: 'DELETE FROM auth_sessions WHERE user_uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM exam_history WHERE uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM student_states WHERE uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM funlab_progress WHERE uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM game_arena_profiles WHERE uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM game_arena_runs WHERE uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM parent_links WHERE parent_uid = ? OR student_uid = ?', args: [actor.id, actor.id] },
      { sql: 'DELETE FROM parent_invites WHERE student_uid = ? OR created_by_uid = ?', args: [actor.id, actor.id] },
      { sql: 'UPDATE shared_questions SET created_by_uid = NULL WHERE created_by_uid = ?', args: [actor.id] },
      { sql: 'DELETE FROM users WHERE uid = ?', args: [actor.id] },
    ],
    'write'
  );
  await writeAudit(db, actor, 'ACCOUNT_DELETE_SELF', actor.id, `Self-deleted ${actor.role} account ${actor.username}`);
  return { ok: true };
}
