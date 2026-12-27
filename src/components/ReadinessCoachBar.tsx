import React, { useMemo } from 'react';
import { CalendarClock, Flame, Play, Target } from 'lucide-react';
import type { AppDatabase } from '../types/exam';
import { buildReadinessCoachSummary } from '../lib/readinessCoachEngine';

interface ReadinessCoachBarProps {
  db: AppDatabase;
  onStartTargetedDrill?: (title: string, questionIds: string[]) => void;
}

export const ReadinessCoachBar: React.FC<ReadinessCoachBarProps> = ({
  db,
  onStartTargetedDrill,
}) => {
  const coach = useMemo(() => buildReadinessCoachSummary(db), [db]);

  const barTone =
    coach.paceStatus === 'on_track'
      ? 'bg-emerald-600'
      : coach.paceStatus === 'building'
        ? 'bg-[#0F4C81]'
        : 'bg-amber-500';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F4C81]">
              <CalendarClock className="h-4 w-4" />
              โค้ชจังหวะการฝึก & นับถอยหลังสอบ ม.1
            </span>
            {coach.daysUntilExam !== null && coach.daysUntilExam > 0 && (
              <>
                <span className="text-slate-300">·</span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  D-{coach.daysUntilExam} วัน
                </span>
              </>
            )}
            <span className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1 font-mono text-slate-600 tabular-nums">
              <Flame className="h-3.5 w-3.5 text-amber-500" />
              ฝึก {coach.activeDaysLast7}/7 วันล่าสุด
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{coach.paceHeadline}</p>
        </div>

        <div className="w-full sm:w-52">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
            <span>เป้าหมาย 7 วัน</span>
            <span className="font-mono font-semibold text-slate-900 tabular-nums">
              {coach.questionsLast7Days}/{coach.weeklyGoalQuestions} ข้อ ({coach.weeklyPacePct}%)
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all ${barTone}`}
              style={{ width: `${coach.weeklyPacePct}%` }}
            />
          </div>
        </div>
      </div>

      {coach.highRoiTopics.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Target className="h-3.5 w-3.5 text-[#0F4C81]" />
            บทเรียนที่ซ่อมแล้วคะแนนขึ้นเร็วที่สุด (กดเริ่มฝึกได้ทันที)
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {coach.highRoiTopics.map((item) => (
              <div
                key={`${item.subject}-${item.topic}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-slate-900">
                    {item.subjectNameTh} · {item.topic}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                    แม่นยำ {item.accuracyPct}% (จาก {item.attempted} ข้อ)
                  </div>
                </div>
                {onStartTargetedDrill && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartTargetedDrill(
                        `ซ่อมบทเร่งด่วน: ${item.subjectNameTh} — ${item.topic}`,
                        item.questionIds
                      )
                    }
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-[#0F4C81] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                  >
                    <Play className="h-3 w-3" />
                    ฝึก {item.questionIds.length} ข้อ
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
