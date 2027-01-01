/** สถานะการส่งภาพหน้าจอล่าสุดฝั่ง client (ส่งไปกับ heartbeat ให้ Admin เห็นสาเหตุ) */
export interface SnapshotClientStatus {
  state: 'ok' | 'failed' | 'skipped';
  /** รหัสสาเหตุ เช่น capture_timeout, upload_failed, too_large, tab_hidden, password_field, busy */
  reason: string;
  /** เวลา ISO ของความพยายามล่าสุด */
  at: string;
  consecutiveFailures: number;
  lastSuccessAt: string | null;
}

export const SNAPSHOT_PERIODIC_MS = 120_000;
export const SNAPSHOT_STALE_MS = 300_000;

/**
 * ควรลองถ่ายภาพรอบนี้ไหม: ปกติทุก ~120 วิจากภาพสำเร็จล่าสุด
 * ถ้ารอบก่อน fail ให้ retry เร็วขึ้น (15 วิ) แต่ fail ซ้ำเกิน 3 ครั้งถอยเป็น 60 วิ
 * กันการยิงซ้ำถี่ ๆ ตอนเซิร์ฟเวอร์มีปัญหา (bandwidth)
 */
export function shouldAttemptSnapshot(
  status: { lastSuccessAtMs: number; lastAttemptAtMs: number; consecutiveFailures: number },
  nowMs: number,
): boolean {
  if (nowMs - status.lastSuccessAtMs < SNAPSHOT_PERIODIC_MS - 5_000) return false;
  const retryGapMs = status.consecutiveFailures > 0 && status.consecutiveFailures <= 3 ? 45_000 : SNAPSHOT_PERIODIC_MS;
  return nowMs - status.lastAttemptAtMs >= Math.min(retryGapMs, SNAPSHOT_PERIODIC_MS);
}

export function snapshotAgeMs(capturedAt: string | null | undefined, nowMs: number): number | null {
  if (!capturedAt) return null;
  const t = Date.parse(capturedAt);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, nowMs - t);
}

/** "ภาพเมื่อ 24 นาทีที่แล้ว" / "ภาพเมื่อ 45 วินาทีที่แล้ว" / "ภาพเมื่อ 2 ชม. 5 นาทีที่แล้ว" */
export function snapshotAgeLabel(capturedAt: string | null | undefined, nowMs: number): string {
  const age = snapshotAgeMs(capturedAt, nowMs);
  if (age === null) return 'ยังไม่มีภาพหน้าจอ';
  const sec = Math.floor(age / 1000);
  if (sec < 60) return `ภาพเมื่อ ${sec} วินาทีที่แล้ว`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `ภาพเมื่อ ${min} นาทีที่แล้ว`;
  const hrs = Math.floor(min / 60);
  return `ภาพเมื่อ ${hrs} ชม. ${min % 60} นาทีที่แล้ว`;
}

/** ออนไลน์อยู่แต่ภาพเก่าเกิน 3 นาที (หรือไม่เคยมีภาพ) = ภาพไม่อัปเดต ต้องเตือนแยกจากออนไลน์ปกติ */
export function isSnapshotStaleWhileOnline(
  liveStatus: string,
  capturedAt: string | null | undefined,
  nowMs: number,
): boolean {
  if (liveStatus === 'OFFLINE' || liveStatus === 'PAUSED') return false;
  const age = snapshotAgeMs(capturedAt, nowMs);
  return age === null || age > SNAPSHOT_STALE_MS;
}

export function snapshotReasonLabelTh(status: SnapshotClientStatus | null | undefined): string | null {
  if (!status || status.state === 'ok') return null;
  switch (status.reason) {
    case 'tab_hidden': return 'แท็บถูกพัก/สลับหน้าจอ';
    case 'password_field': return 'อยู่หน้ากรอกรหัสผ่าน (งดถ่ายภาพ)';
    case 'capture_timeout': return 'ถ่ายภาพหน้าจอไม่สำเร็จ (หมดเวลา)';
    case 'capture_failed': return 'ถ่ายภาพหน้าจอไม่สำเร็จ';
    case 'upload_failed': return 'ส่งภาพขึ้นเซิร์ฟเวอร์ไม่สำเร็จ';
    case 'too_large': return 'ภาพใหญ่เกินขนาดที่อนุญาต';
    case 'busy': return 'กำลังถ่ายภาพรอบก่อนอยู่';
    case 'throttled': return 'เพิ่งถ่ายภาพไปไม่นาน';
    default: return 'ภาพส่งไม่สำเร็จ';
  }
}

export type PresenceDisplayKind = 'active' | 'paused_tab' | 'idle_tab' | 'stale_snapshot' | 'offline';

/**
 * แยก "ออนไลน์-กำลังใช้งาน" ออกจาก "แท็บเปิดค้าง/พักหน้าจอ":
 * heartbeat แท็บเบื้องหลังยังส่งได้ (เบราว์เซอร์หน่วงเหลือราวนาทีละครั้ง)
 * แต่ไม่ได้แปลว่าเด็กกำลังใช้งานอยู่
 */
export function presenceDisplayState(input: {
  liveStatus: string;
  activityState?: string | null;
  snapshotCapturedAt?: string | null;
  lastEventAt?: string | null;
  snapshotStatus?: SnapshotClientStatus | null;
}, nowMs: number): { kind: PresenceDisplayKind; label: string | null } {
  if (input.liveStatus === 'OFFLINE') return { kind: 'offline', label: 'ออฟไลน์' };
  if (input.liveStatus === 'PAUSED' || input.activityState === 'PAUSED' || input.snapshotStatus?.reason === 'tab_hidden') {
    return { kind: 'paused_tab', label: 'แท็บพัก / สลับหน้าจอ' };
  }
  const stale = isSnapshotStaleWhileOnline(input.liveStatus, input.snapshotCapturedAt, nowMs);
  const lastEventMs = input.lastEventAt ? Date.parse(input.lastEventAt) : NaN;
  const noRecentEvent = !Number.isFinite(lastEventMs) || nowMs - lastEventMs > 5 * 60_000;
  if (stale && noRecentEvent) return { kind: 'idle_tab', label: 'แท็บเปิดค้าง · ไม่มีกิจกรรม' };
  if (stale) return { kind: 'stale_snapshot', label: 'ออนไลน์ · ภาพไม่อัปเดต' };
  return { kind: 'active', label: null };
}
