import crypto from 'node:crypto';
import type { Client } from '@libsql/client';
import { hashPassword } from './authCrypto.ts';
import { ensureTursoSchema, getTursoClient } from './tursoDb.ts';
import { isPreviewMockEnabled } from './previewEnv.ts';

/**
 * AI Studio Preview / local-development mock accounts.
 *
 * Seeded only when isPreviewMockEnabled() is true, which requires the
 * local SQLite fallback (no Turso env) and no Render environment, so
 * these accounts can never be created in — or log in to — the real
 * Turso database behind m1test.pages.dev / m1test.onrender.com.
 * Login goes through POST /api/preview/login, which re-checks the
 * same gate on every request and answers 404 when preview is off.
 * The stored password hash is a random throwaway value: there is no
 * known password for these accounts, so the normal password login
 * cannot be used with them even inside Preview.
 */
export interface PreviewAccount {
  uid: string;
  username: string;
  displayName: string;
  labelTh: string;
  role: 'STUDENT' | 'SUPER_ADMIN';
  gradeLevel: 'P4' | 'P6' | null;
}

export const PREVIEW_ACCOUNTS: PreviewAccount[] = [
  {
    uid: 'preview_p4',
    username: 'preview_p4',
    displayName: 'นักเรียน ป.4 (จำลอง)',
    labelTh: 'นักเรียน ป.4 (จำลอง)',
    role: 'STUDENT',
    gradeLevel: 'P4',
  },
  {
    uid: 'preview_p6',
    username: 'preview_p6',
    displayName: 'นักเรียน ป.6 (จำลอง)',
    labelTh: 'นักเรียน ป.6 (จำลอง)',
    role: 'STUDENT',
    gradeLevel: 'P6',
  },
  {
    uid: 'preview_admin',
    username: 'preview_admin',
    displayName: 'แอดมิน (จำลอง)',
    labelTh: 'แอดมิน (จำลอง)',
    role: 'SUPER_ADMIN',
    gradeLevel: null,
  },
];

export function findPreviewAccount(username: string): PreviewAccount | null {
  const clean = String(username || '').trim().toLowerCase().replace(/^@/, '');
  return PREVIEW_ACCOUNTS.find((a) => a.username === clean) ?? null;
}

/**
 * AI Studio Preview has no SESSION_SECRET (and must not be given the
 * real one). tursoAuth mints a random per-process secret in preview
 * mode; nothing is written to env here so signing and verification
 * always share that single value.
 */
export function ensurePreviewSessionSecret(): void {
  // Intentionally empty: see sessionSecret() in tursoAuth.ts.
}

let seedPromise: Promise<void> | null = null;

export async function ensurePreviewAccounts(
  db: Client = getTursoClient()
): Promise<PreviewAccount[]> {
  if (!isPreviewMockEnabled()) return [];
  ensurePreviewSessionSecret();
  if (!seedPromise) {
    seedPromise = (async () => {
      await ensureTursoSchema(db);
      const now = new Date().toISOString();
      // Same academic-year convention as tursoStore: CE year, May start.
      const bangkokNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
      const academicYear =
        bangkokNow.getUTCMonth() + 1 >= 5
          ? bangkokNow.getUTCFullYear()
          : bangkokNow.getUTCFullYear() - 1;
      for (const account of PREVIEW_ACCOUNTS) {
        const hashed = await hashPassword(crypto.randomUUID());
        await db.execute({
          sql: `INSERT INTO users (
                  uid, username, email, display_name, role, status, auth_provider,
                  email_verified, parental_consent_at, grade_level,
                  grade_academic_year, grade_locked, admin_hidden,
                  must_change_password, temporary_password_expires_at,
                  password_hash, password_salt, created_at, updated_at, last_login_at
                ) VALUES (?, ?, ?, ?, ?, 'ACTIVE', 'preview', 1, ?, ?, ?, 1, ?, 0, NULL, ?, ?, ?, ?, NULL)
                ON CONFLICT(uid) DO UPDATE SET
                  username = excluded.username,
                  email = excluded.email,
                  display_name = excluded.display_name,
                  role = excluded.role,
                  status = 'ACTIVE',
                  auth_provider = 'preview',
                  grade_level = excluded.grade_level,
                  admin_hidden = excluded.admin_hidden,
                  must_change_password = 0,
                  temporary_password_expires_at = NULL,
                  password_hash = excluded.password_hash,
                  password_salt = excluded.password_salt,
                  updated_at = excluded.updated_at`,
          args: [
            account.uid,
            account.username,
            `${account.username}@preview.local`,
            account.displayName,
            account.role,
            now,
            account.gradeLevel,
            account.gradeLevel ? academicYear : null,
            // Students stay visible in the preview admin panels; the
            // mock admin is hidden from student counters like a real
            // admin account.
            account.role === 'STUDENT' ? 0 : 1,
            hashed.hash,
            hashed.salt,
            now,
            now,
          ],
        });
        if (account.role === 'STUDENT') {
          const gradeTh = account.gradeLevel === 'P4' ? 'ป.4' : 'ป.6';
          await db.execute({
            sql: `INSERT INTO student_states (
                    uid, profile_json, active_sessions_json, wrong_book_json,
                    daily_pretest_json, study_plan_json, target_schools_json,
                    version, updated_at
                  ) VALUES (?, ?, '[]', '{}', '{}', '{}', '[]', 1, ?)
                  ON CONFLICT(uid) DO NOTHING`,
            args: [
              account.uid,
              JSON.stringify({
                name: account.displayName,
                grade: gradeTh,
                targetSchool: 'โรงเรียนเป้าหมาย ม.1',
                dailyGoalQuestions: account.gradeLevel === 'P4' ? 12 : 20,
              }),
              now,
            ],
          });
        }
      }
    })().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
  return PREVIEW_ACCOUNTS;
}
