import { getBangkokDateKey } from './dateUtils';

/**
 * สุ่มชุดภารกิจห้องทดลองภาพรายวันแบบ deterministic
 * seed = uid + วันที่ไทย (Asia/Bangkok) + labId
 * เด็กคนเดิมวันเดียวกันเข้าใหม่ได้ชุดเดิม (กันสุ่มหนีข้ออยาก)
 * วันใหม่หรือเด็กต่างคนได้ชุดต่างกัน
 */
export function visualLabDailySeed(userId: string, labId: string, dateKey: string = getBangkokDateKey()): string {
  return `${userId || 'guest'}|${dateKey}|${labId}`;
}

/** FNV-1a hash -> mulberry32 PRNG (deterministic ทุกเครื่อง) */
export function createSeededRng(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngInt(rng: () => number, min: number, maxInclusive: number): number {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

export function rngPick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

export function shuffleWithRng<T>(rng: () => number, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** ป้ายสถานะห้องทดลองภาพ: แยกปลดล็อกถาวรออกจากสถานะของวันนี้ให้ชัด */
export function visualLabStatusLabel(passed: boolean, lastDailyPassedDate?: string | null, todayKey: string = getBangkokDateKey()): string | null {
  if (!passed) return null;
  return lastDailyPassedDate === todayKey
    ? 'ปลดล็อกถาวรแล้ว · วันนี้ฝึกผ่านแล้ว ✓'
    : 'ปลดล็อกถาวรแล้ว · วันนี้ยังไม่ได้ฝึก';
}
