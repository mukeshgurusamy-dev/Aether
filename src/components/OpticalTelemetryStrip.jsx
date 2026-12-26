import { useState } from 'react';
import { ChevronUp, Compass, X } from 'lucide-react';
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
  const [activeMetric, setActiveMetric] = useState(null);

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

  const pressureVal = Math.round(current.surface_pressure ?? 1013);
  const visKm = (current.visibility ?? 15000) / 1000;

  const metricDetails = {
    feels: `Feels like ${feels} outside right now (Today's High ${hi} / Low ${lo}).`,
    wind: `Wind blowing at ${windStr} from ${windDir}.`,
    humidity: `${rh}% humidity — air feels ${comfort.toLowerCase()}.`,
    uv: `UV Index ${uv} (${uvMeta.label}) — ${uv >= 6 ? 'sunscreen & sunglasses recommended' : uv >= 3 ? 'moderate sun protection advised' : 'minimal sun risk'}.`,
    aqi: `Air Quality Index ${aqiVal ?? '--'} (${aqiMeta.label}) — ${(aqiVal ?? 0) <= 50 ? 'clean, healthy air' : (aqiVal ?? 0) <= 100 ? 'acceptable air quality' : 'sensitive groups should limit outdoor exertion'}.`,
    pressure: `Air Pressure ${pressure} — ${pressureVal >= 1018 ? 'high pressure (calm, clear weather)' : pressureVal <= 1005 ? 'low pressure (clouds or rain more likely)' : 'normal steady atmospheric pressure'}.`,
    vis: `Visibility ${vis} — ${visKm >= 10 ? 'crystal clear view with no fog or haze' : visKm >= 3 ? 'light haze or mist in the distance' : 'reduced visibility due to fog, rain, or haze'}.`,
  };

  const toggleMetric = (key) => setActiveMetric((prev) => (prev === key ? null : key));

  return (
    <footer className="aether-telemetry-strip fixed bottom-0 inset-x-0 z-40 px-3 sm:px-6 lg:px-10 pb-[calc(0.65rem+env(safe-area-inset-bottom))] pt-2 pointer-events-auto">
      <div className="max-w-[2200px] mx-auto relative">
        {activeMetric && metricDetails[activeMetric] && (
          <div className="aether-metric-toast mb-2 px-3 py-1.5 rounded-2xl bg-[#070b14]/82 border border-white/20 text-[10.5px] sm:text-xs text-white/92 inline-flex items-start gap-2 max-w-full leading-snug animate-optical-bloom optical-text-shadow">
            <span className="flex-1 break-words">{metricDetails[activeMetric]}</span>
            <button
              type="button"
              onClick={() => setActiveMetric(null)}
              className="text-white/60 hover:text-white shrink-0 cursor-pointer mt-0.5"
              aria-label="Close metric explanation"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <div className="border-t border-white/18 pt-2 sm:pt-2.5 flex items-center justify-between gap-3 sm:gap-4 optical-text-shadow">
          <div className="aether-telemetry-row flex-1 min-w-0 overflow-x-auto no-scrollbar flex items-center gap-3 sm:gap-5 text-[11px] sm:text-xs 2xl:text-sm font-mono-optical whitespace-nowrap">
            {/* Feels & High/Low */}
            <button
              type="button"
              onClick={() => toggleMetric('feels')}
              aria-expanded={activeMetric === 'feels'}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'feels' ? 'text-sky-300' : ''}`}
              title="Tap to explain Feels Like & High/Low"
            >
              <span className="text-white/55">FEELS LIKE</span>
              <span className="text-white font-medium">{feels}</span>
              <span className="text-white/50">
                High {hi} / Low {lo}
              </span>
            </button>

            <span className="h-3 w-[1px] bg-white/20 shrink-0" />

            {/* Animated Compass Wind Needle */}
            <button
              type="button"
              onClick={() => toggleMetric('wind')}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'wind' ? 'text-sky-300' : ''}`}
              title="Tap to explain Wind"
            >
              <span className="text-white/55">WIND</span>
              <Compass
                className="w-3.5 h-3.5 text-sky-300 transition-transform duration-500"
                style={{ transform: `rotate(${(current.wind_direction_10m ?? 0) + 180}deg)` }}
              />
              <span className="text-white font-medium">
                {windDir} {windStr}
              </span>
            </button>

            <span className="h-3 w-[1px] bg-white/20 shrink-0" />

            {/* Breathing Humidity Filament */}
            <button
              type="button"
              onClick={() => toggleMetric('humidity')}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'humidity' ? 'text-sky-300' : ''}`}
              title="Tap to explain Humidity"
            >
              <span className="text-white/55">HUMIDITY</span>
              <span className="inline-flex items-end w-1 h-3 bg-white/20 rounded-full overflow-hidden">
                <span className="w-full bg-sky-300" style={{ height: `${Math.max(10, rh)}%` }} />
              </span>
              <span className="text-white font-medium">
                {rh}% <span className="text-white/55 font-normal">{comfort}</span>
              </span>
            </button>

            <span className="h-3 w-[1px] bg-white/20 shrink-0" />

            {/* UV Spectral Dots */}
            <button
              type="button"
              onClick={() => toggleMetric('uv')}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'uv' ? 'text-sky-300' : ''}`}
              title="Tap to explain UV Index"
            >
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
            </button>

            <span className="h-3 w-[1px] bg-white/20 shrink-0" />

            {/* US AQI Spectral Dots */}
            <button
              type="button"
              onClick={() => toggleMetric('aqi')}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'aqi' ? 'text-sky-300' : ''}`}
              title="Tap to explain Air Quality"
            >
              <span className="text-white/55">AIR QUALITY</span>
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
            </button>

            <span className="h-3 w-[1px] bg-white/20 shrink-0" />

            {/* Pressure & Visibility (tappable & visible on all screen sizes via horizontal scroll!) */}
            <button
              type="button"
              onClick={() => toggleMetric('pressure')}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'pressure' ? 'text-sky-300' : 'text-white/80 hover:text-white'}`}
              title="Tap to explain Air Pressure"
            >
              <span className="text-white/55">PRESSURE</span>
              <span className="font-medium text-white">{pressure}</span>
            </button>

            <span className="h-3 w-[1px] bg-white/20 shrink-0" />

            <button
              type="button"
              onClick={() => toggleMetric('vis')}
              className={`flex items-center gap-1.5 cursor-pointer transition-colors ${activeMetric === 'vis' ? 'text-sky-300' : 'text-white/80 hover:text-white'}`}
              title="Tap to explain Visibility"
            >
              <span className="text-white/55">VISIBILITY</span>
              <span className="font-medium text-white">{vis}</span>
            </button>

            {wetBulb >= 27 && (
              <>
                <span className="h-3 w-[1px] bg-white/20 shrink-0" />
                <span className="text-amber-300" title="Wet-Bulb Heat Stress Temperature">
                  HEAT STRESS {formatTemp(wetBulb, unit, true)}
                </span>
              </>
            )}
          </div>

          {/* 7-Day Forecast Toggle */}
          <button
            type="button"
            onClick={() => setWaveOpen(!waveOpen)}
            aria-expanded={waveOpen}
            className={`aether-telemetry-7d flex items-center gap-1 font-mono-optical text-[11px] sm:text-xs tracking-wider shrink-0 cursor-pointer transition-colors ${
              waveOpen ? 'text-sky-300' : 'text-white/80 hover:text-white'
            }`}
            title="Open 7-Day Weather Forecast"
          >
            <span className="sm:hidden">7D FORECAST</span>
            <span className="hidden sm:inline">7-DAY FORECAST</span>
            <ChevronUp className={`w-3.5 h-3.5 transition-transform ${waveOpen ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>
    </footer>
  );
}
