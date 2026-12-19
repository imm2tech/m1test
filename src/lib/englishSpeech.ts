export type EnglishAccent = 'en-US' | 'en-GB';
export type SpeechRateOption = 0.75 | 1.0 | 1.15;

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

interface BrowserSpeechRecognitionEvent {
  results: {
    [index: number]: {
      [index: number]: {
        transcript: string;
        confidence?: number;
      };
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

function pickEnglishVoice(accent: EnglishAccent): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const normalizedTarget = accent.toLowerCase();
  const exactMatches = voices.filter((v) => v.lang.toLowerCase() === normalizedTarget);
  const preferredExact = exactMatches.find((v) =>
    /(google|samantha|daniel|serena|alex|natural|enhanced|microsoft)/i.test(v.name)
  );
  if (preferredExact) return preferredExact;
  if (exactMatches[0]) return exactMatches[0];

  const langPrefix = accent.split('-')[0].toLowerCase();
  const anyEnglish = voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
  return anyEnglish ?? null;
}

/**
 * Extracts clean English readable text from a mixed Thai/English question prompt.
 * Replaces fill-in-the-blank underscores with a spoken "blank" cue so learners
 * hear natural sentence cadence.
 */
export function prepareEnglishTextForSpeech(raw: string): string {
  const cleaned = raw
    .replace(/_{2,}/g, ' blank ')
    .replace(/[\u0E00-\u0E7F]+/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[|•·]/g, '. ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 3) {
    return cleaned;
  }
  // Fallback if prompt has mostly symbols or short token
  return raw.replace(/_{2,}/g, ' blank ').trim();
}

export function stopEnglishSpeech(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore browser cancellation quirk
  }
}

export function speakEnglishText(
  text: string,
  options: {
    accent?: EnglishAccent;
    rate?: SpeechRateOption;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  } = {}
): boolean {
  if (!isSpeechSynthesisSupported()) {
    options.onError?.('เบราว์เซอร์นี้ไม่รองรับการอ่านออกเสียง (Web Speech API)');
    return false;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    options.onError?.('ไม่มีข้อความภาษาอังกฤษสำหรับอ่านออกเสียง');
    return false;
  }

  const accent = options.accent ?? 'en-US';
  const rate = options.rate ?? 1.0;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(trimmed);
    utterance.lang = accent;
    utterance.rate = rate;
    utterance.pitch = 1.0;

    const voice = pickEnglishVoice(accent);
    if (voice) {
      utterance.voice = voice;
    }

    utterance.onstart = () => options.onStart?.();
    utterance.onend = () => options.onEnd?.();
    utterance.onerror = (ev) => {
      if (ev.error === 'interrupted' || ev.error === 'canceled') {
        options.onEnd?.();
        return;
      }
      options.onError?.('ไม่สามารถเล่นเสียงได้ในขณะนี้ กรุณาลองกดฟังอีกครั้ง');
    };

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    options.onError?.('ไม่สามารถเริ่มเสียงพูดในเบราว์เซอร์ได้');
    return false;
  }
}

export interface PronunciationCheckResult {
  transcript: string;
  similarityPct: number;
  matchedWords: string[];
  missedWords: string[];
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function evaluatePronunciationMatch(
  targetPhrase: string,
  spokenTranscript: string
): PronunciationCheckResult {
  const targetWords = normalizeWords(targetPhrase);
  const spokenSet = new Set(normalizeWords(spokenTranscript));

  if (targetWords.length === 0) {
    return {
      transcript: spokenTranscript,
      similarityPct: 0,
      matchedWords: [],
      missedWords: [],
    };
  }

  const matchedWords: string[] = [];
  const missedWords: string[] = [];

  for (const w of targetWords) {
    if (spokenSet.has(w)) {
      matchedWords.push(w);
    } else {
      missedWords.push(w);
    }
  }

  const similarityPct = Math.round((matchedWords.length / targetWords.length) * 100);
  return {
    transcript: spokenTranscript.trim(),
    similarityPct,
    matchedWords,
    missedWords,
  };
}

export function startEnglishPronunciationCapture(options: {
  accent?: EnglishAccent;
  onResult: (transcript: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): (() => void) | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    options.onError('เบราว์เซอร์นี้ยังไม่รองรับการตรวจเสียงผ่านไมโครโฟน (แนะนำ Chrome หรือ Edge)');
    return null;
  }

  try {
    const recognition = new Ctor();
    recognition.lang = options.accent ?? 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript ?? '';
      options.onResult(transcript);
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        options.onError('ยังไม่ได้อนุญาตการใช้ไมโครโฟน กรุณาเปิดสิทธิ์ไมโครโฟนในเบราว์เซอร์');
      } else if (event.error === 'no-speech') {
        options.onError('ไม่ได้ยินเสียงพูด กรุณากดปุ่มแล้วพูดใกล้ไมโครโฟนอีกครั้ง');
      } else if (event.error !== 'aborted') {
        options.onError('ไม่สามารถรับเสียงจากไมโครโฟนได้ในขณะนี้');
      }
    };

    recognition.onend = () => {
      options.onEnd();
    };

    recognition.start();
    return () => {
      try {
        recognition.stop();
      } catch {
        // ignore stop error
      }
    };
  } catch {
    options.onError('ไม่สามารถเริ่มต้นการอัดเสียงผ่านไมโครโฟนได้');
    return null;
  }
}
