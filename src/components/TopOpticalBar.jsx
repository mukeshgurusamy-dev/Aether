import { useEffect, useRef } from 'react';
import { FlaskConical, LocateFixed, Navigation, Search, Sparkles } from 'lucide-react';
import NowcastLogo from './NowcastLogo.jsx';
import { useNowcastStore } from '../store/useNowcastStore.js';
import { formatCoord, formatMiniClock } from '../utils/time.js';
import { soundscape } from '../engine/audio/SoundscapeEngine.js';

/**
 * Plane 5 — Borderless Top Optical Bar.
 * - Direct DOM ref mutations for the 4-bar FFT Audio Equalizer (zero React re-renders)
 * - Clickable City & Coordinates trigger (or '/') for Spotlight Search
 * - Quick-switch Pinned Cities with live mini-clocks
 * - °C/°F unit toggle, Zen Mode ('Z'), and Atmosphere Lab toggle
 */

export default function TopOpticalBar({ onSelectCity, onLocateMe, locatingGps = false }) {
  const activeCity = useNowcastStore((s) => s.activeCity);
  const pinnedCities = useNowcastStore((s) => s.pinnedCities);
  const unit = useNowcastStore((s) => s.unit);
  const audioEnabled = useNowcastStore((s) => s.audioEnabled);
  const mixerOpen = useNowcastStore((s) => s.mixerOpen);
  const labOpen = useNowcastStore((s) => s.labOpen);
  const zenMode = useNowcastStore((s) => s.zenMode);

  const toggleUnit = useNowcastStore((s) => s.toggleUnit);
  const setSpotlightOpen = useNowcastStore((s) => s.setSpotlightOpen);
  const setMixerOpen = useNowcastStore((s) => s.setMixerOpen);
  const setLabOpen = useNowcastStore((s) => s.setLabOpen);
  const toggleZenMode = useNowcastStore((s) => s.toggleZenMode);
  const setAudioEnabled = useNowcastStore((s) => s.setAudioEnabled);

  const barRefs = useRef([null, null, null, null]);
  const miniClockRefs = useRef({});
  const mobileMiniClockRefs = useRef({});
  const spectrumBuf = useRef(new Float32Array(4));

  // Update 20 Hz equalizer bars via direct DOM ref mutations (zero React VDOM churn)
  useEffect(() => {
    let lastEq = 0;
    const eqInterval = setInterval(() => {
      const now = performance.now();
      if (now - lastEq < 45 || document.hidden) return;
      lastEq = now;
      soundscape.getSpectrumNormalized(spectrumBuf.current);
      for (let i = 0; i < 4; i++) {
        const el = barRefs.current[i];
        if (el) {
          el.style.transform = `scaleY(${spectrumBuf.current[i].toFixed(2)})`;
        }
      }
    }, 50);

    // Update pinned city mini-clocks (desktop & mobile) once per 15s directly
    const updateMiniClocks = () => {
      const d = new Date();
      for (const c of useNowcastStore.getState().pinnedCities) {
        const key = c.id || c.name;
        const formatted = formatMiniClock(d, c.timezone);
        const el = miniClockRefs.current[key];
        if (el) el.textContent = formatted;
        const mobEl = mobileMiniClockRefs.current[key];
        if (mobEl) mobEl.textContent = formatted;
      }
    };
    updateMiniClocks();
    const clockInterval = setInterval(updateMiniClocks, 15000);

    return () => {
      clearInterval(eqInterval);
      clearInterval(clockInterval);
    };
  }, []);

  if (zenMode) return null;

  const handleEqualizerClick = () => {
    if (!audioEnabled) {
      setAudioEnabled(true);
      soundscape.setEnabled(true);
      setMixerOpen(true);
    } else {
      setMixerOpen(!mixerOpen);
    }
  };

  return (
    <header className="aether-top-bar fixed top-0 inset-x-0 z-40 px-3 sm:px-6 lg:px-10 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-2 pointer-events-auto">
      <div className="aether-top-bar-inner max-w-[2200px] mx-auto flex items-center justify-between gap-2 sm:gap-3 border-b border-white/18 pb-2.5 optical-text-shadow">
        {/* Left: Aether Brand Mark + City & Coordinates Spotlight Trigger */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <NowcastLogo showWordmark={true} />
          <span className="hidden md:inline-block w-px h-4 bg-white/18 shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setSpotlightOpen(true)}
            className="group flex items-center gap-1.5 sm:gap-2 text-left hover:opacity-100 opacity-95 transition-opacity cursor-pointer min-w-0"
            title="Search any city (press /)"
          >
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-300/90 group-hover:scale-110 transition-transform shrink-0" />
            <span className="aether-city-name font-display text-xs sm:text-base 2xl:text-lg font-semibold tracking-wide uppercase truncate max-w-[92px] min-[400px]:max-w-[140px] sm:max-w-[240px] lg:max-w-[220px] xl:max-w-none">
              {activeCity.name}
              {activeCity.country_code ? `, ${activeCity.country_code}` : ''}
            </span>
            {(activeCity.isCurrentLocation || String(activeCity.id || '').startsWith('gps-')) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-sky-400/20 border border-sky-300/40 text-[8px] sm:text-[10px] 2xl:text-xs font-mono-optical uppercase tracking-wider text-sky-200 shrink-0"
                title="Current GPS Location"
              >
                <Navigation className="w-2.5 h-2.5 shrink-0" />
                <span className="hidden min-[380px]:inline">Current</span>
              </span>
            )}
            <span className="hidden md:inline font-mono-optical text-[11px] 2xl:text-xs text-white/60 tracking-wider shrink-0">
              {formatCoord(activeCity.latitude, activeCity.longitude)}
            </span>
            <span className="hidden lg:inline text-[10px] text-white/45 border border-white/20 rounded px-1.5 py-0.2 font-mono-optical shrink-0">
              /
            </span>
          </button>
          <button
            type="button"
            onClick={onLocateMe}
            disabled={locatingGps}
            aria-label="Use my current GPS location"
            title="Use my current GPS location"
            className={`p-1 rounded-full transition-colors cursor-pointer shrink-0 ${
              locatingGps
                ? 'text-sky-300 animate-pulse'
                : activeCity.isCurrentLocation || String(activeCity.id || '').startsWith('gps-')
                  ? 'text-sky-300 hover:text-white'
                  : 'text-white/60 hover:text-sky-300'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center: Quick-Switch Pinned Cities (Desktop) */}
        <nav className="hidden lg:flex items-center gap-4 xl:gap-5 text-xs tracking-wide shrink-0" aria-label="Pinned cities">
          {pinnedCities.map((c) => {
            const key = c.id || c.name;
            const isActive =
              c.name === activeCity.name &&
              Math.abs(c.latitude - activeCity.latitude) < 0.1 &&
              Math.abs(c.longitude - activeCity.longitude) < 0.1;
            return (
              <button
                key={key}
                type="button"
                onClick={() => onSelectCity(c)}
                aria-current={isActive ? 'location' : undefined}
                className={`flex items-center gap-1.5 transition-colors cursor-pointer ${
                  isActive ? 'text-white font-medium' : 'text-white/55 hover:text-white/90'
                }`}
              >
                <span className={`w-1 h-1 rounded-full ${isActive ? 'bg-sky-300' : 'bg-transparent'}`} />
                <span>{c.name}</span>
                <span
                  ref={(el) => {
                    miniClockRefs.current[key] = el;
                  }}
                  className="font-mono-optical text-[11px] opacity-75"
                >
                  {formatMiniClock(new Date(), c.timezone)}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Right: Equalizer, °C/°F, Zen, Lab */}
        <div className="aether-top-actions flex items-center gap-2.5 sm:gap-4 text-xs 2xl:text-sm font-medium shrink-0">
          <button
            type="button"
            onClick={handleEqualizerClick}
            aria-expanded={mixerOpen}
            className={`flex items-end gap-[2.5px] h-4 px-1.5 py-0.5 cursor-pointer transition-opacity ${
              audioEnabled ? 'opacity-100 text-sky-300' : 'opacity-65 hover:opacity-100 text-white'
            }`}
            title={audioEnabled ? 'Open Sound Mixer' : 'Enable Ambient Weather Audio'}
            aria-label="Soundscape Equalizer"
          >
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                ref={(el) => {
                  barRefs.current[idx] = el;
                }}
                className="w-[2px] h-3.5 bg-current rounded-full origin-bottom will-change-transform"
                style={{ transform: 'scaleY(0.25)' }}
              />
            ))}
          </button>

          <button
            type="button"
            onClick={toggleUnit}
            aria-label={`Switch temperature unit, currently ${unit}`}
            className="font-mono-optical text-xs tracking-wider text-white/80 hover:text-white cursor-pointer px-1"
            title="Switch °C / °F"
          >
            °{unit}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleZenMode();
            }}
            aria-pressed={zenMode}
            aria-label="Toggle Zen Cinema Mode"
            className="flex items-center gap-1 text-white/75 hover:text-white cursor-pointer"
            title="Zen Cinema Mode (press Z)"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="aether-zen-label-text hidden sm:inline text-[11px] uppercase tracking-wider">Zen</span>
          </button>

          <button
            type="button"
            onClick={() => setLabOpen(!labOpen)}
            aria-expanded={labOpen}
            aria-label="Toggle Atmosphere Lab"
            className={`flex items-center gap-1 cursor-pointer transition-colors ${
              labOpen ? 'text-sky-300' : 'text-white/75 hover:text-white'
            }`}
            title="Atmosphere Lab — Test any weather & character scene"
          >
            <FlaskConical className="w-3.5 h-3.5 shrink-0" />
            <span className="aether-lab-label-text hidden sm:inline text-[11px] uppercase tracking-wider">Lab</span>
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Top Pinned Locations Row (always visible at top!) */}
      {pinnedCities.length > 0 && (
        <nav
          className="aether-pinned-mobile lg:hidden max-w-[2200px] mx-auto flex items-center gap-3 overflow-x-auto no-scrollbar pt-1.5 text-[10px] sm:text-xs optical-text-shadow"
          aria-label="Pinned cities mobile"
        >
          {pinnedCities.map((c) => {
            const key = c.id || c.name;
            const isActive =
              c.name === activeCity.name &&
              Math.abs(c.latitude - activeCity.latitude) < 0.1 &&
              Math.abs(c.longitude - activeCity.longitude) < 0.1;
            return (
              <button
                key={`mob-${key}`}
                type="button"
                onClick={() => onSelectCity(c)}
                aria-current={isActive ? 'location' : undefined}
                className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive ? 'text-white font-medium' : 'text-white/60 hover:text-white/90'
                }`}
              >
                <span className={`w-1 h-1 rounded-full ${isActive ? 'bg-sky-300' : 'bg-white/25'}`} />
                <span>{c.name}</span>
                <span
                  ref={(el) => {
                    mobileMiniClockRefs.current[key] = el;
                  }}
                  className="font-mono-optical text-[9px] sm:text-[10px] opacity-75"
                >
                  {formatMiniClock(new Date(), c.timezone)}
                </span>
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
