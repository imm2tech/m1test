import React, { useState } from 'react';
import {
  BookOpen,
  Brain,
  CalendarClock,
  ClipboardList,
  Landmark,
  RefreshCw,
  Target,
} from 'lucide-react';
import type { AppDatabase, GradeLevel } from '../types/exam';
import { normalizeGradeLevel } from '../types/exam';
import { FORMULA_FLASHCARDS } from '../lib/learningSuiteTypes';
import type {
  StudentAssignmentView,
  UserLearningSuiteProgress,
} from '../lib/learningSuiteTypes';
import { StudentAssignmentsPanel } from '../components/learning/StudentAssignmentsPanel';
import { FormulaAndSprintPanel } from '../components/learning/FormulaAndSprintPanel';
import { SmartMistakeFixerPanel } from '../components/learning/SmartMistakeFixerPanel';
import { ThaiSocialFunLabPanel } from '../components/learning/ThaiSocialFunLabPanel';
import { AptitudeFunLabPanel } from '../components/learning/AptitudeFunLabPanel';
import { Sprint30CampaignPanel } from '../components/learning/Sprint30CampaignPanel';

interface LearningBoosterHubViewProps {
  userId: string;
  db: AppDatabase;
  studentGradeLevel?: GradeLevel;
  progress: UserLearningSuiteProgress;
  assignments: StudentAssignmentView[];
  loading: boolean;
  onProgressChange: (next: UserLearningSuiteProgress) => void;
  onRefreshSuite: () => Promise<void>;
}

type BoosterTab =
  | 'sprint30'
  | 'assignments'
  | 'formulas_sprint'
  | 'mistake_fixer'
  | 'thai_social_lab'
  | 'aptitude_lab';

export const LearningBoosterHubView: React.FC<LearningBoosterHubViewProps> = ({
  userId,
  db,
  studentGradeLevel,
  progress,
  assignments,
  loading,
  onProgressChange,
  onRefreshSuite,
}) => {
  const isP4 = (studentGradeLevel ?? normalizeGradeLevel(db.profile.grade)) === 'P4';
  const pendingHwCount = assignments.filter((a) => !a.submission?.passed).length;
  const sprint30PassedDays = Object.values(progress.sprint30Records || {}).filter((r) => r.stars >= 1).length;
  const [tab, setTab] = useState<BoosterTab>(
    pendingHwCount > 0 || isP4 ? 'assignments' : 'sprint30'
  );

  return (
    <div className="space-y-5">
      {/* Header & Summary Metrics */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              การบ้านรายวัน · คลังสูตร · คิดเลขเร็ว & ติวซ่อมข้อผิด
            </h1>
            <p className="mt-1 text-xs text-slate-600">
              {isP4 ? 'เครื่องมือเสริมความแม่นยำประจำวันระดับ ป.4 — ทำการบ้านที่ผู้ดูแลสั่ง ท่องสูตรแบบการ์ดพลิก ฝึกคิดเลขในใจ 2 นาที และแก้ข้อที่เคยผิดซ้ำจนแม่น' : 'เครื่องมือเสริมความแม่นยำประจำวันสำหรับสอบเข้า ม.1 — ทำการบ้านที่ผู้ดูแลสั่ง ท่องสูตรแบบการ์ดพลิก ฝึกคิดเลขในใจ 2 นาที และแก้ข้อที่เคยผิดซ้ำจนแม่น'}
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefreshSuite()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            อัปเดตข้อมูล
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono tabular-nums">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-slate-500">การบ้านรอส่ง</div>
            <div
              className={`mt-0.5 text-lg font-bold ${
                pendingHwCount > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {pendingHwCount} รายการ
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-slate-500">จำการ์ดสูตรแล้ว</div>
            <div className="mt-0.5 text-lg font-bold text-[#0F4C81]">
              {progress.masteredFlashcardIds.length}/{FORMULA_FLASHCARDS.length}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-slate-500">สถิติคิดเลขเร็ว 2 นาที</div>
            <div className="mt-0.5 text-lg font-bold text-slate-900">
              {progress.mentalMathBestScore} ข้อ
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-slate-500">ปิดจุดอ่อนถาวร (2x)</div>
            <div className="mt-0.5 text-lg font-bold text-emerald-700">
              {progress.graduatedMistakeIds.length} ข้อ
            </div>
          </div>
        </div>

        {/* Clean Segmented Sub-tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
          {!isP4 && (
          <button
            type="button"
            onClick={() => setTab('sprint30')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'sprint30'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarClock className="h-4 w-4 text-[#0F4C81]" />
            ภารกิจ 30 วัน ม.1 &amp; O-NET ({sprint30PassedDays}/30)
          </button>
          )}
          <button
            type="button"
            onClick={() => setTab('assignments')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'assignments'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardList className="h-4 w-4 text-[#0F4C81]" />
            การบ้านรายวัน {pendingHwCount > 0 ? `(รอส่ง ${pendingHwCount})` : `(${assignments.length})`}
          </button>
          <button
            type="button"
            onClick={() => setTab('formulas_sprint')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'formulas_sprint'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="h-4 w-4 text-[#0F4C81]" />
            การ์ดสูตร & คิดเลขเร็ว 2 นาที
          </button>
          <button
            type="button"
            onClick={() => setTab('mistake_fixer')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'mistake_fixer'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Target className="h-4 w-4 text-emerald-700" />
            ติวซ่อมข้อผิดอัตโนมัติ (2x)
          </button>
          <button
            type="button"
            onClick={() => setTab('thai_social_lab')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'thai_social_lab'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Landmark className="h-4 w-4 text-amber-700" />
            Fun Lab ไทย–สังคม
          </button>
          <button
            type="button"
            onClick={() => setTab('aptitude_lab')}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === 'aptitude_lab'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Brain className="h-4 w-4 text-indigo-700" />
            Fun Lab เชาวน์ปัญญา
          </button>
        </div>
      </div>

      {!isP4 && tab === 'sprint30' && (
        <Sprint30CampaignPanel
          userId={userId}
          initialRecords={progress.sprint30Records}
          progress={progress}
          onProgressChange={onProgressChange}
        />
      )}

      {tab === 'assignments' && (
        <StudentAssignmentsPanel
          userId={userId}
          db={db}
          studentGradeLevel={studentGradeLevel}
          assignments={assignments}
          onRefreshSuite={onRefreshSuite}
          onOpenMistakeFixer={() => setTab('mistake_fixer')}
        />
      )}

      {tab === 'formulas_sprint' && (
        <FormulaAndSprintPanel
          userId={userId}
          progress={progress}
          onProgressChange={onProgressChange}
        />
      )}

      {tab === 'mistake_fixer' && (
        <SmartMistakeFixerPanel
          userId={userId}
          db={db}
          progress={progress}
          onProgressChange={onProgressChange}
        />
      )}

      {tab === 'thai_social_lab' && (
        <ThaiSocialFunLabPanel userId={userId} db={db} />
      )}

      {tab === 'aptitude_lab' && (
        <AptitudeFunLabPanel userId={userId} db={db} />
      )}
    </div>
  );
};
