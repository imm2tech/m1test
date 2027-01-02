
import React, { useEffect, useState } from 'react';
import { Camera, ImagePlus, Send, Trash2, TriangleAlert, X } from 'lucide-react';
import { domToJpeg } from 'modern-screenshot';
import { fetchMyProblemReports, submitProblemReport, type ProblemCategory, type ProblemReport } from '../lib/problemReportClient';

const CATEGORIES: Array<{ id: ProblemCategory; label: string }> = [
  { id: 'wrong_question', label: 'โจทย์ผิด' }, { id: 'wrong_choices', label: 'ตัวเลือกผิด' },
  { id: 'wrong_image', label: 'ภาพไม่ตรง' }, { id: 'no_audio', label: 'เสียงไม่ออก' },
  { id: 'cannot_click', label: 'กดไม่ได้' }, { id: 'slow_loading', label: 'โหลดช้า' },
  { id: 'other', label: 'อื่น ๆ' },
];

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024;

async function shrink(dataUrl: string, maxWidth = 900, quality = 0.62): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        reject(new Error('ภาพนี้อ่านไม่ได้หรือไฟล์ภาพเสีย กรุณาเลือกภาพอื่น'));
        return;
      }
      const scale = Math.min(1, maxWidth / Math.max(1, img.width));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('ภาพนี้อ่านไม่ได้หรือไฟล์ภาพเสีย กรุณาเลือกภาพอื่น'));
        return;
      }
      ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    // Never pass the raw dataUrl through: a corrupt/forged file must
    // surface as an error here, not be uploaded as-is.
    img.onerror = () => reject(new Error('ภาพนี้อ่านไม่ได้หรือไฟล์ภาพเสีย กรุณาเลือกภาพอื่น'));
    img.src = dataUrl;
  });
}
async function compress(dataUrl: string): Promise<string> {
  let out = await shrink(dataUrl, 900, 0.62);
  if (out.length > 340000) out = await shrink(out, 720, 0.52);
  if (out.length > 340000) out = await shrink(out, 560, 0.42);
  return out;
}

