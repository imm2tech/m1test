import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import {
  checkpointAndCloseAuthDb,
  getActiveAuthDbPath,
  getAuthDatabase,
} from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { ensureTursoSchema } from './server/tursoDb.ts';
import { flushDurableMirror, hydrateDurableTables } from './server/tursoDurableStore.ts';
import {
  ensureProtectedQuestionBankSeeded,
  prewarmAutomaticQuestionDecisions,
} from './server/secureQuestionStore.ts';
import {
  applyQuestionOverrides,
  captureQuestionBaseline,
  isSeedQuestion,
  scheduleQuestionOverrideSync,
} from './server/tursoQuestionQcStore.ts';
import {
  upgradeCustomAptitudeExplanations,
  upgradeCustomEnglishExplanations,
  upgradeCustomMathExplanations,
  upgradeCustomScienceExplanations,
  upgradeCustomSocialExplanations,
  upgradeCustomThaiExplanations,
} from './server/customExplanationUpgrade.ts';

import { createCompressionMiddleware } from './server/compression.ts';
import { createSecurityHeadersMiddleware } from './server/securityHeaders.ts';
import { createJsonBodyParser } from './server/bodyLimits.ts';
import { isPreviewMockEnabled } from './server/previewEnv.ts';
import { ensurePreviewAccounts } from './server/previewMode.ts';

