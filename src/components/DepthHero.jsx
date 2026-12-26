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
  }, [activeCity?.timezone, isPreviewMode, previewTimeIso, todayDateIso]);

  const solarPhase = getSolarPhase(solar?.altitudeDeg ?? 35, solar?.isMorning ?? true);
  const relDelta = getRelativeTimeDelta(new Date(), activeCity?.timezone);

  return (
    <section
      className={`aether-hero fixed inset-x-0 z-25 px-3 sm:px-8 lg:px-12 pointer-events-none select-none transition-all duration-300 ${
        labOpen
          ? 'is-lab-open top-[calc(120px+env(safe-area-inset-top))] sm:top-[calc(134px+env(safe-area-inset-top))] lg:top-[calc(112px+env(safe-area-inset-top))]'
          : 'top-[calc(76px+env(safe-area-inset-top))] sm:top-[calc(90px+env(safe-area-inset-top))] lg:top-[calc(68px+env(safe-area-inset-top))]'
      }`}
      aria-label="Current weather and local city time"
    >
      <div className="flex flex-row items-start justify-between gap-2 sm:gap-6 max-w-[2200px] mx-auto">
        {/* Left: Giant Sculptural Temperature & Condition (Raindrops refract right over this!) */}
        <div className="optical-hero-shadow min-w-0">
          <div className="flex items-baseline gap-0.5">
            <h1 className="aether-hero-temp font-display font-medium tracking-[-0.04em] leading-[0.88] text-[clamp(3.25rem,min(14vw,17dvh),14.5rem)] text-white/95 tabular-nums">
              {tempStr}
            </h1>
            <span className="aether-hero-unit font-mono-optical text-[clamp(0.85rem,2vw,2.25rem)] text-white/75 font-light -ml-1 sm:-ml-2.5">
              {unit}
            </span>
          </div>

          <div className="mt-1 sm:mt-2 flex flex-wrap items-center gap-1.5 sm:gap-3">
            <span className="aether-hero-condition font-display text-[clamp(0.75rem,1.5vw,1.65rem)] uppercase tracking-[0.14em] sm:tracking-[0.18em] text-white/92 font-medium">
              {profile?.label || 'Clear Sky'}
            </span>
            {isPreviewMode && (
              <span className="text-[9px] sm:text-[10px] 2xl:text-xs font-mono-optical uppercase tracking-widest px-2 py-0.5 border border-amber-300/60 text-amber-200 rounded-full">
                Preview
              </span>
            )}
          </div>

          {!zenMode && whisper && (
            <p className="aether-hero-whisper mt-1.5 sm:mt-2.5 max-w-[min(52vw,34rem)] text-[clamp(0.6875rem,1.1vw,1.125rem)] text-white/85 leading-snug sm:leading-relaxed optical-text-shadow hidden [@media(min-height:480px)]:block">
              {whisper}
            </p>
          )}
        </div>

        {/* Right: Signature Live Ticking IANA City Clock & Date */}
        <div className="text-right optical-text-shadow contain-paint shrink-0">
          <div className="inline-flex items-center gap-1.5 sm:gap-2 justify-end">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-shimmer-pulse" />
            <span className="font-mono-optical text-[9px] sm:text-[11px] 2xl:text-xs uppercase tracking-[0.16em] sm:tracking-[0.22em] text-white/75">
              {isPreviewMode ? 'Forecast Time' : 'Live City Time'}
            </span>
          </div>

          <div className="mt-0.5 sm:mt-1 flex items-baseline justify-end gap-1 sm:gap-2">
            <span
              ref={hmsRef}
              className="aether-hero-clock font-mono-optical text-[clamp(1.1rem,3vw,3.5rem)] font-medium tracking-tight text-white/95 tabular-nums"
            >
              --:--:--
            </span>
            <span
              ref={ampmRef}
              className="aether-hero-ampm font-mono-optical text-[10px] sm:text-sm 2xl:text-base uppercase tracking-widest text-sky-300/90"
            >
              --
            </span>
          </div>

          <p
            ref={dateRef}
            className="aether-hero-date mt-0.5 font-display text-[clamp(0.72rem,1.2vw,1.25rem)] text-white/88 font-medium"
          >
            --
          </p>

          {!zenMode && (
            <p className="aether-hero-meta mt-0.5 font-mono-optical text-[9px] sm:text-[11px] 2xl:text-xs text-white/80 whitespace-nowrap">
              {solarPhase}
              {relDelta ? ` · ${relDelta}` : ''}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
