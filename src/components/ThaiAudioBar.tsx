import React, { useEffect, useState } from 'react';
import { Volume2, Square, Turtle, VolumeX } from 'lucide-react';
import {
  getThaiVoiceAvailability,
  isThaiSpeechSupported,
  speakThaiText,
  stopThaiSpeech,
  subscribeThaiVoicesChange,
} from '../lib/thaiSpeech';
import type { ThaiVoiceAvailability } from '../lib/thaiSpeech';

interface ThaiAudioBarProps {
  text: string;
  label?: string;
  compact?: boolean;
  className?: string;
}

export const ThaiAudioBar: React.FC<ThaiAudioBarProps> = ({
  text,
  label = 'ฟังเสียงภาษาไทย',
  compact = false,
  className = '',
}) => {
  const [speaking, setSpeaking] = useState(false);
  const [slowMode, setSlowMode] = useState(false);
  const [voiceState, setVoiceState] = useState<ThaiVoiceAvailability>(() =>
    getThaiVoiceAvailability()
  );
  const [missingNotice, setMissingNotice] = useState(false);
  const supported = isThaiSpeechSupported();

  useEffect(() => {
    const sync = () => {
      const next = getThaiVoiceAvailability();
      setVoiceState(next);
      if (next === 'ready') setMissingNotice(false);
    };
    sync();
    return subscribeThaiVoicesChange(sync);
  }, []);

  useEffect(() => {
    return () => {
      stopThaiSpeech();
    };
  }, []);

  useEffect(() => {
    if (speaking) {
      stopThaiSpeech();
      setSpeaking(false);
    }
    setMissingNotice(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  if (!supported || !text.trim()) return null;

  // Only warn about a missing Thai voice AFTER the child pressed play and
  // it failed; a permanent amber badge clutters every question screen.
  const isMissingVoice = missingNotice;

  const handleTogglePlay = () => {
    if (speaking) {
      stopThaiSpeech();
      setSpeaking(false);
      return;
    }
    setSpeaking(true);
    const ok = speakThaiText(text, {
      rate: slowMode ? 0.76 : 0.96,
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
      onMissingVoice: () => {
        setSpeaking(false);
        setMissingNotice(true);
        setVoiceState('missing');
      },
    });
    if (!ok) setSpeaking(false);
  };

  return (
    <div className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleTogglePlay();
        }}
        title={
          isMissingVoice
            ? 'เบราว์เซอร์/เครื่องนี้ยังไม่มีเสียงอ่านภาษาไทย'
            : speaking
              ? 'หยุดอ่านออกเสียง'
              : 'อ่านออกเสียงภาษาไทย (รองรับเศษส่วนและสัญลักษณ์)'
        }
        className={`inline-flex items-center gap-1 rounded-md border font-semibold transition-colors whitespace-nowrap ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'min-h-[34px] px-2.5 py-1 text-xs'
        } ${
          isMissingVoice
            ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
            : speaking
              ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
              : 'border-slate-200 bg-white text-slate-700 hover:border-[#0F4C81] hover:text-[#0F4C81]'
        }`}
      >
        {isMissingVoice ? (
          <VolumeX className="h-3.5 w-3.5" />
        ) : speaking ? (
          <Square className="h-3 w-3 fill-current" />
        ) : (
          <Volume2 className="h-3.5 w-3.5" />
        )}
        <span>{isMissingVoice ? 'ไม่มีเสียงไทย' : speaking ? 'หยุดเสียง' : label}</span>
      </button>
      {!isMissingVoice && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            const next = !slowMode;
            setSlowMode(next);
            if (speaking) {
              speakThaiText(text, {
                rate: next ? 0.76 : 0.96,
                onEnd: () => setSpeaking(false),
                onError: () => setSpeaking(false),
                onMissingVoice: () => {
                  setSpeaking(false);
                  setMissingNotice(true);
                  setVoiceState('missing');
                },
              });
            }
          }}
          title={slowMode ? 'สลับเป็นความเร็วปกติ' : 'อ่านช้าลงเพื่อฟังชัด ๆ'}
          className={`inline-flex items-center gap-0.5 rounded-md border font-medium transition-colors whitespace-nowrap ${
            compact ? 'px-1.5 py-0.5 text-[10.5px]' : 'min-h-[34px] px-2 py-1 text-[11px]'
          } ${
            slowMode
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-slate-200 bg-slate-50 text-slate-500 hover:text-slate-800'
          }`}
        >
          <Turtle className="h-3 w-3" />
          <span>ช้า</span>
        </button>
      )}
      {isMissingVoice && (
        <span className="text-[11px] font-medium text-amber-800">
          เบราว์เซอร์นี้ไม่มีเสียงไทย (แนะนำเปิดใน Chrome/Edge หรือติดตั้งชุดเสียงไทยในระบบ)
        </span>
      )}
    </div>
  );
};
