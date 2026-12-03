import {
  Loader2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Volume2,
} from 'lucide-react';
import type { VoiceSessionStatus } from '../types/booking';

interface VoiceCallPanelProps {
  status: VoiceSessionStatus;
  isMuted: boolean;
  isConnected: boolean;
  audioLevel: number;
  selectedVoice: string;
  onVoiceChange: (voice: string) => void;
  onStart: () => void;
  onEnd: () => void;
  onToggleMute: () => void;
}

const VOICE_OPTIONS = [
  { value: 'Zephyr', label: 'Zephyr (Bright)' },
  { value: 'Puck', label: 'Puck (Friendly)' },
  { value: 'Kore', label: 'Kore (Calm)' },
  { value: 'Charon', label: 'Charon (Steady)' },
  { value: 'Fenrir', label: 'Fenrir (Warm)' },
];

function getStatusMeta(status: VoiceSessionStatus): {
  title: string;
  subtitle: string;
  toneClass: string;
  ringColor: string;
} {
  switch (status) {
    case 'connecting':
      return {
        title: 'Connecting voice channel',
        subtitle: 'Requesting microphone and establishing WebRTC session...',
        toneClass: 'text-blue-700',
        ringColor: 'border-blue-600 bg-blue-50 text-blue-700',
      };
    case 'listening':
      return {
        title: 'Live listening active',
        subtitle:
          'Speak naturally anytime. Automatic pause detection is enabled.',
        toneClass: 'text-emerald-700',
        ringColor: 'border-emerald-600 bg-emerald-50 text-emerald-700',
      };
    case 'customer_speaking':
      return {
        title: 'Customer speaking',
        subtitle: 'Capturing speech continuously...',
        toneClass: 'text-blue-700',
        ringColor: 'border-blue-700 bg-blue-50 text-blue-700',
      };
    case 'ai_speaking':
      return {
        title: 'AI speaking',
        subtitle: 'You can interrupt naturally at any time to correct or reply.',
        toneClass: 'text-slate-900',
        ringColor: 'border-slate-900 bg-slate-100 text-slate-900',
      };
    case 'muted':
      return {
        title: 'Microphone muted',
        subtitle: 'Call remains connected. Unmute to continue speaking.',
        toneClass: 'text-amber-700',
        ringColor: 'border-amber-600 bg-amber-50 text-amber-700',
      };
    case 'error':
      return {
        title: 'Connection interrupted',
        subtitle: 'Review the notice above and start a fresh call.',
        toneClass: 'text-red-700',
        ringColor: 'border-red-600 bg-red-50 text-red-700',
      };
    default:
      return {
        title: 'Ready for call',
        subtitle:
          'Click Start Conversation once to speak continuously in Tamil, English, or Tanglish.',
        toneClass: 'text-slate-700',
        ringColor: 'border-slate-300 bg-slate-50 text-slate-700',
      };
  }
}

export function VoiceCallPanel({
  status,
  isMuted,
  isConnected,
  audioLevel,
  selectedVoice,
  onVoiceChange,
  onStart,
  onEnd,
  onToggleMute,
}: VoiceCallPanelProps) {
  const meta = getStatusMeta(status);
  const scale = isConnected && !isMuted ? 1 + audioLevel * 0.22 : 1;
  const barMultipliers = [0.45, 0.78, 1.0, 0.72, 0.48];

  return (
    <section
      id="voice-desk"
      aria-labelledby="voice-desk-heading"
      className="rounded-xl border border-slate-200 bg-white p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5">
        <div>
          <h1
            id="voice-desk-heading"
            className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl text-balance"
          >
            AI RECEPTIONIST
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="voice-select"
            className="text-xs font-medium text-slate-600 whitespace-nowrap"
          >
            Agent Voice
          </label>
          <select
            id="voice-select"
            value={selectedVoice}
            onChange={(e) => onVoiceChange(e.target.value)}
            disabled={isConnected || status === 'connecting'}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:border-slate-300 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          >
            {VOICE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Live Voice Status & Audio-Reactive Indicator */}
      <div className="flex flex-col items-center py-8 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left sm:gap-6">
        <div className="flex flex-col items-center gap-5 sm:flex-row">
          <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
            {isConnected && !isMuted && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-emerald-400/50 transition-transform duration-100"
                style={{ transform: `scale(${scale})` }}
              />
            )}
            <div
              className={`relative flex h-16 w-16 items-center justify-center rounded-full border-2 transition-colors ${meta.ringColor}`}
            >
              {status === 'connecting' ? (
                <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
              ) : status === 'ai_speaking' ? (
                <Volume2 className="h-7 w-7" aria-hidden="true" />
              ) : isMuted ? (
                <MicOff className="h-7 w-7" aria-hidden="true" />
              ) : isConnected ? (
                <Radio className="h-7 w-7" aria-hidden="true" />
              ) : (
                <Mic className="h-7 w-7" aria-hidden="true" />
              )}
            </div>
          </div>

          <div className="max-w-md">
            <div className="flex items-center justify-center gap-2 sm:justify-start">
              <span className={`text-base font-semibold ${meta.toneClass}`}>
                {meta.title}
              </span>
              {isConnected && (
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  · Live Audio
                </span>
              )}
            </div>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              {meta.subtitle}
            </p>
          </div>
        </div>

        {/* Audio level equalizer bars (live microphone amplitude) */}
        <div
          aria-hidden="true"
          className="mt-6 flex h-10 items-end gap-1.5 sm:mt-0"
        >
          {barMultipliers.map((mult, idx) => {
            const active = isConnected && !isMuted;
            const barHeight = active
              ? Math.max(8, Math.round((0.18 + audioLevel * mult) * 38))
              : status === 'ai_speaking'
                ? 18 + ((idx % 2) * 10)
                : 8;
            return (
              <span
                key={idx}
                className={`w-1.5 rounded-full transition-all duration-100 ${
                  status === 'ai_speaking'
                    ? 'bg-slate-900'
                    : active
                      ? 'bg-emerald-600'
                      : 'bg-slate-200'
                }`}
                style={{ height: `${barHeight}px` }}
              />
            );
          })}
        </div>
      </div>

      {/* Primary Call Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
        <div className="flex flex-wrap items-center gap-3">
          {!isConnected ? (
            <button
              type="button"
              onClick={onStart}
              disabled={status === 'connecting'}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0"
            >
              {status === 'connecting' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <Phone className="h-4 w-4" aria-hidden="true" />
                  <span>Start Conversation</span>
                </>
              )}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onEnd}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 whitespace-nowrap shrink-0"
              >
                <PhoneOff className="h-4 w-4" aria-hidden="true" />
                <span>End Conversation</span>
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-pressed={isMuted}
                className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 whitespace-nowrap shrink-0 ${
                  isMuted
                    ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {isMuted ? (
                  <>
                    <MicOff className="h-4 w-4" aria-hidden="true" />
                    <span>Unmute</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span>Mute</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>

        <span className="text-xs text-slate-500">
          Automatic Booking Confirmation
        </span>
      </div>
    </section>
  );
}
