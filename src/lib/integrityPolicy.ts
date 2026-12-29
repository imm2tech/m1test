import type { ExamIntegritySummary } from '../types/exam.ts';

/**
 * เกณฑ์กันทุจริตข้อสอบ (ใช้ร่วมกันฝั่งเด็กและเซิร์ฟเวอร์)
 * เตือนก่อนเสมอเมื่อยังไม่เกินเกณฑ์ เกินเกณฑ์แล้วยกเลิกชุดทันที
 * ไม่ให้คะแนน ไม่ปลดล็อก และเด้งไปทำชุดใหม่ข้อไม่ซ้ำชุดเดิม
 */
export const INTEGRITY_LIMITS = {
  /** สลับแท็บ/แอป/ออกจากเต็มจอรวมกัน */
  tabSwitchMax: 3,
  /** ออกจากหน้าสอบครั้งเดียวเกินกี่วินาที = ยกเลิก */
  awaySingleMaxSec: 60,
  /** เวลาออกจากหน้าสอบสะสมเกินกี่วินาที = ยกเลิก */
  awayTotalMaxSec: 120,
  copyMax: 3,
  pasteMax: 2,
  shortcutMax: 2, // DevTools / แคปหน้าจอ / สั่งพิมพ์
  splitScreenMax: 2,
  /** ตอบเร็วกว่าเวลาอ่านโจทย์ที่เป็นไปได้ ติดต่อกันกี่ข้อ = ยกเลิก */
  rapidStreakMax: 5,
  /** ตอบเร็วผิดปกติรวมทั้งชุด */
  rapidTotalMax: 8,
  /** กดเลือกคำตอบรัวเปลี่ยนไปมา (นับเป็นเหตุการณ์รัว) */
  rapidClickMax: 3,
  /** รีเฟรชหน้าระหว่างสอบ */
  refreshMax: 3,
  /** เปิดสอบซ้อนสองเครื่อง/สองหน้าต่าง (นับครั้งที่ตรวจพบซ้อน) */
  concurrentMax: 2,
} as const;

/**
 * เด้งกล่องยืนยันของเบราว์เซอร์ก่อนรีเฟรช/ปิดแท็บเฉพาะเมื่อเหลือสิทธิ์ครั้งสุดท้าย
 * คือ refreshCount = refreshMax - 1 (รีเฟรชอีกครั้งเดียวครบเกณฑ์ ชุดถูกยกเลิก)
 * ยังเหลือมากกว่านั้นหรือครบเกณฑ์ไปแล้ว ไม่เด้ง
 */
export function isIntegrityAdminRole(role: string | null | undefined): boolean {
  return role === 'ADMIN' || role === 'SUPER_ADMIN';
}

export function shouldWarnBeforeUnloadOnLastRefresh(
  refreshCount: number | null | undefined,
  refreshMax: number = INTEGRITY_LIMITS.refreshMax,
  role?: string | null
): boolean {
  // แอดมินต้องรีเฟรชตรวจระบบได้ ไม่เด้งกล่องยืนยัน
  if (isIntegrityAdminRole(role)) return false;
  return (refreshCount ?? 0) === refreshMax - 1;
}

export interface IntegrityVerdict {
  cancel: boolean;
  reasonCode: string | null;
  reasonTh: string | null;
}

const OK: IntegrityVerdict = { cancel: false, reasonCode: null, reasonTh: null };

function verdict(reasonCode: string, reasonTh: string): IntegrityVerdict {
  return { cancel: true, reasonCode, reasonTh };
}

/** เวลาอ่านโจทย์ขั้นต่ำที่เป็นไปได้ (วินาที) จากความยาวโจทย์ */
export function minReadingSec(promptText: string): number {
  const len = (promptText || '').replace(/\s+/g, '').length;
  // อ่านไทยราว 8 ตัวอักษร/วินาทีสำหรับเด็ก ขั้นต่ำ 3 วิ สูงสุด 12 วิ
  return Math.min(12, Math.max(3, Math.ceil(len / 8)));
}

