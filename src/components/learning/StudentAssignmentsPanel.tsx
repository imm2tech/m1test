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
import type { AppDatabase, Question } from '../../types/exam';
import { MISTAKE_FIXER_FALLBACK_ITEMS } from '../../lib/learningSuiteTypes';
import type {
  LearningSubjectFilter,
  StudentAssignmentView,
} from '../../lib/learningSuiteTypes';
import {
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
  correctIndex: number;
  explanation: string;
}

function buildHomeworkQuestions(
  assignment: StudentAssignmentView,
  allQuestions: Question[]
): HomeworkQuizQuestion[] {
  const topicKw = assignment.topic.trim().toLowerCase();
  const validPool = allQuestions.filter(
    (q): q is Question & { correctIndex: 0 | 1 | 2 | 3 } =>
      Boolean(q.question) &&
      Array.isArray(q.choices) &&
      q.choices.length >= 4 &&
      typeof q.correctIndex === 'number' &&
      q.correctIndex >= 0 &&
      q.correctIndex < 4
  );

  // 1) Matching subject + topic
  let matched = validPool.filter((q) => {
    const subjOk = assignment.subject === 'all' || q.subject === assignment.subject;
    if (!subjOk) return false;
    if (!topicKw) return true;
    return (
      (q.topic || '').toLowerCase().includes(topicKw) ||
      (q.subtopic || '').toLowerCase().includes(topicKw) ||
      (q.question || '').toLowerCase().includes(topicKw)
    );
  });

  // 2) Fallback to subject-only if topic keyword matched too few
  if (matched.length < assignment.targetQuestions) {
    const subjOnly = validPool.filter(
      (q) => assignment.subject === 'all' || q.subject === assignment.subject
    );
    const seen = new Set(matched.map((x) => x.id));
    for (const q of subjOnly) {
      if (!seen.has(q.id)) {
        matched.push(q);
        seen.add(q.id);
      }
    }
  }

  // 3) Fallback to all questions if still short
  if (matched.length < assignment.targetQuestions) {
    const seen = new Set(matched.map((x) => x.id));
    for (const q of validPool) {
      if (!seen.has(q.id)) {
        matched.push(q);
        seen.add(q.id);
      }
    }
  }

  // Shuffle deterministically-light
  const shuffled = [...matched].sort(() => Math.random() - 0.5);
  const out: HomeworkQuizQuestion[] = shuffled.slice(0, assignment.targetQuestions).map((q) => ({
    id: q.id,
    subject: q.subject || (assignment.subject === 'all' ? 'math' : assignment.subject),
    topic: q.topic || SUBJECT_LABELS[assignment.subject],
    questionText: q.question,
    choices: q.choices.slice(0, 4),
    correctIndex: q.correctIndex,
    explanation: q.explanation || '',
  }));

  // Guarantee the exact assigned count even if the local bank has not
  // loaded. The fallback bank has only 8 items, so cycle it (subject first,
  // choices reshuffled) instead of returning a short set that can never
  // pass the server gate totalQuestions >= targetQuestions.
  if (out.length < assignment.targetQuestions) {
    const preferred = MISTAKE_FIXER_FALLBACK_ITEMS.filter(
      (trap) => assignment.subject === 'all' || trap.subject === assignment.subject
    );
    const pool = preferred.length > 0 ? preferred : [...MISTAKE_FIXER_FALLBACK_ITEMS];
    let cycle = 0;
    while (out.length < assignment.targetQuestions && pool.length > 0) {
      const trap = pool[out.length % pool.length];
      if (out.length > 0 && out.length % pool.length === 0) cycle += 1;
      const order = trap.choices
        .map((choice, index) => ({ choice, index }))
        .sort(() => Math.random() - 0.5);
      out.push({
        id: cycle === 0 ? trap.questionId : `${trap.questionId}_r${cycle}`,
        subject: trap.subject,
        topic: trap.topic,
        questionText: trap.questionText,
        choices: order.map((x) => x.choice),
        correctIndex: order.findIndex((x) => x.index === trap.correctIndex),
        explanation: trap.explanationTh,
      });
    }
  }
  return out.slice(0, assignment.targetQuestions);
}

export const StudentAssignmentsPanel: React.FC<StudentAssignmentsPanelProps> = ({
  userId,
  db,
  assignments,
  onRefreshSuite,
}) => {
  const [activeHomework, setActiveHomework] = useState<StudentAssignmentView | null>(null);
  const [questions, setQuestions] = useState<HomeworkQuizQuestion[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [checked, setChecked] = useState(false);
  const [correctCount, setCorrectCount] = useState(0);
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
    coinsAwarded: number;
  } | null>(null);

  const startHomework = async (hw: StudentAssignmentView) => {
    setStartingId(hw.id);
    setStartError(null);
    try {
      // The app only holds question metadata, so fetch the real set (exact
      // assigned count) from the server bank. Fall back to the local exact-
      // count builder only if that request fails.
      let built: HomeworkQuizQuestion[] = [];
      try {
        const res = await fetchStudentAssignmentQuestions(hw.id);
        built = (res.questions || []).map((q) => ({
          id: q.id,
          subject: q.subject,
          topic: q.topic,
          questionText: q.questionText,
          choices: q.choices.slice(0, 4),
          correctIndex: q.correctIndex,
          explanation: q.explanation || '',
        }));
      } catch {
        built = [];
      }
      if (built.length < hw.targetQuestions) {
        const local = buildHomeworkQuestions(hw, db.questions);
        const seen = new Set(built.map((q) => q.id));
        for (const q of local) {
          if (built.length >= hw.targetQuestions) break;
          if (!seen.has(q.id)) {
            built.push(q);
            seen.add(q.id);
          }
        }
      }
      built = built.slice(0, hw.targetQuestions);
      if (built.length < hw.targetQuestions) {
        setStartError(
          `สร้างชุดการบ้านได้เพียง ${built.length}/${hw.targetQuestions} ข้อ กรุณาแจ้งผู้ดูแลระบบ`
        );
        return;
      }
      setActiveHomework(hw);
      setQuestions(built);
      setQIdx(0);
      setSelectedChoice(null);
      setChecked(false);
      setCorrectCount(0);
      setResultBanner(null);
    } finally {
      setStartingId(null);
    }
  };

  const handleCheck = () => {
    const q = questions[qIdx];
    if (!q || selectedChoice === null || checked) return;
    setChecked(true);
    if (selectedChoice === q.correctIndex) {
      setCorrectCount((c) => c + 1);
      playCorrectChime(2);
    } else {
      playWrongBuzz();
    }
  };

  const handleNextOrSubmit = async () => {
    if (!activeHomework) return;
    if (qIdx < questions.length - 1) {
      setQIdx((i) => i + 1);
      setSelectedChoice(null);
      setChecked(false);
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitStudentAssignment(activeHomework.id, {
        score: correctCount,
        totalQuestions: questions.length,
      });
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
        coinsAwarded: res.coinsAwarded,
      });
      setActiveHomework(null);
      await onRefreshSuite();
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

        <div className="text-base font-bold text-slate-900 leading-relaxed">{q.questionText}</div>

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
            const isCorrectChoice = idx === q.correctIndex;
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
                <span>{ch}</span>
              </button>
            );
          })}
        </div>

        {checked && q.explanation && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 leading-relaxed">
            <strong className="text-slate-900">เฉลย:</strong> {q.explanation}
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
              disabled={selectedChoice === null}
              onClick={handleCheck}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" />
              ตรวจคำตอบ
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
