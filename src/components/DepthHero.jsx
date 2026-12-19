import { useEffect, useRef } from 'react';
import { formatCityClock, formatHourLabel, formatShortDay, getRelativeTimeDelta, getSolarPhase } from '../utils/time.js';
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
  todayDateIso,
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
      if (isPreviewMode && previewTimeIso) {
        const label = formatHourLabel(previewTimeIso);
        const [hm, ampm] = label.split(' ');
        if (hmsRef.current) hmsRef.current.textContent = hm || '--:--';
        if (ampmRef.current) ampmRef.current.textContent = ampm || '';
        const datePart = previewTimeIso.slice(0, 10);
        if (dateRef.current) {
          if (!datePart) dateRef.current.textContent = 'Forecast';
          else if (todayDateIso && datePart === todayDateIso) dateRef.current.textContent = 'Today';
          else dateRef.current.textContent = formatShortDay(datePart, 1);
        }
        return;
      }
      const formatted = formatCityClock(new Date(), tz);
      if (hmsRef.current) hmsRef.current.textContent = formatted.hms;
      if (ampmRef.current) ampmRef.current.textContent = formatted.ampm;
      if (dateRef.current) dateRef.current.textContent = formatted.dateLabel;
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [activeCity?.timezone, isPreviewMode, previewTimeIso, todayDateIso, beat]);

  if (beat === 'beat5_game') return null;

  const solarPhase = getSolarPhase(solar?.altitudeDeg ?? 35, solar?.isMorning ?? true);
  const relDelta = getRelativeTimeDelta(new Date(), activeCity?.timezone);

  return (
    <section
      className={`fixed inset-x-0 z-25 px-4 sm:px-12 pointer-events-none select-none transition-all duration-300 ${
        labOpen ? 'top-[104px] sm:top-[112px]' : 'top-[58px] sm:top-[72px]'
      }`}
      aria-label="Current weather and local city time"
    >
      <div className="flex flex-row items-start justify-between gap-3 sm:gap-4 max-w-[1440px] mx-auto">
        {/* Left: Giant Sculptural Temperature & Condition (Raindrops refract right over this!) */}
        <div className="optical-hero-shadow min-w-0">
          <div className="flex items-baseline gap-1.5 sm:gap-2">
            <h1 className="font-display font-medium tracking-[-0.04em] leading-[0.88] text-[64px] sm:text-[132px] lg:text-[164px] text-white/95 tabular-nums">
              {tempStr}
            </h1>
            <span className="font-mono-optical text-sm sm:text-2xl text-white/70 font-light">
              {unit}
            </span>
          </div>

          <div className="mt-1.5 sm:mt-2 flex items-center gap-2 sm:gap-3">
            <span className="font-display text-xs sm:text-xl uppercase tracking-[0.16em] sm:tracking-[0.18em] text-white/92 font-medium">
              {profile?.label || 'Clear Sky'}
            </span>
            {isPreviewMode && (
              <span className="text-[9px] sm:text-[10px] font-mono-optical uppercase tracking-widest px-2 py-0.5 border border-amber-300/60 text-amber-200 rounded-full">
                Preview
              </span>
            )}
          </div>

          {!zenMode && whisper && (
            <p className="mt-1.5 sm:mt-2.5 max-w-[200px] sm:max-w-md text-[11px] sm:text-sm text-white/85 leading-snug sm:leading-relaxed optical-text-shadow">
              {whisper}
            </p>
          )}
        </div>

        {/* Right: Signature Live Ticking IANA City Clock & Date */}
        <div className="text-right optical-text-shadow contain-paint shrink-0">
          <div className="inline-flex items-center gap-1.5 sm:gap-2 justify-end">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-shimmer-pulse" />
            <span className="font-mono-optical text-[9px] sm:text-[11px] uppercase tracking-[0.18em] sm:tracking-[0.22em] text-white/75">
              {isPreviewMode ? 'Forecast Time' : 'Live City Time'}
            </span>
          </div>

          <div className="mt-0.5 sm:mt-1 flex items-baseline justify-end gap-1.5 sm:gap-2">
            <span
              ref={hmsRef}
              className="font-mono-optical text-xl sm:text-4xl lg:text-[42px] font-medium tracking-tight text-white/95 tabular-nums"
            >
              --:--:--
            </span>
            <span
              ref={ampmRef}
              className="font-mono-optical text-[10px] sm:text-sm uppercase tracking-widest text-sky-300/90"
            >
              --
            </span>
          </div>

          <p
            ref={dateRef}
            className="mt-0.5 font-display text-xs sm:text-base text-white/88 font-medium"
          >
            --
          </p>

          {!zenMode && (
            <p className="mt-0.5 font-mono-optical text-[10px] sm:text-[11px] text-white/80 whitespace-nowrap">
              {solarPhase}
              {relDelta ? ` · ${relDelta}` : ''}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
