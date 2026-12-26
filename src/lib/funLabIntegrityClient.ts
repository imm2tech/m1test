import { getSessionToken } from './sessionToken';
import type {
  FunLabIntegrityContext,
  FunLabIntegrityCounts,
  FunLabIntegrityEventType,
} from './funLabIntegrity';

/**
 * ส่งเหตุการณ์กันทุจริต Fun Lab ไปบันทึกบน Turso (integrity_events)
 * ผ่าน /api/fun-lab/integrity-event ให้แอดมินเห็นเหมือนข้อสอบหลัก
 * เป็นงานเบื้องหลัง: ส่งไม่สำเร็จไม่ขวางการเล่น (เกณฑ์ฝั่งเด็กยังบังคับใช้อยู่)
 */

export interface FunLabIntegrityReportResult {
  ok: boolean;
  cancelled: boolean;
  reasonCode: string | null;
  reasonTh: string | null;
}

async function postJson(path: string, body: unknown): Promise<Record<string, unknown> | null> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'SmartM1Client',
    };
    try {
      const token = getSessionToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // ใช้ session cookie แทน
    }
    const res = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body),
      // เหตุการณ์ตอนสลับแท็บ/ปิดหน้า ต้องส่งให้ทันก่อนหน้าโดนพัก
      keepalive: true,
    });
    const text = await res.text();
    if (!text) return null;
    try {
      const data = JSON.parse(text) as unknown;
      return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

export async function reportFunLabIntegrityEvent(params: {
  context: FunLabIntegrityContext;
  eventType: FunLabIntegrityEventType;
  detail: string;
  counts: FunLabIntegrityCounts;
  durationAwaySec?: number;
  questionIndex?: number;
  reasonCode?: string | null;
}): Promise<FunLabIntegrityReportResult> {
  const data = await postJson('/api/fun-lab/integrity-event', params);
  return {
    ok: Boolean(data?.ok),
    cancelled: Boolean(data?.cancelled),
    reasonCode: typeof data?.reasonCode === 'string' ? data.reasonCode : null,
    reasonTh: typeof data?.reasonTh === 'string' ? data.reasonTh : null,
  };
}

export interface FunLabIntegrityHeartbeatResult {
  ok: boolean;
  concurrent: boolean;
  concurrentCount: number;
  warningTh: string | null;
  cancelled: boolean;
  reasonCode: string | null;
  reasonTh: string | null;
}

/** ตรวจเปิด Fun Lab ด่านเดียวกันซ้อนสองเครื่อง/สองหน้าต่าง (เหมือน heartbeat ข้อสอบหลัก) */
export async function heartbeatFunLabIntegrity(params: {
  context: FunLabIntegrityContext;
  instanceId: string;
  counts: FunLabIntegrityCounts;
}): Promise<FunLabIntegrityHeartbeatResult> {
  const data = await postJson('/api/fun-lab/integrity-heartbeat', params);
  return {
    ok: Boolean(data?.ok),
    concurrent: Boolean(data?.concurrent),
    concurrentCount:
      typeof data?.concurrentCount === 'number' ? data.concurrentCount : 0,
    warningTh: typeof data?.warningTh === 'string' ? data.warningTh : null,
    cancelled: Boolean(data?.cancelled),
    reasonCode: typeof data?.reasonCode === 'string' ? data.reasonCode : null,
    reasonTh: typeof data?.reasonTh === 'string' ? data.reasonTh : null,
  };
}
