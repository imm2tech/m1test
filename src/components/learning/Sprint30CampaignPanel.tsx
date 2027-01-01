import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Flag,
  Loader2,
  Play,
  RotateCcw,
  Scissors,
  ShieldAlert,
  Star,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { QuestionIllustration } from '../QuestionIllustration';
import { ThaiAudioBar } from '../ThaiAudioBar';
import {
  SPRINT_30_DAYS,
  SPRINT_30_WEEK_TITLES,
  computeSprint30BossDamage,
  computeSprint30Stars,
  computeSprint30TrackSummary,
  detectTrapKeywords,
  getSprint30Rank,
  mergeSprint30Record,
  normalizeSprint30Records,
} from '../../lib/sprint30Plan';
import type { Sprint30DayRecord, Sprint30DaySpec } from '../../lib/sprint30Plan';
import {
  checkDrawSessionAnswer,
  drawSprint30Questions,
  fetchSprint30Records,
  saveSprint30DayRecord,
  useDrawSessionLifeline,
} from '../../lib/learningSuiteClient';
import type { Sprint30DrawnQuestion } from '../../lib/learningSuiteClient';
import type { UserLearningSuiteProgress } from '../../lib/learningSuiteTypes';
import {
  isGameSoundEnabled,
  playBossHit,
  playCorrectChime,
  playPowerUpSound,
  playTickUrgent,
  playVictoryFanfare,
  playWrongBuzz,
  setGameSoundEnabled,
} from '../../lib/gameSoundFx';

interface Sprint30CampaignPanelProps {
  userId: string;
  initialRecords?: Record<string, Sprint30DayRecord>;
  progress?: UserLearningSuiteProgress;
  onProgressChange?: (next: UserLearningSuiteProgress) => void;
}

type DayFilterKey = 'all' | 'onet' | 'm1' | 'boss';

const THAI_CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง'];

