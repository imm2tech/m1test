import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Gamepad2,
  Info,
  Lock,
  LogOut,
  Power,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  GlobalLiveControlRecord,
  UserAlertSeverity,
  UserControlRecord,
} from '../lib/userControlTypes';
import { formatDateTimeTh } from '../lib/storageEngine';

export interface ActiveLiveAlert {
  id: string;
  scope: 'user' | 'global';
  title: string;
  body: string;
  severity: UserAlertSeverity;
  sentAt: string;
  sentByName: string;
}

interface LiveControlOverlayProps {
  isInActiveExam?: boolean;
  isExemptAdmin: boolean;
  userControl: UserControlRecord | null;
  globalControl: GlobalLiveControlRecord | null;
  activeAlert: ActiveLiveAlert | null;
  forceCloseNotice: { seq: number; reason: string } | null;
  onAcknowledgeAlert: (alert: ActiveLiveAlert) => void;
  onDismissForceCloseNotice: () => void;
  onLogout: () => void;
}

function playGentleAlertChime(severity: UserAlertSeverity) {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs =
      severity === 'urgent'
        ? [880, 660, 880]
        : severity === 'warning'
          ? [660, 784]
          : [523.25, 659.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = severity === 'urgent' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.13);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.14);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 800);
  } catch {
    // Ignore autoplay restriction cleanly
  }
}

