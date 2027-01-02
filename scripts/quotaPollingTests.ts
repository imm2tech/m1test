/**
 * Topic C regression tests: admin/governance panel polling cadence +
 * pause gates, and quota source-kind labels.
 *
 * Run: tsx scripts/quotaPollingTests.ts   (or: node scripts/quotaPollingTests.ts)
 * Pure-logic checks import panelPolling directly; panel/quota checks
 * are source guards so they also run in a partial checkout.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PANEL_POLL_INTERVAL_MS,
  PANEL_POLL_MAX_DELAY_MS,
  formatPollClockTh,
  isRateLimitError,
  nextPanelPollDelayMs,
  shouldPollPanel,
} from '../src/lib/panelPolling.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

let passed = 0;
const check = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`ok ${passed} - ${name}`);
};

// ---- cadence -------------------------------------------------------
check('poll intervals: governance/activity/today 60s, live 30s, assignments 45s', () => {
  assert.equal(PANEL_POLL_INTERVAL_MS.governance, 60_000);
  assert.equal(PANEL_POLL_INTERVAL_MS.liveControl, 30_000);
  assert.equal(PANEL_POLL_INTERVAL_MS.assignments, 45_000);
  assert.equal(PANEL_POLL_INTERVAL_MS.activityMonitor, 60_000);
  assert.equal(PANEL_POLL_INTERVAL_MS.todayDashboard, 60_000);
});

// ---- pause gate ----------------------------------------------------
const open = { visible: true, foregroundBusy: false, coolingDown: false, panelBusy: false, inFlight: false };
check('gate open only when visible and nothing busy/cooling/in-flight', () => {
  assert.equal(shouldPollPanel(open), true);
  assert.equal(shouldPollPanel({ ...open, visible: false }), false);
  assert.equal(shouldPollPanel({ ...open, foregroundBusy: true }), false);
  assert.equal(shouldPollPanel({ ...open, coolingDown: true }), false);
  assert.equal(shouldPollPanel({ ...open, panelBusy: true }), false);
  assert.equal(shouldPollPanel({ ...open, inFlight: true }), false);
});

// ---- backoff -------------------------------------------------------
check('failure backoff doubles and caps at 5 minutes', () => {
  assert.equal(nextPanelPollDelayMs(30_000, 0), 30_000);
  assert.equal(nextPanelPollDelayMs(30_000, 1), 60_000);
  assert.equal(nextPanelPollDelayMs(45_000, 2), 180_000);
  assert.equal(nextPanelPollDelayMs(60_000, 3), 300_000);
  assert.equal(nextPanelPollDelayMs(60_000, 99), PANEL_POLL_MAX_DELAY_MS);
  assert.equal(nextPanelPollDelayMs(60_000, -2), 60_000);
});

// ---- 429 detection -------------------------------------------------
check('rate-limit detection needs an explicit 429 signal', () => {
  assert.equal(isRateLimitError(Object.assign(new Error('x'), { status: 429 })), true);
  assert.equal(isRateLimitError(new Error('HTTP 429')), true);
  assert.equal(isRateLimitError(new Error('คำขอจำนวนมากเกินไป')), true);
  assert.equal(isRateLimitError(new Error('โหลดไม่สำเร็จ ลองใหม่อีกครั้ง')), false);
  assert.equal(isRateLimitError(new Error('HTTP 502')), false);
  assert.equal(isRateLimitError(null), false);
  assert.equal(isRateLimitError(undefined), false);
});

check('last-updated clock formats as HH:MM:SS (Bangkok)', () => {
  assert.match(formatPollClockTh(Date.UTC(2027, 0, 2, 7, 3, 22)), /^14:03:22$/);
});

// ---- panel source guards -------------------------------------------
const panels: Array<{ file: string; intervalKey: string; manual: RegExp; staleLabel: RegExp }> = [
  {
    file: 'src/components/AdminLiveControlPanel.tsx',
    intervalKey: 'liveControl',
    manual: /onClick=\{\(\) => void loadOverview\(false\)\}/,
    staleLabel: /อัปเดตล่าสุด \$\{formatPollClockTh\(lastUpdatedAtMs\)\}/,
  },
  {
    file: 'src/components/AdminAssignmentsPanel.tsx',
    intervalKey: 'assignments',
    manual: /onClick=\{\(\) => void loadData\(\)\}/,
    staleLabel: /อัปเดตล่าสุด \$\{formatPollClockTh\(lastUpdatedAtMs\)\}/,
  },
  {
    file: 'src/components/AdminActivityMonitorPanel.tsx',
    intervalKey: 'activityMonitor',
    manual: /onClick=\{\(\) => void loadOverview\(false\)\}/,
    staleLabel: /อัปเดตล่าสุด \{formatDateTimeTh\(overview\.generatedAt\)\}/,
  },
  {
    file: 'src/components/AdminTodayDashboardPanel.tsx',
    intervalKey: 'todayDashboard',
    manual: /onClick=\{\(\) => void load\(\)\}/,
    staleLabel: /อัปเดตล่าสุด \$\{timeTh\(data\.generatedAt\)\}/,
  },
  {
    file: 'src/components/GovernanceBanner.tsx',
    intervalKey: 'governance',
    manual: /smart-m1:governance-refresh/,
    staleLabel: /returning to the tab refreshes immediately/,
  },
];

for (const panel of panels) {
  check(`${panel.file}: gated poll + visibility resume + manual path + stale label`, () => {
    const src = read(panel.file);
    assert.ok(src.includes(`PANEL_POLL_INTERVAL_MS.${panel.intervalKey}`), 'uses shared interval');
    assert.ok(src.includes('shouldPollPanel({'), 'automatic cycles go through the gate');
    assert.ok(src.includes("document.addEventListener('visibilitychange', onVisible)"), 'resumes on visible');
    assert.ok(src.includes('isForegroundBusy()'), 'pauses for foreground work');
    assert.ok(src.includes('isBackgroundCoolingDown()'), 'pauses during 429 cooldown');
    assert.ok(src.includes('markBackgroundCooldown(null)'), 'marks cooldown on 429');
    assert.ok(src.includes('loadInFlightRef'), 'no overlapping loads');
    assert.match(src, panel.manual, 'manual refresh still calls the loader directly');
    assert.match(src, panel.staleLabel, 'shows last-updated time (or immediate resume for banner)');
    assert.ok(!src.includes('window.setInterval'), 'no ungated setInterval poll left');
  });
}

check('old fast intervals are gone (live 8s, assignments 15s)', () => {
  assert.ok(!read('src/components/AdminLiveControlPanel.tsx').includes('}, 8000)'));
  assert.ok(!read('src/components/AdminAssignmentsPanel.tsx').includes('}, 15_000)'));
});

// ---- quota source kinds --------------------------------------------
check('quota items: 23 total, declared kinds 9 measured / 3 estimate / 11 unknown', () => {
  const src = read('server/quotaDashboard.ts');
  const items = [...src.matchAll(/quotaItem\(\{ id: '([^']+)', sourceKind: '([^']+)', label: '[^']*', used: ([^,]+),/g)]
    .map((m) => ({ id: m[1], kind: m[2], used: m[3].trim() }));
  assert.equal(items.length, 23, `expected 23 quota items, parsed ${items.length}`);
  assert.equal(new Set(items.map((i) => i.id)).size, 23, 'item ids unique');
  assert.equal(items.filter((i) => i.kind === 'measured').length, 9);
  assert.equal(items.filter((i) => i.kind === 'app_estimate').length, 3);
  assert.equal(items.filter((i) => i.kind === 'unknown').length, 11);
  for (const item of items) {
    if (item.used === 'null') assert.equal(item.kind, 'unknown', `${item.id}: used=null must be unknown`);
    if (item.kind === 'unknown') assert.equal(item.used, 'null', `${item.id}: unknown must not carry a guessed number`);
  }
  const bandwidth = items.find((i) => i.id === 'render-bandwidth');
  assert.equal(bandwidth?.kind, 'app_estimate', 'bandwidth is app-counted, not measured');
});

check('quotaItem forces unknown when the measured value is missing at runtime', () => {
  const src = read('server/quotaDashboard.ts');
  assert.ok(src.includes("partial.used === null ? 'unknown' : partial.sourceKind"));
  assert.ok(src.includes('sourceSummary'), 'summary counts are computed, not hardcoded');
  assert.ok(!/sourceSummary: \{ measured: \d/.test(src), 'no hardcoded 7/2/14-style counts');
});

check('quota panel: separate source badge, unknown never shows a number', () => {
  const src = read('src/components/AdminQuotaPanel.tsx');
  for (const label of ['วัดจริง', 'แอปนับเองโดยประมาณ', 'ไม่ทราบยอดจริง', 'เทียบเพดานไม่ได้']) {
    assert.ok(src.includes(label), `badge label ${label}`);
  }
  assert.ok(src.includes("if (item.used === null) return 'unknown'"));
  assert.ok(src.includes("if (value === null) return 'ไม่ทราบ'"), 'null renders as ไม่ทราบ, not 0');
  assert.ok(src.includes('โหลดเฉพาะตอนเปิดแผง/กดรีเฟรช'), 'manual-only loading note kept');
  assert.ok(!src.includes('setInterval') && !src.includes('setTimeout'), 'quota panel never auto-polls');
});

check('quota payload exposes env names only, never values', () => {
  const src = read('server/quotaDashboard.ts');
  assert.ok(src.includes('envConfigured: envNames.map((name) => ({ name, configured:'));
  assert.ok(!/envConfigured:[^\n]*process\.env\[[^\]]+\]\s*[,}]/.test(src.replace('Boolean((process.env[name] || \'\').trim())', '')));
});

console.log(`\nquotaPollingTests: ${passed} checks passed`);
