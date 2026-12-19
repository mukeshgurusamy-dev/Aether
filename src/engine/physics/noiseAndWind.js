/**
 * Fast allocation-free 1D/2D noise, Bridson (2007) divergence-free 2D Curl-Noise,
 * and Ornstein-Uhlenbeck stochastic wind gust SDE shared across Plane 3, Audio, & Beat 5.
 */

// Smooth 1D value/gradient noise for Eiserloh Trauma² Perlin camera shake
function hash1(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function noise1D(x) {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash1(i) * (1 - u) + hash1(i + 1) * u) * 2 - 1;
}

// Smooth 2D gradient-style noise for Curl-Noise potential field
function hash2(ix, iy) {
  const s = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function noise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);

  return (a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy) * 2 - 1;
}

/**
 * Bridson et al. (SIGGRAPH 2007) divergence-free 2D Curl-Noise.
 * Writes [vx, vy] directly into `out` (zero GC allocation).
 */
export function curlNoise2D(x, y, t, out) {
  const eps = 0.05;
  const sx = x * 0.0045;
  const sy = y * 0.0045;
  const st = t * 0.18;

  const p1 = noise2D(sx, sy + eps + st) + 0.5 * noise2D(sx * 2.1, (sy + eps) * 2.1 - st * 1.4);
  const p2 = noise2D(sx, sy - eps + st) + 0.5 * noise2D(sx * 2.1, (sy - eps) * 2.1 - st * 1.4);
  const p3 = noise2D(sx + eps, sy + st) + 0.5 * noise2D((sx + eps) * 2.1, sy * 2.1 - st * 1.4);
  const p4 = noise2D(sx - eps, sy + st) + 0.5 * noise2D((sx - eps) * 2.1, sy * 2.1 - st * 1.4);

  const inv2e = 1 / (2 * eps);
  out[0] = (p1 - p2) * inv2e; // d(psi)/dy
  out[1] = -(p3 - p4) * inv2e; // -d(psi)/dx
}

// Box-Muller Gaussian sample
function gaussian() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Ornstein-Uhlenbeck stochastic wind gust process.
 * Synthesizes coherent live gusts between Open-Meteo wind_speed_10m and wind_gusts_10m.
 */
export class OrnsteinUhlenbeckGust {
  constructor() {
    this.current = 12;
  }

  step(meanKmh, gustKmh, dt) {
    const target = Math.max(0, meanKmh || 0);
    const peak = Math.max(target, gustKmh || target * 1.4);
    const sigma = (peak - target) / 3.0;
    const tau = 3.2;
    const decay = Math.exp(-dt / tau);
    const diffusion = sigma * Math.sqrt(Math.max(0, 1 - decay * decay));
    this.current = target + (this.current - target) * decay + diffusion * gaussian();
    if (this.current < 0) this.current = 0;
    if (this.current > peak * 1.25) this.current = peak * 1.25;
    return this.current;
  }
}

/**
 * Analytical critically damped spring (zeta = 1, zero overshoot) — Ryan Juckett / Craig Reynolds
 */
export function stepCriticalSpring(state, target, smoothTime, dt) {
  const t = Math.max(0.001, smoothTime);
  const omega = 2 / t;
  const x = state.value - target;
  const u = (state.velocity + omega * x) * dt;
  const exp = Math.exp(-omega * dt);
  state.value = target + (x + u) * exp;
  state.velocity = (state.velocity - omega * u) * exp;
  return state.value;
}

/** Shortest-arc angular delta in degrees */
export function shortestAngleDeltaDeg(current, target) {
  const diff = ((target - current) * Math.PI) / 180;
  return (Math.atan2(Math.sin(diff), Math.cos(diff)) * 180) / Math.PI;
}

/** Freya Holmér frame-rate-independent exponential damping */
export function damp(current, target, lambda, dt) {
  return target + (current - target) * Math.exp(-lambda * dt);
}

/** Flash & Hogan (1985) Minimum-Jerk quintic trajectory (C2 continuous, zero endpoint accel) */
export function minimumJerk(tau) {
  const t = Math.max(0, Math.min(1, tau));
  return t * t * t * (10 + t * (-15 + 6 * t));
}
