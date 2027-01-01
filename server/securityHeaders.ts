import type { NextFunction, Request, Response } from 'express';
import { isPreviewMockEnabled } from './previewEnv.ts';

/**
 * Security headers for every response (static SPA, assets and API).
 *
 * CSP is enforcing (not report-only) and intentionally lists only what the
 * app actually loads, verified against index.html and src/**:
 * - Google Fonts stylesheet (fonts.googleapis.com) + font files
 *   (fonts.gstatic.com)
 * - Google Identity Services script/iframe (accounts.google.com) for
 *   Google sign-in; tokeninfo/Drive/Sheets REST calls from the browser
 *   (oauth2.googleapis.com, www.googleapis.com, sheets.googleapis.com)
 * - data:/blob: images and media (SVG illustrations, screenshots,
 *   generated downloads, sound effects)
 * - same-origin WebSocket multiplayer and EventSource live control
 *   ('self' covers ws/wss to the same host), PWA service worker ('self')
 * No 'unsafe-eval' anywhere; 'unsafe-inline' is allowed for styles only
 * (React inline styles, GIS button) and for scripts only in local dev
 * (Vite react-refresh preamble). Downloaded offline/printable HTML files
 * are blob: documents opened separately, so these headers do not apply
 * to them.
 */
export function buildContentSecurityPolicy(
  production: boolean,
  previewMock = false
): string {
  const scriptSrc = production
    ? "script-src 'self' https://accounts.google.com"
    : "script-src 'self' 'unsafe-inline' https://accounts.google.com";
  const connectSrc = production
    ? "connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com https://sheets.googleapis.com"
    : "connect-src 'self' ws: wss: https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com https://sheets.googleapis.com";
  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https://cdn.jsdelivr.net",
    "media-src 'self' data: blob:",
    connectSrc,
    'frame-src https://accounts.google.com',
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    // AI Studio Preview embeds the app in an iframe on
    // aistudio.google.com. Relax frame-ancestors only in preview-mock
    // mode (local SQLite, no Turso, no Render — see previewEnv.ts);
    // the real site always keeps 'self'.
    previewMock
      ? "frame-ancestors 'self' https://aistudio.google.com"
      : "frame-ancestors 'self'",
  ].join('; ');
}

/**
 * Permissions-Policy: the app uses the microphone (English speech
 * recognition), fullscreen (exam runner) and clipboard write (admin
 * copy buttons) on its own origin only. Camera/geolocation/payment/USB/
 * screen capture are never used, so they are disabled outright.
 */
const PERMISSIONS_POLICY = [
  'camera=()',
  'geolocation=()',
  'payment=()',
  'usb=()',
  'display-capture=()',
  'microphone=(self)',
  'fullscreen=(self)',
  'clipboard-write=(self)',
  'autoplay=(self)',
].join(', ');

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  // Render terminates TLS at its proxy and forwards the original scheme.
  const forwarded = req.headers['x-forwarded-proto'];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return typeof first === 'string' && first.split(',')[0].trim().toLowerCase() === 'https';
}

export function createSecurityHeadersMiddleware(
  options: { production?: boolean; previewMock?: boolean } = {}
) {
  const production = options.production ?? process.env.NODE_ENV !== 'development';
  const previewMock = options.previewMock ?? isPreviewMockEnabled();
  const csp = buildContentSecurityPolicy(production, previewMock);
  return function securityHeaders(req: Request, res: Response, next: NextFunction): void {
    res.removeHeader('X-Powered-By');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Browsers enforce the strictest of X-Frame-Options and CSP
    // frame-ancestors, so preview must omit X-Frame-Options entirely
    // for the AI Studio iframe to load. Real deployments keep it.
    if (!previewMock) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
    // allow-popups keeps the Google sign-in popup able to talk back.
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    // HSTS only over real HTTPS so local http development is never pinned.
    // No preload: that is effectively irreversible.
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}
