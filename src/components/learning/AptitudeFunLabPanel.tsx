import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Calendar,
  CheckCircle2,
  GitBranch,
  Hash,
  Puzzle,
  RotateCcw,
  Shapes,
  Star,
  Trophy,
  XCircle,
} from 'lucide-react';
import { AppDatabase, CHOICE_LABELS, Question, normalizeGradeLevel } from '../../types/exam';
import {
  computeExtraFunLabStars,
  mergeExtraFunLabRecord,
} from '../../lib/learningSuiteTypes';
import type { ExtraFunLabStageRecord } from '../../lib/learningSuiteTypes';
import {
  checkDrawSessionAnswer,
  drawExtraFunLabQuestions,
  fetchExtraFunLabRecords,
  saveExtraFunLabStageRecord,
} from '../../lib/learningSuiteClient';
import { MathText } from '../MathText';
import { QuestionIllustration } from '../QuestionIllustration';
import { ExplanationModeBox } from '../ExplanationModeBox';
import { ThaiAudioBar } from '../ThaiAudioBar';

interface AptitudeStageDef {
  id: string;
  titleTh: string;
  subtitleTh: string;
  keywords: string[];
  accent: string;
  icon: 'hash' | 'shapes' | 'puzzle' | 'branch' | 'calendar' | 'brain';
}

const STAGES: AptitudeStageDef[] = [
  {
    id: 'apt_series',
    titleTh: 'อนุกรมตัวเลข & แบบรูป',
    subtitleTh: 'จับจังหวะเพิ่ม–ลด คูณ–หาร ผลต่างซ้อน และเลขถัดไป',
    keywords: ['อนุกรม', 'แบบรูป', 'จำนวนถัดไป', 'ลำดับ', 'เลขถัดไป', 'พจน์', 'pattern', 'series'],
    accent: 'border-sky-200 bg-sky-50 text-sky-900',
    icon: 'hash',
  },
  {
    id: 'apt_spatial',
    titleTh: 'มิติสัมพันธ์ & รูปคลี่',
    subtitleTh: 'ลูกเต๋า การหมุนภาพ พับกระดาษ เงาสะท้อน และนับรูป',
    keywords: ['มิติสัมพันธ์', 'ลูกเต๋า', 'พับ', 'รูปคลี่', 'หมุน', 'เงา', 'ภาพ', 'นับ', 'ลูกบาศก์', 'สมมาตร'],
    accent: 'border-indigo-200 bg-indigo-50 text-indigo-900',
    icon: 'shapes',
  },
  {
    id: 'apt_analogy',
    titleTh: 'อุปมาอุปไมย & ความสัมพันธ์คำ',
    subtitleTh: 'เปรียบเทียบคู่คำ หน้าที่ สาเหตุ–ผล และหมวดหมู่',
    keywords: ['อุปมา', 'คู่คำ', 'สัมพันธ์', 'หมวด', 'เปรียบเทียบ', 'เหมือนกับ', 'เช่นเดียวกับ', 'analogy'],
    accent: 'border-violet-200 bg-violet-50 text-violet-900',
    icon: 'puzzle',
  },
  {
    id: 'apt_logic',
    titleTh: 'ตรรกะ & เงื่อนไข',
    subtitleTh: 'ถ้า–แล้ว จัดอันดับคน จริง–เท็จ และวิเคราะห์เงื่อนไข',
    keywords: ['ตรรกะ', 'เงื่อนไข', 'สรุป', 'จริง', 'เท็จ', 'ถ้า', 'อันดับ', 'สูงกว่า', 'หนักกว่า', 'มากกว่า'],
    accent: 'border-emerald-200 bg-emerald-50 text-emerald-900',
    icon: 'branch',
  },
  {
    id: 'apt_calendar',
    titleTh: 'ปฏิทิน นาฬิกา & คิว',
    subtitleTh: 'นับวันในสัปดาห์ เวลาเข็มนาฬิกา เสาไฟ และตำแหน่งคิว',
    keywords: ['ปฏิทิน', 'วัน', 'นาฬิกา', 'เข็ม', 'คิว', 'แถว', 'เสา', 'ระยะห่าง', 'จับมือ', 'รอบ'],
    accent: 'border-amber-200 bg-amber-50 text-amber-900',
    icon: 'calendar',
  },
  {
    id: 'apt_quant',
    titleTh: 'เชาวน์คณิต & เครื่องจักรตัวเลข',
    subtitleTh: 'สมการสัญลักษณ์ โอเปอเรเตอร์เฉพาะ และปริศนาคำนวณเร็ว',
    keywords: ['สัญลักษณ์', 'นิยาม', 'แทน', 'เครื่องจักร', 'รหัส', 'ปริศนา', 'อายุ', 'หัว', 'ขา', 'เหรียญ'],
    accent: 'border-rose-200 bg-rose-50 text-rose-900',
    icon: 'brain',
  },
];

