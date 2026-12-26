import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SkyBackdropLayer from './engine/atmosphere/SkyBackdropLayer.jsx';
import WeatherLayer from './engine/atmosphere/WeatherLayer.jsx';
import CharacterStage from './engine/character/CharacterStage.jsx';
import TopOpticalBar from './components/TopOpticalBar.jsx';
import DepthHero from './components/DepthHero.jsx';
import CelestialHorizonArc from './components/CelestialHorizonArc.jsx';
import OpticalTelemetryStrip from './components/OpticalTelemetryStrip.jsx';

const WetGlassLayer = lazy(() => import('./engine/atmosphere/WetGlassLayer.jsx'));
const FrostGlassLayer = lazy(() => import('./engine/atmosphere/FrostGlassLayer.jsx'));
const TopographicWave = lazy(() => import('./components/TopographicWave.jsx'));
const SoundFaderRack = lazy(() => import('./components/SoundFaderRack.jsx'));
const AtmosphereLabBar = lazy(() => import('./components/AtmosphereLabBar.jsx'));
const SpotlightSearch = lazy(() => import('./components/SpotlightSearch.jsx'));
const InstallPromptToast = lazy(() => import('./components/InstallPromptToast.jsx'));
import { fetchCityWeather, reverseLookupCity } from './services/weatherApi.js';
import { ATMOSPHERE_PRESETS, resolveWeatherProfile } from './services/wmoCodes.js';
import { computeSolarState, synthesizeAtmospherePalette } from './engine/atmosphere/skyPhysics.js';
import { buildAtmosphericWhisper, computeEpaAqi2024, stullWetBulb } from './utils/insights.js';
import { computeAdaptiveScrimOpacity } from './utils/colorAndContrast.js';
import { formatHourLabel, parseCityLocalIso } from './utils/time.js';
import { formatTemp } from './utils/units.js';
import { frameScheduler } from './engine/core/FrameScheduler.js';
import { soundscape } from './engine/audio/SoundscapeEngine.js';
import { runtime, useNowcastStore } from './store/useNowcastStore.js';

