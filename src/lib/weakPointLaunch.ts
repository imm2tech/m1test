export interface WeakPointLaunchError {
  messageTh: string;
  retryable: boolean;
  sessionExpired: boolean;
}

export function dedupeQuestionIds(ids: readonly string[]): string[] {
  return Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
}

/** Turn a launch failure into a clear Thai message shown next to the button. */
export function describeWeakPointLaunchError(err: unknown): WeakPointLaunchError {
  const e = err as { status?: number; code?: string; message?: string; data?: Record<string, unknown> } | null;
  const status = typeof e?.status === 'number' ? e.status : undefined;
  const code = typeof e?.code === 'string' ? e.code : '';
  if (status === 401 || code === 'SESSION_EXPIRED') {
    return { messageTh: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง', retryable: false, sessionExpired: true };
  }
  if (status === 429) {
    const wait = Number((e as { retryAfterSeconds?: number })?.retryAfterSeconds ?? e?.data?.retryAfterSeconds ?? e?.data?.retryAfterSec ?? e?.data?.retry_after_sec ?? 0);
    return {
      messageTh: wait > 0
        ? `กดถี่เกินไป กรุณารอ ${Math.ceil(wait)} วินาทีแล้วลองใหม่`
        : 'กดถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',
      retryable: true,
      sessionExpired: false,
    };
  }
  if (status === 504 || code === 'REQUEST_TIMEOUT') {
    return { messageTh: 'เซิร์ฟเวอร์ใช้เวลานานกว่าปกติ ชุดยังไม่เริ่ม กรุณากดลองใหม่', retryable: true, sessionExpired: false };
  }
  if (status === 502 || status === 503) {
    return { messageTh: 'เซิร์ฟเวอร์กำลังสลับเวอร์ชันหรือขัดข้องชั่วคราว ชุดยังไม่เริ่ม กรุณากดลองใหม่', retryable: true, sessionExpired: false };
  }
  if (status !== undefined && status >= 500) {
    return { messageTh: 'เซิร์ฟเวอร์ขัดข้องชั่วคราว ชุดยังไม่เริ่ม กรุณากดลองใหม่', retryable: true, sessionExpired: false };
  }
  const raw = typeof e?.message === 'string' ? e.message.trim() : '';
  return {
    messageTh: raw && /[\u0E00-\u0E7F]/.test(raw) ? raw : 'สร้างชุดจุดอ่อนไม่สำเร็จ กรุณากดลองใหม่',
    retryable: true,
    sessionExpired: false,
  };
}
