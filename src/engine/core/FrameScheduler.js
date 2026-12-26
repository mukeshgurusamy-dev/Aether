import { hardwareGovernor } from './HardwareGovernor.js';

/**
 * Single master requestAnimationFrame loop with strict phase ordering:
 *   1. physics (fixed 1/60s Beat 5 + Ornstein-Uhlenbeck wind gusts)
 *   2. camera  (MapLibre jumpTo atomic update)
 *   3. project (Plane 2 feet/shadow translate3d lock — ZERO 1-frame lag!)
 *   4. weather (Plane 3 2D Canvas)
 *   5. glass   (Plane 4 WebGL2 Instanced Wet-Glass)
 *   6. ui      (Direct DOM ref updates: equalizer bars, telemetry HUD)
 */

const PHASE_ORDER = ['physics', 'camera', 'project', 'sky', 'weather', 'glass', 'ui'];

class FrameScheduler {
  constructor() {
    this.phases = Object.fromEntries(PHASE_ORDER.map((k) => [k, new Set()]));
    this.rafId = null;
    this.lastTime = 0;
    this.isRunning = false;
    this.boundTick = this.tick.bind(this);
    this.boundVisibility = this.onVisibilityChange.bind(this);
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastTime = performance.now();
    document.addEventListener('visibilitychange', this.boundVisibility);
    hardwareGovernor.init();
    this.rafId = requestAnimationFrame(this.boundTick);
  }

  stop() {
    this.isRunning = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('visibilitychange', this.boundVisibility);
    hardwareGovernor.destroy();
  }

  onVisibilityChange() {
    if (document.hidden) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.isRunning && this.rafId === null) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.boundTick);
    }
  }

  register(phase, fn) {
    if (!this.phases[phase]) throw new Error(`Unknown scheduler phase: ${phase}`);
    this.phases[phase].add(fn);
    return () => this.phases[phase].delete(fn);
  }

  tick(now) {
    if (!this.isRunning || document.hidden) {
      this.rafId = null;
      return;
    }
    const rawDtMs = now - this.lastTime;
    this.lastTime = now;
    // Clamp dt <= 0.1s to prevent physics explosion after tab stalls
    const dt = Math.min(0.1, Math.max(0.001, rawDtMs / 1000));
    const timeSec = now / 1000;

    hardwareGovernor.sampleFrame(rawDtMs);

    for (const phase of PHASE_ORDER) {
      const bucket = this.phases[phase];
      for (const fn of bucket) {
        try {
          fn(dt, timeSec, now);
        } catch {
          // isolate per-layer error so master rAF loop never halts
        }
      }
    }

    this.rafId = requestAnimationFrame(this.boundTick);
  }
}

export const frameScheduler = new FrameScheduler();
