import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Coins,
  GraduationCap,
  Lightbulb,
  Play,
  RotateCcw,
  Target,
} from 'lucide-react';
import type { AppDatabase, GradeLevel, IllustrationType } from '../../types/exam';
import {
  ASSIGNMENT_GRADE_SHORT_LABELS,
  type AssignmentGradeTarget,
  type LearningSubjectFilter,
  type StudentAssignmentView,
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
import { QuestionIllustration } from '../QuestionIllustration';
import { ThaiAudioBar } from '../ThaiAudioBar';
import { buildReasoningOptions } from '../../lib/reasoningChoice';
import type { HomeworkLockedAnswer } from '../../lib/learningSuiteClient';

interface StudentAssignmentsPanelProps {
  userId: string;
  db: AppDatabase;
  studentGradeLevel?: GradeLevel;
  assignments: StudentAssignmentView[];
  onRefreshSuite: () => Promise<void>;
  onOpenMistakeFixer?: () => void;
}

const SUBJECT_LABELS: Record<LearningSubjectFilter, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  all: 'รวม 5 วิชา',
};

const GRADE_BADGE_STYLES: Record<AssignmentGradeTarget, string> = {
  ALL: 'border-slate-200 bg-slate-100 text-slate-700',
  P4: 'border-sky-200 bg-sky-50 text-sky-800',
  P5: 'border-indigo-200 bg-indigo-50 text-indigo-800',
  P6: 'border-amber-200 bg-amber-50 text-amber-900',
};

const CHOICE_LETTERS = ['ก', 'ข', 'ค', 'ง'] as const;

interface HomeworkQuizQuestion {
  id: string;
  subject: string;
  topic: string;
  gradeLevel?: GradeLevel;
  questionText: string;
  choices: string[];
  illustrationType?: IllustrationType;
  illustrationData?: Record<string, unknown>;
  lockedAnswer?: HomeworkLockedAnswer | null;
}

interface HomeworkMissedReviewItem {
  questionNumber: number;
  questionText: string;
  yourAnswer: string;
  correctAnswer: string;
  explanation: string;
}

