/**
 * Boot watchdog — plain same-origin script loaded BEFORE the app bundle.
 *
 * The skeleton in index.html is static HTML. If the hashed JS bundle
 * fails to load (stale service-worker precache pointing at an asset a
 * newer deploy removed, chunk 404, blocked/slow network) React never
 * mounts and the skeleton would stay forever with no way out.
 *
 * This watchdog only watches the pre-mount window: after 10 seconds
 * without the app mounting (or immediately when an /assets/ script or
 * stylesheet errors), it shows recovery buttons. It never reloads on
 * its own, so it cannot loop and cannot interrupt an exam — once the
 * app mounts, main.tsx cancels it.
 *
 * "ล้างแคช" clears only Service Worker registrations and CacheStorage
 * (the stale app shell). localStorage / IndexedDB — offline packs,
 * saved answers, progress — are never touched.
 */
(function () {
  if (typeof window === 'undefined' || window.__SMART_M1_BOOT_WATCHDOG__) return;

  var TIMEOUT_MS = 10000;
  var mounted = false;
  var shown = false;
  var timer = null;
  var errorTimer = null;

  function isMounted() {
    return (
      mounted ||
      window.__SMART_M1_MOUNTED__ === true ||
      (document.documentElement &&
        document.documentElement.getAttribute('data-app-mounted') === 'true')
    );
  }

  function clearTimers() {
    if (timer !== null) window.clearTimeout(timer);
    if (errorTimer !== null) window.clearTimeout(errorTimer);
    timer = null;
    errorTimer = null;
  }

  function reloadFresh() {
    var url = window.location.pathname + '?boot-retry=' + Date.now();
    window.location.replace(url);
  }

  function clearCacheAndReload(button) {
    if (button) {
      button.disabled = true;
      button.textContent = 'กำลังล้างแคชและโหลดใหม่...';
    }
    var jobs = [];
    try {
      if (window.caches && typeof window.caches.keys === 'function') {
        jobs.push(
          window.caches.keys().then(function (keys) {
            return Promise.all(
              keys.map(function (key) {
                return window.caches.delete(key);
              })
            );
          })
        );
      }
    } catch (e) {
      /* cache API unavailable — reload anyway */
    }
    try {
      if (
        navigator.serviceWorker &&
        typeof navigator.serviceWorker.getRegistrations === 'function'
      ) {
        jobs.push(
          navigator.serviceWorker.getRegistrations().then(function (regs) {
            return Promise.all(
              regs.map(function (reg) {
                return reg.unregister();
              })
            );
          })
        );
      }
    } catch (e) {
      /* service worker API unavailable — reload anyway */
    }
    // Never wait forever on cache cleanup either.
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      reloadFresh();
    };
    window.setTimeout(finish, 3000);
    Promise.all(jobs).then(finish, finish);
  }

  function makeButton(label, primary, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText =
      'min-height:44px;padding:10px 18px;border-radius:10px;font-size:14px;' +
      'font-weight:600;cursor:pointer;' +
      (primary
        ? 'background:#0F4C81;color:#fff;border:1px solid #0F4C81;'
        : 'background:#fff;color:#0F4C81;border:1px solid #cbd5e1;');
    button.addEventListener('click', function () {
      onClick(button);
    });
    return button;
  }

  function showRecovery() {
    if (shown || isMounted()) return;
    var host =
      document.getElementById('boot-skeleton-inner') ||
      document.getElementById('root');
    if (!host) return;
    shown = true;

    var loadingText = document.getElementById('boot-loading-text');
    if (loadingText) {
      loadingText.textContent = 'โหลดนานผิดปกติ อาจเป็นแคชเวอร์ชันเก่าหรือเน็ตสะดุด';
    }

    var box = document.createElement('div');
    box.id = 'boot-recovery';
    box.setAttribute('role', 'alert');
    box.style.cssText =
      'margin-top:16px;background:#fff;border:1px solid #e2e8f0;' +
      'border-radius:16px;padding:20px;max-width:560px;';

    var title = document.createElement('div');
    title.textContent = 'เปิดแอปไม่สำเร็จในเวลาที่กำหนด';
    title.style.cssText = 'font-weight:700;color:#0f172a;font-size:16px;';
    box.appendChild(title);

    var detail = document.createElement('p');
    detail.textContent =
      'ลองโหลดใหม่อีกครั้ง หรือล้างแคชแอปเก่าแล้วเข้าสู่ระบบใหม่ ' +
      'ข้อมูลการเรียนและชุดออฟไลน์ในเครื่องจะไม่ถูกลบ';
    detail.style.cssText =
      'margin-top:8px;color:#475569;font-size:14px;line-height:1.6;';
    box.appendChild(detail);

    var row = document.createElement('div');
    row.style.cssText =
      'margin-top:16px;display:flex;flex-wrap:wrap;gap:10px;';
    row.appendChild(
      makeButton('ลองโหลดใหม่', true, function () {
        window.location.reload();
      })
    );
    row.appendChild(
      makeButton('ล้างแคชและเข้าสู่ระบบใหม่', false, clearCacheAndReload)
    );
    box.appendChild(row);
    host.appendChild(box);
  }

  function scheduleShow(delayMs) {
    if (shown || isMounted() || errorTimer !== null) return;
    errorTimer = window.setTimeout(function () {
      errorTimer = null;
      showRecovery();
    }, delayMs);
  }

  // A hashed bundle/stylesheet that 404s (stale shell after a deploy)
  // will never mount — surface recovery quickly instead of waiting
  // the full timeout. Third-party scripts (fonts, Google) are ignored.
  window.addEventListener(
    'error',
    function (event) {
      var target = event && event.target;
      if (!target || target === window) return;
      var url = target.src || target.href || '';
      if (typeof url === 'string' && url.indexOf('/assets/') !== -1) {
        scheduleShow(800);
      }
    },
    true
  );
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    var message = String((reason && reason.message) || reason || '');
    if (/chunk|dynamically imported|loading css/i.test(message)) {
      scheduleShow(800);
    }
  });

  timer = window.setTimeout(function () {
    timer = null;
    showRecovery();
  }, TIMEOUT_MS);

  window.__SMART_M1_BOOT_WATCHDOG__ = {
    timeoutMs: TIMEOUT_MS,
    isMounted: isMounted,
    showRecovery: showRecovery,
    cancel: function () {
      mounted = true;
      clearTimers();
      var box = document.getElementById('boot-recovery');
      if (box && box.parentNode) box.parentNode.removeChild(box);
      shown = false;
    },
  };
})();
