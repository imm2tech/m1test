import React, { useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { PendingAppRefreshRequest } from '../lib/appUpdater';

interface AppUpdateOverlayProps {
  request: PendingAppRefreshRequest | null;
  isInActiveExam: boolean;
  isDeferredByUser: boolean;
  onExecuteRefresh: () => void;
  onDeferUpdate?: () => void;
  onReopenModal?: () => void;
}

/**
 * Update notice, 2027-01-02 policy (see lib/updatePolicy.ts):
 * - Updates are applied before sign-in at boot, so this overlay only
 *   handles updates discovered later.
 * - In an exam: a small corner badge only, never a forced update.
 * - Signed in and idle: a quiet floating chip. The update applies on
 *   the next page navigation, or immediately via "อัปเดตเลย".
 * There is no mandatory modal and no 15-minute deadline any more.
 */
export const AppUpdateOverlay: React.FC<AppUpdateOverlayProps> = ({
  request,
  isInActiveExam,
  isDeferredByUser,
  onExecuteRefresh,
  onDeferUpdate,
}) => {
  const [reloading, setReloading] = useState(false);
  const [examNoticeMinimized, setExamNoticeMinimized] = useState(false);

  useEffect(() => {
    setExamNoticeMinimized(false);
    setReloading(false);
  }, [request?.seq, request?.source, request?.versionTag]);

  if (!request) return null;

  const handleManualReload = () => {
    if (reloading) return;
    setReloading(true);
    onExecuteRefresh();
  };

  // 1. Safe-exam deferred notice: a compact corner card, never a wide bar
  //    over the question and never a forced update mid-set. It can be
  //    minimized to a small pill; the full prompt returns after submission.
  if (isInActiveExam) {
    if (examNoticeMinimized) {
      return (
        <button
          type="button"
          onClick={() => setExamNoticeMinimized(false)}
          className="fixed bottom-3 left-3 z-[105] inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-sky-300 bg-slate-900/95 px-3 py-1.5 text-[11px] font-semibold text-sky-100 shadow-xl print:hidden"
          aria-label="แสดงแจ้งเตือนอัปเดตหลังส่งข้อสอบ"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          มีอัปเดตหลังส่งชุดนี้
        </button>
      );
    }
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-3 left-3 z-[105] w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-sky-300 bg-slate-900/95 px-3.5 py-3 text-white shadow-xl backdrop-blur-md print:hidden"
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold">มีอัปเดตใหม่หลังส่งชุดนี้</div>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
              ทำข้อสอบต่อได้เลย คำตอบปลอดภัย ระบบจะอัปเดตหลังส่งชุดนี้
            </p>
          </div>
          <button
            type="button"
            onClick={() => setExamNoticeMinimized(true)}
            aria-label="ย่อแจ้งเตือนอัปเดต"
            title="ย่อ"
            className="inline-flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-slate-200 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  // 2. User clicked close on the quiet chip: stay on this version until
  //    the next boot check; never escalate to a blocking modal.
  if (isDeferredByUser) return null;

  // 3. Signed in and idle: quiet floating chip at bottom-LEFT (bottom-right
  //    is the help/comfort stack + problem-report button on mobile, which
  //    this chip used to cover). Applies on the next
  //    page navigation or right away when tapped. No deadline.
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(0.75rem_+_env(safe-area-inset-bottom))] left-3 z-[95] flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-white/95 px-3.5 py-2.5 text-slate-800 shadow-lg backdrop-blur-md print:hidden"
    >
      <span className="flex items-center gap-2 text-xs font-semibold">
        <Sparkles className="h-4 w-4 shrink-0 text-[#0F4C81]" />
        <span>มีอัปเดตใหม่ · จะใช้เมื่อเปิดหน้าถัดไป</span>
      </span>
      <button
        type="button"
        disabled={reloading}
        onClick={handleManualReload}
        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0F4C81] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#0B3A63] disabled:opacity-60"
      >
        <RefreshCw className={`h-3 w-3 ${reloading ? 'animate-spin' : ''}`} />
        {reloading ? 'กำลังอัปเดต...' : 'อัปเดตเลย'}
      </button>
      <button
        type="button"
        onClick={onDeferUpdate}
        aria-label="ปิดแจ้งเตือนอัปเดต"
        title="ปิด"
        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
