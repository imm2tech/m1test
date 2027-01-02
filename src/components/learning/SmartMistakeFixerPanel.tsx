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
  hydrateMistakeFixerQuestions,
  recordMistakeFixerResults,
} from '../../lib/learningSuiteClient';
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
  const [sessionResults, setSessionResults] = useState<Array<{ questionId: string; selectedChoiceText: string }>>([]);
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
        // graceful fallback below
      });
    return () => {
      cancelled = true;
    };
  }, [db.wrongBook, progress.graduatedMistakeIds]);

  // Build prioritized queue from server-hydrated real wrongBook + fallback high-yield traps
  const candidatePool = useMemo<MistakeFixerItem[]>(() => {
    const fromWrongBook: MistakeFixerItem[] = [...serverWrongItems];
    const seen = new Set(fromWrongBook.map((x) => x.questionId));
    const qMap = new Map(db.questions.map((q) => [q.id, q]));

    for (const entry of Object.values(db.wrongBook ?? {})) {
      if (seen.has(entry.questionId)) continue;
      const q = qMap.get(entry.questionId);
      if (
        !q ||
        !q.question ||
        !Array.isArray(q.choices) ||
        q.choices.length < 4 ||
        typeof q.correctIndex !== 'number' ||
        q.correctIndex < 0 ||
        q.correctIndex > 3
      ) {
        continue;
      }
      if (progress.graduatedMistakeIds.includes(q.id)) continue;
      const subj =
        q.subject === 'math' ||
        q.subject === 'science' ||
        q.subject === 'english' ||
        q.subject === 'thai' ||
        q.subject === 'social'
          ? q.subject
          : 'math';
      fromWrongBook.push({
        questionId: q.id,
        subject: subj,
        topic: q.topic || 'ทบทวนข้อที่เคยผิด',
        questionText: q.question,
        choices: [q.choices[0], q.choices[1], q.choices[2], q.choices[3]],
        correctIndex: q.correctIndex,
        hints: [
          q.hint || 'ลองอ่านเงื่อนไขโจทย์และตัดตัวเลือกที่ไม่สมเหตุสมผลออกก่อน',
          q.explanation ? `แนวคิดหลัก: ${q.explanation.slice(0, 120)}` : 'ค่อยๆ แทนค่าตรวจคำตอบทีละขั้น',
        ],
        explanationTh: q.explanation || 'ทบทวนวิธีคิดจากคำตอบที่ถูกต้อง',
        source: 'wrong_book',
        wrongCount: entry.wrongCount || 1,
      });
      seen.add(q.id);
    }

    // Sort wrongBook by highest wrongCount first
    fromWrongBook.sort((a, b) => b.wrongCount - a.wrongCount);

    const ungraduatedTraps = MISTAKE_FIXER_FALLBACK_ITEMS.filter(
      (item) => !progress.graduatedMistakeIds.includes(item.questionId)
    );

    const combined = [...fromWrongBook];
    for (const trap of ungraduatedTraps) {
      if (!seen.has(trap.questionId)) {
        combined.push(trap);
        seen.add(trap.questionId);
      }
    }

    // If student graduated everything, allow review of trap bank
    if (combined.length === 0) {
      return [...MISTAKE_FIXER_FALLBACK_ITEMS];
    }
    return combined;
  }, [serverWrongItems, db.questions, db.wrongBook, progress.graduatedMistakeIds]);

  const startMission = () => {
    const batch = candidatePool.slice(0, 5);
    setMissionQueue(batch);
    setQIdx(0);
    setSelectedChoice(null);
    setHintLevel(0);
    setAnswered(false);
    setSessionResults([]);
    setSummary(null);
    setRunning(true);
  };

  const currentItem = missionQueue[qIdx];

  const handleConfirmAnswer = () => {
    if (!currentItem || selectedChoice === null || answered) return;
    const isCorrect = selectedChoice === currentItem.correctIndex;
    setAnswered(true);
    setSessionResults((prev) => [...prev, { questionId: currentItem.questionId, selectedChoiceText: currentItem.choices[selectedChoice] }]);
    if (isCorrect) playCorrectChime(2);
    else playWrongBuzz();
  };

  const handleNextOrFinish = async () => {
    if (qIdx < missionQueue.length - 1) {
      setQIdx((i) => i + 1);
      setSelectedChoice(null);
      setHintLevel(0);
      setAnswered(false);
      return;
    }

    setSaving(true);
    try {
      const res = await recordMistakeFixerResults(sessionResults);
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
        correctCount: sessionResults.filter((r) => { const it = missionQueue.find((m) => m.questionId === r.questionId); return it && r.selectedChoiceText === it.choices[it.correctIndex]; }).length,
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
                ดึงข้อที่เคยทำผิดบ่อยที่สุด (และโจทย์กับดักคณิต–วิทย์ยอดฮิต) มาฝึกวันละ 5 ข้อพร้อมคำใบ้ทีละขั้น เมื่อทำถูกติดกันครบ <strong>2 รอบ</strong> ระบบจะปิดจุดอ่อนข้อนั้นถาวรและมอบ +15 เหรียญต่อข้อ!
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
                <span>ปิดจุดอ่อนถาวรเพิ่ม (ถูกครบ 2 รอบติด): {summary.newlyGraduated} ข้อ</span>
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
                  <th className="px-3 py-2 font-semibold text-right">ความก้าวหน้า (ต้องถูก 2 รอบติด)</th>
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
              onClick={startMission}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63]"
            >
              <Play className="h-4 w-4" />
              เริ่มติวซ่อม 5 ข้อเลย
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
              const isCorrectChoice = idx === currentItem.correctIndex;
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
                  disabled={answered}
                  onClick={() => setSelectedChoice(idx)}
                  className={`flex min-h-[48px] items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm ${cls}`}
                >
                  <span className="font-mono font-bold">{CHOICE_LETTERS[idx]}.</span>
                  <span><MathText text={ch} /></span>
                </button>
              );
            })}
          </div>

          {answered && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800">
              <div className="font-bold text-slate-900">
                {selectedChoice === currentItem.correctIndex
                  ? 'เยี่ยมมาก! ตอบถูกต้อง (+1 รอบสะสม)'
                  : `ยังไม่ใช่ครับ คำตอบที่ถูกคือข้อ ${CHOICE_LETTERS[currentItem.correctIndex]} (รีเซ็ตรอบสะสมเป็น 0 เพื่อฝึกซ้ำให้แม่น)`}
              </div>
              <p className="mt-1.5 leading-relaxed"><MathText text={currentItem.explanationTh} /></p>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setRunning(false)}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              ยกเลิกรอบนี้
            </button>

            {!answered ? (
              <button
                type="button"
                disabled={selectedChoice === null}
                onClick={handleConfirmAnswer}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
              >
                <CheckCircle2 className="h-4 w-4" />
                ตรวจคำตอบ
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
