import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Coins,
  Play,
  RotateCcw,
} from 'lucide-react';
import type { AppDatabase } from '../../types/exam';
import type {
  LearningSubjectFilter,
  StudentAssignmentView,
} from '../../lib/learningSuiteTypes';
import {
  HomeworkAnswerInput,
  checkStudentAssignmentAnswer,
  fetchStudentAssignmentQuestions,
  submitStudentAssignment,
} from '../../lib/learningSuiteClient';
import {
  playCorrectChime,
  playVictoryFanfare,
  playWrongBuzz,
} from '../../lib/gameSoundFx';
import { loadArenaProfile, saveArenaProfile } from '../../lib/gameArenaEngine';
import { MathScratchpad, ScratchpadToggleButton } from '../MathScratchpad';
import { MathText } from '../MathText';

interface StudentAssignmentsPanelProps {
  userId: string;
  db: AppDatabase;
  assignments: StudentAssignmentView[];
  onRefreshSuite: () => Promise<void>;
}

const SUBJECT_LABELS: Record<LearningSubjectFilter, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  all: 'รวม 5 วิชา',
};

const CHOICE_LETTERS = ['ก', 'ข', 'ค', 'ง'] as const;

interface HomeworkQuizQuestion {
  id: string;
  subject: string;
  topic: string;
  questionText: string;
  choices: string[];
}

