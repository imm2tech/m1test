/**
 * Boot-stuck regression tests:
 * 1. Skeleton watchdog shows recovery after the timeout when the app
 *    bundle never mounts (stale SW shell / chunk 404 / slow network).
 * 2. Mounted app cancels the watchdog — no recovery over a live app,
 *    so an update can never interrupt a running exam via this path.
 * 3. /assets/ script error surfaces recovery fast; third-party
 *    script errors are ignored.
 * 4. Clear-cache recovery unregisters SW + deletes CacheStorage and
 *    reloads fresh, without touching localStorage (offline packs,
 *    saved answers).
 * 5. Session restore fetch has a hard deadline (hung API rejects as
 *    timeout instead of pending forever) and no-session 401 settles
 *    to the login screen.
 * 6. Server: shell/sw/watchdog/manifest are no-store, missing static
 *    files 404 as text/plain (never the SPA shell with 200), and
 *    hashed /assets/ stay immutable.
 * 7. Workbox: navigate fallback denylist covers /assets/, /ws/ and
 *    /boot-watchdog.js; the lazy-chunk runtime cache refuses HTML
 *    bodies and uses a fresh cache name (v1 may hold poisoned HTML).
 * 8. Auth timeout scope: only resolve-profile gets the short 10s
 *    deadline; the shared apiFetch default stays generous so
 *    student-state saves / large loads are not aborted mid-flight.
 * 9. Updating screen releases itself after 5s when no reload arrives
 *    in this tab, without ever reloading (cannot cut an exam).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const watchdogSource = fs.readFileSync(
  path.resolve(import.meta.dirname, '../public/boot-watchdog.js'),
  'utf8'
);

interface FakeEl {
  id: string;
  type: string;
  textContent: string;
  disabled: boolean;
  style: { cssText: string };
  children: FakeEl[];
  parentNode: FakeEl | null;
  attrs: Record<string, string>;
  listeners: Record<string, Array<() => void>>;
  setAttribute: (k: string, v: string) => void;
  appendChild: (c: FakeEl) => FakeEl;
  removeChild: (c: FakeEl) => void;
  addEventListener: (t: string, fn: () => void) => void;
  click: () => void;
}

function makeEl(): FakeEl {
  const el: FakeEl = {
    id: '',
    type: '',
    textContent: '',
    disabled: false,
    style: { cssText: '' },
    children: [],
    parentNode: null,
    attrs: {},
    listeners: {},
    setAttribute(k, v) {
      el.attrs[k] = v;
    },
    appendChild(c) {
      c.parentNode = el;
      el.children.push(c);
      return c;
    },
    removeChild(c) {
      el.children = el.children.filter((x) => x !== c);
      c.parentNode = null;
    },
    addEventListener(t, fn) {
      (el.listeners[t] ||= []).push(fn);
    },
    click() {
      for (const fn of el.listeners.click || []) fn();
    },
  };
  return el;
}

function findById(el: FakeEl, id: string): FakeEl | null {
  if (el.id === id) return el;
  for (const child of el.children) {
    const found = findById(child, id);
    if (found) return found;
  }
  return null;
}

function findButtons(el: FakeEl, out: FakeEl[] = []): FakeEl[] {
  if (el.type === 'button') out.push(el);
  for (const child of el.children) findButtons(child, out);
  return out;
}

function bootWatchdog() {
  const skeletonInner = makeEl();
  skeletonInner.id = 'boot-skeleton-inner';
  const loadingText = makeEl();
  loadingText.id = 'boot-loading-text';
  skeletonInner.appendChild(loadingText);
  const root = makeEl();
  root.id = 'root';
  root.appendChild(skeletonInner);

  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const windowListeners: Record<string, Array<(e: unknown) => void>> = {};
  const calls = {
    reload: 0,
    replace: [] as string[],
    cacheDeleted: [] as string[],
    swUnregistered: 0,
    localStorageCleared: 0,
  };

  const fakeWindow: Record<string, unknown> = {
    location: {
      pathname: '/',
      reload: () => {
        calls.reload += 1;
      },
      replace: (url: string) => {
        calls.replace.push(url);
      },
    },
    caches: {
      keys: async () => ['workbox-precache-v2', 'smart-m1-lazy-chunks-v1'],
      delete: async (key: string) => {
        calls.cacheDeleted.push(key);
        return true;
      },
    },
    localStorage: {
      clear: () => {
        calls.localStorageCleared += 1;
      },
    },
    setTimeout: (fn: () => void, ms: number) => {
      timers.push({ fn, ms, cleared: false });
      return timers.length;
    },
    clearTimeout: (id: number) => {
      if (timers[id - 1]) timers[id - 1].cleared = true;
    },
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      (windowListeners[type] ||= []).push(fn);
    },
  };
  const fakeDocument = {
    documentElement: {
      getAttribute: () => null,
    },
    getElementById: (id: string) => findById(root, id),
    createElement: () => makeEl(),
  };
  const fakeNavigator = {
    serviceWorker: {
      getRegistrations: async () => [
        {
          unregister: async () => {
            calls.swUnregistered += 1;
            return true;
          },
        },
      ],
    },
  };

  const sandbox: Record<string, unknown> = {
    window: fakeWindow,
    document: fakeDocument,
    navigator: fakeNavigator,
    Promise,
    console,
  };
  vm.createContext(sandbox);
  vm.runInContext(watchdogSource, sandbox);

  const fireTimers = (ms: number) => {
    for (const t of timers.filter((x) => x.ms === ms && !x.cleared)) t.fn();
  };
  const watchdog = fakeWindow.__SMART_M1_BOOT_WATCHDOG__ as {
    timeoutMs: number;
    cancel: () => void;
    isMounted: () => boolean;
  };
  return { root, timers, windowListeners, calls, fireTimers, watchdog, fakeWindow };
}

// 1) Bundle never mounts -> recovery after 10s with both buttons.
{
  const env = bootWatchdog();
  assert.equal(env.watchdog.timeoutMs, 10_000);
  assert.equal(findById(env.root, 'boot-recovery'), null);
  env.fireTimers(10_000);
  const box = findById(env.root, 'boot-recovery');
  assert.ok(box, 'recovery box must appear after boot timeout');
  const labels = findButtons(box).map((b) => b.textContent);
  assert.deepEqual(labels, ['ลองโหลดใหม่', 'ล้างแคชและเข้าสู่ระบบใหม่']);

  // 4) Clear-cache button: SW + CacheStorage cleared, fresh reload,
  //    localStorage untouched.
  const clearBtn = findButtons(box)[1];
  clearBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(env.calls.cacheDeleted.sort(), [
    'smart-m1-lazy-chunks-v1',
    'workbox-precache-v2',
  ]);
  assert.equal(env.calls.swUnregistered, 1);
  assert.equal(env.calls.localStorageCleared, 0);
  assert.equal(env.calls.replace.length, 1);
  assert.match(env.calls.replace[0], /^\/\?boot-retry=\d+$/);
}

// 2) App mounts in time -> watchdog cancelled, no recovery ever.
{
  const env = bootWatchdog();
  env.fakeWindow.__SMART_M1_MOUNTED__ = true;
  env.watchdog.cancel();
  env.fireTimers(10_000);
  assert.equal(findById(env.root, 'boot-recovery'), null);
  assert.equal(env.watchdog.isMounted(), true);
}

// 3) /assets/ chunk error -> fast recovery; third-party ignored.
{
  const env = bootWatchdog();
  const onError = env.windowListeners.error[0];
  onError({ target: { src: 'https://accounts.google.com/gsi/client' } });
  env.fireTimers(800);
  assert.equal(findById(env.root, 'boot-recovery'), null);
  onError({ target: { src: 'https://m1test.pages.dev/assets/index-OLDHASH.js' } });
  env.fireTimers(800);
  assert.ok(findById(env.root, 'boot-recovery'), 'chunk 404 must show recovery fast');
}

// 5) Session restore deadlines + no-session settles to login.
{
  const { resolveFirebaseUserProfile, subscribePersistentAuth } = await import(
    '../src/lib/firestoreAuthStore.ts'
  );
  const realFetch = globalThis.fetch;

  // Hung API: must reject as timeout, not pend forever.
  globalThis.fetch = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    })) as typeof fetch;
  const started = Date.now();
  await assert.rejects(
    () => resolveFirebaseUserProfile(60),
    /หมดเวลารอเซิร์ฟเวอร์/
  );
  assert.ok(Date.now() - started < 2000, 'timeout must settle quickly');

  // No session: 401 -> onReady({ user: null }) -> login screen.
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ error: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
  const settled = await new Promise<{ user: unknown }>((resolve) => {
    subscribePersistentAuth((res) => resolve(res as { user: unknown }));
  });
  assert.equal(settled.user, null);

  globalThis.fetch = realFetch;
}

// 6) Server cache headers + honest 404 for missing static files.
{
  const server = fs.readFileSync(
    path.resolve(import.meta.dirname, '../server.ts'),
    'utf8'
  );
  assert.match(server, /'no-cache, no-store, must-revalidate'/);
  for (const name of ['index.html', 'sw.js', 'boot-watchdog.js', 'manifest.webmanifest']) {
    assert.ok(server.includes(`'${name}'`), `no-store list must include ${name}`);
  }
  // SPA fallback: missing asset/ws/api/extension paths 404 text/plain,
  // everything else gets the shell with no-store.
  assert.ok(server.includes('/^\\/(?:assets|ws|api)\\//'), 'fallback must 404 assets/ws/api');
  assert.match(server, /res\.status\(404\)\.type\('text\/plain'\)\.send\('Not found'\)/);
  assert.match(
    server,
    /res\.setHeader\('Cache-Control', NO_STORE_CACHE_CONTROL\);\s*res\.sendFile\(path\.join\(distDir, 'index\.html'\)\)/
  );
  // Real hashed assets keep their long immutable cache (offline/PWA
  // behaviour for actual chunks is unchanged).
  assert.match(server, /public, max-age=31536000, immutable/);
}

// 7) Workbox denylist + HTML-proof lazy-chunk runtime cache.
{
  const vite = fs.readFileSync(
    path.resolve(import.meta.dirname, '../vite.config.ts'),
    'utf8'
  );
  assert.match(vite, /navigateFallbackDenylist: \[/);
  for (const pattern of ['/^\\/api\\//', '/^\\/assets\\//', '/^\\/ws\\//', '/^\\/boot-watchdog\\.js$/']) {
    assert.ok(vite.includes(pattern), `denylist must include ${pattern}`);
  }
  assert.match(vite, /cacheName: 'smart-m1-lazy-chunks-v2'/);
  assert.match(vite, /cacheWillUpdate:/);
  assert.ok(vite.includes('text\\/html'), 'cacheWillUpdate must reject HTML bodies');
}

// 8) Timeout scope: short deadline only on the auth/profile path.
{
  const store = fs.readFileSync(
    path.resolve(import.meta.dirname, '../src/lib/firestoreAuthStore.ts'),
    'utf8'
  );
  assert.match(store, /timeoutMs = 60_000/);
  assert.match(store, /timeoutMs = 10_000/);
  assert.match(store, /หมดเวลารอเซิร์ฟเวอร์/);
  assert.match(store, /new AbortController\(\)/);

  // A slow-but-alive profile response inside the deadline succeeds.
  const { resolveFirebaseUserProfile } = await import(
    '../src/lib/firestoreAuthStore.ts'
  );
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    await new Promise((r) => setTimeout(r, 80));
    return new Response(JSON.stringify({ user: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  const slow = await resolveFirebaseUserProfile(2_000);
  assert.equal(slow.user, null);
  globalThis.fetch = realFetch;
}

// 9) Updating-screen watchdog releases after 5s, never reloads.
{
  const app = fs.readFileSync(
    path.resolve(import.meta.dirname, '../src/App.tsx'),
    'utf8'
  );
  const start = app.indexOf('Updating-screen watchdog');
  assert.ok(start >= 0, 'updating watchdog must exist');
  const block = app.slice(start, app.indexOf('const handleUpdateDetected', start));
  assert.match(block, /bootUpdatePhase !== 'updating'/);
  assert.match(block, /5_000/);
  assert.match(block, /setBootUpdatePhase\('done'\)/);
  assert.doesNotMatch(block, /location\.reload/);
}

console.log('bootWatchdogTests: PASS');
