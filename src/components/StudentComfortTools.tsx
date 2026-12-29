import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, Eye, HelpCircle, Volume2, VolumeX, X } from 'lucide-react';
import { APP_VERSION_TAG } from '../lib/appVersion';
import { fetchGovernanceStatus } from '../lib/governanceClient';

const EYE_KEY = 'smart_m1_eye_comfort';
const VOICE_KEY = 'smart_m1_voice_alerts';
const VOICE_REMINDED_KEY = 'smart_m1_voice_reminded_date';

function speakThai(text: string) {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'th-TH';
    utter.rate = 0.95;
    const thaiVoice = window.speechSynthesis
      .getVoices()
      .find((v) => v.lang.toLowerCase().startsWith('th'));
    if (thaiVoice) utter.voice = thaiVoice;
    window.speechSynthesis.speak(utter);
  } catch {
    // เสียงเป็นตัวช่วยเสริม พังเงียบได้ ไม่กระทบการใช้งานหลัก
  }
}

function bangkokDateKey(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date());
}

/**
 * ปุ่มลอยมุมจอสำหรับนักเรียน: ช่วยเหลือ / ถนอมสายตา / แจ้งเตือนเสียง
 * เสียงเตือน Daily Pretest จะพูดครั้งเดียวต่อวันเมื่อผู้ใช้กดปุ่มใด ๆ ครั้งแรก
 * ของวัน (เลี่ยงข้อจำกัด autoplay ของเบราว์เซอร์) และเฉพาะเมื่อผู้ใช้เปิดไว้เอง
 */
export const StudentComfortTools: React.FC<{ username: string }> = ({ username }) => {
  const [panelOpen, setPanelOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [eyeComfort, setEyeComfort] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(EYE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [voiceOn, setVoiceOn] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(VOICE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const voiceCheckedRef = useRef(false);

  const toggleEye = () => {
    setEyeComfort((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(EYE_KEY, next ? '1' : '0');
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  const toggleVoice = async () => {
    if (voiceOn) {
      setVoiceOn(false);
      try {
        window.localStorage.setItem(VOICE_KEY, '0');
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
      return;
    }
    // เปิดครั้งแรก: ขออนุญาตแจ้งเตือน (ถ้าเบราว์เซอร์รองรับ) แล้วทดสอบเสียง
    try {
      if ('Notification' in window && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
    } catch {
      // ไม่ได้รับอนุญาตก็ยังใช้เสียงพูดในหน้าเว็บได้
    }
    setVoiceOn(true);
    try {
      window.localStorage.setItem(VOICE_KEY, '1');
    } catch {
      // ignore quota errors
    }
    speakThai('เปิดแจ้งเตือนเสียงแล้ว ถ้ายังไม่ได้ทำเดลี่พรีเทสต์ ระบบจะเตือนให้วันละครั้ง');
  };

  const maybeRemindDailyPretest = useCallback(async () => {
    if (voiceCheckedRef.current) return;
    voiceCheckedRef.current = true;
    try {
      if (window.localStorage.getItem(VOICE_KEY) !== '1') return;
      const today = bangkokDateKey();
      if (window.localStorage.getItem(VOICE_REMINDED_KEY) === today) return;
      const { gate } = await fetchGovernanceStatus('status');
      if (gate.isExemptRole) return;
      if (!gate.pretest.enabled || gate.pretest.passedToday) return;
      if (gate.bangkokHour < gate.pretest.startHour) return;
      window.localStorage.setItem(VOICE_REMINDED_KEY, today);
      const message = `อย่าลืมทำเดลี่พรีเทสต์วันนี้ ${gate.pretest.totalQuestions} ข้อ ผ่าน ${gate.pretest.passScore} ข้อเพื่อปลดล็อกนะ`;
      speakThai(message);
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Daily Pretest วันนี้ยังไม่ผ่าน', { body: message });
      }
    } catch {
      // เช็กสถานะไม่ได้ก็ไม่เตือน ไม่รบกวนการใช้งาน
    }
  }, []);

  useEffect(() => {
    const onFirstClick = () => {
      void maybeRemindDailyPretest();
    };
    window.addEventListener('pointerdown', onFirstClick, { once: true });
    return () => window.removeEventListener('pointerdown', onFirstClick);
  }, [maybeRemindDailyPretest]);

  const copyProblemInfo = async () => {
    const text = [
      'ขอความช่วยเหลือการใช้เว็บ SMART M.1 EXAM MASTER',
      `ชื่อผู้ใช้: ${username}`,
      `เวอร์ชัน: ${APP_VERSION_TAG}`,
      `เวลา: ${new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}`,
      'ปัญหาที่เจอ: (พิมพ์บอกครูหรือผู้ปกครองตรงนี้)',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      {eyeComfort && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[90] bg-amber-400/15 mix-blend-multiply print:hidden"
        />
      )}
      <div className="fixed bottom-4 right-4 z-[95] flex flex-col items-end gap-2 print:hidden">
        {panelOpen && (
          <div className="w-72 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-bold text-slate-900">ต้องการความช่วยเหลือ?</div>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
                aria-label="ปิดกล่องช่วยเหลือ"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              ถ้าเข้าไม่ได้ ทำข้อสอบแล้วค้าง หรือคะแนนไม่ขึ้น ให้บอกครูหรือผู้ปกครอง
              แล้วกดปุ่มคัดลอกข้อมูลด้านล่างส่งไปให้ท่านดู จะช่วยแก้ได้เร็วขึ้น
            </p>
            <button
              type="button"
              onClick={() => void copyProblemInfo()}
              className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#0F4C81] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B3A63]"
            >
              <Copy className="h-4 w-4" />
              {copied ? 'คัดลอกแล้ว นำไปวางส่งได้เลย' : 'คัดลอกข้อมูลปัญหา'}
            </button>
            <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={toggleEye}
                className="inline-flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <span className="inline-flex items-center gap-2">
                  <Eye className="h-4 w-4" /> โหมดถนอมสายตา
                </span>
                <span className={eyeComfort ? 'text-emerald-700' : 'text-slate-400'}>
                  {eyeComfort ? 'เปิดอยู่' : 'ปิดอยู่'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void toggleVoice()}
                className="inline-flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <span className="inline-flex items-center gap-2">
                  {voiceOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  แจ้งเตือนเสียง
                </span>
                <span className={voiceOn ? 'text-emerald-700' : 'text-slate-400'}>
                  {voiceOn ? 'เปิดอยู่' : 'ปิดอยู่'}
                </span>
              </button>
              <p className="text-[11px] leading-relaxed text-slate-500">
                เปิดแจ้งเตือนเสียงแล้ว ระบบจะขออนุญาตแจ้งเตือนและพูดเตือน Daily Pretest
                ให้วันละครั้งเมื่อถึงเวลาและยังทำไม่ผ่าน
              </p>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-[#0F4C81] text-white shadow-lg transition hover:bg-[#0B3A63]"
          aria-label="ช่วยเหลือและตั้งค่าความสบายตา"
          title="ช่วยเหลือ / ถนอมสายตา / แจ้งเตือนเสียง"
        >
          <HelpCircle className="h-6 w-6" />
        </button>
      </div>
    </>
  );
};
