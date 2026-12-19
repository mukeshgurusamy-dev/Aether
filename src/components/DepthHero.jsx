import { useEffect, useRef } from 'react';
import { formatCityClock, getRelativeTimeDelta, getSolarPhase } from '../utils/time.js';
import { formatTemp } from '../utils/units.js';
import { runtime, useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 2/5 — Depth-Layered Hero Typography.
 * - Giant sculptural temperature sits BEHIND Plane 4 wet-glass raindrops
 * - Live second-by-second ticking IANA city clock mutated via direct DOM refs (zero React re-renders!)
 * - Plain-English Steadman/Dark-Sky atmospheric whisper
 */

export default function DepthHero({
  activeCity,
  effectiveCurrent,
  profile,
  whisper,
  solar,
  isPreviewMode,
  previewTimeIso,
}) {
  const unit = useNowcastStore((s) => s.unit);
  const beat = useNowcastStore((s) => s.beat);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const labOpen = useNowcastStore((s) => s.labOpen);

  const hmsRef = useRef(null);
  const ampmRef = useRef(null);
  const dateRef = useRef(null);

  const tempStr = formatTemp(effectiveCurrent?.temperature_2m, unit, false);

  useEffect(() => {
    runtime.tempText = tempStr;
    runtime.tempDigitsVersion += 1;
  }, [tempStr]);

  // Direct DOM ref 1 Hz IANA ticking clock (zero React component diffing!)
  useEffect(() => {
    const tz = activeCity?.timezone;
    const tick = () => {
      const targetDate =
        isPreviewMode && previewTimeIso ? new Date(previewTimeIso) : new Date();
      const formatted = formatCityClock(targetDate, tz);
      if (hmsRef.current) hmsRef.current.textContent = isPreviewMode ? formatted.hm : formatted.hms;
      if (ampmRef.current) ampmRef.current.textContent = formatted.ampm;
      if (dateRef.current) dateRef.current.textContent = formatted.dateLabel;
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCity?.timezone, isPreviewMode, previewTimeIso, beat]);

  if (beat === 'beat5_game') return null;

  const solarPhase = getSolarPhase(solar?.altitudeDeg ?? 35, solar?.isMorning ?? true);
  const relDelta = getRelativeTimeDelta(new Date(), activeCity?.timezone);

  return (
    <section
      className={`fixed inset-x-0 z-25 px-6 sm:px-12 pointer-events-none select-none transition-all duration-300 ${
        labOpen ? 'top-[106px] sm:top-[112px]' : 'top-[62px] sm:top-[72px]'
      }`}
      aria-label="Current weather and local city time"
    >
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 max-w-[1440px] mx-auto">
        {/* Left: Giant Sculptural Temperature & Condition (Raindrops refract right over this!) */}
        <div className="optical-hero-shadow">
          <div className="flex items-baseline gap-2">
            <h1 className="font-display font-medium tracking-[-0.04em] leading-[0.88] text-[84px] sm:text-[132px] lg:text-[164px] text-white/95 tabular-nums">
              {tempStr}
            </h1>
            <span className="font-mono-optical text-lg sm:text-2xl text-white/70 font-light">
              {unit}
            </span>
          </div>

          <div className="mt-2 flex items-center gap-3">
            <span className="font-display text-base sm:text-xl uppercase tracking-[0.18em] text-white/92 font-medium">
              {profile?.label || 'Clear Sky'}
            </span>
            {isPreviewMode && (
              <span className="text-[10px] font-mono-optical uppercase tracking-widest px-2 py-0.5 border border-amber-300/60 text-amber-200 rounded-full">
                Preview
              </span>
            )}
          </div>

          {!zenMode && whisper && (
            <p className="mt-2.5 max-w-md text-xs sm:text-sm text-white/80 leading-relaxed optical-text-shadow">
              {whisper}
            </p>
          )}
        </div>

        {/* Right: Signature Live Ticking IANA City Clock & Date */}
        <div className="md:text-right optical-text-shadow contain-paint">
          <div className="inline-flex items-center gap-2 md:justify-end">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-shimmer-pulse" />
            <span className="font-mono-optical text-[10px] sm:text-[11px] uppercase tracking-[0.22em] text-white/70">
              {isPreviewMode ? 'Forecast Time' : 'Live City Time'}
            </span>
          </div>

          <div className="mt-1 flex items-baseline md:justify-end gap-2">
            <span
              ref={hmsRef}
              className="font-mono-optical text-2xl sm:text-4xl lg:text-[42px] font-medium tracking-tight text-white/95 tabular-nums"
            >
              --:--:--
            </span>
            <span
              ref={ampmRef}
              className="font-mono-optical text-xs sm:text-sm uppercase tracking-widest text-sky-300/90"
            >
              --
            </span>
          </div>

          <p
            ref={dateRef}
            className="mt-0.5 font-display text-sm sm:text-base text-white/88 font-medium"
          >
            --
          </p>

          {!zenMode && (
            <p className="mt-0.5 font-mono-optical text-[11px] text-white/62">
              {solarPhase}
              {relDelta ? ` · ${relDelta}` : ''}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
