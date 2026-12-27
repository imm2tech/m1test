import React, { useMemo, useState } from 'react';
import { Clock, GraduationCap, Play, Printer, ShieldCheck, Target } from 'lucide-react';
import {
  AppDatabase,
  Difficulty,
  ExamModeType,
  GradeLevel,
  SUBJECT_MAP,
  SubjectKey,
} from '../types/exam';
import {
  FULL_MOCK_BLUEPRINTS,
  FullMockBlueprint,
  computeTargetSchoolReadiness,
} from '../lib/smartRevisionEngine';
import { PrintableExamModal } from './PrintableExamModal';

interface FullMockPretestArenaProps {
  db: AppDatabase;
  gradeLevel: GradeLevel | 'all';
  onStartConfiguredExam: (config: {
    mode: ExamModeType;
    subject: SubjectKey | 'all';
    subjects?: SubjectKey[];
    difficulty?: Difficulty | 'all';
    gradeLevel?: GradeLevel | 'all';
    examTrack?: 'all' | 'pretest' | 'general' | 'gifted';
    sourceTag?: string;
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

export const FullMockPretestArena: React.FC<FullMockPretestArenaProps> = ({
  db,
  gradeLevel,
  onStartConfiguredExam,
}) => {
  const [selectedId, setSelectedId] = useState<FullMockBlueprint['id']>('general_5subj');
  const [printModalOpen, setPrintModalOpen] = useState(false);

  const selectedBlueprint = useMemo(
    () => FULL_MOCK_BLUEPRINTS.find((b) => b.id === selectedId) ?? FULL_MOCK_BLUEPRINTS[0],
    [selectedId]
  );

  const readinessList = useMemo(() => computeTargetSchoolReadiness(db), [db]);

  const launchMock = (blueprint: FullMockBlueprint, variant: 'full' | 'sprint') => {
    const isFull = variant === 'full';
    const count = isFull ? blueprint.fullCount : blueprint.sprintCount;
    const minutes = isFull ? blueprint.fullMinutes : blueprint.sprintMinutes;
    const quotas = isFull ? blueprint.fullQuotas : blueprint.sprintQuotas;
    const perQuestionTargetSec = Math.max(45, Math.round((minutes * 60) / count));
    const effectiveGrade: GradeLevel | 'all' = gradeLevel === 'all' ? 'P6' : gradeLevel;

    onStartConfiguredExam({
      mode: 'full_mock',
      subject: 'all',
      subjects: blueprint.subjects,
      difficulty: 'all',
      gradeLevel: effectiveGrade,
      examTrack: blueprint.examTrack,
      count,
      timeLimitSec: minutes * 60,
      perQuestionTargetSec,
      title: `${blueprint.titleTh} (${count} ข้อ · ${minutes} นาที)`,
      targetPassPct: blueprint.targetPassPct,
      targetBlueprintLabel: `${blueprint.titleTh} · เกณฑ์ ${blueprint.targetPassPct}%`,
      subjectQuotas: quotas,
      subjectWeights: blueprint.subjectWeights,
    });
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0F4C81]">
            <GraduationCap className="h-4 w-4" />
            <span>สนามสอบจำลองเต็มรูปแบบ · Full Mock Pretest</span>
          </div>
          <h2 className="text-lg font-bold text-slate-900">
            จำลองสนามสอบเข้า ม.1 เสมือนจริง (5 วิชาเต็ม · Gifted · EP)
          </h2>
          <p className="text-xs text-slate-600">
            จับเวลาตามโครงสร้างสนามสอบจริง คำนวณคะแนนถ่วงน้ำหนักรายวิชาฝั่งเซิร์ฟเวอร์ และเทียบเกณฑ์โรงเรียนเป้าหมายทันทีหลังส่งกระดาษคำตอบ
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>ไม่เฉลยระหว่างทำ · ตรวจคะแนนฝั่งเซิร์ฟเวอร์</span>
          </div>
          <button
            type="button"
            onClick={() => setPrintModalOpen(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-[#0F4C81]" />
            พิมพ์ข้อสอบกระดาษ A4 + OMR
          </button>
        </div>
      </div>

      {/* 3 Selectable Full Mock Blueprints */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {FULL_MOCK_BLUEPRINTS.map((bp) => {
          const isSelected = bp.id === selectedBlueprint.id;
          return (
            <div
              key={bp.id}
              onClick={() => setSelectedId(bp.id)}
              className={`cursor-pointer rounded-xl border p-4 transition-colors flex flex-col justify-between gap-4 ${
                isSelected
                  ? 'border-[#0F4C81] bg-sky-50/40'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 leading-snug">{bp.titleTh}</h3>
                  <span className="shrink-0 font-mono text-xs font-bold text-[#0F4C81] tabular-nums">
                    เกณฑ์ {bp.targetPassPct}%
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{bp.subtitleTh}</p>
                <div className="text-[11px] text-slate-500">{bp.schoolExamplesTh}</div>

                {/* Inline Subject Quota Breakdown */}
                <div className="border-t border-slate-100 pt-2.5 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-700">
                    สัดส่วนข้อสอบชุดเต็ม ({bp.fullCount} ข้อ · {bp.fullMinutes} นาที)
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums leading-relaxed">
                    {bp.subjects
                      .map((subj) => {
                        const qCount = bp.fullQuotas[subj] ?? 0;
                        const weight = bp.subjectWeights[subj] ?? 0;
                        return `${SUBJECT_MAP[subj].nameTh} ${qCount} ข้อ (${weight}%)`;
                      })
                      .join(' · ')}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    launchMock(bp, 'full');
                  }}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F4C81] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap"
                >
                  <Play className="h-3.5 w-3.5" />
                  สอบเต็ม {bp.fullCount} ข้อ ({bp.fullMinutes} น.)
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    launchMock(bp, 'sprint');
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  ย่อ {bp.sprintCount} ข้อ ({bp.sprintMinutes} น.)
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Target School Weighted Readiness Estimator */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-[#0F4C81]" />
            <h3 className="text-sm font-bold text-slate-900">
              ประเมินโอกาสสอบติดเทียบเกณฑ์โรงเรียนเป้าหมาย (คำนวณจากคะแนนจริง)
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            ถ่วงน้ำหนักตามสัดส่วนวิชาของแต่ละสนามสอบ
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-3 font-semibold">กลุ่มโรงเรียน / แผนการเรียน</th>
                <th className="px-3 py-2 text-right font-semibold">คะแนนถ่วงน้ำหนักปัจจุบัน</th>
                <th className="px-3 py-2 text-right font-semibold">เกณฑ์เป้าหมาย</th>
                <th className="px-3 py-2 font-semibold">สถานะความพร้อม</th>
                <th className="py-2 pl-3 font-semibold">จุดที่ควรเร่งเพิ่ม</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70">
              {readinessList.map((row) => {
                const statusColor =
                  row.status === 'ready'
                    ? 'text-emerald-700'
                    : row.status === 'close'
                      ? 'text-amber-700'
                      : row.status === 'needs_focus'
                        ? 'text-rose-700'
                        : 'text-slate-500';
                return (
                  <tr key={row.id} className="align-top">
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900">{row.titleTh}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">{row.subtitleTh}</div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                      {row.weightedScorePct !== null ? `${row.weightedScorePct}%` : '—'}
                      {row.totalAttempts > 0 && (
                        <div className="font-sans text-[11px] font-normal text-slate-500">
                          ครบ {row.coveredSubjects}/{row.totalSubjects} วิชา · {row.totalAttempts} ข้อ
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-700 tabular-nums">
                      {row.targetPassPct}%
                      {row.gapPct !== null && (
                        <div
                          className={`text-[11px] font-semibold ${
                            row.gapPct >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {row.gapPct >= 0 ? `+${row.gapPct}%` : `${row.gapPct}%`}
                        </div>
                      )}
                    </td>
                    <td className={`px-3 py-2.5 font-semibold ${statusColor}`}>
                      {row.statusLabelTh}
                    </td>
                    <td className="py-2.5 pl-3 text-slate-600">{row.focusHintTh}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <PrintableExamModal
        open={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        db={db}
        defaultPreset={selectedBlueprint.id}
        defaultGradeLevel={gradeLevel}
      />
    </section>
  );
};
