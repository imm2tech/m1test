import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Lock,
  Printer,
  X,
} from 'lucide-react';
import {
  AppDatabase,
  CHOICE_LABELS,
  GRADE_LEVEL_LABELS,
  GRADE_LEVEL_ORDER,
  GradeLevel,
  SUBJECTS,
  SUBJECT_MAP,
  SubjectKey,
  normalizeGradeLevel,
} from '../types/exam';
import {
  PrintableExamSheetResponse,
  PrintablePreset,
  downloadPrintableExamHtml,
  generatePrintableExamSheet,
} from '../lib/printableExamBuilder';
import { buildSmartRevisionPlan } from '../lib/smartRevisionEngine';
import { QuestionIllustration } from './QuestionIllustration';
import { MathText } from './MathText';

interface PrintableExamModalProps {
  open: boolean;
  onClose: () => void;
  db: AppDatabase;
  defaultPreset?: PrintablePreset;
  defaultSubject?: SubjectKey;
  defaultGradeLevel?: GradeLevel | 'all';
}

type PreviewTab = 'questions' | 'omr' | 'answer_key';

export const PrintableExamModal: React.FC<PrintableExamModalProps> = ({
  open,
  onClose,
  db,
  defaultPreset = 'general_5subj',
  defaultSubject = 'math',
  defaultGradeLevel,
}) => {
  const [preset, setPreset] = useState<PrintablePreset>(defaultPreset);
  const [subject, setSubject] = useState<SubjectKey | 'all'>(defaultSubject);
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(() =>
    defaultGradeLevel && defaultGradeLevel !== 'all'
      ? defaultGradeLevel
      : normalizeGradeLevel(db.profile.grade)
  );
  const [count, setCount] = useState<number>(25);
  const [includeOmrSheet, setIncludeOmrSheet] = useState<boolean>(true);
  const [includeAnswerKey, setIncludeAnswerKey] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [sheet, setSheet] = useState<PrintableExamSheetResponse | null>(null);
  const [activeTab, setActiveTab] = useState<PreviewTab>('questions');
  const questionsContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      const nextGrade =
        defaultGradeLevel && defaultGradeLevel !== 'all'
          ? defaultGradeLevel
          : normalizeGradeLevel(db.profile.grade);
      setGradeLevel(nextGrade);
      setPreset(
        nextGrade === 'P4' && (defaultPreset === 'gifted_smte' || defaultPreset === 'ep_program')
          ? 'general_5subj'
          : defaultPreset
      );
      setSubject(defaultSubject);
      setSheet(null);
      setError('');
    }
  }, [open, defaultPreset, defaultSubject, defaultGradeLevel, db.profile.grade]);

  useEffect(() => {
    if (gradeLevel === 'P4' && (preset === 'gifted_smte' || preset === 'ep_program')) {
      setPreset('general_5subj');
    }
  }, [gradeLevel, preset]);

  const revisionPlan = useMemo(() => buildSmartRevisionPlan(db, 20), [db]);

  if (!open) return null;

  const handleGenerate = async () => {
    setLoading(true);
    setError('');
    try {
      const isWrongPreset = preset === 'wrong_book';
      const ids = isWrongPreset ? revisionPlan.questionIds.slice(0, count) : undefined;
      const response = await generatePrintableExamSheet({
        preset,
        subject: preset === 'custom' ? subject : 'all',
        gradeLevel,
        examTrack: preset === 'gifted_smte' ? 'gifted' : 'all',
        count: isWrongPreset && ids && ids.length > 0 ? ids.length : count,
        includeAnswerKey,
        questionIds: ids && ids.length > 0 ? ids : undefined,
      });
      setSheet(response);
      setActiveTab('questions');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถสร้างชุดข้อสอบพิมพ์ได้');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadHtml = () => {
    if (!sheet) return;
    const renderedIllustrations: Record<string, string> = {};
    if (questionsContainerRef.current) {
      const nodes = questionsContainerRef.current.querySelectorAll<HTMLElement>('[data-print-q-id]');
      nodes.forEach((el) => {
        const qId = el.getAttribute('data-print-q-id');
        const svg = el.querySelector('svg');
        if (qId && svg) {
          renderedIllustrations[qId] = svg.outerHTML;
        }
      });
    }
    downloadPrintableExamHtml(sheet, {
      studentName: db.profile.name,
      targetSchool: db.profile.targetSchool,
      includeOmrSheet,
      includeAnswerKey,
      renderedIllustrations,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5 print:static print:inset-auto print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label="สร้างชุดข้อสอบพิมพ์ลงกระดาษ A4"
    >
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl print:overflow-visible border border-slate-200 bg-white shadow-xl print:max-h-none print:max-w-none print:rounded-none print:border-0 print:shadow-none">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 print:hidden">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0F4C81]">
              <Printer className="h-4 w-4" />
              <span>ระบบพิมพ์ชุดข้อสอบลงกระดาษ A4</span>
            </div>
            <h2 className="mt-0.5 text-base font-bold text-slate-900">
              สร้างกระดาษข้อสอบ + กระดาษคำตอบฝนวงกลม (OMR) + เฉลยแยกหน้า
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Config Bar */}
        <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4 space-y-3 print:hidden">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">รูปแบบชุดข้อสอบ</span>
              <select
                value={preset}
                onChange={(e) => setPreset(e.target.value as PrintablePreset)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                <option value="general_5subj">{gradeLevel === 'P4' ? 'ชุดพื้นฐาน 5 วิชา ป.4' : 'สนามสอบ 5 วิชา (รอบทั่วไป)'}</option>
                {gradeLevel !== 'P4' && (
                  <>
                    <option value="gifted_smte">ห้องเรียนพิเศษ Gifted / SMTE</option>
                    <option value="ep_program">ห้องเรียนพิเศษ EP</option>
                  </>
                )}
                <option value="custom">เลือกพิมพ์รายวิชาเดี่ยว</option>
                <option value="wrong_book">
                  พิมพ์จากชุดทบทวนจุดอ่อน ({revisionPlan.questionIds.length} ข้อ)
                </option>
              </select>
            </label>

            {preset === 'custom' && (
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-slate-700">รายวิชา</span>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value as SubjectKey)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  {SUBJECTS.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.nameTh}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">ระดับชั้น</span>
              <select
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value as GradeLevel)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                {GRADE_LEVEL_ORDER.map((g) => (
                  <option key={g} value={g}>
                    {GRADE_LEVEL_LABELS[g]}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-slate-700">จำนวนข้อสอบ</span>
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                <option value={10}>10 ข้อ (ชุดสั้น)</option>
                <option value={20}>20 ข้อ (ฝึกประจำวัน)</option>
                <option value={25}>25 ข้อ (ชุดมาตรฐาน)</option>
                <option value={40}>{gradeLevel === 'P4' ? '40 ข้อ (ชุดใหญ่ ป.4)' : '40 ข้อ (ครึ่งสนาม Gifted/EP)'}</option>
                <option value={50}>50 ข้อ (ครึ่งสนาม 5 วิชา)</option>
                <option value={100}>100 ข้อ (เต็มสนามสอบ)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeOmrSheet}
                  onChange={(e) => setIncludeOmrSheet(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                />
                <span>แนบกระดาษคำตอบฝนวงกลม (OMR)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={includeAnswerKey}
                  onChange={(e) => setIncludeAnswerKey(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F4C81]"
                />
                <span>แนบแผ่นเฉลยและคำอธิบายแยกหน้า</span>
              </label>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGenerate()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              {loading ? 'กำลังจัดชุดข้อสอบ...' : sheet ? 'สุ่มสร้างชุดใหม่' : 'สร้างชุดข้อสอบพร้อมพิมพ์'}
            </button>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}
          {preset === 'wrong_book' && revisionPlan.questionIds.length === 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              ยังไม่มีข้อที่เคยทำผิดสำหรับชุดทบทวนจุดอ่อน กรุณาเลือกชุดข้อสอบรูปแบบอื่น หรือทำข้อสอบก่อนแล้วกลับมาสร้างชุดทบทวน
            </div>
          )}
        </div>

        {/* Preview Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 print:overflow-visible">
          {!sheet ? (
            <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
              <Printer className="h-9 w-9 text-slate-300" />
              <div className="text-sm font-semibold text-slate-800">
                เลือกเงื่อนไขด้านบน แล้วกด &ldquo;สร้างชุดข้อสอบพร้อมพิมพ์&rdquo;
              </div>
              <p className="max-w-md text-xs text-slate-500">
                ระบบจะดึงข้อสอบจริงจากคลัง 4,020 ข้อ จัดหน้าแบบ A4 พร้อมกระดาษคำตอบฝนวงกลม ก ข ค ง และแยกหน้าเฉลยสำหรับผู้ปกครองตรวจคำตอบได้ทันที
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sheet Summary & Export Actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 print:hidden">
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-slate-900">{sheet.title}</div>
                  <div className="text-xs text-slate-500 font-mono tabular-nums">
                    รหัส {sheet.sheetId} · {sheet.totalQuestions} ข้อ · เวลาแนะนำ {sheet.estimatedMinutes} นาที
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadHtml}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ดาวน์โหลดชุดพิมพ์ A4 (.html)
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    พิมพ์หน้านี้
                  </button>
                </div>
              </div>

              {sheet.answerKeyNoticeTh && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 print:hidden">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>{sheet.answerKeyNoticeTh}</span>
                </div>
              )}

              {/* Preview Tabs */}
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 print:hidden">
                <button
                  type="button"
                  onClick={() => setActiveTab('questions')}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === 'questions'
                      ? 'bg-[#0F4C81] text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  กระดาษข้อสอบ ({sheet.totalQuestions} ข้อ)
                </button>
                {includeOmrSheet && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('omr')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === 'omr'
                        ? 'bg-[#0F4C81] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    กระดาษคำตอบฝนวงกลม (OMR)
                  </button>
                )}
                {includeAnswerKey && sheet.answerKeyIncluded && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('answer_key')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      activeTab === 'answer_key'
                        ? 'bg-[#0F4C81] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    แผ่นเฉลย & คำอธิบาย
                  </button>
                )}
              </div>

              {/* Printable Questions View */}
              <div
                ref={questionsContainerRef}
                className={activeTab === 'questions' ? 'space-y-4' : 'hidden print:block space-y-4'}
              >
                <div className="hidden print:block border-b-2 border-[#0F4C81] pb-2 mb-3">
                  <div className="text-lg font-bold text-slate-900">{sheet.title}</div>
                  <div className="text-xs text-slate-600">
                    ชื่อ-นามสกุล: {db.profile.name || '________________________'} · ระดับชั้น: {GRADE_LEVEL_LABELS[sheet.gradeLevel === 'all' ? gradeLevel : sheet.gradeLevel]} · โรงเรียนเป้าหมาย: {db.profile.targetSchool || '________________________'} · วันที่สอบ: {new Date().toLocaleDateString('th-TH')} · รหัสชุด: {sheet.sheetId} · {sheet.totalQuestions} ข้อ · เวลาแนะนำ {sheet.estimatedMinutes} นาที
                  </div>
                </div>
                {sheet.questions.map((q) => (
                  <article
                    key={q.id}
                    className="border-b border-slate-100 pb-3.5 last:border-b-0 break-inside-avoid"
                  >
                    <div className="text-xs font-semibold text-[#0F4C81]">
                      ข้อที่ {q.number} · {SUBJECT_MAP[q.subject]?.nameTh ?? q.subject} · {q.topic}{' '}
                      <span className="font-mono font-normal text-slate-400">[{q.code}]</span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-sm text-slate-900 leading-relaxed">
                      <MathText text={q.question} />
                    </p>
                    {q.illustration_type && q.illustration_type !== 'none' && q.illustration_data && (
                      <div className="my-2 max-w-md" data-print-q-id={q.id}>
                        <QuestionIllustration
                          type={q.illustration_type}
                          data={q.illustration_data}
                        />
                      </div>
                    )}
                    <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-sm text-slate-800">
                      {q.choices.map((choice, idx) => (
                        <div key={idx} className="flex gap-2">
                          <span className="font-bold text-slate-700">{CHOICE_LABELS[idx]}.</span>
                          <span><MathText text={choice} /></span>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>

              {/* OMR Bubble Sheet View */}
              {includeOmrSheet && (
                <div
                  className={
                    activeTab === 'omr'
                      ? 'space-y-3'
                      : 'hidden print:block print:break-before-page space-y-3 pt-4'
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        กระดาษคำตอบแบบฝนวงกลม (OMR) — {sheet.title}
                      </div>
                      <div className="text-xs text-slate-500">
                        ใช้ดินสอ 2B ฝนวงกลมตัวเลือก ก ข ค หรือ ง ให้เต็มวง
                      </div>
                    </div>
                    <span className="font-mono text-xs text-slate-600">
                      คะแนนที่ได้: ______ / {sheet.totalQuestions}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 sm:grid-cols-2">
                    <div><strong>ชื่อ-นามสกุล:</strong> {db.profile.name || '________________________'}</div>
                    <div><strong>ระดับชั้น:</strong> {GRADE_LEVEL_LABELS[sheet.gradeLevel === 'all' ? gradeLevel : sheet.gradeLevel]}</div>
                    <div><strong>โรงเรียนเป้าหมาย:</strong> {db.profile.targetSchool || '________________________'}</div>
                    <div><strong>วันที่สอบ:</strong> {new Date().toLocaleDateString('th-TH')}</div>
                    <div><strong>รหัสชุด:</strong> {sheet.sheetId}</div>
                    <div>เลขข้อ 1–{sheet.totalQuestions} ตรงกับกระดาษข้อสอบและแผ่นเฉลย</div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2 sm:grid-cols-4">
                    {sheet.questions.map((q) => (
                      <div
                        key={`omr-${q.id}`}
                        className="flex items-center justify-between rounded-lg border border-slate-300 px-2.5 py-1.5"
                      >
                        <span className="font-mono text-xs font-bold text-slate-800 tabular-nums">
                          {q.number}.
                        </span>
                        <div className="flex items-center gap-1.5">
                          {CHOICE_LABELS.map((label) => (
                            <span
                              key={label}
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-500 text-[10px] font-semibold text-slate-700"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Answer Key & Explanations View */}
              {includeAnswerKey && sheet.answerKeyIncluded && (
                <div
                  className={
                    activeTab === 'answer_key'
                      ? 'space-y-4'
                      : 'hidden print:block print:break-before-page space-y-4 pt-4'
                  }
                >
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <div className="text-sm font-bold text-slate-900">
                      แผ่นเฉลยและคำอธิบายละเอียด ({sheet.totalQuestions} ข้อ)
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                    {sheet.questions.map((q) => (
                      <div
                        key={`key-${q.id}`}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono tabular-nums"
                      >
                        <span className="font-semibold text-slate-700">{q.number}.</span>
                        <span className="font-bold text-emerald-700">
                          {typeof q.correctIndex === 'number' ? CHOICE_LABELS[q.correctIndex] : '-'}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-3">
                    {sheet.questions.map((q) => (
                      <div
                        key={`exp-${q.id}`}
                        className="border-b border-slate-100 pb-2.5 last:border-b-0 break-inside-avoid"
                      >
                        <div className="text-xs font-semibold text-[#0F4C81]">
                          ข้อที่ {q.number} [{q.code}] · เฉลย{' '}
                          <span className="text-emerald-700">
                            {typeof q.correctIndex === 'number' ? CHOICE_LABELS[q.correctIndex] : '-'}
                          </span>{' '}
                          · {SUBJECT_MAP[q.subject]?.nameTh ?? q.subject} ({q.topic})
                        </div>
                        <p className="mt-1 whitespace-pre-line text-xs text-slate-700 leading-relaxed">
                          <MathText text={q.explanation || 'ไม่มีคำอธิบายเพิ่มเติม'} />
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
