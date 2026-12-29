import React from 'react';
import type { SecurityState } from '../types';
import { STATE_META } from '../utils/format';

interface DistanceGaugeProps {
  distanceCm: number | null;
  state: SecurityState;
  warningThreshold: number;
  dangerThreshold: number;
  maxScale?: number;
}

export const DistanceGauge: React.FC<DistanceGaugeProps> = ({
  distanceCm,
  state,
  warningThreshold,
  dangerThreshold,
  maxScale = 250,
}) => {
  const cx = 130;
  const cy = 122;
  const radius = 92;
  const startAngle = -215;
  const endAngle = 35;
  const span = endAngle - startAngle; // 250 deg

  const polar = (deg: number, r = radius) => {
    const rad = (deg * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad),
    };
  };

  const arcPath = (a0: number, a1: number, r = radius) => {
    const p0 = polar(a0, r);
    const p1 = polar(a1, r);
    const largeArc = Math.abs(a1 - a0) > 180 ? 1 : 0;
    return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  };

  const clampRatio = (val: number) => Math.max(0, Math.min(1, val / maxScale));
  const dangerAngle = startAngle + clampRatio(dangerThreshold) * span;
  const warningAngle = startAngle + clampRatio(warningThreshold) * span;

  const hasValid = distanceCm !== null && distanceCm !== undefined && Number.isFinite(distanceCm);
  const valueAngle = hasValid ? startAngle + clampRatio(distanceCm) * span : null;
  const meta = STATE_META[state];

  const ticks = [0, 30, 50, 100, 150, 200, 250].filter((t) => t <= maxScale);

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg viewBox="0 0 260 175" className="w-full max-w-[300px]" aria-label="Ultrasonic distance gauge">
        {/* Background track */}
        <path
          d={arcPath(startAngle, endAngle)}
          stroke="#182438"
          strokeWidth="14"
          strokeLinecap="round"
          fill="none"
        />

        {/* Zone segments (subtle outer reference band) */}
        <path
          d={arcPath(startAngle, dangerAngle, radius + 12)}
          stroke="rgba(239,68,68,0.45)"
          strokeWidth="3"
          fill="none"
        />
        <path
          d={arcPath(dangerAngle, warningAngle, radius + 12)}
          stroke="rgba(245,158,11,0.45)"
          strokeWidth="3"
          fill="none"
        />
        <path
          d={arcPath(warningAngle, endAngle, radius + 12)}
          stroke="rgba(16,185,129,0.45)"
          strokeWidth="3"
          fill="none"
        />

        {/* Active value arc */}
        {valueAngle !== null && (
          <path
            d={arcPath(startAngle, valueAngle)}
            stroke={meta.hex}
            strokeWidth="14"
            strokeLinecap="round"
            fill="none"
            className="transition-all duration-300"
          />
        )}

        {/* Scale ticks */}
        {ticks.map((t) => {
          const deg = startAngle + clampRatio(t) * span;
          const pInner = polar(deg, radius - 14);
          const pOuter = polar(deg, radius - 9);
          const pLabel = polar(deg, radius - 26);
          return (
            <g key={t}>
              <line
                x1={pInner.x}
                y1={pInner.y}
                x2={pOuter.x}
                y2={pOuter.y}
                stroke="#415572"
                strokeWidth="1.2"
              />
              <text
                x={pLabel.x}
                y={pLabel.y + 3}
                textAnchor="middle"
                fill="#64748B"
                fontSize="8.5"
                fontFamily="JetBrains Mono, monospace"
              >
                {t}
              </text>
            </g>
          );
        })}

        {/* Marker dot on active tip */}
        {valueAngle !== null && (() => {
          const pt = polar(valueAngle, radius);
          return (
            <circle
              cx={pt.x}
              cy={pt.y}
              r="5"
              fill="#F8FAFC"
              stroke={meta.hex}
              strokeWidth="2.5"
              className="transition-all duration-300"
            />
          );
        })()}

        {/* Center readout */}
        <text
          x={cx}
          y={cy - 10}
          textAnchor="middle"
          fill={hasValid ? '#F1F5F9' : '#64748B'}
          fontSize="36"
          fontWeight="700"
          fontFamily="JetBrains Mono, monospace"
        >
          {hasValid ? (distanceCm >= 100 ? distanceCm.toFixed(0) : distanceCm.toFixed(1)) : '---'}
        </text>
        <text
          x={cx}
          y={cy + 10}
          textAnchor="middle"
          fill="#64748B"
          fontSize="10"
          fontWeight="600"
          letterSpacing="0.14em"
          fontFamily="JetBrains Mono, monospace"
        >
          {hasValid ? 'CENTIMETRES' : state === 'SENSOR_ERROR' ? 'INVALID ECHO' : 'NO READING'}
        </text>
        <text
          x={cx}
          y={cy + 30}
          textAnchor="middle"
          fill={meta.hex}
          fontSize="10"
          fontWeight="600"
          letterSpacing="0.1em"
          fontFamily="JetBrains Mono, monospace"
        >
          {`DANGER <${dangerThreshold} | WARN ≤${warningThreshold}`}
        </text>
      </svg>
    </div>
  );
};
