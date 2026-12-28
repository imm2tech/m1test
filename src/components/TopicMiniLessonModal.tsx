import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Lightbulb,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { CHOICE_LABELS, ModuleKey, SUBJECT_MAP, SubjectKey } from '../types/exam';
import type { TopicMiniLesson } from '../lib/topicMiniLessonEngine';
import { MathText } from './MathText';

interface TopicMiniLessonModalProps {
  lessons: TopicMiniLesson[];
  reason: 'not_learned_yet' | 'unknown' | 'review';
  secureMode?: boolean;
  primaryActionLabel?: string;
  onPrimaryAction: () => void;
  onClose: () => void;
  onNavigateToLearningLab?: (
    module: ModuleKey,
    topicContext?: { subject: SubjectKey; topic: string }
  ) => void;
}

export const TopicMiniLessonModal: React.FC<TopicMiniLessonModalProps> = ({
  lessons,
  reason,
  secureMode = false,
  primaryActionLabel,
  onPrimaryAction,
  onClose,
  onNavigateToLearningLab,
}) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [pickedCheckChoice, setPickedCheckChoice] = useState<number | null>(null);

  const safeIdx = Math.min(activeIdx, Math.max(0, lessons.length - 1));
  const lesson = lessons[safeIdx];

  useEffect(() => {
    setPickedCheckChoice(null);
  }, [safeIdx, lesson?.id]);

  if (!lesson) return null;

  const subjectInfo = SUBJECT_MAP[lesson.subject];
  const checkAnswered = pickedCheckChoice !== null;
  const checkCorrect = pickedCheckChoice === lesson.quickCheck.correctIndex;
  const isLastLesson = safeIdx >= lessons.length - 1;

  const badgeText =
    reason === 'not_learned_yet'
      ? 'ยังไม่เคยเรียนเรื่องนี้ · มาทำความเข้าใจก่อนนะ'
      : reason === 'unknown'
        ? 'ไม่ทราบคำตอบ · มาทบทวนหลักการก่อนนะ'
        : 'ห้องติวสั้นก่อนเริ่มทบทวน';

  const defaultPrimaryLabel =
    lessons.length > 1 && !isLastLesson
      ? 'เข้าใจบทนี้แล้ว · ไปบทถัดไป'
      : 'เข้าใจแล้ว! กลับไปลองทำต่อ';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-5 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`ห้องติวสั้นเรื่อง ${lesson.topicLabel}`}
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-amber-100 bg-amber-50/80 px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-200/80 px-2.5 py-0.5 text-[11px] font-bold text-amber-950">
                <GraduationCap className="h-3.5 w-3.5" />
                {badgeText}
              </span>
              <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0F4C81] border border-slate-200">
                {subjectInfo.nameTh} · {lesson.topicLabel}
              </span>
              {secureMode && (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  สรุปหลักการ (ไม่เฉลยข้อสอบปัจจุบัน)
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold text-slate-900">{lesson.titleTh}</h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างบทเรียน"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Multi-topic bar (when reviewing multiple unknown/unlearned topics) */}
        {lessons.length > 1 && (
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2 text-xs">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {lessons.map((item, idx) => (
                <button
                  key={`${item.id}-${idx}`}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`shrink-0 rounded-md px-2.5 py-1 font-medium transition-colors ${
                    idx === safeIdx
                      ? 'bg-[#0F4C81] text-white'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {idx + 1}. {item.topicLabel}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={safeIdx === 0}
                onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={isLastLesson}
                onClick={() => setActiveIdx((i) => Math.min(lessons.length - 1, i + 1))}
                className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Lesson Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
          {/* 1. Core Concept */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F4C81]">
              <BookOpen className="h-4 w-4" />
              1. ทำความเข้าใจหลักการก่อน (อ่านแค่ 1 นาที)
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-800"><MathText text={lesson.summaryTh} /></p>
            <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-700">
              {lesson.keyPoints.map((pt, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#0F4C81] text-[10px] font-bold text-white">
                    {i + 1}
                  </span>
                  <span><MathText text={pt} /></span>
                </li>
              ))}
            </ul>
          </div>

          {/* 2. Worked Example */}
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Sparkles className="h-4 w-4 text-amber-600" />
              2. ตัวอย่างวิธีคิดทีละขั้น (ดูแล้วทำตามได้ทันที)
            </div>
            <div className="mt-2 rounded-lg bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-900 border border-slate-100">
              ตัวอย่าง: <MathText text={lesson.workedExample.problemTh} />
            </div>
            <ol className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-slate-700">
              {lesson.workedExample.stepsTh.map((st, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#0F4C81]">ขั้นที่ {idx + 1}:</span>
                  <span><MathText text={st} /></span>
                </li>
              ))}
            </ol>
            <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 border border-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" />
              คำตอบตัวอย่าง: <MathText text={lesson.workedExample.answerTh} />
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                <strong className="font-semibold">ทริกจำง่าย:</strong> <MathText text={lesson.memoryTipTh} />
              </span>
            </div>
          </div>

          {/* 3. Interactive 1-Question Quick Check */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
            <div className="text-xs font-bold text-indigo-950">
              3. ลองเช็กความเข้าใจสั้นๆ 1 ข้อ (ไม่คิดคะแนนสอบนะ!)
            </div>
            <p className="mt-1.5 text-xs font-semibold text-slate-900">
              <MathText text={lesson.quickCheck.questionTh} />
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {lesson.quickCheck.choices.map((choice, idx) => {
                const isSelected = pickedCheckChoice === idx;
                const isRight = idx === lesson.quickCheck.correctIndex;
                let cls = 'border-slate-200 bg-white text-slate-800 hover:border-indigo-400 hover:bg-indigo-50/40';
                if (checkAnswered) {
                  if (isRight) {
                    cls = 'border-emerald-400 bg-emerald-50 text-emerald-950 font-semibold';
                  } else if (isSelected && !isRight) {
                    cls = 'border-red-300 bg-red-50 text-red-900';
                  } else {
                    cls = 'border-slate-200 bg-white/70 text-slate-500';
                  }
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setPickedCheckChoice(idx)}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${cls}`}
                  >
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-100 font-mono text-[11px] font-bold text-slate-700">
                      {CHOICE_LABELS[idx]}
                    </span>
                    <span className="flex-1"><MathText text={choice} /></span>
                    {checkAnswered && isRight && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />}
                    {checkAnswered && isSelected && !isRight && <XCircle className="h-4 w-4 shrink-0 text-red-500" />}
                  </button>
                );
              })}
            </div>

            {checkAnswered && (
              <div
                className={`mt-3 rounded-lg border px-3 py-2 text-xs leading-relaxed ${
                  checkCorrect
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                    : 'border-amber-200 bg-amber-50 text-amber-950'
                }`}
              >
                <strong className="font-bold">
                  {checkCorrect ? 'เก่งมาก! เข้าใจหลักการแล้ว ' : 'ไม่เป็นไรนะ มาดูเหตุผลกัน: '}
                </strong>
                <MathText text={lesson.quickCheck.explanationTh} />
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          {onNavigateToLearningLab ? (
            <button
              type="button"
              onClick={() =>
                onNavigateToLearningLab(lesson.recommendedLab.module, {
                  subject: lesson.subject,
                  topic: lesson.topicLabel,
                })
              }
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0F4C81] hover:bg-sky-50 whitespace-nowrap"
            >
              <GraduationCap className="h-4 w-4" />
              พาไปเรียนเต็มบทที่ {lesson.recommendedLab.labelTh}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <span className="text-[11px] text-slate-500">
              บันทึกสถิติบทนี้เข้าสมุดบันทึกเพื่อทบทวนทีหลังแล้ว
            </span>
          )}

          <button
            type="button"
            onClick={() => {
              if (lessons.length > 1 && !isLastLesson) {
                setActiveIdx((i) => i + 1);
              } else {
                onPrimaryAction();
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
          >
            <CheckCircle2 className="h-4 w-4" />
            {primaryActionLabel && isLastLesson ? primaryActionLabel : defaultPrimaryLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
