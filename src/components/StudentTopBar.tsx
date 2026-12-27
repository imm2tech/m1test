import React, { useEffect, useRef, useState } from 'react';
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
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [durationSec, setDurationSec] = useState(18);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReducedMotion(mq.matches);
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return;
    const measure = () => {
      const contentWidth = track.scrollWidth;
      const viewWidth = viewport.clientWidth;
      const isOver = !collapsed && contentWidth > viewWidth + 4;
      setOverflowing(isOver);
      if (isOver) setDurationSec(Math.max(10, Math.round(contentWidth / 45)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(viewport);
    ro.observe(track);
    return () => ro.disconnect();
  }, [collapsed, coins, xp, streakDays, pretestPassedToday, funLabs, displayName, gradeLabel]);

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

  const items = (
    <>
      <span className="flex shrink-0 items-center gap-1.5 font-semibold text-slate-900">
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
    </>
  );

  const marquee = overflowing && !reducedMotion;

  return (
    <div className="sticky top-14 z-20 border-b border-slate-200 bg-sky-50/95 backdrop-blur-xs print:hidden">
      <style>{`@keyframes smart-m1-topbar-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } }`}</style>
      <div className="flex min-h-[34px] items-center gap-1 py-1 pr-2 pl-4 text-xs whitespace-nowrap sm:pl-6">
        <div
          ref={viewportRef}
          className={`min-w-0 flex-1 ${marquee ? 'overflow-hidden' : 'overflow-x-auto'}`}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onTouchStart={() => setPaused(true)}
          onTouchEnd={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          aria-label="ข้อมูลนักเรียนและความคืบหน้า"
        >
          <div
            className="flex w-max items-center"
            style={
              marquee
                ? {
                    animation: `smart-m1-topbar-marquee ${durationSec}s linear infinite`,
                    animationPlayState: paused ? 'paused' : 'running',
                  }
                : undefined
            }
          >
            <div ref={trackRef} className="flex items-center gap-3 pr-8">
              {items}
            </div>
            {marquee && (
              <div aria-hidden="true" className="flex items-center gap-3 pr-8">
                {items}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? 'ขยายแถบนักเรียน' : 'ย่อแถบนักเรียน'}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-sky-50 text-slate-500 hover:bg-white hover:text-slate-800"
        >
          {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