const STORAGE_KEY = 'smart_m1_aptitude_fun_lab_v1';
type StageRecord = Record<string, ExtraFunLabStageRecord>;

function loadStageRecords(userId: string): StageRecord {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}_${userId}`);
    return raw ? (JSON.parse(raw) as StageRecord) : {};
  } catch {
    return {};
  }
}

function saveStageRecords(userId: string, rec: StageRecord): void {
  try {
    localStorage.setItem(`${STORAGE_KEY}_${userId}`, JSON.stringify(rec));
  } catch {
    // ignore quota errors
  }
}

function mergeRecordMaps(local: StageRecord, remote: StageRecord): StageRecord {
  const merged: StageRecord = { ...local };
  for (const [id, r] of Object.entries(remote)) {
    merged[id] = mergeExtraFunLabRecord(merged[id], r.bestScore, r.total, r.updatedAt);
  }
  return merged;
}

function renderStageIcon(icon: AptitudeStageDef['icon']) {
  const cls = 'h-5 w-5';
  if (icon === 'hash') return <Hash className={cls} />;
  if (icon === 'shapes') return <Shapes className={cls} />;
  if (icon === 'puzzle') return <Puzzle className={cls} />;
  if (icon === 'branch') return <GitBranch className={cls} />;
  if (icon === 'calendar') return <Calendar className={cls} />;
  return <Brain className={cls} />;
}

interface AptitudeFunLabPanelProps {
  userId: string;
  db: AppDatabase;
}

export const AptitudeFunLabPanel: React.FC<AptitudeFunLabPanelProps> = ({
  userId,
  db,
}) => {
  const isP4 = normalizeGradeLevel(db.profile.grade) === 'P4';
  const [records, setRecords] = useState<StageRecord>(() => loadStageRecords(userId));
  const [activeStage, setActiveStage] = useState<AptitudeStageDef | null>(null);
  const [sessionQuestions, setSessionQuestions] = useState<Question[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [pickedIdx, setPickedIdx] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [loadingStage, setLoadingStage] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [poolStats, setPoolStats] = useState<{ poolTotal: number; unseenRemaining: number } | null>(null);
  const [drawSessionId, setDrawSessionId] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ correctIndex: number; explanation: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchExtraFunLabRecords()
      .then((res) => {
        if (cancelled || !res?.records) return;
        setRecords((prev) => {
          const merged = mergeRecordMaps(prev, res.records);
          saveStageRecords(userId, merged);
          return merged;
        });
      })
      .catch(() => {
        // graceful offline / unauthenticated fallback
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const stageMetaCounts = useMemo(() => {
    const map: Record<string, number> = {};
    const valid = db.questions.filter(
      (q) => q.active !== false && q.subject === 'aptitude'
    );
    for (const st of STAGES) {
      const matched = valid.filter((q) => {
        const blob = `${q.topic || ''} ${q.subtopic || ''}`.toLowerCase();
        return st.keywords.some((kw) => blob.includes(kw.toLowerCase()));
      });
      map[st.id] = matched.length >= 8 ? matched.length : valid.length;
    }
    return map;
  }, [db.questions]);

  const startStage = async (stage: AptitudeStageDef) => {
    setActiveStage(stage);
    setSessionQuestions([]);
    setQIdx(0);
    setPickedIdx(null);
    setScore(0);
    setFinished(false);
    setDrawError(null);
    setDrawSessionId(null);
    setRevealed(null);
    setChecking(false);
    setCheckError(null);
    setLoadingStage(true);
    try {
      const res = await drawExtraFunLabQuestions(stage.id, 8);
      if (!res.drawSessionId) {
        throw new Error('เซิร์ฟเวอร์ยังไม่ออกชุดข้อสอบให้ กรุณาลองใหม่อีกครั้ง');
      }
      setDrawSessionId(res.drawSessionId);
      setSessionQuestions(res.questions || []);
      setPoolStats({
        poolTotal: res.poolTotal,
        unseenRemaining: res.unseenRemaining,
      });
    } catch (err) {
      setDrawError(err instanceof Error ? err.message : 'ดึงชุดข้อสอบใหม่ไม่สำเร็จ กรุณาลองอีกครั้ง');
    } finally {
      setLoadingStage(false);
    }
  };

  const handlePickChoice = async (idx: number) => {
    if (pickedIdx !== null || checking || !activeStage || !drawSessionId) return;
    const current = sessionQuestions[qIdx];
    if (!current) return;
    setPickedIdx(idx);
    setChecking(true);
    setCheckError(null);
    try {
      const res = await checkDrawSessionAnswer(drawSessionId, {
        questionId: current.id,
        selectedIndex: idx,
      });
      // The server records the first answer; reflect it exactly.
      setPickedIdx(res.selectedIndex);
      setRevealed({ correctIndex: res.correctIndex, explanation: res.explanation || '' });
      if (res.isCorrect) {
        setScore((s) => s + 1);
      }
    } catch (err) {
      setPickedIdx(null);
      setCheckError(
        err instanceof Error
          ? `ตรวจคำตอบไม่สำเร็จ: ${err.message} ลองแตะตัวเลือกอีกครั้งได้เลยครับ`
          : 'ตรวจคำตอบไม่สำเร็จ ลองแตะตัวเลือกอีกครั้งได้เลยครับ'
      );
    } finally {
      setChecking(false);
    }
  };

  const handleNext = () => {
    if (!activeStage) return;
    if (qIdx < sessionQuestions.length - 1) {
      setQIdx((i) => i + 1);
      setPickedIdx(null);
      setRevealed(null);
      setCheckError(null);
      return;
    }
    const total = sessionQuestions.length;
    const mergedEntry = mergeExtraFunLabRecord(records[activeStage.id], score, total);
    const nextRecords: StageRecord = {
      ...records,
      [activeStage.id]: mergedEntry,
    };
    setRecords(nextRecords);
    saveStageRecords(userId, nextRecords);
    if (drawSessionId) {
      void saveExtraFunLabStageRecord({
        stageId: activeStage.id,
        drawSessionId,
      })
      .then((res) => {
        if (!res?.records) return;
        setRecords((prev) => {
          const synced = mergeRecordMaps(prev, res.records);
          saveStageRecords(userId, synced);
          return synced;
        });
      })
        .catch(() => {
          // local copy already saved
        });
    }
    setFinished(true);
  };

  if (activeStage) {
    const current = sessionQuestions[qIdx];
    const total = sessionQuestions.length;
    const pct = total > 0 ? Math.round((score / total) * 100) : 0;
    const starsEarned = computeExtraFunLabStars(score, total);

    return (
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <button
            type="button"
            onClick={() => setActiveStage(null)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            กลับเลือกด่าน
          </button>
          <div className="text-xs font-bold text-[#0F4C81]">
            {activeStage.titleTh}
            {total > 0 ? ` · ข้อ ${Math.min(qIdx + 1, total)} / ${total} · คะแนน ${score}` : ''}
            {poolStats ? ` · ข้อใหม่คงเหลือ ${poolStats.unseenRemaining}/${poolStats.poolTotal}` : ''}
          </div>
        </div>

        {loadingStage ? (
          <div className="py-12 text-center text-sm font-medium text-slate-600">
            กำลังสุ่มข้อสอบใหม่ที่ยังไม่เคยทำ...
          </div>
        ) : drawError ? (
          <div className="space-y-3 py-8 text-center">
            <p className="text-sm text-rose-700">{drawError}</p>
            <button
              type="button"
              onClick={() => void startStage(activeStage)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F4C81] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A63]"
            >
              ลองใหม่อีกครั้ง
            </button>
          </div>
        ) : finished ? (
          <div className="space-y-4 py-6 text-center">
            <Trophy className="mx-auto h-12 w-12 text-amber-500" />
            <div className="flex justify-center gap-1">
              {[1, 2, 3].map((n) => (
                <Star
                  key={n}
                  className={`h-7 w-7 ${
                    n <= starsEarned ? 'fill-amber-400 text-amber-500' : 'text-slate-200'
                  }`}
                />
              ))}
            </div>
            <h3 className="text-xl font-bold text-slate-900">
              จบด่าน “{activeStage.titleTh}” ได้ {score} / {total} ข้อ ({pct}%)
            </h3>
            <p className="text-xs text-slate-600">
              {pct >= 85
                ? isP4 ? 'ไหวพริบเฉียบขาดมาก! พื้นฐานเชาวน์ปัญญา ป.4 แน่นขึ้นแล้วครับ' : 'ไหวพริบเฉียบขาดมาก! พร้อมลุยข้อสอบห้อง Gifted / EP แล้วครับ'
                : pct >= 60
                  ? 'จับหลักตรรกะได้ดีขึ้นมาก ลองฝึกอีกนิดเพื่อเก็บครบ 3 ดาวครับ'
                  : 'ลองสังเกตคำอธิบายวิธีคิดทีละขั้นแล้วกลับมาแก้มือได้เสมอครับ'}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => startStage(activeStage)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#0F4C81] px-5 py-2 text-xs font-bold text-white hover:bg-[#0B3A63]"
              >
                <RotateCcw className="h-4 w-4" />
                สุ่มชุดใหม่เล่นซ้ำ
              </button>
              <button
                type="button"
                onClick={() => setActiveStage(null)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                เลือกด่านอื่น
              </button>
            </div>
          </div>
        ) : current ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="flex-1 text-base font-bold leading-relaxed text-slate-900 whitespace-pre-line">
                <MathText text={current.question} />
              </p>
              <ThaiAudioBar text={current.question} label="ฟังโจทย์" compact />
            </div>

            {current.illustration_type &&
              current.illustration_type !== 'none' &&
              current.illustration_data && (
                <QuestionIllustration
                  type={current.illustration_type}
                  data={current.illustration_data}
                />
              )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {current.choices.map((ch, idx) => {
                const isSelected = pickedIdx === idx;
                const isCorrect = revealed !== null && idx === revealed.correctIndex;
                let cls = 'border-slate-200 bg-white text-slate-800 hover:border-[#0F4C81] hover:bg-sky-50/40';
                if (pickedIdx !== null) {
                  if (isCorrect) cls = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-semibold';
                  else if (isSelected) cls = 'border-rose-400 bg-rose-50 text-rose-900';
                  else cls = 'border-slate-100 bg-slate-50 text-slate-400';
                }
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={pickedIdx !== null || checking}
                    onClick={() => void handlePickChoice(idx)}
                    className={`flex min-h-[48px] items-center justify-between gap-2.5 rounded-xl border px-4 py-2.5 text-left text-sm transition-colors ${cls}`}
                  >
                    <span className="flex items-start gap-2.5">
                      <span className="font-mono font-bold">{CHOICE_LABELS[idx]}.</span>
                      <span><MathText text={ch} /></span>
                    </span>
                    {pickedIdx !== null && isCorrect && (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    {pickedIdx !== null && isSelected && !isCorrect && (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-600" />
                    )}
                  </button>
                );
              })}
            </div>

            {checking && (
              <div className="text-center text-xs font-semibold text-slate-500">
                กำลังตรวจคำตอบกับเซิร์ฟเวอร์...
              </div>
            )}
            {checkError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800">
                {checkError}
              </div>
            )}
            {pickedIdx !== null && revealed !== null && (
              <div className="space-y-3">
                <ExplanationModeBox
                  explanation={revealed.explanation}
                  question={current.question}
                  subject={current.subject}
                  topic={current.topic}
                  subtopic={current.subtopic}
                  hint={current.hint}
                  choices={current.choices}
                  correctIndex={revealed.correctIndex}
                  questionKey={current.id}
                  compact
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-800"
                  >
                    {qIdx < total - 1 ? 'ข้อถัดไป' : 'สรุปคะแนนด่านนี้'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-slate-500">
            ยังไม่พบข้อสอบในหมวดนี้ ลองเลือกด่านอื่นได้เลยครับ
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-bold text-slate-900">
          Fun Lab เชาวน์ปัญญา &amp; ตรรกะ (6 ด่านซิงก์ดาวข้ามเครื่อง)
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          {isP4 ? 'ฝึกไหวพริบระดับ ป.4 จากโจทย์เชาวน์ปัญญาครบทั้งอนุกรม มิติสัมพันธ์ อุปมาอุปไมย ตรรกะ ปฏิทิน และสมการสัญลักษณ์ — บันทึกดาวและคะแนนสูงสุดอัตโนมัติ' : 'ฝึกไหวพริบสำหรับสอบเข้า ม.1 จากข้อสอบเชาวน์ปัญญาจริงครบทั้งอนุกรม มิติสัมพันธ์ อุปมาอุปไมย ตรรกะ ปฏิทิน และสมการสัญลักษณ์ — บันทึกดาวและคะแนนสูงสุดอัตโนมัติ'}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
        {STAGES.map((st) => {
          const rec = records[st.id];
          const poolSize = stageMetaCounts[st.id] ?? 0;
          return (
            <div
              key={st.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 transition-shadow hover:shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${st.accent}`}>
                    {renderStageIcon(st.icon)}
                  </span>
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3].map((n) => (
                      <Star
                        key={n}
                        className={`h-4 w-4 ${
                          n <= (rec?.stars ?? 0) ? 'fill-amber-400 text-amber-500' : 'text-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <div className="mt-3 text-[11px] font-bold text-slate-500">
                  เชาวน์ปัญญา · คลังประมาณ {poolSize} ข้อ
                </div>
                <h3 className="mt-0.5 text-sm font-bold text-slate-900">{st.titleTh}</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{st.subtitleTh}</p>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {rec ? `ดีสุด ${rec.bestScore}/${rec.total}` : 'ยังไม่เคยเล่น'}
                </span>
                <button
                  type="button"
                  onClick={() => void startStage(st)}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#0F4C81] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A63]"
                >
                  เริ่มด่านนี้
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
