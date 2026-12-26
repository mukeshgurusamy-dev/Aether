import { create } from 'zustand';
import { DEFAULT_CITY, SUGGESTED_CITIES } from '../services/weatherApi.js';

const PINNED_KEY = 'nowcast_pinned_cities_v2';
const RECENT_KEY = 'aether_recent_cities_v1';
const CURRENT_LOC_KEY = 'aether_current_location_v1';
const UNIT_KEY = 'nowcast_temp_unit_v2';

function isValidCity(c) {
  return (
    c &&
    typeof c === 'object' &&
    typeof c.name === 'string' &&
    c.name.trim().length > 0 &&
    c.name.length <= 80 &&
    Number.isFinite(c.latitude) &&
    c.latitude >= -90 &&
    c.latitude <= 90 &&
    Number.isFinite(c.longitude) &&
    c.longitude >= -180 &&
    c.longitude <= 180
  );
}

function sanitizeCity(c) {
  if (!isValidCity(c)) return null;
  const safeStr = (val, max = 80) => (typeof val === 'string' ? val.trim().slice(0, max) : '');
  const lat = Number(c.latitude);
  const lng = Number(c.longitude);
  let tz = safeStr(c.timezone, 64) || 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    tz = 'UTC';
  }
  return {
    id: safeStr(String(c.id ?? ''), 80) || `${lat.toFixed(3)}-${lng.toFixed(3)}`,
    name: safeStr(c.name, 80),
    admin1: safeStr(c.admin1, 80),
    country: safeStr(c.country, 80),
    country_code: safeStr(c.country_code, 8).toUpperCase(),
    latitude: lat,
    longitude: lng,
    timezone: tz,
    ...(c.isCurrentLocation ? { isCurrentLocation: true } : {}),
  };
}

function loadPinned() {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const clean = parsed.map(sanitizeCity).filter(Boolean).slice(0, 3);
        if (clean.length > 0) return clean;
      }
    }
  } catch {
    // ignore storage errors
  }
  return [DEFAULT_CITY, SUGGESTED_CITIES[1], SUGGESTED_CITIES[2]];
}

