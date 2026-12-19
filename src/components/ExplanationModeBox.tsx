import React, { useEffect, useMemo, useState } from 'react';
import {
  ListOrdered,
  BookOpenText,
  Smile,
  ChevronRight,
  Eye,
  Lightbulb,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import type { SubjectKey } from '../types/exam';
import {
  EXPLANATION_MODE_OPTIONS,
  ExplanationDisplayMode,
  formatDetailedExplanation,
  formatGrade1Explanation,
  formatStepByStepExplanation,
  loadExplanationMode,
  saveExplanationMode,
  subscribeExplanationMode,
} from '../lib/explanationFormatter';

interface ExplanationModeBoxProps {
  explanation: string;
  subject?: SubjectKey;
  topic?: string;
  subtopic?: string;
  hint?: string;
  choices?: readonly string[];
  correctIndex?: number | null;
  acceptedAnswers?: readonly string[];
  keyVocab?: string;
  /** Unique key per question so progressive step reveal resets cleanly when switching questions */
  questionKey?: string;
  compact?: boolean;
}

export const ExplanationModeBox: React.FC<ExplanationModeBoxProps> = ({
  explanation,
  subject,
  topic,
  subtopic,
  hint,
  choices,
  correctIndex,
  acceptedAnswers,
  keyVocab,
  questionKey,
  compact = false,
}) => {
  const [mode, setMode] = useState<ExplanationDisplayMode>(() => loadExplanationMode());
  const [progressiveOnly, setProgressiveOnly] = useState(false);
  const [visibleStepsCount, setVisibleStepsCount] = useState(1);

  useEffect(() => {
    return subscribeExplanationMode((nextMode) => {
      setMode(nextMode);
    });
  }, []);

  useEffect(() => {
    setVisibleStepsCount(1);
    setProgressiveOnly(false);
  }, [questionKey, explanation]);

  const input = useMemo(
    () => ({
      explanation,
      subject,
      topic,
      subtopic,
      hint,
      choices,
      correctIndex,
      acceptedAnswers,
      keyVocab,
    }),
    [explanation, subject, topic, subtopic, hint, choices, correctIndex, acceptedAnswers, keyVocab]
  );

  const stepData = useMemo(() => formatStepByStepExplanation(input), [input]);
  const detailedData = useMemo(() => formatDetailedExplanation(input), [input]);
  const grade1Data = useMemo(() => formatGrade1Explanation(input), [input]);

  const handleSelectMode = (next: ExplanationDisplayMode) => {
    setMode(next);
    saveExplanationMode(next);
  };

  const renderModeIcon = (m: ExplanationDisplayMode) => {
    if (m === 'step_by_step') return <ListOrdered className="h-3.5 w-3.5" />;
    if (m === 'detailed') return <BookOpenText className="h-3.5 w-3.5" />;
    return <Smile className="h-3.5 w-3.5" />;
  };

  const totalSteps = stepData.steps.length;
  const shownSteps = progressiveOnly
    ? stepData.steps.slice(0, Math.min(visibleStepsCount, totalSteps))
    : stepData.steps;

  return (
    <div
      className={`rounded-lg border border-slate-200 bg-white ${
        compact ? 'p-3' : 'p-3.5 sm:p-4'
      } space-y-3`}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Mode selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <span className="text-xs font-semibold text-slate-700">รูปแบบคำอธิบายเฉลย</span>
        <div
          className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5"
          role="group"
          aria-label="เลือกรูปแบบคำอธิบายเฉลย"
        >
          {EXPLANATION_MODE_OPTIONS.map((opt) => {
            const active = mode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                title={opt.descriptionTh}
                onClick={() => handleSelectMode(opt.value)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? opt.value === 'grade1'
                      ? 'bg-amber-500 text-white'
                      : 'bg-[#0F4C81] text-white'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                {renderModeIcon(opt.value)}
                <span>{compact ? opt.shortLabelTh : opt.labelTh}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== 1. STEP-BY-STEP MODE ==================== */}
      {mode === 'step_by_step' && (
        <div className="space-y-2.5">
          {totalSteps > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>
                อธิบายทีละขั้นทั้งหมด <strong className="text-slate-800">{totalSteps} ขั้นตอน</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  if (progressiveOnly) {
                    setProgressiveOnly(false);
                  } else {
                    setProgressiveOnly(true);
                    setVisibleStepsCount(1);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
              >
                <Eye className="h-3 w-3" />
                {progressiveOnly ? 'แสดงครบทุกขั้น' : 'ฝึกเปิดทีละขั้น'}
              </button>
            </div>
          )}

          <ol className="space-y-2">
            {shownSteps.map((st) => (
              <li
                key={st.stepNumber}
                className="flex items-start gap-2.5 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2"
              >
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#0F4C81] font-mono text-[11px] font-bold text-white tabular-nums">
                  {st.stepNumber}
                </span>
                <div className="min-w-0 text-xs leading-relaxed text-slate-800 sm:text-sm">
                  <div className="font-semibold text-slate-900">
                    ขั้นที่ {st.stepNumber}: {st.title}
                  </div>
                  <p className="mt-0.5 text-slate-700">{st.body}</p>
                </div>
              </li>
            ))}
          </ol>

          {progressiveOnly && visibleStepsCount < totalSteps && (
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => setVisibleStepsCount((c) => Math.min(totalSteps, c + 1))}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
              >
                เปิดขั้นที่ {visibleStepsCount + 1} / {totalSteps}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setProgressiveOnly(false)}
                className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                เปิดทั้งหมด
              </button>
            </div>
          )}

          {(!progressiveOnly || visibleStepsCount >= totalSteps) && stepData.answerSummary && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>สรุปคำตอบที่ถูกต้อง: {stepData.answerSummary}</span>
            </div>
          )}
        </div>
      )}

      {/* ==================== 2. DETAILED MODE ==================== */}
      {mode === 'detailed' && (
        <div className="space-y-2.5 text-xs leading-relaxed text-slate-700 sm:text-sm">
          {detailedData.topicLine && (
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#0F4C81]">
              ขอบเขตเนื้อหา: {detailedData.topicLine}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-slate-800">
            <div className="mb-1 text-xs font-bold text-slate-900">คำอธิบายเฉลยฉบับเต็ม</div>
            <p className="whitespace-pre-line">{detailedData.fullExplanation}</p>
          </div>

          {detailedData.coreConcept && (
            <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-2 text-xs text-sky-950">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
              <div>
                <span className="font-semibold">หลักการสำคัญ: </span>
                {detailedData.coreConcept}
              </div>
            </div>
          )}

          {detailedData.correctAnswerText && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
              <span className="font-semibold text-emerald-900">คำตอบที่ถูกต้อง: </span>
              {detailedData.correctAnswerText}
            </div>
          )}

          {detailedData.distractorNotes.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">ตัวเลือกอื่นที่ไม่ใช่คำตอบ (ระวังจุดหลอก):</div>
              <ul className="mt-1 list-disc pl-4 space-y-0.5">
                {detailedData.distractorNotes.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span>
              <strong className="text-slate-800">จุดระวังในห้องสอบ: </strong>
              {detailedData.examCautionTip}
            </span>
          </div>
        </div>
      )}

      {/* ==================== 3. GRADE 1 (KID-FRIENDLY) MODE ==================== */}
      {mode === 'grade1' && (
        <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs leading-relaxed text-slate-800 sm:text-sm">
          <div className="flex items-start gap-2 font-semibold text-amber-950">
            <Smile className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{grade1Data.storyIntro}</span>
          </div>

          <ul className="space-y-1.5 pl-1">
            {grade1Data.easyBullets.map((line, idx) => (
              <li
                key={idx}
                className="rounded-lg border border-amber-200/70 bg-white px-3 py-2 text-slate-800"
              >
                {line}
              </li>
            ))}
          </ul>

          {grade1Data.answerBox && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 sm:text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              <span>{grade1Data.answerBox}</span>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-2 text-xs text-sky-950">
            <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F4C81]" />
            <span>{grade1Data.memoryTip}</span>
          </div>
        </div>
      )}
    </div>
  );
};
