/**
 * Shared cadence + pause rules for admin/governance panel polling.
 *
 * Why: the free Render instance (512 MB, 5 GB/month bandwidth, 2 real
 * students) was being polled hard by panels that stayed open in hidden
 * tabs — Live Control every 8s (4 requests per cycle) and Assignments
 * every 15s (3 requests), with no pause for hidden tabs, foreground
 * work, or a 429 cooldown. The anti-cheat heartbeat (15s client /
 * 25s server window) is NOT governed by this module and must not be
 * slowed through it.
 *
 * Rules for every automatic poll cycle:
 * - Skip while the tab is hidden; refresh immediately on return.
 * - Skip while foreground work (exam create / cloud sync) is busy.
 * - Skip during a 429 background cooldown.
 * - Skip while the panel itself is mid-action (save/reset/assign) or
 *   a previous load is still in flight (no overlapping cycles).
 * - Manual refresh buttons bypass all of this: they call the loader
 *   directly, never through shouldPollPanel.
 * - Consecutive failures back off exponentially, capped at 5 minutes,
 *   so a struggling server is not hammered; one success resets it.
 */

export const PANEL_POLL_INTERVAL_MS = {
  governance: 60_000,
  liveControl: 30_000,
  assignments: 45_000,
  activityMonitor: 60_000,
  todayDashboard: 60_000,
} as const;

export const PANEL_POLL_MAX_DELAY_MS = 300_000;

export interface PanelPollGate {
  visible: boolean;
  foregroundBusy: boolean;
  coolingDown: boolean;
  panelBusy: boolean;
  inFlight: boolean;
}

export function shouldPollPanel(gate: PanelPollGate): boolean {
  if (!gate.visible) return false;
  if (gate.foregroundBusy) return false;
  if (gate.coolingDown) return false;
  if (gate.panelBusy) return false;
  if (gate.inFlight) return false;
  return true;
}

/** Delay before the next automatic cycle, backing off on failures. */
export function nextPanelPollDelayMs(baseMs: number, consecutiveFailures: number): number {
  const failures = Math.max(0, Math.floor(consecutiveFailures));
  return Math.min(baseMs * 2 ** failures, PANEL_POLL_MAX_DELAY_MS);
}

/**
 * True only for an explicit rate-limit signal: an HTTP 429 status on
 * the thrown error, or "429" / the Thai rate-limit wording in the
 * message. Generic "try again" text alone does not count, so ordinary
 * failures do not trigger a background cooldown.
 */
export function isRateLimitError(err: unknown): boolean {
  if (err && typeof err === 'object' && (err as { status?: unknown }).status === 429) {
    return true;
  }
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return /(^|\D)429(\D|$)|คำขอจำนวนมาก|ถี่เกินไป/.test(message);
}

/** "อัปเดตล่าสุด 14:03:22 น." style clock for stale-data labels. */
export function formatPollClockTh(atMs: number): string {
  return new Date(atMs).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Bangkok',
  });
}
