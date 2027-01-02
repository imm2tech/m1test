import React, { useMemo } from 'react';
import { CheckCircle2, Circle, Clock, Play, Sparkles } from 'lucide-react';
import { AppDatabase, ExamModeType, GradeLevel, SubjectKey } from '../types/exam';
import { AutopilotStep, buildDailyAutopilotPlan } from '../lib/dailyAutopilotEngine';

interface DailyAutopilotCardProps {
  db: AppDatabase;
  onStartDailyPretest?: () => void;
  onStartTargetedDrill?: (title: string, questionIds: string[]) => void;
  onStartConfiguredExam?: (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    gradeLevel?: GradeLevel | 'all';
    examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
    count: number;
    timeLimitSec: number | null;
    perQuestionTargetSec: number | null;
    title: string;
    targetPassPct?: number;
    targetBlueprintLabel?: string;
    subjectQuotas?: Partial<Record<SubjectKey, number>>;
    subjectWeights?: Partial<Record<SubjectKey, number>>;
  }) => void;
}

export const DailyAutopilotCard: React.FC<DailyAutopilotCardProps> = ({
  db,
  onStartDailyPretest,
  onStartTargetedDrill,
  onStartConfiguredExam,
}) => {
  const plan = useMemo(() => buildDailyAutopilotPlan(db), [db]);

  const runStep = (step: AutopilotStep) => {
    if (step.actionType === 'daily_pretest') {
      onStartDailyPretest?.();
      return;
    }
    if (step.actionType === 'targeted_drill' && step.questionIds && step.questionIds.length > 0) {
      onStartTargetedDrill?.(step.titleTh, step.questionIds);
      return;
    }
    if (step.actionType === 'configured_exam' && step.examConfig) {
      onStartConfiguredExam?.(step.examConfig);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 pb-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-[#0F4C81]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              โหมดติวอัตโนมัติรายวัน · Daily Autopilot
            </span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-600">{plan.dayNameTh}</span>
            <span className="text-slate-300">·</span>
            <span className="font-mono text-slate-700 tabular-nums">
              สำเร็จแล้ว {plan.completedCount}/{plan.totalSteps} ด่าน
            </span>
          </div>
          <h2 className="text-base font-bold text-slate-900">
            {plan.allCompleted
              ? 'ทำภารกิจอัตโนมัติครบทั้ง 3 ด่านวันนี้แล้ว เยี่ยมมาก!'
              : 'ระบบจัดตารางติววันนี้ให้อัตโนมัติ กดปุ่มเดียวเริ่มด่านถัดไปได้เลย'}
          </h2>
        </div>

        {plan.nextStep && (
          <button
            type="button"
            onClick={() => runStep(plan.nextStep!)}
            className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap sm:w-auto"
          >
            <Play className="h-4 w-4" />
            เริ่มด่านที่ {plan.nextStep.stepNumber} อัตโนมัติ
          </button>
        )}
      </div>

      {/* 3-Step Daily Routine List */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {plan.steps.map((step) => {
          const isNext = plan.nextStep?.id === step.id;
          return (
            <div
              key={step.id}
              className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-colors ${
                step.completed
                  ? 'border-emerald-200 bg-emerald-50/40'
                  : isNext
                    ? 'border-[#0F4C81] bg-sky-50/40'
                    : 'border-slate-200 bg-white'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
                    {step.completed ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <Circle
                        className={`h-4 w-4 shrink-0 ${
                          isNext ? 'text-[#0F4C81]' : 'text-slate-300'
                        }`}
                      />
                    )}
                    <span
                      className={
                        step.completed
                          ? 'text-emerald-800'
                          : isNext
                            ? 'text-[#0F4C81]'
                            : 'text-slate-500'
                      }
                    >
                      {step.completed
                        ? 'ผ่านแล้ววันนี้'
                        : isNext
                          ? 'ด่านถัดไป'
                          : `รอดำเนินการ`}
                    </span>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-slate-500 tabular-nums">
                    <Clock className="h-3 w-3" />
                    ~{step.estimatedMinutes} น.
                  </span>
                </div>

                <div className="break-words text-sm font-bold text-slate-900 leading-snug">
                  {step.titleTh}
                </div>
                <p className="break-words text-xs text-slate-600 leading-relaxed">{step.subtitleTh}</p>
              </div>

              <button
                type="button"
                onClick={() => runStep(step)}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  step.completed
                    ? 'border border-emerald-200 bg-white text-emerald-800 hover:bg-emerald-50'
                    : isNext
                      ? 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
                      : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Play className="h-3.5 w-3.5" />
                {step.completed ? 'ทำซ้ำอีกครั้ง' : `เริ่มด่านที่ ${step.stepNumber}`}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
