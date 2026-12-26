import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lightbulb,
  Puzzle,
  RotateCcw,
  Search,
  Undo2,
} from 'lucide-react';
import type { EnglishVisualLabId } from '../../lib/englishFunLabTypes';
import {
  playCorrectChime as playCorrectAnswer,
  playVictoryFanfare,
  playWrongBuzz as playWrongAnswer,
} from '../../lib/gameSoundFx';

interface VisualEnglishLabProps {
  alreadyPassed: boolean;
  saving: boolean;
  onCompleteLab: (labId: EnglishVisualLabId, challengesCleared: number) => Promise<void>;
}

/* ============================================================================
 * LAB 1: SENTENCE BUILDER LAB (เครื่องประกอบประโยค S + V + O + Time)
 * ============================================================================ */

interface SentenceChallenge {
  id: number;
  titleTh: string;
  thaiMeaning: string;
  patternHint: string;
  slotLabels: string[];
  correctTokens: string[];
  bankTokens: string[];
  explanationTh: string;
}

const SENTENCE_CHALLENGES: SentenceChallenge[] = [
  {
    id: 1,
    titleTh: 'ภารกิจ 1/3 · ประโยคบอกเล่ากิจวัตร (Present Simple)',
    thaiMeaning: 'เธอเล่นเทนนิสทุกวันอาทิตย์',
    patternHint: 'โครงสร้างกิจวัตร: ประธาน + กริยา (ประธานเอกพจน์บุรุษที่สามต้องเติมตัวลงท้าย) + กรรม + คำบอกเวลา — ลองจับคู่บล็อกแต่ละใบกับหน้าที่ของมันก่อนวาง',
    slotLabels: ['ประธาน (S)', 'กริยา (V)', 'กรรม (O)', 'คำบอกเวลา (Time)'],
    correctTokens: ['She', 'plays', 'tennis', 'every Sunday'],
    bankTokens: ['tennis', 'every Sunday', 'She', 'plays'],
    explanationTh: 'ประธาน She (เอกพจน์) + กริยา plays (เติม s) + กรรม tennis + คำบอกเวลา every Sunday วางท้ายประโยคเสมอ',
  },
  {
    id: 2,
    titleTh: 'ภารกิจ 2/3 · เหตุการณ์กำลังเกิดขึ้นตอนนี้ (Present Continuous)',
    thaiMeaning: 'พวกเขากำลังเรียนภาษาอังกฤษอยู่ในตอนนี้',
    patternHint: 'โครงสร้างเหตุการณ์กำลังเกิด: ประธาน + กริยา be ให้ตรงจำนวนประธาน + กริยาเติม ing + กรรม + คำบอกเวลา — บล็อกใบไหนทำหน้าที่อะไร?',
    slotLabels: ['ประธาน (S)', 'Verb to be', 'กริยา V-ing', 'กรรม (O)', 'เวลา (Time)'],
    correctTokens: ['They', 'are', 'studying', 'English', 'now'],
    bankTokens: ['studying', 'now', 'They', 'English', 'are'],
    explanationTh: 'Present Continuous เรียงเป็น They + are + studying + English + now',
  },
  {
    id: 3,
    titleTh: 'ภารกิจ 3/3 · ประโยคคำถามอดีต (Past Simple Question)',
    thaiMeaning: 'คุณได้ไปเที่ยวสวนสัตว์เมื่อวานนี้ไหม?',
    patternHint: 'โครงสร้างคำถามอดีต: กริยาช่วยอดีต + ประธาน + กริยาช่อง 1 รูปเดิม + สถานที่ + คำบอกเวลา — เมื่อกริยาช่วยบอกอดีตไปแล้ว กริยาแท้ต้องผันซ้ำหรือไม่?',
    slotLabels: ['กริยาช่วยอดีต', 'ประธาน (S)', 'กริยาช่อง 1 (V1)', 'สถานที่', 'เวลา (Time)'],
    correctTokens: ['Did', 'you', 'visit', 'the zoo', 'yesterday?'],
    bankTokens: ['the zoo', 'visit', 'Did', 'yesterday?', 'you'],
    explanationTh: 'ประโยคคำถามอดีตขึ้นต้นด้วย Did + ประธาน + กริยาช่อง 1 (visit ไม่เติม ed) + ส่วนขยาย',
  },
];

