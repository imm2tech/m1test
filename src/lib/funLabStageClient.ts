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
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(body),
  });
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