export const ProblemReportButton: React.FC<{ pageLabel: string; sessionId?: string; questionId?: string; isInActiveExam?: boolean }> = ({ pageLabel, sessionId, questionId, isInActiveExam = false }) => {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ProblemCategory>('other');
  const [message, setMessage] = useState('');
  const [screenshot, setScreenshot] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [mine, setMine] = useState<ProblemReport[]>([]);
  useEffect(() => { if (open) void fetchMyProblemReports().then((r) => setMine(r.reports)).catch(() => undefined); }, [open]);

  const capture = async () => {
    setBusy(true); setError('');
    try {
      if (document.querySelector('input[type="password"]')) throw new Error('หน้านี้มีช่องรหัสผ่าน จึงไม่จับภาพอัตโนมัติ เลือกภาพเองได้');
      const vw = Math.max(320, Math.min(1600, window.innerWidth || 1280));
      const vh = Math.max(320, Math.min(1200, window.innerHeight || 720));
      const raw = await domToJpeg(document.getElementById('root') || document.body, {
        quality: 0.62, scale: Math.min(1, 900 / vw), width: vw, height: vh,
        backgroundColor: '#f8fafc', font: false,
        filter: (node) => {
          if (!(node instanceof Element)) return true;
          if (node.getAttribute('data-snapshot-ignore') === 'true') return false;
          if (node.tagName === 'INPUT' && (node as HTMLInputElement).type === 'password') return false;
          return true;
        },
      });
      setScreenshot(await compress(raw));
    } catch (e) { setError(e instanceof Error ? e.message : 'จับภาพไม่สำเร็จ เลือกภาพจากเครื่องแทนได้'); }
    finally { setBusy(false); }
  };
  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError('รองรับเฉพาะภาพ PNG, JPG หรือ WebP เท่านั้น');
      return;
    }
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      setError('ภาพใหญ่เกิน 8 MB กรุณาเลือกภาพที่เล็กกว่า');
      return;
    }
    setError('');
    try {
      const raw = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('อ่านภาพไม่สำเร็จ'));
        reader.readAsDataURL(file);
      });
      if (!raw) throw new Error('อ่านภาพไม่สำเร็จ');
      setScreenshot(await compress(raw));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'อ่านภาพไม่สำเร็จ');
    }
  };
  const send = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      await submitProblemReport({ category, message: message.trim().slice(0, 500), pageLabel, sessionId, questionId, screenshotDataUrl: screenshot || undefined });
      setDone('ส่งปัญหาให้แอดมินแล้ว ขอบคุณที่ช่วยบอก'); setMessage(''); setScreenshot('');
      const r = await fetchMyProblemReports().catch(() => null); if (r) setMine(r.reports);
    } catch (e) { setError(e instanceof Error ? e.message : 'ส่งไม่สำเร็จ'); }
    finally { setBusy(false); }
  };

  return (
    <div data-snapshot-ignore="true">
      {/* During an exam on mobile the next/submit controls sit bottom-right;
          move to bottom-left (same height above the bottom nav) so this
          button never covers them. Desktop (sm:) keeps bottom-right. */}
      <button type="button" onClick={() => setOpen(true)} className={`fixed bottom-[calc(6.75rem_+_env(safe-area-inset-bottom))] z-40 ${isInActiveExam ? 'left-3 sm:left-auto sm:right-3' : 'right-3'} inline-flex min-h-[44px] max-w-[calc(100vw_-_1.5rem)] items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50/95 px-3 py-2 text-xs font-bold text-amber-900 shadow-lg hover:bg-amber-100 sm:bottom-[calc(5.5rem_+_env(safe-area-inset-bottom))] sm:px-3.5`}>
        <TriangleAlert className="h-4 w-4" /> แจ้งปัญหา
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/45 p-3 pb-[calc(0.75rem_+_env(safe-area-inset-bottom))] sm:items-center sm:pb-3">
          <div className="max-h-[92dvh] w-full min-w-0 max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 break-words"><h2 className="text-base font-bold text-slate-900">แจ้งปัญหาที่พบ</h2>
              <p className="mt-1 text-xs text-slate-500">ส่งพร้อมบัญชี ชั้น หน้า ชุด/ข้อ และเวลาโดยอัตโนมัติ ไม่ต้องพิมพ์ข้อมูลส่วนตัวเพิ่ม</p></div>
              <button type="button" onClick={() => setOpen(false)} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100" aria-label="ปิด"><X className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {CATEGORIES.map((c) => <button key={c.id} type="button" onClick={() => setCategory(c.id)} className={`min-h-[44px] rounded-full border px-3 py-1.5 text-xs font-semibold ${category === c.id ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]' : 'border-slate-200 bg-white text-slate-700'}`}>{c.label}</button>)}
            </div>
            <textarea value={message} onChange={(e) => setMessage(e.target.value.slice(0, 500))} rows={3} placeholder="เขียนสั้น ๆ ว่าเกิดอะไรขึ้น (ไม่บังคับ)" className="mt-3 w-full rounded-xl border border-slate-200 px-3 py-2 text-base outline-none focus:border-[#0F4C81] sm:text-sm" />
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void capture()} className="inline-flex min-h-[44px] min-w-[140px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50 sm:flex-none"><Camera className="h-4 w-4" /> จับภาพหน้าปัจจุบัน</button>
              <label className="inline-flex min-h-[44px] min-w-[140px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 sm:flex-none"><ImagePlus className="h-4 w-4" /> เลือกภาพจากเครื่อง<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { void chooseFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">ภาพไม่บังคับ ระบบบีบขนาดภาพและไม่จับช่องรหัสผ่าน ตรวจภาพตัวอย่างก่อนส่งได้</p>
            {screenshot && <div className="mt-3"><img src={screenshot} alt="ภาพหน้าจอที่จะแนบ" className="max-h-64 w-full rounded-xl border border-slate-200 object-contain" />
              <button type="button" onClick={() => setScreenshot('')} className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700"><Trash2 className="h-3.5 w-3.5" /> ลบภาพ</button></div>}
            {error && <div className="mt-3 break-words rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</div>}
            {done && <div className="mt-3 break-words rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{done}</div>}
            <button type="button" disabled={busy} onClick={() => void send()} className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Send className="h-4 w-4" /> {busy ? 'กำลังส่ง...' : 'ส่งให้แอดมิน'}</button>
            {mine.length > 0 && <div className="mt-5 border-t border-slate-100 pt-3"><div className="text-xs font-bold text-slate-800">ปัญหาที่เคยแจ้ง</div>
              <div className="mt-2 space-y-2">{mine.slice(0, 5).map((r) => <div key={r.id} className="break-words rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <span className="font-semibold">{CATEGORIES.find((c) => c.id === r.category)?.label || r.category}</span>{' · '}{r.status === 'resolved' ? 'แก้แล้ว' : r.status === 'read' ? 'แอดมินอ่านแล้ว' : 'รอแอดมินดู'}
                {r.admin_reply && <div className="mt-1 text-[#0F4C81]">แอดมินตอบ: {r.admin_reply}</div>}</div>)}</div></div>}
          </div>
        </div>
      )}
    </div>
  );
};
