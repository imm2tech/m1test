import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const rootDir = import.meta.dirname;
  const pkgJson = JSON.parse(
    fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8')
  ) as { version?: string; revision?: string };
  const appVersion = (pkgJson.version || '3.3.2').trim();
  const appRevision = (pkgJson.revision || 'rev.22').trim();
  const commitSha =
    process.env.RENDER_GIT_COMMIT ||
    process.env.GITHUB_SHA ||
    process.env.COMMIT_SHA ||
    '';
  const deployEnv =
    process.env.RENDER === 'true'
      ? 'Render'
      : process.env.APP_URL?.includes('run.app') || process.env.DISABLE_HMR === 'true'
        ? 'AI Studio'
        : 'Local / Preview';

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_REVISION__: JSON.stringify(appRevision),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      __COMMIT_SHA__: JSON.stringify(commitSha),
      __DEPLOY_ENV__: JSON.stringify(deployEnv),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
        manifest: {
          id: '/',
          name: 'SMART M.1 EXAM MASTER',
          short_name: 'SmartM1',
          description: 'ระบบเตรียมสอบเข้า ม.1 และ O-NET ป.6 พร้อม Offline Pack & Go ใช้งานได้ทันทีแม้อยู่ในที่ไม่มีอินเทอร์เน็ต',
          theme_color: '#0F4C81',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          lang: 'th',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,webp,woff,woff2}'],
          // Do not precache heavy lazy chunks: every deploy made each
          // device re-download ~23 MB through the free instance, which
          // starved request handling (intermittent 502s). These load on
          // demand and are runtime-cached by the browser instead.
          globIgnores: [
            // precache เฉพาะ app shell: chunk โหลดตามต้องการ + runtime cache
            '**/feature-*.js',
            '**/vendor-firebase-*.js',
            '**/vendor-charts-*.js',
            '**/question-data-*.js',
            // รูป Game Arena (WebP) โหลดเมื่อเข้าลานเกม + runtime cache ด้านล่าง
            '**/src/assets/images/**',
          ],
          navigateFallback: '/index.html',
          // Never answer these with the precached shell: a stale chunk
          // URL, the WebSocket endpoint, or the boot watchdog must hit
          // the network (and 404 honestly) instead of receiving
          // index.html with a 200 that the browser then tries to run
          // as JavaScript.
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/assets\//,
            /^\/ws\//,
            /^\/boot-watchdog\.js$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 15,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 30,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              // chunk ที่มี hash ในชื่อไฟล์: โหลดครั้งแรกแล้ว cache ใช้ซ้ำ/offline ได้
              urlPattern: /\/assets\/.*\.(?:js|css)$/i,
              handler: 'CacheFirst',
              options: {
                // v2: v1 may already hold index.html stored under chunk
                // URLs from when the SPA fallback answered missing
                // chunks with 200 HTML; a new cache name abandons those
                // poisoned entries instead of serving them forever.
                cacheName: 'smart-m1-lazy-chunks-v2',
                expiration: {
                  maxEntries: 40,
                  maxAgeSeconds: 60 * 60 * 24 * 90,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
                plugins: [
                  {
                    // Workbox serializes this function into sw.js, so it
                    // must stay a single self-contained expression. An
                    // HTML body is never a JS/CSS chunk: refuse to cache
                    // it (returning null) so a fallback/proxy mistake
                    // cannot poison the chunk cache. The response is
                    // still returned to the page either way.
                    cacheWillUpdate: async ({ response }: { response: Response }) =>
                      /text\/html/i.test(response.headers.get('content-type') || '')
                        ? null
                        : response,
                  },
                ],
              },
            },
            // Game arena images load from jsDelivr CDN (saves Render
            // bandwidth). No SW runtime cache for them: cross-origin
            // CacheFirst opaque responses broke image rendering in
            // production; the CDN HTTP cache (7 days) covers reuse.
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    build: {
      // ไม่ preload chunk โหลดตามต้องการ (แอดมิน/ลานเกม/ผู้ปกครอง/สอบ/Firebase/กราฟ)
      // นักเรียนโหลดครั้งแรกเฉพาะ app shell จริง ๆ
      modulePreload: {
        resolveDependencies: (_filename, deps) =>
          deps.filter(
            (dep) =>
              !/feature-(admin|game-arena|parent|exam)-/.test(dep) &&
              !dep.includes('vendor-firebase-') &&
              !dep.includes('vendor-charts-')
          ),
      },
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-firebase',
                test: /node_modules[\\/](firebase|@firebase)[\\/]/,
                priority: 25,
              },
              {
                name: 'vendor-charts',
                test: /node_modules[\\/](recharts|d3-|victory-vendor)[\\/]/,
                priority: 20,
              },
              {
                name: 'vendor-ui',
                test: /node_modules[\\/](lucide-react|motion|framer-motion|jszip|modern-screenshot)[\\/]/,
                priority: 15,
              },
              {
                name: 'question-data',
                test: /src[\\/]data[\\/]/,
                priority: 12,
              },
              {
                name: 'feature-admin',
                test: /src[\\/](views[\\/]AdminCenterView|components[\\/](Admin|AcademicQualityControl|MasteryPolicy|QuestionImport))/,
                priority: 11,
              },
              {
                name: 'feature-game-arena',
                test: /src[\\/](views[\\/]GameArenaView|components[\\/]game[\\/]|lib[\\/](gameArenaEngine|matchDecksExpanded|gameSoundFx))/,
                priority: 10,
              },
              {
                name: 'feature-parent',
                test: /src[\\/](views[\\/]ParentDashboardView|lib[\\/]parent)/,
                priority: 9,
              },
              {
                name: 'feature-exam',
                test: /src[\\/](components[\\/](ExamRunner|QuestionIllustration|StructuredQuestionWidget|FiveColumnResultTable)|views[\\/](ExamCenterView|SmartLearningView|QuestionBankView))/,
                priority: 8,
              },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
