import React, { useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Droplets,
  FlaskConical,
  Moon,
  Zap,
} from 'lucide-react';
import {
  AstronomyScienceLab,
  CircuitScienceLab,
  DensityScienceLab,
} from '../components/science/VisualScienceLabs';
import {
  SCIENCE_ALL_LABS_BONUS_COINS,
  SCIENCE_VISUAL_LABS,
  SCIENCE_VISUAL_LAB_IDS,
} from '../lib/learningSuiteTypes';
import type {
  ScienceVisualLabId,
  UserLearningSuiteProgress,
} from '../lib/learningSuiteTypes';
import { completeScienceVisualLab } from '../lib/learningSuiteClient';
import { loadArenaProfile, saveArenaProfile } from '../lib/gameArenaEngine';

interface ScienceFunLabViewProps {
  userId: string;
  studentName: string;
  progress: UserLearningSuiteProgress;
  onProgressChange: (next: UserLearningSuiteProgress) => void;
}

export const ScienceFunLabView: React.FC<ScienceFunLabViewProps> = ({
  userId,
  studentName,
  progress,
  onProgressChange,
}) => {
  const [activeLabId, setActiveLabId] = useState<ScienceVisualLabId>('circuit_lab');
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const passedCount = SCIENCE_VISUAL_LAB_IDS.filter((id) => progress.scienceLabs[id]?.passed).length;
  const activeLab = SCIENCE_VISUAL_LABS.find((l) => l.id === activeLabId) ?? SCIENCE_VISUAL_LABS[0];

  const handleCompleteLab = async (labId: ScienceVisualLabId, challengesCleared: number) => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await completeScienceVisualLab(labId, challengesCleared);
      onProgressChange(res.progress);
      if (res.coinsAwarded > 0) {
        try {
          const cur = loadArenaProfile(userId);
          saveArenaProfile(userId, {
            ...cur,
            coins: cur.coins + res.coinsAwarded,
            xp: cur.xp + Math.round(res.coinsAwarded * 1.2),
          });
        } catch {
          // ignore local wallet error
        }
      }
      const labMeta = SCIENCE_VISUAL_LABS.find((l) => l.id === labId);
      setBanner({
        kind: 'success',
        text:
          res.allLabsBonusAwarded > 0
            ? `ยินดีด้วย ${studentName}! ผ่านห้องทดลองวิทยาศาสตร์ครบทั้ง 3 ห้องแล้ว รับโบนัสรวม +${res.coinsAwarded} เหรียญ`
            : res.coinsAwarded > 0
              ? `ผ่าน ${labMeta?.titleTh ?? labId} ครบ 3 ภารกิจแล้ว! รับ +${res.coinsAwarded} เหรียญ`
              : `ทบทวน ${labMeta?.titleTh ?? labId} ครบ 3 ภารกิจสำเร็จ!`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'บันทึกผลห้องทดลองไม่สำเร็จ',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <FlaskConical className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">
                วิทยาศาสตร์สนุก · 3 ห้องทดลองจำลองภาพจริง
              </h1>
              <p className="mt-1 text-xs text-slate-600">
                ลงมือต่อวงจรไฟฟ้า ปรับความหนาแน่นลอย–จม และหมุนวงโคจรข้างขึ้น–ข้างแรมด้วยตัวเอง เพื่อให้เข้าใจหลักวิทย์ ม.1 โดยไม่ต้องท่องจำ
              </p>
            </div>
          </div>

          <div className="text-right font-mono tabular-nums">
            <div className="text-xs text-slate-500">ความคืบหน้าห้องทดลอง</div>
            <div className="text-xl font-bold text-[#0F4C81]">{passedCount}/3 ห้อง</div>
            <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-amber-700">
              <Coins className="h-3.5 w-3.5" />
              ผ่านครบ 3 ห้องรับโบนัสเพิ่ม +{SCIENCE_ALL_LABS_BONUS_COINS} เหรียญ
            </div>
          </div>
        </div>

        {/* Lab Selector Tabs */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {SCIENCE_VISUAL_LABS.map((lab) => {
            const passed = Boolean(progress.scienceLabs[lab.id]?.passed);
            const isActive = activeLabId === lab.id;
            const Icon =
              lab.id === 'circuit_lab' ? Zap : lab.id === 'density_lab' ? Droplets : Moon;
            return (
              <button
                key={lab.id}
                type="button"
                onClick={() => {
                  setActiveLabId(lab.id);
                  setBanner(null);
                }}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  isActive
                    ? 'border-[#0F4C81] bg-sky-50/70'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    passed
                      ? 'bg-emerald-100 text-emerald-700'
                      : isActive
                        ? 'bg-[#0F4C81] text-white'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {passed ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900">
                    {lab.order}. {lab.shortTitleTh}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {passed ? 'ผ่านครบ 3 ภารกิจแล้ว' : `3 ภารกิจ · +${lab.rewardCoins} เหรียญ`}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Concept Summary Strip */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700">
        <strong className="text-slate-900">หัวใจสำคัญ ({activeLab.shortTitleTh}):</strong>{' '}
        {activeLab.conceptSummaryTh}
      </div>

      {activeLabId === 'circuit_lab' && (
        <CircuitScienceLab
          alreadyPassed={Boolean(progress.scienceLabs.circuit_lab?.passed)}
          saving={saving}
          onCompleteLab={handleCompleteLab}
        />
      )}
      {activeLabId === 'density_lab' && (
        <DensityScienceLab
          alreadyPassed={Boolean(progress.scienceLabs.density_lab?.passed)}
          saving={saving}
          onCompleteLab={handleCompleteLab}
        />
      )}
      {activeLabId === 'astronomy_lab' && (
        <AstronomyScienceLab
          alreadyPassed={Boolean(progress.scienceLabs.astronomy_lab?.passed)}
          saving={saving}
          onCompleteLab={handleCompleteLab}
        />
      )}
    </div>
  );
};
