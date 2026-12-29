/**
 * Client-safe error messages.
 *
 * Domain errors written for users (Thai, actionable) pass through.
 * Anything that looks like a raw database/driver/runtime error —
 * SQL text, table/column names, constraint details, file paths,
 * stack fragments, upstream API payloads — is logged server-side
 * and replaced with a generic Thai message, so responses never
 * leak schema or infrastructure details.
 */
const INTERNAL_PATTERNS =
  /sqlite|libsql|turso|sql|select\s|insert\s|update\s|delete\s|constraint|no such table|no such column|database|econn|etimedout|enotfound|fetch failed|node_modules|\/home\/|\/usr\/|stack|at\s+\w+\s*\(|gemini|api[_ ]?key|quota|resource_exhausted|internal error|unexpected token|syntaxerror|typeerror|referenceerror/i;

export function isClientSafeMessage(message: string): boolean {
  if (!message || message.length > 300) return false;
  if (INTERNAL_PATTERNS.test(message)) return false;
  // Intended user-facing messages in this codebase are Thai (or a
  // small set of stable English codes handled by callers). A purely
  // English sentence from a library is treated as internal.
  return /[\u0E00-\u0E7F]/.test(message);
}

/** For 4xx domain errors: keep the Thai message, hide internals. */
export function publicErrorMessage(err: unknown, fallback: string): string {
  const message = err instanceof Error ? err.message : '';
  if (isClientSafeMessage(message)) return message;
  if (message) console.error('[api] internal error hidden from client:', err);
  return fallback;
}

/** For 5xx paths: always generic to the client, full log here. */
export function serverErrorMessage(err: unknown, fallback: string): string {
  console.error('[api] server error:', err);
  return fallback;
}
