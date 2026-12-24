import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ClipboardPlus,
  Coins,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  AdminAssignmentsOverviewResponse,
  adminArchiveAssignment,
  adminCreateAssignment,
  adminFetchAssignments,
} from '../lib/learningSuiteClient';
import type { LearningSubjectFilter } from '../lib/learningSuiteTypes';
import { formatDateTimeTh } from '../lib/storageEngine';

const SUBJECT_LABELS: Record<LearningSubjectFilter, string> = {
  math: 'คณิตศาสตร์',
  science: 'วิทยาศาสตร์',
  english: 'ภาษาอังกฤษ',
  thai: 'ภาษาไทย',
  social: 'สังคมศึกษา',
  all: 'รวม 5 วิชา',
};

const QUICK_PRESETS: Array<{
  label: string;
  title: string;
  subject: LearningSubjectFilter;
  topic: string;
  targetQuestions: number;
  targetMinAccuracyPct: number;
  rewardCoins: number;
  noteTh: string;
}> = [
  {
    label: 'คณิต: เศษส่วน & ทศนิยม (10 ข้อ)',
    title: 'การบ้านคณิต: ตะลุยโจทย์เศษส่วนและทศนิยม 10 ข้อ',
    subject: 'math',
    topic: 'เศษส่วน',
    targetQuestions: 10,
    targetMinAccuracyPct: 70,
    rewardCoins: 45,
    noteTh: 'ค่อยๆ แปลงส่วนให้เท่ากันก่อนคำนวณ และตรวจคำตอบทุกข้อครับ',
  },
  {
    label: 'คณิต: ร้อยละ & สมการ (10 ข้อ)',
    title: 'การบ้านคณิต: ร้อยละ บัญญัติไตรยางศ์ และสมการ',
    subject: 'math',
    topic: 'ร้อยละ',
    targetQuestions: 10,
    targetMinAccuracyPct: 70,
    rewardCoins: 50,
    noteTh: 'เน้นอ่านโจทย์หา “ทุน” กับ “ราคาขาย” ให้ชัดก่อนตั้งสมการ',
  },
  {
    label: 'วิทย์: ไฟฟ้า & แรง (10 ข้อ)',
    title: 'การบ้านวิทย์: วงจรไฟฟ้า แรง และความหนาแน่น',
    subject: 'science',
    topic: 'ไฟฟ้า',
    targetQuestions: 10,
    targetMinAccuracyPct: 70,
    rewardCoins: 40,
    noteTh: 'ทบทวนจากห้องทดลองวิทยาศาสตร์สนุกก่อนทำจะได้คะแนนเต็มง่ายขึ้น',
  },
  {
    label: 'รวม 5 วิชา เตรียมสอบ ม.1 (15 ข้อ)',
    title: 'แบบฝึกหัดรวม 5 วิชาประจำวัน (15 ข้อ)',
    subject: 'all',
    topic: '',
    targetQuestions: 15,
    targetMinAccuracyPct: 75,
    rewardCoins: 60,
    noteTh: 'ฝึกความแม่นยำและความเร็วให้สม่ำเสมอทุกวัน',
  },
];

