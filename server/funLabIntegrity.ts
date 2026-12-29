import crypto from 'node:crypto';
import { evaluateIntegrity, INTEGRITY_LIMITS, isIntegrityAdminRole } from '../src/lib/integrityPolicy.ts';
import {
  FUN_LAB_INTEGRITY_EVENT_TYPES,
  describeFunLabIntegrityContext,
  funLabIntegrityMode,
  mergeFunLabIntegrityCounts,
  sanitizeFunLabIntegrityContext,
  sanitizeFunLabIntegrityCounts,
} from '../src/lib/funLabIntegrity.ts';
import type {
  FunLabIntegrityContext,
  FunLabIntegrityCounts,
  FunLabIntegrityEventType,
  FunLabSubject,
  FunLabUnitKind,
} from '../src/lib/funLabIntegrity.ts';
import {
  listIntegrityEventsBySession,
  recordIntegrityEvent,
} from './tursoIntegrityStore.ts';

/**
 * กันทุจริต Fun Lab ฝั่งเซิร์ฟเวอร์ ใช้เกณฑ์กลางเดียวกับข้อสอบหลัก
 * (src/lib/integrityPolicy.ts) และบันทึกทุกเหตุการณ์ลง integrity_events
 * บน Turso โหมด fun_lab:<วิชา>:<stage|visual_lab>:<unitId>
 * ให้แอดมินเห็นในตารางเดียวกับข้อสอบหลัก พร้อมชื่อวิชา/ด่านใน detail
 *
 * หมายเหตุความซื่อสัตย์ของระบบ: Fun Lab ไม่มีเซสชันฝั่งเซิร์ฟเวอร์แบบข้อสอบ
 * ตัวนับจึงมาจาก client แต่เซิร์ฟเวอร์ตรวจซ้ำ 2 ชั้นก่อนบันทึกผ่าน:
 * 1) ตัวนับที่แนบมากับคำขอส่งผล 2) ตัวนับสูงสุดจากเหตุการณ์ที่เคยรายงาน
 * ไว้ใน integrity_events ของ attemptId เดียวกัน (แก้ตัวเลขตอนส่งผลไม่ช่วย)
 * client ที่ถูกดัดแปลงจนไม่รายงานเหตุการณ์เลยยังเป็นข้อจำกัดเดิมของระบบ
 * ฝั่งเด็กเช่นเดียวกับสัญญาณอื่น ๆ ที่ตรวจในเบราว์เซอร์
 */

export interface FunLabIntegrityVerdict {
  cancel: boolean;
  reasonCode: string | null;
  reasonTh: string | null;
}

const OK: FunLabIntegrityVerdict = { cancel: false, reasonCode: null, reasonTh: null };

function countsJson(counts: FunLabIntegrityCounts): string {
  return JSON.stringify(counts);
}

async function recordCancelIfNeeded(
  uid: string,
  ctx: FunLabIntegrityContext,
  counts: FunLabIntegrityCounts,
  verdict: FunLabIntegrityVerdict,
  nowIso: string
): Promise<void> {
  if (!verdict.cancel || !verdict.reasonCode || !verdict.reasonTh) return;
  await recordIntegrityEvent({
    // id คงที่ต่อชุด+สาเหตุ: รายงานซ้ำกี่ครั้งก็บันทึกยกเลิกครั้งเดียว
    id: `int-${ctx.attemptId}-${verdict.reasonCode}`,
    uid,
    sessionId: ctx.attemptId,
    mode: funLabIntegrityMode(ctx),
    eventType: 'integrity_cancel',
    reasonCode: verdict.reasonCode,
    detail: `${describeFunLabIntegrityContext(ctx)} · ยกเลิก${
      ctx.kind === 'stage' ? 'ชุดด่าน' : 'ภารกิจห้องทดลอง'
    }: ${verdict.reasonTh} ไม่ให้คะแนน ไม่บันทึกผ่าน เด้งทำใหม่`,
    countsJson: countsJson(counts),
    createdAt: nowIso,
  });
}

export interface FunLabIntegrityEventInput {
  context: unknown;
  eventType: unknown;
  detail?: unknown;
  counts?: unknown;
  durationAwaySec?: unknown;
  questionIndex?: unknown;
}

