import React from 'react';
import type { VirtualLcdState } from '../types/virtual';

interface LcdDisplayProps {
  lcd: VirtualLcdState;
}

const BACKLIGHT_STYLES: Record<
  VirtualLcdState['backlight'],
  { bg: string; border: string; text: string; glow: string; cellBg: string }
> = {
  green: {
    bg: 'bg-[#193A1E]',
    border: 'border-[#2E7D32]/70',
    text: 'text-[#B8FF9E]',
    glow: 'shadow-[0_0_24px_rgba(34,197,94,0.22)]',
    cellBg: 'bg-[#102614]/80',
  },
  amber: {
    bg: 'bg-[#3B2B09]',
    border: 'border-[#D97706]/70',
    text: 'text-[#FFE08A]',
    glow: 'shadow-[0_0_24px_rgba(245,158,11,0.25)]',
    cellBg: 'bg-[#251A05]/80',
  },
  red: {
    bg: 'bg-[#421114]',
    border: 'border-[#DC2626]/80',
    text: 'text-[#FF9E9E]',
    glow: 'shadow-[0_0_28px_rgba(239,68,68,0.34)]',
    cellBg: 'bg-[#28080A]/80',
  },
  orange: {
    bg: 'bg-[#3D1F0B]',
    border: 'border-[#EA580C]/75',
    text: 'text-[#FFC299]',
    glow: 'shadow-[0_0_24px_rgba(249,115,22,0.28)]',
    cellBg: 'bg-[#261205]/80',
  },
};

export const LcdDisplay: React.FC<LcdDisplayProps> = ({ lcd }) => {
  const s = BACKLIGHT_STYLES[lcd.backlight] || BACKLIGHT_STYLES.green;
  const row1 = (lcd.line1 || '').padEnd(16).slice(0, 16).split('');
  const row2 = (lcd.line2 || '').padEnd(16).slice(0, 16).split('');

  return (
    <div className="rounded-lg border-2 border-[#2A3342] bg-[#10141B] p-3 shadow-inner">
      {/* PCB silkscreen header + mounting holes */}
      <div className="mb-2 flex items-center justify-between px-1">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full border border-[#5B677A] bg-[#06090F]" />
          <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-slate-400">
            LCD1602A • VIRTUAL 16×2 MODULE
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[9px] uppercase text-slate-500">SIMULATION</span>
          <span className="h-2.5 w-2.5 rounded-full border border-[#5B677A] bg-[#06090F]" />
        </div>
      </div>

      {/* Glowing backlit character matrix */}
      <div className={`rounded border p-2.5 transition-colors duration-300 ${s.bg} ${s.border} ${s.glow}`}>
        <div className="grid grid-cols-16 gap-[3px] mb-[4px]" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
          {row1.map((ch, i) => (
            <div
              key={`r1-${i}`}
              className={`flex h-7 items-center justify-center rounded-[2px] font-mono text-sm font-bold leading-none sm:text-base ${s.cellBg} ${s.text}`}
            >
              {ch === ' ' ? '\u00A0' : ch}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-16 gap-[3px]" style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}>
          {row2.map((ch, i) => (
            <div
              key={`r2-${i}`}
              className={`flex h-7 items-center justify-center rounded-[2px] font-mono text-sm font-bold leading-none sm:text-base ${s.cellBg} ${s.text}`}
            >
              {ch === ' ' ? '\u00A0' : ch}
            </div>
          ))}
        </div>
      </div>

      {/* Pin header visual */}
      <div className="mt-2 flex items-center justify-between px-1">
        <div className="flex gap-1">
          {[...Array(16)].map((_, i) => (
            <span key={i} className="h-1.5 w-1.5 rounded-full bg-amber-400/50" />
          ))}
        </div>
        <span className="font-mono text-[8px] uppercase tracking-wider text-slate-500">
          VSS VDD V0 RS RW E D0–D7 A K
        </span>
      </div>
    </div>
  );
};
