/**
 * Pure browser-side Thai Text-to-Speech (Web Speech API, zero external API keys).
 * Verbalizes math fractions and symbols cleanly so P.4–P.6 students can listen
 * to question stems and step-by-step / Grade-1 explanations naturally.
 */

export function isThaiSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

const UNICODE_FRAC_WORDS: Record<string, string> = {
  '½': 'เศษ 1 ส่วน 2',
  '⅓': 'เศษ 1 ส่วน 3',
  '⅔': 'เศษ 2 ส่วน 3',
  '¼': 'เศษ 1 ส่วน 4',
  '¾': 'เศษ 3 ส่วน 4',
  '⅕': 'เศษ 1 ส่วน 5',
  '⅖': 'เศษ 2 ส่วน 5',
  '⅗': 'เศษ 3 ส่วน 5',
  '⅘': 'เศษ 4 ส่วน 5',
  '⅙': 'เศษ 1 ส่วน 6',
  '⅚': 'เศษ 5 ส่วน 6',
  '⅛': 'เศษ 1 ส่วน 8',
  '⅜': 'เศษ 3 ส่วน 8',
  '⅝': 'เศษ 5 ส่วน 8',
  '⅞': 'เศษ 7 ส่วน 8',
};

export function verbalizeMathForThaiSpeech(raw: string): string {
  let text = String(raw || '');
  text = text.replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/g, (c) => ` ${UNICODE_FRAC_WORDS[c] || c} `);

  // Mixed numbers: "2 3/4" -> "2 เศษ 3 ส่วน 4"
  text = text.replace(
    /(?<![\d.A-Za-zก-๛/])(\d{1,3})\s+(\d{1,3})\/(\d{1,3})(?![\d/])/g,
    (full, whole, num, den, offset) => {
      const before = text.slice(Math.max(0, offset - 14), offset);
      if (/(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่|ป\.|ม\.)\s*$/i.test(before)) {
        return full;
      }
      if (Number(den) === 0 || Number(num) >= Number(den)) return full;
      return `${whole} เศษ ${num} ส่วน ${den}`;
    }
  );

  // Simple fractions: "5/8" -> "เศษ 5 ส่วน 8" (preserve dates, class labels, counters, /0)
  text = text.replace(
    /(?<![\d.A-Za-zก-๛/])(\d{1,3})\/(\d{1,3})(?![\d/])/g,
    (full, num, den, offset) => {
      const before = text.slice(Math.max(0, offset - 14), offset);
      if (/(?:หน้า|ข้อที่|ข้อ|บทที่|รุ่น|ระดับ|ชุดที่|คะแนน|รอบที่|ห้อง|ตอนที่|ป\.|ม\.)\s*$/i.test(before)) {
        return full;
      }
      if (Number(den) === 0) return full;
      return `เศษ ${num} ส่วน ${den}`;
    }
  );

  return text
    .replace(/_{2,}/g, ' ช่องว่าง ')
    .replace(/\s*[×*]\s*/g, ' คูณ ')
    .replace(/\s*÷\s*/g, ' หาร ')
    .replace(/\s*[−–]\s*/g, ' ลบ ')
    .replace(/\s*\+\s*/g, ' บวก ')
    .replace(/\s*=\s*/g, ' เท่ากับ ')
    .replace(/\s*≈\s*/g, ' ประมาณ ')
    .replace(/\s*≤\s*/g, ' น้อยกว่าหรือเท่ากับ ')
    .replace(/\s*≥\s*/g, ' มากกว่าหรือเท่ากับ ')
    .replace(/°/g, ' องศา ')
    .replace(/π/g, ' พาย ')
    .replace(/²/g, ' ยกกำลังสอง ')
    .replace(/³/g, ' ยกกำลังสาม ')
    .replace(/%/g, ' เปอร์เซ็นต์ ')
    .replace(/[|•·]/g, ' , ')
    .replace(/\s+/g, ' ')
    .trim();
}

let voicesListenerAttached = false;
let voicesCache: SpeechSynthesisVoice[] = [];
const voiceListeners = new Set<() => void>();

function refreshVoicesCache(): SpeechSynthesisVoice[] {
  if (!isThaiSpeechSupported()) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (Array.isArray(list)) voicesCache = list;
  } catch {
    // ignore restricted iframe errors
  }
  return voicesCache;
}

function ensureVoicesListener(): void {
  if (voicesListenerAttached || !isThaiSpeechSupported()) return;
  voicesListenerAttached = true;
  refreshVoicesCache();
  try {
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      refreshVoicesCache();
      for (const cb of voiceListeners) cb();
    });
  } catch {
    // ignore listener errors
  }
}

ensureVoicesListener();

export function subscribeThaiVoicesChange(cb: () => void): () => void {
  ensureVoicesListener();
  voiceListeners.add(cb);
  return () => {
    voiceListeners.delete(cb);
  };
}

function isThaiVoice(v: SpeechSynthesisVoice): boolean {
  const lang = (v.lang || '').toLowerCase().replace('_', '-');
  if (lang === 'th' || lang === 'th-th' || lang.startsWith('th-')) return true;
  const name = (v.name || '').toLowerCase();
  return /thai|ไทย|pattara|premwadee|niwat|achara|kanya|narisa/.test(name);
}

export function pickThaiVoice(): SpeechSynthesisVoice | null {
  if (!isThaiSpeechSupported()) return null;
  ensureVoicesListener();
  const voices = refreshVoicesCache();
  const exact = voices.find((v) => (v.lang || '').toLowerCase().replace('_', '-') === 'th-th');
  if (exact) return exact;
  return voices.find((v) => isThaiVoice(v)) || null;
}

export type ThaiVoiceAvailability = 'ready' | 'missing' | 'unknown' | 'unsupported';

export function getThaiVoiceAvailability(): ThaiVoiceAvailability {
  if (!isThaiSpeechSupported()) return 'unsupported';
  ensureVoicesListener();
  const voices = refreshVoicesCache();
  if (voices.some((v) => isThaiVoice(v))) return 'ready';
  if (voices.length === 0) return 'unknown';
  return 'missing';
}

export function stopThaiSpeech(): void {
  if (!isThaiSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore speech synth cancel errors in restricted iframes
  }
}

export function speakThaiText(
  rawText: string,
  options?: {
    rate?: number;
    onEnd?: () => void;
    onError?: () => void;
    onMissingVoice?: () => void;
  }
): boolean {
  if (!isThaiSpeechSupported()) {
    options?.onError?.();
    return false;
  }
  const spoken = verbalizeMathForThaiSpeech(rawText);
  if (!spoken) {
    options?.onEnd?.();
    return false;
  }
  const availability = getThaiVoiceAvailability();
  if (availability === 'missing') {
    // Prevent an English-only voice (e.g. Brave / OS without Thai pack) from
    // silently skipping Thai script and reading only ASCII digits.
    options?.onMissingVoice?.();
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(spoken);
    utter.lang = 'th-TH';
    const voice = pickThaiVoice();
    if (voice) utter.voice = voice;
    utter.rate = options?.rate ?? 0.96;
    utter.pitch = 1;
    utter.onend = () => options?.onEnd?.();
    utter.onerror = () => options?.onError?.();
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    options?.onError?.();
    return false;
  }
}
