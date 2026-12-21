import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const rootDir = import.meta.dirname;
  const pkgJson = JSON.parse(
    fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8')
  ) as { version?: string; revision?: string };
  const appVersion = (pkgJson.version || '3.3.0').trim();
  const appRevision = (pkgJson.revision || 'rev.08').trim();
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
