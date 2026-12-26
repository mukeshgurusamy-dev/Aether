import { useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * 4-tier closed-loop hardware & thermal quality governor (L3 -> L0).
 * Combines cold-start device heuristics, iOS Low Power 30fps detection,
 * OS PressureObserver (Chrome/Edge desktop), and universal EMA asymmetric hysteresis.
 */

export const QUALITY_PROFILES = {
  3: {
    tier: 3,
    name: 'Ultra',
    mapDprCap: 2.0,
    lodMaxZoomLevels: 4.0,
    lodTileRatio: 2.0,
    particleScale: 1.0,
    wetGlassEnabled: true,
    wetGlassDprCap: 1.5,
    wetGlassMaxDrops: 56,
  },
  2: {
    tier: 2,
    name: 'Balanced',
    mapDprCap: 1.5,
    lodMaxZoomLevels: 4.0,
    lodTileRatio: 1.5,
    particleScale: 0.72,
    wetGlassEnabled: true,
    wetGlassDprCap: 1.25,
    wetGlassMaxDrops: 38,
  },
  1: {
    tier: 1,
    name: 'Thermal Saver',
    mapDprCap: 1.0,
    lodMaxZoomLevels: 4.5,
    lodTileRatio: 1.2,
    particleScale: 0.55,
    wetGlassEnabled: true,
    wetGlassDprCap: 1.0,
    wetGlassMaxDrops: 38,
  },
  0: {
    tier: 0,
    name: 'Eco',
    mapDprCap: 0.85,
    lodMaxZoomLevels: 5.0,
    lodTileRatio: 1.0,
    particleScale: 0.35,
    wetGlassEnabled: true,
    wetGlassDprCap: 1.0,
    wetGlassMaxDrops: 26,
  },
};

export function isMobileDevice() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    window.innerWidth < 768 ||
    /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
  );
}

class HardwareGovernor {
  constructor() {
    this.tier = 2;
    this.emaMs = 16.67;
    this.targetBudgetMs = 16.67;
    this.slowFrames = 0;
    this.fastFrames = 0;
    this.startupSamples = [];
    this.startupDone = false;
    this.isLowPower = false;
    this.pressureObserver = null;
    this.listeners = new Set();
  }

  init() {
    const mobile = isMobileDevice();
    const cores = navigator.hardwareConcurrency || 4;
    const mem = navigator.deviceMemory || (mobile ? 4 : 8);

    if (!mobile && cores >= 8 && mem >= 8) {
      this.tier = 3;
    } else if (mobile && (cores <= 4 || mem <= 3)) {
      this.tier = 1;
    } else {
      this.tier = 2;
    }

    useNowcastStore.getState().setQualityTier(this.tier, this.isLowPower);

    // Feature-detect OS Compute Pressure API (Chrome/Edge desktop)
    if (typeof window !== 'undefined' && 'PressureObserver' in window && window.isSecureContext) {
      try {
        this.pressureObserver = new window.PressureObserver((records) => {
          const latest = records[records.length - 1];
          if (!latest) return;
          if (latest.state === 'critical' && this.tier > 1) {
            this.setTier(1);
          } else if (latest.state === 'serious' && this.tier > 2) {
            this.setTier(2);
          }
        });
        this.pressureObserver.observe('cpu', { sampleInterval: 2000 }).catch(() => {});
      } catch {
        this.pressureObserver = null;
      }
    }
  }

  destroy() {
    try {
      this.pressureObserver?.disconnect();
    } catch {
      // ignore
    }
    this.pressureObserver = null;
    this.listeners.clear();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setTier(nextTier) {
    const clamped = Math.max(0, Math.min(3, nextTier));
    if (clamped === this.tier) return;
    this.tier = clamped;
    this.slowFrames = 0;
    this.fastFrames = 0;
    useNowcastStore.getState().setQualityTier(clamped, this.isLowPower);
    const profile = QUALITY_PROFILES[clamped];
    this.listeners.forEach((fn) => fn(profile));
  }

  getProfile() {
    return QUALITY_PROFILES[this.tier];
  }

  sampleFrame(dtMs) {
    if (dtMs <= 0 || dtMs > 120) return;

    // Detect iOS Low Power Mode (30 FPS cap) over first 20 frames
    if (!this.startupDone) {
      this.startupSamples.push(dtMs);
      if (this.startupSamples.length >= 20) {
        this.startupDone = true;
        const sorted = [...this.startupSamples].sort((a, b) => a - b);
        const median = sorted[10];
        if (median >= 29 && median <= 38) {
          this.isLowPower = true;
          this.targetBudgetMs = 33.33;
          this.setTier(Math.min(this.tier, 1));
        }
      }
      return;
    }

    this.emaMs = this.emaMs * 0.9 + dtMs * 0.1;

    // Fast step-down (60 sustained frames over 125% budget; keep at least Tier 1 on mobile unless severe)
    if (this.emaMs > this.targetBudgetMs * 1.25) {
      this.slowFrames++;
      this.fastFrames = 0;
      if (this.slowFrames >= 60) {
        const minTier = this.emaMs > 45 ? 0 : 1;
        this.setTier(Math.max(minTier, this.tier - 1));
      }
    } else if (this.emaMs < this.targetBudgetMs * 0.75) {
      // Slow step-up (180 sustained frames under 75% budget)
      this.fastFrames++;
      this.slowFrames = 0;
      if (this.fastFrames >= 180 && !this.isLowPower) {
        this.setTier(this.tier + 1);
      }
    } else {
      this.slowFrames = Math.max(0, this.slowFrames - 1);
      this.fastFrames = Math.max(0, this.fastFrames - 1);
    }
  }
}

export const hardwareGovernor = new HardwareGovernor();
