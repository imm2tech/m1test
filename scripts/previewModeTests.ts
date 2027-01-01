import assert from 'node:assert/strict';
import { isPreviewMockEnabled } from '../server/previewEnv.ts';
import {
  buildContentSecurityPolicy,
  createSecurityHeadersMiddleware,
} from '../server/securityHeaders.ts';
import { ensurePreviewAccounts, findPreviewAccount } from '../server/previewMode.ts';

// Gate matrix: real deployment signals always close preview.
assert.equal(isPreviewMockEnabled({ NODE_ENV: 'development' }), true, 'local dev opens');
assert.equal(isPreviewMockEnabled({}), true, 'no env = local preview');
assert.equal(
  isPreviewMockEnabled({ NODE_ENV: 'production', DISABLE_HMR: 'true' }),
  true,
  'AI Studio Preview opens'
);
assert.equal(
  isPreviewMockEnabled({
    NODE_ENV: 'production',
    APP_URL: 'https://ais-dev-example.asia-east1.run.app',
  }),
  true,
  'AI Studio run.app APP_URL opens'
);
assert.equal(
  isPreviewMockEnabled({ NODE_ENV: 'production', ENABLE_PREVIEW_MOCK: '1' }),
  true,
  'explicit switch opens without Turso/Render'
);
assert.equal(isPreviewMockEnabled({ NODE_ENV: 'production' }), false, 'plain production closed');
assert.equal(
  isPreviewMockEnabled({ NODE_ENV: 'development', TURSO_DATABASE_URL: 'libsql://x' }),
  false,
  'Turso URL closes even in dev'
);
assert.equal(
  isPreviewMockEnabled({ DISABLE_HMR: 'true', TURSO_AUTH_TOKEN: 'secret' }),
  false,
  'Turso token closes AI Studio preview'
);
assert.equal(
  isPreviewMockEnabled({ DISABLE_HMR: 'true', RENDER: 'true' }),
  false,
  'Render closes preview'
);
assert.equal(
  isPreviewMockEnabled({ NODE_ENV: 'development', DISABLE_PREVIEW_MOCK: '1' }),
  false,
  'kill switch closes preview'
);
assert.equal(
  isPreviewMockEnabled({ ENABLE_PREVIEW_MOCK: '1', RENDER_SERVICE_ID: 'srv-x' }),
  false,
  'explicit switch cannot override Render'
);

// Security headers: real site stays strict, preview relaxes iframe only.
const prodCsp = buildContentSecurityPolicy(true, false);
assert.ok(prodCsp.includes("frame-ancestors 'self'"), 'prod CSP frame-ancestors self');
assert.ok(!prodCsp.includes('aistudio.google.com'), 'prod CSP has no AI Studio');
const previewCsp = buildContentSecurityPolicy(false, true);
assert.ok(
  previewCsp.includes("frame-ancestors 'self' https://aistudio.google.com"),
  'preview CSP allows AI Studio iframe'
);

function runMiddleware(previewMock: boolean): Map<string, string> {
  const headers = new Map<string, string>();
  const req = { secure: false, headers: {} } as never;
  const res = {
    removeHeader: (name: string) => headers.delete(name),
    setHeader: (name: string, value: string) => headers.set(name, value),
  } as never;
  createSecurityHeadersMiddleware({ production: !previewMock, previewMock })(
    req,
    res,
    () => undefined
  );
  return headers;
}
const prodHeaders = runMiddleware(false);
assert.equal(prodHeaders.get('X-Frame-Options'), 'SAMEORIGIN', 'prod X-Frame-Options');
const previewHeaders = runMiddleware(true);
assert.equal(previewHeaders.has('X-Frame-Options'), false, 'preview omits X-Frame-Options');
assert.ok(
  String(previewHeaders.get('Content-Security-Policy')).includes(
    'https://aistudio.google.com'
  ),
  'preview CSP header allows AI Studio'
);

// Mock accounts: known set only, and seeding is a no-op (returns [])
// when the gate is closed, without touching the database at all.
assert.equal(findPreviewAccount('preview_p4')?.gradeLevel, 'P4');
assert.equal(findPreviewAccount('@preview_p6')?.gradeLevel, 'P6');
assert.equal(findPreviewAccount('preview_admin')?.role, 'SUPER_ADMIN');
assert.equal(findPreviewAccount('mung'), null, 'real usernames are not mock accounts');

const savedEnv = { ...process.env };
process.env.TURSO_DATABASE_URL = 'libsql://real.example';
process.env.NODE_ENV = 'production';
try {
  const explodingDb = {
    execute: async () => {
      throw new Error('database must not be touched when preview is closed');
    },
  } as never;
  const seeded = await ensurePreviewAccounts(explodingDb);
  assert.deepEqual(seeded, [], 'closed gate seeds nothing');
} finally {
  process.env = savedEnv;
}

console.log('previewModeTests: all assertions passed');
