import { useEffect, useState } from 'react';

/**
 * True while an exam-create request is auto-retrying after a transient
 * 429/502/503/504, so launch buttons can say กำลังเชื่อมต่อใหม่…
 * instead of looking stuck. Dispatched by secureExamClient.
 */
export function useExamReconnecting(): boolean {
  const [reconnecting, setReconnecting] = useState(false);
  useEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ reconnecting?: boolean }>).detail;
      setReconnecting(Boolean(detail?.reconnecting));
    };
    window.addEventListener('smart-m1:exam-reconnecting', onEvent);
    return () => window.removeEventListener('smart-m1:exam-reconnecting', onEvent);
  }, []);
  return reconnecting;
}

export interface ExamCreateProgress {
  stage: 'idle' | 'connecting' | 'selecting' | 'retrying' | 'done' | 'failed';
  attempt: number;
  waitSec?: number;
  startedAtMs: number | null;
  mode?: string;
}

/** Stage/elapsed progress for set creation so Daily never spins silently. */
export function useExamCreateProgress(): ExamCreateProgress {
  const [progress, setProgress] = useState<ExamCreateProgress>({
    stage: 'idle',
    attempt: 0,
    startedAtMs: null,
  });
  useEffect(() => {
    const onEvent = (event: Event) => {
      const detail = (event as CustomEvent<Partial<ExamCreateProgress>>).detail;
      if (!detail?.stage) return;
      setProgress({
        stage: detail.stage,
        attempt: detail.attempt ?? 0,
        waitSec: detail.waitSec,
        startedAtMs: detail.startedAtMs ?? null,
        mode: detail.mode,
      });
    };
    window.addEventListener('smart-m1:exam-create-progress', onEvent);
    return () => window.removeEventListener('smart-m1:exam-create-progress', onEvent);
  }, []);
  return progress;
}

export function examCreateProgressLabelTh(progress: ExamCreateProgress, elapsedSec: number): string {
  if (progress.stage === 'retrying') {
    return `เซิร์ฟเวอร์ตอบช้าหรือกำลังสลับเวอร์ชัน กำลังลองใหม่ครั้งที่ ${progress.attempt} ด้วยคำขอเดิม ไม่สร้างชุดซ้ำ (รอมา ${elapsedSec} วินาที)`;
  }
  if (progress.stage === 'selecting' || elapsedSec >= 3) {
    return `เซิร์ฟเวอร์กำลังเลือกข้อจากคลังและตรวจคุณภาพอัตโนมัติ (รอมา ${elapsedSec} วินาที)`;
  }
  return `กำลังเชื่อมต่อเซิร์ฟเวอร์เพื่อสร้างชุด (รอมา ${elapsedSec} วินาที)`;
}
