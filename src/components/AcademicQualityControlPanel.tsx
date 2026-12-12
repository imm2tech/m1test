import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  Filter,
  Image as ImageIcon,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AcademicQcStatus,
  CHOICE_LABELS,
  DIFFICULTY_LABELS,
  DIFFICULTY_ORDER,
  Difficulty,
  IllustrationType,
  Question,
  SUBJECT_MAP,
  SUBJECTS,
  SubjectKey,
} from '../types/exam';
import {
  AcademicQcFlaggedItem,
  AcademicQcSummaryReport,
  fetchAdminQcReport,
  fetchAdminQuestionById,
  revalidateAdminQuestions,
  saveAdminQuestion,
  updateAdminQuestionQcStatus,
} from '../lib/secureExamClient';
import { QuestionIllustration } from './QuestionIllustration';

const ILLUSTRATION_TYPES: IllustrationType[] = [
  'none',
  'geometry',
  'bar_model',
  'fraction_number_line',
  'science_experiment',
  'circuit',
  'human_body',
  'chart_table',
  'map_timeline',
  'english_scene',
  'thai_reading',
  'aptitude_pattern',
];

const QC_STATUS_BADGE: Record<AcademicQcStatus, { label: string; cls: string }> = {
  AUTO_VALIDATED: { label: 'AUTO_VALIDATED', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  APPROVED: { label: 'APPROVED', cls: 'bg-sky-50 text-[#0F4C81] border-sky-200' },
  PUBLISHED: { label: 'PUBLISHED', cls: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  REVIEW_REQUIRED: { label: 'REVIEW_REQUIRED', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  DRAFT: { label: 'DRAFT', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  REJECTED: { label: 'REJECTED (BLOCKED)', cls: 'bg-red-50 text-red-700 border-red-200' },
};

export const AcademicQualityControlPanel: React.FC = () => {
  const [report, setReport] = useState<AcademicQcSummaryReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Table Filters
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState<SubjectKey | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<AcademicQcStatus | 'all' | 'flagged'>('all');
  const [illustratedOnly, setIllustratedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;

  // Preview & Edit Modal state
  const [editingQuestion, setEditingQuestion] = useState<Question | null>(null);
  const [editingQc, setEditingQc] = useState<AcademicQcFlaggedItem | null>(null);
  const [illustrationJsonDraft, setIllustrationJsonDraft] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  const loadReport = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminQcReport(forceRefresh);
      setReport(res.report);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายงาน Academic Quality Control ได้');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(false);
  }, [loadReport]);

  const handleRevalidateAll = async () => {
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await revalidateAdminQuestions();
      setReport(res.report);
      setNotice(
        `ตรวจสอบคุณภาพข้อสอบทั้ง ${res.report.totalQuestions} ข้อเรียบร้อยแล้ว · ผ่าน/พร้อมสอบ ${res.report.approvedForExamCount} ข้อ · ถูกบล็อก ${res.report.blockedFromExamCount} ข้อ`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบซ้ำทั้งคลังข้อสอบได้');
    } finally {
      setBusyAction(false);
    }
  };

  const handleOpenPreview = async (questionId: string) => {
    setModalError(null);
    setModalBusy(true);
    try {
      const res = await fetchAdminQuestionById(questionId);
      setEditingQuestion(res.question);
      setEditingQc(res.qcResult);
      setIllustrationJsonDraft(
        res.question.illustration_data ? JSON.stringify(res.question.illustration_data, null, 2) : ''
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดรายละเอียดข้อสอบไม่สำเร็จ');
    } finally {
      setModalBusy(false);
    }
  };

  const handleQuickQcStatus = async (questionId: string, nextStatus: AcademicQcStatus) => {
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      await updateAdminQuestionQcStatus(
        questionId,
        nextStatus,
        nextStatus === 'APPROVED'
          ? 'Approved by academic reviewer in Academic Quality Control Center'
          : nextStatus === 'REJECTED'
            ? 'Rejected & blocked from exam pools by academic reviewer'
            : `Updated status to ${nextStatus}`
      );
      await loadReport(true);
      if (editingQuestion && editingQuestion.id === questionId) {
        const refreshed = await fetchAdminQuestionById(questionId);
        setEditingQuestion(refreshed.question);
        setEditingQc(refreshed.qcResult);
      }
      setNotice(
        nextStatus === 'REJECTED'
          ? `ระงับและบล็อกข้อสอบ ${questionId} จากระบบสอบทั้งหมดแล้ว`
          : `อัปเดตสถานะข้อสอบ ${questionId} เป็น ${nextStatus} เรียบร้อยแล้ว`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'อัปเดตสถานะ QC ไม่สำเร็จ');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveAndRevalidateModal = async () => {
    if (!editingQuestion) return;
    setModalBusy(true);
    setModalError(null);
    try {
      let parsedIllData: Record<string, unknown> | undefined = undefined;
      if (editingQuestion.illustration_type && editingQuestion.illustration_type !== 'none') {
        if (!illustrationJsonDraft.trim()) {
          throw new Error('กรุณาระบุ JSON ของ illustration_data หรือเปลี่ยนประเภทภาพเป็น none');
        }
        parsedIllData = JSON.parse(illustrationJsonDraft) as Record<string, unknown>;
      }

      const payload: Question = {
        ...editingQuestion,
        illustration_data: parsedIllData,
      };
      await saveAdminQuestion(payload);
      const reval = await revalidateAdminQuestions(editingQuestion.id);
      setReport(reval.report);
      const refreshed = await fetchAdminQuestionById(editingQuestion.id);
      setEditingQuestion(refreshed.question);
      setEditingQc(refreshed.qcResult);
      setNotice(`บันทึกและตรวจสอบข้อสอบ ${refreshed.question.code} ซ้ำเรียบร้อยแล้ว (${refreshed.qcResult.status})`);
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'บันทึกข้อสอบไม่สำเร็จ');
    } finally {
      setModalBusy(false);
    }
  };

  const filteredItems = useMemo(() => {
    const all = report?.allItems ?? [];
    const kw = search.trim().toLowerCase();
    return all.filter((item) => {
      if (subjectFilter !== 'all' && item.subject !== subjectFilter) return false;
      if (statusFilter === 'flagged') {
        if (item.flags.length === 0 && item.status !== 'REJECTED') return false;
      } else if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (illustratedOnly && (!item.illustrationType || item.illustrationType === 'none')) {
        return false;
      }
      if (kw) {
        const hay = `${item.code} ${item.questionId} ${item.topic} ${item.subtopic} ${item.templateId} ${item.flags.join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [report, search, subjectFilter, statusFilter, illustratedOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const pagedItems = filteredItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [search, subjectFilter, statusFilter, illustratedOnly]);

  const previewIllData = useMemo(() => {
    if (!editingQuestion || !editingQuestion.illustration_type || editingQuestion.illustration_type === 'none') {
      return undefined;
    }
    try {
      return JSON.parse(illustrationJsonDraft) as Record<string, unknown>;
    } catch {
      return undefined;
    }
  }, [editingQuestion, illustrationJsonDraft]);

  return (
    <div className="space-y-6">
      {/* Header + Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#0F4C81]" />
              <h2 className="text-base font-bold text-slate-900">
                ACADEMIC QUALITY CONTROL — ศูนย์ตรวจสอบคุณภาพทางวิชาการและแผนภาพ (V3.0.5)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              ตรวจสอบความสอดคล้องของวิชา หัวข้อ หัวข้อย่อย แผนภาพ SVG ตัวเลขคำนวณ และข้อสอบซ้ำ · ข้อสอบที่ไม่ผ่านเกณฑ์ (REJECTED) จะถูกบล็อกจากการสุ่มเข้าชุดสอบโดยอัตโนมัติ
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || busyAction}
              onClick={() => void loadReport(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              รีเฟรชรายงาน
            </button>
            <button
              type="button"
              disabled={loading || busyAction}
              onClick={() => void handleRevalidateAll()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {busyAction ? 'กำลังตรวจสอบทั้งคลัง...' : 'Revalidate All 600 Questions'}
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            {notice}
          </div>
        )}

        {/* Phase 5 Required 11 Metrics + Exam Eligibility Summary */}
        {report && (
          <>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-[11px] text-slate-500">ข้อสอบทั้งหมด</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {report.totalQuestions}
                </div>
                <div className="mt-0.5 text-[10px] text-emerald-700">
                  พร้อมสอบ {report.approvedForExamCount} · บล็อก {report.blockedFromExamCount}
                </div>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <div className="text-[11px] text-emerald-800">ผ่านการตรวจสอบ (Validated)</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {report.validatedQuestions}
                </div>
                <div className="mt-0.5 text-[10px] text-emerald-700">
                  Auto {report.byStatus.AUTO_VALIDATED} · SME {report.byStatus.APPROVED + report.byStatus.PUBLISHED}
                </div>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <div className="text-[11px] text-amber-800">รอผู้เชี่ยวชาญตรวจ (Review)</div>
                <div className="mt-1 font-mono text-xl font-bold text-amber-800 tabular-nums">
                  {report.reviewRequiredQuestions}
                </div>
                <div className="mt-0.5 text-[10px] text-amber-700">
                  ข้อสอบเชิงแนวคิด/ภาษา
                </div>
              </div>
              <div className={`rounded-lg border p-3 ${report.incorrectAnswers > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">เฉลยผิด (Incorrect Answers)</div>
                <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${report.incorrectAnswers > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                  {report.incorrectAnswers}
                </div>
              </div>
              <div className={`rounded-lg border p-3 ${report.incorrectExplanations > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">คำอธิบายผิด (Explanations)</div>
                <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${report.incorrectExplanations > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                  {report.incorrectExplanations}
                </div>
              </div>
              <div className={`rounded-lg border p-3 ${report.illustrationMismatches > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">ภาพไม่ตรงโจทย์ (Mismatches)</div>
                <div className={`mt-1 font-mono text-xl font-bold tabular-nums ${report.illustrationMismatches > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                  {report.illustrationMismatches}
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className={`rounded-lg border px-3 py-2.5 ${report.incorrectTopics > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">หัวข้อไม่ตรง (Topics)</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {report.incorrectTopics}
                </div>
              </div>
              <div className={`rounded-lg border px-3 py-2.5 ${report.incorrectSubtopics > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">หัวข้อย่อยไม่ตรง (Subtopics)</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {report.incorrectSubtopics}
                </div>
              </div>
              <div className={`rounded-lg border px-3 py-2.5 ${report.duplicateQuestions > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">ข้อสอบซ้ำ (Duplicates)</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {report.duplicateQuestions}
                </div>
              </div>
              <div className={`rounded-lg border px-3 py-2.5 ${report.nearDuplicateQuestions > 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">ใกล้เคียงซ้ำ (Near-Dup)</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {report.nearDuplicateQuestions}
                </div>
              </div>
              <div className={`rounded-lg border px-3 py-2.5 ${report.invalidDifficulties > 0 ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
                <div className="text-[11px] text-slate-500">ระดับความยากผิดพลาด</div>
                <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                  {report.invalidDifficulties}
                </div>
              </div>
            </div>

            {/* Honest Disclosure Banner */}
            <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50/60 px-4 py-3 text-xs leading-relaxed text-slate-700">
              <span className="font-semibold text-[#0F4C81]">มาตรฐานการตรวจรับรองความถูกต้อง: </span>
              {report.honestDisclosure}
            </div>
          </>
        )}
      </div>

      {/* Filterable Question Audit Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Filter className="h-4 w-4 text-[#0F4C81]" />
            รายการตรวจสอบรายข้อ ({filteredItems.length} ข้อ)
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหารหัสข้อสอบ / หัวข้อ / เทมเพลต..."
                className="min-h-[36px] rounded-lg border border-slate-200 bg-slate-50 py-1 pr-3 pl-8 text-xs outline-none focus:border-[#0F4C81] focus:bg-white"
              />
            </div>

            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value as SubjectKey | 'all')}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800"
            >
              <option value="all">ทุกวิชา (6 วิชา)</option>
              {SUBJECTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.nameTh}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as AcademicQcStatus | 'all' | 'flagged')}
              className="min-h-[36px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800"
            >
              <option value="all">ทุกสถานะ QC</option>
              <option value="flagged">เฉพาะที่มีคำเตือน / REJECTED</option>
              <option value="AUTO_VALIDATED">AUTO_VALIDATED</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REVIEW_REQUIRED">REVIEW_REQUIRED</option>
              <option value="REJECTED">REJECTED (ถูกบล็อก)</option>
            </select>

            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={illustratedOnly}
                onChange={(e) => setIllustratedOnly(e.target.checked)}
                className="rounded border-slate-300"
              />
              <ImageIcon className="h-3.5 w-3.5 text-[#0F4C81]" />
              เฉพาะข้อที่มีภาพประกอบ
            </label>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3 py-2.5">รหัส / วิชา</th>
                <th className="px-3 py-2.5">หัวข้อ / หัวข้อย่อย</th>
                <th className="px-3 py-2.5">เทมเพลต / ภาพประกอบ</th>
                <th className="px-3 py-2.5">สถานะ QC</th>
                <th className="px-3 py-2.5">หลักฐานการตรวจสอบ / คำเตือน</th>
                <th className="px-3 py-2.5 text-right">การจัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedItems.map((item) => {
                const badge = QC_STATUS_BADGE[item.status] ?? QC_STATUS_BADGE.REVIEW_REQUIRED;
                return (
                  <tr key={item.questionId} className={item.status === 'REJECTED' ? 'bg-red-50/40' : ''}>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-mono font-bold text-slate-900">{item.code}</div>
                      <div className="text-[11px] text-slate-500">
                        {SUBJECT_MAP[item.subject]?.nameTh ?? item.subject} · {DIFFICULTY_LABELS[item.difficulty]}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-medium text-slate-900">{item.topic}</div>
                      <div className="text-[11px] text-slate-500">{item.subtopic}</div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className="font-mono text-[11px] text-slate-700">{item.templateId}</div>
                      <div className="mt-0.5 text-[11px]">
                        {item.diagramConsistent ? (
                          <span className="text-emerald-700">Semantic OK</span>
                        ) : (
                          <span className="font-semibold text-red-700">Mismatch!</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <span className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 align-top max-w-xs">
                      <div className="text-[11px] text-slate-700">{item.validatorEvidence}</div>
                      {item.flags.length > 0 && (
                        <div className="mt-1 space-y-0.5">
                          {item.flags.map((f, idx) => (
                            <div key={idx} className="flex items-start gap-1 text-[11px] font-medium text-red-700">
                              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                              <span>{f}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 align-top text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleOpenPreview(item.questionId)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          ตรวจ/แก้ไข
                        </button>
                        {item.status !== 'APPROVED' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleQuickQcStatus(item.questionId, 'APPROVED')}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                            title="อนุมัติข้อสอบ"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {item.status !== 'REJECTED' && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleQuickQcStatus(item.questionId, 'REJECTED')}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                            title="ระงับและบล็อกจากการสอบ"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pagedItems.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    ไม่พบข้อสอบที่ตรงกับเงื่อนไขการกรอง
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
          <span>
            หน้า {page} / {totalPages} (แสดง {pagedItems.length} จาก {filteredItems.length} ข้อ)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ก่อนหน้า
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              ถัดไป
            </button>
          </div>
        </div>
      </div>

      {/* Preview & Edit Modal */}
      {editingQuestion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#0F4C81]">
                    {editingQuestion.code}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                    {SUBJECT_MAP[editingQuestion.subject]?.nameTh}
                  </span>
                  {editingQc && (
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        (QC_STATUS_BADGE[editingQc.status] ?? QC_STATUS_BADGE.REVIEW_REQUIRED).cls
                      }`}
                    >
                      {editingQc.status}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  ตรวจสอบโจทย์ ตัวเลือก เฉลย แผนภาพ SVG และบันทึกเพื่อตรวจซ้ำด้วย Semantic QC Engine
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingQuestion(null);
                  setEditingQc(null);
                  setModalError(null);
                }}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {modalError && (
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Left Column: Editable Academic Metadata & Stem */}
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">หัวข้อ (Topic)</label>
                    <input
                      value={editingQuestion.topic}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, topic: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">หัวข้อย่อย (Subtopic)</label>
                    <input
                      value={editingQuestion.subtopic}
                      onChange={(e) =>
                        setEditingQuestion({ ...editingQuestion, subtopic: e.target.value })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">ระดับความยาก</label>
                    <select
                      value={editingQuestion.difficulty}
                      onChange={(e) =>
                        setEditingQuestion({
                          ...editingQuestion,
                          difficulty: e.target.value as Difficulty,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {DIFFICULTY_ORDER.map((d) => (
                        <option key={d} value={d}>
                          {d} ({DIFFICULTY_LABELS[d]})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">ประเภทภาพประกอบ</label>
                    <select
                      value={editingQuestion.illustration_type ?? 'none'}
                      onChange={(e) =>
                        setEditingQuestion({
                          ...editingQuestion,
                          illustration_type: e.target.value as IllustrationType,
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                    >
                      {ILLUSTRATION_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">โจทย์คำถาม</label>
                  <textarea
                    rows={3}
                    value={editingQuestion.question}
                    onChange={(e) =>
                      setEditingQuestion({ ...editingQuestion, question: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed text-slate-900"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    ตัวเลือก (เลือกปุ่มวงกลมหน้าข้อที่ถูกต้อง)
                  </label>
                  {editingQuestion.choices.map((ch, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="correctIdx"
                        checked={editingQuestion.correctIndex === idx}
                        onChange={() =>
                          setEditingQuestion({
                            ...editingQuestion,
                            correctIndex: idx as 0 | 1 | 2 | 3,
                          })
                        }
                      />
                      <span className="w-5 font-mono text-xs font-bold text-slate-600">
                        {CHOICE_LABELS[idx]}
                      </span>
                      <input
                        value={ch}
                        onChange={(e) => {
                          const nextChoices = [...editingQuestion.choices] as [
                            string,
                            string,
                            string,
                            string,
                          ];
                          nextChoices[idx] = e.target.value;
                          setEditingQuestion({ ...editingQuestion, choices: nextChoices });
                        }}
                        className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900"
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700">คำอธิบายเฉลยละเอียด</label>
                  <textarea
                    rows={4}
                    value={editingQuestion.explanation ?? ''}
                    onChange={(e) =>
                      setEditingQuestion({ ...editingQuestion, explanation: e.target.value })
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs leading-relaxed text-slate-900"
                  />
                </div>
              </div>

              {/* Right Column: Live SVG Preview + Illustration JSON + QC Evidence */}
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs font-semibold text-slate-700">
                    ตัวอย่างภาพประกอบ SVG (Live Preview)
                  </div>
                  <div className="mt-3">
                    {editingQuestion.illustration_type &&
                    editingQuestion.illustration_type !== 'none' &&
                    previewIllData ? (
                      <QuestionIllustration
                        type={editingQuestion.illustration_type}
                        data={previewIllData}
                      />
                    ) : (
                      <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-xs text-slate-500">
                        ไม่มีภาพประกอบ (illustration_type: {editingQuestion.illustration_type ?? 'none'})
                      </div>
                    )}
                  </div>
                </div>

                {editingQuestion.illustration_type && editingQuestion.illustration_type !== 'none' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      illustration_data (JSON)
                    </label>
                    <textarea
                      rows={6}
                      value={illustrationJsonDraft}
                      onChange={(e) => setIllustrationJsonDraft(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-900"
                    />
                  </div>
                )}

                {editingQc && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                    <div className="font-semibold text-slate-800">ผลการตรวจสอบ Semantic & Deterministic QC</div>
                    <div className="mt-1 font-mono text-[11px] text-slate-500">
                      Template: {editingQc.templateId}
                    </div>
                    <p className="mt-1 text-slate-700">{editingQc.validatorEvidence}</p>
                    {editingQc.flags.length > 0 && (
                      <ul className="mt-2 list-disc pl-4 text-red-700 space-y-0.5">
                        {editingQc.flags.map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={modalBusy || busyAction}
                  onClick={() => void handleQuickQcStatus(editingQuestion.id, 'APPROVED')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  อนุมัติ (Approve)
                </button>
                <button
                  type="button"
                  disabled={modalBusy || busyAction}
                  onClick={() => void handleQuickQcStatus(editingQuestion.id, 'REJECTED')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                >
                  <Ban className="h-4 w-4" />
                  ระงับ & บล็อกจากการสอบ (Reject)
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingQuestion(null);
                    setEditingQc(null);
                  }}
                  className="min-h-[40px] rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ปิดหน้าต่าง
                </button>
                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={() => void handleSaveAndRevalidateModal()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {modalBusy ? 'กำลังบันทึกและตรวจซ้ำ...' : 'บันทึกและ Revalidate'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
