import React, { useEffect, useRef } from 'react';
import { BellRing, Volume2, VolumeX, Zap } from 'lucide-react';
import type { VirtualBuzzerState } from '../types/virtual';

interface BuzzerWidgetProps {
  buzzer: VirtualBuzzerState;
  onToggleMute: (muted: boolean) => void;
  onTestBuzzer: () => void;
}

export const BuzzerWidget: React.FC<BuzzerWidgetProps> = ({
  buzzer,
  onToggleMute,
  onTestBuzzer,
}) => {
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Drive laptop speaker ONLY when Virtual 8051 sets buzzer.active && !buzzer.muted
  useEffect(() => {
    if (!buzzer.active || buzzer.muted) return;

    let stopped = false;
    let timerId: ReturnType<typeof setInterval> | null = null;

    const ensureCtx = () => {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => undefined);
      }
      return audioCtxRef.current;
    };

    const playTone = (freq: number, durMs: number, gainPeak = 0.08) => {
      if (stopped) return;
      const ctx = ensureCtx();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(gainPeak, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durMs / 1000);
    };

    if (buzzer.pattern === 'DANGER_CONTINUOUS') {
      playTone(1950, 260, 0.09);
      timerId = setInterval(() => playTone(1950, 260, 0.09), 340);
    } else if (buzzer.pattern === 'WARNING_PULSE') {
      playTone(1250, 140, 0.06);
      timerId = setInterval(() => playTone(1250, 140, 0.06), 900);
    } else if (buzzer.pattern === 'TEST_BEEP') {
      playTone(1650, 320, 0.08);
    }

    return () => {
      stopped = true;
      if (timerId) clearInterval(timerId);
    };
  }, [buzzer.active, buzzer.muted, buzzer.pattern, buzzer.activation_count]);

  const activeColor =
    buzzer.pattern === 'DANGER_CONTINUOUS'
      ? 'border-red-500/60 bg-red-500/15 text-red-300'
      : buzzer.pattern === 'WARNING_PULSE'
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
        : buzzer.pattern === 'TEST_BEEP'
          ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
          : 'border-[#1B283D] bg-[#0B121E] text-slate-300';

  return (
    <div className={`rounded-lg border p-4 transition-colors ${activeColor}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <div className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-slate-600 bg-[#0A0E14]">
            {buzzer.active && (
              <span
                className={`absolute inset-0 rounded-full animate-ping ${
                  buzzer.pattern === 'DANGER_CONTINUOUS'
                    ? 'bg-red-500/45'
                    : buzzer.pattern === 'TEST_BEEP'
                      ? 'bg-cyan-500/45'
                      : 'bg-amber-500/45'
                }`}
              />
            )}
            <BellRing
              className={`relative h-5 w-5 ${
                buzzer.active
                  ? buzzer.pattern === 'DANGER_CONTINUOUS'
                    ? 'text-red-400 animate-bounce'
                    : 'text-amber-300'
                  : 'text-slate-500'
              }`}
            />
          </div>
          <div>
            <span className="block font-mono text-[10px] uppercase tracking-wider text-slate-400">
              5V Active Buzzer (Virtual)
            </span>
            <span className="font-mono text-lg font-bold tracking-wider">
              {buzzer.active ? 'ON — ' + buzzer.pattern.replace('_', ' ') : 'OFF / STANDBY'}
            </span>
            <span className="block font-mono text-[10px] text-slate-500">
              Driven by Virtual 8051 • Activations: {buzzer.activation_count}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 sm:flex-row">
          <button
            type="button"
            onClick={() => onToggleMute(!buzzer.muted)}
            className="inline-flex items-center justify-center gap-1 rounded border border-[#263956] bg-[#0B121E] px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase text-slate-200 hover:border-cyan-500/40"
          >
            {buzzer.muted ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-amber-400" /> Unmute
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-emerald-400" /> Mute
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onTestBuzzer}
            className="inline-flex items-center justify-center gap-1 rounded border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase text-cyan-200 hover:bg-cyan-500/25"
          >
            <Zap className="h-3.5 w-3.5" /> Test
          </button>
        </div>
      </div>
    </div>
  );
};
