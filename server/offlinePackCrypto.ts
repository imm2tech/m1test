import crypto from 'node:crypto';
import type { Question } from '../src/types/exam.ts';

export const OFFLINE_VAULT_ALG = 'PBKDF2-SHA256+AES-256-CTR+HMAC-SHA256' as const;
export const OFFLINE_VAULT_KDF = 'PBKDF2-SHA256' as const;
// OWASP-recommended PBKDF2-HMAC-SHA256 work factor for new bundles.
// The iteration count travels inside each bundle, so older bundles
// (100_000) keep opening with their recorded count.
export const OFFLINE_VAULT_ITERATIONS = 600_000;
const MAC_DOMAIN_PREFIX = 'SMARTM1-OFFLINE-VAULT-V1|';

export interface OfflineAnswerKeyEntry {
  correctIndex: 0 | 1 | 2 | 3;
  acceptedAnswers?: string[];
  explanation: string;
  hint?: string;
  explanation_illustration_data?: Record<string, unknown>;
}

export type OfflineAnswerKeyMap = Record<string, OfflineAnswerKeyEntry>;

export interface EncryptedAnswerVault {
  alg: typeof OFFLINE_VAULT_ALG;
  kdf: typeof OFFLINE_VAULT_KDF;
  iterations: number;
  saltB64: string;
  ivB64: string;
  tagB64: string;
  ctB64: string;
  keyCount: number;
  pinHint?: string;
  lockedBy: string;
  lockedByRole: string;
  lockedAt: string;
}

export type SanitizedOfflineQuestion = Omit<
  Question,
  'correctIndex' | 'acceptedAnswers' | 'explanation' | 'hint' | 'explanation_illustration_data'
> & {
  /** Stripped on encrypted offline packs — hydrated only in memory after Parent/Teacher PIN unlock */
  correctIndex?: 0 | 1 | 2 | 3;
  acceptedAnswers?: string[];
  explanation?: string;
  hint?: string;
  explanation_illustration_data?: Record<string, unknown>;
  answerLocked?: boolean;
};

export function validateUnlockPin(rawPin: unknown): { ok: true; pin: string } | { ok: false; error: string } {
  if (typeof rawPin !== 'string') {
    return { ok: false, error: 'กรุณาใส่รหัสออฟไลน์ของแอดมิน (6–32 ตัวอักษร)' };
  }
  const pin = rawPin.trim();
  if (pin.length < 6 || pin.length > 32) {
    return { ok: false, error: 'รหัสออฟไลน์ของแอดมินต้องมี 6–32 ตัวอักษร' };
  }
  return { ok: true, pin };
}

export function sanitizePinHint(rawHint: unknown): string | undefined {
  if (typeof rawHint !== 'string') return undefined;
  const cleaned = rawHint.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120);
  return cleaned || undefined;
}

/**
 * Splits full question records into:
 *  1) Sanitized client-safe questions with ZERO plaintext answers/explanations/hints
 *  2) AES-256-CTR + HMAC-SHA256 authenticated encrypted answer vault keyed via PBKDF2-SHA256(pin, salt)
 */
export async function encryptOfflineAnswerVaultServer(params: {
  questions: Question[];
  pin: string;
  pinHint?: string;
  lockedBy: string;
  lockedByRole: string;
}): Promise<{
  sanitizedQuestions: SanitizedOfflineQuestion[];
  encryptedAnswerVault: EncryptedAnswerVault;
}> {
  const answerMap: OfflineAnswerKeyMap = {};
  const sanitizedQuestions: SanitizedOfflineQuestion[] = params.questions.map((q) => {
    const rawCorrect = Number(q.correctIndex);
    const correctIndex: 0 | 1 | 2 | 3 =
      rawCorrect === 1 || rawCorrect === 2 || rawCorrect === 3 ? rawCorrect : 0;

    answerMap[q.id] = {
      correctIndex,
      ...(Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length > 0
        ? { acceptedAnswers: q.acceptedAnswers }
        : {}),
      explanation: q.explanation || '',
      ...(q.hint ? { hint: q.hint } : {}),
      ...(q.explanation_illustration_data
        ? { explanation_illustration_data: q.explanation_illustration_data }
        : {}),
    };

    const {
      correctIndex: _c,
      acceptedAnswers: _a,
      explanation: _e,
      hint: _h,
      explanation_illustration_data: _ei,
      ...safeRest
    } = q;
    return {
      ...safeRest,
      answerLocked: true,
    };
  });

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  // Async PBKDF2: 600k iterations must not block the event loop
  // while a bundle is being built.
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.pbkdf2(
      Buffer.from(params.pin, 'utf8'),
      salt,
      OFFLINE_VAULT_ITERATIONS,
      64,
      'sha256',
      (err, key) => (err ? reject(err) : resolve(key))
    );
  });
  const encKey = derived.subarray(0, 32);
  const macKey = derived.subarray(32, 64);

  const plaintext = Buffer.from(JSON.stringify(answerMap), 'utf8');
  const cipher = crypto.createCipheriv('aes-256-ctr', encKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

  const macInput = Buffer.concat([
    Buffer.from(MAC_DOMAIN_PREFIX, 'utf8'),
    salt,
    iv,
    ciphertext,
  ]);
  const tag = crypto.createHmac('sha256', macKey).update(macInput).digest();

  const encryptedAnswerVault: EncryptedAnswerVault = {
    alg: OFFLINE_VAULT_ALG,
    kdf: OFFLINE_VAULT_KDF,
    iterations: OFFLINE_VAULT_ITERATIONS,
    saltB64: salt.toString('base64'),
    ivB64: iv.toString('base64'),
    tagB64: tag.toString('base64'),
    ctB64: ciphertext.toString('base64'),
    keyCount: sanitizedQuestions.length,
    ...(params.pinHint ? { pinHint: params.pinHint } : {}),
    lockedBy: params.lockedBy,
    lockedByRole: params.lockedByRole,
    lockedAt: new Date().toISOString(),
  };

  return {
    sanitizedQuestions,
    encryptedAnswerVault,
  };
}
