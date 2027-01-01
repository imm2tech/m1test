import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Suppress button when already running in standalone installed PWA mode
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop native install flow
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#0F4C81] transition-colors hover:bg-sky-100 whitespace-nowrap ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        {compact ? 'ติดตั้งแอป' : 'ติดตั้งแอปลงเครื่อง (PWA)'}
      </button>
    );
  }

  // iOS Safari guided installation flow
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap ${className}`}
        >
          <Smartphone className="h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
          {compact ? 'เพิ่มลงหน้าจอ' : 'ติดตั้งบน iPhone / iPad'}
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  ติดตั้งแอปลงหน้าจอ iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="ปิดหน้าต่าง"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-700 list-decimal pl-5">
                <li>
                  แตะปุ่ม <strong>แชร์ (Share)</strong> ที่แถบเครื่องมือด้านล่างของ Safari
                </li>
                <li>
                  เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                </li>
                <li>
                  แตะ <strong>เพิ่ม (Add)</strong> เพื่อเปิดใช้งานแอปได้ทันทีแม้อยู่ในที่ไม่มีอินเทอร์เน็ต
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 inline-flex min-h-[42px] w-full items-center justify-center rounded-xl bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
              >
                เข้าใจแล้ว
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

interface OfflineIndicatorProps {
  packedQuestionCount: number;
  onOpenOfflineHub?: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  packedQuestionCount,
  onOpenOfflineHub,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-16 left-3 z-[90] flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-600/95 px-3.5 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur-md print:hidden sm:bottom-4 sm:left-4" role="status" aria-live="polite">
      <WifiOff className="h-4 w-4 shrink-0" />
      <span>
        โหมดออฟไลน์ — ใช้งานข้อมูลในเครื่องได้ทันที
        {packedQuestionCount > 0 ? ` (${packedQuestionCount.toLocaleString()} ข้อ)` : ''}
      </span>
      {onOpenOfflineHub && (
        <button
          type="button"
          onClick={onOpenOfflineHub}
          className="rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-white/30"
        >
          เปิด Pack &amp; Go
        </button>
      )}
    </div>
  );
};
