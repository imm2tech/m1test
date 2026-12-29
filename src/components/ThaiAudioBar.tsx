import React, { useEffect, useState } from 'react';
import { Volume2, Square, Turtle } from 'lucide-react';
import {
  isThaiSpeechSupported,
  speakThaiText,
  stopThaiSpeech,
} from '../lib/thaiSpeech';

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
  const supported = isThaiSpeechSupported();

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  if (!supported || !text.trim()) return null;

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
    });
    if (!ok) setSpeaking(false);
  };

  return (
    <div className={`inline-flex items-center gap-1 ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleTogglePlay();
        }}
        title={speaking ? 'หยุดอ่านออกเสียง' : 'อ่านออกเสียงภาษาไทย (รองรับเศษส่วนและสัญลักษณ์)'}
        className={`inline-flex items-center gap-1 rounded-md border font-semibold transition-colors whitespace-nowrap ${
          compact ? 'px-2 py-0.5 text-[11px]' : 'min-h-[34px] px-2.5 py-1 text-xs'
        } ${
          speaking
            ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
            : 'border-slate-200 bg-white text-slate-700 hover:border-[#0F4C81] hover:text-[#0F4C81]'
        }`}
      >
        {speaking ? <Square className="h-3 w-3 fill-current" /> : <Volume2 className="h-3.5 w-3.5" />}
        <span>{speaking ? 'หยุดเสียง' : label}</span>
      </button>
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
    </div>
  );
};
