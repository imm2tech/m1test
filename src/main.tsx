import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { notifyServiceWorkerUpdateReady } from './lib/appUpdater.ts';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onNeedRefresh() {
      notifyServiceWorkerUpdateReady();
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

// Tell the boot watchdog (public/boot-watchdog.js) the app mounted so
// it never shows recovery buttons over a working app. The watchdog
// only guards the pre-mount skeleton; it cannot interrupt an exam.
if (typeof window !== 'undefined') {
  const w = window as unknown as {
    __SMART_M1_MOUNTED__?: boolean;
    __SMART_M1_BOOT_WATCHDOG__?: { cancel: () => void };
  };
  w.__SMART_M1_MOUNTED__ = true;
  document.documentElement.dataset.appMounted = 'true';
  w.__SMART_M1_BOOT_WATCHDOG__?.cancel();
}
