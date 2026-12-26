/**
 * Fun Lab integrity — ชนิดข้อมูลและตัวช่วยร่วมกันฝั่งเด็กและเซิร์ฟเวอร์
 *
 * ใช้เกณฑ์กลางชุดเดียวกับข้อสอบหลัก (src/lib/integrityPolicy.ts):
 * สลับแท็บ/ออกเต็มจอ 3 ครั้ง, ออกครั้งเดียวเกิน 60 วิ, สะสมเกิน 120 วิ,
 * คัดลอก 3, วาง 2, ปุ่มลัดต้องสงสัย 2, แบ่งครึ่งจอ 2,
 * ตอบเร็วผิดปกติติดกัน 5 ข้อ / รวม 8 ข้อ, กดรัว 3, รีเฟรช 3, เปิดซ้อน 2
 * เตือนก่อนเสมอเมื่อยังไม่เกินเกณฑ์ (สลับครั้งเดียวแค่เตือน ไม่ยกเลิก)
 * เกินเกณฑ์ = ยกเลิกชุด/ภารกิจ ไม่ให้คะแนน ไม่บันทึกผ่าน เด้งทำใหม่
 *
 * ไฟล์นี้ไม่มี browser API เพื่อให้เซิร์ฟเวอร์ import ใช้ตรวจซ้ำได้
 */

export type FunLabSubject = 'math' | 'english' | 'science';
export type FunLabUnitKind = 'stage' | 'visual_lab';

export interface FunLabIntegrityContext {
  subject: FunLabSubject;
  kind: FunLabUnitKind;
  /** stageId หรือ labId เช่น 'stage_1' / 'balance_scale' */
  unitId: string;
  /** ชื่อด่าน/ห้องภาษาไทย สำหรับแสดงให้แอดมินเห็น */
  unitTitleTh: string;
  /** รหัสชุดที่กำลังทำ (เปลี่ยนทุกครั้งที่เริ่มชุด/ภารกิจใหม่) */
  attemptId: string;
}

/** ตัวนับเหตุการณ์ ชื่อฟิลด์ตรงกับ ExamIntegritySummary เพื่อส่งเข้า evaluateIntegrity ได้ตรง ๆ */
export interface FunLabIntegrityCounts {
  tabSwitchCount: number;
  fullscreenExitCount: number;
  awayTotalSec: number;
  awayMaxSec: number;
  copyAttemptCount: number;
  pasteAttemptCount: number;
  shortcutAttemptCount: number;
  splitScreenCount: number;
  rapidGuessCount: number;
  rapidStreakMax: number;
  rapidClickCount: number;
  refreshCount: number;
  concurrentCount: number;
}

export const FUN_LAB_INTEGRITY_COUNT_FIELDS = [
  'tabSwitchCount',
  'fullscreenExitCount',
  'awayTotalSec',
  'awayMaxSec',
  'copyAttemptCount',
  'pasteAttemptCount',
  'shortcutAttemptCount',
  'splitScreenCount',
  'rapidGuessCount',
  'rapidStreakMax',
  'rapidClickCount',
  'refreshCount',
  'concurrentCount',
] as const satisfies ReadonlyArray<keyof FunLabIntegrityCounts>;

export type FunLabIntegrityEventType =
  | 'tab_switch'
  | 'tab_return'
  | 'fullscreen_exit'
  | 'copy_attempt'
  | 'paste_attempt'
  | 'shortcut_attempt'
  | 'split_screen_resize'
  | 'rapid_guess'
  | 'rapid_click'
  | 'page_refresh'
  | 'concurrent_session'
  | 'integrity_cancel';

export const FUN_LAB_INTEGRITY_EVENT_TYPES: ReadonlySet<string> = new Set([
  'tab_switch',
  'tab_return',
  'fullscreen_exit',
  'copy_attempt',
  'paste_attempt',
  'shortcut_attempt',
  'split_screen_resize',
  'rapid_guess',
  'rapid_click',
  'page_refresh',
  'concurrent_session',
  'integrity_cancel',
]);

