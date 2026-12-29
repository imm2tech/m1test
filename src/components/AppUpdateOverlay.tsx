import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck, Sparkles, Clock, AlertTriangle } from 'lucide-react';
import {
  FINAL_AUTO_RELOAD_COUNTDOWN_SEC,
  UPDATE_MANDATORY_DEADLINE_MS,
  formatRemainingDeadlineTh,
  getRemainingUpdateDeadlineMs,
  isUpdateDeadlineExpired,
} from '../lib/appUpdater';
import type { PendingAppRefreshRequest } from '../lib/appUpdater';
import { formatDateTimeTh } from '../lib/storageEngine';

interface AppUpdateOverlayProps {
  request: PendingAppRefreshRequest | null;
  isInActiveExam: boolean;
  isDeferredByUser: boolean;
  onExecuteRefresh: () => void;
  onDeferUpdate?: () => void;
  onReopenModal?: () => void;
}

export const AppUpdateOverlay: React.FC<AppUpdateOverlayProps> = ({
  request,
  isInActiveExam,
  isDeferredByUser,
  onExecuteRefresh,
  onDeferUpdate,
  onReopenModal,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [finalSecondsLeft, setFinalSecondsLeft] = useState<number>(FINAL_AUTO_RELOAD_COUNTDOWN_SEC);
  const [reloading, setReloading] = useState(false);
  const triggeredRef = useRef(false);

  const isUrgentImmediate = Boolean(
    request && request.source === 'admin_force' && request.mode === 'immediate_all'
  );
  const isDeferredForExam = Boolean(
    request && isInActiveExam && request.mode === 'safe_after_exam'
  );

  // Tick every 1 second while an update is pending so the 15-minute deadline
  // stays live across both the modal and the deferred reminder pill.
  useEffect(() => {
    if (!request) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [request]);

  const remainingDeadlineMs = request
    ? getRemainingUpdateDeadlineMs(request.deadlineAtMs, nowMs)
    : UPDATE_MANDATORY_DEADLINE_MS;
  const deadlineExpired = Boolean(
    request && !isUrgentImmediate && isUpdateDeadlineExpired(request.deadlineAtMs, nowMs)
  );
  const isMandatoryRefreshNow = Boolean(
    request && !isDeferredForExam && (isUrgentImmediate || deadlineExpired)
  );
  const showModal = Boolean(
    request && !isDeferredForExam && (!isDeferredByUser || isMandatoryRefreshNow)
  );

  // Run final 10-second auto-reload countdown ONLY when mandatory deadline
  // has expired or an emergency immediate_all broadcast was sent.
  useEffect(() => {
    if (!isMandatoryRefreshNow) {
      setFinalSecondsLeft(FINAL_AUTO_RELOAD_COUNTDOWN_SEC);
      triggeredRef.current = false;
      return;
    }

    setFinalSecondsLeft(FINAL_AUTO_RELOAD_COUNTDOWN_SEC);
    triggeredRef.current = false;

    const timer = window.setInterval(() => {
      setFinalSecondsLeft((prev) => {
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
  }, [isMandatoryRefreshNow, request?.seq, request?.source, request?.versionTag, onExecuteRefresh]);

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
                  {deadlineExpired
                    ? 'ครบกำหนดอัปเดตแล้ว — รอให้ทำข้อสอบชุดนี้เสร็จก่อน'
                    : request.source === 'admin_force'
                      ? 'ผู้ดูแลระบบปล่อยอัปเดตใหม่ — รอให้ทำข้อสอบชุดนี้เสร็จก่อน'
                      : 'พบโปรแกรมเวอร์ชันใหม่ — รอให้ทำข้อสอบชุดนี้เสร็จก่อน'}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
                {deadlineExpired
                  ? 'คำตอบของคุณปลอดภัย 100% ระบบจะเปิดหน้าต่างอัปเดตให้อัตโนมัติทันทีหลังส่งข้อสอบครับ'
                  : `คำตอบของคุณปลอดภัย 100% · กำหนดอัปเดตภายใน ${formatRemainingDeadlineTh(remainingDeadlineMs)}`}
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
            {reloading ? 'กำลังอัปเดต...' : 'อัปเดตตอนนี้'}
          </button>
        </div>
      </div>
    );
  }

  // 2. User clicked "ไว้ภายหลัง" and still within the 15-minute grace period:
  //    show a compact reminder chip with live remaining time; switching pages
  //    re-opens the full modal automatically.
  if (!showModal) {
    const isLowTime = remainingDeadlineMs <= 3 * 60 * 1000;
    return (
      <div
        role="status"
        aria-live="polite"
        className={`fixed bottom-4 right-4 z-[95] flex flex-wrap items-center gap-2 rounded-xl border px-3.5 py-2.5 shadow-lg backdrop-blur-md ${
          isLowTime
            ? 'border-amber-300 bg-amber-50/95 text-amber-950'
            : 'border-sky-200 bg-white/95 text-slate-800'
        }`}
      >
        <button
          type="button"
          onClick={onReopenModal}
          className="flex items-center gap-2 text-left text-xs font-semibold"
        >
          <Clock className={`h-4 w-4 shrink-0 ${isLowTime ? 'text-amber-600' : 'text-[#0F4C81]'}`} />
          <span className="tabular-nums">
            มีอัปเดตใหม่ · อัปเดตภายใน{' '}
            <strong className={isLowTime ? 'text-amber-800' : 'text-[#0F4C81]'}>
              {formatRemainingDeadlineTh(remainingDeadlineMs)}
            </strong>
          </span>
        </button>
        <button
          type="button"
          disabled={reloading}
          onClick={handleManualReload}
          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-[#0F4C81] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#0B3A63] disabled:opacity-60"
        >
          <RefreshCw className={`h-3 w-3 ${reloading ? 'animate-spin' : ''}`} />
          {reloading ? 'กำลังอัปเดต...' : 'อัปเดตเลย'}
        </button>
      </div>
    );
  }

  // 3. Full Update Notification Modal (optional defer within 15 min, mandatory once expired / immediate_all)
  const canDefer = Boolean(!isMandatoryRefreshNow && onDeferUpdate && !reloading);
  const progressPct = isMandatoryRefreshNow
    ? Math.max(
        0,
        Math.min(
          100,
          ((FINAL_AUTO_RELOAD_COUNTDOWN_SEC - finalSecondsLeft) / FINAL_AUTO_RELOAD_COUNTDOWN_SEC) * 100
        )
      )
    : Math.max(
        0,
        Math.min(
          100,
          ((UPDATE_MANDATORY_DEADLINE_MS - remainingDeadlineMs) / UPDATE_MANDATORY_DEADLINE_MS) * 100
        )
      );

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div
          className={`px-6 py-5 text-white ${
            isMandatoryRefreshNow
              ? 'bg-gradient-to-r from-amber-600 to-rose-600'
              : 'bg-gradient-to-r from-[#0F4C81] to-sky-700'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
              {isMandatoryRefreshNow ? (
                <AlertTriangle className="h-6 w-6" />
              ) : request.source === 'admin_force' ? (
                <RefreshCw className={`h-6 w-6 ${reloading ? 'animate-spin' : ''}`} />
              ) : (
                <Sparkles className="h-6 w-6" />
              )}
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/85">
                {isUrgentImmediate
                  ? 'Urgent Live Update Broadcast'
                  : deadlineExpired
                    ? 'Mandatory Update Time Reached'
                    : 'App Update Available'}
              </div>
              <h2 className="text-lg font-bold leading-snug">
                {isMandatoryRefreshNow
                  ? 'ถึงกำหนดรีเฟรชรับอัปเดตล่าสุดแล้ว'
                  : 'มีเวอร์ชันใหม่พร้อมอัปเดต'}
              </h2>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm font-medium leading-relaxed text-slate-800">
            {request.reason ||
              'ระบบมีการอัปเดตเวอร์ชันใหม่ กรุณารีเฟรชหน้าจอเพื่อรับฟีเจอร์และการแก้ไขล่าสุดครับ'}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Clock
                  className={`h-3.5 w-3.5 ${
                    isMandatoryRefreshNow ? 'text-rose-600' : 'text-[#0F4C81]'
                  }`}
                />
                {reloading
                  ? 'กำลังล้างแคชและโหลดหน้าจอใหม่...'
                  : isMandatoryRefreshNow
                    ? 'ระบบจะรีเฟรชให้อัตโนมัติใน'
                    : 'กรุณาอัปเดตภายในเวลา'}
              </span>
              <span
                className={`text-base font-extrabold tabular-nums ${
                  isMandatoryRefreshNow ? 'text-rose-600' : 'text-[#0F4C81]'
                }`}
              >
                {reloading
                  ? 'กำลังโหลด...'
                  : isMandatoryRefreshNow
                    ? `${finalSecondsLeft} วินาที`
                    : formatRemainingDeadlineTh(remainingDeadlineMs)}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all duration-700 ease-linear ${
                  isMandatoryRefreshNow ? 'bg-rose-600' : 'bg-[#0F4C81]'
                }`}
                style={{ width: `${reloading ? 100 : progressPct}%` }}
              />
            </div>
            {!isMandatoryRefreshNow && (
              <p className="text-[11px] leading-relaxed text-slate-500">
                สามารถกด <strong>ไว้ภายหลัง</strong> เพื่อทำรายการค้างอยู่ให้เสร็จได้ ระบบจะแจ้งเตือนอีกครั้งทุกครั้งที่เปลี่ยนหน้า และจะรีเฟรชอัตโนมัติเมื่อครบกำหนด 15 นาทีครับ
              </p>
            )}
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
            {canDefer && (
              <button
                type="button"
                onClick={onDeferUpdate}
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
                isMandatoryRefreshNow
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
