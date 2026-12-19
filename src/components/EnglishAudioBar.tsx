import React, { useEffect, useState } from 'react';
import { Volume2, Square, Headphones } from 'lucide-react';
import {
  EnglishAccent,
  SpeechRateOption,
  isSpeechSynthesisSupported,
  prepareEnglishTextForSpeech,
  speakEnglishText,
  stopEnglishSpeech,
} from '../lib/englishSpeech';

interface EnglishAudioBarProps {
  questionId: string;
  promptText: string;
  choices?: [string, string, string, string];
  allowChoiceAudio?: boolean;
}

const SPEED_OPTIONS: SpeechRateOption[] = [0.75, 1.0, 1.15];

export const EnglishAudioBar: React.FC<EnglishAudioBarProps> = ({
  questionId,
  promptText,
  choices,
  allowChoiceAudio = false,
}) => {
  const [supported] = useState(() => isSpeechSynthesisSupported());
  const [accent, setAccent] = useState<EnglishAccent>('en-US');
  const [rate, setRate] = useState<SpeechRateOption>(1.0);
  const [playingMode, setPlayingMode] = useState<'none' | 'prompt' | 'choices'>('none');
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    stopEnglishSpeech();
    setPlayingMode('none');
    setErrorText(null);
    return () => {
      stopEnglishSpeech();
    };
  }, [questionId]);

  if (!supported) {
    return null;
  }

  const handlePlayPrompt = () => {
    if (playingMode === 'prompt') {
      stopEnglishSpeech();
      setPlayingMode('none');
      return;
    }
    setErrorText(null);
    const spoken = prepareEnglishTextForSpeech(promptText);
    speakEnglishText(spoken, {
      accent,
      rate,
      onStart: () => setPlayingMode('prompt'),
      onEnd: () => setPlayingMode('none'),
      onError: (msg) => {
        setPlayingMode('none');
        setErrorText(msg);
      },
    });
  };

  const handlePlayChoices = () => {
    if (!choices) return;
    if (playingMode === 'choices') {
      stopEnglishSpeech();
      setPlayingMode('none');
      return;
    }
    setErrorText(null);
    const letters = ['A', 'B', 'C', 'D'];
    const combined = choices
      .map((c, idx) => `Option ${letters[idx]}. ${prepareEnglishTextForSpeech(c)}`)
      .join('. ');

    speakEnglishText(combined, {
      accent,
      rate,
      onStart: () => setPlayingMode('choices'),
      onEnd: () => setPlayingMode('none'),
      onError: (msg) => {
        setPlayingMode('none');
        setErrorText(msg);
      },
    });
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
            <Headphones className="h-3.5 w-3.5 text-[#0F4C81]" />
            เสียงอ่านภาษาอังกฤษ
          </span>

          <button
            type="button"
            onClick={handlePlayPrompt}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              playingMode === 'prompt'
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-[#0F4C81] text-white hover:bg-[#0B3A63]'
            }`}
          >
            {playingMode === 'prompt' ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" />
                หยุดเสียง
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5" />
                ฟังโจทย์
              </>
            )}
          </button>

          {allowChoiceAudio && choices && (
            <button
              type="button"
              onClick={handlePlayChoices}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                playingMode === 'choices'
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {playingMode === 'choices' ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  หยุดตัวเลือก
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  ฟังตัวเลือก A–D
                </>
              )}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Accent segmented control */}
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="เลือกสำเนียงภาษาอังกฤษ"
          >
            {(
              [
                { value: 'en-US', label: 'US' },
                { value: 'en-GB', label: 'UK' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  stopEnglishSpeech();
                  setPlayingMode('none');
                  setAccent(opt.value);
                }}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap ${
                  accent === opt.value
                    ? 'bg-[#0F4C81] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Speed segmented control */}
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5"
            role="group"
            aria-label="ความเร็วเสียงอ่าน"
          >
            {SPEED_OPTIONS.map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => {
                  stopEnglishSpeech();
                  setPlayingMode('none');
                  setRate(spd);
                }}
                className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors tabular-nums whitespace-nowrap ${
                  rate === spd
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorText && (
        <div className="mt-2 text-xs text-rose-700">{errorText}</div>
      )}
    </div>
  );
};
