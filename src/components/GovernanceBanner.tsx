import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Lock,
  Megaphone,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  GovernanceStatusResponse,
  fetchGovernanceStatus,
} from '../lib/governanceClient';
import {
  VenueChecklistItem,
  getSystemSettingsFirestore,
  getVenueChecklistFirestore,
  saveVenueChecklistItemFirestore,
} from '../lib/firestoreAuthStore';
import {
  PretestVenue,
  SubjectAccuracyStat,
  computeExamTimeline,
  computeP6PretestApplyPopupItems,
  computeVenueReminders,
  formatThaiDateShort,
  recommendPretestTracks,
} from '../lib/gradePolicy';
import {
  isBackgroundCoolingDown,
  isForegroundBusy,
  markBackgroundCooldown,
} from '../lib/backgroundTrafficPolicy';
import {
  PANEL_POLL_INTERVAL_MS,
  isRateLimitError,
  nextPanelPollDelayMs,
  shouldPollPanel,
} from '../lib/panelPolling';

interface GovernanceBannerProps {
  compact?: boolean;
  onStartDailyPretest?: () => void;
  onStatusLoaded?: (status: GovernanceStatusResponse) => void;
  additionalLockMessageTh?: string | null;
  localPretestRecords?: Array<{ date: string; score: number; questionCount: number }>;
  subjectStats?: SubjectAccuracyStat[];
}

