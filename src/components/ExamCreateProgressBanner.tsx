import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  examCreateProgressLabelTh,
  useExamCreateProgress,
} from '../lib/useExamReconnecting';

/**
 * Shared set-creation progress: stage + real elapsed seconds on every
 * launch surface (Daily, Exam Center, Weak Point, Smart Revision), so
 * no button ever spins silently. After 12s a same-request retry joins
 * the in-flight create instead of minting a duplicate set.
 */
export const ExamCreateProgressBanner: React.FC<{
  active: boolean;
  onRetrySameRequest?: () => void;
}> = ({ active, onRetrySameRequest }) => {
  const progress = useExamCreateProgress();
  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (!active) {
      setElapsedSec(0);
      return;
    }
    const startedAt = progress.startedAtMs ?? Date.now();
    const tick = () =>
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [active, progress.startedAtMs]);
  if (!active) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm text-sky-950"
    >
      <span className="inline-flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        {examCreateProgressLabelTh(progress, elapsedSec)}
      </span>
      {elapsedSec >= 12 && onRetrySameRequest && (
        <button
          type="button"
          onClick={onRetrySameRequest}
          className="min-h-[40px] rounded-lg bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
        >
          ลองใหม่ด้วยคำขอเดิม
        </button>
      )}
    </div>
  );
};
