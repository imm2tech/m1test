import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Coins, Flame, Sparkles, UserRound } from 'lucide-react';
import { fetchGovernanceStatus } from '../lib/governanceClient';

export interface FunLabSummary {
  label: string;
  passedUnits: number;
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
}

const COLLAPSE_KEY = 'smart-m1:student-topbar-collapsed';

/**
 * Thin sticky bar under the main header so the signed-in student,
 * grade and progress are always visible without scrolling to the
 * bottom of the sidebar. Collapsible to a slim strip; the choice
 * is remembered on this device.
 */
export default function StudentTopBar({
  displayName,
  gradeLabel,
  streakDays,
  pretestPassedToday,
  funLabs,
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
    window.addEventListener('smart-m1:governance-refresh', load);
    return () => {
      cancelled = true;
      window.removeEventListener('smart-m1:governance-refresh', load);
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
      <div className="flex min-h-[34px] items-center gap-2 overflow-x-auto px-4 py-1 text-xs whitespace-nowrap sm:px-6">
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-slate-900">
          <UserRound className="h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
          <span className="max-w-[140px] truncate">{displayName}</span>
          <span className="shrink-0 rounded-full bg-[#0F4C81] px-1.5 py-0.5 text-[10px] font-bold text-white">
            {gradeLabel}
          </span>
        </span>

        {!collapsed && (
          <>
            <span className="flex shrink-0 items-center gap-1 text-amber-700">
              <Coins className="h-3.5 w-3.5" />
              {coins === null ? '—' : coins.toLocaleString()} เหรียญ
            </span>
            <span className="flex shrink-0 items-center gap-1 text-violet-700">
              <Sparkles className="h-3.5 w-3.5" />
              {xp === null ? '—' : xp.toLocaleString()} XP
            </span>
            <span className="flex shrink-0 items-center gap-1 text-orange-700">
              <Flame className="h-3.5 w-3.5" />
              Streak {streakDays} วัน
            </span>
            <span
              className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                pretestPassedToday
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {pretestPassedToday ? 'Daily Pretest ผ่านแล้ววันนี้' : 'Daily Pretest ยังไม่ผ่านวันนี้'}
            </span>
            {funLabs.map((lab) => (
              <span key={lab.label} className="shrink-0 text-slate-600">
                {lab.label}{' '}
                <span className="font-semibold text-slate-900">
                  {lab.passedUnits}/{lab.totalUnits}
                </span>
                {lab.bonusTotal > 0 && (
                  <span className="text-slate-500">
                    {' '}
                    +โบนัส {lab.bonusPassed}/{lab.bonusTotal}
                  </span>
                )}
              </span>
            ))}
          </>
        )}

        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'ขยายแถบนักเรียน' : 'ย่อแถบนักเรียน'}
          className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-white hover:text-slate-800"
        >
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