import type { MultiplayerHub } from './server/multiplayerRoutes.ts';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distDir));
  // Security headers first so static files, the SPA shell and API
  // responses (including errors) all carry them.
  app.use(createSecurityHeadersMiddleware({ production: isProd }));
  // Compress JS/CSS/JSON at the origin: the free Render workspace has
  // only 5 GB outbound bandwidth/month. Gzip-only, bodies >= 4 KB, to
  // keep CPU/RAM low on the 512 MB free instance.
  app.use(createCompressionMiddleware());
  // Per-route body limits: 16 MB only for import/upload routes.
  app.use(createJsonBodyParser());
  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  try {
    await ensureTursoSchema();
    console.log('[turso] schema ready');
    // AI Studio Preview / local mock accounts. The gate requires the
    // local SQLite fallback (no Turso env) and no Render env, so this
    // never seeds anything into the real database.
    if (isPreviewMockEnabled()) {
      await ensurePreviewAccounts();
      console.log('[preview] mock accounts ready (local SQLite only, no Turso)');
    }
  } catch (err) {
    console.error('[turso] schema init failed, Turso API will return errors:', err);
  }

  const db = getAuthDatabase();
  try {
    await hydrateDurableTables(db);
  } catch (err) {
    console.error('[durable] hydrate failed, continuing with local state:', err);
  }
  try {
    // Seed the question bank from code, remember the pure-seed baseline,
    // then re-apply admin QC edits / withdrawals / custom questions stored
    // as overrides in Turso so they survive deploys.
    const preExisting = db
      .prepare('SELECT COUNT(*) AS c FROM protected_questions')
      .get() as { c: number };
    ensureProtectedQuestionBankSeeded(db);
    captureQuestionBaseline(db, Number(preExisting.c));
    await applyQuestionOverrides(db);
    // Custom (admin-created / persisted dynamic) questions of every subject only
    // exist in Turso data, so their detailed-explanation upgrade runs
    // here, after overrides are restored. Explanation column only,
    // originals backed up; the diff sync persists the result to Turso.
    const customUpgrade = upgradeCustomMathExplanations(db, isSeedQuestion);
    const customScienceUpgrade = upgradeCustomScienceExplanations(
      db,
      isSeedQuestion
    );
    const customEnglishUpgrade = upgradeCustomEnglishExplanations(
      db,
      isSeedQuestion
    );
    const customThaiUpgrade = upgradeCustomThaiExplanations(db, isSeedQuestion);
    const customSocialUpgrade = upgradeCustomSocialExplanations(
      db,
      isSeedQuestion
    );
    const customAptitudeUpgrade = upgradeCustomAptitudeExplanations(
      db,
      isSeedQuestion
    );
    if (
      customUpgrade.upgraded > 0 ||
      customScienceUpgrade.upgraded > 0 ||
      customEnglishUpgrade.upgraded > 0 ||
      customThaiUpgrade.upgraded > 0 ||
      customSocialUpgrade.upgraded > 0 ||
      customAptitudeUpgrade.upgraded > 0
    ) {
      scheduleQuestionOverrideSync(db);
    }
  } catch (err) {
    console.error('[qc-durable] question override restore failed, continuing:', err);
  }
  const hubHolder: { current: MultiplayerHub | null } = { current: null };
  app.use(
    '/api',
    createApiRouter(db, {
      onMultiplayerHubCreated: (hub) => {
        hubHolder.current = hub;
      },
    })
  );

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in Express middlewareMode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.send(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    // The app shell and everything that points at hashed chunks must
    // never come from an HTTP cache after a deploy: a stale index.html
    // (or sw.js / boot-watchdog.js / manifest) references chunk hashes
    // the new deploy removed, which is the "โหลดนานผิดปกติ อาจเป็นแคช
    // เวอร์ชันเก่า" boot hang. no-store only stops the HTTP cache; the
    // service worker precache (CacheStorage) still holds the shell for
    // offline use, and hashed /assets/ below stay immutable.
    const NO_STORE_CACHE_CONTROL = 'no-cache, no-store, must-revalidate';
    const NO_STORE_BASENAMES = new Set([
      'index.html',
      'sw.js',
      'boot-watchdog.js',
      'manifest.webmanifest',
    ]);
    app.use(
      express.static(distDir, {
        // Hashed build assets never change: let browsers/CDN keep them so
        // the free instance is not re-serving multi-MB chunks every visit.
        setHeaders: (res, filePath) => {
          if (NO_STORE_BASENAMES.has(path.basename(filePath))) {
            res.setHeader('Cache-Control', NO_STORE_CACHE_CONTROL);
          } else if (/\/assets\//.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(?:jpg|jpeg|png|webp|svg|ico|woff2?)$/i.test(filePath)) {
            // Unhashed artwork/icons: cache a week instead of
            // re-downloading ~1 MB images on every visit.
            res.setHeader('Cache-Control', 'public, max-age=604800');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      // A missing static file must 404, never return the SPA shell with
      // 200: index.html served as a .js chunk fails module loading, and
      // the service worker's CacheFirst runtime cache would store that
      // HTML under the chunk URL and keep serving it. Real files are
      // already served by express.static above, so anything reaching
      // here under /assets/ or /ws/, under /api/ (unknown API route),
      // or with a file extension does not exist. Plain GET /ws/* is not
      // the WebSocket upgrade (handled on the HTTP server), so 404ing
      // it cannot break multiplayer.
      if (
        /^\/(?:assets|ws|api)\//.test(req.path) ||
        /\.[a-z0-9]+$/i.test(req.path)
      ) {
        res.setHeader('Cache-Control', NO_STORE_CACHE_CONTROL);
        res.status(404).type('text/plain').send('Not found');
        return;
      }
      res.setHeader('Cache-Control', NO_STORE_CACHE_CONTROL);
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    console.warn(`[server] Production mode active but dist directory not found at ${distDir}`);
  }

  const PORT = Number(process.env.PORT) || 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `SMART M.1 EXAM MASTER server running on http://0.0.0.0:${PORT} (AUTH_DB_PATH=${getActiveAuthDbPath()})`
    );
  });
  // Render's proxy reuses upstream connections longer than Node's default
  // 5s keep-alive; when the proxy sends a request on a socket Node already
  // closed, users see intermittent 502 Bad Gateway (x-render-routing:
  // no-deploy) while the process itself never restarts. Keep sockets open
  // longer than the proxy idle timeout.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  hubHolder.current?.attachWebSocketServer(server);
  // Warm the automatic-QC decision cache in the background right after
  // listen: restored from the Turso signature cache this is fast, and
  // even a full audit then happens before the first child presses Daily
  // instead of inside that request.
  setImmediate(() => {
    try {
      const warmed = prewarmAutomaticQuestionDecisions(db);
      console.log(
        `[qc-cache] prewarmed ${warmed.questions} decisions from ${warmed.source} in ${warmed.elapsedMs}ms`
      );
    } catch (err) {
      console.error('[qc-cache] prewarm failed, first set creation will compute it:', err);
    }
  });

  const gracefulShutdown = () => {
    server.close(() => {
      // Best effort: push pending durable snapshots before exiting.
      Promise.race([
        flushDurableMirror(db),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]).finally(() => {
        checkpointAndCloseAuthDb();
        process.exit(0);
      });
    });
    setTimeout(() => {
      checkpointAndCloseAuthDb();
      process.exit(0);
    }, 3000).unref();
  };

  process.once('SIGINT', gracefulShutdown);
  process.once('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