export function createEmptyFunLabIntegrityCounts(): FunLabIntegrityCounts {
  return {
    tabSwitchCount: 0,
    fullscreenExitCount: 0,
    awayTotalSec: 0,
    awayMaxSec: 0,
    copyAttemptCount: 0,
    pasteAttemptCount: 0,
    shortcutAttemptCount: 0,
    splitScreenCount: 0,
    rapidGuessCount: 0,
    rapidStreakMax: 0,
    rapidClickCount: 0,
    refreshCount: 0,
    concurrentCount: 0,
  };
}

/** รับตัวนับจากภายนอก (client) แบบปลอดภัย: ตัดค่าติดลบ/ไม่ใช่ตัวเลข และเพดานกันค่ามั่ว */
export function sanitizeFunLabIntegrityCounts(raw: unknown): FunLabIntegrityCounts {
  const out = createEmptyFunLabIntegrityCounts();
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const field of FUN_LAB_INTEGRITY_COUNT_FIELDS) {
    const v = src[field];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      out[field] = Math.min(18000, Math.floor(v));
    }
  }
  return out;
}

/** รวมตัวนับสองชุดแบบเอาค่าสูงสุดรายฟิลด์ (ตัวนับเดินหน้าเท่านั้น ไม่ถอยหลัง) */
export function mergeFunLabIntegrityCounts(
  a: FunLabIntegrityCounts,
  b: FunLabIntegrityCounts
): FunLabIntegrityCounts {
  const out = createEmptyFunLabIntegrityCounts();
  for (const field of FUN_LAB_INTEGRITY_COUNT_FIELDS) {
    out[field] = Math.max(a[field], b[field]);
  }
  return out;
}

export const FUN_LAB_SUBJECT_LABEL_TH: Record<FunLabSubject, string> = {
  math: 'คณิตศาสตร์',
  english: 'ภาษาอังกฤษ',
  science: 'วิทยาศาสตร์',
};

/** โหมดที่บันทึกลง integrity_events.mode ให้แอดมินแยกจากข้อสอบหลักได้ทันที */
export function funLabIntegrityMode(ctx: Pick<FunLabIntegrityContext, 'subject' | 'kind' | 'unitId'>): string {
  return `fun_lab:${ctx.subject}:${ctx.kind}:${ctx.unitId}`;
}

/** คำอธิบายบริบทภาษาไทย นำหน้า detail ทุกเหตุการณ์ที่บันทึกให้แอดมิน */
export function describeFunLabIntegrityContext(ctx: FunLabIntegrityContext): string {
  const kindTh = ctx.kind === 'stage' ? 'ด่านไต่ระดับ' : 'ห้องทดลองภาพ';
  return `Fun Lab ${FUN_LAB_SUBJECT_LABEL_TH[ctx.subject]} · ${kindTh} "${ctx.unitTitleTh}" (${ctx.unitId})`;
}

const UNIT_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const ATTEMPT_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

/** ตรวจบริบทที่ client ส่งมา (เซิร์ฟเวอร์ใช้) คืน null ถ้าไม่ถูกต้อง */
export function sanitizeFunLabIntegrityContext(raw: unknown): FunLabIntegrityContext | null {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const subject = src.subject;
  const kind = src.kind;
  if (subject !== 'math' && subject !== 'english' && subject !== 'science') return null;
  if (kind !== 'stage' && kind !== 'visual_lab') return null;
  const unitId = typeof src.unitId === 'string' ? src.unitId.trim() : '';
  const attemptId = typeof src.attemptId === 'string' ? src.attemptId.trim() : '';
  if (!UNIT_ID_REGEX.test(unitId) || !ATTEMPT_ID_REGEX.test(attemptId)) return null;
  const unitTitleTh =
    typeof src.unitTitleTh === 'string' && src.unitTitleTh.trim()
      ? src.unitTitleTh.trim().slice(0, 120)
      : unitId;
  return { subject, kind, unitId, unitTitleTh, attemptId };
}

export function createFunLabAttemptId(
  subject: FunLabSubject,
  kind: FunLabUnitKind,
  unitId: string
): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `funlab-${subject}-${kind}-${unitId}-${rand}`;
}