export const GovernanceBanner: React.FC<GovernanceBannerProps> = ({
  compact = false,
  onStartDailyPretest,
  onStatusLoaded,
  additionalLockMessageTh = null,
  localPretestRecords,
  subjectStats,
}) => {
  const [status, setStatus] = useState<GovernanceStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [pretestVenues, setPretestVenues] = useState<PretestVenue[]>([]);
  const [showTimeline, setShowTimeline] = useState(false);
  const [checklist, setChecklist] = useState<VenueChecklistItem[]>([]);
  const [venuesLoaded, setVenuesLoaded] = useState(false);
  const [checklistLoaded, setChecklistLoaded] = useState(false);
  const [popupAckVersion, setPopupAckVersion] = useState(0);
  const [seatDrafts, setSeatDrafts] = useState<Record<string, string>>({});
  const loadInFlightRef = useRef(false);
  const pollFailuresRef = useRef(0);

  const loadStatus = useCallback(async () => {
    if (loadInFlightRef.current) return;
    loadInFlightRef.current = true;
    try {
      const data = await fetchGovernanceStatus('exam');
      setStatus(data);
      // ปฏิทินสนามสอบเป็นของ ป.6 เท่านั้น: ป.4/ป.5 ไม่ดึงสนาม pretest
      // และเช็กลิสต์สนามสอบเลย (เดิมดึงทุกชั้นแล้วค่อยซ่อนตอนแสดงผล)
      // แอดมิน (isExemptRole) ยังดึงและเห็นทุกสนามตามเดิม
      const showExamCalendar =
        data.gate.grade.effectiveGrade === 'P6' || data.gate.isExemptRole;
      if (showExamCalendar) {
        // สนาม pretest โรงเรียนเป้าหมายเก็บใน Turso settings รวมเข้าเส้นเวลาเดียวกัน
        void getSystemSettingsFirestore()
          .then((sys) => setPretestVenues(sys.pretestVenues ?? []))
          .catch(() => undefined)
          .finally(() => setVenuesLoaded(true));
        void getVenueChecklistFirestore()
          .then(setChecklist)
          .catch(() => undefined)
          .finally(() => setChecklistLoaded(true));
      } else {
        setPretestVenues([]);
        setChecklist([]);
        setVenuesLoaded(true);
        setChecklistLoaded(true);
      }
      onStatusLoaded?.(data);
      pollFailuresRef.current = 0;
    } catch (err) {
      pollFailuresRef.current += 1;
      if (isRateLimitError(err)) markBackgroundCooldown(null);
      // Gracefully hide banner when offline or unauthenticated
    } finally {
      loadInFlightRef.current = false;
      setLoading(false);
    }
  }, [onStatusLoaded]);

  // 60s cadence (unchanged). Automatic cycles pause while the tab is
  // hidden, foreground work (exam create / sync) is busy, or a 429
  // cooldown is active, and back off on consecutive failures;
  // returning to the tab refreshes immediately so the banner never
  // sits on stale gate data. The explicit governance-refresh event
  // still loads right away.
  useEffect(() => {
    void loadStatus();
    let cancelled = false;
    let timer = 0;
    const gate = () =>
      shouldPollPanel({
        visible: document.visibilityState === 'visible',
        foregroundBusy: isForegroundBusy(),
        coolingDown: isBackgroundCoolingDown(),
        panelBusy: false,
        inFlight: loadInFlightRef.current,
      });
    const schedule = () => {
      timer = window.setTimeout(() => {
        if (cancelled) return;
        if (gate()) void loadStatus();
        schedule();
      }, nextPanelPollDelayMs(PANEL_POLL_INTERVAL_MS.governance, pollFailuresRef.current));
    };
    const onVisible = () => {
      if (cancelled || document.visibilityState !== 'visible' || !gate()) return;
      window.clearTimeout(timer);
      void loadStatus();
      schedule();
    };
    const onRefresh = () => {
      void loadStatus();
    };
    schedule();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('smart-m1:governance-refresh', onRefresh);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('smart-m1:governance-refresh', onRefresh);
    };
  }, [loadStatus]);

  if (loading || !status) return null;

  const { gate, announcements, wallet } = status;
  const localPassedRecord = (localPretestRecords ?? []).find(
    (r) =>
      r.date === gate.bangkokDate &&
      r.questionCount >= gate.pretest.totalQuestions &&
      // Longer-than-standard sets scale the pass score proportionally.
      r.score >=
        Math.ceil((gate.pretest.passScore * r.questionCount) / gate.pretest.totalQuestions)
  );
  const passedToday = gate.pretest.passedToday || Boolean(localPassedRecord);
  const bestScoreToday = gate.pretest.bestScoreToday ?? localPassedRecord?.score ?? null;
  const gradeLabel = gate.grade.thaiLabel;
  const onet = gate.onetCountdown;
  const dual = gate.dualTrackPlan;
  const onetCountdownLabel = !onet
    ? null
    : onet.examStatus === 'PASSED'
      ? 'สอบ O-NET แล้ว'
      : onet.examStatus === 'EXAM_DAY'
        ? 'วันนี้วันสอบ O-NET'
        : `O-NET เหลือ ${onet.daysRemaining} วัน`;
  // ปฏิทินสนามสอบ เส้นเวลา และเหตุการณ์ถัดไป แสดงเฉพาะบัญชี ป.6 เท่านั้น
  // ป.4/ป.5 เหลือเฉพาะ Daily Pretest และแผนรายวันแบบสั้น ไม่นับถอยหลังสนามสอบ
  // และไม่คำนวณเส้นเวลาสนามสอบเลย (เดิมคำนวณทุกชั้นแล้วค่อยซ่อนตอนแสดงผล)
  // แอดมิน (isExemptRole) ยังเห็นทุกสนามตามเดิม
  const isP6 = gate.grade.effectiveGrade === 'P6';
  const showExamCalendar = isP6 || gate.isExemptRole;
  const timeline = showExamCalendar
    ? computeExamTimeline(gate.grade.effectiveGrade, {
        onetExamDateP6: gate.settings.onetExamDateP6,
        m1SpecialExamDateP6: gate.settings.m1SpecialExamDateP6,
        m1ExamDateP6: gate.settings.m1ExamDateP6,
        pretestVenues,
        // แอดมินที่ชั้นไม่ใช่ ป.6 ต้องเห็นสนาม pretest ครบทุกสนามด้วย
        ...(gate.isExemptRole ? { includePretestVenues: true } : {}),
      })
    : null;
  const upcomingMilestones = timeline
    ? timeline.milestones.filter((m) => m.status !== 'PASSED')
    : [];
  const visiblePretestVenues = showExamCalendar ? pretestVenues : [];
  const venueReminders = timeline
    ? computeVenueReminders(timeline, visiblePretestVenues, checklist)
    : [];
  // ประกาศเลขที่นั่ง O-NET แล้ว (ตั้งแต่ 8 ม.ค. 2570) จึงเปิดช่องกรอกเลขที่นั่ง
  // ในเช็กลิสต์ให้ตรงกับคำเตือนของ computeVenueReminders (เดิมเตือนให้กรอก
  // แต่ไม่มีช่องกรอกเลขที่นั่ง O-NET ในเช็กลิสต์เลย มีเฉพาะสนาม pretest)
  const onetSeatMilestone = timeline?.milestones.find((m) => m.id === 'onet-seat');
  const onetSeatAnnounced = Boolean(onetSeatMilestone && onetSeatMilestone.status !== 'UPCOMING');
  // เด้งเตือนสมัครพรีเทสเด็ก ป.6 ทุกบัญชี (28 ธ.ค. 2569): แสดงบนแดชบอร์ดเท่านั้น
  // จึงไม่เด้งกลางชุดสอบที่กำลังทำ (หน้าแดชบอร์ดถูกแทนที่ด้วยห้องสอบ)
  // แอดมิน (isExemptRole) ไม่โดนเตือนแบบเด็ก ป.4/ป.5 ไม่เห็นเลย
  // รอโหลดสนามและเช็กลิสต์ก่อน กันเด้งผิดทั้งที่ติ๊กสมัครแล้ว
  void popupAckVersion;
  const popupAckKey = `smart_m1_p6_pretest_popup_ack_${wallet.userId}_${gate.bangkokDate}`;
  const popupAckedToday = (() => {
    try {
      return window.localStorage.getItem(popupAckKey) === '1';
    } catch {
      return false;
    }
  })();
  const pretestPopupItems =
    isP6 && !gate.isExemptRole && venuesLoaded && checklistLoaded && !popupAckedToday
      ? computeP6PretestApplyPopupItems(
          gate.grade.effectiveGrade,
          pretestVenues,
          checklist,
          gate.bangkokDate
        )
      : [];
  const ackPretestPopupToday = () => {
    try {
      window.localStorage.setItem(popupAckKey, '1');
    } catch {
      // ignore quota errors
    }
    setPopupAckVersion((v) => v + 1);
  };
  const recommendations =
    isP6 ? recommendPretestTracks(subjectStats ?? []) : [];
  // โหมด compact (หน้าเกม): โชว์เฉพาะเมื่อต้องลงมือทำจริง
  // ผ่านแล้วหรือยังไม่ถึงเวลา ไม่ต้องเตือนซ้ำทุกหน้าให้เด็กชินจนไม่สนใจ
  if (compact && (passedToday || !gate.pretest.requiredNow) && gate.allowed) {
    return null;
  }
  const bangkokTimeLabel = `${String(gate.bangkokHour).padStart(2, '0')}:${String(gate.bangkokMinute).padStart(2, '0')} น.`;

  return (
    <div className="space-y-2.5 mb-4">
      {/* System Announcements */}
      {announcements.length > 0 && (
        <div className="space-y-1.5">
          {announcements.slice(0, 2).map((ann) => {
            const tone =
              ann.severity === 'critical'
                ? 'bg-rose-50 border-rose-300 text-rose-900'
                : ann.severity === 'warning'
                ? 'bg-amber-50 border-amber-300 text-amber-900'
                : 'bg-sky-50 border-sky-200 text-sky-900';
            return (
              <div
                key={ann.id}
                className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${tone}`}
              >
                <Megaphone className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-bold">{ann.title}: </span>
                  <span>{ann.body}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Countdown + Grade + Daily Pretest + Curfew Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  {showExamCalendar ? (
                    <>
                      ปฏิทินสนามสอบ ({gradeLabel})
                      {timeline?.nextExamVenue
                        ? ` — สนามถัดไป ${timeline.nextExamVenue.labelTh} เหลือ ${timeline.nextExamVenue.daysRemaining} วัน`
                        : onetCountdownLabel
                          ? ` — ${onetCountdownLabel}`
                          : ''}
                    </>
                  ) : (
                    <>แผนวันนี้ ({gradeLabel})</>
                  )}
                </span>
                {showExamCalendar &&
                  timeline &&
                  timeline.venues
                  .filter((v) => v.examStatus !== 'PASSED')
                  .slice(0, 8)
                  .map((v) => (
                    <span
                      key={`${v.venueKey}-${v.examDate}-${v.labelTh}`}
                      className="text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-md px-2 py-0.5"
                    >
                      {v.labelTh} {formatThaiDateShort(v.examDate)} · อีก {v.daysRemaining} วัน
                    </span>
                  ))}
                {gate.grade.wasAutoPromoted && (
                  <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5">
                    เลื่อนชั้นอัตโนมัติ 1 พ.ค. แล้ว
                  </span>
                )}
              </div>
              {!compact && (
                <p className="text-xs text-slate-600 mt-1">
                  {!isP6 ? (
                    <>
                      <strong>แผนรายวัน:</strong> ทำ Daily Pretest {gate.pretest.totalQuestions} ข้อ
                      ผ่าน {gate.pretest.passScore}/{gate.pretest.totalQuestions} ข้อ
                      แล้วฝึกจุดอ่อนต่ออีกนิด ไม่ต้องเร่งสนามสอบ
                    </>
                  ) : dual ? (
                    <>
                      <strong>แผนสองสนาม · {dual.focusLabelTh}:</strong> {dual.summaryTh}
                    </>
                  ) : (
                    <>
                      <strong>{gate.countdown.phaseLabelTh}:</strong> {gate.countdown.dailyPlanSummaryTh}
                    </>
                  )}{' '}
                  · เวลาไทย{' '}
                  {bangkokTimeLabel} · โควต้ารายวันเซิร์ฟเวอร์ {wallet.dailyCoinsEarned}/
                  {wallet.dailyCaps?.maxCoins ?? wallet.dailyCoinsCap ?? 600}{' '}
                  เหรียญ · {wallet.dailyXpEarned}/{wallet.dailyCaps?.maxXp ?? wallet.dailyXpCap ?? 900} XP
                </p>
              )}
            </div>
          </div>

          {/* Right Status Action */}
          <div className="flex flex-wrap items-center gap-2">
            {passedToday ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                <CheckCircle2 className="w-4 h-4" />
                ผ่าน Daily Pretest วันนี้แล้ว ({gate.pretest.bestScoreToday ?? 0}/{gate.pretest.totalQuestions})
              </span>
            ) : gate.pretest.requiredNow ? (
              <button
                type="button"
                onClick={onStartDailyPretest}
                disabled={!onStartDailyPretest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold px-3 py-2 transition"
              >
                <Play className="w-3.5 h-3.5" />
                ทำ Daily Pretest {gate.pretest.totalQuestions} ข้อ (ผ่าน {gate.pretest.passScore}/{gate.pretest.totalQuestions} เพื่อปลดล็อก)
              </button>
            ) : onStartDailyPretest ? (
              <button
                type="button"
                onClick={onStartDailyPretest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold px-3 py-2 transition"
              >
                <Play className="w-3.5 h-3.5" />
                ทำ Daily Pretest {gate.pretest.totalQuestions} ข้อ (+{gate.pretest.rewardCoins ?? 30} เหรียญ / +{gate.pretest.rewardXp ?? 45} XP)
              </button>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                <Clock className="w-3.5 h-3.5" />
                Daily Pretest เริ่ม {String(gate.pretest.startHour).padStart(2, '0')}:00 น. (+30 เหรียญ / +45 XP)
              </span>
            )}
          </div>
        </div>

        {/* Exam timeline milestones */}
        {showExamCalendar && !compact && upcomingMilestones.length > 0 && (
          <div
            id="exam-timeline-checklist"
            className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5"
          >
            <button
              type="button"
              onClick={() => setShowTimeline((v) => !v)}
              className="flex w-full flex-wrap items-center justify-between gap-2 text-left text-xs sm:text-sm"
            >
              <span className="font-bold text-slate-800">
                เหตุการณ์ถัดไป: {upcomingMilestones[0].labelTh} ·{' '}
                {formatThaiDateShort(upcomingMilestones[0].date)}
                {upcomingMilestones[0].endDate
                  ? ` – ${formatThaiDateShort(upcomingMilestones[0].endDate)}`
                  : ''}{' '}
                ·{' '}
                {upcomingMilestones[0].status === 'TODAY'
                  ? 'วันนี้'
                  : `อีก ${upcomingMilestones[0].daysRemaining} วัน`}
              </span>
              <span className="text-xs font-semibold text-indigo-700">
                {showTimeline ? 'ย่อเส้นเวลา' : `ดูเส้นเวลาทั้งหมด (${upcomingMilestones.length})`}
              </span>
            </button>
            {showTimeline && (
              <ol className="mt-2 space-y-1.5">
                {upcomingMilestones.map((m) => (
                  <li
                    key={m.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                      m.isExamDay
                        ? 'bg-amber-100 font-bold text-amber-900'
                        : 'bg-white text-slate-700'
                    }`}
                  >
                    <span>
                      {m.labelTh}
                      {m.detailTh ? (
                        <span className="block font-normal text-slate-600">{m.detailTh}</span>
                      ) : null}
                    </span>
                    <span className="font-semibold">
                      {formatThaiDateShort(m.date)}
                      {m.endDate ? ` – ${formatThaiDateShort(m.endDate)}` : ''} ·{' '}
                      {m.status === 'TODAY' ? 'วันนี้' : `อีก ${m.daysRemaining} วัน`}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {venueReminders.length > 0 && (
              <div className="mt-2 space-y-1">
                {venueReminders.map((r) => (
                  <p
                    key={`${r.venueId}-${r.messageTh}`}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      r.severity === 'urgent'
                        ? 'bg-rose-100 text-rose-900'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    ⚠️ {r.messageTh}
                  </p>
                ))}
              </div>
            )}
            {showTimeline && (visiblePretestVenues.length > 0 || onetSeatAnnounced) && (
              <div className="mt-3 space-y-2">
                <p className="text-xs font-bold text-slate-800">
                  เช็กลิสต์สมัครสอบรายสนาม (เก็บในบัญชีนักเรียน)
                </p>
                {onetSeatAnnounced && (() => {
                  const state = checklist.find((c) => c.venueId === 'ONET') ?? {
                    venueId: 'ONET',
                    applied: true,
                    paid: false,
                  };
                  const save = (next: VenueChecklistItem) =>
                    void saveVenueChecklistItemFirestore(next)
                      .then(setChecklist)
                      .catch(() => undefined);
                  return (
                    <div className="rounded-lg border border-sky-200 bg-white px-2.5 py-2 text-xs">
                      <p className="font-bold text-slate-800">
                        O-NET ป.6 · ประกาศเลขที่นั่งสอบแล้ว กรอกเลขที่นั่งและสนามสอบไว้เลย
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-3">
                        <input
                          type="text"
                          placeholder="เลขที่นั่งสอบ O-NET"
                          value={seatDrafts.ONET ?? state.seatNumber ?? ''}
                          onChange={(e) =>
                            setSeatDrafts((d) => ({ ...d, ONET: e.target.value }))
                          }
                          onBlur={() =>
                            save({ ...state, seatNumber: seatDrafts.ONET ?? state.seatNumber })
                          }
                          className="w-36 rounded-md border border-slate-300 px-2 py-1"
                        />
                        <input
                          type="text"
                          placeholder="สนามสอบ/อาคาร"
                          defaultValue={state.examSite ?? ''}
                          onBlur={(e) => save({ ...state, examSite: e.target.value })}
                          className="w-36 rounded-md border border-slate-300 px-2 py-1"
                        />
                      </div>
                    </div>
                  );
                })()}
                {visiblePretestVenues.map((venue) => {
                  const state = checklist.find((c) => c.venueId === venue.id) ?? {
                    venueId: venue.id,
                    applied: false,
                    paid: false,
                  };
                  const save = (next: VenueChecklistItem) =>
                    void saveVenueChecklistItemFirestore(next)
                      .then(setChecklist)
                      .catch(() => undefined);
                  return (
                    <div
                      key={venue.id}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs"
                    >
                      <p className="font-bold text-slate-800">
                        {venue.schoolName}
                        {venue.program ? ` ${venue.program}` : ''} · สอบ{' '}
                        {formatThaiDateShort(venue.examDate)}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={state.applied}
                            onChange={(e) => save({ ...state, applied: e.target.checked })}
                          />
                          สมัครแล้ว
                        </label>
                        <label className="inline-flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={state.paid}
                            onChange={(e) => save({ ...state, paid: e.target.checked })}
                          />
                          ชำระเงินแล้ว
                        </label>
                        <input
                          type="text"
                          placeholder="เลขที่นั่งสอบ"
                          value={seatDrafts[venue.id] ?? state.seatNumber ?? ''}
                          onChange={(e) =>
                            setSeatDrafts((d) => ({ ...d, [venue.id]: e.target.value }))
                          }
                          onBlur={() =>
                            save({ ...state, seatNumber: seatDrafts[venue.id] ?? state.seatNumber })
                          }
                          className="w-32 rounded-md border border-slate-300 px-2 py-1"
                        />
                        <input
                          type="text"
                          placeholder="สนามสอบ/อาคาร"
                          defaultValue={state.examSite ?? ''}
                          onBlur={(e) => save({ ...state, examSite: e.target.value })}
                          className="w-36 rounded-md border border-slate-300 px-2 py-1"
                        />
                      </div>
                    </div>
                  );
                })}
                {recommendations.length > 0 && (
                  <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-xs">
                    <p className="font-bold text-indigo-950">
                      ควรสมัครสายไหน (วิเคราะห์จากคะแนนรายวิชาจริง)
                    </p>
                    <ol className="mt-1 space-y-1">
                      {recommendations.slice(0, 3).map((r, i) => (
                        <li key={r.trackId} className="text-slate-800">
                          {i + 1}. <strong>{r.labelTh}</strong> — {r.reasonTh}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Gate Lock Alert Banner (Pretest or Curfew) */}
        {!gate.allowed && (
          <div
            className={`mt-3 rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm ${
              gate.blockReason === 'WEEKDAY_CURFEW_ACTIVE'
                ? 'bg-rose-50 border-rose-200 text-rose-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-start gap-2">
              {gate.blockReason === 'WEEKDAY_CURFEW_ACTIVE' ? (
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              )}
              <span>
                {gate.messageTh}
              </span>
            </div>
            {gate.blockReason === 'DAILY_PRETEST_REQUIRED' && onStartDailyPretest && (
              <button
                type="button"
                onClick={onStartDailyPretest}
                className="rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold px-3 py-1.5"
              >
                เริ่ม Daily Pretest {gate.pretest.totalQuestions} ข้อทันที
              </button>
            )}
          </div>
        )}

        {gate.curfew.enabled && !gate.isExemptRole && gate.curfew.startTime && (
          <div className="mt-2.5 flex items-center gap-1.5 text-xs text-slate-600">
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              {gate.curfew.exempt
                ? 'เคอร์ฟิวของคุณถูกยกเว้นโดยผู้ดูแลระบบ'
                : `เวลาเคอร์ฟิวของคุณ ${gate.curfew.startTime}–${gate.curfew.endTime} น. (เวลาไทย) ระบบจะปิดทั้งระบบในช่วงนี้${
                    gate.curfew.minutesUntilStart !== null &&
                    gate.curfew.minutesUntilStart !== undefined &&
                    gate.curfew.minutesUntilStart <= 60
                      ? ` · เหลืออีก ${gate.curfew.minutesUntilStart} นาที`
                      : ''
                  }`}
            </span>
          </div>
        )}

        {gate.curfew.unlockedTonight && !gate.isExemptRole && (
          <div className="mt-2.5 flex items-center gap-1.5 text-xs text-emerald-700">
            <ShieldCheck className="w-4 h-4" />
            <span>ผู้ปกครอง/ผู้ดูแลระบบปลดล็อกเคอร์ฟิวคืนนี้ให้เรียบร้อยแล้ว</span>
          </div>
        )}

        {!compact && gate.pretest.passedToday && gate.allowed && (
          <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
            <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>
              {additionalLockMessageTh
                ? `ผ่าน Daily Pretest วันนี้แล้ว (${gate.bangkokDate}) — ${additionalLockMessageTh}`
                : `ปลดล็อกข้อสอบและลานเกมทุกโหมดเรียบร้อยแล้วสำหรับวันนี้ (${gate.bangkokDate})`}
            </span>
          </div>
        )}
      </div>
      {pretestPopupItems.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="เตือนสมัครพรีเทส"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <Megaphone className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-bold text-slate-900">
                  บอกผู้ปกครองสมัครพรีเทสด้วยนะ
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  พรีเทสเหล่านี้ใกล้ปิดรับสมัครแล้ว ผู้ปกครองเป็นคนสมัครให้
                  สมัครแล้วอย่าลืมมาติ๊ก &quot;สมัครแล้ว&quot; ในเช็กลิสต์ จะได้ไม่เตือนอีก
                </p>
              </div>
            </div>
            <ul className="mt-4 space-y-2">
              {pretestPopupItems.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm"
                >
                  <p className="font-bold text-slate-900">{item.labelTh}</p>
                  <p className="mt-0.5 text-slate-700">
                    สมัครก่อน {formatThaiDateShort(item.applyEndDate)}
                    {item.daysLeft === 0
                      ? ' (วันนี้วันสุดท้าย!)'
                      : ` (อีก ${item.daysLeft} วัน)`}{' '}
                    · สอบ {formatThaiDateShort(item.examDate)}
                  </p>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => {
                  ackPretestPopupToday();
                  setShowTimeline(true);
                  window.setTimeout(() => {
                    document
                      .getElementById('exam-timeline-checklist')
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }, 50);
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0F4C81] px-4 py-2 text-sm font-bold text-white hover:bg-[#0B3A63]"
              >
                <Calendar className="h-4 w-4 shrink-0" />
                ดูปฏิทินและเช็กลิสต์
              </button>
              <button
                type="button"
                onClick={ackPretestPopupToday}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                รับทราบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
