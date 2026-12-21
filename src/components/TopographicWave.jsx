import { useMemo } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import { X } from 'lucide-react';
import { formatShortDay } from '../utils/time.js';
import { formatTemp, tempValue } from '../utils/units.js';
import { tempToOklch } from '../utils/colorAndContrast.js';
import { getWmoLabel } from '../services/wmoCodes.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Borderless 7-Day Glowing Topographic Wave.
 * - Uses d3-shape curveMonotoneX (Michael Steffen 1990 zero-overshoot monotone spline)
 * - Uses layered translucent strokes (ZERO SVG <feGaussianBlur> for Safari 60 FPS!)
 * - Uses Jan 2021 D65-exact oklch() perceptual temperature gradient
 */

export default function TopographicWave({ daily = [] }) {
  const waveOpen = useNowcastStore((s) => s.waveOpen);
  const setWaveOpen = useNowcastStore((s) => s.setWaveOpen);
  const unit = useNowcastStore((s) => s.unit);

  const chart = useMemo(() => {
    if (!daily || daily.length === 0) return null;
    const W = 840;
    const H = 180;
    const padX = 48;
    const padTop = 30;
    const padBot = 38;

    const highs = daily.map((d) => tempValue(d.temp_max, unit));
    const lows = daily.map((d) => tempValue(d.temp_min, unit));
    const minVal = Math.min(...lows) - 2;
    const maxVal = Math.max(...highs) + 2;
    const span = Math.max(1, maxVal - minVal);

    const toX = (i) => padX + (i / Math.max(1, daily.length - 1)) * (W - padX * 2);
    const toY = (v) => padTop + (1 - (v - minVal) / span) * (H - padTop - padBot);

    const pts = daily.map((d, i) => ({
      x: toX(i),
      yHigh: toY(highs[i]),
      yLow: toY(lows[i]),
      rawHigh: d.temp_max,
      rawLow: d.temp_min,
      prob: d.precipitation_prob_max ?? 0,
      code: d.weather_code,
      label: formatShortDay(d.date, i),
    }));

    const highLine = line()
      .x((p) => p.x)
      .y((p) => p.yHigh)
      .curve(curveMonotoneX)(pts);

    const lowLine = line()
      .x((p) => p.x)
      .y((p) => p.yLow)
      .curve(curveMonotoneX)(pts);

    const bandArea = area()
      .x((p) => p.x)
      .y0((p) => p.yLow)
      .y1((p) => p.yHigh)
      .curve(curveMonotoneX)(pts);

    const avgTempC = daily.reduce((acc, d) => acc + d.temp_max, 0) / daily.length;
    const strokeStart = tempToOklch(Math.min(...daily.map((d) => d.temp_min)));
    const strokeEnd = tempToOklch(Math.max(...daily.map((d) => d.temp_max)));

    return { W, H, pts, highLine, lowLine, bandArea, avgTempC, strokeStart, strokeEnd };
  }, [daily, unit]);

  if (!waveOpen || !chart) return null;

  return (
    <div
      className="fixed inset-x-0 bottom-[calc(44px+env(safe-area-inset-bottom))] z-45 px-3 sm:px-10 py-4 sm:py-6 bg-[#070b14]/94 border-t border-white/15 max-h-[65dvh] overflow-y-auto animate-optical-bloom"
      role="dialog"
      aria-label="7-day temperature topographic wave"
    >
      <div className="max-w-[min(94vw,1440px)] mx-auto">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5 min-w-0">
            <span className="font-display text-xs sm:text-sm 2xl:text-base uppercase tracking-[0.18em] text-white/90 font-medium">
              7-Day Weather Outlook
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-optical text-white/70">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 rounded-full bg-amber-300" />
                <span>High Temp</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t border-dashed border-sky-200/70" />
                <span>Low Temp</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1 h-2.5 rounded-full bg-sky-400" />
                <span>Rain Chance</span>
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setWaveOpen(false)}
            className="text-white/65 hover:text-white p-1 cursor-pointer"
            aria-label="Close 7-day forecast"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="w-full h-44 sm:h-52 overflow-visible">
          <defs>
            <linearGradient id="tempOklchGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={chart.strokeStart} />
              <stop offset="100%" stopColor={chart.strokeEnd} />
            </linearGradient>
            <linearGradient id="bandFillGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(125, 211, 252, 0.22)" />
              <stop offset="100%" stopColor="rgba(125, 211, 252, 0.02)" />
            </linearGradient>
          </defs>

          {/* Soft band between daily high & low */}
          <path d={chart.bandArea} fill="url(#bandFillGrad)" />

          {/* Layered glow strokes (zero SVG feGaussianBlur filter!) */}
          <path d={chart.highLine} fill="none" stroke="url(#tempOklchGrad)" strokeWidth="8" strokeOpacity="0.18" />
          <path d={chart.highLine} fill="none" stroke="url(#tempOklchGrad)" strokeWidth="2.4" />
          <path d={chart.lowLine} fill="none" stroke="rgba(186, 230, 253, 0.45)" strokeWidth="1.4" strokeDasharray="4 4" />

          {chart.pts.map((p) => (
            <g key={p.label}>
              {/* Vertical rain-probability filament */}
              {p.prob > 5 && (
                <line
                  x1={p.x}
                  y1={p.yLow + 8}
                  x2={p.x}
                  y2={p.yLow + 8 + (p.prob / 100) * 26}
                  stroke="rgba(56, 189, 248, 0.65)"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
              <circle cx={p.x} cy={p.yHigh} r="3.5" fill="#ffffff" />
              <text
                x={p.x}
                y={p.yHigh - 11}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="12"
                fontFamily="JetBrains Mono, monospace"
                fontWeight="500"
              >
                {formatTemp(p.rawHigh, unit)}
              </text>
              <text
                x={p.x}
                y={p.yLow + 17}
                textAnchor="middle"
                fill="rgba(255,255,255,0.62)"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatTemp(p.rawLow, unit)}
              </text>
              <text
                x={p.x}
                y={chart.H - 12}
                textAnchor="middle"
                fill="rgba(255,255,255,0.85)"
                fontSize="11"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {p.label}
              </text>
              <title>{`${p.label}: ${getWmoLabel(p.code)} · ${p.prob}% precip`}</title>
            </g>
          ))}
        </svg>

        {/* Clear daily condition & rain chance row */}
        <div className="mt-2 grid grid-cols-7 gap-1 text-center border-t border-white/10 pt-2">
          {chart.pts.map((p) => (
            <div key={p.label} className="min-w-0 px-0.5">
              <p className="text-[10px] sm:text-[11px] text-white/80 truncate" title={getWmoLabel(p.code)}>
                {getWmoLabel(p.code)}
              </p>
              <p className="text-[9px] sm:text-[10px] font-mono-optical text-sky-300/85">
                {p.prob > 5 ? `${p.prob}% rain` : 'Dry'}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