export const AdminAssignmentsPanel: React.FC = () => {
  const [data, setData] = useState<AdminAssignmentsOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState('การบ้านคณิตประจำวัน: ฝึกโจทย์พื้นฐาน 10 ข้อ');
  const [subject, setSubject] = useState<LearningSubjectFilter>('math');
  const [topic, setTopic] = useState('');
  const [targetQuestions, setTargetQuestions] = useState('10');
  const [targetMinAccuracyPct, setTargetMinAccuracyPct] = useState('70');
  const [rewardCoins, setRewardCoins] = useState('45');
  const [dueAt, setDueAt] = useState(() => {
    const d = new Date();
    const ymd = d.toISOString().slice(0, 10);
    return `${ymd}T20:00`;
  });
  const [targetMode, setTargetMode] = useState<'all' | 'selected'>('all');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [noteTh, setNoteTh] = useState('ตั้งใจทำทีละข้อ ไม่ต้องรีบ ถ้าผ่านเกณฑ์รับเหรียญทันที');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetchAssignments();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'โหลดรายการการบ้านไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleStudent = (uid: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetMode === 'selected' && selectedStudentIds.length === 0) {
      setError('กรุณาเลือกนักเรียนอย่างน้อย 1 คน หรือเปลี่ยนเป็น "นักเรียนทั้งหมด"');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await adminCreateAssignment({
        title: title.trim(),
        subject,
        topic: topic.trim(),
        targetQuestions: Number(targetQuestions) || 10,
        targetMinAccuracyPct: Number(targetMinAccuracyPct) || 70,
        rewardCoins: Number(rewardCoins) || 40,
        dueAt,
        targetStudentIds: targetMode === 'selected' ? selectedStudentIds : [],
        noteTh: noteTh.trim(),
      });
      setMessage(`สั่งการบ้าน "${title.trim()}" เรียบร้อยแล้ว นักเรียนจะเห็นงานนี้ทันทีในเมนูการบ้าน`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สร้างการบ้านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  const handleArchive = async (id: string, hwTitle: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await adminArchiveAssignment(id);
      setMessage(`ปิดรับการบ้าน "${hwTitle}" เรียบร้อยแล้ว`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ปิดการบ้านไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Create Assignment Form */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              สั่งการบ้านรายวันให้นักเรียน (รายบุคคล หรือ ทั้งห้อง)
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              กำหนดวิชา หัวข้อ จำนวนข้อ เกณฑ์คะแนนผ่าน และโบนัสเหรียญ เมื่อนักเรียนทำส่งระบบตรวจและอัปเดตสถานะให้ทันที
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadData()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            รีเฟรช
          </button>
        </div>

        {/* Quick Presets */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500">ชุดการบ้านด่วน:</span>
          {QUICK_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setTitle(p.title);
                setSubject(p.subject);
                setTopic(p.topic);
                setTargetQuestions(String(p.targetQuestions));
                setTargetMinAccuracyPct(String(p.targetMinAccuracyPct));
                setRewardCoins(String(p.rewardCoins));
                setNoteTh(p.noteTh);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-[#0F4C81]"
            >
              {p.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
            {error}
          </div>
        )}
        {message && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900">
            {message}
          </div>
        )}

        <form onSubmit={handleCreate} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-6">
            <label className="block text-xs font-semibold text-slate-700">ชื่อการบ้าน</label>
            <input
              type="text"
              required
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">วิชา</label>
            <select
              value={subject}
              onChange={(e) => setSubject(e.target.value as LearningSubjectFilter)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            >
              {(Object.keys(SUBJECT_LABELS) as LearningSubjectFilter[]).map((sk) => (
                <option key={sk} value={sk}>
                  {SUBJECT_LABELS[sk]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">คำค้นหัวข้อ (ไม่บังคับ)</label>
            <input
              type="text"
              maxLength={100}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="เช่น เศษส่วน, ร้อยละ, ไฟฟ้า"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">จำนวนข้อ (3–30)</label>
            <input
              type="number"
              min={3}
              max={30}
              value={targetQuestions}
              onChange={(e) => setTargetQuestions(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">เกณฑ์ผ่านขั้นต่ำ (%)</label>
            <input
              type="number"
              min={50}
              max={100}
              value={targetMinAccuracyPct}
              onChange={(e) => setTargetMinAccuracyPct(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">โบนัสเหรียญเมื่อผ่าน</label>
            <input
              type="number"
              min={10}
              max={300}
              value={rewardCoins}
              onChange={(e) => setRewardCoins(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-semibold text-slate-700">กำหนดส่ง</label>
            <input
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-xs text-slate-900 tabular-nums outline-none focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-12">
            <label className="block text-xs font-semibold text-slate-700">ข้อความฝากถึงนักเรียน</label>
            <input
              type="text"
              maxLength={300}
              value={noteTh}
              onChange={(e) => setNoteTh(e.target.value)}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#0F4C81]"
            />
          </div>

          {/* Target Student Selector */}
          <div className="md:col-span-12 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <Users className="h-4 w-4 text-[#0F4C81]" />
                กลุ่มเป้าหมาย:
              </span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={targetMode === 'all'}
                  onChange={() => setTargetMode('all')}
                />
                <span>นักเรียนทุกคนที่ใช้งานอยู่ ({data?.students.length ?? 0} คน)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={targetMode === 'selected'}
                  onChange={() => setTargetMode('selected')}
                />
                <span>เลือกเฉพาะนักเรียนรายบุคคล</span>
              </label>
            </div>

            {targetMode === 'selected' && data && (
              <div className="flex flex-wrap gap-2">
                {data.students.map((st) => {
                  const checked = selectedStudentIds.includes(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleToggleStudent(st.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        checked
                          ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81] font-semibold'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {checked ? '✓ ' : ''}
                      {st.displayName} (@{st.username})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="md:col-span-12 flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#0F4C81] px-6 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              <ClipboardPlus className="h-4 w-4" />
              {busy ? 'กำลังบันทึก...' : 'ส่งการบ้านให้นักเรียนทันที'}
            </button>
          </div>
        </form>
      </div>

      {/* Assignment Submission Tracker */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h3 className="text-base font-bold text-slate-900">
          ติดตามสถานะการส่งการบ้าน ({data?.assignments.length ?? 0} รายการ)
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          ดูทันทีว่านักเรียนคนไหนส่งแล้ว ได้คะแนนเท่าไร และคนไหนยังไม่ส่ง
        </p>

        {!data || data.assignments.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
            ยังไม่มีการบ้านที่สั่งไว้ ใช้ฟอร์มด้านบนเพื่อสั่งการบ้านชุดแรกได้เลยครับ
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {data.assignments.map((hw) => (
              <div
                key={hw.id}
                className={`rounded-xl border p-4 ${
                  hw.active ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500">
                      <strong className="text-[#0F4C81]">{SUBJECT_LABELS[hw.subject]}</strong> ·{' '}
                      {hw.targetQuestions} ข้อ · ผ่าน {hw.targetMinAccuracyPct}% ·{' '}
                      <span className="inline-flex items-center gap-1 font-mono text-amber-700 tabular-nums">
                        <Coins className="h-3 w-3" />+{hw.rewardCoins} เหรียญ
                      </span>{' '}
                      · {!hw.active && <strong className="text-slate-600">[ปิดรับแล้ว]</strong>}
                    </div>
                    <h4 className="mt-0.5 text-sm font-bold text-slate-900">{hw.title}</h4>
                    <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                      ส่งแล้ว {hw.submittedCount}/{hw.totalAssigned} คน (ผ่านเกณฑ์ {hw.passedCount} คน) ·
                      สร้างเมื่อ {formatDateTimeTh(hw.createdAt)}
                    </div>
                  </div>
                  {hw.active && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleArchive(hw.id, hw.title)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      ปิดรับงาน
                    </button>
                  )}
                </div>

                {/* Submitted & Pending Breakdown */}
                <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 md:grid-cols-2 text-xs">
                  <div>
                    <div className="font-semibold text-emerald-800">
                      ส่งแล้ว ({hw.submissions.length})
                    </div>
                    {hw.submissions.length === 0 ? (
                      <div className="mt-1 text-slate-400">ยังไม่มีผู้ส่งงาน</div>
                    ) : (
                      <ul className="mt-1.5 space-y-1">
                        {hw.submissions.map((sub) => (
                          <li
                            key={sub.id}
                            className="flex items-center justify-between text-[11px] text-slate-700"
                          >
                            <span className="inline-flex items-center gap-1">
                              <CheckCircle2
                                className={`h-3.5 w-3.5 ${
                                  sub.passed ? 'text-emerald-600' : 'text-amber-600'
                                }`}
                              />
                              {sub.studentName || sub.studentId}
                            </span>
                            <span className="font-mono font-semibold tabular-nums">
                              {sub.score}/{sub.totalQuestions} ({sub.accuracyPct}%)
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <div className="font-semibold text-amber-800">
                      ยังไม่ส่ง ({hw.pendingStudents.length})
                    </div>
                    {hw.pendingStudents.length === 0 ? (
                      <div className="mt-1 text-emerald-700">ส่งครบทุกคนแล้ว!</div>
                    ) : (
                      <div className="mt-1.5 text-[11px] text-slate-600 leading-relaxed">
                        {hw.pendingStudents.map((st, idx) => (
                          <span key={st.id}>
                            {idx > 0 && ' · '}
                            {st.displayName} (@{st.username})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