/** บันทึกเหตุการณ์หนึ่งครั้งจาก client + ประเมินเกณฑ์ คืนคำตัดสินให้ client ยกเลิกตาม */
export async function handleFunLabIntegrityEvent(
  uid: string,
  input: FunLabIntegrityEventInput,
  role?: string | null
): Promise<FunLabIntegrityVerdict & { ok: boolean }> {
  const ctx = sanitizeFunLabIntegrityContext(input.context);
  const eventType =
    typeof input.eventType === 'string' && FUN_LAB_INTEGRITY_EVENT_TYPES.has(input.eventType)
      ? (input.eventType as FunLabIntegrityEventType)
      : null;
  if (!ctx || !eventType) return { ok: false, ...OK };

  const counts = sanitizeFunLabIntegrityCounts(input.counts);
  const nowIso = new Date().toISOString();
  const detailRaw =
    typeof input.detail === 'string' && input.detail.trim()
      ? input.detail.trim().slice(0, 220)
      : eventType;
  const questionIndex =
    typeof input.questionIndex === 'number' &&
    Number.isInteger(input.questionIndex) &&
    input.questionIndex >= 1
      ? Math.min(500, input.questionIndex)
      : null;

  const verdict = evaluateIntegrity(counts, { exemptAll: isIntegrityAdminRole(role) });
  try {
    await recordIntegrityEvent({
      id: `int-${ctx.attemptId}-${crypto.randomBytes(5).toString('hex')}`,
      uid,
      sessionId: ctx.attemptId,
      mode: funLabIntegrityMode(ctx),
      eventType,
      reasonCode: verdict.cancel ? verdict.reasonCode : null,
      detail: `${describeFunLabIntegrityContext(ctx)} · ${detailRaw}${
        questionIndex ? ` (ข้อ ${questionIndex})` : ''
      }`,
      countsJson: countsJson(counts),
      createdAt: nowIso,
    });
    await recordCancelIfNeeded(uid, ctx, counts, verdict, nowIso);
  } catch (err) {
    console.error('[funlab-integrity] turso record failed', err);
  }
  return { ok: true, ...verdict };
}

/**
 * ตรวจก่อนบันทึกผ่าน (lab-complete / stage-complete):
 * เกินเกณฑ์ = ไม่บันทึกผ่าน ไม่ให้เหรียญ ตอบ 409 INTEGRITY_CANCELLED
 * ไม่มี payload integrity / บริบทไม่ตรงด่านที่ส่งผล = ไม่บันทึกผ่าน
 * (client ปัจจุบันแนบ payload ทุกครั้ง การปล่อยผ่านเมื่อไม่มี payload
 * เปิดช่องให้ข้ามการจับทุจริตทั้งหมดเพียงแค่ตัดฟิลด์นี้ออกจากคำขอ)
 */
export async function checkFunLabSubmitIntegrity(params: {
  uid: string;
  subject: FunLabSubject;
  kind: FunLabUnitKind;
  unitId: string;
  unitTitleTh: string;
  integrity: unknown;
  /** role จาก principal ที่ยืนยันแล้วฝั่งเซิร์ฟเวอร์ */
  role?: string | null;
}): Promise<FunLabIntegrityVerdict> {
  if (isIntegrityAdminRole(params.role)) return OK; // แอดมินยกเว้นทุกกฎ
  const missing: FunLabIntegrityVerdict = {
    cancel: true,
    reasonCode: 'integrity_payload_missing',
    reasonTh: 'ไม่พบข้อมูลตรวจการทำชุดนี้ กรุณารีเฟรชหน้าแล้วเริ่มชุดใหม่อีกครั้ง',
  };
  if (!params.integrity || typeof params.integrity !== 'object') return missing;
  const raw = params.integrity as { context?: unknown; counts?: unknown };
  const ctx = sanitizeFunLabIntegrityContext(raw.context);
  if (!ctx) return missing;
  // บริบทต้องตรงกับด่าน/ห้องที่กำลังส่งผล กันสวม attemptId ของด่านอื่น
  if (ctx.subject !== params.subject || ctx.kind !== params.kind || ctx.unitId !== params.unitId) {
    return missing;
  }
  const submittedCounts = sanitizeFunLabIntegrityCounts(raw.counts);

  // ชั้นที่ 2: ตัวนับสูงสุดจากเหตุการณ์ที่รายงานไว้แล้วของชุดนี้บน Turso
  let recordedCounts = submittedCounts;
  try {
    const rows = await listIntegrityEventsBySession(ctx.attemptId);
    for (const row of rows) {
      if (String(row.uid ?? '') !== params.uid) continue;
      try {
        const parsed = JSON.parse(String(row.counts_json ?? '{}')) as unknown;
        recordedCounts = mergeFunLabIntegrityCounts(
          recordedCounts,
          sanitizeFunLabIntegrityCounts(parsed)
        );
      } catch {
        // แถวเก่ารูปแบบอื่น ข้าม
      }
    }
  } catch (err) {
    console.error('[funlab-integrity] turso read failed', err);
  }

  const verdict = evaluateIntegrity(recordedCounts, { exemptAll: isIntegrityAdminRole(params.role) });
  if (verdict.cancel) {
    try {
      await recordCancelIfNeeded(
        params.uid,
        { ...ctx, unitTitleTh: params.unitTitleTh },
        recordedCounts,
        verdict,
        new Date().toISOString()
      );
    } catch (err) {
      console.error('[funlab-integrity] turso cancel record failed', err);
    }
  }
  return verdict;
}

/* ==================== เปิดซ้อนสองเครื่อง/สองหน้าต่าง ==================== */

interface FunLabHeartbeatState {
  instanceId: string;
  attemptId: string;
  lastBeatMs: number;
  concurrentCount: number;
  lastConcurrentMs: number;
}

