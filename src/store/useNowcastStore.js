import { create } from 'zustand';
import { DEFAULT_CITY, SUGGESTED_CITIES } from '../services/weatherApi.js';

const PINNED_KEY = 'nowcast_pinned_cities_v2';
const UNIT_KEY = 'nowcast_temp_unit_v2';

function loadPinned() {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.slice(0, 5);
    }
  } catch {
    // ignore storage errors
  }
  return [DEFAULT_CITY, SUGGESTED_CITIES[1], SUGGESTED_CITIES[2]];
}

function loadUnit() {
  try {
    return localStorage.getItem(UNIT_KEY) === 'F' ? 'F' : 'C';
  } catch {
    return 'C';
  }
}

/**
 * Transient non-React mutable state for 60 FPS FrameScheduler, CameraDirector,
 * Ornstein-Uhlenbeck wind gusts, Beat 5 physics, and Trauma² shake.
 * Mutating fields here triggers ZERO React re-renders.
 */
export const runtime = {
  // CameraDirector state
  cameraMode: 'beat1_arrival',
  trauma: 0,
  lightningFlash: 0,
  gustWindKmh: 12,
  windDirRad: 0,
  solarAltDeg: 35,
  solarAzDeg: 180,
  skyHex: '#1b3b6f',
  horizonHex: '#8ab4e8',
  fogHex: '#a8c6e8',
  skyBrightness: 0.65,
  // Live Beat 5 gameplay telemetry pushed cleanly without React churn
  playerLng: DEFAULT_CITY.longitude,
  playerLat: DEFAULT_CITY.latitude,
  playerAlt: 0,
  playerSpeed: 0,
  playerBearing: 0,
  playerHeadingDeg: 0,
  playerFacing: 1,
  playerOnGround: true,
  metersWalked: 0,
  score: 0,
  streak: 0,
  streetName: '',
  // Projected screen coords (written by FrameScheduler right after map.jumpTo)
  feetX: 0,
  feetY: 0,
  charScale: 1,
  // Touch joystick vector (-1..1)
  joyX: 0,
  joyY: 0,
  joyActive: false,
  jumpQueued: false,
  // Callback hooks wired by mounted engines
  onLightningStrike: null,
  onPuddleSplash: null,
  onCollectItem: null,
  onGlassShatter: null,
  onSkidStop: null,
  onGameHudTick: null,
  onEqualizerTick: null,
  onAudioFadeTick: null,
  // Shared temp-digit canvas ref for Dual-Mode Wet-Glass refraction
  tempDigitsVersion: 0,
  tempText: '29°',
  // Map instance ref shared between CameraDirector & StreetGameEngine
  map: null,
  isMapReady: false,
  // Reduced motion flag
  reducedMotion:
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
};

export const useNowcastStore = create((set, get) => ({
  // City & Weather
  activeCity: DEFAULT_CITY,
  pinnedCities: loadPinned(),
  weatherData: null,
  isLoading: true,
  error: null,

  // 24h Scrubber & Atmosphere Lab (moodist-inspired override/restoreHistory)
  scrubHourIndex: null, // null = LIVE
  activePresetId: 'live',
  overrideHistory: null,

  // 5-Beat App-to-Game Flow
  // 'beat1_intro' | 'beat2_run' | 'beat3_wave' | 'beat4_cta' | 'beat5_game'
  beat: 'beat1_intro',
  mapIdleReady: false,
  introSequenceId: 0,
  hasPlayedFullIntro: false,

  // UI Overlays
  unit: loadUnit(),
  spotlightOpen: false,
  waveOpen: false,
  mixerOpen: false,
  labOpen: false,
  zenMode: false,

  // Hardware Governor Tier (L3=Ultra, L2=Mobile Default, L1=Thermal Saver, L0=Eco/Low Power)
  qualityTier: 2,
  isLowPower: false,

  // Audio State
  audioEnabled: false,
  acousticsMode: 'open', // 'open' | 'glass'
  audioLevels: { master: 0.72, rain: 0.85, wind: 0.65, thunder: 0.9 },

  // Actions
  setWeatherLoading: () => set({ isLoading: true, error: null }),
  setWeatherError: (error) => set({ isLoading: false, error }),
  setWeatherData: (weatherData) =>
    set((s) => ({
      weatherData,
      activeCity: weatherData.city,
      isLoading: false,
      error: null,
      scrubHourIndex: null,
      activePresetId: 'live',
      overrideHistory: null,
      introSequenceId: s.introSequenceId + 1,
      beat: s.beat === 'beat5_game' ? 'beat1_intro' : 'beat1_intro',
    })),

  setMapIdleReady: (mapIdleReady) => set({ mapIdleReady }),
  setBeat: (beat) => set({ beat }),
  replayIntro: () =>
    set((s) => ({
      beat: 'beat1_intro',
      introSequenceId: s.introSequenceId + 1,
    })),
  skipToCta: () => set({ beat: 'beat4_cta', hasPlayedFullIntro: true }),
  enterStreetGame: () => set({ beat: 'beat5_game', waveOpen: false, mixerOpen: false, labOpen: false }),
  exitStreetGame: () => set({ beat: 'beat4_cta' }),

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
      beat: s.beat === 'beat5_game' ? 'beat5_game' : 'beat2_run',
      introSequenceId: s.beat === 'beat5_game' ? s.introSequenceId : s.introSequenceId + 1,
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
      const exists = s.pinnedCities.some((c) => c.id === city.id || c.name === city.name);
      const next = exists
        ? s.pinnedCities.filter((c) => c.id !== city.id && c.name !== city.name)
        : [city, ...s.pinnedCities].slice(0, 5);
      try {
        localStorage.setItem(PINNED_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return { pinnedCities: next.length ? next : [city] };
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
  setZenMode: (zenMode) => set({ zenMode }),

  setQualityTier: (qualityTier, isLowPower = false) => set({ qualityTier, isLowPower }),

  setAudioEnabled: (audioEnabled) => set({ audioEnabled }),
  setAcousticsMode: (acousticsMode) => set({ acousticsMode }),
  setAudioLevel: (channel, value) =>
    set((s) => ({
      audioLevels: { ...s.audioLevels, [channel]: Math.max(0, Math.min(1, value)) },
    })),
}));
