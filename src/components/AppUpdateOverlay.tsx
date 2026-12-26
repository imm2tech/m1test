import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, Sparkles, Clock } from 'lucide-react';
import type { PendingAppRefreshRequest } from '../lib/appUpdater';
import { formatDateTimeTh } from '../lib/storageEngine';

interface AppUpdateOverlayProps {
  request: PendingAppRefreshRequest | null;
  isInActiveExam: boolean;
  onExecuteRefresh: () => void;
  onSnoozeAutoUpdate?: () => void;
}

const COUNTDOWN_SECONDS = 5;

export const AppUpdateOverlay: React.FC<AppUpdateOverlayProps> = ({
  request,
  isInActiveExam,
  onExecuteRefresh,
  onSnoozeAutoUpdate,
}) => {
  const [secondsLeft, setSecondsLeft] = useState<number>(COUNTDOWN_SECONDS);
  const [reloading, setReloading] = useState(false);
  const triggeredRef = useRef(false);

  const isDeferredForExam = Boolean(
    request && isInActiveExam && request.mode === 'safe_after_exam'
  );
  const isModalActive = Boolean(request && !isDeferredForExam);

  useEffect(() => {
    if (!isModalActive) {
      setSecondsLeft(COUNTDOWN_SECONDS);
      triggeredRef.current = false;
      return;
    }

    setSecondsLeft(COUNTDOWN_SECONDS);
    triggeredRef.current = false;

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          if (!triggeredRef.current) {
            triggeredRef.current = true;
            setReloading(true);
            onExecuteRefresh();
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [isModalActive, request?.seq, request?.source, request?.versionTag, onExecuteRefresh]);

  if (!request) return null;

  const handleManualReload = () => {
    if (triggeredRef.current) return;
    triggeredRef.current = true;
    setReloading(true);
    onExecuteRefresh();
  };

  // 1. Safe-exam deferred floating bar: student is mid-exam in safe_after_exam mode
  if (isDeferredForExam) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-3 top-3 z-[105] mx-auto max-w-2xl rounded-xl border border-sky-300 bg-slate-900/95 px-4 py-3 text-white shadow-xl backdrop-blur-md"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                <span>
                  {request.source === 'admin_force'
                    ? 'ผู้ดูแลระบบปล่อยอัปเดตใหม่ — รอให้ทำข้อสอบชุดนี้เสร็จก่อน'
                    : 'พบโปรแกรมเวอร์ชันใหม่ — รอให้ทำข้อสอบชุดนี้เสร็จก่อน'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
                คำตอบของคุณปลอดภัย 100% ระบบจะล้างแคชและรีเฟรชหน้าจอให้อัตโนมัติทันทีหลังส่งข้อสอบครับ
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={reloading}
            onClick={handleManualReload}
            className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-400/50 bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-100 transition hover:bg-sky-500/35 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reloading ? 'animate-spin' : ''}`} />
            {reloading ? 'กำลังอัปเดต...' : 'รีเฟรชตอนนี้'}
          </button>
        </div>
      </div>
    );
  }

  // 2. Active countdown modal (idle screen, or emergency immediate_all)
  const isUrgentImmediate = request.source === 'admin_force' && request.mode === 'immediate_all';
  const progressPct = Math.max(
    0,
    Math.min(100, ((COUNTDOWN_SECONDS - secondsLeft) / COUNTDOWN_SECONDS) * 100)
  );

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div
          className={`px-6 py-5 text-white ${
            isUrgentImmediate
              ? 'bg-gradient-to-r from-amber-600 to-rose-600'
              : 'bg-gradient-to-r from-[#0F4C81] to-sky-700'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              {request.source === 'admin_force' ? (
                <RefreshCw className={`h-6 w-6 ${reloading ? 'animate-spin' : ''}`} />
              ) : (
                <Sparkles className="h-6 w-6" />
              )}
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/85">
                {request.source === 'admin_force'
                  ? isUrgentImmediate
                    ? 'Urgent Live Update Broadcast'
                    : 'Admin Update Broadcast'
                  : 'New App Version Detected'}
              </div>
              <h2 className="text-lg font-bold leading-snug">
                {request.source === 'admin_force'
                  ? 'กำลังรีเฟรชหน้าจอรับอัปเดตล่าสุด'
                  : 'พบโปรแกรมเวอร์ชันใหม่พร้อมใช้งาน'}
              </h2>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm font-medium leading-relaxed text-slate-800">
            {request.reason ||
              'ระบบมีการอัปเดตเวอร์ชันใหม่ กำลังล้างแคชและโหลดหน้าจอใหม่ให้อัตโนมัติครับ'}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Clock className="h-3.5 w-3.5 text-[#0F4C81]" />
                {reloading
                  ? 'กำลังล้างแคชและโหลดหน้าจอใหม่...'
                  : 'ระบบจะรีเฟรชให้อัตโนมัติใน'}
              </span>
              <span className="text-base font-extrabold text-[#0F4C81] tabular-nums">
                {reloading ? 'กำลังโหลด...' : `${secondsLeft} วินาที`}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all duration-700 ease-linear ${
                  isUrgentImmediate ? 'bg-rose-600' : 'bg-[#0F4C81]'
                }`}
                style={{ width: `${reloading ? 100 : progressPct}%` }}
              />
            </div>
          </div>

          {(request.triggeredBy || request.triggeredAt || request.versionTag) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              {request.triggeredBy ? (
                <span>สั่งอัปเดตโดย: {request.triggeredBy}</span>
              ) : request.versionTag ? (
                <span>เวอร์ชันล่าสุด: {request.versionTag}</span>
              ) : (
                <span />
              )}
              {request.triggeredAt && <span>{formatDateTimeTh(request.triggeredAt)}</span>}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {request.source === 'auto_version' && onSnoozeAutoUpdate && !reloading && (
              <button
                type="button"
                onClick={onSnoozeAutoUpdate}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                ไว้ภายหลัง
              </button>
            )}
            <button
              type="button"
              disabled={reloading}
              onClick={handleManualReload}
              className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-xs transition disabled:opacity-70 sm:flex-none ${
                isUrgentImmediate
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-[#0F4C81] hover:bg-[#0B3A63]'
              }`}
            >
              <RefreshCw className={`h-4 w-4 ${reloading ? 'animate-spin' : ''}`} />
              {reloading ? 'กำลังรีเฟรชหน้าจอ...' : 'รีเฟรชรับอัปเดตทันที'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
