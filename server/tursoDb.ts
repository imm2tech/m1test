import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { recordBandwidth } from './bandwidthStats.ts';
import type { Client } from '@libsql/client';

/**
 * Turso (libSQL) connection for phase 1 of the Firestore migration.
 * Production: TURSO_DATABASE_URL (libsql://...) + TURSO_AUTH_TOKEN from Render env.
 * Local/dev/test: falls back to a local SQLite file so the server still boots
 * without Turso credentials. Never hardcode the token.
 */

let client: Client | null = null;
let schemaReady: Promise<void> | null = null;

export function getTursoClient(): Client {
  if (client) return client;
  const url = (process.env.TURSO_DATABASE_URL || '').trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN || '').trim();
  if (url) {
    // Force a fresh socket per request: the pooled Turso socket dies after
    // ~1.9 MB read, which broke boot-time override restore (3,000 rows).
    const closeFetch = (input: never, init?: RequestInit) => {
      const req = input as unknown as Request;
      const headers = new Headers(init?.headers ?? req.headers);
      headers.set('connection', 'close');
      // Count every outbound Turso request body by class: this is the
      // Render service-initiated egress the quota panel must explain.
      try {
        const body = typeof init?.body === 'string' ? init.body : '';
        if (body) {
          const category = body.includes('durable_snapshots') || body.includes('durable_rows')
            ? 'turso_mirror'
            : body.includes('protected_question_overrides')
              ? 'turso_qc_override'
              : 'turso_other';
          recordBandwidth(category, 0, Buffer.byteLength(body));
        }
      } catch { /* counting must never break a query */ }
      return fetch(new Request(req, { ...init, headers }));
    };
    client = createClient(
      authToken ? { url, authToken, fetch: closeFetch } : { url, fetch: closeFetch }
    );
  } else {
    const localPath = (process.env.TURSO_LOCAL_PATH || 'data/turso-local.db').trim();
    if (localPath !== ':memory:') {
      // First local run has no data/ directory yet; libSQL cannot create
      // the file (or its parent) by itself.
      fs.mkdirSync(path.dirname(path.resolve(process.cwd(), localPath)), { recursive: true });
    }
    client = createClient({ url: `file:${localPath}` });
  }
  return client;
}

/** Test hook: inject a client (e.g. local file) and reset schema state. */
export function resetTursoClient(): void {
  try { client?.close(); } catch { /* ignore */ }
  client = null;
}

export function setTursoClientForTest(next: Client | null): void {
  client = next;
  schemaReady = null;
}