function loadRecent() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map(sanitizeCity).filter(Boolean).slice(0, 5);
      }
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function loadCurrentLocation() {
  try {
    const raw = localStorage.getItem(CURRENT_LOC_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const clean = sanitizeCity(parsed);
      if (clean) return { ...clean, isCurrentLocation: true };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function loadUnit() {
  try {
    return localStorage.getItem(UNIT_KEY) === 'F' ? 'F' : 'C';
  } catch {
    return 'C';
  }
}

/**
 * Transient non-React mutable state for 60 FPS FrameScheduler & Ornstein-Uhlenbeck wind gusts.
 * Mutating fields here triggers ZERO React re-renders.
 */
export const runtime = {
  lightningFlash: 0,
  gustWindKmh: 12,
  windDirRad: 0,
  solarAltDeg: 35,
  solarAzDeg: 180,
  skyHex: '#1b3b6f',
  horizonHex: '#8ab4e8',
  fogHex: '#a8c6e8',
  skyBrightness: 0.65,
  onLightningStrike: null,
  onGlassShatter: null,
  onSkidStop: null,
  onSceneFoley: null,
  charGroundX: 0,
  charGroundY: 0,
  charIsRunning: false,
  charCategory: 'clear',
  pointerX: -1,
  pointerY: -1,
  pointerActive: false,
  pointerMovedAt: 0,
  tempDigitsVersion: 0,
  tempText: '29°',
  reducedMotion:
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
};

export const useNowcastStore = create((set, get) => ({
  activeCity: DEFAULT_CITY,
  pinnedCities: loadPinned(),
  recentCities: loadRecent(),
  currentLocationCity: loadCurrentLocation(),
  weatherData: null,
  isLoading: true,
  error: null,

  scrubHourIndex: null,
  activePresetId: 'live',
  overrideHistory: null,

  // 4-Beat Character Flow: 'beat1_intro' | 'beat2_run' | 'beat3_wave' | 'beat4_idle'
  beat: 'beat1_intro',
  introSequenceId: 0,

  unit: loadUnit(),
  spotlightOpen: false,
  waveOpen: false,
  mixerOpen: false,
  labOpen: false,
  zenMode: false,

  qualityTier: 2,
  isLowPower: false,

  audioEnabled: false,
  acousticsMode: 'open',
  audioLevels: { master: 0.72, rain: 0.85, wind: 0.65, thunder: 0.9 },

  setWeatherLoading: () => set({ isLoading: true, error: null }),
  setWeatherError: (error) => set({ isLoading: false, error }),
  setWeatherData: (weatherData) =>
    set((s) => {
      const keepInitialIntro = s.weatherData === null && s.beat === 'beat1_intro';
      return {
        weatherData,
        activeCity: weatherData.city,
        isLoading: false,
        error: null,
        scrubHourIndex: null,
        activePresetId: 'live',
        overrideHistory: null,
        introSequenceId: keepInitialIntro ? s.introSequenceId : s.introSequenceId + 1,
        beat: keepInitialIntro ? s.beat : 'beat1_intro',
      };
    }),

  setBeat: (beat) => set({ beat }),
  setCurrentLocationCity: (city) => {
    const clean = sanitizeCity(city);
    if (!clean) return;
    const marked = { ...clean, isCurrentLocation: true };
    try {
      localStorage.setItem(CURRENT_LOC_KEY, JSON.stringify(marked));
    } catch {
      // ignore storage errors
    }
    set({ currentLocationCity: marked });
  },
  replayIntro: () =>
    set((s) => ({
      beat: 'beat1_intro',
      introSequenceId: s.introSequenceId + 1,
    })),
  skipToIdle: () => set({ beat: 'beat4_idle' }),

  setScrubHour: (idx) => {
    const s = get();
    if (idx === null) {
      get().restoreLive();
      return;
    }
    if (s.overrideHistory === null) {
      set({
        overrideHistory: { scrubHourIndex: s.scrubHourIndex, activePresetId: s.activePresetId },
        scrubHourIndex: idx,
        activePresetId: 'live',
      });
    } else {
      set({ scrubHourIndex: idx, activePresetId: 'live' });
    }
  },

  applyPreset: (presetId) => {
    const s = get();
    if (presetId === 'live') {
      get().restoreLive();
      return;
    }
    const history = s.overrideHistory ?? {
      scrubHourIndex: s.scrubHourIndex,
      activePresetId: s.activePresetId,
    };
    set({
      overrideHistory: history,
      activePresetId: presetId,
      scrubHourIndex: null,
      beat: 'beat2_run',
      introSequenceId: s.introSequenceId + 1,
    });
  },

  restoreLive: () =>
    set({
      scrubHourIndex: null,
      activePresetId: 'live',
      overrideHistory: null,
    }),

  toggleUnit: () =>
    set((s) => {
      const next = s.unit === 'C' ? 'F' : 'C';
      try {
        localStorage.setItem(UNIT_KEY, next);
      } catch {
        // ignore
      }
      return { unit: next };
    }),

  togglePinCity: (city) =>
    set((s) => {
      if (!isValidCity(city)) return s;
      const exists = s.pinnedCities.some(
        (c) =>
          c.id === city.id ||
          (c.name === city.name &&
            Math.abs(c.latitude - city.latitude) < 0.2 &&
            Math.abs(c.longitude - city.longitude) < 0.2)
      );
    const next = exists
      ? s.pinnedCities.filter(
          (c) =>
            c.id !== city.id &&
            !(
              c.name === city.name &&
              Math.abs(c.latitude - city.latitude) < 0.2 &&
              Math.abs(c.longitude - city.longitude) < 0.2
            )
        )
      : [city, ...s.pinnedCities].slice(0, 3);
    const finalPinned = next.length ? next : [city];
    try {
      localStorage.setItem(PINNED_KEY, JSON.stringify(finalPinned));
    } catch {
      // ignore
    }
    return { pinnedCities: finalPinned };
  }),

  addRecentCity: (city) =>
    set((s) => {
      if (!isValidCity(city)) return s;
      const filtered = s.recentCities.filter(
        (c) =>
          c.id !== city.id &&
          !(
            c.name === city.name &&
            Math.abs(c.latitude - city.latitude) < 0.2 &&
            Math.abs(c.longitude - city.longitude) < 0.2
          )
      );
      const next = [city, ...filtered].slice(0, 5);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { recentCities: next };
    }),

  clearRecentCities: () =>
    set(() => {
      try {
        localStorage.removeItem(RECENT_KEY);
      } catch {
        // ignore
      }
      return { recentCities: [] };
    }),

  setSpotlightOpen: (spotlightOpen) => set({ spotlightOpen }),
  setWaveOpen: (waveOpen) => set({ waveOpen, mixerOpen: false, labOpen: false }),
  setMixerOpen: (mixerOpen) => set({ mixerOpen, waveOpen: false, labOpen: false }),
  setLabOpen: (labOpen) => set({ labOpen, waveOpen: false, mixerOpen: false }),
  toggleZenMode: () =>
    set((s) => ({
      zenMode: !s.zenMode,
      waveOpen: false,
      mixerOpen: false,
      labOpen: false,
      spotlightOpen: false,
    })),
  setZenMode: (zenMode) =>
    set(
      zenMode
        ? {
            zenMode: true,
            waveOpen: false,
            mixerOpen: false,
            labOpen: false,
            spotlightOpen: false,
          }
        : { zenMode: false }
    ),

  setQualityTier: (qualityTier, isLowPower = false) => set({ qualityTier, isLowPower }),

  setAudioEnabled: (audioEnabled) => set({ audioEnabled }),
  setAcousticsMode: (acousticsMode) => set({ acousticsMode }),
  setAudioLevel: (channel, value) =>
    set((s) => ({
      audioLevels: { ...s.audioLevels, [channel]: Math.max(0, Math.min(1, value)) },
    })),
}));
