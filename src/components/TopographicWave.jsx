import { useEffect, useId, useMemo, useState } from 'react';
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
  const gradUid = useId().replace(/:/g, '');

  useEffect(() => {
    if (!waveOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setWaveOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [waveOpen, setWaveOpen]);

  const chart = useMemo(() => {
    if (!daily || daily.length === 0) return null;
    const W = 560;
    const H = 152;
    const padX = 36;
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

    const rawMins = daily.map((d) => d.temp_min).filter(Number.isFinite);
    const rawMaxs = daily.map((d) => d.temp_max).filter(Number.isFinite);
    const strokeStart = tempToOklch(rawMins.length ? Math.min(...rawMins) : 15);
    const strokeEnd = tempToOklch(rawMaxs.length ? Math.max(...rawMaxs) : 25);

    return { W, H, pts, highLine, lowLine, bandArea, strokeStart, strokeEnd, minVal, maxVal, span };
  }, [daily, unit]);

  if (!waveOpen || !chart) return null;

  const safeIdx = Math.min(selectedIdx, chart.pts.length - 1);
  const activeDay = chart.pts[safeIdx];

  return (
    <div
      className="aether-wave-sheet fixed inset-x-0 bottom-[calc(48px+env(safe-area-inset-bottom))] z-45 px-3 sm:px-6 lg:px-10 py-3 sm:py-5 bg-[#070b14]/94 border-t border-white/15 max-h-[76dvh] overflow-y-auto overflow-x-hidden animate-optical-bloom"
      role="dialog"
      aria-label="7-day weather outlook"
    >
      <div className="max-w-[min(96vw,1440px)] 2xl:max-w-[1720px] mx-auto w-full min-w-0">
        {/* Header: Title + Wave/List Toggle + Close */}
        <div className="aether-wave-header flex flex-wrap items-center justify-between gap-2 mb-2.5 sm:mb-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-5 min-w-0">
            <span className="aether-wave-title font-display text-xs sm:text-sm 2xl:text-base uppercase tracking-[0.16em] sm:tracking-[0.18em] text-white/95 font-medium truncate">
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

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Wave / List View Toggle */}
            <div
              className="aether-wave-tabs inline-flex items-center p-0.5 rounded-full border border-white/18 bg-white/[0.04] text-[10px] sm:text-[11px] font-mono-optical"
              role="tablist"
              aria-label="Forecast view mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'wave'}
                onClick={() => setViewMode('wave')}
                className={`aether-wave-tab inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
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
                className={`aether-wave-tab inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-full cursor-pointer transition-colors ${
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
              className="text-white/65 hover:text-white p-1 sm:p-1.5 cursor-pointer"
              aria-label="Close 7-day forecast"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Selected Day Spotlight Strip (Always clear & structured) */}
        {activeDay && (
          <div className="aether-wave-spotlight mb-2.5 sm:mb-3 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-white/[0.05] border border-white/12 flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 text-xs font-mono-optical min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="aether-wave-day-pill px-2 py-0.5 rounded-full bg-sky-400/20 border border-sky-300/35 text-sky-200 font-semibold uppercase tracking-wider text-[10px] shrink-0">
                {activeDay.label}
              </span>
              <span className="aether-wave-cond font-display text-xs sm:text-sm text-white font-medium truncate">
                {activeDay.condition}
              </span>
            </div>
            <div className="aether-wave-stats flex flex-wrap items-center gap-2.5 sm:gap-5 text-[10.5px] sm:text-[11px] text-white/80">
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
          <div className="w-full min-w-0">
            <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="aether-wave-svg w-full h-32 sm:h-40 md:h-44 2xl:h-52 overflow-visible select-none">
              <defs>
                <linearGradient id={`tempOklchGrad-${gradUid}`} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={chart.strokeStart} />
                  <stop offset="100%" stopColor={chart.strokeEnd} />
                </linearGradient>
                <linearGradient id={`bandFillGrad-${gradUid}`} x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="rgba(125, 211, 252, 0.22)" />
                  <stop offset="100%" stopColor="rgba(125, 211, 252, 0.02)" />
                </linearGradient>
              </defs>

              <path d={chart.bandArea} fill={`url(#bandFillGrad-${gradUid})`} />
              <path d={chart.highLine} fill="none" stroke={`url(#tempOklchGrad-${gradUid})`} strokeWidth="7" strokeOpacity="0.18" />
              <path d={chart.highLine} fill="none" stroke={`url(#tempOklchGrad-${gradUid})`} strokeWidth="2.4" />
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
                    <rect x={p.x - 36} y={0} width={72} height={chart.H} fill="transparent" />

                    {isSelected && (
                      <line
                        x1={p.x}
                        y1={10}
                        x2={p.x}
                        y2={chart.H - 22}
                        stroke="rgba(125, 211, 252, 0.45)"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                    )}

                    {p.prob > 5 && (
                      <line
                        x1={p.x}
                        y1={p.yLow + 8}
                        x2={p.x}
                        y2={p.yLow + 8 + (p.prob / 100) * 20}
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
                      y={p.yHigh - 11}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="14"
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
                      fontSize="11.5"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {formatTemp(p.rawLow, unit)}
                    </text>
                    <text
                      x={p.x}
                      y={chart.H - 6}
                      textAnchor="middle"
                      fill={isSelected ? '#7dd3fc' : 'rgba(255,255,255,0.88)'}
                      fontSize="12.5"
                      fontWeight={isSelected ? '700' : '500'}
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {p.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Touchable 7-day structured summary buttons — zero overflow on mobile, tablet & desktop */}
            <div className="aether-wave-grid mt-1.5 sm:mt-2 grid grid-cols-7 gap-0.5 sm:gap-1 border-t border-white/10 pt-1.5 sm:pt-2">
              {chart.pts.map((p) => {
                const isSelected = p.index === safeIdx;
                return (
                  <button
                    key={p.date || p.label}
                    type="button"
                    onClick={() => setSelectedIdx(p.index)}
                    className={`aether-wave-daybtn min-w-0 min-h-[40px] sm:min-h-[44px] px-0.5 sm:px-1 py-1 sm:py-1.5 rounded-lg text-center transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-sky-400/18 border border-sky-300/40'
                        : 'hover:bg-white/[0.06] border border-transparent'
                    }`}
                  >
                    <p className="hidden sm:block text-[10px] md:text-[11px] font-medium text-white/90 truncate">{p.condition}</p>
                    <p className="sm:hidden text-[9px] font-medium text-white/90 truncate">{p.label}</p>
                    <p className="text-[8.5px] sm:text-[10px] font-mono-optical text-sky-300/90 mt-0.5 truncate">
                      {p.prob > 5 ? `${p.prob}%` : 'Dry'}
                    </p>
                  </button>
                );
              })}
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
                  className={`aether-wave-list-row w-full min-h-[42px] sm:min-h-[44px] px-1.5 sm:px-2.5 py-1.5 sm:py-2 rounded-lg flex items-center justify-between gap-2 sm:gap-3 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-sky-400/14' : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <span className="aether-wave-list-day w-10 sm:w-16 font-display text-[11px] sm:text-sm font-medium text-white shrink-0">
                    {p.label}
                  </span>
                  <span className="aether-wave-list-cond flex-1 min-w-0 text-[11px] sm:text-sm text-white/80 truncate">
                    {p.condition}
                  </span>
                  <span className="aether-wave-list-rain w-8 sm:w-12 text-[10px] sm:text-[11px] font-mono-optical text-sky-300 shrink-0 text-right">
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
                  <span className="aether-wave-list-temp sm:hidden font-mono-optical text-[10.5px] text-white/85 shrink-0 tabular-nums">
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
