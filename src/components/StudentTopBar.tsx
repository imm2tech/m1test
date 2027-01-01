import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Coins, Flame, Sparkles, UserRound } from 'lucide-react';
import { fetchGovernanceStatus } from '../lib/governanceClient';

export interface FunLabSummary {
  label: string;
  moduleKey: string;
  passedUnits: number;
  todayUnits: number;
  todayTargetUnits: number;
  totalUnits: number;
  bonusPassed: number;
  bonusTotal: number;
}

interface StudentTopBarProps {
  displayName: string;
  gradeLabel: string;
  streakDays: number;
  pretestPassedToday: boolean;
  funLabs: FunLabSummary[];
  foundationTargetNoteTh: string;
  onPracticeFoundation: (moduleKey: string) => void;
}

const COLLAPSE_KEY = 'smart-m1:student-topbar-collapsed';

/**
 * Thin sticky bar under the main header so the signed-in student,
 * grade and progress are always visible without scrolling to the
 * bottom of the sidebar. Collapsible to a slim strip; the choice
 * is remembered on this device.
 *
 * Narrow screens / browser zoom: items wrap onto extra lines
 * instead of scrolling sideways or running as a marquee, so no
 * coin, XP, streak, status or Fun Lab text is ever cut off at
 * either edge. Only a very long display name is shortened with
 * an ellipsis (full name stays available via the title tooltip).
 */
export default function StudentTopBar({
  displayName,
  gradeLabel,
  streakDays,
  pretestPassedToday,
  funLabs,
  foundationTargetNoteTh,
  onPracticeFoundation,
}: StudentTopBarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [coins, setCoins] = useState<number | null>(null);
  const [xp, setXp] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetchGovernanceStatus('status')
        .then((status) => {
          if (cancelled || !status?.wallet) return;
          setCoins(status.wallet.coins);
          setXp(status.wallet.xp);
        })
        .catch(() => {
          // Offline or session not ready: keep last known values
        });
    };
    load();
    // Same server wallet as Dashboard/Game Arena: update instantly after a
    // reward/spend/sync instead of keeping the first fetched number.
    const onWallet = (event: Event) => {
      const detail = (event as CustomEvent).detail as
        | { wallet?: { coins: number; xp: number } }
        | undefined;
      if (!detail?.wallet) return;
      setCoins(Math.max(0, Math.round(detail.wallet.coins)));
      if (typeof detail.wallet.xp === 'number') setXp(Math.max(0, Math.round(detail.wallet.xp)));
    };
    window.addEventListener('smart-m1:governance-refresh', load);
    window.addEventListener('smart-m1:wallet-updated', onWallet);
    window.addEventListener('focus', load);
    return () => {
      cancelled = true;
      window.removeEventListener('smart-m1:governance-refresh', load);
      window.removeEventListener('smart-m1:wallet-updated', onWallet);
      window.removeEventListener('focus', load);
    };
  }, []);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  return (
    <div className="sticky top-14 z-20 border-b border-slate-200 bg-sky-50/95 backdrop-blur-xs print:hidden">
      <div className="flex items-start gap-1 px-3 py-1.5 text-xs sm:px-6">
        <div
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1"
          aria-label="ข้อมูลนักเรียนและความคืบหน้า"
        >
          <span className="flex min-w-0 items-center gap-1.5 font-semibold whitespace-nowrap text-slate-900">
            <UserRound className="h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
            <span className="max-w-[min(140px,42vw)] truncate" title={displayName}>
              {displayName}
            </span>
            <span className="shrink-0 rounded-full bg-[#0F4C81] px-1.5 py-0.5 text-[10px] font-bold text-white">
              {gradeLabel}
            </span>
          </span>
          {!collapsed && (
            <>
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-amber-700">
                <Coins className="h-3.5 w-3.5 shrink-0" />
                {coins === null ? '—' : coins.toLocaleString()} เหรียญ
              </span>
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-violet-700">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                {xp === null ? '—' : xp.toLocaleString()} XP
              </span>
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-orange-700">
                <Flame className="h-3.5 w-3.5 shrink-0" />
                Streak {streakDays} วัน
              </span>
              <span
                className={`max-w-full rounded-full px-1.5 py-0.5 text-center text-[10px] leading-tight font-bold break-words ${
                  pretestPassedToday
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {pretestPassedToday
                  ? 'Daily Pretest ผ่านแล้ววันนี้'
                  : 'Daily Pretest ยังไม่ผ่านวันนี้'}
              </span>
              {funLabs.map((lab) => (
                <span key={lab.label} className="shrink-0 whitespace-nowrap text-slate-600">
                  {lab.label}{' '}
                  {lab.passedUnits >= lab.totalUnits ? (
                    <span className="font-semibold text-emerald-700">ผ่านพื้นฐานครบแล้ว</span>
                  ) : (
                    <>
                      ผ่านพื้นฐาน{' '}
                      <span className="font-semibold text-slate-900">
                        {lab.passedUnits}/{lab.totalUnits}
                      </span>
                    </>
                  )}
                  {' · วันนี้ฝึก '}
                  <span className={`font-semibold ${lab.todayUnits >= lab.todayTargetUnits ? 'text-emerald-700' : 'text-slate-700'}`}>
                    {lab.todayUnits}/{lab.todayTargetUnits} ด่านแนะนำ
                  </span>
                  {lab.todayUnits < lab.todayTargetUnits && (
                    <button
                      type="button"
                      onClick={() => onPracticeFoundation(lab.moduleKey)}
                      className="ml-1 rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-200"
                    >
                      ไปฝึกด่านถัดไป
                    </button>
                  )}
                  {lab.bonusTotal > 0 && (
                    <span className="text-slate-500">
                      {' '}
                      +โบนัส {lab.bonusPassed}/{lab.bonusTotal}
                    </span>
                  )}
                </span>
              ))}
              <span className="w-full text-[10px] text-slate-500">{foundationTargetNoteTh}</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'ขยายแถบนักเรียน' : 'ย่อแถบนักเรียน'}
          aria-expanded={!collapsed}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-sky-50 text-slate-500 hover:bg-white hover:text-slate-800"
        >
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
