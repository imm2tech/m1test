
import React, { useEffect, useState } from 'react';
import { adminFetchProblemReports, adminFetchProblemScreenshot, adminUpdateProblemReport, type ProblemReport } from '../lib/problemReportClient';
import { collapseDuplicatedProblemMessage } from '../lib/problemReportText';
const LABELS: Record<string, string> = { wrong_question: 'โจทย์ผิด', wrong_choices: 'ตัวเลือกผิด', wrong_image: 'ภาพไม่ตรง', no_audio: 'เสียงไม่ออก', cannot_click: 'กดไม่ได้', slow_loading: 'โหลดช้า', other: 'อื่น ๆ' };
export const AdminProblemReportsPanel: React.FC = () => {
  const [filter, setFilter] = useState(''); const [reports, setReports] = useState<ProblemReport[]>([]);
  const [replies, setReplies] = useState<Record<string, string>>({}); const [images, setImages] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const load = async () => { try { setReports((await adminFetchProblemReports(filter)).reports); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'โหลดรายการไม่สำเร็จ'); } };
  useEffect(() => { void load(); }, [filter]);
  const update = async (r: ProblemReport, status: ProblemReport['status']) => { await adminUpdateProblemReport(r.id, status, replies[r.id] ?? r.admin_reply ?? ''); await load(); };
  const newCount = reports.filter((r) => r.status === 'new').length;
  return <section className="rounded-2xl border border-amber-200 bg-white p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-900">ปัญหาที่เด็กแจ้ง{newCount > 0 && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">ใหม่ {newCount} รายการ</span>}</h3>
    <p className="text-xs text-slate-500">รายการใหม่มาก่อน กรอง อ่าน แก้แล้ว และตอบกลับเด็กได้</p></div>
    <select value={filter} onChange={(e) => setFilter(e.target.value)} className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold">
      <option value="">ทั้งหมด</option><option value="new">ใหม่</option><option value="read">อ่านแล้ว</option><option value="resolved">แก้แล้ว</option></select></div>
    {error && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</div>}
    <div className="mt-4 space-y-3">{reports.length === 0 && <div className="text-xs text-slate-500">ยังไม่มีรายการในตัวกรองนี้</div>}
    {reports.map((r) => <article key={r.id} className="rounded-xl border border-slate-200 p-4 text-xs text-slate-700">
      <div className="flex flex-wrap justify-between gap-2"><strong className="text-slate-900">{LABELS[r.category] || r.category} · {r.student_name || r.username} {r.grade_level ? `(${r.grade_level})` : ''}</strong>
      <span>{r.status === 'new' ? 'ใหม่' : r.status === 'read' ? 'อ่านแล้ว' : 'แก้แล้ว'} · {new Date(r.created_at).toLocaleString('th-TH')}</span></div>
      <div className="mt-1 text-slate-500">หน้า {r.page_label || '-'} · ชุด {r.session_id || '-'} · ข้อ {r.question_id || '-'}</div>
      {r.message && <p className="mt-2 whitespace-pre-wrap">{collapseDuplicatedProblemMessage(r.message)}</p>}
      {Boolean(r.has_screenshot) && !images[r.id] && <button type="button" className="mt-2 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold" onClick={() => void adminFetchProblemScreenshot(r.id).then((x) => setImages((p) => ({ ...p, [r.id]: x.screenshotDataUrl })))}>เปิดภาพหน้าจอ</button>}
      {images[r.id] && <img src={images[r.id]} alt="ภาพหน้าจอที่เด็กแนบ" className="mt-3 max-h-96 w-full rounded-xl border border-slate-200 object-contain" />}
      <textarea value={replies[r.id] ?? r.admin_reply ?? ''} rows={2} placeholder="ตอบกลับเด็กสั้น ๆ" onChange={(e) => setReplies((p) => ({ ...p, [r.id]: e.target.value.slice(0, 500) }))} className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-[#0F4C81]" />
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" onClick={() => void update(r, 'read')} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold">อ่านแล้ว</button>
      <button type="button" onClick={() => void update(r, 'resolved')} className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white">แก้แล้ว / ส่งคำตอบ</button></div>
    </article>)}</div></section>;
};
