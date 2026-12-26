import { useCallback, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { formatHourLabel, formatShortHour } from '../utils/time.js';
import { formatTemp } from '../utils/units.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Draggable Celestial Horizon Arc.
 * Grab & drag the glowing Sun/Moon orb across the horizon curve to scrub 24 hours live
 * across MapLibre 3D solar lighting, sky radiance, weather particles, character scene & audio.
 */

export default function CelestialHorizonArc({ hourly = [], solar, isScrubbing, activeCity }) {
  const scrubHourIndex = useNowcastStore((s) => s.scrubHourIndex);
  const setScrubHour = useNowcastStore((s) => s.setScrubHour);
  const restoreLive = useNowcastStore((s) => s.restoreLive);
  const unit = useNowcastStore((s) => s.unit);
  const zenMode = useNowcastStore((s) => s.zenMode);

  const trackRef = useRef(null);
  const draggingRef = useRef(false);

  const activeIdx = scrubHourIndex ?? 0;
  const maxIdx = Math.max(1, hourly.length - 1);
  const progress = Math.max(0, Math.min(1, activeIdx / maxIdx));

  const updateFromClientX = useCallback(
    (clientX) => {
      const el = trackRef.current;
      if (!el || hourly.length === 0) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const idx = Math.round(ratio * (hourly.length - 1));
      setScrubHour(idx === 0 ? null : idx);
    },
    [hourly.length, setScrubHour]
  );

  if (zenMode || hourly.length === 0) return null;

  // Parabolic arc height for orb along the horizon
  const arcY = Math.sin(progress * Math.PI) * 18;
  const activeHour = hourly[activeIdx];
  const isNightOrb = (activeHour?.is_day ?? 1) === 0;

  const cityTz = activeCity?.timezone || 'UTC';
  const formatSunTime = (d) => {
    try {
      return d.toLocaleTimeString('en-US', { timeZone: cityTz, hour: '2-digit', minute: '2-digit' });
    } catch {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  };

  return (
    <div className="aether-horizon-arc fixed bottom-[calc(52px+env(safe-area-inset-bottom))] sm:bottom-[calc(64px+env(safe-area-inset-bottom))] inset-x-0 z-35 px-3 sm:px-8 lg:px-10 pointer-events-auto">
      <div className="max-w-[min(94vw,1280px)] 2xl:max-w-[1600px] mx-auto">
        {/* Scrubbing readout + Return to Live pill */}
        <div className="aether-horizon-meta flex items-center justify-between gap-1.5 sm:gap-2 text-[10px] sm:text-[11px] 2xl:text-xs font-mono-optical text-white/85 mb-1 optical-text-shadow">
          <span className="aether-arc-sun shrink-0">{solar?.sunrise ? `☀ ${formatSunTime(solar.sunrise)}` : '24H'}</span>

          {isScrubbing ? (
            <button
              type="button"
              onClick={restoreLive}
              className="aether-arc-live-btn flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-full bg-[#070b14]/65 border border-amber-300/65 text-amber-200 hover:bg-amber-300/20 cursor-pointer transition-colors min-w-0 max-w-[58vw] sm:max-w-none"
            >
              <RotateCcw className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
              <span className="truncate">
                {formatHourLabel(activeHour?.time)} · {formatTemp(activeHour?.temperature_2m, unit)} · LIVE
              </span>
            </button>
          ) : (
            <span className="aether-horizon-hint text-white/75 tracking-wider uppercase text-[9px] sm:text-[10px] truncate text-center">
              Drag orb to preview 24h sky
            </span>
          )}

          <span className="aether-arc-sun shrink-0">{solar?.sunset ? `${formatSunTime(solar.sunset)} ☾` : '+24H'}</span>
        </div>

        {/* Interactive SVG Celestial Curve */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="24-hour forecast timeline"
          aria-valuemin={0}
          aria-valuemax={maxIdx}
          aria-valuenow={activeIdx}
          aria-valuetext={`${formatHourLabel(activeHour?.time) || 'Now'}, ${formatTemp(activeHour?.temperature_2m, unit)}`}
          className="relative h-9 flex items-end cursor-ew-resize touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-sky-300/60 rounded"
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault();
              const next = Math.min(maxIdx, activeIdx + 1);
              setScrubHour(next === 0 ? null : next);
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault();
              const next = Math.max(0, activeIdx - 1);
              setScrubHour(next === 0 ? null : next);
            } else if (e.key === 'Home') {
              e.preventDefault();
              setScrubHour(null);
            } else if (e.key === 'End') {
              e.preventDefault();
              setScrubHour(maxIdx > 0 ? maxIdx : null);
            }
          }}
          onPointerDown={(e) => {
            draggingRef.current = true;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            updateFromClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (draggingRef.current) updateFromClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            draggingRef.current = false;
            try {
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
        >
          <svg
            viewBox="0 0 1000 34"
            preserveAspectRatio="none"
            className="w-full h-8 overflow-visible pointer-events-none"
          >
            <path
              d="M 0 30 Q 500 -6 1000 30"
              fill="none"
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1.2"
            />
            {hourly.map((h, i) => {
              if (i % 3 !== 0 && i !== hourly.length - 1) return null;
              const t = i / maxIdx;
              const x = t * 1000;
              const y = 30 - Math.sin(t * Math.PI) * 18;
              return (
                <g key={h.time}>
                  <circle cx={x} cy={y} r="2" fill={i === activeIdx ? '#7dd3fc' : 'rgba(255,255,255,0.4)'} />
                  <text
                    x={x}
                    y={y + 13}
                    textAnchor="middle"
                    fill="rgba(255,255,255,0.48)"
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                    className="aether-arc-tick"
                  >
                    {i === 0 ? 'NOW' : formatShortHour(h.time)}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Draggable Glowing Sun / Moon Orb */}
          <div
            className="absolute pointer-events-none transition-transform duration-75"
            style={{
              left: `clamp(8px, ${progress * 100}%, calc(100% - 8px))`,
              bottom: `${4 + arcY}px`,
              transform: 'translate(-50%, 50%)',
            }}
          >
            <div
              className={`w-4 h-4 rounded-full border border-white ${
                isNightOrb
                  ? 'bg-sky-200 shadow-[0_0_16px_rgba(186,230,253,0.9)]'
                  : 'bg-amber-300 shadow-[0_0_20px_rgba(252,211,77,0.95)]'
              }`}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
