import { getSessionToken } from './sessionToken';

/**
 * ชุดข้อ Fun Lab ที่เซิร์ฟเวอร์ออกให้ (ข้อประจำด่าน + ข้อจริงจากคลังหลัก)
 * payload ไม่มีเฉลย — ตรวจทีละข้อฝั่งเซิร์ฟเวอร์ ผิดครั้งแรกยังไม่เฉลย
 * ให้ลองใหม่ 1 ครั้ง ครั้งสุดท้ายจึงเปิดเฉลยพร้อมคำอธิบาย
 */

export type FunLabStageSubject = 'math' | 'science' | 'english';

export interface PublicFunLabStageQuestion {
  id: string;
  promptTh: string;
  visualCueTh: string;
  choices: string[];
  hints: [string, string, string];
  levelTag: string;
  source: 'curated' | 'bank' | 'generated';
}

export interface FunLabStageDraw {
  sessionId: string;
  expiresAt: string;
  dateKey: string;
  gradeLevel: string;
  passMinCorrect: number;
  composition: { curated: number; bank: number; generated: number };
  questions: PublicFunLabStageQuestion[];
}

export interface FunLabStageCheck {
  questionId: string;
  isCorrect: boolean;
  canRetry: boolean;
  final: boolean;
  correctIndex?: number;
  explanationTh?: string;
}

async function postJson<T>(path: string, body: unknown, fallbackError: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'SmartM1Client',
  };
  const token = getSessionToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const isDraw = path.endsWith('/stage-draw');
  const startedAtMs = Date.now();
  const dispatch = (stage: 'connecting' | 'selecting' | 'done' | 'failed') => {
    if (isDraw && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('smart-m1:exam-create-progress', {
          detail: { stage, attempt: 0, startedAtMs, mode: 'funlab_stage_draw' },
        })
      );
    }
  };
  dispatch('connecting');
  const selectingTimer = isDraw
    ? globalThis.setTimeout(() => dispatch('selecting'), 3000)
    : null;
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), isDraw ? 12000 : 15000);
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    dispatch('failed');
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('เซิร์ฟเวอร์ตอบสนองช้ากว่ากำหนด ชุดยังไม่เริ่ม กรุณากดลองใหม่อีกครั้ง');
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
    if (selectingTimer) globalThis.clearTimeout(selectingTimer);
  }
  dispatch(res.ok ? 'done' : 'failed');
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(data.error || fallbackError);
  return data;
}

export async function drawFunLabStage(params: {
  subject: FunLabStageSubject;
  stageId: string;
  questionCount: number;
  gradeLevel?: string;
}): Promise<FunLabStageDraw> {
  return postJson<FunLabStageDraw>(
    `/api/${params.subject}-foundation/stage-draw`,
    {
      stageId: params.stageId,
      questionCount: params.questionCount,
      gradeLevel: params.gradeLevel,
    },
    'สร้างชุดข้อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
  );
}

export async function checkFunLabStageAnswer(params: {
  subject: FunLabStageSubject;
  stageId: string;
  sessionId: string;
  questionId: string;
  selectedIndex: number;
}): Promise<FunLabStageCheck> {
  return postJson<FunLabStageCheck>(
    `/api/${params.subject}-foundation/stage-check`,
    {
      stageId: params.stageId,
      drawSessionId: params.sessionId,
      questionId: params.questionId,
      selectedIndex: params.selectedIndex,
    },
    'ตรวจคำตอบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
  );
}
