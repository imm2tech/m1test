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