export function evaluateIntegrity(
  integrity: Partial<ExamIntegritySummary> | null | undefined,
  opts?: { latestAwaySec?: number; rapidStreak?: number; exemptRefresh?: boolean; exemptAll?: boolean }
): IntegrityVerdict {
  // แอดมินตรวจระบบ: ยกเว้นกฎกันทุจริตทุกข้อ ไม่ยกเลิกชุดจาก integrity summary
  if (opts?.exemptAll) return OK;
  if (!integrity) return OK;
  if (integrity.cancelled) {
    return verdict(
      integrity.cancelReasonCode || 'cancelled',
      integrity.cancelReasonTh || 'ชุดข้อสอบนี้ถูกยกเลิกแล้ว'
    );
  }
  const tabTotal = (integrity.tabSwitchCount ?? 0) + (integrity.fullscreenExitCount ?? 0);
  if (tabTotal >= INTEGRITY_LIMITS.tabSwitchMax) {
    return verdict('tab_switch_limit', `สลับแท็บหรือออกจากหน้าสอบครบ ${tabTotal} ครั้ง เกินเกณฑ์ ${INTEGRITY_LIMITS.tabSwitchMax} ครั้ง`);
  }
  const awayMax = Math.max(integrity.awayMaxSec ?? 0, opts?.latestAwaySec ?? 0);
  if (awayMax > INTEGRITY_LIMITS.awaySingleMaxSec) {
    return verdict('away_single_limit', `ออกจากหน้าสอบครั้งเดียว ${awayMax} วินาที เกินเกณฑ์ ${INTEGRITY_LIMITS.awaySingleMaxSec} วินาที`);
  }
  if ((integrity.awayTotalSec ?? 0) > INTEGRITY_LIMITS.awayTotalMaxSec) {
    return verdict('away_total_limit', `เวลาออกจากหน้าสอบสะสม ${integrity.awayTotalSec} วินาที เกินเกณฑ์ ${INTEGRITY_LIMITS.awayTotalMaxSec} วินาที`);
  }
  if ((integrity.copyAttemptCount ?? 0) >= INTEGRITY_LIMITS.copyMax) {
    return verdict('copy_limit', `พยายามคัดลอกโจทย์ ${integrity.copyAttemptCount} ครั้ง เกินเกณฑ์`);
  }
  if ((integrity.pasteAttemptCount ?? 0) >= INTEGRITY_LIMITS.pasteMax) {
    return verdict('paste_limit', `พยายามวางข้อความจากภายนอก ${integrity.pasteAttemptCount} ครั้ง เกินเกณฑ์`);
  }
  if ((integrity.shortcutAttemptCount ?? 0) >= INTEGRITY_LIMITS.shortcutMax) {
    return verdict('shortcut_limit', `กดปุ่มลัดต้องสงสัย (DevTools/แคปหน้าจอ/สั่งพิมพ์) ${integrity.shortcutAttemptCount} ครั้ง เกินเกณฑ์`);
  }
  if ((integrity.splitScreenCount ?? 0) >= INTEGRITY_LIMITS.splitScreenMax) {
    return verdict('split_screen_limit', `แบ่งครึ่งหน้าจอระหว่างสอบ ${integrity.splitScreenCount} ครั้ง เกินเกณฑ์`);
  }
  const rapidStreak = Math.max(integrity.rapidStreakMax ?? 0, opts?.rapidStreak ?? 0);
  if (rapidStreak >= INTEGRITY_LIMITS.rapidStreakMax) {
    return verdict('rapid_streak_limit', `ตอบเร็วกว่าเวลาอ่านโจทย์ที่เป็นไปได้ติดต่อกัน ${rapidStreak} ข้อ เกินเกณฑ์`);
  }
  if ((integrity.rapidGuessCount ?? 0) >= INTEGRITY_LIMITS.rapidTotalMax) {
    return verdict('rapid_total_limit', `ตอบเร็วผิดปกติรวม ${integrity.rapidGuessCount} ข้อ เกินเกณฑ์`);
  }
  if ((integrity.rapidClickCount ?? 0) >= INTEGRITY_LIMITS.rapidClickMax) {
    return verdict('rapid_click_limit', `กดเลือกคำตอบรัวเปลี่ยนไปมา ${integrity.rapidClickCount} ครั้ง เกินเกณฑ์`);
  }
  if (!opts?.exemptRefresh && (integrity.refreshCount ?? 0) >= INTEGRITY_LIMITS.refreshMax) {
    return verdict('refresh_limit', `รีเฟรชหน้าระหว่างสอบ ${integrity.refreshCount} ครั้ง เกินเกณฑ์`);
  }
  if ((integrity.concurrentCount ?? 0) >= INTEGRITY_LIMITS.concurrentMax) {
    return verdict('concurrent_limit', `เปิดสอบซ้อนสองเครื่องหรือสองหน้าต่างพร้อมกัน ${integrity.concurrentCount} ครั้ง เกินเกณฑ์`);
  }
  return OK;
}
