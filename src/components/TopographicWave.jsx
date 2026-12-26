import { useMemo, useState } from 'react';
import { area, curveMonotoneX, line } from 'd3-shape';
import { List, TrendingUp, X } from 'lucide-react';
import { formatShortDay } from '../utils/time.js';
import { formatTemp, formatWind, tempValue } from '../utils/units.js';
import { tempToOklch } from '../utils/colorAndContrast.js';
import { getWmoLabel } from '../services/wmoCodes.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Interactive 7-Day Weather Outlook (Wave + Structured List toggle).
 * - Uses d3-shape curveMonotoneX (Michael Steffen 1990 zero-overshoot monotone spline)
 * - Uses layered translucent strokes (ZERO SVG <feGaussianBlur> for Safari 60 FPS!)
 * - Touchable day columns & SVG nodes + Wave/List view toggle
 */

export default function TopographicWave({ daily = [] }) {
  const waveOpen = useNowcastStore((s) => s.waveOpen);
  const setWaveOpen = useNowcastStore((s) => s.setWaveOpen);
  const unit = useNowcastStore((s) => s.unit);

  const [viewMode, setViewMode] = useState('wave'); // 'wave' | 'list'
  const [selectedIdx, setSelectedIdx] = useState(0);

  const chart = useMemo(() => {
    if (!daily || daily.length === 0) return null;
    const W = 840;
    const H = 172;
    const padX = 52;
    const padTop = 30;
    const padBot = 36;

    const highs = daily.map((d) => tempValue(d.temp_max, unit));
    const lows = daily.map((d) => tempValue(d.temp_min, unit));
    const minVal = Math.min(...lows) - 2;
    const maxVal = Math.max(...highs) + 2;
    const span = Math.max(1, maxVal - minVal);

    const toX = (i) => padX + (i / Math.max(1, daily.length - 1)) * (W - padX * 2);
    const toY = (v) => padTop + (1 - (v - minVal) / span) * (H - padTop - padBot);

    const pts = daily.map((d, i) => ({
      index: i,
      x: toX(i),
      yHigh: toY(highs[i]),
      yLow: toY(lows[i]),
      rawHigh: d.temp_max,
      rawLow: d.temp_min,
      prob: Math.round(d.precipitation_prob_max ?? 0),
      wind: d.wind_max ?? 0,
      uv: Math.round(d.uv_max ?? 0),
      code: d.weather_code,
      condition: getWmoLabel(d.weather_code),
      label: formatShortDay(d.date, i),
      date: d.date,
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

    const strokeStart = tempToOklch(Math.min(...daily.map((d) => d.temp_min)));
    const strokeEnd = tempToOklch(Math.max(...daily.map((d) => d.temp_max)));

    return { W, H, pts, highLine, lowLine, bandArea, strokeStart, strokeEnd, minVal, maxVal, span };
  }, [daily, unit]);

  if (!waveOpen || !chart) return null;

  const safeIdx = Math.min(selectedIdx, chart.pts.length - 1);
  const activeDay = chart.pts[safeIdx];

  return (
    <div
      className="aether-wave-sheet fixed inset-x-0 bottom-[calc(44px+env(safe-area-inset-bottom))] z-45 px-3 sm:px-8 lg:px-10 py-3.5 sm:py-5 bg-[#070b14]/94 border-t border-white/15 max-h-[72dvh] overflow-y-auto animate-optical-bloom"
      role="dialog"
      aria-label="7-day weather outlook"
    >
      <div className="max-w-[min(95vw,1440px)] 2xl:max-w-[1720px] mx-auto">
        {/* Header: Title + Wave/List Toggle + Close */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-3 sm:gap-5 min-w-0">
            <span className="aether-wave-title font-display text-xs sm:text-sm 2xl:text-base uppercase tracking-[0.18em] text-white/95 font-medium">
              7-Day Weather Outlook
            </span>

            {viewMode === 'wave' && (
              <div className="hidden md:flex items-center gap-3 text-[11px] font-mono-optical text-white/70">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 rounded-full bg-amber-300" />
                  <span>High</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-sky-200/70" />
                  <span>Low</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-1 h-2.5 rounded-full bg-sky-400" />
                  <span>Rain %</span>
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Wave / List View Toggle */}
            <div
              className="inline-flex items-center p-0.5 rounded-full border border-white/18 bg-white/[0.04] text-[10px] sm:text-[11px] font-mono-optical"
              role="tablist"
              aria-label="Forecast view mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'wave'}
                onClick={() => setViewMode('wave')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                  viewMode === 'wave' ? 'bg-white text-[#070b14] font-semibold' : 'text-white/75 hover:text-white'
                }`}
              >
                <TrendingUp className="w-3 h-3" />
                <span>Wave</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
                  viewMode === 'list' ? 'bg-white text-[#070b14] font-semibold' : 'text-white/75 hover:text-white'
                }`}
              >
                <List className="w-3 h-3" />
                <span>List</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setWaveOpen(false)}
              className="text-white/65 hover:text-white p-1.5 cursor-pointer"
              aria-label="Close 7-day forecast"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Selected Day Spotlight Strip (Always clear & structured) */}
        {activeDay && (
          <div className="mb-3 px-3 py-2 rounded-xl bg-white/[0.05] border border-white/12 flex flex-wrap items-center justify-between gap-2 text-xs font-mono-optical">
            <div className="flex items-center gap-2.5">
              <span className="px-2 py-0.5 rounded-full bg-sky-400/20 border border-sky-300/35 text-sky-200 font-semibold uppercase tracking-wider text-[10px]">
                {activeDay.label}
              </span>
              <span className="font-display text-sm text-white font-medium">{activeDay.condition}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:gap-5 text-[11px] text-white/80">
              <span>
                H <strong className="text-white">{formatTemp(activeDay.rawHigh, unit)}</strong> / L{' '}
                <strong className="text-white/85">{formatTemp(activeDay.rawLow, unit)}</strong>
              </span>
              <span className="text-sky-300">Rain {activeDay.prob}%</span>
              <span>Wind {formatWind(activeDay.wind, unit)}</span>
              <span>UV {activeDay.uv}</span>
            </div>
          </div>
        )}

        {viewMode === 'wave' ? (
          <div className="overflow-x-auto no-scrollbar">
            <div className="min-w-[540px] sm:min-w-0">
              <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="w-full h-36 sm:h-44 2xl:h-52 overflow-visible select-none">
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

              <path d={chart.bandArea} fill="url(#bandFillGrad)" />
              <path d={chart.highLine} fill="none" stroke="url(#tempOklchGrad)" strokeWidth="8" strokeOpacity="0.18" />
              <path d={chart.highLine} fill="none" stroke="url(#tempOklchGrad)" strokeWidth="2.4" />
              <path
                d={chart.lowLine}
                fill="none"
                stroke="rgba(186, 230, 253, 0.45)"
                strokeWidth="1.4"
                strokeDasharray="4 4"
              />

              {chart.pts.map((p) => {
                const isSelected = p.index === safeIdx;
                return (
                  <g
                    key={p.date || p.label}
                    onClick={() => setSelectedIdx(p.index)}
                    className="cursor-pointer"
                  >
                    {/* Invisible generous touch target per column */}
                    <rect x={p.x - 42} y={0} width={84} height={chart.H} fill="transparent" />

                    {isSelected && (
                      <line
                        x1={p.x}
                        y1={10}
                        x2={p.x}
                        y2={chart.H - 22}
                        stroke="rgba(125, 211, 252, 0.4)"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                    )}

                    {p.prob > 5 && (
                      <line
                        x1={p.x}
                        y1={p.yLow + 8}
                        x2={p.x}
                        y2={p.yLow + 8 + (p.prob / 100) * 24}
                        stroke="rgba(56, 189, 248, 0.72)"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    )}

                    {isSelected && <circle cx={p.x} cy={p.yHigh} r="7.5" fill="rgba(125, 211, 252, 0.28)" />}
                    <circle
                      cx={p.x}
                      cy={p.yHigh}
                      r={isSelected ? '4.5' : '3.5'}
                      fill={isSelected ? '#7dd3fc' : '#ffffff'}
                    />

                    <text
                      x={p.x}
                      y={p.yHigh - 12}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="12"
                      fontFamily="JetBrains Mono, monospace"
                      fontWeight={isSelected ? '700' : '500'}
                    >
                      {formatTemp(p.rawHigh, unit)}
                    </text>
                    <text
                      x={p.x}
                      y={p.yLow + 17}
                      textAnchor="middle"
                      fill="rgba(255,255,255,0.68)"
                      fontSize="10"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatTemp(p.rawLow, unit)}
                    </text>
                    <text
                      x={p.x}
                      y={chart.H - 8}
                      textAnchor="middle"
                      fill={isSelected ? '#7dd3fc' : 'rgba(255,255,255,0.85)'}
                      fontSize="11"
                      fontWeight={isSelected ? '700' : '500'}
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {p.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Touchable 7-day structured summary buttons in exact order */}
            <div className="mt-2 grid grid-cols-7 gap-1 border-t border-white/10 pt-2">
              {chart.pts.map((p) => {
                const isSelected = p.index === safeIdx;
                return (
                  <button
                    key={p.date || p.label}
                    type="button"
                    onClick={() => setSelectedIdx(p.index)}
                    className={`min-w-0 min-h-[44px] px-1 py-1.5 rounded-lg text-center transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-sky-400/18 border border-sky-300/40'
                        : 'hover:bg-white/[0.06] border border-transparent'
                    }`}
                  >
                    <p className="text-[10px] sm:text-[11px] font-medium text-white/90 truncate">{p.condition}</p>
                    <p className="text-[9px] sm:text-[10px] font-mono-optical text-sky-300/90 mt-0.5">
                      {p.prob > 5 ? `${p.prob}% rain` : 'Dry'}
                    </p>
                  </button>
                );
              })}
              </div>
            </div>
          </div>
        ) : (
          /* Structured Touchable List View (Today -> Day 7 in exact order) */
          <div className="divide-y divide-white/10">
            {chart.pts.map((p) => {
              const isSelected = p.index === safeIdx;
              const lowPct = ((tempValue(p.rawLow, unit) - chart.minVal) / chart.span) * 100;
              const highPct = ((tempValue(p.rawHigh, unit) - chart.minVal) / chart.span) * 100;
              return (
                <button
                  key={p.date || p.label}
                  type="button"
                  onClick={() => setSelectedIdx(p.index)}
                  className={`w-full min-h-[44px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-sky-400/14' : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="w-11 sm:w-16 font-display text-xs sm:text-sm font-medium text-white shrink-0">
                    {p.label}
                  </span>
                  <span className="flex-1 min-w-0 text-xs sm:text-sm text-white/80 truncate">{p.condition}</span>
                  <span className="w-12 text-[11px] font-mono-optical text-sky-300 shrink-0 text-right">
                    {p.prob > 5 ? `${p.prob}%` : 'Dry'}
                  </span>
                  <div className="hidden sm:flex flex-1 max-w-[220px] items-center gap-2 font-mono-optical text-xs">
                    <span className="text-white/60 w-8 text-right">{formatTemp(p.rawLow, unit)}</span>
                    <div className="relative flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="absolute inset-y-0 rounded-full bg-gradient-to-r from-sky-300 to-amber-300"
                        style={{
                          left: `${Math.max(0, lowPct)}%`,
                          width: `${Math.max(8, highPct - lowPct)}%`,
                        }}
                      />
                    </div>
                    <span className="text-white font-medium w-8">{formatTemp(p.rawHigh, unit)}</span>
                  </div>
                  <span className="sm:hidden font-mono-optical text-xs text-white/85 shrink-0">
                    {formatTemp(p.rawLow, unit)} / {formatTemp(p.rawHigh, unit)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