export const LiveControlOverlay: React.FC<LiveControlOverlayProps> = ({
  isInActiveExam = false,
  isExemptAdmin,
  userControl,
  globalControl,
  activeAlert,
  forceCloseNotice,
  onAcknowledgeAlert,
  onDismissForceCloseNotice,
  onLogout,
}) => {
  const lastSoundIdRef = useRef<string>('');

  useEffect(() => {
    if (!activeAlert) return;
    if (lastSoundIdRef.current === activeAlert.id) return;
    lastSoundIdRef.current = activeAlert.id;
    playGentleAlertChime(activeAlert.severity);
  }, [activeAlert]);

  const isSystemLocked = !isExemptAdmin && Boolean(globalControl?.systemLocked);
  const isFullLocked = !isExemptAdmin && !isSystemLocked && userControl?.lockScope === 'FULL_APP';

  const severityStyles: Record<
    UserAlertSeverity,
    {
      headerBg: string;
      badgeBg: string;
      badgeText: string;
      border: string;
      btnBg: string;
      labelTh: string;
      icon: React.ReactNode;
    }
  > = {
    urgent: {
      headerBg: 'bg-red-600 text-white',
      badgeBg: 'bg-red-100',
      badgeText: 'text-red-800',
      border: 'border-red-300',
      btnBg: 'bg-red-600 hover:bg-red-700 text-white',
      labelTh: 'แจ้งเตือนด่วนจากผู้ดูแลระบบ',
      icon: <ShieldAlert className="h-6 w-6" />,
    },
    warning: {
      headerBg: 'bg-amber-500 text-white',
      badgeBg: 'bg-amber-100',
      badgeText: 'text-amber-900',
      border: 'border-amber-300',
      btnBg: 'bg-amber-600 hover:bg-amber-700 text-white',
      labelTh: 'คำเตือนจากผู้ดูแลระบบ',
      icon: <AlertTriangle className="h-6 w-6" />,
    },
    info: {
      headerBg: 'bg-[#0F4C81] text-white',
      badgeBg: 'bg-sky-100',
      badgeText: 'text-sky-900',
      border: 'border-sky-300',
      btnBg: 'bg-[#0F4C81] hover:bg-[#0B3A63] text-white',
      labelTh: 'ข้อความจากผู้ดูแลระบบ',
      icon: <Info className="h-6 w-6" />,
    },
  };

  return (
    <>
      {/* 0. GLOBAL SYSTEM ON/OFF LOCK OVERLAY (Whole-app lock controlled by Admin) */}
      {isSystemLocked && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[92] flex items-center justify-center bg-slate-950/92 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-rose-400/40 bg-white shadow-2xl">
            <div className="bg-gradient-to-r from-slate-900 via-rose-800 to-red-700 px-6 py-5 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <Power className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-rose-100">
                    System Locked by Administrator
                  </div>
                  <h2 className="text-lg font-bold">ระบบถูกปิดล็อกชั่วคราวโดยผู้ดูแลระบบ</h2>
                </div>
              </div>
            </div>
            <div className="space-y-4 p-6">
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                <div className="text-xs font-semibold text-rose-800">ข้อความแจ้งจากผู้ดูแลระบบ</div>
                <p className="mt-1 whitespace-pre-wrap text-sm font-medium text-rose-950">
                  {globalControl?.systemLockReason ||
                    'ขณะนี้ผู้ดูแลระบบได้สั่งปิดล็อกระบบชั่วคราว กรุณารอจนกว่าผู้ดูแลระบบจะเปิดใช้งานอีกครั้งครับ'}
                </p>
                {(globalControl?.systemLockedByName || globalControl?.systemLockedAt) && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-rose-700">
                    {globalControl?.systemLockedByName && (
                      <span>สั่งปิดโดย: {globalControl.systemLockedByName}</span>
                    )}
                    {globalControl?.systemLockedAt && (
                      <span>เวลา: {formatDateTimeTh(globalControl.systemLockedAt)}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                หน้าจอนี้เชื่อมต่อแบบเรียลไทม์ — เมื่อผู้ดูแลระบบสั่งเปิดระบบอีกครั้ง หน้าจอจะปลดล็อกและกลับมาใช้งานได้ทันทีอัตโนมัติครับ
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-4 w-4" />
                  ออกจากระบบ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1. FULL-APP INSTANT ACCOUNT LOCK OVERLAY */}
      {isFullLocked && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-red-400/40 bg-white shadow-2xl">
            <div className="bg-gradient-to-r from-red-600 to-rose-700 px-6 py-5 text-white">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <Lock className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-red-100">
                    Account Locked Immediately
                  </div>
                  <h2 className="text-lg font-bold">บัญชีถูกล็อกชั่วคราวโดยผู้ดูแลระบบ</h2>
                </div>
              </div>
            </div>
            <div className="space-y-4 p-6">
              <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                <div className="text-xs font-semibold text-red-800">เหตุผลจากผู้ดูแลระบบ</div>
                <p className="mt-1 whitespace-pre-wrap text-sm font-medium text-red-950">
                  {userControl?.lockReason || 'บัญชีของคุณถูกล็อกการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบหรือผู้ปกครอง'}
                </p>
                {userControl?.lockedAt && (
                  <div className="mt-2 text-[11px] text-red-700">
                    เวลาที่ล็อก: {formatDateTimeTh(userControl.lockedAt)}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
                หน้าจอนี้เชื่อมต่อแบบเรียลไทม์ — เมื่อผู้ดูแลระบบกดปลดล็อกให้ ระบบจะเปิดใช้งานให้อัตโนมัติทันทีโดยไม่ต้องรีเฟรชหน้าจอครับ
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <LogOut className="h-4 w-4" />
                  ออกจากระบบ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. INSTANT REAL-TIME ALERT: top banner, never a centre modal and
          never bottom-right over next/submit. Visible in the current
          viewport, dismissible via acknowledge, question/choices and
          submit stay reachable underneath. Lock overlays above stay modal. */}
      {activeAlert && (
        <div
          role="alertdialog"
          aria-modal={false}
          className="fixed inset-x-3 top-[calc(0.75rem_+_env(safe-area-inset-top))] z-[115] mx-auto w-auto max-w-lg print:hidden"
        >
          {(() => {
            const st = severityStyles[activeAlert.severity];
            return (
              <div className={`w-full overflow-hidden rounded-2xl border-2 ${st.border} bg-white/95 shadow-2xl backdrop-blur-md`}>
                <div className={`flex items-center justify-between gap-3 px-5 py-4 ${st.headerBg}`}>
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                      {st.icon}
                    </div>
                    <div>
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold opacity-90">
                        <BellRing className="h-3.5 w-3.5" />
                        {activeAlert.scope === 'global' ? 'ประกาศด่วนถึงทุกคน' : st.labelTh}
                      </div>
                      <h3 className="text-base font-bold leading-snug">{activeAlert.title}</h3>
                    </div>
                  </div>
                </div>

                <div className={isInActiveExam ? 'space-y-3 p-4' : 'space-y-4 p-5'}>
                  <div className={`${isInActiveExam ? 'max-h-[25dvh]' : 'max-h-[40dvh]'} overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm leading-relaxed whitespace-pre-wrap text-slate-900`}>
                    {activeAlert.body}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span>ผู้ส่ง: {activeAlert.sentByName || 'ผู้ดูแลระบบ'}</span>
                    {activeAlert.sentAt && <span>ส่งเมื่อ: {formatDateTimeTh(activeAlert.sentAt)}</span>}
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => onAcknowledgeAlert(activeAlert)}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold shadow-xs transition ${st.btnBg}`}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      รับทราบข้อความ
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 3. INSTANT FORCE-CLOSE GAME NOTICE (When not shadowed by full lock or active alert) */}
      {!isSystemLocked && !isFullLocked && !activeAlert && forceCloseNotice && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-amber-300 bg-white shadow-2xl">
            <div className="flex items-center gap-3 bg-amber-500 px-5 py-4 text-white">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
                <Gamepad2 className="h-6 w-6" />
              </div>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-amber-100">
                  Game Force-Closed by Admin
                </div>
                <h3 className="text-base font-bold">ผู้ดูแลระบบสั่งปิดเกมทันที</h3>
              </div>
            </div>
            <div className="space-y-4 p-5">
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm font-medium text-amber-950">
                {forceCloseNotice.reason || 'ผู้ดูแลระบบได้ปิดเกมที่กำลังเล่นอยู่ทันที กรุณากลับไปทำแบบฝึกหัดหรือข้อสอบครับ'}
              </p>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onDismissForceCloseNotice}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  <XCircle className="h-4 w-4" />
                  รับทราบ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