export const TURSO_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    username TEXT,
    email TEXT,
    display_name TEXT,
    role TEXT NOT NULL DEFAULT 'STUDENT',
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    auth_provider TEXT,
    email_verified INTEGER NOT NULL DEFAULT 0,
    parental_consent_at TEXT,
    grade_level TEXT,
    grade_academic_year INTEGER,
    grade_locked INTEGER NOT NULL DEFAULT 1,
    created_at TEXT,
    updated_at TEXT,
    last_login_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_email ON users(email)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_unique ON users(username) WHERE username IS NOT NULL AND username <> ''`,
  `CREATE INDEX IF NOT EXISTS idx_users_role_status ON users(role, status)`,
  `CREATE TABLE IF NOT EXISTS student_states (
    uid TEXT PRIMARY KEY,
    profile_json TEXT NOT NULL DEFAULT '{}',
    active_sessions_json TEXT NOT NULL DEFAULT '[]',
    wrong_book_json TEXT NOT NULL DEFAULT '{}',
    daily_pretest_json TEXT NOT NULL DEFAULT '{}',
    study_plan_json TEXT NOT NULL DEFAULT '{}',
    target_schools_json TEXT NOT NULL DEFAULT '[]',
    legacy_claimed_at TEXT,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS exam_history (
    uid TEXT NOT NULL,
    session_id TEXT NOT NULL,
    mode TEXT,
    title TEXT,
    subject_filter TEXT,
    score INTEGER,
    total_questions INTEGER,
    accuracy REAL,
    elapsed_sec INTEGER,
    completed_at TEXT,
    session_json TEXT NOT NULL,
    created_at TEXT,
    PRIMARY KEY (uid, session_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_history_uid_completed ON exam_history(uid, completed_at DESC)`,
  `CREATE TABLE IF NOT EXISTS system_config (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_by_uid TEXT,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    title TEXT,
    body TEXT,
    severity TEXT NOT NULL DEFAULT 'info',
    active INTEGER NOT NULL DEFAULT 1,
    created_by_uid TEXT,
    created_at TEXT,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_uid TEXT,
    actor_role TEXT,
    event_type TEXT,
    target_id TEXT,
    status TEXT,
    detail TEXT,
    created_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS shared_questions (
    id TEXT PRIMARY KEY,
    code TEXT,
    review_status TEXT NOT NULL DEFAULT 'pending_review',
    subject TEXT,
    difficulty TEXT,
    question_json TEXT NOT NULL,
    created_by_uid TEXT,
    approved_by_uid TEXT,
    created_at TEXT,
    updated_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_shared_review ON shared_questions(review_status, updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS parent_links (
    link_id TEXT PRIMARY KEY,
    parent_uid TEXT NOT NULL,
    parent_name TEXT,
    parent_email TEXT,
    student_uid TEXT NOT NULL,
    student_name TEXT,
    student_username TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    linked_at TEXT,
    updated_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_parent_links_student ON parent_links(student_uid, status)`,
  `CREATE INDEX IF NOT EXISTS idx_parent_links_parent ON parent_links(parent_uid, status)`,
  `CREATE TABLE IF NOT EXISTS auth_sessions (
    id TEXT PRIMARY KEY,
    user_uid TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT,
    last_seen_at TEXT,
    user_agent TEXT,
    ip_address TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_uid, revoked_at)`,
  `CREATE TABLE IF NOT EXISTS daily_assignments (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subject TEXT NOT NULL DEFAULT 'math',
    topic TEXT NOT NULL DEFAULT '',
    target_grade_level TEXT NOT NULL DEFAULT 'ALL',
    max_attempts_per_question INTEGER NOT NULL DEFAULT 1,
    target_questions INTEGER NOT NULL DEFAULT 10,
    target_min_accuracy_pct INTEGER NOT NULL DEFAULT 70,
    reward_coins INTEGER NOT NULL DEFAULT 40,
    due_at TEXT NOT NULL DEFAULT '',
    target_student_ids_json TEXT NOT NULL DEFAULT '[]',
    target_grade_levels_json TEXT NOT NULL DEFAULT '[]',
    note_th TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_by_uid TEXT NOT NULL,
    created_by_name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assignments_active_created ON daily_assignments(active, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS assignment_submissions (
    id TEXT PRIMARY KEY,
    assignment_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 0,
    accuracy_pct REAL NOT NULL DEFAULT 0,
    passed INTEGER NOT NULL DEFAULT 0,
    coins_awarded INTEGER NOT NULL DEFAULT 0,
    submitted_at TEXT NOT NULL,
    UNIQUE(assignment_id, student_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assignment_subs_assignment ON assignment_submissions(assignment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_assignment_subs_student ON assignment_submissions(student_id)`,
  `CREATE TABLE IF NOT EXISTS assignment_attempt_sessions (
    assignment_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    draw_session_id TEXT NOT NULL,
    question_ids_json TEXT NOT NULL,
    choice_orders_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    submitted_at TEXT,
    PRIMARY KEY (assignment_id, student_id)
  )`,
  `CREATE TABLE IF NOT EXISTS assignment_first_answers (
    assignment_id TEXT NOT NULL,
    student_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    draw_session_id TEXT NOT NULL,
    selected_index INTEGER NOT NULL,
    is_correct INTEGER NOT NULL DEFAULT 0,
    reasoning_choice_id TEXT NOT NULL DEFAULT '',
    reasoning_choice_text TEXT NOT NULL DEFAULT '',
    reasoning_text TEXT NOT NULL DEFAULT '',
    answered_at TEXT NOT NULL,
    repeat_attempts INTEGER NOT NULL DEFAULT 0,
    last_repeat_at TEXT,
    PRIMARY KEY (assignment_id, student_id, question_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_assignment_first_answers_student ON assignment_first_answers(student_id, assignment_id)`,
  `CREATE TABLE IF NOT EXISTS problem_reports (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL,
    student_name TEXT NOT NULL DEFAULT '',
    username TEXT NOT NULL DEFAULT '',
    grade_level TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    page_label TEXT NOT NULL DEFAULT '',
    session_id TEXT NOT NULL DEFAULT '',
    question_id TEXT NOT NULL DEFAULT '',
    screenshot_data_url TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    admin_reply TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_problem_reports_status_created ON problem_reports(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_problem_reports_student_created ON problem_reports(student_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS funlab_progress (
    uid TEXT NOT NULL,
    subject TEXT NOT NULL,
    data_json TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    admin_bypassed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (uid, subject)
  )`,
  `CREATE TABLE IF NOT EXISTS exam_sessions (
    id TEXT PRIMARY KEY,
    owner_user_id TEXT NOT NULL,
    mode TEXT,
    status TEXT,
    data_json TEXT NOT NULL,
    updated_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_exam_sessions_owner ON exam_sessions(owner_user_id, updated_at)`,
  `CREATE TABLE IF NOT EXISTS game_arena_profiles (
    uid TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    updated_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS game_arena_runs (
    uid TEXT NOT NULL,
    mode TEXT NOT NULL,
    data_json TEXT NOT NULL,
    updated_at TEXT,
    PRIMARY KEY (uid, mode)
  )`,
  `CREATE TABLE IF NOT EXISTS venue_checklist (
    uid TEXT NOT NULL,
    venue_id TEXT NOT NULL,
    applied INTEGER NOT NULL DEFAULT 0,
    paid INTEGER NOT NULL DEFAULT 0,
    seat_number TEXT,
    exam_site TEXT,
    updated_at TEXT,
    PRIMARY KEY (uid, venue_id)
  )`,
  `CREATE TABLE IF NOT EXISTS integrity_events (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    session_id TEXT NOT NULL,
    mode TEXT,
    event_type TEXT NOT NULL,
    reason_code TEXT,
    detail TEXT,
    counts_json TEXT,
    created_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_integrity_events_created ON integrity_events(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_integrity_events_uid ON integrity_events(uid, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS secondary_admin_permissions (
    uid TEXT PRIMARY KEY,
    admin_label TEXT NOT NULL DEFAULT '',
    permissions_json TEXT NOT NULL,
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS durable_snapshots (
    table_name TEXT NOT NULL,
    chunk_index INTEGER NOT NULL,
    rows_json TEXT NOT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT,
    PRIMARY KEY (table_name, chunk_index)
  )`,
  `CREATE TABLE IF NOT EXISTS durable_rows (
    table_name TEXT NOT NULL,
    row_key TEXT NOT NULL,
    row_hash TEXT NOT NULL,
    row_json TEXT NOT NULL,
    updated_at TEXT,
    PRIMARY KEY (table_name, row_key)
  )`,
  `CREATE TABLE IF NOT EXISTS protected_question_overrides (
    question_id TEXT PRIMARY KEY,
    override_json TEXT NOT NULL,
    override_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS parent_invites (
    code_hash TEXT PRIMARY KEY,
    student_uid TEXT NOT NULL,
    created_by_uid TEXT,
    expires_at TEXT,
    used_by_uid TEXT,
    used_at TEXT,
    created_at TEXT
  )`,
  // Durable rate-limit buckets (server/rateLimiter.ts). bucket_key is a
  // SHA-256 of the logical bucket name, so no raw IP / username / uid is
  // stored. Timestamps are epoch milliseconds.
  `CREATE TABLE IF NOT EXISTS auth_rate_limits (
    bucket_key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_updated ON auth_rate_limits(updated_at)`,
  // One-time admin-issued password recovery codes. Only a SHA-256 hash
  // bound to the account uid is stored; the plain code is shown once.
  `CREATE TABLE IF NOT EXISTS password_recovery_codes (
    code_hash TEXT PRIMARY KEY,
    user_uid TEXT NOT NULL,
    created_by_uid TEXT,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_password_recovery_user ON password_recovery_codes(user_uid, used_at, expires_at)`,
  // Mirror target for activity_sessions (Visual Labs / formula cards /
  // mental-math sprint). The authoritative copy is the local SQLite table
  // in server/db.ts written by server/activitySessionService.ts, same as
  // funlab_stage_sessions / learning_draw_sessions which have no Turso
  // table; this schema exists so the durable mirror
  // (server/tursoDurableStore.ts) can persist rows across deploys when
  // 'activity_sessions' is included in its mirrored-table list.
  `CREATE TABLE IF NOT EXISTS activity_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    context_key TEXT NOT NULL,
    date_key TEXT NOT NULL,
    items_json TEXT NOT NULL DEFAULT '[]',
    answers_json TEXT NOT NULL DEFAULT '{}',
    state_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active',
    score_json TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    completed_at TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_activity_sessions_user ON activity_sessions(user_id, kind, context_key, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS learning_suite_mistake_fixer_answers (
    user_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    bangkok_date TEXT NOT NULL,
    selected_choice_text TEXT NOT NULL,
    is_correct INTEGER NOT NULL,
    progress_applied_at TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, question_id, bangkok_date)
  )`,
];

/** Idempotent schema creation; safe to call on every server start. */
export function ensureTursoSchema(db: Client = getTursoClient()): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      if (typeof db.batch === 'function') {
        await db.batch(TURSO_SCHEMA_STATEMENTS, 'write');
      } else {
        for (const sql of TURSO_SCHEMA_STATEMENTS) {
          await db.execute(sql);
        }
      }
      // Phase 3 own-auth columns; ALTER is not idempotent in SQLite, so run
      // concurrently and ignore duplicate-column errors on migrated databases.
      await Promise.all(
        [
          'ALTER TABLE users ADD COLUMN password_hash TEXT',
          'ALTER TABLE users ADD COLUMN password_salt TEXT',
          // NULL = never toggled (role/test defaults apply); 0/1 = admin choice.
          'ALTER TABLE users ADD COLUMN admin_hidden INTEGER',
          'ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0',
          'ALTER TABLE users ADD COLUMN temporary_password_expires_at TEXT',
          'ALTER TABLE auth_sessions ADD COLUMN user_agent TEXT',
          'ALTER TABLE auth_sessions ADD COLUMN ip_address TEXT',
          "ALTER TABLE daily_assignments ADD COLUMN target_grade_level TEXT NOT NULL DEFAULT 'ALL'",
          'ALTER TABLE daily_assignments ADD COLUMN max_attempts_per_question INTEGER NOT NULL DEFAULT 1',
          "ALTER TABLE daily_assignments ADD COLUMN target_grade_levels_json TEXT NOT NULL DEFAULT '[]'",
        ].map(async (sql) => {
          try {
            await db.execute(sql);
          } catch (err) {
            if (!/duplicate column/i.test(err instanceof Error ? err.message : '')) throw err;
          }
        })
      );
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}