export default function App() {
  const activeCity = useNowcastStore((s) => s.activeCity);
  const weatherData = useNowcastStore((s) => s.weatherData);
  const isLoading = useNowcastStore((s) => s.isLoading);
  const error = useNowcastStore((s) => s.error);
  const scrubHourIndex = useNowcastStore((s) => s.scrubHourIndex);
  const activePresetId = useNowcastStore((s) => s.activePresetId);
  const unit = useNowcastStore((s) => s.unit);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const labOpen = useNowcastStore((s) => s.labOpen);

  const setWeatherLoading = useNowcastStore((s) => s.setWeatherLoading);
  const setWeatherData = useNowcastStore((s) => s.setWeatherData);
  const setWeatherError = useNowcastStore((s) => s.setWeatherError);
  const toggleZenMode = useNowcastStore((s) => s.toggleZenMode);
  const setZenMode = useNowcastStore((s) => s.setZenMode);

  const [scrimOpacity, setScrimOpacity] = useState(0.26);
  const [secondaryReady, setSecondaryReady] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const userPickedCityRef = useRef(false);

  // Defer secondary glass & overlay chunks slightly after first paint to minimize TBT
  useEffect(() => {
    let cancelled = false;
    const enable = () => {
      if (!cancelled) setSecondaryReady(true);
    };
    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(enable, { timeout: 250 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback?.(id);
      };
    }
    const t = setTimeout(enable, 120);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, []);

  // Start unified single-rAF FrameScheduler + hook audio/lightning events
  useEffect(() => {
    frameScheduler.start();

    runtime.onLightningStrike = (distanceKm, tempC) => {
      soundscape.triggerThunder(distanceKm, tempC);
    };
    runtime.onGlassShatter = () => {
      soundscape.playGlassShatter();
    };
    runtime.onSkidStop = () => {
      soundscape.playSkidStop();
    };
    runtime.onSceneFoley = (category) => {
      soundscape.playSceneFoley(category);
    };

    const prefetchId = setTimeout(() => {
      soundscape.prefetchWalkingPack();
    }, 600);

    // First-gesture Web Audio unlock so scene SFX & ambient soundscapes work automatically
    const unlockAudio = () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      const state = useNowcastStore.getState();
      if (!state.audioEnabled) {
        state.setAudioEnabled(true);
        soundscape.setEnabled(true);
      }
    };
    window.addEventListener('pointerdown', unlockAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { once: true, passive: true });

    // Pointer tracking for interactive glass wipe & solar lens bokeh parallax
    const onPointerMove = (e) => {
      runtime.pointerX = e.clientX;
      runtime.pointerY = e.clientY;
      runtime.pointerActive = true;
      runtime.pointerMovedAt = performance.now();
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const unsubAudioTick = frameScheduler.register('ui', (dt) => {
      soundscape.tick(dt);
    });

    return () => {
      clearTimeout(prefetchId);
      unsubAudioTick();
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      window.removeEventListener('pointermove', onPointerMove);
      frameScheduler.stop();
    };
  }, []);

  // Global Zen Mode ('Z') shortcut & tap-to-exit Zen
  useEffect(() => {
    const onKey = (e) => {
      if (useNowcastStore.getState().spotlightOpen) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
      if (e.key.toLowerCase() === 'z' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        toggleZenMode();
      } else if (e.key === 'Escape' && useNowcastStore.getState().zenMode) {
        setZenMode(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleZenMode, setZenMode]);

  const loadAbortRef = useRef(null);
  const loadSeqRef = useRef(0);

  const loadCity = useCallback(
    async (city, isUserAction = true) => {
      if (isUserAction) userPickedCityRef.current = true;
      loadAbortRef.current?.abort();
      const ac = new AbortController();
      loadAbortRef.current = ac;
      const seq = ++loadSeqRef.current;
      setWeatherLoading();
      try {
        const data = await fetchCityWeather(city, { signal: ac.signal });
        if (seq === loadSeqRef.current) setWeatherData(data);
      } catch (err) {
        if (err?.name === 'AbortError' || seq !== loadSeqRef.current) return;
        setWeatherError(err?.message || 'Unable to load weather data');
      }
    },
    [setWeatherLoading, setWeatherData, setWeatherError]
  );

  const handleLocateMe = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation || locatingGps) return;
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const gpsCity = await reverseLookupCity(pos.coords.latitude, pos.coords.longitude);
          const store = useNowcastStore.getState();
          store.setCurrentLocationCity(gpsCity);
          store.addRecentCity(gpsCity);
          loadCity(gpsCity, true);
        } catch {
          // ignore lookup errors
        } finally {
          setLocatingGps(false);
        }
      },
      () => {
        setLocatingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 180000 }
    );
  }, [locatingGps, loadCity]);

  // Initial weather load: auto-use GPS only if already granted (avoids prompting on page load);
  // users can tap Locate anytime in TopOpticalBar for live GPS.
  useEffect(() => {
    let unmounted = false;

    const tryAutoGeolocation = async () => {
      if (typeof navigator !== 'undefined' && navigator.geolocation && navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({ name: 'geolocation' });
          if (perm.state === 'granted') {
            navigator.geolocation.getCurrentPosition(
              async (pos) => {
                try {
                  const gpsCity = await reverseLookupCity(pos.coords.latitude, pos.coords.longitude);
                  useNowcastStore.getState().setCurrentLocationCity(gpsCity);
                  if (!unmounted && !userPickedCityRef.current) loadCity(gpsCity, false);
                } catch {
                  if (!unmounted && !userPickedCityRef.current) loadCity(activeCity, false);
                }
              },
              () => {
                if (!unmounted && !userPickedCityRef.current) loadCity(activeCity, false);
              },
              { enableHighAccuracy: false, timeout: 7000, maximumAge: 300000 }
            );
            return;
          }
        } catch {
          // permissions API unsupported; fall back cleanly to activeCity
        }
      }
      if (!unmounted && !userPickedCityRef.current) {
        loadCity(activeCity, false);
      }
    };

    tryAutoGeolocation();

    return () => {
      unmounted = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Derive active effective telemetry (Live vs 24h Scrubber vs Atmosphere Lab Preset)
  const isScrubbing = scrubHourIndex !== null && scrubHourIndex > 0;
  const activePreset = useMemo(
    () => ATMOSPHERE_PRESETS.find((p) => p.id === activePresetId) || ATMOSPHERE_PRESETS[0],
    [activePresetId]
  );

  const effectiveCurrent = useMemo(() => {
    if (!weatherData) return null;
    const base = isScrubbing
      ? weatherData.hourly?.[scrubHourIndex] || weatherData.current
      : weatherData.current;
    if (activePreset?.patch) {
      return { ...base, ...activePreset.patch };
    }
    return base;
  }, [weatherData, isScrubbing, scrubHourIndex, activePreset]);

  const effectiveDate = useMemo(() => {
    if (isScrubbing && weatherData?.hourly?.[scrubHourIndex]?.time) {
      return parseCityLocalIso(
        weatherData.hourly[scrubHourIndex].time,
        weatherData?.city?.utcOffsetSeconds ?? 0
      );
    }
    return new Date();
  }, [isScrubbing, weatherData, scrubHourIndex]);

  const overrides = useMemo(() => {
    if (!activePreset?.patch) return {};
    return {
      solarAltOverride: activePreset.patch.solarAltOverride,
      solarAzOverride: activePreset.patch.solarAzOverride,
    };
  }, [activePreset]);

  const solar = useMemo(() => {
    return computeSolarState(effectiveDate, activeCity.latitude, activeCity.longitude, overrides);
  }, [effectiveDate, activeCity.latitude, activeCity.longitude, overrides]);

  const profile = useMemo(() => {
    if (!effectiveCurrent) {
      return resolveWeatherProfile({
        latitude: activeCity.latitude,
        solarAltitudeDeg: solar.altitudeDeg,
        isDay: solar.altitudeDeg > -2 ? 1 : 0,
        isMorning: solar.isMorning,
      });
    }
    const aqiVal = effectiveCurrent.us_aqi ?? computeEpaAqi2024(effectiveCurrent.pm2_5) ?? 30;
    const resolved = resolveWeatherProfile({
      weatherCode: effectiveCurrent.weather_code,
      isDay: effectiveCurrent.is_day,
      temperature: effectiveCurrent.temperature_2m,
      windSpeed: effectiveCurrent.wind_speed_10m,
      precipitation: effectiveCurrent.precipitation,
      usAqi: aqiVal,
      cloudCover: effectiveCurrent.cloud_cover,
      solarAltitudeDeg: solar.altitudeDeg,
      isMorning: solar.isMorning,
      latitude: activeCity.latitude,
    });
    if (activePreset?.patch?.forceAurora) {
      resolved.isAurora = true;
      resolved.category = 'aurora';
      resolved.clip = resolved.isStorm ? resolved.clip : '/character/scene16_aurora_awe.mp4';
    }
    return resolved;
  }, [effectiveCurrent, solar.altitudeDeg, solar.isMorning, activeCity.latitude, activePreset]);

  const palette = useMemo(() => {
    return synthesizeAtmospherePalette({
      solar,
      current: effectiveCurrent,
      profile,
      visibilityMeters: effectiveCurrent?.visibility ?? 15000,
    });
  }, [solar, effectiveCurrent, profile]);

  // Update Audio weather profile, runtime sky telemetry & APCA 0.0.98G-4g adaptive HUD scrim
  useEffect(() => {
    soundscape.setWeatherProfile(profile);
    setScrimOpacity(computeAdaptiveScrimOpacity(palette.skyTop));
    runtime.solarAltDeg = solar.altitudeDeg;
    runtime.solarAzDeg = solar.azimuthDeg;
    runtime.skyHex = palette.skyTop;
    runtime.horizonHex = palette.horizon;
    runtime.fogHex = palette.fog;
    runtime.skyBrightness = palette.brightness;
  }, [profile, palette, solar.altitudeDeg, solar.azimuthDeg]);

  // Plain-English atmospheric whisper
  const whisper = useMemo(() => {
    if (!effectiveCurrent) return '';
    const wetBulb = stullWetBulb(
      effectiveCurrent.temperature_2m ?? 22,
      effectiveCurrent.relative_humidity_2m ?? 55
    );
    const aqiVal = effectiveCurrent.us_aqi ?? computeEpaAqi2024(effectiveCurrent.pm2_5) ?? 30;
    const upcomingRain = !isScrubbing
      ? weatherData?.hourly?.slice(1, 8).find((h) => (h.precipitation_probability ?? 0) >= 55)
      : null;

    return buildAtmosphericWhisper({
      profile,
      current: effectiveCurrent,
      wetBulb,
      aqi: aqiVal,
      unit,
      nextPrecipHour: upcomingRain ? formatHourLabel(upcomingRain.time) : null,
    });
  }, [effectiveCurrent, profile, isScrubbing, weatherData, unit]);

  const tempStr = formatTemp(effectiveCurrent?.temperature_2m, unit, false);
  const previewTimeLabel =
    isScrubbing && weatherData?.hourly?.[scrubHourIndex]?.time
      ? formatHourLabel(weatherData.hourly[scrubHourIndex].time)
      : null;
  const isFreezing = profile.isSnow || (effectiveCurrent?.temperature_2m ?? 20) <= 2;

  return (
    <main
      className="relative w-full h-full overflow-hidden bg-[#070b14] text-white"
      onClick={() => {
        if (zenMode) setZenMode(false);
      }}
    >
      {/* Plane 1: Pure Living Atmospheric Sky & Horizon */}
      <SkyBackdropLayer
        palette={palette}
        solar={solar}
        profile={profile}
        activeCity={activeCity}
        current={effectiveCurrent}
        visible={true}
      />

      {/* Top/Bottom soft RGBA APCA legibility scrims (ZERO backdrop-filter: blur!) */}
      <div
        className="fixed inset-0 z-5 pointer-events-none transition-opacity duration-500"
        style={{
          background: `linear-gradient(180deg, rgba(7,11,20,${Math.max(0.28, scrimOpacity * 0.78)}) 0%, rgba(7,11,20,0.04) 44%, rgba(7,11,20,0.10) 68%, rgba(7,11,20,${Math.max(
            0.62,
            scrimOpacity + 0.22
          )}) 100%)`,
        }}
      />

      {/* Plane 2: 2.5D WebGL2 Chroma-Key Teen Character (11 Flow Clips) */}
      <CharacterStage
        profile={profile}
        ambientTint={palette.ambientTint}
        isScrubbing={isScrubbing}
        previewTimeLabel={previewTimeLabel}
      />

      {/* Plane 3: 60 FPS Hardware-Accelerated 2D Canvas Weather */}
      <WeatherLayer
        current={effectiveCurrent || { cloud_cover: 24, wind_speed_10m: 12, wind_gusts_10m: 18, wind_direction_10m: 180 }}
        profile={profile}
        activeCity={activeCity}
      />

      {/* Plane 4: Instanced Dual-Mode Wet-Glass Refraction + Corner Frost Vignette */}
      {secondaryReady && (
        <Suspense fallback={null}>
          {profile.isWet && !zenMode && (
            <WetGlassLayer
              active={true}
              intensity={Math.min(1, 0.35 + (profile.rainRateMmHr || 4) * 0.05)}
              tempText={tempStr}
              conditionLabel={profile.label}
              labOpen={labOpen}
            />
          )}
          {isFreezing && !profile.isWet && !zenMode && (
            <FrostGlassLayer active={true} intensity={0.72} />
          )}
        </Suspense>
      )}

      {/* Plane 5: Zero-Card "Living Horizon" Optical HUD */}
      <TopOpticalBar onSelectCity={loadCity} onLocateMe={handleLocateMe} locatingGps={locatingGps} />

      <DepthHero
        activeCity={activeCity}
        effectiveCurrent={effectiveCurrent}
        profile={profile}
        whisper={whisper}
        solar={solar}
        isPreviewMode={isScrubbing || activePresetId !== 'live'}
        previewTimeIso={isScrubbing ? weatherData?.hourly?.[scrubHourIndex]?.time : null}
        todayDateIso={weatherData?.daily?.[0]?.date || null}
      />

      <CelestialHorizonArc
        hourly={weatherData?.hourly || []}
        solar={solar}
        isScrubbing={isScrubbing}
        activeCity={activeCity}
      />

      <OpticalTelemetryStrip
        current={effectiveCurrent}
        daily={weatherData?.daily || []}
      />

      {secondaryReady && (
        <Suspense fallback={null}>
          <TopographicWave daily={weatherData?.daily || []} />
          <SoundFaderRack />
          <AtmosphereLabBar />
          <SpotlightSearch onSelectCity={loadCity} />
          <InstallPromptToast />
        </Suspense>
      )}

      {/* Subtle non-blocking status/error notice */}
      {isLoading && !weatherData && (
        <div className="fixed bottom-20 left-6 z-50 font-mono-optical text-xs text-white/75 optical-text-shadow">
          Syncing live atmospheric telemetry...
        </div>
      )}
      {error && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-1.5 rounded-full bg-red-950/80 border border-red-400/40 text-xs font-mono-optical text-red-200">
          {error}
        </div>
      )}
      {zenMode && (
        <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] inset-x-0 z-50 text-center font-mono-optical text-[10px] uppercase tracking-widest text-white/50 pointer-events-none optical-text-shadow">
          Zen Mode · Tap anywhere or press Z to return
        </div>
      )}
    </main>
  );
}