export const SentenceBuilderLab: React.FC<VisualEnglishLabProps> = ({
  alreadyPassed,
  saving,
  onCompleteLab,
}) => {
  const [challengeIdx, setChallengeIdx] = useState(0);
  const [selectedBankIndices, setSelectedBankIndices] = useState<number[]>([]);
  const [clearedSet, setClearedSet] = useState<Set<number>>(() => new Set());
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ch = SENTENCE_CHALLENGES[challengeIdx];
  const assembledTokens = selectedBankIndices.map((idx) => ch.bankTokens[idx]);
  const allCleared = clearedSet.size >= SENTENCE_CHALLENGES.length;

  const switchChallenge = (nextIdx: number) => {
    setChallengeIdx(nextIdx);
    setSelectedBankIndices([]);
    setFeedback(null);
  };

  const handlePickToken = (bankIdx: number) => {
    if (selectedBankIndices.includes(bankIdx)) return;
    setSelectedBankIndices((prev) => [...prev, bankIdx]);
    setFeedback(null);
  };

  const handleRemoveSlot = (slotPos: number) => {
    setSelectedBankIndices((prev) => prev.filter((_, idx) => idx !== slotPos));
    setFeedback(null);
  };

  const handleCheck = async () => {
    if (assembledTokens.length !== ch.correctTokens.length) {
      playWrongAnswer();
      setFeedback({
        kind: 'error',
        text: `กรุณาวางบล็อกคำศัพท์ให้ครบทั้ง ${ch.correctTokens.length} ช่องก่อนตรวจคำตอบครับ`,
      });
      return;
    }

    const isExact = ch.correctTokens.every((tok, idx) => assembledTokens[idx] === tok);
    if (!isExact) {
      playWrongAnswer();
      setFeedback({
        kind: 'error',
        text: `ลำดับยังไม่ตรงนิดเดียวครับ ลองดูคำใบ้โครงสร้าง: ${ch.patternHint}`,
      });
      return;
    }

    const nextCleared = new Set(clearedSet);
    nextCleared.add(ch.id);
    setClearedSet(nextCleared);

    if (nextCleared.size >= SENTENCE_CHALLENGES.length) {
      playVictoryFanfare();
      setFeedback({
        kind: 'success',
        text: `ถูกต้อง! "${ch.correctTokens.join(' ')}" — ${ch.explanationTh}`,
      });
      await onCompleteLab('sentence_builder', nextCleared.size);
    } else {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `เก่งมาก! "${ch.correctTokens.join(' ')}" — ${ch.explanationTh}`,
      });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <Puzzle className="h-4 w-4" />
            ห้องทดลองที่ 1 · เครื่องประกอบประโยค (Sentence Builder)
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">{ch.titleTh}</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {SENTENCE_CHALLENGES.map((item, idx) => {
            const done = clearedSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchChallenge(idx)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  idx === challengeIdx
                    ? 'bg-[#0F4C81] text-white'
                    : done
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                ภารกิจ {item.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>

      {/* Two-zone Educational Sandbox */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Interactive Sentence Rail */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div>
            <div className="text-xs font-semibold text-slate-500">ความหมายภาษาไทยที่ต้องการประกอบ:</div>
            <div className="mt-1 text-lg font-bold text-slate-900">“{ch.thaiMeaning}”</div>
          </div>

          {/* Visual Grammar Slots */}
          <div className="grid gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
            {ch.slotLabels.map((slotLabel, idx) => {
              const token = assembledTokens[idx];
              return (
                <button
                  key={slotLabel}
                  type="button"
                  onClick={() => token && handleRemoveSlot(idx)}
                  disabled={!token}
                  className={`flex min-h-[76px] flex-col items-center justify-center rounded-xl border-2 px-3 py-2.5 text-center transition-all ${
                    token
                      ? 'border-[#0F4C81] bg-white text-slate-900 hover:bg-sky-50'
                      : 'border-dashed border-slate-300 bg-slate-100/80 text-slate-400'
                  }`}
                >
                  <span className="text-[10px] font-semibold text-slate-500">{slotLabel}</span>
                  <span className="mt-1 text-sm font-bold text-[#0F4C81]">
                    {token || 'ว่าง'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Live Assembled Preview */}
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <div className="text-[11px] font-semibold text-slate-500">ประโยคที่ประกอบได้ตอนนี้:</div>
            <div className="mt-1 min-h-[28px] font-mono text-base font-bold text-slate-900">
              {assembledTokens.length > 0 ? assembledTokens.join(' ') : 'กดเลือกบล็อกคำศัพท์ด้านล่างเพื่อเรียงประโยค...'}
            </div>
          </div>

          {/* Word Bank Tiles */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-600">คลังคำศัพท์ (กดทีละคำเพื่อวางลงช่อง):</div>
            <div className="flex flex-wrap gap-2">
              {ch.bankTokens.map((tok, idx) => {
                const used = selectedBankIndices.includes(idx);
                return (
                  <button
                    key={`${tok}_${idx}`}
                    type="button"
                    disabled={used}
                    onClick={() => handlePickToken(idx)}
                    className={`min-h-[42px] rounded-xl border px-4 py-2 text-sm font-bold transition-all whitespace-nowrap ${
                      used
                        ? 'border-slate-200 bg-slate-100 text-slate-400 line-through'
                        : 'border-indigo-200 bg-white text-slate-900 hover:border-[#0F4C81] hover:bg-sky-50'
                    }`}
                  >
                    {tok}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Control & Concept Deck */}
        <div className="lg:col-span-4 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="space-y-3">
            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-950">
              <Lightbulb className="h-4 w-4 shrink-0 text-[#0F4C81] mt-0.5" />
              <span>{ch.patternHint}</span>
            </div>

            <div className="text-xs text-slate-600 tabular-nums">
              ความคืบหน้าห้องนี้:{' '}
              <strong className="text-slate-900">
                {clearedSet.size} / {SENTENCE_CHALLENGES.length} ภารกิจ
              </strong>
              {alreadyPassed && <span className="ml-2 font-bold text-emerald-700">· ผ่านด่านแล้ว ✓</span>}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedBankIndices.length === 0}
                onClick={() => setSelectedBankIndices((prev) => prev.slice(0, -1))}
                className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
              >
                <Undo2 className="h-3.5 w-3.5" />
                ถอย 1 คำ
              </button>
              <button
                type="button"
                disabled={selectedBankIndices.length === 0}
                onClick={() => {
                  setSelectedBankIndices([]);
                  setFeedback(null);
                }}
                className="flex-1 inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                ล้างช่อง
              </button>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheck()}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึกผล...' : 'ตรวจประโยคนี้'}
            </button>

            {clearedSet.has(ch.id) && challengeIdx < SENTENCE_CHALLENGES.length - 1 && (
              <button
                type="button"
                onClick={() => switchChallenge(challengeIdx + 1)}
                className="w-full min-h-[40px] rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                ไปภารกิจถัดไป ({challengeIdx + 2}/3) →
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <CheckCircle2
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              feedback.kind === 'success' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <span>{feedback.text}</span>
        </div>
      )}

      {allCleared && !alreadyPassed && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-900">
          ผ่านครบ 3 ภารกิจในห้องเครื่องประกอบประโยคแล้ว!
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * LAB 2: TENSE TIMELINE LAB (ไทม์ไลน์กาลเวลา อดีต – ปัจจุบัน – อนาคต)
 * ============================================================================ */

type TimeZoneKey = 'past' | 'now' | 'future';

interface TenseChallenge {
  id: number;
  titleTh: string;
  sentenceBefore: string;
  sentenceAfter: string;
  keyword: string;
  correctZone: TimeZoneKey;
  verbOptions: [string, string, string];
  correctVerbIndex: number;
  hintTh: string;
  explanationTh: string;
}

const TENSE_CHALLENGES: TenseChallenge[] = [
  {
    id: 1,
    titleTh: 'ภารกิจ 1/3 · สังเกตคำบอกเวลาในประโยค',
    sentenceBefore: 'Look! The cat',
    sentenceAfter: 'milk right now.',
    keyword: 'Look! / right now',
    correctZone: 'now',
    verbOptions: ['drank', 'is drinking', 'will drink'],
    correctVerbIndex: 1,
    hintTh: 'สังเกตคำเรียกให้ดูและคำบอกเวลาท้ายประโยค: เหตุการณ์กำลังเกิดต่อหน้า จบไปแล้ว หรือยังไม่เกิด? เลื่อนเข็มเวลาไปฝั่งที่ตรงกับช่วงเวลานั้น แล้วเลือกรูปกริยาที่เข้าคู่กับช่วงเวลาและจำนวนประธาน',
    explanationTh: 'right now คือปัจจุบันที่กำลังเกิดขึ้น (Present Continuous) และ The cat = 1 ตัว จึงใช้ "is drinking"',
  },
  {
    id: 2,
    titleTh: 'ภารกิจ 2/3 · เหตุการณ์นี้เกิดช่วงเวลาไหน',
    sentenceBefore: 'Yesterday, Ben',
    sentenceAfter: 'a huge cake for his mom.',
    keyword: 'Yesterday',
    correctZone: 'past',
    verbOptions: ['buys', 'bought', 'will buy'],
    correctVerbIndex: 1,
    hintTh: 'สังเกตคำบอกเวลาต้นประโยค: เหตุการณ์จบไปแล้วหรือยัง? กริยาแปลว่าซื้อเป็นกริยาผิดปกติ รูปอดีตของมันเปลี่ยนรูปพิเศษ ไม่เติมตัวลงท้ายตามกฎ — เลื่อนเข็มเวลาและเลือกรูปกริยาให้เข้าคู่กัน',
    explanationTh: 'Yesterday คืออดีต (Past Simple) กริยาช่อง 2 ของ buy คือ "bought"',
  },
  {
    id: 3,
    titleTh: 'ภารกิจ 3/3 · เลื่อนเข็มเวลาให้ตรงคำบอกเวลา',
    sentenceBefore: 'Next week, we',
    sentenceAfter: 'a science project together.',
    keyword: 'Next week',
    correctZone: 'future',
    verbOptions: ['started', 'are starting', 'will start'],
    correctVerbIndex: 2,
    hintTh: 'สังเกตคำบอกเวลาต้นประโยค: เหตุการณ์ยังไม่เกิดขึ้นใช่หรือไม่? โครงสร้างบอกอนาคตใช้กริยาช่วยตามด้วยกริยารูปเดิม — เลื่อนเข็มเวลาไปฝั่งที่ตรง แล้วเลือกรูปกริยาสองส่วนที่เข้าคู่กัน',
    explanationTh: 'Next week คืออนาคต (Future Simple) ใช้ will + V1 = "will start"',
  },
];

const ZONE_META: Array<{ key: TimeZoneKey; labelEn: string; labelTh: string; cx: number }> = [
  { key: 'past', labelEn: 'PAST', labelTh: 'อดีต (V2)', cx: 110 },
  { key: 'now', labelEn: 'NOW', labelTh: 'ปัจจุบัน (V1 / V-ing)', cx: 300 },
  { key: 'future', labelEn: 'FUTURE', labelTh: 'อนาคต (will + V1)', cx: 490 },
];

export const TenseTimelineLab: React.FC<VisualEnglishLabProps> = ({
  alreadyPassed,
  saving,
  onCompleteLab,
}) => {
  const [challengeIdx, setChallengeIdx] = useState(0);
  const [selectedZone, setSelectedZone] = useState<TimeZoneKey>('now');
  const [selectedVerbIdx, setSelectedVerbIdx] = useState<number | null>(null);
  const [clearedSet, setClearedSet] = useState<Set<number>>(() => new Set());
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ch = TENSE_CHALLENGES[challengeIdx];
  const activeZoneObj = useMemo(
    () => ZONE_META.find((z) => z.key === selectedZone) ?? ZONE_META[1],
    [selectedZone]
  );

  const switchChallenge = (idx: number) => {
    setChallengeIdx(idx);
    setSelectedVerbIdx(null);
    setFeedback(null);
  };

  const handleCheck = async () => {
    if (selectedVerbIdx === null) {
      playWrongAnswer();
      setFeedback({
        kind: 'error',
        text: 'กรุณาเลือกรูปกริยาด้านขวาให้ครบก่อนตรวจคำตอบครับ',
      });
      return;
    }

    if (selectedZone !== ch.correctZone || selectedVerbIdx !== ch.correctVerbIndex) {
      playWrongAnswer();
      const reason =
        selectedZone !== ch.correctZone
          ? `เข็มเวลายังไม่ตรงกับคีย์เวิร์ด "${ch.keyword}" ครับ ลองเลื่อนเข็มเวลาบนเส้นไทม์ไลน์ใหม่!`
          : `เข็มเวลาตรงแล้ว แต่รูปกริยายังไม่เข้าคู่กับช่วงเวลานี้ครับ — ${ch.hintTh}`;
      setFeedback({ kind: 'error', text: reason });
      return;
    }

    const nextCleared = new Set(clearedSet);
    nextCleared.add(ch.id);
    setClearedSet(nextCleared);

    if (nextCleared.size >= TENSE_CHALLENGES.length) {
      playVictoryFanfare();
      setFeedback({
        kind: 'success',
        text: `แม่นมาก! "${ch.sentenceBefore} ${ch.verbOptions[ch.correctVerbIndex]} ${ch.sentenceAfter}" — ${ch.explanationTh}`,
      });
      await onCompleteLab('tense_timeline', nextCleared.size);
    } else {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `ถูกต้อง! "${ch.sentenceBefore} ${ch.verbOptions[ch.correctVerbIndex]} ${ch.sentenceAfter}" — ${ch.explanationTh}`,
      });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <Clock className="h-4 w-4" />
            ห้องทดลองที่ 2 · ไทม์ไลน์กาลเวลา (Tense Timeline)
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">{ch.titleTh}</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {TENSE_CHALLENGES.map((item, idx) => {
            const done = clearedSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchChallenge(idx)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  idx === challengeIdx
                    ? 'bg-[#0F4C81] text-white'
                    : done
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                ภารกิจ {item.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Interactive SVG Timeline Stage */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold text-slate-500">
              คีย์เวิร์ดบอกเวลาที่ตรวจพบ:{' '}
              <span className="font-mono font-bold text-amber-700">{ch.keyword}</span>
            </div>
            <div className="mt-2 font-mono text-base sm:text-lg font-bold text-slate-900 leading-relaxed">
              {ch.sentenceBefore}{' '}
              <span className="inline-block min-w-[110px] border-b-2 border-[#0F4C81] px-2 text-center text-[#0F4C81]">
                {selectedVerbIdx !== null ? ch.verbOptions[selectedVerbIdx] : '________'}
              </span>{' '}
              {ch.sentenceAfter}
            </div>
          </div>

          {/* Interactive SVG Timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-3">
            <svg viewBox="0 0 600 130" className="w-full h-auto" role="img" aria-label="Tense Timeline">
              {/* Base Axis */}
              <line x1="50" y1="62" x2="550" y2="62" stroke="#CBD5E1" strokeWidth="6" strokeLinecap="round" />
              <polygon points="555,62 542,54 542,70" fill="#94A3B8" />
              <polygon points="45,62 58,54 58,70" fill="#94A3B8" />

              {/* Active Highlight Segment */}
              <circle
                cx={activeZoneObj.cx}
                cy="62"
                r="24"
                fill="#0F4C81"
                fillOpacity="0.14"
              />

              {/* 3 Interactive Nodes */}
              {ZONE_META.map((z) => {
                const isSelected = selectedZone === z.key;
                return (
                  <g
                    key={z.key}
                    onClick={() => {
                      setSelectedZone(z.key);
                      setFeedback(null);
                    }}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={z.cx}
                      cy="62"
                      r={isSelected ? 15 : 11}
                      fill={isSelected ? '#0F4C81' : '#FFFFFF'}
                      stroke={isSelected ? '#0F4C81' : '#64748B'}
                      strokeWidth="3"
                    />
                    <text
                      x={z.cx}
                      y="30"
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="700"
                      fill={isSelected ? '#0F4C81' : '#475569'}
                    >
                      {z.labelEn}
                    </text>
                    <text
                      x={z.cx}
                      y="104"
                      textAnchor="middle"
                      fontSize="12"
                      fontWeight="600"
                      fill={isSelected ? '#0F172A' : '#64748B'}
                    >
                      {z.labelTh}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Accessible 3-Button Timeline Picker */}
          <div className="grid grid-cols-3 gap-2">
            {ZONE_META.map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => {
                  setSelectedZone(z.key);
                  setFeedback(null);
                }}
                className={`min-h-[42px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                  selectedZone === z.key
                    ? 'border-[#0F4C81] bg-[#0F4C81] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {z.labelEn} · {z.labelTh.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>

        {/* Right Verb Form & Concept Deck */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-bold text-slate-800">
              ขั้นที่ 2 · เลือกรูปกริยาให้ตรงช่วงเวลา ({activeZoneObj.labelEn})
            </div>
            <div className="space-y-2">
              {ch.verbOptions.map((verb, idx) => (
                <button
                  key={verb}
                  type="button"
                  onClick={() => {
                    setSelectedVerbIdx(idx);
                    setFeedback(null);
                  }}
                  className={`flex min-h-[46px] w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left font-mono text-sm font-bold transition-colors ${
                    selectedVerbIdx === idx
                      ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span>{verb}</span>
                  <span className="text-xs font-sans font-semibold text-slate-500">
                    {selectedVerbIdx === idx ? 'เลือกอยู่' : 'เลือก'}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-950">
              <Lightbulb className="h-4 w-4 shrink-0 text-[#0F4C81] mt-0.5" />
              <span>{ch.hintTh}</span>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-xs text-slate-600 tabular-nums">
              ความคืบหน้าห้องนี้:{' '}
              <strong className="text-slate-900">
                {clearedSet.size} / {TENSE_CHALLENGES.length} ภารกิจ
              </strong>
              {alreadyPassed && <span className="ml-2 font-bold text-emerald-700">· ผ่านด่านแล้ว ✓</span>}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheck()}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึกผล...' : 'ตรวจช่วงเวลาและกริยา'}
            </button>

            {clearedSet.has(ch.id) && challengeIdx < TENSE_CHALLENGES.length - 1 && (
              <button
                type="button"
                onClick={() => switchChallenge(challengeIdx + 1)}
                className="w-full min-h-[40px] rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                ไปภารกิจถัดไป ({challengeIdx + 2}/3) →
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <CheckCircle2
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              feedback.kind === 'success' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * LAB 3: VOCAB CONTEXT DETECTIVE LAB (นักสืบคำศัพท์ & บริบท)
 * ============================================================================ */

interface ContextChallenge {
  id: number;
  titleTh: string;
  sceneLabelTh: string;
  dialogueLines: string[];
  cluePhrase: string;
  clueMeaningTh: string;
  options: Array<{ word: string; glossTh: string }>;
  correctIdx: number;
  explanationTh: string;
}

const CONTEXT_CHALLENGES: ContextChallenge[] = [
  {
    id: 1,
    titleTh: 'ภารกิจ 1/3 · ป้ายประกาศที่โรงเรียน',
    sceneLabelTh: 'สถานที่: หน้าห้องสมุดโรงเรียน (School Library)',
    dialogueLines: [
      'NOTICE: The library closes ___ 4:30 p.m. on weekdays.',
      'Please return all books before leaving.',
    ],
    cluePhrase: '4:30 p.m. (เวลาบอกนาฬิกาที่แน่นอน)',
    clueMeaningTh: 'ดูสิ่งที่อยู่หลังช่องว่าง: เป็นเวลาแบบนาฬิกาเป๊ะ ๆ ชื่อวัน หรือชื่อเดือน? บุพบทแต่ละคำใช้กับกลุ่มเวลาต่างกัน ลองเทียบคำอธิบายใต้ตัวเลือกกับกลุ่มเวลาที่เห็น',
    options: [
      { word: 'at', glossTh: 'ใช้กับเวลาบอกนาฬิกา' },
      { word: 'on', glossTh: 'ใช้กับวัน / วันที่' },
      { word: 'in', glossTh: 'ใช้กับเดือน / ปี' },
      { word: 'under', glossTh: 'ข้างใต้' },
    ],
    correctIdx: 0,
    explanationTh: '4:30 p.m. เป็นเวลาบอกนาฬิกาที่เจาะจง จึงใช้ "at 4:30 p.m."',
  },
  {
    id: 2,
    titleTh: 'ภารกิจ 2/3 · บทสนทนาวันฝนตก',
    sceneLabelTh: 'สถานที่: หน้าประตูโรงเรียนตอนเย็น',
    dialogueLines: [
      'A: Why did you bring an umbrella today?',
      'B: I brought it ___ the sky looked dark and cloudy.',
    ],
    cluePhrase: 'Why ...? (ถามหาเหตุผล)',
    clueMeaningTh: 'ดูคำถามของฝ่ายแรก: เขาถามหาสาเหตุใช่หรือไม่? และประโยคหลังช่องว่างเล่าอะไร — เป็นสาเหตุ ผลลัพธ์ หรือเรื่องขัดแย้ง? เลือกคำเชื่อมที่บอกความสัมพันธ์นั้น',
    options: [
      { word: 'but', glossTh: 'แต่ (ขัดแย้ง)' },
      { word: 'because', glossTh: 'เพราะว่า (บอกเหตุผล)' },
      { word: 'or', glossTh: 'หรือ (ให้เลือก)' },
      { word: 'and', glossTh: 'และ (คล้อยตาม)' },
    ],
    correctIdx: 1,
    explanationTh: 'เมื่อตอบคำถาม Why และประโยคหลังคือสาเหตุ (ท้องฟ้ามืดครึ้ม) ต้องใช้ "because"',
  },
  {
    id: 3,
    titleTh: 'ภารกิจ 3/3 · เดาคำศัพท์จากความรู้สึกในเรื่อง',
    sceneLabelTh: 'สถานที่: ห้องประกาศผลสอบเข้า ม.1',
    dialogueLines: [
      'Namo studied hard every evening and won first place!',
      'His parents were very ___ of his success.',
    ],
    cluePhrase: 'won first place / success (สอบได้ที่ 1 / ความสำเร็จ)',
    clueMeaningTh: 'ดูอารมณ์ของเรื่อง: เป็นข่าวดีหรือข่าวร้าย? และสังเกตคำเล็ก ๆ ที่ตามหลังช่องว่าง — คำแสดงความรู้สึกคำไหนใช้คู่กับคำนั้นได้ ลองเทียบความหมายใต้ตัวเลือก',
    options: [
      { word: 'angry', glossTh: 'โกรธ' },
      { word: 'bored', glossTh: 'เบื่อ' },
      { word: 'proud', glossTh: 'ภูมิใจ (proud of)' },
      { word: 'sleepy', glossTh: 'ง่วงนอน' },
    ],
    correctIdx: 2,
    explanationTh: 'สอบได้ที่ 1 เป็นความสำเร็จ และคู่คำที่ออกสอบบ่อยคือ "proud of" (ภูมิใจใน...)',
  },
];

export const VocabContextLab: React.FC<VisualEnglishLabProps> = ({
  alreadyPassed,
  saving,
  onCompleteLab,
}) => {
  const [challengeIdx, setChallengeIdx] = useState(0);
  const [clueInspected, setClueInspected] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [clearedSet, setClearedSet] = useState<Set<number>>(() => new Set());
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const ch = CONTEXT_CHALLENGES[challengeIdx];

  const switchChallenge = (idx: number) => {
    setChallengeIdx(idx);
    setClueInspected(false);
    setSelectedIdx(null);
    setFeedback(null);
  };

  const handleCheck = async () => {
    if (selectedIdx === null) {
      playWrongAnswer();
      setFeedback({ kind: 'error', text: 'กรุณาเลือกคำศัพท์ 1 คำก่อนกดตรวจคำตอบครับ' });
      return;
    }

    if (selectedIdx !== ch.correctIdx) {
      playWrongAnswer();
      setClueInspected(true);
      setFeedback({
        kind: 'error',
        text: `ยังไม่ตรงบริบทครับ! ระบบเปิด "แว่นขยายคำใบ้" ให้ด้านซ้ายแล้ว ลองอ่านคำใบ้แล้วเลือกใหม่ได้เลย`,
      });
      return;
    }

    const nextCleared = new Set(clearedSet);
    nextCleared.add(ch.id);
    setClearedSet(nextCleared);

    if (nextCleared.size >= CONTEXT_CHALLENGES.length) {
      playVictoryFanfare();
      setFeedback({
        kind: 'success',
        text: `เยี่ยมมาก! คำตอบคือ "${ch.options[ch.correctIdx].word}" — ${ch.explanationTh}`,
      });
      await onCompleteLab('vocab_context', nextCleared.size);
    } else {
      playCorrectAnswer();
      setFeedback({
        kind: 'success',
        text: `ถูกต้อง! คำตอบคือ "${ch.options[ch.correctIdx].word}" — ${ch.explanationTh}`,
      });
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-700">
            <Search className="h-4 w-4" />
            ห้องทดลองที่ 3 · นักสืบคำศัพท์ & บริบท (Context Detective)
          </div>
          <h3 className="mt-1 text-base sm:text-lg font-bold text-slate-900">{ch.titleTh}</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {CONTEXT_CHALLENGES.map((item, idx) => {
            const done = clearedSet.has(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchChallenge(idx)}
                className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  idx === challengeIdx
                    ? 'bg-[#0F4C81] text-white'
                    : done
                      ? 'border border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                ภารกิจ {item.id} {done ? '✓' : ''}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Scene & Clue Magnifier Stage */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div className="text-xs font-semibold text-slate-600">{ch.sceneLabelTh}</div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
            {ch.dialogueLines.map((line, idx) => (
              <p key={idx} className="font-mono text-sm sm:text-base font-bold text-slate-900 leading-relaxed">
                {selectedIdx !== null
                  ? line.replace('___', `[ ${ch.options[selectedIdx].word} ]`)
                  : line}
              </p>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setClueInspected((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-100 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" />
              {clueInspected ? 'ซ่อนแว่นขยายคำใบ้' : 'ส่องแว่นขยายหาคำใบ้บริบท'}
            </button>
            <span className="text-xs text-slate-500">ไม่หักคะแนนเมื่อกดดูคำใบ้</span>
          </div>

          {clueInspected && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-4 space-y-1 text-xs text-sky-950">
              <div className="font-bold">คำใบ้ที่พบในประโยค: {ch.cluePhrase}</div>
              <p className="leading-relaxed">{ch.clueMeaningTh}</p>
            </div>
          )}
        </div>

        {/* Word Choices & Submit Deck */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 space-y-4">
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-slate-800">เลือกคำที่เติมลงในช่องว่างได้ถูกต้องที่สุด:</div>
            {ch.options.map((opt, idx) => (
              <button
                key={opt.word}
                type="button"
                onClick={() => {
                  setSelectedIdx(idx);
                  setFeedback(null);
                }}
                className={`flex min-h-[48px] w-full items-center justify-between rounded-xl border px-4 py-2.5 text-left transition-colors ${
                  selectedIdx === idx
                    ? 'border-[#0F4C81] bg-sky-50 text-[#0F4C81]'
                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="font-mono text-sm font-bold">{opt.word}</span>
                <span className="text-[11px] text-slate-500">{opt.glossTh}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="text-xs text-slate-600 tabular-nums">
              ความคืบหน้าห้องนี้:{' '}
              <strong className="text-slate-900">
                {clearedSet.size} / {CONTEXT_CHALLENGES.length} ภารกิจ
              </strong>
              {alreadyPassed && <span className="ml-2 font-bold text-emerald-700">· ผ่านด่านแล้ว ✓</span>}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleCheck()}
              className="w-full min-h-[44px] rounded-xl bg-[#0F4C81] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0B3A63] disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึกผล...' : 'ตรวจคำตอบนักสืบ'}
            </button>

            {clearedSet.has(ch.id) && challengeIdx < CONTEXT_CHALLENGES.length - 1 && (
              <button
                type="button"
                onClick={() => switchChallenge(challengeIdx + 1)}
                className="w-full min-h-[40px] rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                ไปภารกิจถัดไป ({challengeIdx + 2}/3) →
              </button>
            )}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed ${
            feedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <CheckCircle2
            className={`h-4 w-4 shrink-0 mt-0.5 ${
              feedback.kind === 'success' ? 'text-emerald-600' : 'text-amber-600'
            }`}
          />
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};