export const StudentAssignmentsPanel: React.FC<StudentAssignmentsPanelProps> = ({
  userId,
  studentGradeLevel,
  assignments,
  onRefreshSuite,
  onOpenMistakeFixer,
}) => {
  const [activeHomework, setActiveHomework] = useState<StudentAssignmentView | null>(null);
  const [effectiveGradeLevel, setEffectiveGradeLevel] = useState<GradeLevel | null>(null);
  const [maxAttemptsPerQuestion, setMaxAttemptsPerQuestion] = useState(1);
  const [questions, setQuestions] = useState<HomeworkQuizQuestion[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [attemptNumber, setAttemptNumber] = useState(1);
  const [eliminatedChoices, setEliminatedChoices] = useState<number[]>([]);
  const [retryFeedback, setRetryFeedback] = useState<{
    attemptsRemaining: number;
    hint: string;
  } | null>(null);
  const [checked, setChecked] = useState(false);
  const [lastCheckOutcome, setLastCheckOutcome] = useState<{
    isCorrect: boolean;
    usedAttempt: number;
  } | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [firstTryCorrectCount, setFirstTryCorrectCount] = useState(0);
  const [secondTryCorrectCount, setSecondTryCorrectCount] = useState(0);
  const [missedReviewItems, setMissedReviewItems] = useState<HomeworkMissedReviewItem[]>([]);
  const [answers, setAnswers] = useState<HomeworkAnswerInput[]>([]);
  const [revealed, setRevealed] = useState<{ correctIndex: number; explanation: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [drawSessionId, setDrawSessionId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [scratchpadOpen, setScratchpadOpen] = useState(false);
  const [reasoningChoiceId, setReasoningChoiceId] = useState('');
  const [reasoningChoiceText, setReasoningChoiceText] = useState('');
  const [reasoningText, setReasoningText] = useState('');
  const [reasoningWarning, setReasoningWarning] = useState<string | null>(null);
  const [resultBanner, setResultBanner] = useState<{
    title: string;
    score: number;
    total: number;
    accuracyPct: number;
    passed: boolean;
    late?: boolean;
    coinsAwarded: number;
    firstTryCorrect: number;
    secondTryCorrect: number;
    missedAddedToFixer: number;
    missedItems: HomeworkMissedReviewItem[];
  } | null>(null);

  const resetQuestionTurnState = () => {
    setSelectedChoice(null);
    setAttemptNumber(1);
    setEliminatedChoices([]);
    setRetryFeedback(null);
    setChecked(false);
    setLastCheckOutcome(null);
    setRevealed(null);
    setSubmitError(null);
    setReasoningChoiceId('');
    setReasoningChoiceText('');
    setReasoningText('');
    setReasoningWarning(null);
  };

  const applyLockedQuestionState = (q: HomeworkQuizQuestion | undefined) => {
    resetQuestionTurnState();
    const locked = q?.lockedAnswer;
    if (!locked) return;
    setSelectedChoice(locked.selectedIndex);
    setChecked(true);
    setRevealed({ correctIndex: locked.correctIndex, explanation: locked.explanation || '' });
    setLastCheckOutcome({ isCorrect: locked.isCorrect, usedAttempt: 1 });
    setReasoningChoiceId(locked.reasoningChoiceId || '');
    setReasoningChoiceText(locked.reasoningChoiceText || '');
    setReasoningText(locked.reasoningText || '');
  };

  const startHomework = async (hw: StudentAssignmentView) => {
    setStartingId(hw.id);
    setStartError(null);
    try {
      // The server bank is the only source for a credit-bearing set: it
      // returns exactly targetQuestions or an explicit error. A locally
      // invented/repeated fallback set must never earn homework coins.
      const res = await fetchStudentAssignmentQuestions(hw.id);
      if (!res.drawSessionId) {
        setStartError('เซิร์ฟเวอร์ยังไม่ออกชุดการบ้านให้ กรุณาลองใหม่อีกครั้ง');
        return;
      }
      setDrawSessionId(res.drawSessionId);
      const built: HomeworkQuizQuestion[] = (res.questions || []).map((q) => ({
        id: q.id,
        subject: q.subject,
        topic: q.topic,
        gradeLevel: q.gradeLevel,
        questionText: q.questionText,
        choices: q.choices.slice(0, 4),
        illustrationType: q.illustrationType,
        illustrationData: q.illustrationData,
        lockedAnswer: q.lockedAnswer ?? null,
      }));
      if (built.length < hw.targetQuestions) {
        setStartError(
          `สร้างชุดการบ้านได้เพียง ${built.length}/${hw.targetQuestions} ข้อ กรุณาแจ้งผู้ดูแลระบบ`
        );
        return;
      }
      const allowedAttempts = 1;
      setActiveHomework(hw);
      setEffectiveGradeLevel(res.effectiveGradeLevel ?? studentGradeLevel ?? null);
      setMaxAttemptsPerQuestion(allowedAttempts);
      const sliced = built.slice(0, hw.targetQuestions);
      const lockedQuestions = sliced.filter((q) => q.lockedAnswer);
      setQuestions(sliced);
      const firstOpen = sliced.findIndex((q) => !q.lockedAnswer);
      const startIdx = firstOpen >= 0 ? firstOpen : Math.max(0, sliced.length - 1);
      setQIdx(startIdx);
      setCorrectCount(lockedQuestions.filter((q) => q.lockedAnswer?.isCorrect).length);
      setFirstTryCorrectCount(lockedQuestions.filter((q) => q.lockedAnswer?.isCorrect).length);
      setSecondTryCorrectCount(0);
      setMissedReviewItems(
        sliced.flatMap((q, i) =>
          q.lockedAnswer && !q.lockedAnswer.isCorrect
            ? [{
                questionNumber: i + 1,
                questionText: q.questionText,
                yourAnswer: `${CHOICE_LETTERS[q.lockedAnswer.selectedIndex]}. ${q.choices[q.lockedAnswer.selectedIndex] ?? ''}`,
                correctAnswer: `${CHOICE_LETTERS[q.lockedAnswer.correctIndex]}. ${q.choices[q.lockedAnswer.correctIndex] ?? ''}`,
                explanation: q.lockedAnswer.explanation || '',
              }]
            : []
        )
      );
      setAnswers(
        lockedQuestions.map((q) => ({
          questionId: q.id,
          selectedIndex: q.lockedAnswer!.selectedIndex,
          reasoningChoiceId: q.lockedAnswer!.reasoningChoiceId,
          reasoningChoiceText: q.lockedAnswer!.reasoningChoiceText,
          reasoningText: q.lockedAnswer!.reasoningText,
        }))
      );
      setResultBanner(null);
      applyLockedQuestionState(sliced[startIdx]);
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
    if (!q || !activeHomework || !drawSessionId || selectedChoice === null || checked || checking) return;
    if (!reasoningChoiceId && reasoningText.trim().length < 3) {
      setReasoningWarning('เลือกวิธีคิดก่อนส่งคำตอบ หรือเขียนวิธีทำสั้น ๆ ของตัวเองก่อนนะ');
      return;
    }
    setReasoningWarning(null);
    setChecking(true);
    setSubmitError(null);
    try {
      const res = await checkStudentAssignmentAnswer(activeHomework.id, drawSessionId, {
        questionId: q.id,
        selectedIndex: selectedChoice,
        reasoningChoiceId,
        reasoningChoiceText,
        reasoningText: reasoningText.trim(),
      });


      const correctIdx = typeof res.correctIndex === 'number' ? res.correctIndex : -1;
      const explanationText = res.explanation || '';
      setRetryFeedback(null);
      setSelectedChoice(res.selectedIndex ?? selectedChoice);
      setRevealed({
        correctIndex: correctIdx,
        explanation: explanationText,
      });
      setChecked(true);
      setLastCheckOutcome({
        isCorrect: res.isCorrect,
        usedAttempt: res.attemptNumber,
      });
      const lockedAnswer: HomeworkLockedAnswer = {
        selectedIndex: res.selectedIndex ?? selectedChoice,
        isCorrect: res.isCorrect,
        correctIndex: correctIdx,
        explanation: explanationText,
        reasoningChoiceId: res.reasoningChoiceId ?? reasoningChoiceId,
        reasoningChoiceText: res.reasoningChoiceText ?? reasoningChoiceText,
        reasoningText: res.reasoningText ?? reasoningText.trim(),
        answeredAt: res.answeredAt ?? new Date().toISOString(),
        repeatAttempts: res.repeatAttempts ?? 0,
      };
      setQuestions((prev) => prev.map((item) => item.id === q.id ? { ...item, lockedAnswer } : item));
      setAnswers((prev) => prev.some((a) => a.questionId === q.id) ? prev : [...prev, {
        questionId: q.id,
        selectedIndex: lockedAnswer.selectedIndex,
        reasoningChoiceId: lockedAnswer.reasoningChoiceId,
        reasoningChoiceText: lockedAnswer.reasoningChoiceText,
        reasoningText: lockedAnswer.reasoningText,
      }]);
      if (res.isCorrect) {
        setCorrectCount((c) => c + 1);
        if (res.attemptNumber === 1) {
          setFirstTryCorrectCount((c) => c + 1);
        } else {
          setSecondTryCorrectCount((c) => c + 1);
        }
        playCorrectChime(res.attemptNumber === 1 ? 2 : 1);
      } else {
        setMissedReviewItems((prev) => [
          ...prev,
          {
            questionNumber: qIdx + 1,
            questionText: q.questionText,
            yourAnswer: `${CHOICE_LETTERS[lockedAnswer.selectedIndex]}. ${q.choices[lockedAnswer.selectedIndex] ?? ''}`,
            correctAnswer:
              correctIdx >= 0 && correctIdx < q.choices.length
                ? `${CHOICE_LETTERS[correctIdx]}. ${q.choices[correctIdx]}`
                : '-',
            explanation: explanationText,
          },
        ]);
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
    if (!activeHomework || !drawSessionId) return;
    if (qIdx < questions.length - 1) {
      const nextIdx = qIdx + 1;
      setQIdx(nextIdx);
      applyLockedQuestionState(questions[nextIdx]);
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await submitStudentAssignment(activeHomework.id, { drawSessionId, answers });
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
        firstTryCorrect: firstTryCorrectCount,
        secondTryCorrect: answers.length,
        missedAddedToFixer: res.missedAddedToFixer ?? missedReviewItems.length,
        missedItems: missedReviewItems,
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
    const activeGradeTag: AssignmentGradeTarget =
      effectiveGradeLevel ?? activeHomework.targetGradeLevel ?? 'ALL';
    const progressPct = Math.round(((qIdx + (checked ? 1 : 0)) / Math.max(1, questions.length)) * 100);
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-5 sm:p-6">
        <div className="space-y-3 border-b border-slate-100 pb-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-words font-bold text-slate-900">{activeHomework.title}</span>
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${GRADE_BADGE_STYLES[activeGradeTag]}`}
                >
                  ระดับชั้น {ASSIGNMENT_GRADE_SHORT_LABELS[activeGradeTag]}
                </span>
              </div>
              <div className="mt-0.5 text-slate-500">
                {SUBJECT_LABELS[activeHomework.subject]} · เกณฑ์ผ่าน {activeHomework.targetMinAccuracyPct}% ·
                โอกาสตอบ {maxAttemptsPerQuestion} ครั้ง/ข้อ
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {maxAttemptsPerQuestion > 1 && !checked && (
                <span
                  className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                    attemptNumber > 1
                      ? 'border-amber-300 bg-amber-50 text-amber-800'
                      : 'border-sky-200 bg-sky-50 text-[#0F4C81]'
                  }`}
                >
                  ครั้งที่ {attemptNumber}/{maxAttemptsPerQuestion}
                </span>
              )}
              <div className="font-mono font-semibold text-[#0F4C81] tabular-nums">
                ข้อที่ {qIdx + 1} / {questions.length} · ถูกแล้ว {correctCount}
              </div>
              <ThaiAudioBar text={q.questionText} label="ฟังโจทย์" compact />
              <ScratchpadToggleButton
                open={scratchpadOpen}
                onToggle={() => setScratchpadOpen((prev) => !prev)}
                questionKey={`hw:${activeHomework.id}:${q.id}`}
                subject={q.subject}
                compact
              />
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#0F4C81] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        <div className="break-words text-base font-bold text-slate-900 leading-relaxed">
          <MathText text={q.questionText} />
        </div>

        {q.illustrationType && q.illustrationType !== 'none' && (
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <QuestionIllustration
              type={q.illustrationType}
              data={q.illustrationData}
              compact
            />
          </div>
        )}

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
            const isEliminated = eliminatedChoices.includes(idx);
            const isCorrectChoice = revealed !== null && idx === revealed.correctIndex;
            let cls = 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50';
            if (checked) {
              if (isCorrectChoice) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
              else if (isSelected || isEliminated) cls = 'border-red-300 bg-red-50 text-red-900';
            } else if (isEliminated) {
              cls = 'border-rose-200 bg-rose-50/70 text-rose-400 cursor-not-allowed';
            } else if (isSelected) {
              cls = 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold';
            }
            return (
              <button
                key={idx}
                type="button"
                disabled={checked || isEliminated}
                onClick={() => setSelectedChoice(idx)}
                className={`flex min-h-[52px] min-w-0 items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left text-sm transition-colors sm:px-4 ${cls}`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="font-mono font-bold">{CHOICE_LETTERS[idx]}.</span>
                  <span className={`min-w-0 break-words ${isEliminated && !checked ? 'line-through' : ''}`}>
                    <MathText text={ch} />
                  </span>
                </span>
                {isEliminated && !checked && (
                  <span className="shrink-0 text-[11px] font-semibold text-rose-500">
                    ผิด (ครั้งที่ 1)
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 space-y-3 sm:p-4">
          <div className="text-sm font-bold text-slate-900">วิธีคิดของข้อนี้</div>
          <p className="text-xs text-slate-600">
            เลือกวิธีที่ตรงกับที่คิดจริงก่อนส่งคำตอบ ตัวเลือกวิธีคิดไม่เฉลยคำตอบ และจะล็อกพร้อมคำตอบแรก
          </p>
          <div className="grid grid-cols-1 gap-2">
            {buildReasoningOptions(
              {
                subject: q.subject as never,
                topic: q.topic,
                subtopic: '',
                question: q.questionText,
                questionType: 'mcq' as never,
              },
              `${activeHomework.id}:${q.id}`
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                disabled={checked}
                onClick={() => {
                  setReasoningChoiceId(option.id);
                  setReasoningChoiceText(option.text);
                  setReasoningWarning(null);
                }}
                className={`min-h-[44px] min-w-0 break-words rounded-lg border px-3 py-2 text-left text-xs leading-snug transition-colors ${
                  reasoningChoiceId === option.id
                    ? 'border-[#0F4C81] bg-white font-semibold text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                } disabled:opacity-70`}
              >
                {option.text}
              </button>
            ))}
          </div>
          <label className="block text-xs font-semibold text-slate-700">
            เขียนวิธีทำเองเสริม (ไม่บังคับ ถ้าเลือกวิธีคิดแล้ว)
            <textarea
              value={reasoningText}
              disabled={checked}
              onChange={(e) => {
                setReasoningText(e.target.value.slice(0, 500));
                if (e.target.value.trim().length >= 3) setReasoningWarning(null);
              }}
              rows={2}
              placeholder="เช่น แทนค่าในสูตรก่อน แล้วค่อยคำนวณขั้นสุดท้าย"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base font-normal text-slate-900 outline-none focus:border-[#0F4C81] disabled:opacity-70 sm:text-xs"
            />
          </label>
          {reasoningWarning && (
            <div className="break-words rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              {reasoningWarning}
            </div>
          )}
          {checked && (
            <div className="text-xs font-semibold text-slate-600">
              คำตอบและวิธีคิดแรกถูกล็อกแล้ว รีเฟรชหรือเปิดอีกหน้าต่างก็เปลี่ยนไม่ได้
            </div>
          )}
        </div>

        {retryFeedback && !checked && (
          <div className="break-words rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1.5 sm:p-4">
            <div className="font-bold text-amber-900">
              ยังไม่ถูกในครั้งที่ 1 — เหลือโอกาสตอบอีก {retryFeedback.attemptsRemaining} ครั้ง! ลองตัดตัวเลือกที่ผิดแล้วเลือกใหม่ได้เลย
            </div>
            {retryFeedback.hint && (
              <div className="flex items-start gap-1.5 text-amber-800 leading-relaxed">
                <Lightbulb className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600" />
                <span>
                  <strong>คำใบ้:</strong> <MathText text={retryFeedback.hint} />
                </span>
              </div>
            )}
          </div>
        )}

        {checked && lastCheckOutcome && (
          <div
            className={`break-words rounded-xl border p-3.5 text-xs leading-relaxed space-y-2 sm:p-4 ${
              lastCheckOutcome.isCorrect
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold">
                {lastCheckOutcome.isCorrect
                  ? lastCheckOutcome.usedAttempt === 1
                    ? 'ตอบถูกต้องในครั้งที่ 1 เยี่ยมมาก!'
                    : 'ตอบถูกต้อง'
                  : 'คำตอบแรกถูกล็อกแล้ว ดูเฉลยเพื่อจำหลักคิดไว้ใช้ข้อต่อไปนะ'}
              </div>
              {revealed?.explanation && (
                <ThaiAudioBar text={revealed.explanation} label="ฟังเฉลย" compact />
              )}
            </div>
            {revealed?.explanation && (
              <div>
                <strong className="text-slate-900">เฉลย:</strong> <MathText text={revealed.explanation} />
              </div>
            )}
          </div>
        )}

        {submitError && (
          <div className="break-words rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
            {submitError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setActiveHomework(null)}
            className="order-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:order-none sm:w-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            กลับไปรายการการบ้าน
          </button>

          {!checked ? (
            <button
              type="button"
              disabled={selectedChoice === null || checking}
              onClick={() => void handleCheck()}
              className="order-1 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-40 sm:order-none sm:w-auto"
            >
              <CheckCircle2 className="h-4 w-4" />
              {checking
                ? 'กำลังตรวจ...'
                : maxAttemptsPerQuestion > 1
                  ? `ตรวจคำตอบ (ครั้งที่ ${attemptNumber}/${maxAttemptsPerQuestion})`
                  : 'ตรวจคำตอบ'}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleNextOrSubmit()}
              className="order-1 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 sm:order-none sm:w-auto"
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
      {studentGradeLevel && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs">
          <div className="flex items-center gap-2 text-slate-700">
            <GraduationCap className="h-4 w-4 shrink-0 text-[#0F4C81]" />
            <span>
              แสดงรายการการบ้านและข้อสอบที่ตรงกับระดับชั้นของคุณ:{' '}
              <strong className="text-slate-900">
                {ASSIGNMENT_GRADE_SHORT_LABELS[studentGradeLevel]}
              </strong>
            </span>
          </div>
          <span className="font-semibold text-[#0F4C81]">
            ตอบได้ 1 ครั้ง/ข้อ เลือกวิธีคิดก่อนเห็นเฉลย พร้อมเสียงอ่านโจทย์
          </span>
        </div>
      )}

      {resultBanner && (
        <div
          className={`break-words rounded-xl border p-4 text-xs space-y-4 sm:p-5 ${
            resultBanner.passed
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div>
            <div className="text-sm font-bold">
              ส่งการบ้าน “{resultBanner.title}” แล้ว: ได้ {resultBanner.score}/{resultBanner.total} ข้อ ({resultBanner.accuracyPct}%) —{' '}
              {resultBanner.passed ? 'ผ่านเกณฑ์!' : 'ยังไม่ถึงเกณฑ์ ข้อที่ผิดเข้าคิวติวซ่อมให้แล้ว'}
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

          <div className="grid grid-cols-3 gap-2.5 font-mono tabular-nums">
            <div className="min-w-0 rounded-lg border border-emerald-200/80 bg-white/80 px-2 py-2 sm:px-3">
              <div className="font-sans text-[11px] text-slate-500">ถูกทันทีครั้งที่ 1</div>
              <div className="text-base font-bold text-emerald-700">{resultBanner.firstTryCorrect} ข้อ</div>
            </div>
            <div className="min-w-0 rounded-lg border border-sky-200/80 bg-white/80 px-2 py-2 sm:px-3">
              <div className="font-sans text-[11px] text-slate-500">วิธีคิดถูกล็อกพร้อมคำตอบ</div>
              <div className="text-base font-bold text-[#0F4C81]">{resultBanner.secondTryCorrect} ข้อ</div>
            </div>
            <div className="min-w-0 rounded-lg border border-rose-200/80 bg-white/80 px-2 py-2 sm:px-3">
              <div className="font-sans text-[11px] text-slate-500">ตอบผิดครั้งแรก</div>
              <div className="text-base font-bold text-rose-700">{resultBanner.missedItems.length} ข้อ</div>
            </div>
          </div>

          {resultBanner.missedAddedToFixer > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/80 bg-white/80 px-3.5 py-2.5 text-slate-800">
              <span>
                ระบบส่งข้อที่ตอบผิด <strong>{resultBanner.missedAddedToFixer} ข้อ</strong> เข้าคิว{' '}
                <strong>ติวซ่อมข้อผิดอัตโนมัติ (2x)</strong> ให้อัตโนมัติแล้ว
              </span>
              {onOpenMistakeFixer && (
                <button
                  type="button"
                  onClick={onOpenMistakeFixer}
                  className="inline-flex min-h-[40px] max-w-full items-center justify-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800"
                >
                  <Target className="h-3.5 w-3.5" />
                  ไปติวซ่อมข้อผิดเลย
                </button>
              )}
            </div>
          )}

          {resultBanner.missedItems.length > 0 && (
            <div className="space-y-2 border-t border-black/10 pt-3">
              <div className="font-bold text-slate-900">
                ทบทวนข้อที่ยังตอบผิด ({resultBanner.missedItems.length} ข้อ)
              </div>
              <div className="space-y-2">
                {resultBanner.missedItems.map((item) => (
                  <div
                    key={item.questionNumber}
                    className="break-words rounded-lg border border-slate-200 bg-white p-3 text-slate-800 space-y-1"
                  >
                    <div className="font-semibold text-slate-900">
                      ข้อที่ {item.questionNumber}: <MathText text={item.questionText} />
                    </div>
                    <div className="text-[11px] text-rose-700">
                      คำตอบที่เลือก: <MathText text={item.yourAnswer} />
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-700">
                      คำตอบที่ถูก: <MathText text={item.correctAnswer} />
                    </div>
                    {item.explanation && (
                      <div className="text-[11px] text-slate-600 leading-relaxed">
                        <strong>เฉลย:</strong> <MathText text={item.explanation} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {startError && (
        <div className="break-words rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
          {startError}
        </div>
      )}

      {assignments.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center">
          <ClipboardList className="mx-auto h-9 w-9 text-slate-400" />
          <div className="mt-2 text-sm font-bold text-slate-900">ยังไม่มีการบ้านรายวันที่ได้รับมอบหมาย</div>
          <p className="mt-1 text-xs text-slate-500">
            เมื่อผู้ดูแลหรือผู้ปกครองสั่งการบ้านใหม่สำหรับระดับชั้นของคุณ รายการจะปรากฏที่นี่อัตโนมัติ ระหว่างนี้สามารถฝึกการ์ดสูตร คิดเลขเร็ว หรือติวซ่อมข้อผิดได้เลยครับ
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {assignments.map((hw) => {
            const sub = hw.submission;
            const isPassed = Boolean(sub?.passed);
            const gradeTag: AssignmentGradeTarget = hw.targetGradeLevel ?? 'ALL';
            const attemptsAllowed = 1;
            const dueMs = hw.dueAt ? Date.parse(`${hw.dueAt}+07:00`) : NaN;
            const isOverdue = Number.isFinite(dueMs) && Date.now() > dueMs && !isPassed;
            return (
              <div
                key={hw.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:gap-4 sm:p-5"
              >
                <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${GRADE_BADGE_STYLES[gradeTag]}`}
                    >
                      {ASSIGNMENT_GRADE_SHORT_LABELS[gradeTag]}
                    </span>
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
                    <span className="font-semibold text-sky-700">
                      ตอบได้ {attemptsAllowed} ครั้ง/ข้อ
                    </span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 tabular-nums">
                      <Coins className="h-3.5 w-3.5" />+{hw.rewardCoins} เหรียญ
                    </span>
                  </div>
                  <h3 className="mt-1 break-words text-base font-bold text-slate-900">{hw.title}</h3>
                  {hw.noteTh && <p className="mt-0.5 text-xs text-slate-600">{hw.noteTh}</p>}
                  {isOverdue && (
                    <p className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
                      เลยกำหนดส่งแล้ว แต่ยังทำและส่งได้ตามปกติ คะแนนยังบันทึกและผ่านเกณฑ์ได้
                      เพียงแต่จะไม่ได้รับโบนัสเหรียญของการบ้านชุดนี้ ทำตอนนี้ได้เลยไม่ต้องขอปลดล็อก
                    </p>
                  )}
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
                  className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold whitespace-nowrap sm:w-auto ${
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
