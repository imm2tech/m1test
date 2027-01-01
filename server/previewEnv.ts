/**
 * Preview-mock gate.
 *
 * The mock accounts exist only for Google AI Studio Preview / local
 * development with the local SQLite fallback. They must never appear
 * on the real site, so this gate fails closed whenever any real
 * deployment signal is present:
 * - Turso configured (URL or token): real database -> closed.
 * - Render environment: real deployment -> closed.
 * - DISABLE_PREVIEW_MOCK=1: explicit kill switch -> closed.
 *
 * When none of those apply, preview opens for local development
 * (NODE_ENV is not production), for the AI Studio Preview runtime
 * (DISABLE_HMR=true or an ais-*.run.app APP_URL, the same signals
 * /api/system/version already uses to label the runtime), or when
 * ENABLE_PREVIEW_MOCK=1 is set explicitly for a throwaway preview
 * deployment without Turso.
 */
export type PreviewEnv = Record<string, string | undefined>;

function truthy(value: string | undefined): boolean {
  return ['1', 'true', 'yes'].includes(String(value || '').trim().toLowerCase());
}

function nonEmpty(value: string | undefined): boolean {
  return Boolean(String(value || '').trim());
}

export function hasTursoEnv(env: PreviewEnv = process.env): boolean {
  return nonEmpty(env.TURSO_DATABASE_URL) || nonEmpty(env.TURSO_AUTH_TOKEN);
}

export function isRenderEnv(env: PreviewEnv = process.env): boolean {
  return (
    truthy(env.RENDER) ||
    nonEmpty(env.RENDER_SERVICE_ID) ||
    nonEmpty(env.RENDER_EXTERNAL_URL) ||
    nonEmpty(env.RENDER_GIT_COMMIT)
  );
}

export function isAiStudioPreviewEnv(env: PreviewEnv = process.env): boolean {
  if (truthy(env.AI_STUDIO_PREVIEW)) return true;
  if (truthy(env.DISABLE_HMR)) return true;
  const appUrl = String(env.APP_URL || '').trim();
  if (appUrl) {
    try {
      const host = new URL(appUrl).hostname.toLowerCase();
      if (host.startsWith('ais-') && host.endsWith('.run.app')) return true;
    } catch {
      // Invalid APP_URL is not an AI Studio signal.
    }
  }
  const service = String(env.K_SERVICE || '').trim().toLowerCase();
  return service.startsWith('ais-');
}

export function isPreviewMockEnabled(env: PreviewEnv = process.env): boolean {
  if (truthy(env.DISABLE_PREVIEW_MOCK)) return false;
  if (hasTursoEnv(env)) return false;
  if (isRenderEnv(env)) return false;
  if (truthy(env.ENABLE_PREVIEW_MOCK)) return true;
  if (String(env.NODE_ENV || '').trim().toLowerCase() !== 'production') return true;
  return isAiStudioPreviewEnv(env);
}
