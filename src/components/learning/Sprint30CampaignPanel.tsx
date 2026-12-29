import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  Star,
  Trophy,
  XCircle,
} from 'lucide-react';
import { QuestionIllustration } from '../QuestionIllustration';
import { ThaiAudioBar } from '../ThaiAudioBar';
import {
  SPRINT_30_DAYS,
  SPRINT_30_WEEK_TITLES,
  computeSprint30Stars,
  detectTrapKeywords,
  mergeSprint30Record,
  normalizeSprint30Records,
} from '../../lib/sprint30Plan';
import type { Sprint30DayRecord, Sprint30DaySpec } from '../../lib/sprint30Plan';
import {
  drawSprint30Questions,
  fetchSprint30Records,
  saveSprint30DayRecord,
} from '../../lib/learningSuiteClient';
import type { Sprint30DrawnQuestion } from '../../lib/learningSuiteClient';
import type { UserLearningSuiteProgress } from '../../lib/learningSuiteTypes';

interface Sprint30CampaignPanelProps {
  userId: string;
  initialRecords?: Record<string, Sprint30DayRecord>;
  progress: UserLearningSuiteProgress;
  onProgressChange: (next: UserLearningSuiteProgress) => void;
}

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
  const [activeDay, setActiveDay] = useState<Sprint30DaySpec | null>(null);
  const [questions, setQuestions] = useState<Sprint30DrawnQuestion[]>([]);
  const [loadingDraw, setLoadingDraw] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [poolInfo, setPoolInfo] = useState<{ poolTotal: number; unseenRemaining: number } | null>(null);

  // Active game state
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [flaggedIndices, setFlaggedIndices] = useState<number[]>([]);
  const [spottedTrapIndices, setSpottedTrapIndices] = useState<number[]>([]);
  const [timeLeftSec, setTimeLeftSec] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [finished, setFinished] = useState(false);
  const [savingResult, setSavingResult] = useState(false);
  const [lastEarnedStars, setLastEarnedStars] = useState(0);
  const [lastScore, setLastScore] = useState(0);
  const submittedRef = useRef(false);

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

  const completedDays = useMemo(
    () => SPRINT_30_DAYS.filter((d) => (records[String(d.day)]?.stars ?? 0) >= 1).length,
    [records]
  );
  const totalStars = useMemo(
    () => SPRINT_30_DAYS.reduce((sum, d) => sum + (records[String(d.day)]?.stars ?? 0), 0),
    [records]
  );
  const nextRecommendedDay = useMemo(() => {
    return SPRINT_30_DAYS.find((d) => (records[String(d.day)]?.stars ?? 0) === 0) ?? SPRINT_30_DAYS[29];
  }, [records]);

  const finishRun = async (finalAnswers: Record<number, number>, finalElapsed: number, finalTraps: number[]) => {
    if (!activeDay || submittedRef.current) return;
    submittedRef.current = true;
    const total = questions.length;
    const score = questions.reduce(
      (acc, q, idx) => acc + (finalAnswers[idx] === q.correctIndex ? 1 : 0),
      0
    );
    const stars = computeSprint30Stars(score, total);
    setLastScore(score);
    setLastEarnedStars(stars);
    setFinished(true);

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
      const res = await saveSprint30DayRecord({
        day: activeDay.day,
        score,
        total,
        elapsedSec: Math.max(1, finalElapsed),
        trapsSpotted: finalTraps.length,
      });
      if (res?.records) {
        setRecords(res.records);
        saveLocalRecords(userId, res.records);
        onProgressChange({
          ...progress,
          sprint30Records: res.records,
        });
      }
    } catch {
      onProgressChange({
        ...progress,
        sprint30Records: nextLocalMap,
      });
    } finally {
      setSavingResult(false);
    }
  };

  // Live exam-pacing countdown timer
  useEffect(() => {
    if (!activeDay || finished || loadingDraw || questions.length === 0) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      setTimeLeftSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void finishRun(answers, elapsedSec + 1, spottedTrapIndices);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDay, finished, loadingDraw, questions.length, answers, spottedTrapIndices, elapsedSec]);

  const startDay = async (spec: Sprint30DaySpec) => {
    setActiveDay(spec);
    setLoadingDraw(true);
    setDrawError(null);
    setFinished(false);
    setCurrentIdx(0);
    setAnswers({});
    setFlaggedIndices([]);
    setSpottedTrapIndices([]);
    setElapsedSec(0);
    setTimeLeftSec(spec.timeLimitSec);
    submittedRef.current = false;
    try {
      const res = await drawSprint30Questions(spec.day);
      if (!res.questions || res.questions.length === 0) {
        throw new Error('ยังไม่พบข้อสอบในชุดวันนี้ กรุณาลองใหม่อีกครั้ง');
      }
      setQuestions(res.questions);
      setPoolInfo({ poolTotal: res.poolTotal, unseenRemaining: res.unseenRemaining });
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
    setDrawError(null);
    setFinished(false);
    submittedRef.current = false;
  };

  const handleSelectChoice = (choiceIdx: number) => {
    if (answers[currentIdx] !== undefined || finished) return;
    const nextAnswers = { ...answers, [currentIdx]: choiceIdx };
    setAnswers(nextAnswers);
    // Remove flag automatically once answered
    setFlaggedIndices((prev) => prev.filter((i) => i !== currentIdx));
  };

  const toggleFlagSkip = () => {
    setFlaggedIndices((prev) => {
      if (prev.includes(currentIdx)) return prev.filter((i) => i !== currentIdx);
      return [...prev, currentIdx];
    });
    // Jump smoothly to next unanswered question to practice exam pacing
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
    }
  };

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
      return (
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono tabular-nums">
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
              <div className="font-sans text-[11px] text-slate-500">จับจุดลวงได้</div>
              <div className="mt-0.5 text-lg font-bold text-amber-700">
                {spottedTrapIndices.length} ข้อ
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-600">
            {savingResult
              ? 'กำลังบันทึกผลขึ้นเซิร์ฟเวอร์...'
              : lastEarnedStars >= 3
                ? 'ยอดเยี่ยมมาก! พร้อมเก็บคะแนนเต็มทั้ง ม.1 และ O-NET ป.6 เลย'
                : lastEarnedStars >= 1
                  ? 'ผ่านด่านเรียบร้อย! หากอยากได้ครบ 3 ดาว ลองเล่นซ้ำด้วยชุดข้อสอบใหม่ได้ทุกเมื่อ'
                  : 'ยังได้ไม่ถึงเกณฑ์ผ่าน (40%) ลองอ่านเฉลยแล้วกดลุยอีกรอบได้เลยครับ'}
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
      );
    }

    const q = questions[currentIdx];
    const selectedChoice = answers[currentIdx];
    const answered = selectedChoice !== undefined;
    const isCorrect = answered && selectedChoice === q.correctIndex;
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
                  {poolInfo ? ` · เหลือข้อใหม่ในคลัง ${poolInfo.unseenRemaining} ข้อ` : ''}
                </div>
              </div>
            </div>

            <div className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${timerTone}`}>
              <Clock className="h-4 w-4" />
              {formatSec(timeLeftSec)}
            </div>
          </div>

          {/* Question Jump Strip (shows Answered / Flagged / Current) */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {questions.map((_, idx) => {
              const ans = answers[idx];
              const isCurr = idx === currentIdx;
              const isFlag = flaggedIndices.includes(idx);
              let cls = 'border-slate-200 bg-slate-50 text-slate-600';
              if (ans !== undefined) {
                cls =
                  ans === questions[idx].correctIndex
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-rose-300 bg-rose-50 text-rose-800';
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
        </div>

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
              const isRight = cIdx === q.correctIndex;
              let cls = 'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50/40';
              if (answered) {
                if (isRight) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
                else if (isSelected) cls = 'border-rose-400 bg-rose-50 text-rose-900';
                else cls = 'border-slate-200 bg-slate-50 text-slate-500';
              }
              return (
                <button
                  key={cIdx}
                  type="button"
                  disabled={answered}
                  onClick={() => handleSelectChoice(cIdx)}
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

          {/* Instant Explanation */}
          {answered && (
            <div className={`rounded-lg border p-3.5 text-xs leading-relaxed ${isCorrect ? 'border-emerald-200 bg-emerald-50 text-emerald-950' : 'border-amber-200 bg-amber-50 text-amber-950'}`}>
              <div className="font-bold">
                {isCorrect
                  ? 'ตอบถูกต้อง!'
                  : q.correctIndex != null
                    ? `ข้อที่ถูกต้องคือข้อ ${THAI_CHOICE_LABELS[q.correctIndex] ?? String(q.correctIndex + 1)}`
                    : 'ตรวจสอบคำอธิบายด้านล่าง'}
              </div>
              {q.explanation && <p className="mt-1 whitespace-pre-line">{q.explanation}</p>}
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={currentIdx === 0}
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              ข้อก่อนหน้า
            </button>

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

  return (
    <div className="space-y-4">
      {/* Campaign Summary Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              ภารกิจ 30 วัน พิชิต ม.1 &amp; O-NET ป.6
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              แผนลุยวันละ 1 ด่าน (8–12 นาที) สลับข้อสอบจริง <strong>สอบเข้า ม.1</strong> กับ <strong>O-NET ป.6</strong> พร้อมระบบแจ้งเตือนคำลวงและปุ่มปักธงข้ามฝึกบริหารเวลา
            </p>
          </div>
          <button
            type="button"
            onClick={() => void startDay(nextRecommendedDay)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-bold text-white hover:bg-[#0B3B66]"
          >
            <Play className="h-4 w-4 fill-current" />
            ลุยวันที่ {nextRecommendedDay.day} เลย
          </button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 font-mono tabular-nums">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="font-sans text-[11px] text-slate-500">ความคืบหน้า</div>
            <div className="mt-0.5 text-base font-bold text-[#0F4C81]">{completedDays}/30 วัน ({progressPct}%)</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="font-sans text-[11px] text-slate-500">ดาวสะสม</div>
            <div className="mt-0.5 text-base font-bold text-amber-600">{totalStars}/90 ดาว</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <div className="font-sans text-[11px] text-slate-500">โหมดภารกิจ</div>
            <div className="mt-0.5 font-sans text-xs font-bold text-emerald-700">ม.1 + O-NET ไม่ซ้ำข้อ</div>
          </div>
        </div>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-[#0F4C81] transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* 5 Week Bands */}
      {weeks.map((week) => {
        const weekDays = SPRINT_30_DAYS.filter((d) => d.week === week);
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
