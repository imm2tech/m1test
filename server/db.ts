import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { installDurableMirror } from './tursoDurableStore.ts';

export type UserRole = 'STUDENT' | 'PARENT' | 'ADMIN' | 'SUPER_ADMIN';
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_APPROVAL';

export interface DbUserRow {
  id: string;
  username: string;
  email: string;
  display_name: string;
  role: UserRole;
  status: AccountStatus;
  auth_provider: string;
  google_sub: string | null;
  password_hash: string | null;
  password_salt: string | null;
  recovery_key_hash: string | null;
  email_verified: number;
  parental_consent_accepted: number;
  parental_consent_at: string | null;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface PublicUserDto {
  id: string;
  username: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  authProvider: string;
  emailVerified: boolean;
  parentalConsentAccepted: boolean;
  parentalConsentAt: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export function toPublicUser(row: DbUserRow): PublicUserDto {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    authProvider: row.auth_provider,
    emailVerified: Boolean(row.email_verified),
    parentalConsentAccepted: Boolean(row.parental_consent_accepted),
    parentalConsentAt: row.parental_consent_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
  };
}

let singletonDb: DatabaseSync | null = null;
let activeDbPath: string | null = null;

export function resolveAuthDbPath(customPath?: string): string {
  const candidate = (customPath ?? process.env.AUTH_DB_PATH ?? '').trim();
  if (candidate === ':memory:') return ':memory:';
  if (candidate.length > 0) {
    return path.resolve(process.cwd(), candidate);
  }
  return path.resolve(process.cwd(), 'data', 'auth.db');
}

export function getActiveAuthDbPath(): string {
  return activeDbPath ?? resolveAuthDbPath();
}

export function getAuthDatabase(customPath?: string): DatabaseSync {
  if (singletonDb && !customPath) {
    return singletonDb;
  }

  let dbPath = resolveAuthDbPath(customPath);
  let db: DatabaseSync;

  const openFileDb = (targetPath: string): DatabaseSync => {
    if (targetPath !== ':memory:') {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });

      // Non-destructive one-time preservation from legacy .data/smart_m1_v3.sqlite
      // ONLY when the configured target database file does not exist yet (never overwrites).
      const legacyPath = path.resolve(process.cwd(), '.data', 'smart_m1_v3.sqlite');
      if (
        !fs.existsSync(targetPath) &&
        targetPath !== legacyPath &&
        fs.existsSync(legacyPath)
      ) {
        fs.copyFileSync(legacyPath, targetPath);
        if (fs.existsSync(`${legacyPath}-wal`)) {
          fs.copyFileSync(`${legacyPath}-wal`, `${targetPath}-wal`);
        }
        if (fs.existsSync(`${legacyPath}-shm`)) {
          fs.copyFileSync(`${legacyPath}-shm`, `${targetPath}-shm`);
        }
      }
    }
    const instance = new DatabaseSync(targetPath);
    instance.exec('PRAGMA journal_mode = WAL;');
    instance.exec('PRAGMA synchronous = FULL;');
    instance.exec('PRAGMA foreign_keys = ON;');
    return instance;
  };

  try {
    db = openFileDb(dbPath);
  } catch (err) {
    if (customPath || dbPath === ':memory:') {
      throw err;
    }
    const fallbackPath = path.join(os.tmpdir(), 'smart_m1_auth.db');
    console.warn(
      `[db] Primary auth DB path (${dbPath}) unavailable, falling back to ${fallbackPath}:`,
      err instanceof Error ? err.message : String(err)
    );
    dbPath = fallbackPath;
    db = openFileDb(dbPath);
  }

  // Idempotent schema creation (never drops or overwrites existing tables/data)
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('STUDENT', 'PARENT', 'ADMIN', 'SUPER_ADMIN')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'PENDING_APPROVAL')),
      auth_provider TEXT NOT NULL DEFAULT 'password',
      google_sub TEXT UNIQUE,
      password_hash TEXT,
      password_salt TEXT,
      recovery_key_hash TEXT,
      email_verified INTEGER NOT NULL DEFAULT 0,
      parental_consent_accepted INTEGER NOT NULL DEFAULT 0,
      parental_consent_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      remember_me INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS verification_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('email_verify', 'password_reset')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parent_invite_codes (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      code_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      used_by_parent_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS parent_student_links (
      id TEXT PRIMARY KEY,
      parent_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
      linked_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by_user_id TEXT,
      FOREIGN KEY (parent_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_states (
      owner_user_id TEXT PRIMARY KEY,
      profile_json TEXT NOT NULL,
      active_sessions_json TEXT NOT NULL DEFAULT '[]',
      history_json TEXT NOT NULL DEFAULT '[]',
      wrong_book_json TEXT NOT NULL DEFAULT '{}',
      daily_pretest_json TEXT NOT NULL DEFAULT '{}',
      study_plan_json TEXT NOT NULL DEFAULT '{}',
      target_schools_json TEXT NOT NULL DEFAULT '[]',
      legacy_claimed_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS shared_questions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'approved' CHECK (review_status IN ('approved', 'pending_review', 'rejected')),
      data_json TEXT NOT NULL,
      created_by_user_id TEXT,
      approved_by_user_id TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_user_id TEXT,
      actor_role TEXT,
      event_type TEXT NOT NULL,
      target_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILURE', 'BLOCKED')),
      ip_address TEXT,
      detail TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_backups (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      created_by_user_id TEXT,
      reason TEXT NOT NULL,
      checksum TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS protected_questions (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      subject TEXT NOT NULL,
      topic TEXT NOT NULL,
      subtopic TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      grade_level TEXT NOT NULL DEFAULT 'P6',
      pool TEXT NOT NULL DEFAULT 'SECURE_EXAM',
      question_type TEXT NOT NULL DEFAULT 'mcq',
      question_text TEXT NOT NULL,
      choices_json TEXT NOT NULL,
      correct_index INTEGER NOT NULL CHECK (correct_index BETWEEN 0 AND 3),
      accepted_answers_json TEXT,
      explanation TEXT NOT NULL,
      hint TEXT NOT NULL,
      recommended_seconds INTEGER NOT NULL DEFAULT 60,
      active INTEGER NOT NULL DEFAULT 1,
      illustration_type TEXT NOT NULL DEFAULT 'none',
      illustration_data_json TEXT,
      explanation_illustration_data_json TEXT,
      qc_status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED' CHECK (qc_status IN ('DRAFT', 'AUTO_VALIDATED', 'REVIEW_REQUIRED', 'APPROVED', 'REJECTED', 'PUBLISHED')),
      qc_notes_json TEXT NOT NULL DEFAULT '[]',
      source_tag TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS secure_exam_sessions (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      is_secure_mode INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL,
      subject_filter TEXT NOT NULL,
      question_ids_json TEXT NOT NULL,
      attempts_json TEXT NOT NULL,
      current_index INTEGER NOT NULL DEFAULT 0,
      elapsed_sec INTEGER NOT NULL DEFAULT 0,
      time_limit_sec INTEGER,
      per_question_target_sec INTEGER,
      is_paused INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
      score INTEGER NOT NULL DEFAULT 0,
      total_questions INTEGER NOT NULL,
      accuracy REAL NOT NULL DEFAULT 0,
      avg_time_per_question_sec REAL NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT,
      choice_orders_json TEXT,
      integrity_json TEXT,
      adaptive_meta_json TEXT
    );

    CREATE TABLE IF NOT EXISTS user_presence (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'STUDENT',
      current_module TEXT NOT NULL DEFAULT 'dashboard',
      current_label TEXT NOT NULL DEFAULT 'หน้าหลัก',
      activity_state TEXT NOT NULL DEFAULT 'ACTIVE',
      total_active_sec INTEGER NOT NULL DEFAULT 0,
      total_paused_sec INTEGER NOT NULL DEFAULT 0,
      total_game_runs INTEGER NOT NULL DEFAULT 0,
      total_pause_events INTEGER NOT NULL DEFAULT 0,
      game_profile_json TEXT,
      snapshot_status_json TEXT,
      last_seen_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_activity_events (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      event_type TEXT NOT NULL,
      module_key TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      duration_sec INTEGER NOT NULL DEFAULT 0,
      paused_sec INTEGER NOT NULL DEFAULT 0,
      meta_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_game_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      game_mode TEXT NOT NULL,
      title TEXT NOT NULL,
      subject_filter TEXT NOT NULL DEFAULT 'all',
      victory INTEGER NOT NULL DEFAULT 0,
      score INTEGER NOT NULL DEFAULT 0,
      total_items INTEGER NOT NULL DEFAULT 0,
      accuracy REAL NOT NULL DEFAULT 0,
      max_combo INTEGER NOT NULL DEFAULT 0,
      floors_cleared INTEGER NOT NULL DEFAULT 0,
      stars_earned INTEGER NOT NULL DEFAULT 0,
      active_sec INTEGER NOT NULL DEFAULT 0,
      paused_sec INTEGER NOT NULL DEFAULT 0,
      coins_earned INTEGER NOT NULL DEFAULT 0,
      xp_earned INTEGER NOT NULL DEFAULT 0,
      meta_json TEXT,
      completed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_screen_snapshots (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      module_key TEXT NOT NULL DEFAULT '',
      screen_label TEXT NOT NULL DEFAULT '',
      activity_state TEXT NOT NULL DEFAULT 'ACTIVE',
      trigger_reason TEXT NOT NULL DEFAULT 'periodic',
      viewport_width INTEGER NOT NULL DEFAULT 0,
      viewport_height INTEGER NOT NULL DEFAULT 0,
      image_data_url TEXT NOT NULL,
      captured_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_coin_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      direction TEXT NOT NULL DEFAULT 'EARN',
      source_type TEXT NOT NULL,
      source_label TEXT NOT NULL,
      delta_coins INTEGER NOT NULL DEFAULT 0,
      delta_xp INTEGER NOT NULL DEFAULT 0,
      balance_after INTEGER NOT NULL DEFAULT 0,
      detail TEXT NOT NULL DEFAULT '',
      breakdown_json TEXT,
      related_run_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_coin_adjustments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      admin_user_id TEXT NOT NULL,
      admin_display_name TEXT NOT NULL DEFAULT '',
      mode TEXT NOT NULL,
      previous_coins INTEGER NOT NULL DEFAULT 0,
      target_coins INTEGER NOT NULL DEFAULT 0,
      delta_coins INTEGER NOT NULL DEFAULT 0,
      lock_chests_today INTEGER NOT NULL DEFAULT 1,
      reason TEXT NOT NULL DEFAULT '',
      anomaly_flags_json TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING',
      created_at TEXT NOT NULL,
      applied_at TEXT
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent')),
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_grade_records (
      user_id TEXT PRIMARY KEY,
      grade_level TEXT NOT NULL CHECK (grade_level IN ('P4', 'P5', 'P6')),
      academic_year INTEGER NOT NULL,
      locked INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS parent_curfew_pins (
      parent_user_id TEXT PRIMARY KEY,
      pin_hash TEXT NOT NULL,
      pin_salt TEXT NOT NULL,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_curfew_settings (
      uid TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      start_time TEXT NOT NULL DEFAULT '20:00',
      end_time TEXT NOT NULL DEFAULT '05:00',
      exempt INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_pretest_schedule (
      date TEXT PRIMARY KEY,
      start_hour INTEGER NOT NULL,
      preset TEXT NOT NULL DEFAULT 'custom',
      note TEXT NOT NULL DEFAULT '',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS curfew_unlocks (
      id TEXT PRIMARY KEY,
      student_user_id TEXT NOT NULL,
      bangkok_date TEXT NOT NULL,
      unlocked_by_user_id TEXT NOT NULL,
      unlocked_by_role TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_pretest_passes (
      id TEXT PRIMARY KEY,
      student_user_id TEXT NOT NULL,
      bangkok_date TEXT NOT NULL,
      session_id TEXT NOT NULL,
      score INTEGER NOT NULL,
      total_questions INTEGER NOT NULL,
      passed INTEGER NOT NULL DEFAULT 0,
      reward_granted INTEGER NOT NULL DEFAULT 0,
      question_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS anti_speed_alerts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      session_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      question_id TEXT NOT NULL,
      elapsed_ms INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_wallets (
      user_id TEXT PRIMARY KEY,
      coins INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
      xp INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
      level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
      inventory_json TEXT NOT NULL DEFAULT '{"fiftyFifty":2,"timeFreeze":2,"hintRadar":2,"shield":1}',
      owned_cosmetics_json TEXT NOT NULL DEFAULT '["skin_default","frame_default"]',
      equipped_json TEXT NOT NULL DEFAULT '{"skin":"skin_default","frame":"frame_default","pet":"owl"}',
      chests_opened_date TEXT NOT NULL DEFAULT '',
      chests_opened_count INTEGER NOT NULL DEFAULT 0,
      daily_quests_date TEXT NOT NULL DEFAULT '',
      daily_quests_claimed_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS economy_idempotency (
      idempotency_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta_coins INTEGER NOT NULL DEFAULT 0,
      delta_xp INTEGER NOT NULL DEFAULT 0,
      source_type TEXT NOT NULL,
      response_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS server_game_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      game_mode TEXT NOT NULL,
      subject_filter TEXT NOT NULL DEFAULT 'all',
      grade_level TEXT NOT NULL DEFAULT 'P6',
      question_ids_json TEXT NOT NULL DEFAULT '[]',
      choice_orders_json TEXT,
      current_index INTEGER NOT NULL DEFAULT 0,
      question_sent_at_ms INTEGER NOT NULL DEFAULT 0,
      answers_json TEXT NOT NULL DEFAULT '[]',
      powerups_used_json TEXT NOT NULL DEFAULT '[]',
      speed_alerts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'abandoned')),
      started_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS multiplayer_leaderboard (
      user_id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      pvp_wins INTEGER NOT NULL DEFAULT 0,
      pvp_losses INTEGER NOT NULL DEFAULT 0,
      pvp_points INTEGER NOT NULL DEFAULT 0,
      tournament_wins INTEGER NOT NULL DEFAULT 0,
      boss_clears INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_controls (
      uid TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_math_foundation (
      uid TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      admin_bypassed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_english_foundation (
      uid TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      admin_bypassed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_science_foundation (
      uid TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      admin_bypassed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_assignments (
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
    );

    CREATE TABLE IF NOT EXISTS assignment_submissions (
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
    );

    CREATE TABLE IF NOT EXISTS user_learning_suite (
      uid TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Server-issued question sets for practice modes (extra Fun Lab,
    -- Sprint 30, homework). The draw response never carries answer keys;
    -- the first answer per question is recorded here and only then is the
    -- correct answer revealed, so scores are computed server-side.
    CREATE TABLE IF NOT EXISTS learning_draw_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('extra_lab', 'sprint30', 'assignment')),
      context_key TEXT NOT NULL,
      question_ids_json TEXT NOT NULL,
      answers_json TEXT NOT NULL DEFAULT '{}',
      lifeline_used INTEGER NOT NULL DEFAULT 0,
      lifeline_question_id TEXT,
      lifeline_eliminated_json TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_links_parent ON parent_student_links(parent_id, status);
    CREATE INDEX IF NOT EXISTS idx_links_student ON parent_student_links(student_id, status);
    CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_logs(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_pq_subject_diff_active ON protected_questions(subject, difficulty, active, pool);
    CREATE INDEX IF NOT EXISTS idx_pq_qc_status ON protected_questions(qc_status, subject);
    CREATE INDEX IF NOT EXISTS idx_pq_topic ON protected_questions(subject, topic);
    CREATE INDEX IF NOT EXISTS idx_pq_code ON protected_questions(code);
    CREATE INDEX IF NOT EXISTS idx_secure_sessions_owner ON secure_exam_sessions(owner_user_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_events_user_ts ON user_activity_events(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_events_ts ON user_activity_events(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_game_runs_user_ts ON user_game_runs(user_id, completed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_snapshots_user_ts ON user_screen_snapshots(user_id, captured_at DESC);
    CREATE INDEX IF NOT EXISTS idx_coin_ledger_user_ts ON user_coin_ledger(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_coin_adj_user_ts ON user_coin_adjustments(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_curfew_unlocks_student_date ON curfew_unlocks(student_user_id, bangkok_date);
    CREATE INDEX IF NOT EXISTS idx_pretest_passes_student_date ON daily_pretest_passes(student_user_id, bangkok_date);
    CREATE INDEX IF NOT EXISTS idx_anti_speed_user_ts ON anti_speed_alerts(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_server_game_sessions_user ON server_game_sessions(user_id, status, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_mp_lb_points ON multiplayer_leaderboard(pvp_points DESC, pvp_wins DESC);
    CREATE INDEX IF NOT EXISTS idx_assignments_active_created ON daily_assignments(active, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_assignment_subs_assignment ON assignment_submissions(assignment_id);
    CREATE INDEX IF NOT EXISTS idx_assignment_subs_student ON assignment_submissions(student_id);
    CREATE INDEX IF NOT EXISTS idx_user_presence_seen ON user_presence(last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_learning_draw_user ON learning_draw_sessions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_learning_draw_expires ON learning_draw_sessions(expires_at);

    -- Server-issued Fun Lab (math/science/english foundation) stage sets.
    -- items_json holds the full snapshot incl. answer keys server-side only;
    -- the draw response strips correctIndex/explanation. answers_json keeps
    -- per-question attempts (first miss may retry once, then final answer).
    CREATE TABLE IF NOT EXISTS funlab_stage_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      subject TEXT NOT NULL CHECK (subject IN ('math', 'science', 'english')),
      stage_id TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      question_count INTEGER NOT NULL,
      date_key TEXT NOT NULL,
      items_json TEXT NOT NULL,
      answers_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_funlab_stage_user ON funlab_stage_sessions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_funlab_stage_expires ON funlab_stage_sessions(expires_at);

    -- Server-issued activity sessions (Visual Labs math/science/english,
    -- supplementary science labs, formula flashcards, mental-math sprint).
    -- items_json holds missions/questions incl. answer keys server-side
    -- only; answers_json locks the first answer per mission/question;
    -- score_json is written once when completion is claimed atomically.
    -- See server/activitySessionService.ts.
    CREATE TABLE IF NOT EXISTS activity_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('visual_lab', 'science_supplement_lab', 'formula_cards', 'mental_math')),
      context_key TEXT NOT NULL,
      date_key TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      answers_json TEXT NOT NULL DEFAULT '{}',
      state_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled', 'expired')),
      score_json TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_activity_sessions_user
      ON activity_sessions(user_id, kind, context_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_sessions_expires
      ON activity_sessions(expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_sessions_one_active
      ON activity_sessions(user_id, kind, context_key, date_key)
      WHERE status = 'active';

    -- Smart Mistake Fixer first-answer lock per Bangkok day.
    CREATE TABLE IF NOT EXISTS learning_suite_mistake_fixer_answers (
      user_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      bangkok_date TEXT NOT NULL,
      selected_choice_text TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      progress_applied_at TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, question_id, bangkok_date)
    );
  `);

  // Idempotent non-destructive migration for existing secure_exam_sessions tables
  const sessionCols = db
    .prepare('PRAGMA table_info(secure_exam_sessions)')
    .all() as Array<{ name: string }>;
  const colNames = new Set(sessionCols.map((c) => c.name));
  if (!colNames.has('choice_orders_json')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN choice_orders_json TEXT;');
  }
  if (!colNames.has('integrity_json')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN integrity_json TEXT;');
  }
  if (!colNames.has('adaptive_meta_json')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN adaptive_meta_json TEXT;');
  }
  if (!colNames.has('curfew_paused_at')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN curfew_paused_at TEXT;');
  }
  if (!colNames.has('client_request_id')) {
    db.exec('ALTER TABLE secure_exam_sessions ADD COLUMN client_request_id TEXT;');
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_secure_sessions_client_request ON secure_exam_sessions(owner_user_id, client_request_id);'
  );
  const gameSessionCols = db
    .prepare('PRAGMA table_info(server_game_sessions)')
    .all() as Array<{ name: string }>;
  if (!gameSessionCols.some((c) => c.name === 'choice_orders_json')) {
    db.exec('ALTER TABLE server_game_sessions ADD COLUMN choice_orders_json TEXT;');
  }

  // Idempotent non-destructive migration: older databases created secure_exam_sessions
  // with CHECK (status IN ('in_progress', 'completed')), which rejects status = 'cancelled'
  // when superseding unfinished Daily Pretest sessions or cancelling on integrity violation.
  const secureSessionSchema = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'secure_exam_sessions'")
    .get() as { sql?: string } | undefined;
  if (secureSessionSchema?.sql && !secureSessionSchema.sql.includes("'cancelled'")) {
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec(`
        DROP TABLE IF EXISTS secure_exam_sessions_migrated;
        CREATE TABLE secure_exam_sessions_migrated (
          id TEXT PRIMARY KEY,
          owner_user_id TEXT NOT NULL,
          mode TEXT NOT NULL,
          is_secure_mode INTEGER NOT NULL DEFAULT 1,
          title TEXT NOT NULL,
          subject_filter TEXT NOT NULL,
          question_ids_json TEXT NOT NULL,
          attempts_json TEXT NOT NULL,
          current_index INTEGER NOT NULL DEFAULT 0,
          elapsed_sec INTEGER NOT NULL DEFAULT 0,
          time_limit_sec INTEGER,
          per_question_target_sec INTEGER,
          is_paused INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
          score INTEGER NOT NULL DEFAULT 0,
          total_questions INTEGER NOT NULL,
          accuracy REAL NOT NULL DEFAULT 0,
          avg_time_per_question_sec REAL NOT NULL DEFAULT 0,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT,
          choice_orders_json TEXT,
          integrity_json TEXT,
          adaptive_meta_json TEXT
        );
        INSERT INTO secure_exam_sessions_migrated (
          id, owner_user_id, mode, is_secure_mode, title, subject_filter,
          question_ids_json, attempts_json, current_index, elapsed_sec,
          time_limit_sec, per_question_target_sec, is_paused, status, score,
          total_questions, accuracy, avg_time_per_question_sec, started_at,
          updated_at, completed_at, choice_orders_json, integrity_json,
          adaptive_meta_json
        )
        SELECT
          id, owner_user_id, mode, is_secure_mode, title, subject_filter,
          question_ids_json, attempts_json, current_index, elapsed_sec,
          time_limit_sec, per_question_target_sec, is_paused, status, score,
          total_questions, accuracy, avg_time_per_question_sec, started_at,
          updated_at, completed_at, choice_orders_json, integrity_json,
          adaptive_meta_json
        FROM secure_exam_sessions;
        DROP TABLE secure_exam_sessions;
        ALTER TABLE secure_exam_sessions_migrated RENAME TO secure_exam_sessions;
        CREATE INDEX IF NOT EXISTS idx_secure_sessions_owner ON secure_exam_sessions(owner_user_id, status, updated_at DESC);
      `);
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  // Idempotent non-destructive migration for grade_level (P4 / P5 / P6) on existing protected_questions tables
  const pqCols = db
    .prepare('PRAGMA table_info(protected_questions)')
    .all() as Array<{ name: string }>;
  const pqColNames = new Set(pqCols.map((c) => c.name));
  if (!pqColNames.has('grade_level')) {
    db.exec("ALTER TABLE protected_questions ADD COLUMN grade_level TEXT NOT NULL DEFAULT 'P6';");
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS idx_pq_grade_level ON protected_questions(grade_level, subject, active);'
  );

  // Idempotent migration: latest client snapshot status on user_presence
  const presenceCols = db
    .prepare('PRAGMA table_info(user_presence)')
    .all() as Array<{ name: string }>;
  if (!presenceCols.some((c) => c.name === 'snapshot_status_json')) {
    db.exec('ALTER TABLE user_presence ADD COLUMN snapshot_status_json TEXT;');
  }

  // Idempotent non-destructive migration for grade lock metadata on users table
  const userCols = db
    .prepare('PRAGMA table_info(users)')
    .all() as Array<{ name: string }>;
  const userColNames = new Set(userCols.map((c) => c.name));
  if (!userColNames.has('grade_level')) {
    db.exec('ALTER TABLE users ADD COLUMN grade_level TEXT;');
  }
  if (!userColNames.has('grade_academic_year')) {
    db.exec('ALTER TABLE users ADD COLUMN grade_academic_year INTEGER;');
  }
  if (!userColNames.has('grade_locked')) {
    db.exec('ALTER TABLE users ADD COLUMN grade_locked INTEGER NOT NULL DEFAULT 0;');
  }

  // Idempotent non-destructive migration for grade level and max attempts on daily_assignments
  const assignmentCols = db
    .prepare('PRAGMA table_info(daily_assignments)')
    .all() as Array<{ name: string }>;
  const assignmentColNames = new Set(assignmentCols.map((c) => c.name));
  if (!assignmentColNames.has('target_grade_level')) {
    db.exec("ALTER TABLE daily_assignments ADD COLUMN target_grade_level TEXT NOT NULL DEFAULT 'ALL';");
  }
  if (!assignmentColNames.has('max_attempts_per_question')) {
    db.exec('ALTER TABLE daily_assignments ADD COLUMN max_attempts_per_question INTEGER NOT NULL DEFAULT 1;');
  }
  if (!assignmentColNames.has('target_grade_levels_json')) {
    db.exec("ALTER TABLE daily_assignments ADD COLUMN target_grade_levels_json TEXT NOT NULL DEFAULT '[]';");
  }

  if (!customPath) {
    singletonDb = db;
    activeDbPath = dbPath;
    // Mirror user-visible legacy tables to Turso so deploy/restart on
    // Render's ephemeral disk does not wipe wallets, governance, etc.
    installDurableMirror(db);
  }
  return db;
}

export function checkpointAndCloseAuthDb(): void {
  if (!singletonDb) return;
  try {
    singletonDb.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore if memory db or already closed
  }
  try {
    singletonDb.close();
  } finally {
    singletonDb = null;
    activeDbPath = null;
  }
}

export function resetSingletonDbForTests(): void {
  checkpointAndCloseAuthDb();
}
