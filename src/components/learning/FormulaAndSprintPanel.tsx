import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Flame,
  Play,
  RotateCcw,
  Timer,
  Trophy,
} from 'lucide-react';
import {
  FORMULA_CATEGORY_LABELS,
  FORMULA_FLASHCARDS,
  generateMentalMathQuestion,
} from '../../lib/learningSuiteTypes';
import type {
  FormulaCardCategory,
  MentalMathLevel,
  MentalMathQuestion,
  UserLearningSuiteProgress,
} from '../../lib/learningSuiteTypes';
import {
  finishMentalMathSprint,
  saveMasteredFlashcards,
} from '../../lib/learningSuiteClient';
import {
  playCorrectChime,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import { loadArenaProfile, saveArenaProfile } from '../../lib/gameArenaEngine';
import { MathScratchpad, ScratchpadToggleButton } from '../MathScratchpad';
import { MathText } from '../MathText';

interface FormulaAndSprintPanelProps {
  userId: string;
  progress: UserLearningSuiteProgress;
  onProgressChange: (next: UserLearningSuiteProgress) => void;
}

const SPRINT_DURATION_SEC = 120;

const LEVEL_INFO: Record<MentalMathLevel, { title: string; desc: string }> = {
  1: { title: 'ระดับ 1 · บวก-ลบเร็ว', desc: 'เลข 2–3 หลัก แยกหลักสิบ-หลักหน่วย' },
  2: { title: 'ระดับ 2 · สูตรคูณ & หารแม่น', desc: 'แม่สูตรคูณ 3–15 และหารลงตัว' },
  3: { title: 'ระดับ 3 · ร้อยละ เศษส่วน ทศนิยม', desc: 'แปลง % และเศษส่วนในใจให้ไว' },
  4: { title: 'ระดับ 4 · โจทย์รวมสอบ ม.1', desc: 'PEMDAS สมการสั้น และแปลงหน่วย' },
};

export const FormulaAndSprintPanel: React.FC<FormulaAndSprintPanelProps> = ({
  userId,
  progress,
  onProgressChange,
}) => {
  const [subTab, setSubTab] = useState<'flashcards' | 'sprint'>('flashcards');

  // Flashcards state
  const [categoryFilter, setCategoryFilter] = useState<'all' | FormulaCardCategory>('all');
  const [cardIdx, setCardIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [savingCards, setSavingCards] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Mental Math Sprint state
  const [level, setLevel] = useState<MentalMathLevel>(1);
  const [sprintPhase, setSprintPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [timeLeftSec, setTimeLeftSec] = useState(SPRINT_DURATION_SEC);
  const [currentQ, setCurrentQ] = useState<MentalMathQuestion | null>(null);
  const [seq, setSeq] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [attemptedCount, setAttemptedCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [maxStreak, setMaxStreak] = useState(0);
  const [lastTrick, setLastTrick] = useState<{ ok: boolean; text: string } | null>(null);
  const [sprintReward, setSprintReward] = useState<number>(0);
  const [sprintScratchpadOpen, setSprintScratchpadOpen] = useState(false);

  const filteredCards = useMemo(() => {
    if (categoryFilter === 'all') return FORMULA_FLASHCARDS;
    return FORMULA_FLASHCARDS.filter((c) => c.category === categoryFilter);
  }, [categoryFilter]);

  const safeIdx = Math.min(cardIdx, Math.max(0, filteredCards.length - 1));
  const currentCard = filteredCards[safeIdx];
  const masteredSet = useMemo(
    () => new Set(progress.masteredFlashcardIds),
    [progress.masteredFlashcardIds]
  );

  const creditLocalWallet = (coins: number) => {
    if (coins <= 0) return;
    try {
      const cur = loadArenaProfile(userId);
      saveArenaProfile(userId, {
        ...cur,
        coins: cur.coins + coins,
        xp: cur.xp + Math.round(coins * 1.2),
      });
    } catch {
      // ignore
    }
  };

  const handleToggleCardMastered = async (cardId: string, markMastered: boolean) => {
    const nextSet = new Set(progress.masteredFlashcardIds);
    if (markMastered) nextSet.add(cardId);
    else nextSet.delete(cardId);

    setSavingCards(true);
    setNotice(null);
    try {
      const res = await saveMasteredFlashcards(Array.from(nextSet));
      onProgressChange(res.progress);
      if (res.coinsAwarded > 0) {
        creditLocalWallet(res.coinsAwarded);
        playVictoryFanfare();
        setNotice(`ปลดล็อกโบนัสจำสูตร! รับ +${res.coinsAwarded} เหรียญ`);
      } else if (markMastered) {
        playCorrectChime(1);
      }
      // Advance cleanly to next card
      setFlipped(false);
      if (safeIdx < filteredCards.length - 1) {
        setCardIdx(safeIdx + 1);
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'บันทึกการ์ดสูตรไม่สำเร็จ');
    } finally {
      setSavingCards(false);
    }
  };

  // Sprint countdown timer
  useEffect(() => {
    if (sprintPhase !== 'running') return;
    const timer = window.setInterval(() => {
      setTimeLeftSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sprintPhase]);

  // Finish sprint automatically when timer hits 0
  useEffect(() => {
    if (sprintPhase === 'running' && timeLeftSec === 0) {
      setSprintPhase('done');
      playVictoryFanfare();
      void (async () => {
        try {
          const res = await finishMentalMathSprint({
            correctCount,
            attemptedCount,
            maxStreak,
            level,
          });
          onProgressChange(res.progress);
          setSprintReward(res.coinsAwarded);
          if (res.coinsAwarded > 0) creditLocalWallet(res.coinsAwarded);
        } catch {
          // ignore non-fatal network issue
        }
      })();
    }
  }, [sprintPhase, timeLeftSec, correctCount, attemptedCount, maxStreak, level, onProgressChange]);

  const startSprint = () => {
    setCorrectCount(0);
    setAttemptedCount(0);
    setStreak(0);
    setMaxStreak(0);
    setLastTrick(null);
    setSprintReward(0);
    setTimeLeftSec(SPRINT_DURATION_SEC);
    setSeq(1);
    setCurrentQ(generateMentalMathQuestion(level, 1));
    setSprintPhase('running');
  };

  const handleAnswerSprint = (choiceIdx: number) => {
    if (!currentQ || sprintPhase !== 'running') return;
    const isCorrect = choiceIdx === currentQ.correctIndex;
    const nextAttempt = attemptedCount + 1;
    setAttemptedCount(nextAttempt);

    if (isCorrect) {
      const nextStreak = streak + 1;
      setCorrectCount((c) => c + 1);
      setStreak(nextStreak);
      setMaxStreak((m) => Math.max(m, nextStreak));
      playCorrectChime(Math.min(6, nextStreak));
      setLastTrick({ ok: true, text: `ถูกต้อง! ${currentQ.prompt} = ${currentQ.answerText}` });
    } else {
      setStreak(0);
      playWrongBuzz();
      setLastTrick({
        ok: false,
        text: `คำตอบที่ถูกคือ ${currentQ.answerText} — เคล็ดลับ: ${currentQ.trickTh}`,
      });
    }

    const nextSeq = seq + 1;
    setSeq(nextSeq);
    setCurrentQ(generateMentalMathQuestion(level, nextSeq));
  };

  const finishEarly = () => {
    if (sprintPhase !== 'running') return;
    setTimeLeftSec(0);
  };

  return (
    <div className="space-y-4">
      {/* Sub-mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('flashcards')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-semibold whitespace-nowrap ${
              subTab === 'flashcards'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="h-4 w-4 text-[#0F4C81]" />
            คลังการ์ดสูตร ม.1 ({progress.masteredFlashcardIds.length}/{FORMULA_FLASHCARDS.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('sprint')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-4 py-1.5 text-xs font-semibold whitespace-nowrap ${
              subTab === 'sprint'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Timer className="h-4 w-4 text-amber-600" />
            ฝึกคิดเลขเร็ว 2 นาที (สถิติสูงสุด {progress.mentalMathBestScore} ข้อ)
          </button>
        </div>

        <div className="text-xs text-slate-500 font-mono tabular-nums">
          จำครบ 12 การ์ด +30 เหรียญ · ครบ 24 การ์ด +50 เหรียญ
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          {notice}
        </div>
      )}

      {/* ==================== SUB-TAB A: FORMULA FLASHCARDS ==================== */}
      {subTab === 'flashcards' && currentCard && (
        <div className="space-y-4">
          {/* Category Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('all');
                setCardIdx(0);
                setFlipped(false);
              }}
              className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold ${
                categoryFilter === 'all'
                  ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              ทั้งหมด ({FORMULA_FLASHCARDS.length})
            </button>
            {(Object.keys(FORMULA_CATEGORY_LABELS) as FormulaCardCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat);
                  setCardIdx(0);
                  setFlipped(false);
                }}
                className={`min-h-[34px] rounded-lg border px-3 py-1 text-xs font-semibold ${
                  categoryFilter === cat
                    ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {FORMULA_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          {/* Interactive Flip Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {FORMULA_CATEGORY_LABELS[currentCard.category]} ·{' '}
                {currentCard.subject === 'math' ? 'คณิตศาสตร์' : 'วิทยาศาสตร์'}
              </span>
              <span className="font-mono tabular-nums">
                ใบที่ {safeIdx + 1} / {filteredCards.length} ·{' '}
                {masteredSet.has(currentCard.id) ? (
                  <strong className="text-emerald-700">จำแม่นแล้ว</strong>
                ) : (
                  <span>กำลังทบทวน</span>
                )}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 p-6 text-left transition-colors hover:border-sky-300 hover:bg-sky-50/40"
            >
              <div className="text-center">
                <div className="text-xs font-semibold text-[#0F4C81]">
                  {flipped ? 'เฉลยวิธีใช้ & จุดที่ข้อสอบชอบหลอก (คลิกเพื่อพลิกกลับ)' : 'คลิกที่การ์ดเพื่อดูสูตรและตัวอย่างโจทย์'}
                </div>
                <h3 className="mt-2 text-xl font-bold text-slate-900">{currentCard.frontTitleTh}</h3>
              </div>

              {flipped ? (
                <div className="mt-5 space-y-3 border-t border-slate-200 pt-4">
                  <div className="rounded-lg bg-slate-900 px-4 py-3 text-center font-mono text-base font-bold text-amber-300">
                    {currentCard.formulaDisplay}
                  </div>
                  <div className="text-sm text-slate-800">
                    <strong>ความหมาย:</strong> {currentCard.explanationTh}
                  </div>
                  <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
                    <strong>ตัวอย่างจริง:</strong> {currentCard.exampleTh}
                  </div>
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <span>
                      <strong>จุดที่เด็กมักพลาด:</strong> {currentCard.trapWarningTh}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="mt-6 text-center text-sm text-slate-500">
                  ลองนึกสูตรในใจก่อน แล้วกดที่การ์ดเพื่อตรวจคำตอบ
                </div>
              )}
            </button>

            {/* Card Controls */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeIdx <= 0}
                  onClick={() => {
                    setCardIdx((i) => Math.max(0, i - 1));
                    setFlipped(false);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  ก่อนหน้า
                </button>
                <button
                  type="button"
                  disabled={safeIdx >= filteredCards.length - 1}
                  onClick={() => {
                    setCardIdx((i) => Math.min(filteredCards.length - 1, i + 1));
                    setFlipped(false);
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  ถัดไป
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingCards}
                  onClick={() => void handleToggleCardMastered(currentCard.id, false)}
                  className="min-h-[40px] rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                >
                  เก็บไว้ทบทวนอีก
                </button>
                <button
                  type="button"
                  disabled={savingCards}
                  onClick={() => void handleToggleCardMastered(currentCard.id, true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  จำสูตรนี้แม่นแล้ว!
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-TAB B: 2-MINUTE MENTAL MATH SPRINT ==================== */}
      {subTab === 'sprint' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          {sprintPhase === 'ready' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  ฝึกคิดเลขเร็ว 2 นาที (Mental Math Sprint)
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  เลือกระดับที่เหมาะกับตัวเอง แล้วตอบให้ได้มากที่สุดภายใน 120 วินาที ตอบถูกตั้งแต่ 5 ข้อขึ้นไปรับเหรียญทันที (รับรางวัลได้วันละ 3 รอบ)
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {([1, 2, 3, 4] as MentalMathLevel[]).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLevel(lv)}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      level === lv
                        ? 'border-[#0F4C81] bg-sky-50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">{LEVEL_INFO[lv].title}</div>
                    <div className="mt-1 text-[11px] text-slate-600">{LEVEL_INFO[lv].desc}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="text-xs text-slate-600 font-mono tabular-nums">
                  สถิติสูงสุดของคุณ: <strong className="text-[#0F4C81]">{progress.mentalMathBestScore} ข้อ</strong> ·
                  ฝึกไปแล้ว {progress.mentalMathTotalRuns} รอบ
                </div>
                <button
                  type="button"
                  onClick={startSprint}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63]"
                >
                  <Play className="h-4 w-4" />
                  เริ่มจับเวลา 2 นาที
                </button>
              </div>
            </div>
          )}

          {sprintPhase === 'running' && currentQ && (
            <div className="space-y-5">
              {/* Top HUD */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-4 font-mono text-sm tabular-nums">
                  <span
                    className={`inline-flex items-center gap-1.5 font-bold ${
                      timeLeftSec <= 20 ? 'text-red-700' : 'text-[#0F4C81]'
                    }`}
                  >
                    <Clock className="h-4 w-4" />
                    เวลารวมเหลือ {Math.floor(timeLeftSec / 60)}:{String(timeLeftSec % 60).padStart(2, '0')}
                  </span>
                  <span className="font-semibold text-emerald-700">ถูก {correctCount} ข้อ</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <Flame className="h-4 w-4" />
                    ต่อเนื่อง {streak}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ScratchpadToggleButton
                    open={sprintScratchpadOpen}
                    onToggle={() => setSprintScratchpadOpen((prev) => !prev)}
                    questionKey={`sprint:${currentQ.id}`}
                    subject="math"
                    compact
                  />
                  <button
                    type="button"
                    onClick={finishEarly}
                    className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    จบและสรุปคะแนน
                  </button>
                </div>
              </div>

              {/* Prompt */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-6 py-8 text-center">
                <div className="text-xs font-medium text-slate-500">{LEVEL_INFO[level].title}</div>
                <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                  <MathText text={currentQ.prompt} />
                </div>
              </div>

              {sprintScratchpadOpen && (
                <MathScratchpad
                  questionKey={`sprint:${currentQ.id}`}
                  subject="math"
                  compact
                  onClose={() => setSprintScratchpadOpen(false)}
                />
              )}

              {/* 4 Choices */}
              <div className="grid grid-cols-2 gap-3">
                {currentQ.choices.map((choice, idx) => (
                  <button
                    key={`${currentQ.id}_${idx}`}
                    type="button"
                    onClick={() => handleAnswerSprint(idx)}
                    className="min-h-[54px] rounded-xl border border-slate-200 bg-white px-4 py-3 font-mono text-lg font-bold text-slate-900 hover:border-[#0F4C81] hover:bg-sky-50"
                  >
                    <MathText text={choice} />
                  </button>
                ))}
              </div>

              {lastTrick && (
                <div
                  className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
                    lastTrick.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  <MathText text={lastTrick.text} />
                </div>
              )}
            </div>
          )}

          {sprintPhase === 'done' && (
            <div className="space-y-4 text-center py-4">
              <Trophy className="mx-auto h-10 w-10 text-amber-500" />
              <h3 className="text-xl font-bold text-slate-900">
                หมดเวลา! คุณทำได้ {correctCount} ข้อ (จาก {attemptedCount} ข้อ)
              </h3>
              <div className="flex flex-wrap items-center justify-center gap-6 font-mono text-xs text-slate-700 tabular-nums">
                <span>
                  ความแม่นยำ:{' '}
                  <strong>
                    {attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0}%
                  </strong>
                </span>
                <span>
                  ถูกติดกันสูงสุด: <strong>{maxStreak} ข้อ</strong>
                </span>
                {sprintReward > 0 && (
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                    <Coins className="h-4 w-4" />+{sprintReward} เหรียญ
                  </span>
                )}
              </div>
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={startSprint}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                >
                  <RotateCcw className="h-4 w-4" />
                  เล่นอีกรอบ
                </button>
                <button
                  type="button"
                  onClick={() => setSprintPhase('ready')}
                  className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  เปลี่ยนระดับ
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
