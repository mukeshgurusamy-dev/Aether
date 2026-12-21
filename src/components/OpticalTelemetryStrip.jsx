import { ChevronUp, Compass } from 'lucide-react';
import {
  computeEpaAqi2024,
  getAqiMeta,
  getHumidityComfort,
  getUvMeta,
  stullWetBulb,
} from '../utils/insights.js';
import { degToCompass, formatPressure, formatTemp, formatVisibility, formatWind } from '../utils/units.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Zero-Card Hairline Optical Telemetry Strip.
 * Pure Leica-viewfinder 1px-divided telemetry along the bottom edge.
 */

export default function OpticalTelemetryStrip({ current, daily }) {
  const unit = useNowcastStore((s) => s.unit);
  const waveOpen = useNowcastStore((s) => s.waveOpen);
  const setWaveOpen = useNowcastStore((s) => s.setWaveOpen);
  const zenMode = useNowcastStore((s) => s.zenMode);

  if (zenMode || !current) return null;

  const today = daily?.[0];
  const feels = formatTemp(current.apparent_temperature, unit);
  const hi = today ? formatTemp(today.temp_max, unit) : '--';
  const lo = today ? formatTemp(today.temp_min, unit) : '--';
  const windStr = formatWind(current.wind_speed_10m, unit);
  const windDir = degToCompass(current.wind_direction_10m ?? 0);
  const rh = Math.round(current.relative_humidity_2m ?? 0);
  const comfort = getHumidityComfort(rh, current.dew_point_2m ?? 15);
  const wetBulb = stullWetBulb(current.temperature_2m ?? 22, rh);
  const uv = Math.round(current.uv_index ?? 0);
  const uvMeta = getUvMeta(uv);
  const aqiVal = current.us_aqi ?? computeEpaAqi2024(current.pm2_5);
  const aqiMeta = getAqiMeta(aqiVal);
  const pressure = formatPressure(current.surface_pressure);
  const vis = formatVisibility(current.visibility, unit);

  return (
    <footer className="fixed bottom-0 inset-x-0 z-40 px-3 sm:px-6 lg:px-10 pb-[calc(0.65rem+env(safe-area-inset-bottom))] pt-2 pointer-events-auto">
      <div className="max-w-[2200px] mx-auto border-t border-white/18 pt-2 sm:pt-2.5 flex items-center justify-between gap-3 sm:gap-4 optical-text-shadow">
        <div className="flex-1 min-w-0 overflow-x-auto no-scrollbar flex items-center gap-3 sm:gap-6 text-[11px] sm:text-xs 2xl:text-sm font-mono-optical whitespace-nowrap">
          {/* Feels & High/Low */}
          <div className="flex items-center gap-2">
            <span className="text-white/55">FEELS</span>
            <span className="text-white font-medium">{feels}</span>
            <span className="text-white/45">
              H {hi} / L {lo}
            </span>
          </div>

          <span className="h-3 w-[1px] bg-white/20" />

          {/* Animated Compass Wind Needle */}
          <div className="flex items-center gap-1.5">
            <span className="text-white/55">WIND</span>
            <Compass
              className="w-3.5 h-3.5 text-sky-300 transition-transform duration-500"
              style={{ transform: `rotate(${(current.wind_direction_10m ?? 0) + 180}deg)` }}
            />
            <span className="text-white font-medium">
              {windDir} {windStr}
            </span>
          </div>

          <span className="h-3 w-[1px] bg-white/20" />

          {/* Breathing Humidity Filament */}
          <div className="flex items-center gap-2">
            <span className="text-white/55">HUMIDITY</span>
            <span className="inline-flex items-end w-1 h-3 bg-white/20 rounded-full overflow-hidden">
              <span className="w-full bg-sky-300" style={{ height: `${Math.max(10, rh)}%` }} />
            </span>
            <span className="text-white font-medium">
              {rh}% <span className="text-white/55 font-normal">{comfort}</span>
            </span>
          </div>

          <span className="h-3 w-[1px] bg-white/20" />

          {/* UV Spectral Dots */}
          <div className="flex items-center gap-1.5">
            <span className="text-white/55">UV</span>
            <span className="inline-flex gap-0.5">
              {[1, 2, 3, 4].map((lvl) => (
                <span
                  key={lvl}
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: lvl <= uvMeta.level ? uvMeta.color : 'rgba(255,255,255,0.2)',
                  }}
                />
              ))}
            </span>
            <span className="text-white font-medium">
              {uv} <span className="text-white/55 font-normal">{uvMeta.label}</span>
            </span>
          </div>

          <span className="h-3 w-[1px] bg-white/20" />

          {/* US AQI Spectral Dots */}
          <div className="flex items-center gap-1.5">
            <span className="text-white/55">AQI</span>
            <span className="inline-flex gap-0.5">
              {[1, 2, 3, 4].map((lvl) => (
                <span
                  key={lvl}
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: lvl <= aqiMeta.level ? aqiMeta.color : 'rgba(255,255,255,0.2)',
                  }}
                />
              ))}
            </span>
            <span className="text-white font-medium">
              {aqiVal ?? '--'} <span className="text-white/55 font-normal">{aqiMeta.label}</span>
            </span>
          </div>

          <span className="hidden lg:inline h-3 w-[1px] bg-white/20" />

          {/* Pressure & Visibility */}
          <div className="hidden lg:flex items-center gap-3 text-white/75">
            <span>{pressure}</span>
            <span>VIS {vis}</span>
            {wetBulb >= 27 && (
              <span className="text-amber-300">WB {Math.round(wetBulb)}°C</span>
            )}
          </div>
        </div>

        {/* 7-Day Forecast Toggle */}
        <button
          type="button"
          onClick={() => setWaveOpen(!waveOpen)}
          className={`flex items-center gap-1 font-mono-optical text-[11px] sm:text-xs tracking-wider shrink-0 cursor-pointer transition-colors ${
            waveOpen ? 'text-sky-300' : 'text-white/80 hover:text-white'
          }`}
          title="Open 7-Day Weather Forecast"
        >
          <span className="sm:hidden">7D FORECAST</span>
          <span className="hidden sm:inline">7-DAY FORECAST</span>
          <ChevronUp className={`w-3.5 h-3.5 transition-transform ${waveOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
    </footer>
  );
}