export const StudentAssignmentsPanel: React.FC<StudentAssignmentsPanelProps> = ({
  userId,
  assignments,
  onRefreshSuite,
}) => {
  const [activeHomework, setActiveHomework] = useState<StudentAssignmentView | null>(null);
  const [questions, setQuestions] = useState<HomeworkQuizQuestion[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
  const [answers, setAnswers] = useState<HomeworkAnswerInput[]>([]);
  const [revealed, setRevealed] = useState<{ correctIndex: number; explanation: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [resultBanner, setResultBanner] = useState<{
    title: string;
    score: number;
    total: number;
    accuracyPct: number;
    passed: boolean;
    late?: boolean;
    coinsAwarded: number;
  } | null>(null);

  const startHomework = async (hw: StudentAssignmentView) => {
    setStartingId(hw.id);
    setStartError(null);
    try {
      // The server bank is the only source for a credit-bearing set: it
      // returns exactly targetQuestions or an explicit error. A locally
      // invented/repeated fallback set must never earn homework coins.
      const res = await fetchStudentAssignmentQuestions(hw.id);
      const built: HomeworkQuizQuestion[] = (res.questions || []).map((q) => ({
        id: q.id,
        subject: q.subject,
        topic: q.topic,
        questionText: q.questionText,
        choices: q.choices.slice(0, 4),
      }));
      if (built.length < hw.targetQuestions) {
        setStartError(
          `สร้างชุดการบ้านได้เพียง ${built.length}/${hw.targetQuestions} ข้อ กรุณาแจ้งผู้ดูแลระบบ`
        );
        return;
      }
      setActiveHomework(hw);
      setQuestions(built.slice(0, hw.targetQuestions));
      setQIdx(0);
      setSelectedChoice(null);
      setChecked(false);
      setCorrectCount(0);
      setAnswers([]);
      setRevealed(null);
      setSubmitError(null);
      setResultBanner(null);
    } catch (err) {
      setStartError(
        err instanceof Error ? err.message : 'โหลดชุดการบ้านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setStartingId(null);
    }
  };

  const handleCheck = async () => {
    const q = questions[qIdx];
    if (!q || !activeHomework || selectedChoice === null || checked || checking) return;
    setChecking(true);
    setSubmitError(null);
    try {
      const res = await checkStudentAssignmentAnswer(activeHomework.id, {
        questionId: q.id,
        selectedIndex: selectedChoice,
      });
      setRevealed({ correctIndex: res.correctIndex, explanation: res.explanation || '' });
      setChecked(true);
      setAnswers((prev) => [...prev, { questionId: q.id, selectedIndex: selectedChoice }]);
      if (res.isCorrect) {
        setCorrectCount((c) => c + 1);
        playCorrectChime(2);
      } else {
        playWrongBuzz();
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'ตรวจคำตอบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setChecking(false);
    }
  };

  const handleNextOrSubmit = async () => {
    if (!activeHomework) return;
    if (qIdx < questions.length - 1) {
      setQIdx((i) => i + 1);
      setSelectedChoice(null);
      setChecked(false);
      setRevealed(null);
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await submitStudentAssignment(activeHomework.id, { answers });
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
      if (res.passed) playVictoryFanfare();
      setResultBanner({
        title: activeHomework.title,
        score: res.score,
        total: res.totalQuestions,
        accuracyPct: res.accuracyPct,
        passed: res.passed,
        late: res.late,
        coinsAwarded: res.coinsAwarded,
      });
      setActiveHomework(null);
      await onRefreshSuite();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? `ส่งการบ้านไม่สำเร็จ: ${err.message} (คำตอบยังอยู่ กดส่งอีกครั้งได้)`
          : 'ส่งการบ้านไม่สำเร็จ กรุณากดส่งอีกครั้ง'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (activeHomework && questions[qIdx]) {
    const q = questions[qIdx];
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs">
          <div>
            <div className="font-bold text-slate-900">{activeHomework.title}</div>
            <div className="text-slate-500">
              {SUBJECT_LABELS[activeHomework.subject]} · เกณฑ์ผ่าน {activeHomework.targetMinAccuracyPct}%
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="font-mono font-semibold text-[#0F4C81] tabular-nums">
              ข้อที่ {qIdx + 1} / {questions.length} · ถูกแล้ว {correctCount}
            </div>
            <ScratchpadToggleButton
              open={scratchpadOpen}
              onToggle={() => setScratchpadOpen((prev) => !prev)}
              questionKey={`hw:${activeHomework.id}:${q.id}`}
              subject={q.subject}
              compact
            />
          </div>
        </div>

        <div className="text-base font-bold text-slate-900 leading-relaxed"><MathText text={q.questionText} /></div>

        {scratchpadOpen && (
          <MathScratchpad
            questionKey={`hw:${activeHomework.id}:${q.id}`}
            subject={q.subject}
            onClose={() => setScratchpadOpen(false)}
          />
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {q.choices.map((ch, idx) => {
            const isSelected = selectedChoice === idx;
            const isCorrectChoice = revealed !== null && idx === revealed.correctIndex;
            let cls = 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50';
            if (checked) {
              if (isCorrectChoice) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
              else if (isSelected) cls = 'border-red-400 bg-red-50 text-red-900';
            } else if (isSelected) {
              cls = 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold';
            }
            return (
              <button
                key={idx}
                type="button"
                disabled={checked}
                onClick={() => setSelectedChoice(idx)}
                className={`flex min-h-[48px] items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm ${cls}`}
              >
                <span className="font-mono font-bold">{CHOICE_LETTERS[idx]}.</span>
                <span><MathText text={ch} /></span>
              </button>
            );
          })}
        </div>

        {checked && revealed?.explanation && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 leading-relaxed">
            <strong className="text-slate-900">เฉลย:</strong> <MathText text={revealed.explanation} />
          </div>
        )}

        {submitError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
            {submitError}
          </div>
        )}

        <div className="flex items-center justify-between pt-1">
          <button
            type="button"
            onClick={() => setActiveHomework(null)}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            กลับไปรายการการบ้าน
          </button>

          {!checked ? (
            <button
              type="button"
              disabled={selectedChoice === null || checking}
              onClick={() => void handleCheck()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" />
              {checking ? 'กำลังตรวจ...' : 'ตรวจคำตอบ'}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleNextOrSubmit()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              {qIdx < questions.length - 1 ? 'ข้อถัดไป' : submitting ? 'กำลังส่งงาน...' : 'ส่งการบ้าน'}
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {resultBanner && (
        <div
          className={`rounded-xl border p-4 text-xs ${
            resultBanner.passed
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="text-sm font-bold">
            ส่งการบ้าน “{resultBanner.title}” แล้ว: ได้ {resultBanner.score}/{resultBanner.total} ข้อ ({resultBanner.accuracyPct}%) —{' '}
            {resultBanner.passed ? 'ผ่านเกณฑ์!' : 'ยังไม่ถึงเกณฑ์ ลองทำซ้ำได้อีกครั้ง'}
          </div>
          {resultBanner.late && resultBanner.passed && (
            <div className="mt-1 font-semibold text-amber-800">
              ส่งหลังกำหนดส่ง จึงไม่ได้รับเหรียญโบนัส (คะแนนผ่านเกณฑ์ถูกบันทึกไว้แล้ว)
            </div>
          )}
          {resultBanner.coinsAwarded > 0 && (
            <div className="mt-1 inline-flex items-center gap-1 font-bold text-emerald-800">
              <Coins className="h-3.5 w-3.5" />
              ได้รับโบนัสส่งการบ้าน +{resultBanner.coinsAwarded} เหรียญ!
            </div>
          )}
        </div>
      )}

      {startError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {startError}
        </div>
      )}

      {assignments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
          <ClipboardList className="mx-auto h-9 w-9 text-slate-400" />
          <div className="mt-2 text-sm font-bold text-slate-900">ยังไม่มีการบ้านรายวันที่ได้รับมอบหมาย</div>
          <p className="mt-1 text-xs text-slate-500">
            เมื่อผู้ดูแลหรือผู้ปกครองสั่งการบ้านใหม่ รายการจะปรากฏที่นี่อัตโนมัติ ระหว่างนี้สามารถฝึกการ์ดสูตร คิดเลขเร็ว หรือติวซ่อมข้อผิดได้เลยครับ
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {assignments.map((hw) => {
            const sub = hw.submission;
            const isPassed = Boolean(sub?.passed);
            return (
              <div
                key={hw.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-semibold text-[#0F4C81]">{SUBJECT_LABELS[hw.subject]}</span>
                    {hw.topic && (
                      <>
                        <span>·</span>
                        <span>{hw.topic}</span>
                      </>
                    )}
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {hw.targetQuestions} ข้อ · ผ่าน {hw.targetMinAccuracyPct}%
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 tabular-nums">
                      <Coins className="h-3.5 w-3.5" />+{hw.rewardCoins} เหรียญ
                    </span>
                  </div>
                  <h3 className="mt-1 text-base font-bold text-slate-900">{hw.title}</h3>
                  {hw.noteTh && <p className="mt-0.5 text-xs text-slate-600">{hw.noteTh}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                    {hw.dueAt && (
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
                        กำหนดส่ง: {hw.dueAt.replace('T', ' ')}
                      </span>
                    )}
                    <span>สั่งโดย {hw.createdByName}</span>
                    {sub && (
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          isPassed ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        ส่งล่าสุด: {sub.score}/{sub.totalQuestions} ({sub.accuracyPct}%) ·{' '}
                        {isPassed ? 'ผ่านแล้ว' : 'ยังไม่ผ่านเกณฑ์'}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={startingId === hw.id}
                  onClick={() => void startHomework(hw)}
                  className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold whitespace-nowrap ${
                    isPassed
                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                  }`}
                >
                  {isPassed ? (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      ผ่านแล้ว (ฝึกซ้ำ)
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      {startingId === hw.id ? 'กำลังเตรียมข้อ...' : sub ? 'ทำใหม่ให้ผ่านเกณฑ์' : 'เริ่มทำการบ้าน'}
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
