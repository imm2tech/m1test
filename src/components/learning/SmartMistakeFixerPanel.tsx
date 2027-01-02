import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  HelpCircle,
  Lightbulb,
  Play,
  Printer,
  RotateCcw,
  Target,
} from 'lucide-react';
import type { AppDatabase } from '../../types/exam';
import { MISTAKE_FIXER_FALLBACK_ITEMS } from '../../lib/learningSuiteTypes';
import type {
  MistakeFixerItem,
  UserLearningSuiteProgress,
} from '../../lib/learningSuiteTypes';
import {
  checkMistakeFixerAnswer,
  hydrateMistakeFixerQuestions,
  recordMistakeFixerResults,
} from '../../lib/learningSuiteClient';
import type { MistakeFixerCheckResult } from '../../lib/learningSuiteClient';
import { getBangkokDateKey } from '../../lib/dateUtils';
import {
  playCorrectChime,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import { loadArenaProfile, saveArenaProfile } from '../../lib/gameArenaEngine';
import { MathScratchpad, ScratchpadToggleButton } from '../MathScratchpad';
import { MathText } from '../MathText';
import { PrintableExamModal } from '../PrintableExamModal';

interface SmartMistakeFixerPanelProps {
  userId: string;
  db: AppDatabase;
  progress: UserLearningSuiteProgress;
  onProgressChange: (next: UserLearningSuiteProgress) => void;
}

const CHOICE_LETTERS = ['ก', 'ข', 'ค', 'ง'] as const;

export const SmartMistakeFixerPanel: React.FC<SmartMistakeFixerPanelProps> = ({
  userId,
  db,
  progress,
  onProgressChange,
}) => {
  const [running, setRunning] = useState(false);
  const [missionQueue, setMissionQueue] = useState<MistakeFixerItem[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [answered, setAnswered] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  // ผลตรวจจากเซิร์ฟเวอร์หลังล็อกคำตอบแรกเท่านั้น (panel ไม่มีเฉลยในเครื่อง)
  const [answerResult, setAnswerResult] = useState<MistakeFixerCheckResult | null>(null);
  const [sessionResults, setSessionResults] = useState<
    Array<{ questionId: string; selectedChoiceText: string; isCorrect: boolean }>
  >([]);
  const [saving, setSaving] = useState(false);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [summary, setSummary] = useState<{
    correctCount: number;
    total: number;
    newlyGraduated: number;
    coinsAwarded: number;
  } | null>(null);

  const [serverWrongItems, setServerWrongItems] = useState<MistakeFixerItem[]>([]);

  useEffect(() => {
    const entries = Object.values(db.wrongBook ?? {})
      .filter((e) => !e.mastered && !progress.graduatedMistakeIds.includes(e.questionId))
      .sort((a, b) => (b.wrongCount || 1) - (a.wrongCount || 1))
      .slice(0, 25)
      .map((e) => ({ questionId: e.questionId, wrongCount: e.wrongCount || 1 }));
    if (entries.length === 0) {
      setServerWrongItems([]);
      return;
    }
    let cancelled = false;
    void hydrateMistakeFixerQuestions(entries)
      .then((res) => {
        if (!cancelled && Array.isArray(res.items)) {
          setServerWrongItems(res.items);
        }
      })
      .catch(() => {
        // 403 = ไม่มีข้อที่มีหลักฐานตอบผิดบนเซิร์ฟเวอร์ ใช้เฉพาะโจทย์กับดัก
        if (!cancelled) setServerWrongItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [db.wrongBook, progress.graduatedMistakeIds]);

  // Build prioritized queue from server-hydrated real wrongBook + fallback
  // high-yield traps. Never build items from local db.questions: that would
  // put the answer key back in the browser before answering.
  const candidatePool = useMemo<MistakeFixerItem[]>(() => {
    const todayKey = getBangkokDateKey();
    const fromWrongBook: MistakeFixerItem[] = serverWrongItems.filter(
      (item) => !item.answeredToday && !progress.graduatedMistakeIds.includes(item.questionId)
    );
    const seen = new Set(fromWrongBook.map((x) => x.questionId));
    fromWrongBook.sort((a, b) => b.wrongCount - a.wrongCount);

    const combined = [...fromWrongBook];
    for (const trap of MISTAKE_FIXER_FALLBACK_ITEMS) {
      if (seen.has(trap.questionId)) continue;
      if (progress.graduatedMistakeIds.includes(trap.questionId)) continue;
      const practicedAt = progress.mistakeProgress[trap.questionId]?.lastPracticedAt;
      if (practicedAt && getBangkokDateKey(new Date(practicedAt)) === todayKey) continue;
      // Strip the fallback answer key before the item enters the queue.
      combined.push({
        questionId: trap.questionId,
        subject: trap.subject,
        topic: trap.topic,
        questionText: trap.questionText,
        choices: trap.choices,
        hints: trap.hints,
        source: trap.source,
        wrongCount: trap.wrongCount,
      });
      seen.add(trap.questionId);
    }
    return combined;
  }, [serverWrongItems, progress.graduatedMistakeIds, progress.mistakeProgress]);

  const startMission = () => {
    const batch = candidatePool.slice(0, 5);
    if (batch.length === 0) return;
    setMissionQueue(batch);
    setQIdx(0);
    setSelectedChoice(null);
    setHintLevel(0);
    setAnswered(false);
    setChecking(false);
    setCheckError('');
    setAnswerResult(null);
    setSessionResults([]);
    setSummary(null);
    setRunning(true);
  };

  const currentItem = missionQueue[qIdx];

  const handleConfirmAnswer = async () => {
    if (!currentItem || selectedChoice === null || answered || checking) return;
    setChecking(true);
    setCheckError('');
    try {
      // เซิร์ฟเวอร์ตรวจจากคลังจริงและล็อกคำตอบแรกของวันนี้
      // ถ้าเคยตอบข้อนี้วันนี้แล้ว จะได้คำตอบแรกที่ล็อกไว้กลับมาแทน
      const res = await checkMistakeFixerAnswer(
        currentItem.questionId,
        currentItem.choices[selectedChoice]
      );
      const lockedIdx = currentItem.choices.findIndex(
        (c) => c.trim() === res.selectedChoiceText.trim()
      );
      if (lockedIdx >= 0) setSelectedChoice(lockedIdx);
      setAnswerResult(res);
      setAnswered(true);
      setSessionResults((prev) => [
        ...prev.filter((r) => r.questionId !== currentItem.questionId),
        {
          questionId: currentItem.questionId,
          selectedChoiceText: res.selectedChoiceText,
          isCorrect: res.isCorrect,
        },
      ]);
      if (res.isCorrect) playCorrectChime(2);
      else playWrongBuzz();
    } catch {
      // ยังไม่เฉลยในเครื่อง ให้กดตรวจซ้ำด้วยตัวเลือกเดิม
      // (ถ้าเซิร์ฟเวอร์ล็อกไปแล้วแต่เครือข่ายหลุด ผลเดิมจะกลับมา)
      setCheckError('ตรวจคำตอบไม่สำเร็จ กรุณากดตรวจคำตอบอีกครั้ง');
    } finally {
      setChecking(false);
    }
  };

  const handleNextOrFinish = async () => {
    if (qIdx < missionQueue.length - 1) {
      setQIdx((i) => i + 1);
      setSelectedChoice(null);
      setHintLevel(0);
      setAnswered(false);
      setCheckError('');
      setAnswerResult(null);
      return;
    }

    setSaving(true);
    try {
      const res = await recordMistakeFixerResults(
        sessionResults.map(({ questionId, selectedChoiceText }) => ({
          questionId,
          selectedChoiceText,
        }))
      );
      onProgressChange(res.progress);
      if (res.coinsAwarded > 0) {
        try {
          const cur = loadArenaProfile(userId);
          saveArenaProfile(userId, {
            ...cur,
            coins: cur.coins + res.coinsAwarded,
            xp: cur.xp + Math.round(res.coinsAwarded * 1.2),
          });
        } catch {
          // ignore
        }
      }
      playVictoryFanfare();
      setSummary({
        correctCount: sessionResults.filter((r) => r.isCorrect).length,
        total: sessionResults.length,
        newlyGraduated: res.newlyGraduatedCount,
        coinsAwarded: res.coinsAwarded,
      });
      setRunning(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {!running && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                ติวซ่อมข้อผิดอัตโนมัติแบบเว้นระยะ (Smart Mistake Fixer 2x)
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                ดึงข้อที่เคยทำผิดบ่อยที่สุด (และโจทย์กับดักคณิต–วิทย์ยอดฮิต) มาฝึกวันละ 5 ข้อพร้อมคำใบ้ทีละขั้น เมื่อทำถูกติดกันครบ <strong>2 วัน</strong> (วันละครั้ง คำตอบแรกของวันถูกล็อก) ระบบจะปิดจุดอ่อนข้อนั้นถาวรและมอบ +15 เหรียญต่อข้อ!
              </p>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-xs text-slate-500">ปิดจุดอ่อนสำเร็จแล้ว</div>
              <div className="text-xl font-bold text-emerald-700">
                {progress.graduatedMistakeIds.length} ข้อ
              </div>
            </div>
          </div>

          {summary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
              <div className="font-bold text-sm">
                สรุปภารกิจติวซ่อมรอบนี้: ถูก {summary.correctCount}/{summary.total} ข้อ
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-4">
                <span>ปิดจุดอ่อนถาวรเพิ่ม (ถูกครบ 2 วันติด): {summary.newlyGraduated} ข้อ</span>
                {summary.coinsAwarded > 0 && (
                  <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                    <Coins className="h-3.5 w-3.5" />+{summary.coinsAwarded} เหรียญ
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Queue Preview Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-3 py-2 font-semibold">หัวข้อที่จะติวซ่อม (5 ข้อถัดไป)</th>
                  <th className="px-3 py-2 font-semibold">แหล่งที่มา</th>
                  <th className="px-3 py-2 font-semibold text-right">ความก้าวหน้า (ต้องถูก 2 วันติด)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidatePool.slice(0, 5).map((item) => {
                  const st = progress.mistakeProgress[item.questionId];
                  const streak = st?.consecutiveCorrect ?? 0;
                  return (
                    <tr key={item.questionId}>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">{item.topic}</div>
                        <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                          {item.questionText}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-600">
                        {item.source === 'wrong_book'
                          ? `สมุดข้อผิด (ผิด ${item.wrongCount} ครั้ง)`
                          : 'โจทย์กับดักออกสอบบ่อย'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                        <span className={streak >= 1 ? 'text-[#0F4C81]' : 'text-slate-500'}>
                          {Math.min(2, streak)}/2 รอบ
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setPrintOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Printer className="h-4 w-4 text-[#0F4C81]" />
              พิมพ์ใบงานข้อที่เคยผิด (A4)
            </button>
            <button
              type="button"
              disabled={candidatePool.length === 0}
              onClick={startMission}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-40"
            >
              <Play className="h-4 w-4" />
              {candidatePool.length === 0 ? 'วันนี้ติวครบแล้ว พรุ่งนี้มาใหม่' : 'เริ่มติวซ่อม 5 ข้อเลย'}
            </button>
          </div>
        </div>
      )}

      {running && currentItem && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F4C81]">
              <Target className="h-4 w-4" />
              ข้อที่ {qIdx + 1} / {missionQueue.length} · {currentItem.topic}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-slate-500 tabular-nums">
                สะสมถูกติดกัน: {progress.mistakeProgress[currentItem.questionId]?.consecutiveCorrect ?? 0}/2 รอบ
              </span>
              <ScratchpadToggleButton
                open={scratchpadOpen}
                onToggle={() => setScratchpadOpen((prev) => !prev)}
                questionKey={`fixer:${currentItem.questionId}`}
                subject={currentItem.subject}
                compact
              />
            </div>
          </div>

          <div className="text-base font-bold text-slate-900 leading-relaxed">
            <MathText text={currentItem.questionText} />
          </div>

          {scratchpadOpen && (
            <MathScratchpad
              questionKey={`fixer:${currentItem.questionId}`}
              subject={currentItem.subject}
              onClose={() => setScratchpadOpen(false)}
            />
          )}

          {/* Progressive 2-step Hints */}
          <div className="space-y-2">
            {hintLevel < 2 && !answered && (
              <button
                type="button"
                onClick={() => setHintLevel((h) => Math.min(2, h + 1))}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                ขอคำใบ้ขั้นที่ {hintLevel + 1}/2
              </button>
            )}
            {hintLevel >= 1 && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  <strong>คำใบ้ 1:</strong> <MathText text={currentItem.hints[0]} />
                </span>
              </div>
            )}
            {hintLevel >= 2 && (
              <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
                <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-[#0F4C81]" />
                <span>
                  <strong>คำใบ้ 2:</strong> <MathText text={currentItem.hints[1]} />
                </span>
              </div>
            )}
          </div>

          {/* Choices */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {currentItem.choices.map((ch, idx) => {
              const isSelected = selectedChoice === idx;
              const isCorrectChoice =
                answered &&
                answerResult !== null &&
                ch.trim() === answerResult.correctChoiceText.trim();
              let cls = 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50';
              if (answered) {
                if (isCorrectChoice) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
                else if (isSelected) cls = 'border-red-400 bg-red-50 text-red-900';
              } else if (isSelected) {
                cls = 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold';
              }
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={answered || checking || Boolean(checkError)}
                  onClick={() => setSelectedChoice(idx)}
                  className={`flex min-h-[48px] items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm ${cls}`}
                >
                  <span className="font-mono font-bold">{CHOICE_LETTERS[idx]}.</span>
                  <span><MathText text={ch} /></span>
                </button>
              );
            })}
          </div>

          {checkError && !answered && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-900">
              {checkError}
            </div>
          )}

          {answered && answerResult && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800">
              <div className="font-bold text-slate-900">
                {answerResult.isCorrect
                  ? 'เยี่ยมมาก! ตอบถูกต้อง (+1 วันสะสม)'
                  : `ยังไม่ใช่ครับ คำตอบที่ถูกคือ “${answerResult.correctChoiceText}” (รีเซ็ตรอบสะสมเป็น 0 เพื่อฝึกซ้ำให้แม่น)`}
                {answerResult.alreadyAnswered && ' · ข้อนี้ตอบไปแล้ววันนี้ ใช้คำตอบแรกที่ล็อกไว้'}
              </div>
              <p className="mt-1.5 leading-relaxed"><MathText text={answerResult.explanationTh} /></p>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              disabled={checking || saving}
              onClick={() => setRunning(false)}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ยกเลิกรอบนี้
            </button>

            {!answered ? (
              <button
                type="button"
                disabled={selectedChoice === null || checking}
                onClick={() => void handleConfirmAnswer()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
              >
                <CheckCircle2 className="h-4 w-4" />
                {checking ? 'กำลังตรวจ...' : checkError ? 'ตรวจคำตอบอีกครั้ง' : 'ตรวจคำตอบ'}
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleNextOrFinish()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                {qIdx < missionQueue.length - 1 ? 'ข้อถัดไป' : saving ? 'กำลังบันทึก...' : 'ส่งผลและรับเหรียญ'}
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      <PrintableExamModal
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        db={db}
        defaultPreset="wrong_book"
      />
    </div>
  );
};
