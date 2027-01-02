import React, { useCallback, useEffect, useState } from 'react';
import { Gauge, RefreshCw } from 'lucide-react';
import {
  adminFetchQuota,
  type AdminQuotaDashboard,
  type AdminQuotaItem,
} from '../lib/activityMonitorClient';

function formatValue(value: number | null, unit: string): string {
  if (value === null) return 'ไม่ทราบ';
  if (unit === 'bytes') {
    if (value < 1024) return `${value} B`;
    if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
    if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(2)} MB`;
    return `${(value / 1024 ** 3).toFixed(2)} GB`;
  }
  return `${value.toLocaleString('th-TH')} ${unit}`;
}

const STATUS_CLS: Record<AdminQuotaItem['status'], { bar: string; badge: string; text: string }> = {
  ok: { bar: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800', text: 'ปกติ' },
  warn: { bar: 'bg-amber-500', badge: 'bg-amber-100 text-amber-800', text: 'ใกล้เต็ม' },
  danger: { bar: 'bg-red-500', badge: 'bg-red-100 text-red-800', text: 'ใกล้หมดมาก' },
  // Status only says how full the quota is. Items with no limit to
  // compare against (CPU time, bundle size, ...) land here even
  // though their value is measured — the source badge below is the
  // one that says whether the number itself is real.
  unknown: { bar: 'bg-slate-300', badge: 'bg-slate-100 text-slate-600', text: 'เทียบเพดานไม่ได้' },
};

const SOURCE_KIND_CLS: Record<NonNullable<AdminQuotaItem['sourceKind']>, { badge: string; text: string }> = {
  measured: { badge: 'bg-sky-100 text-sky-800', text: 'วัดจริง' },
  app_estimate: { badge: 'bg-amber-100 text-amber-800', text: 'แอปนับเองโดยประมาณ' },
  unknown: { badge: 'bg-slate-200 text-slate-700', text: 'ไม่ทราบยอดจริง' },
};

function sourceKindOf(item: AdminQuotaItem): NonNullable<AdminQuotaItem['sourceKind']> {
  if (item.used === null) return 'unknown';
  return item.sourceKind ?? 'measured';
}

function QuotaRow({ item }: { item: AdminQuotaItem }) {
  const cls = STATUS_CLS[item.status];
  const sourceCls = SOURCE_KIND_CLS[sourceKindOf(item)];
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-xs font-bold text-slate-900">{item.label}</div>
        <span className="flex flex-wrap gap-1">
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${sourceCls.badge}`}>{sourceCls.text}</span>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${cls.badge}`}>{cls.text}</span>
        </span>
      </div>
      <div className="mt-1 text-xs text-slate-700">
        ใช้ไป <b>{formatValue(item.used, item.unit)}</b>
        {' / เพดาน '}<b>{formatValue(item.limit, item.unit)}</b>
        {item.percent !== null && <> · <b>{item.percent.toFixed(2)}%</b></>}
        {item.remaining !== null && <> · เหลือ {formatValue(item.remaining, item.unit)}</>}
      </div>
      {item.percent !== null && (
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
          <div className={`h-full rounded-full ${cls.bar}`} style={{ width: `${Math.min(100, item.percent)}%` }} />
        </div>
      )}
      <div className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
        {item.resetLabel} · แหล่งข้อมูล: {item.source}
        <br />{item.detail}
      </div>
    </div>
  );
}

/** Loads once when the admin panel opens; refresh is manual only. */
export const AdminQuotaPanel: React.FC = () => {
  const [data, setData] = useState<AdminQuotaDashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await adminFetchQuota()); }
    catch { setError('โหลดข้อมูลโควตาไม่สำเร็จ ลองกดรีเฟรชอีกครั้ง'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Gauge className="h-4 w-4 text-[#0F4C81]" /> โควตาทุกบริการ (Render · Turso · GitHub · Google)
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}
          className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 disabled:opacity-50">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> รีเฟรช
        </button>
      </div>
      {data && (
        <div className="mt-1 text-[11px] text-slate-500">
          อัปเดต {new Date(data.generatedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} น. ·
          เวอร์ชัน {data.app.version} {data.app.revision}
          {data.app.commit ? ` · commit ${data.app.commit}` : ''} ·
          เซิร์ฟเวอร์ทำงานต่อเนื่อง {data.app.uptimeSec.toLocaleString('th-TH')} วินาที ·
          โหลดเฉพาะตอนเปิดแผง/กดรีเฟรช ไม่ดึงซ้ำอัตโนมัติ
          {data.sourceSummary && (
            <>
              {' '}· แหล่งตัวเลข {data.sourceSummary.total} รายการ: วัดจริง {data.sourceSummary.measured} ·
              แอปนับเองโดยประมาณ {data.sourceSummary.appEstimate} · ไม่ทราบยอดจริง {data.sourceSummary.unknown} (แสดง “ไม่ทราบ” ไม่เดาตัวเลข)
            </>
          )}
        </div>
      )}
      {error && <div className="mt-2 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}
      {!data && !error && <div className="mt-3 text-xs text-slate-500">กำลังโหลดข้อมูลโควตา…</div>}
      {data?.groups.map((group) => (
        <div key={group.id} className="mt-4">
          <div className="text-xs font-bold text-slate-900">{group.title}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">{group.note}</div>
          <div className="mt-2 grid gap-2 lg:grid-cols-2">
            {group.items.map((item) => <QuotaRow key={item.id} item={item} />)}
          </div>
        </div>
      ))}
      {data && (
        <div className="mt-4 rounded-lg bg-slate-50 p-3 text-[11px] text-slate-600">
          <b>ตัวแปรสภาพแวดล้อมที่ตั้งค่าแล้ว (แสดงเฉพาะชื่อ ไม่แสดงค่า):</b>{' '}
          {data.envConfigured.map((e) => `${e.name} ${e.configured ? '✓' : '— ยังไม่ตั้ง'}`).join(' · ')}
        </div>
      )}
    </div>
  );
};