function storageKeyFor(userId: string): string {
  return `m1_sprint30_records_${userId || 'guest'}`;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function loadLocalRecords(userId: string): Record<string, Sprint30DayRecord> {
  try {
    const raw = window.localStorage.getItem(storageKeyFor(userId));
    if (!raw) return {};
    return normalizeSprint30Records(JSON.parse(raw));
  } catch {
    return {};
  }
}

function saveLocalRecords(userId: string, records: Record<string, Sprint30DayRecord>): void {
  try {
    window.localStorage.setItem(storageKeyFor(userId), JSON.stringify(records));
  } catch {
    // ignore quota errors
  }
}

export const Sprint30CampaignPanel: React.FC<Sprint30CampaignPanelProps> = ({
  userId,
  initialRecords,
  progress,
  onProgressChange,
}) => {
  const [records, setRecords] = useState<Record<string, Sprint30DayRecord>>(() => ({
    ...loadLocalRecords(userId),
    ...(initialRecords ?? {}),
  }));
  const [dayFilter, setDayFilter] = useState<DayFilterKey>('all');
  const [soundOn, setSoundOn] = useState<boolean>(() => isGameSoundEnabled());

  const [activeDay, setActiveDay] = useState<Sprint30DaySpec | null>(null);
  const [questions, setQuestions] = useState<Sprint30DrawnQuestion[]>([]);
  const [loadingDraw, setLoadingDraw] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [poolInfo, setPoolInfo] = useState<{ poolTotal: number; unseenRemaining: number } | null>(null);
  const [drawSessionId, setDrawSessionId] = useState<string | null>(null);
  const [revealedByIdx, setRevealedByIdx] = useState<
    Record<number, { correctIndex: number; explanation: string; isCorrect: boolean }>
  >({});
  const [checkingIdx, setCheckingIdx] = useState<number | null>(null);
  const [lifelinePending, setLifelinePending] = useState(false);

  // Active game state
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [flaggedIndices, setFlaggedIndices] = useState<number[]>([]);
  const [spottedTrapIndices, setSpottedTrapIndices] = useState<number[]>([]);
  const [eliminatedByQ, setEliminatedByQ] = useState<Record<number, number[]>>({});
  const [fiftyUsed, setFiftyUsed] = useState(false);
  const [timeBoostUsed, setTimeBoostUsed] = useState(false);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [bossHp, setBossHp] = useState(100);
  const [callout, setCallout] = useState<{ tone: 'good' | 'bad' | 'info'; text: string } | null>(null);

  const [timeLeftSec, setTimeLeftSec] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [frozenQuestionSecByIdx, setFrozenQuestionSecByIdx] = useState<Record<number, number>>({});
  const questionStartElapsedRef = useRef(0);
  const [finished, setFinished] = useState(false);
  const [savingResult, setSavingResult] = useState(false);
  const [lastEarnedStars, setLastEarnedStars] = useState(0);
  const [lastScore, setLastScore] = useState(0);

  const submittedRef = useRef(false);
  const drawSessionIdRef = useRef<string | null>(null);
  const revealedRef = useRef<Record<number, { correctIndex: number; explanation: string; isCorrect: boolean }>>({});
  const answersRef = useRef<Record<number, number>>({});
  const spottedRef = useRef<number[]>([]);
  const elapsedRef = useRef(0);
  const calloutTimerRef = useRef<number | null>(null);

  drawSessionIdRef.current = drawSessionId;
  revealedRef.current = revealedByIdx;
  answersRef.current = answers;
  spottedRef.current = spottedTrapIndices;
  elapsedRef.current = elapsedSec;

  const showCallout = (tone: 'good' | 'bad' | 'info', text: string) => {
    setCallout({ tone, text });
    if (calloutTimerRef.current) window.clearTimeout(calloutTimerRef.current);
    calloutTimerRef.current = window.setTimeout(() => {
      setCallout(null);
    }, 2200);
  };

  useEffect(() => {
    return () => {
      if (calloutTimerRef.current) window.clearTimeout(calloutTimerRef.current);
    };
  }, []);

  // Sync latest server records on mount
  useEffect(() => {
    let active = true;
    void fetchSprint30Records()
      .then((res) => {
        if (!active || !res?.records) return;
        const merged = { ...loadLocalRecords(userId), ...res.records };
        setRecords(merged);
        saveLocalRecords(userId, merged);
      })
      .catch(() => {
        // Fallback to initial/local records offline
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const trackSummary = useMemo(() => computeSprint30TrackSummary(records), [records]);
  const rankInfo = useMemo(() => getSprint30Rank(trackSummary.totalStars), [trackSummary.totalStars]);
  const completedDays = trackSummary.m1Cleared + trackSummary.onetCleared + trackSummary.bossCleared;
  const totalStars = trackSummary.totalStars;

  const nextRecommendedDay = useMemo(() => {
    return SPRINT_30_DAYS.find((d) => (records[String(d.day)]?.stars ?? 0) === 0) ?? SPRINT_30_DAYS[29];
  }, [records]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setGameSoundEnabled(next);
  };

  const finishRun = async (finalAnswers: Record<number, number>, finalElapsed: number, finalTraps: number[]) => {
    if (!activeDay || submittedRef.current) return;
    submittedRef.current = true;
    const total = questions.length;
    // Local estimate from server-checked answers; the save response carries
    // the authoritative score computed from recorded first answers.
    const score = questions.reduce(
      (acc, _q, idx) => acc + (revealedRef.current[idx]?.isCorrect ? 1 : 0),
      0
    );
    const stars = computeSprint30Stars(score, total);
    setLastScore(score);
    setLastEarnedStars(stars);
    setFinished(true);
    if (stars >= 1) playVictoryFanfare();
    else playWrongBuzz();

    const nowIso = new Date().toISOString();
    const localMerged = mergeSprint30Record(
      records[String(activeDay.day)],
      activeDay.day,
      score,
      total,
      finalElapsed,
      finalTraps.length,
      nowIso
    );
    const nextLocalMap = { ...records, [String(activeDay.day)]: localMerged };
    setRecords(nextLocalMap);
    saveLocalRecords(userId, nextLocalMap);

    setSavingResult(true);
    try {
      if (!drawSessionIdRef.current) throw new Error('missing draw session');
      const res = await saveSprint30DayRecord({
        day: activeDay.day,
        drawSessionId: drawSessionIdRef.current,
        elapsedSec: Math.max(1, finalElapsed),
        trapsSpotted: finalTraps.length,
      });
      if (typeof res.score === 'number' && typeof res.total === 'number' && res.total > 0) {
        setLastScore(res.score);
        setLastEarnedStars(computeSprint30Stars(res.score, res.total));
      }
      if (res?.records) {
        setRecords(res.records);
        saveLocalRecords(userId, res.records);
        if (progress && onProgressChange) {
          onProgressChange({
            ...progress,
            sprint30Records: res.records,
          });
        }
      }
    } catch {
      if (progress && onProgressChange) {
        onProgressChange({
          ...progress,
          sprint30Records: nextLocalMap,
        });
      }
    } finally {
      setSavingResult(false);
    }
  };

  // Live exam-pacing countdown timer (uses refs to avoid stale closures)
  useEffect(() => {
    if (!activeDay || finished || loadingDraw || questions.length === 0) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      setTimeLeftSec((prev) => {
        if (prev <= 11 && prev > 1) {
          playTickUrgent();
        }
        if (prev <= 1) {
          window.clearInterval(timer);
          void finishRun(answersRef.current, elapsedRef.current + 1, spottedRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDay, finished, loadingDraw, questions.length]);

  const startDay = async (spec: Sprint30DaySpec) => {
    setActiveDay(spec);
    setLoadingDraw(true);
    setDrawError(null);
    setFinished(false);
    setCurrentIdx(0);
    setAnswers({});
    setFlaggedIndices([]);
    setSpottedTrapIndices([]);
    setEliminatedByQ({});
    setFiftyUsed(false);
    setTimeBoostUsed(false);
    setCombo(0);
    setMaxCombo(0);
    setBossHp(100);
    setCallout(null);
    setElapsedSec(0);
    setFrozenQuestionSecByIdx({});
    questionStartElapsedRef.current = 0;
    setTimeLeftSec(spec.timeLimitSec);
    setDrawSessionId(null);
    setRevealedByIdx({});
    setCheckingIdx(null);
    setLifelinePending(false);
    submittedRef.current = false;
    try {
      const res = await drawSprint30Questions(spec.day);
      if (!res.questions || res.questions.length === 0 || !res.drawSessionId) {
        throw new Error('ยังไม่พบข้อสอบในชุดวันนี้ กรุณาลองใหม่อีกครั้ง');
      }
      setDrawSessionId(res.drawSessionId);
      setQuestions(res.questions);
      setPoolInfo({ poolTotal: res.poolTotal, unseenRemaining: res.unseenRemaining });
      playPowerUpSound();
    } catch (err) {
      setDrawError(err instanceof Error ? err.message : 'ดึงชุดข้อสอบวันนี้ไม่สำเร็จ');
      setQuestions([]);
    } finally {
      setLoadingDraw(false);
    }
  };

  const exitToMap = () => {
    setActiveDay(null);
    setQuestions([]);
    setDrawSessionId(null);
    setRevealedByIdx({});
    setCheckingIdx(null);
    setDrawError(null);
    setFinished(false);
    setCallout(null);
    submittedRef.current = false;
  };

  const handleSelectChoice = async (choiceIdx: number) => {
    if (answers[currentIdx] !== undefined || checkingIdx !== null || finished || !drawSessionId) return;
    const eliminated = eliminatedByQ[currentIdx] ?? [];
    if (eliminated.includes(choiceIdx)) return;

    const q = questions[currentIdx];
    const idxAtPick = currentIdx;
    setFrozenQuestionSecByIdx((prev) => ({
      ...prev,
      [idxAtPick]: Math.max(0, elapsedRef.current - questionStartElapsedRef.current),
    }));
    setAnswers((prev) => ({ ...prev, [idxAtPick]: choiceIdx }));
    setFlaggedIndices((prev) => prev.filter((i) => i !== idxAtPick));
    setCheckingIdx(idxAtPick);

    let isRight: boolean;
    try {
      const res = await checkDrawSessionAnswer(drawSessionId, {
        questionId: q.id,
        selectedIndex: choiceIdx,
      });
      isRight = res.isCorrect;
      setAnswers((prev) => ({ ...prev, [idxAtPick]: res.selectedIndex }));
      setRevealedByIdx((prev) => ({
        ...prev,
        [idxAtPick]: {
          correctIndex: res.correctIndex,
          explanation: res.explanation || '',
          isCorrect: res.isCorrect,
        },
      }));
    } catch (err) {
      setAnswers((prev) => {
        const next = { ...prev };
        delete next[idxAtPick];
        return next;
      });
      showCallout(
        'bad',
        err instanceof Error
          ? `ตรวจคำตอบไม่สำเร็จ: ${err.message} ลองแตะตัวเลือกอีกครั้งได้เลย`
          : 'ตรวจคำตอบไม่สำเร็จ ลองแตะตัวเลือกอีกครั้งได้เลย'
      );
      return;
    } finally {
      setCheckingIdx(null);
    }

    const spottedHere = spottedTrapIndices.includes(idxAtPick);
    const trapWords = q.trapKeywords && q.trapKeywords.length > 0 ? q.trapKeywords : detectTrapKeywords(q.question);

    if (isRight) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setMaxCombo((prev) => Math.max(prev, nextCombo));
      playCorrectChime(nextCombo);
      if (activeDay?.isBoss) {
        const dmg = computeSprint30BossDamage(true, nextCombo, spottedHere, questions.length);
        setBossHp((prev) => Math.max(0, prev - dmg));
        playBossHit(nextCombo >= 3 || spottedHere);
        showCallout(
          'good',
          spottedHere
            ? `คริติคอลจับจุดลวง! -${dmg} HP (Combo x${nextCombo})`
            : nextCombo >= 2
              ? `คอมโบ x${nextCombo}! โจมตีบอส -${dmg} HP`
              : `ตอบถูก! โจมตีบอส -${dmg} HP`
        );
      } else {
        showCallout(
          'good',
          spottedHere
            ? `เยี่ยมมาก! จับจุดลวงได้แถมตอบถูก (Combo x${nextCombo})`
            : nextCombo >= 2
              ? `แม่นยำต่อเนื่อง! Combo x${nextCombo}`
              : 'ตอบถูกต้อง!'
        );
      }
    } else {
      setCombo(0);
      playWrongBuzz();
      showCallout(
        'bad',
        trapWords.length > 0
          ? `ระวังจุดลวง "${trapWords[0]}" — อ่านเฉลยด้านล่างก่อนลุยต่อนะ`
          : 'พลาดไปนิดเดียว อ่านเฉลยด้านล่างไว้เก็บคะแนนจริง!'
      );
    }
  };

  const handleUseFiftyFifty = async () => {
    if (fiftyUsed || lifelinePending || answers[currentIdx] !== undefined || finished || !drawSessionId) return;
    const q = questions[currentIdx];
    if (!q || !Array.isArray(q.choices) || q.choices.length < 4) return;
    const idxAtUse = currentIdx;
    setLifelinePending(true);
    try {
      const res = await useDrawSessionLifeline(drawSessionId, q.id);
      setEliminatedByQ((prev) => ({ ...prev, [idxAtUse]: res.eliminatedIndices }));
      setFiftyUsed(true);
      playPowerUpSound();
      showCallout('info', 'ใช้ตัวช่วย 50/50 ตัดตัวเลือกหลอกออก 2 ข้อแล้ว!');
    } catch (err) {
      showCallout(
        'bad',
        err instanceof Error
          ? `ใช้ตัวช่วย 50/50 ไม่สำเร็จ: ${err.message}`
          : 'ใช้ตัวช่วย 50/50 ไม่สำเร็จ ลองอีกครั้งได้เลย'
      );
    } finally {
      setLifelinePending(false);
    }
  };

  const handleUseTimeBoost = () => {
    if (timeBoostUsed || finished) return;
    setTimeLeftSec((prev) => prev + 45);
    setTimeBoostUsed(true);
    playPowerUpSound();
    showCallout('info', 'ต่อเวลา +45 วินาทีเรียบร้อย!');
  };

  const toggleFlagSkip = () => {
    setFlaggedIndices((prev) => {
      if (prev.includes(currentIdx)) return prev.filter((i) => i !== currentIdx);
      return [...prev, currentIdx];
    });
    const nextUnanswered = questions.findIndex((_, i) => i > currentIdx && answers[i] === undefined);
    if (nextUnanswered >= 0) {
      setCurrentIdx(nextUnanswered);
    } else {
      const earlierUnanswered = questions.findIndex((_, i) => i !== currentIdx && answers[i] === undefined);
      if (earlierUnanswered >= 0) setCurrentIdx(earlierUnanswered);
    }
  };

  const handleSpotTrap = () => {
    if (!spottedTrapIndices.includes(currentIdx)) {
      setSpottedTrapIndices((prev) => [...prev, currentIdx]);
      playPowerUpSound();
      showCallout('info', 'เช็กจุดลวงสำเร็จ! ตอบถูกข้อนี้ได้โบนัสดาเมจ');
    }
  };

  // Per-question clock: starts when an unanswered question is shown and
  // freezes the moment its result/explanation is revealed. The whole-set
  // countdown is exam pacing and keeps running, labelled as such.
  useEffect(() => {
    if (activeDay && !finished && answers[currentIdx] === undefined) {
      questionStartElapsedRef.current = elapsedRef.current;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDay, finished, currentIdx]);

  // Keyboard shortcuts during active play (1-4 to answer, Enter to advance)
  useEffect(() => {
    if (!activeDay || finished || loadingDraw || questions.length === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (answers[currentIdx] === undefined && ['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < (questions[currentIdx]?.choices?.length ?? 0)) {
          void handleSelectChoice(idx);
        }
      } else if (e.key === 'Enter' && answers[currentIdx] !== undefined) {
        if (Object.keys(answers).length === questions.length) {
          void finishRun(answers, elapsedSec, spottedTrapIndices);
        } else if (currentIdx < questions.length - 1) {
          setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
        } else {
          const firstUn = questions.findIndex((_, i) => answers[i] === undefined);
          if (firstUn >= 0) setCurrentIdx(firstUn);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDay, finished, loadingDraw, questions, currentIdx, answers, elapsedSec, spottedTrapIndices, combo]);

  const modeBadgeClass = (mode: Sprint30DaySpec['mode']) => {
    if (mode === 'onet') return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (mode === 'mixed_boss') return 'bg-amber-50 text-amber-800 border-amber-300';
    return 'bg-sky-50 text-[#0F4C81] border-sky-200';
  };

  const modeLabel = (mode: Sprint30DaySpec['mode']) => {
    if (mode === 'onet') return 'O-NET ป.6';
    if (mode === 'mixed_boss') return 'ด่านบอส';
    return 'สอบเข้า ม.1';
  };

  // --- ACTIVE GAME VIEW ---
  if (activeDay) {
    if (loadingDraw) {
      return (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#0F4C81]" />
          <p className="mt-3 text-sm font-semibold text-slate-800">
            กำลังจัดชุดข้อสอบใหม่ไม่ซ้ำสำหรับ {activeDay.titleTh}...
          </p>
        </div>
      );
    }

    if (drawError || questions.length === 0) {
      return (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-6 text-center">
          <AlertTriangle className="mx-auto h-7 w-7 text-rose-600" />
          <p className="mt-2 text-sm font-semibold text-rose-900">
            {drawError || 'ไม่พบข้อสอบในวันนี้'}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={exitToMap}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              กลับหน้ากระดาน 30 วัน
            </button>
            <button
              type="button"
              onClick={() => void startDay(activeDay)}
              className="rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3B66]"
            >
              ลองดึงใหม่อีกครั้ง
            </button>
          </div>
        </div>
      );
    }

    if (finished) {
      const nextDay = SPRINT_30_DAYS[activeDay.day] ?? null;
      const accuracyPct = Math.round((lastScore / Math.max(1, questions.length)) * 100);
      const missedItems = questions
        .map((item, idx) => ({ item, idx, chosen: answers[idx], revealed: revealedByIdx[idx] }))
        .filter(({ chosen, revealed }) => chosen === undefined || (revealed && !revealed.isCorrect));

      return (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-bold ${modeBadgeClass(activeDay.mode)}`}>
                  {modeLabel(activeDay.mode)}
                </span>
                <h2 className="mt-1.5 text-xl font-bold text-slate-900">
                  สรุปผล {activeDay.titleTh}
                </h2>
              </div>
              <div className="flex items-center gap-1">
                {[1, 2, 3].map((n) => (
                  <Star
                    key={n}
                    className={`h-7 w-7 ${
                      n <= lastEarnedStars
                        ? 'fill-amber-400 text-amber-500'
                        : 'fill-slate-100 text-slate-300'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 font-mono tabular-nums">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="font-sans text-[11px] text-slate-500">คะแนนที่ได้</div>
                <div className="mt-0.5 text-lg font-bold text-[#0F4C81]">
                  {lastScore}/{questions.length}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="font-sans text-[11px] text-slate-500">ความแม่นยำ</div>
                <div className={`mt-0.5 text-lg font-bold ${accuracyPct >= 65 ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {accuracyPct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="font-sans text-[11px] text-slate-500">เวลาที่ใช้</div>
                <div className="mt-0.5 text-lg font-bold text-slate-900">
                  {formatSec(elapsedSec)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="font-sans text-[11px] text-slate-500">คอมโบสูงสุด</div>
                <div className="mt-0.5 text-lg font-bold text-orange-600">
                  x{maxCombo}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="font-sans text-[11px] text-slate-500">จับจุดลวงได้</div>
                <div className="mt-0.5 text-lg font-bold text-amber-700">
                  {spottedTrapIndices.length} ข้อ
                </div>
              </div>
            </div>

            {activeDay.isBoss && (
              <div className={`rounded-lg border px-3.5 py-2.5 text-xs font-bold ${bossHp <= 20 ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                {bossHp === 0
                  ? 'โค่นบอสประจำสัปดาห์สำเร็จ! ดาเมจครบ 100%'
                  : `ลดพลังบอสได้ ${100 - bossHp}% (HP คงเหลือ ${bossHp}%)`}
              </div>
            )}

            <p className="text-xs text-slate-600">
              {savingResult
                ? 'กำลังบันทึกผลขึ้นเซิร์ฟเวอร์...'
                : lastEarnedStars >= 3
                  ? 'ยอดเยี่ยมมาก! พร้อมเก็บคะแนนเต็มทั้ง ม.1 และ O-NET ป.6 เลย'
                  : lastEarnedStars >= 1
                    ? 'ผ่านด่านเรียบร้อย! หากอยากได้ครบ 3 ดาว ลองเล่นซ้ำด้วยชุดข้อสอบใหม่ได้ทุกเมื่อ'
                    : 'ยังได้ไม่ถึงเกณฑ์ผ่าน (40%) ลองทบทวนข้อที่พลาดด้านล่างแล้วกดลุยอีกรอบได้เลยครับ'}
            </p>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={exitToMap}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" />
                กลับกระดาน 30 วัน
              </button>
              <button
                type="button"
                onClick={() => void startDay(activeDay)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#0F4C81] bg-sky-50 px-4 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-100"
              >
                <RotateCcw className="h-4 w-4" />
                เล่นซ้ำ (ข้อสอบชุดใหม่)
              </button>
              {nextDay && (
                <button
                  type="button"
                  onClick={() => void startDay(nextDay)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3B66]"
                >
                  ลุยวันที่ {nextDay.day} ต่อ
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {missedItems.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                ทบทวนข้อที่พลาด ({missedItems.length} ข้อ) — อ่านจบจำแม่นไม่พลาดซ้ำ
              </h3>
              <div className="space-y-3">
                {missedItems.map(({ item, idx, chosen, revealed }) => {
                  const traps = item.trapKeywords?.length ? item.trapKeywords : detectTrapKeywords(item.question);
                  return (
                    <div key={item.id || idx} className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 font-bold text-slate-900">
                        <span>ข้อ {idx + 1}</span>
                        {traps.length > 0 && (
                          <span className="rounded border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-900">
                            คำลวง: {traps.join(' · ')}
                          </span>
                        )}
                      </div>
                      <p className="text-slate-800 whitespace-pre-line">{item.question}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px]">
                        <span className="text-rose-700 font-semibold">
                          ที่คุณเลือก: {chosen != null ? `${THAI_CHOICE_LABELS[chosen] ?? chosen + 1}. ${item.choices[chosen] ?? ''}` : 'ไม่ได้ตอบ'}
                        </span>
                        <span className="text-emerald-700 font-bold">
                          คำตอบที่ถูก:{' '}
                          {revealed
                            ? `${THAI_CHOICE_LABELS[revealed.correctIndex] ?? revealed.correctIndex + 1}. ${item.choices[revealed.correctIndex] ?? ''}`
                            : 'ข้อนี้ไม่ได้ตอบ จึงยังไม่เปิดเฉลย'}
                        </span>
                      </div>
                      {revealed?.explanation && (
                        <p className="text-slate-600 leading-relaxed whitespace-pre-line">
                          {revealed.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      );
    }

    const q = questions[currentIdx];
    const selectedChoice = answers[currentIdx];
    const answered = selectedChoice !== undefined;
    const revealed = revealedByIdx[currentIdx];
    const isCorrect = Boolean(revealed?.isCorrect);
    const eliminated = eliminatedByQ[currentIdx] ?? [];
    const trapWords = q.trapKeywords && q.trapKeywords.length > 0 ? q.trapKeywords : detectTrapKeywords(q.question);
    const hasTrap = trapWords.length > 0;
    const trapAlreadySpotted = spottedTrapIndices.includes(currentIdx);
    const answeredCount = Object.keys(answers).length;
    const timerTone =
      timeLeftSec <= 30
        ? 'border-rose-300 bg-rose-50 text-rose-700'
        : timeLeftSec <= 90
          ? 'border-amber-300 bg-amber-50 text-amber-800'
          : 'border-slate-200 bg-slate-50 text-slate-900';

    return (
      <div className="space-y-4">
        {/* Top Run Header */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={exitToMap}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                กระดาน
              </button>
              <div>
                <div className="text-sm font-bold text-slate-900">{activeDay.titleTh}</div>
                <div className="text-[11px] text-slate-500">
                  ตอบแล้ว {answeredCount}/{questions.length} ข้อ
                  {poolInfo ? ` · เหลือข้อใหม่ ${poolInfo.unseenRemaining} ข้อ` : ''}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {combo >= 2 && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-bold text-orange-700 tabular-nums">
                  <Flame className="h-3.5 w-3.5 fill-orange-500 text-orange-600" />
                  Combo x{combo}
                </span>
              )}
              <button
                type="button"
                onClick={toggleSound}
                title={soundOn ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-mono text-xs font-semibold tabular-nums text-slate-700">
                {answered
                  ? `เวลาข้อนี้หยุดแล้ว ${formatSec(frozenQuestionSecByIdx[currentIdx] ?? Math.max(0, elapsedSec - questionStartElapsedRef.current))}`
                  : `ใช้ไปข้อนี้ ${formatSec(Math.max(0, elapsedSec - questionStartElapsedRef.current))}`}
              </div>
              <div className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${timerTone}`} title="เวลาสอบรวมยังเดินระหว่างอ่านเฉลย">
                <Clock className="h-4 w-4" />
                <span className="font-sans text-[11px] font-semibold">
                  {answered ? 'เวลาสอบรวมยังเดินระหว่างอ่านเฉลย' : 'เวลาสอบรวมเหลือ'}
                </span>
                {formatSec(timeLeftSec)}
              </div>
            </div>
          </div>

          {/* Boss HP Bar on Boss Days */}
          {activeDay.isBoss && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-900">
                <span className="inline-flex items-center gap-1">
                  <Crown className="h-3.5 w-3.5 text-amber-600" />
                  พลังบอส {activeDay.shortLabelTh}
                </span>
                <span className="font-mono tabular-nums">HP {bossHp}%</span>
              </div>
              <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-amber-200/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-rose-500 via-amber-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${bossHp}%` }}
                />
              </div>
            </div>
          )}

          {/* Lifelines + Question Jump Strip */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {questions.map((_, idx) => {
                const ans = answers[idx];
                const isCurr = idx === currentIdx;
                const isFlag = flaggedIndices.includes(idx);
                let cls = 'border-slate-200 bg-slate-50 text-slate-600';
                if (ans !== undefined && revealedByIdx[idx]) {
                  cls = revealedByIdx[idx].isCorrect
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-rose-300 bg-rose-50 text-rose-800';
                } else if (ans !== undefined) {
                  cls = 'border-sky-300 bg-sky-50 text-sky-800';
                } else if (isFlag) {
                  cls = 'border-amber-400 bg-amber-50 text-amber-800';
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`flex h-8 w-8 items-center justify-center rounded-md border text-xs font-bold tabular-nums ${cls} ${
                      isCurr ? 'ring-2 ring-[#0F4C81] ring-offset-1' : ''
                    }`}
                  >
                    {isFlag && ans === undefined ? '⚑' : idx + 1}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={fiftyUsed || answered || lifelinePending}
                onClick={() => void handleUseFiftyFifty()}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-[#0F4C81] hover:bg-sky-100 disabled:opacity-40"
              >
                <Scissors className="h-3.5 w-3.5" />
                {fiftyUsed ? 'ใช้ 50/50 แล้ว' : lifelinePending ? 'กำลังตัดช้อยส์...' : '50/50 ตัดช้อยส์'}
              </button>
              <button
                type="button"
                disabled={timeBoostUsed}
                onClick={handleUseTimeBoost}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
              >
                <Timer className="h-3.5 w-3.5" />
                {timeBoostUsed ? 'ต่อเวลาแล้ว' : '+45 วิ'}
              </button>
            </div>
          </div>
        </div>

        {/* Live Feedback Callout */}
        {callout && (
          <div
            className={`rounded-lg border px-3.5 py-2 text-xs font-bold ${
              callout.tone === 'good'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : callout.tone === 'bad'
                  ? 'border-rose-300 bg-rose-50 text-rose-900'
                  : 'border-sky-300 bg-sky-50 text-[#0F4C81]'
            }`}
          >
            {callout.text}
          </div>
        )}

        {/* Question Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                ข้อ {currentIdx + 1}/{questions.length}
              </span>
              <span className={`rounded border px-2 py-0.5 text-[11px] font-bold ${q.sourceTag === 'O-NET ป.6' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-sky-200 bg-sky-50 text-[#0F4C81]'}`}>
                {q.sourceTag || modeLabel(activeDay.mode)}
              </span>
              {q.topic && (
                <span className="text-[11px] font-medium text-slate-500">{q.topic}</span>
              )}
            </div>

            {!answered && (
              <button
                type="button"
                onClick={toggleFlagSkip}
                className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                  flaggedIndices.includes(currentIdx)
                    ? 'border-amber-400 bg-amber-100 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Flag className="h-3.5 w-3.5" />
                {flaggedIndices.includes(currentIdx) ? 'ปักธงไว้แล้ว' : 'ปักธงข้ามก่อน'}
              </button>
            )}
          </div>

          {/* Trap-Spotter Banner (anti-carelessness coach) */}
          {hasTrap && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  ระวังคำสำคัญ/จุดลวงในโจทย์: <strong>{trapWords.join(' · ')}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={handleSpotTrap}
                disabled={trapAlreadySpotted}
                className={`rounded px-2.5 py-1 text-[11px] font-bold ${
                  trapAlreadySpotted
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-600 text-white hover:bg-amber-700'
                }`}
              >
                {trapAlreadySpotted ? 'เช็กจุดลวงแล้ว ✓' : 'กดยืนยันว่าอ่านครบแล้ว'}
              </button>
            </div>
          )}

          {q.illustration_type && q.illustration_type !== 'none' && q.illustration_data && (
            <QuestionIllustration
              type={q.illustration_type}
              data={q.illustration_data}
              compact
            />
          )}

          <div className="text-base font-semibold leading-relaxed text-slate-900 whitespace-pre-line">
            {q.question}
          </div>

          {q.subject !== 'english' && (
            <ThaiAudioBar
              text={`${q.question}. ${q.choices.map((c, i) => `ข้อ ${THAI_CHOICE_LABELS[i]} ${c}`).join('. ')}`}
              label="อ่านโจทย์และตัวเลือก"
              compact
            />
          )}

          {/* Choices */}
          <div className="space-y-2.5">
            {q.choices.map((choice, cIdx) => {
              const isSelected = selectedChoice === cIdx;
              const isRight = revealed !== undefined && cIdx === revealed.correctIndex;
              const isCut = eliminated.includes(cIdx);
              let cls = 'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50/40';
              if (isCut && !answered) {
                cls = 'border-slate-100 bg-slate-50 text-slate-300 line-through';
              } else if (answered) {
                if (isRight) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
                else if (isSelected) cls = 'border-rose-400 bg-rose-50 text-rose-900';
                else cls = 'border-slate-200 bg-slate-50 text-slate-500';
              }
              return (
                <button
                  key={cIdx}
                  type="button"
                  disabled={answered || isCut || checkingIdx !== null}
                  onClick={() => void handleSelectChoice(cIdx)}
                  className={`flex w-full min-h-[46px] items-center gap-3 rounded-lg border px-3.5 py-2.5 text-left text-sm transition-colors ${cls}`}
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-current/25 bg-white/80 text-xs font-bold">
                    {THAI_CHOICE_LABELS[cIdx]}
                  </span>
                  <span className="flex-1">{choice}</span>
                  {answered && isRight && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
                  {answered && isSelected && !isRight && <XCircle className="h-4 w-4 shrink-0 text-rose-600" />}
                </button>
              );
            })}
          </div>

          {checkingIdx === currentIdx && (
            <div className="text-center text-xs font-semibold text-slate-500">
              กำลังตรวจคำตอบกับเซิร์ฟเวอร์...
            </div>
          )}

          {/* Instant Explanation (revealed by the server after answering) */}
          {answered && revealed && (
            <div className={`rounded-lg border p-3.5 text-xs leading-relaxed ${isCorrect ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
              <div className="font-bold">
                {isCorrect
                  ? 'ตอบถูกต้อง!'
                  : `ข้อที่ถูกต้องคือข้อ ${THAI_CHOICE_LABELS[revealed.correctIndex] ?? String(revealed.correctIndex + 1)}`}
              </div>
              {revealed.explanation && (
                <p className="mt-1 whitespace-pre-line">{revealed.explanation}</p>
              )}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                ข้อก่อนหน้า
              </button>
              <span className="hidden text-[11px] text-slate-400 sm:inline">
                คีย์ลัด: 1–4 ตอบ · Enter ข้อถัดไป
              </span>
            </div>

            <div className="flex items-center gap-2">
              {answeredCount === questions.length ? (
                <button
                  type="button"
                  onClick={() => void finishRun(answers, elapsedSec, spottedTrapIndices)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Trophy className="h-4 w-4" />
                  ส่งคำตอบและดูดาว
                </button>
              ) : currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3B66]"
                >
                  ข้อถัดไป
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const firstUn = questions.findIndex((_, i) => answers[i] === undefined);
                    if (firstUn >= 0) setCurrentIdx(firstUn);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                >
                  <Flag className="h-3.5 w-3.5" />
                  กลับข้อที่ยังไม่ได้ตอบ ({questions.length - answeredCount})
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- 30-DAY CAMPAIGN MAP VIEW ---
  const weeks: Array<1 | 2 | 3 | 4 | 5> = [1, 2, 3, 4, 5];
  const progressPct = Math.round((completedDays / 30) * 100);
  const matchesFilter = (d: Sprint30DaySpec) => {
    if (dayFilter === 'all') return true;
    if (dayFilter === 'boss') return d.isBoss;
    if (dayFilter === 'onet') return !d.isBoss && d.mode === 'onet';
    return !d.isBoss && d.mode === 'm1';
  };

  return (
    <div className="space-y-4">
      {/* Campaign Summary Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800">
              <Crown className="h-3.5 w-3.5" />
              ยศปัจจุบัน: {rankInfo.titleTh}
              {rankInfo.nextStars != null ? ` (อีก ${Math.max(0, rankInfo.nextStars - totalStars)} ดาวเลื่อนขั้น)` : ' (สูงสุดแล้ว!)'}
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">
              ภารกิจ 30 วัน พิชิต ม.1 &amp; O-NET ป.6
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              วันละ 1 ด่าน (8–14 นาที) สลับข้อสอบจริง <strong>สอบเข้า ม.1</strong> และ <strong>O-NET ป.6</strong> พร้อมบอสทุกสัปดาห์ จับเวลา คอมโบ ตัวช่วย 50/50 + ต่อเวลา แจ้งเตือนคำลวง และปักธงข้ามฝึกบริหารเวลา
            </p>
          </div>
          <button
            type="button"
            onClick={() => void startDay(nextRecommendedDay)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#0B3B66]"
          >
            <Play className="h-4 w-4 fill-current" />
            ลุยวันที่ {nextRecommendedDay.day} เลย
          </button>
        </div>

        {/* Dual-Exam Split Meters */}
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4 font-mono tabular-nums">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
            <div className="font-sans text-[11px] text-slate-500">ความคืบหน้ารวม</div>
            <div className="mt-0.5 text-base font-bold text-[#0F4C81]">
              {completedDays}/30 วัน ({progressPct}%)
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div className="h-full rounded-full bg-[#0F4C81]" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2.5">
            <div className="font-sans text-[11px] text-emerald-800">สนาม O-NET ป.6</div>
            <div className="mt-0.5 text-base font-bold text-emerald-700">
              {trackSummary.onetCleared}/{trackSummary.onetTotal} วัน
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-emerald-200/70">
              <div
                className="h-full rounded-full bg-emerald-600"
                style={{ width: `${Math.round((trackSummary.onetCleared / Math.max(1, trackSummary.onetTotal)) * 100)}%` }}
              />
            </div>
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50/50 px-3 py-2.5">
            <div className="font-sans text-[11px] text-[#0F4C81]">สนามสอบเข้า ม.1</div>
            <div className="mt-0.5 text-base font-bold text-[#0F4C81]">
              {trackSummary.m1Cleared}/{trackSummary.m1Total} วัน
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-sky-200/70">
              <div
                className="h-full rounded-full bg-[#0F4C81]"
                style={{ width: `${Math.round((trackSummary.m1Cleared / Math.max(1, trackSummary.m1Total)) * 100)}%` }}
              />
            </div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/50 px-3 py-2.5">
            <div className="font-sans text-[11px] text-amber-800">ดาวสะสม &amp; บอส</div>
            <div className="mt-0.5 text-base font-bold text-amber-700">
              {totalStars}/90 ★ · บอส {trackSummary.bossCleared}/{trackSummary.bossTotal}
            </div>
            <div className="mt-1.5 font-sans text-[10px] font-semibold text-amber-800/80">
              จับจุดลวงสะสม {trackSummary.totalTrapsSpotted} ข้อ
            </div>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'ทั้งหมด (30 วัน)' },
              { key: 'onet', label: `O-NET ป.6 (${trackSummary.onetTotal})` },
              { key: 'm1', label: `สอบเข้า ม.1 (${trackSummary.m1Total})` },
              { key: 'boss', label: `ด่านบอส & จำลองใหญ่ (${trackSummary.bossTotal})` },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setDayFilter(f.key)}
              className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold transition-colors ${
                dayFilter === f.key
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* 5 Week Bands */}
      {weeks.map((week) => {
        const weekDays = SPRINT_30_DAYS.filter((d) => d.week === week && matchesFilter(d));
        if (weekDays.length === 0) return null;
        return (
          <div key={week} className="rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-bold text-slate-900">{SPRINT_30_WEEK_TITLES[week]}</h3>
            <div
              className={`mt-3 grid gap-2.5 ${
                week === 5 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7'
              }`}
            >
              {weekDays.map((d) => {
                const rec = records[String(d.day)];
                const stars = rec?.stars ?? 0;
                const isCleared = stars >= 1;
                const isRecommended = d.day === nextRecommendedDay.day;
                return (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => void startDay(d)}
                    className={`flex flex-col items-start rounded-lg border p-3 text-left transition-colors ${
                      d.isBoss
                        ? isCleared
                          ? 'border-amber-400 bg-amber-50/70'
                          : 'border-amber-300 bg-amber-50/30 hover:bg-amber-50'
                        : isCleared
                          ? 'border-emerald-300 bg-emerald-50/60 hover:bg-emerald-50'
                          : isRecommended
                            ? 'border-[#0F4C81] bg-sky-50/60 ring-1 ring-[#0F4C81]'
                            : 'border-slate-200 bg-slate-50/50 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                        วัน {d.day}
                      </span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${modeBadgeClass(d.mode)}`}>
                        {d.mode === 'onet' ? 'O-NET' : d.mode === 'mixed_boss' ? 'บอส' : 'ม.1'}
                      </span>
                    </div>
                    <div className="mt-1.5 text-xs font-bold text-slate-800">{d.shortLabelTh}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {d.questionCount} ข้อ · {Math.round(d.timeLimitSec / 60)} นาที
                    </div>
                    <div className="mt-2 flex w-full items-center justify-between">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3].map((n) => (
                          <Star
                            key={n}
                            className={`h-3.5 w-3.5 ${
                              n <= stars
                                ? 'fill-amber-400 text-amber-500'
                                : 'fill-white text-slate-300'
                            }`}
                          />
                        ))}
                      </div>
                      {rec && (
                        <span className="font-mono text-[10px] font-semibold text-slate-600 tabular-nums">
                          {rec.bestScore}/{rec.total}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
};