/**
 * สถานะ heartbeat ในหน่วยความจำเซิร์ฟเวอร์ (Fun Lab ไม่มีตารางเซสชัน)
 * รีสตาร์ทเซิร์ฟเวอร์แล้วตัวนับเปิดซ้อนเริ่มใหม่ แต่เหตุการณ์ที่บันทึกบน
 * Turso ยังอยู่ครบ ตัวนับจะถูกล้างเมื่อไม่มี heartbeat เกิน 10 นาที
 * กันผลบวกลวงข้ามวัน/ข้ามชุด
 */
const heartbeatByUserUnit = new Map<string, FunLabHeartbeatState>();

export async function handleFunLabIntegrityHeartbeat(params: {
  uid: string;
  context: unknown;
  instanceId: unknown;
  counts?: unknown;
  role?: string | null;
}): Promise<
  FunLabIntegrityVerdict & { ok: boolean; concurrent: boolean; concurrentCount: number; warningTh: string | null }
> {
  // แอดมินยกเว้นทุกกฎ รวมถึงเปิดซ้อน: ไม่เตือน ไม่นับ
  if (isIntegrityAdminRole(params.role)) {
    return { ok: true, concurrent: false, concurrentCount: 0, warningTh: null, ...OK };
  }
  const ctx = sanitizeFunLabIntegrityContext(params.context);
  const instanceId =
    typeof params.instanceId === 'string' ? params.instanceId.trim().slice(0, 80) : '';
  if (!ctx || !instanceId) {
    return { ok: false, concurrent: false, concurrentCount: 0, warningTh: null, ...OK };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const key = `${params.uid}:${ctx.subject}:${ctx.kind}:${ctx.unitId}`;
  const prev = heartbeatByUserUnit.get(key);
  const counts = sanitizeFunLabIntegrityCounts(params.counts);

  if (!prev || nowMs - prev.lastBeatMs > 10 * 60 * 1000) {
    heartbeatByUserUnit.set(key, {
      instanceId,
      attemptId: ctx.attemptId,
      lastBeatMs: nowMs,
      concurrentCount: 0,
      lastConcurrentMs: 0,
    });
    return { ok: true, concurrent: false, concurrentCount: 0, warningTh: null, ...OK };
  }

  const otherAlive = prev.instanceId !== instanceId && nowMs - prev.lastBeatMs < 25000;
  if (!otherAlive) {
    prev.instanceId = instanceId;
    prev.attemptId = ctx.attemptId;
    prev.lastBeatMs = nowMs;
    return {
      ok: true,
      concurrent: false,
      concurrentCount: prev.concurrentCount,
      warningTh: null,
      ...OK,
    };
  }

  // พบอีกเครื่อง/อีกหน้าต่างเปิดด่านเดียวกันพร้อมกัน (นับซ้ำไม่เกิน 30 วิครั้ง แบบข้อสอบหลัก)
  const shouldCount = nowMs - prev.lastConcurrentMs > 30000;
  if (shouldCount) {
    prev.concurrentCount += 1;
    prev.lastConcurrentMs = nowMs;
  }
  prev.instanceId = instanceId;
  prev.attemptId = ctx.attemptId;
  prev.lastBeatMs = nowMs;

  const mergedCounts: FunLabIntegrityCounts = {
    ...counts,
    concurrentCount: Math.max(counts.concurrentCount, prev.concurrentCount),
  };
  const verdict = evaluateIntegrity(mergedCounts, { exemptAll: isIntegrityAdminRole(params.role) });

  if (shouldCount) {
    try {
      await recordIntegrityEvent({
        id: `int-${ctx.attemptId}-concurrent-${nowMs}`,
        uid: params.uid,
        sessionId: ctx.attemptId,
        mode: funLabIntegrityMode(ctx),
        eventType: 'concurrent_session',
        reasonCode: verdict.cancel ? verdict.reasonCode : null,
        detail: `${describeFunLabIntegrityContext(ctx)} · เปิด Fun Lab ด่านเดียวกันซ้อนสองเครื่องหรือสองหน้าต่างพร้อมกัน (ครั้งที่ ${prev.concurrentCount})`,
        countsJson: countsJson(mergedCounts),
        createdAt: nowIso,
      });
      await recordCancelIfNeeded(params.uid, ctx, mergedCounts, verdict, nowIso);
    } catch (err) {
      console.error('[funlab-integrity] turso concurrent record failed', err);
    }
  }

  return {
    ok: true,
    concurrent: true,
    concurrentCount: prev.concurrentCount,
    warningTh: `ตรวจพบการเปิด Fun Lab ด่านเดียวกันซ้อนอีกเครื่องหรืออีกหน้าต่าง (ครั้งที่ ${prev.concurrentCount}/${INTEGRITY_LIMITS.concurrentMax}) ปิดหน้าต่างที่ซ้อนทันที เกินเกณฑ์ชุดนี้จะถูกยกเลิกและต้องทำใหม่`,
    ...verdict,
  };
}
