import React, { useMemo, useRef, useState } from 'react';
import { useExamReconnecting } from '../lib/useExamReconnecting';
import { AlertTriangle, Clock, Loader2, Play, RotateCcw, Sparkles } from 'lucide-react';
import { AppDatabase } from '../types/exam';
import { buildSmartRevisionPlan } from '../lib/smartRevisionEngine';
import { ExamCreateProgressBanner } from './ExamCreateProgressBanner';

interface SmartRevisionCardProps {
  db: AppDatabase;
  onStartTargetedDrill?: (title: string, questionIds: string[]) => Promise<boolean> | boolean | void;
  compact?: boolean;
}

export const SmartRevisionCard: React.FC<SmartRevisionCardProps> = ({
  db,
  onStartTargetedDrill,
  compact = false,
}) => {
  const plan10 = useMemo(() => buildSmartRevisionPlan(db, 10), [db]);
  const plan5 = useMemo(() => buildSmartRevisionPlan(db, 5), [db]);
  const [launching, setLaunching] = useState<10 | 5 | null>(null);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const lastCountRef = useRef<10 | 5>(10);
  const examReconnecting = useExamReconnecting();

  if (!onStartTargetedDrill || plan10.questionIds.length === 0) {
    return null;
  }

  const handleLaunch = async (count: 10 | 5) => {
    if (launching !== null) return;
    const chosen = count === 10 ? plan10 : plan5;
    if (chosen.questionIds.length === 0) {
      setLaunchError('ยังไม่มีข้อจุดอ่อนที่ใช้ได้ กรุณาทำชุดประเมินก่อน');
      return;
    }
    lastCountRef.current = count;
    setLaunching(count);
    setLaunchError(null);
    const title = chosen.isPersonalized
      ? `ทบทวนจุดอ่อนอัตโนมัติประจำวัน (${chosen.questionIds.length} ข้อ)`
      : `ชุดประเมินพื้นฐานอัตโนมัติ (${chosen.questionIds.length} ข้อ)`;
    try {
      const started = await onStartTargetedDrill(title, chosen.questionIds);
      if (started === false) {
        setLaunchError('สร้างชุดจุดอ่อนไม่สำเร็จ เซิร์ฟเวอร์อาจช้าหรือขัดข้องชั่วคราว');
      }
    } catch {
      setLaunchError('สร้างชุดจุดอ่อนไม่สำเร็จ เซิร์ฟเวอร์อาจช้าหรือขัดข้องชั่วคราว');
    } finally {
      setLaunching(null);
    }
  };

  return (
    <section
      className={`rounded-2xl border border-slate-200 bg-white ${
        compact ? 'p-4 sm:p-5' : 'p-5 sm:p-6'
      }`}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold text-[#0F4C81]">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" />
              ทบทวนจุดอ่อนอัตโนมัติรายวัน · Smart Revision
            </span>
            <span className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-600 tabular-nums">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              ประมาณ {plan10.estimatedMinutes} นาที
            </span>
          </div>

          <h2 className="text-base font-bold text-slate-900">
            {plan10.isPersonalized
              ? `ชุดซ่อมจุดอ่อนเฉพาะตัว ${plan10.questionIds.length} ข้อ (คัดจากข้อผิด · ข้อช้า · บทอ่อน)`
              : `ชุดคัดกรองพื้นฐานรายวัน ${plan10.questionIds.length} ข้อ เพื่อจับจุดอ่อนอัตโนมัติ`}
          </h2>

          {/* Unboxed inline tabular breakdown */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 tabular-nums">
            <span>
              ค้างทบทวน{' '}
              <strong className="font-mono text-rose-700">{plan10.counts.dueWrong}</strong> ข้อ
              {plan10.totalDueWrong > plan10.counts.dueWrong && (
                <span className="text-slate-400"> (ค้างรวม {plan10.totalDueWrong})</span>
              )}
            </span>
            <span className="text-slate-300">·</span>
            <span>
              ทำช้าเกินเกณฑ์{' '}
              <strong className="font-mono text-amber-700">{plan10.counts.slowResponse}</strong> ข้อ
            </span>
            <span className="text-slate-300">·</span>
            <span>
              ข้อใหม่จากบทอ่อน{' '}
              <strong className="font-mono text-[#0F4C81]">{plan10.counts.weakTopic}</strong> ข้อ
            </span>
            {plan10.counts.diagnostic > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span>
                  ประเมินพื้นฐาน{' '}
                  <strong className="font-mono text-emerald-700">
                    {plan10.counts.diagnostic}
                  </strong>{' '}
                  ข้อ
                </span>
              </>
            )}
          </div>

          {/* Priority Topics Line */}
          {plan10.priorityTopics.length > 0 && (
            <div className="pt-1 text-xs text-slate-500">
              <span className="font-semibold text-slate-700">หัวข้อลำดับต้น: </span>
              {plan10.priorityTopics
                .map((item) => `${item.subjectNameTh} — ${item.topic} (${item.reasonTh})`)
                .join(' · ')}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={launching !== null}
            onClick={() => void handleLaunch(10)}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B3A63] whitespace-nowrap disabled:cursor-wait disabled:opacity-70"
          >
            {launching === 10 ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {launching === 10 ? (examReconnecting ? 'กำลังเชื่อมต่อใหม่…' : 'กำลังสร้างชุด…') : `เริ่มทบทวนอัตโนมัติ ${plan10.questionIds.length} ข้อ`}
          </button>
          {plan5.questionIds.length >= 5 && plan10.questionIds.length > 5 && (
            <button
              type="button"
              disabled={launching !== null}
              onClick={() => void handleLaunch(5)}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap disabled:cursor-wait disabled:opacity-70"
            >
              {launching === 5 ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5 text-slate-500" />}
              {launching === 5 ? (examReconnecting ? 'กำลังเชื่อมต่อใหม่…' : 'กำลังสร้างชุด…') : 'แบบสั้น 5 ข้อ'}
            </button>
          )}
        </div>
      </div>
      <div className="mt-3">
        <ExamCreateProgressBanner active={launching !== null} />
      </div>
      {launchError && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800" role="alert">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" /> {launchError}
          </span>
          <button
            type="button"
            disabled={launching !== null}
            onClick={() => void handleLaunch(lastCountRef.current)}
            className="font-bold underline disabled:opacity-60"
          >
            ลองใหม่
          </button>
        </div>
      )}
    </section>
  );
};
