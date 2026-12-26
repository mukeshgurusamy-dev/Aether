import { useEffect, useRef } from 'react';
import { frameScheduler } from '../core/FrameScheduler.js';
import { hardwareGovernor } from '../core/HardwareGovernor.js';
import { curlNoise2D, OrnsteinUhlenbeckGust } from '../physics/noiseAndWind.js';
import { runtime } from '../../store/useNowcastStore.js';

/**
 * Plane 3 — 60 FPS Hardware-Accelerated 2D Canvas Weather Layer.
 * - Zero shadowBlur / zero ctx.filter (layered translucent strokes only)
 * - SoA Float32Array particle pools (zero per-frame GC allocation)
 * - State-bucketed path batching (3-4 stroke() calls instead of 500)
 * - Covers: Marshall-Palmer/Garg-Nayar Rain, Nakaya Snow, Bridson 2D Curl-Noise Leaves/Dust/Fog,
 *   Schonland/DBM Lightning, Descartes 42° Rainbow, Birkeland Aurora, Gladstone-Dale Heatwave,
 *   and Starfield.
 */

const MAX_RAIN = 360;
const MAX_SNOW = 220;
const MAX_LEAVES = 64;
const MAX_DUST = 160;
const MAX_STARS = 110;
const MAX_CLOUDS = 10;
const MAX_Z_FX = 96; // 2.5D Z-axis perspective footstep splashes, snow-kicks, hail & CoC bokeh

function generateLightningSegments(x0, y0, x1, y1, depth, out) {
  if (depth <= 0) {
    out.push(x0, y0, x1, y1, 1.0);
    return;
  }
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const nx = -dy / Math.max(1, len);
  const ny = dx / Math.max(1, len);
  const jitter = (Math.random() - 0.5) * len * 0.44;
  const bx = mx + nx * jitter;
  const by = my + ny * jitter;

  generateLightningSegments(x0, y0, bx, by, depth - 1, out);
  generateLightningSegments(bx, by, x1, y1, depth - 1, out);

  // Branch probabilistically (Hausdorff D ~ 1.7)
  if (depth >= 2 && Math.random() < 0.36) {
    const branchLen = len * (0.45 + Math.random() * 0.28);
    const angle = Math.atan2(dy, dx) + (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.45);
    const tx = bx + Math.cos(angle) * branchLen;
    const ty = by + Math.sin(angle) * branchLen;
    const subStart = out.length;
    generateLightningSegments(bx, by, tx, ty, depth - 2, out);
    for (let i = subStart + 4; i < out.length; i += 5) {
      out[i] *= 0.48;
    }
  }
}

export default function WeatherLayer({ current, profile, activeCity }) {
  const canvasRef = useRef(null);
  const propsRef = useRef({ current, profile, activeCity });
  propsRef.current = { current, profile, activeCity };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, hardwareGovernor.getProfile().mapDprCap, 1.5);

    const resize = () => {
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      const tierCap = hardwareGovernor.getProfile().tier <= 1 ? 1.0 : 1.5;
      dpr = Math.min(window.devicePixelRatio || 1, tierCap);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);
    window.visualViewport?.addEventListener('resize', resize);

    // Pre-allocated SoA Float32Arrays (zero GC)
    const rainX = new Float32Array(MAX_RAIN);
    const rainY = new Float32Array(MAX_RAIN);
    const rainD = new Float32Array(MAX_RAIN); // drop diameter mm
    const rainZ = new Float32Array(MAX_RAIN); // depth bucket 0..2
    for (let i = 0; i < MAX_RAIN; i++) {
      rainX[i] = Math.random() * width * 1.4 - width * 0.2;
      rainY[i] = Math.random() * height;
      rainD[i] = 0.7 + Math.random() * 2.4;
      rainZ[i] = i % 3;
    }

    const snowX = new Float32Array(MAX_SNOW);
    const snowY = new Float32Array(MAX_SNOW);
    const snowR = new Float32Array(MAX_SNOW);
    const snowP = new Float32Array(MAX_SNOW);
    for (let i = 0; i < MAX_SNOW; i++) {
      snowX[i] = Math.random() * width;
      snowY[i] = Math.random() * height;
      snowR[i] = 1.1 + Math.random() * 3.4;
      snowP[i] = Math.random() * Math.PI * 2;
    }

    const leafX = new Float32Array(MAX_LEAVES);
    const leafY = new Float32Array(MAX_LEAVES);
    const leafA = new Float32Array(MAX_LEAVES);
    const leafS = new Float32Array(MAX_LEAVES);
    const leafC = new Uint8Array(MAX_LEAVES);
    for (let i = 0; i < MAX_LEAVES; i++) {
      leafX[i] = Math.random() * width;
      leafY[i] = Math.random() * height;
      leafA[i] = Math.random() * Math.PI * 2;
      leafS[i] = 0.65 + Math.random() * 0.9;
      leafC[i] = i % 3;
    }

    const dustX = new Float32Array(MAX_DUST);
    const dustY = new Float32Array(MAX_DUST);
    const dustR = new Float32Array(MAX_DUST);
    const dustA = new Float32Array(MAX_DUST);
    for (let i = 0; i < MAX_DUST; i++) {
      dustX[i] = Math.random() * width;
      dustY[i] = Math.random() * height;
      dustR[i] = 1 + Math.random() * 3.2;
      dustA[i] = 0.14 + Math.random() * 0.25;
    }

    const starX = new Float32Array(MAX_STARS);
    const starY = new Float32Array(MAX_STARS);
    const starR = new Float32Array(MAX_STARS);
    const starP = new Float32Array(MAX_STARS);
    for (let i = 0; i < MAX_STARS; i++) {
      starX[i] = Math.random();
      starY[i] = Math.random() * 0.42;
      starR[i] = 0.6 + Math.random() * 1.4;
      starP[i] = Math.random() * Math.PI * 2;
    }

    const cloudX = new Float32Array(MAX_CLOUDS);
    const cloudY = new Float32Array(MAX_CLOUDS);
    const cloudW = new Float32Array(MAX_CLOUDS);
    const cloudH = new Float32Array(MAX_CLOUDS);
    for (let i = 0; i < MAX_CLOUDS; i++) {
      cloudX[i] = Math.random() * width * 1.3 - width * 0.15;
      cloudY[i] = (0.04 + Math.random() * 0.24) * height;
      cloudW[i] = 220 + Math.random() * 260;
      cloudH[i] = 44 + Math.random() * 44;
    }

    const curlOut = new Float32Array(2);
    const gustEngine = new OrnsteinUhlenbeckGust();
    const leafColors = ['rgba(235, 138, 62, 0.78)', 'rgba(205, 86, 48, 0.76)', 'rgba(238, 186, 72, 0.74)'];

    // Schonland/DBM lightning state
    let nextLightningAt = 3.2 + Math.random() * 3.5;
    let boltSegments = [];
    let boltTimer = 0;

    // 2.5D Z-Axis Perspective Particle Pool (SoA, zero GC)
    const zPx = new Float32Array(MAX_Z_FX);
    const zPy = new Float32Array(MAX_Z_FX);
    const zPz = new Float32Array(MAX_Z_FX);
    const zVx = new Float32Array(MAX_Z_FX);
    const zVy = new Float32Array(MAX_Z_FX);
    const zVz = new Float32Array(MAX_Z_FX);
    const zLife = new Float32Array(MAX_Z_FX);
    const zKind = new Uint8Array(MAX_Z_FX); // 0=water splash, 1=snow kick, 2=bokeh snow, 3=wind streak
    let zCursor = 0;
    let footstepTimer = 0;
    let bokehTimer = 0;
    let boltFlash = 0;

    const unsubFrame = frameScheduler.register('weather', (dt, timeSec) => {
      const { current: cur, profile: prof } = propsRef.current;
      if (!cur || !prof) return;
      const cw = canvas.clientWidth || window.innerWidth;
      const ch = canvas.clientHeight || window.innerHeight;
      if (Math.abs(cw - width) > 1 || Math.abs(ch - height) > 1) resize();

      const gov = hardwareGovernor.getProfile();
      const pScale = runtime.reducedMotion ? gov.particleScale * 0.45 : gov.particleScale;

      // Update shared Ornstein-Uhlenbeck stochastic wind gust SDE
      const gustKmh = gustEngine.step(cur.wind_speed_10m ?? 10, cur.wind_gusts_10m ?? 16, dt);
      runtime.gustWindKmh = gustKmh;
      runtime.windDirRad = ((cur.wind_direction_10m ?? 0) * Math.PI) / 180;
      // Lateral screen wind velocity component (gentle natural slant)
      const windScreenX = Math.sin(runtime.windDirRad) * gustKmh * 1.85;
      const windBiasX = Math.abs(windScreenX) < 18 ? gustKmh * 1.45 : windScreenX;

      ctx.clearRect(0, 0, width, height);

      const cloudFrac = Math.max(0, Math.min(1, (cur.cloud_cover ?? 20) / 100));
      const skyBright = runtime.skyBrightness;

      // 1. Twinkling Stars (upper sky only, astronomical/deep twilight)
      if (runtime.solarAltDeg < -5 && cloudFrac < 0.75 && !prof.isStorm) {
        const starFade = Math.min(1, (-runtime.solarAltDeg - 5) / 12) * (1 - cloudFrac * 0.9);
        ctx.fillStyle = '#f8fafc';
        for (let i = 0; i < MAX_STARS; i++) {
          const twinkle = 0.45 + 0.55 * Math.sin(timeSec * (1.2 + (i % 5) * 0.3) + starP[i]);
          ctx.globalAlpha = starFade * twinkle * 0.85;
          ctx.beginPath();
          ctx.arc(starX[i] * width, starY[i] * height, starR[i], 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 2. Birkeland Aurora Borealis — Soft Vertical Magnetic Curtains (427.8 -> 557.7 -> 630.0 nm)
      if (prof.isAurora) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const colStep = gov.tier <= 1 ? 14 : 9;
        for (let r = 0; r < 2; r++) {
          const baseY = height * (0.29 + r * 0.07);
          const amp = height * (0.045 + r * 0.015);
          const rayHBase = height * (0.22 - r * 0.04);

          for (let x = 0; x <= width; x += colStep) {
            const u = x / Math.max(1, width);
            const curveY =
              baseY +
              Math.sin(u * 3.4 + timeSec * (0.14 + r * 0.05) + r * 1.6) * amp +
              Math.cos(u * 6.2 - timeSec * 0.11 + r) * (amp * 0.35);

            // Soft shimmering curtain intensity along the arc
            const shimmer =
              0.42 +
              0.38 * Math.sin(u * 14 + timeSec * 0.85 + r * 2.1) +
              0.2 * Math.sin(u * 29 - timeSec * 1.3 + r);
            const intensity = Math.max(0, Math.min(1, shimmer)) * (r === 0 ? 0.13 : 0.085);
            if (intensity < 0.015) continue;

            const rayH = rayHBase * (0.72 + 0.35 * Math.sin(u * 9 + timeSec * 0.5 + r));
            const topY = curveY - rayH;
            const g = ctx.createLinearGradient(0, topY, 0, curveY + 18);
            g.addColorStop(0, 'rgba(180, 70, 140, 0)');
            g.addColorStop(0.28, `rgba(140, 78, 210, ${(intensity * 0.45).toFixed(3)})`);
            g.addColorStop(0.65, `rgba(48, 224, 154, ${intensity.toFixed(3)})`);
            g.addColorStop(0.9, `rgba(74, 175, 255, ${(intensity * 0.65).toFixed(3)})`);
            g.addColorStop(1, 'rgba(74, 175, 255, 0)');

            ctx.fillStyle = g;
            ctx.fillRect(x, topY, colStep + 2, rayH + 18);
          }
        }
        ctx.restore();
      }

      // 3. Soft Volumetric Cloud Strata (Beer-Powder inspired silver-lined puffs)
      if (cloudFrac > 0.16) {
        const count = Math.ceil(cloudFrac * MAX_CLOUDS * (gov.tier <= 1 ? 0.6 : 1));
        const speedMult = 6 + gustKmh * 0.85;
        const alphaBase = prof.isStorm ? 0.2 : prof.isNight ? 0.09 : 0.16;
        for (let i = 0; i < count; i++) {
          cloudX[i] += speedMult * (0.45 + (i % 3) * 0.22) * dt;
          if (cloudX[i] - cloudW[i] > width) cloudX[i] = -cloudW[i];
          const g = ctx.createRadialGradient(
            cloudX[i],
            cloudY[i],
            cloudH[i] * 0.2,
            cloudX[i],
            cloudY[i],
            cloudW[i] * 0.65
          );
          if (prof.isStorm) {
            g.addColorStop(0, `rgba(28, 38, 56, ${alphaBase * 1.4})`);
            g.addColorStop(1, 'rgba(28, 38, 56, 0)');
          } else if (prof.isGoldenHour) {
            g.addColorStop(0, `rgba(255, 206, 162, ${alphaBase * 1.25})`);
            g.addColorStop(1, 'rgba(255, 160, 110, 0)');
          } else if (prof.isNight) {
            g.addColorStop(0, `rgba(110, 134, 174, ${alphaBase})`);
            g.addColorStop(1, 'rgba(60, 78, 112, 0)');
          } else {
            g.addColorStop(0, `rgba(255, 255, 255, ${alphaBase})`);
            g.addColorStop(1, 'rgba(225, 236, 248, 0)');
          }
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(cloudX[i], cloudY[i], cloudW[i] * 0.65, cloudH[i], 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 4. Descartes (1637) 42° Sunshower Rainbow
      if (prof.isSunshower) {
        const cx = width * 0.5;
        const crestY = height * (0.28 + Math.max(0, runtime.solarAltDeg) * 0.004);
        const radius = Math.min(width, height) * 0.56;
        const bands = [
          'rgba(255, 92, 92, 0.14)',
          'rgba(255, 184, 77, 0.13)',
          'rgba(255, 240, 102, 0.12)',
          'rgba(92, 224, 146, 0.12)',
          'rgba(92, 184, 255, 0.12)',
          'rgba(168, 112, 255, 0.11)',
        ];
        ctx.save();
        for (let b = 0; b < bands.length; b++) {
          ctx.beginPath();
          ctx.arc(cx, crestY + radius, Math.max(1, radius - b * 7), Math.PI * 1.12, Math.PI * 1.88);
          ctx.strokeStyle = bands[b];
          ctx.lineWidth = 8;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 5. Koschmieder Fog & Mist Strata
      if (prof.isFog) {
        const fogBase = prof.isNight ? 'rgba(130, 148, 174,' : 'rgba(224, 230, 236,';
        for (let f = 0; f < 3; f++) {
          const fy = height * (0.48 + f * 0.16);
          const shift = Math.sin(timeSec * (0.15 + f * 0.05) + f * 2) * 80;
          const fg = ctx.createLinearGradient(0, fy - 110, 0, fy + 130);
          fg.addColorStop(0, `${fogBase} 0)`);
          fg.addColorStop(0.5, `${fogBase} ${0.14 + f * 0.05})`);
          fg.addColorStop(1, `${fogBase} 0)`);
          ctx.fillStyle = fg;
          ctx.fillRect(-100 + shift, fy - 110, width + 200, 240);
        }
      }

      // 6. Gladstone-Dale Convective Heatwave Shimmer (Temp >= 37°C)
      if (prof.isHeatwave) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 235, 190, 0.09)';
        ctx.lineWidth = 1.5;
        for (let w = 0; w < 6; w++) {
          const wy = height * (0.58 + w * 0.065) - ((timeSec * 28 + w * 30) % 42);
          ctx.beginPath();
          for (let x = 0; x <= width; x += 28) {
            const dy = Math.sin(x * 0.018 + timeSec * 4.5 + w * 1.4) * 4.5;
            if (x === 0) ctx.moveTo(x, wy + dy);
            else ctx.lineTo(x, wy + dy);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7. Marshall-Palmer / Garg-Nayar Rain (State-Bucketed 3-Flush Batching)
      if (prof.isRain || prof.isStorm) {
        const rate = Math.max(1, prof.rainRateMmHr || 4);
        const density = Math.min(1, 0.28 + rate * 0.042);
        const activeRain = Math.floor(MAX_RAIN * density * pScale);
        const contrastAlpha = skyBright > 0.6 ? 0.34 : 0.48;
        const speedBase = 560 + rate * 18;
        const vx = windBiasX * 5.2;

        const bucketAlphas = [contrastAlpha * 0.45, contrastAlpha * 0.72, contrastAlpha];
        const bucketWidths = [0.9, 1.35, 1.85];

        for (let b = 0; b < 3; b++) {
          ctx.beginPath();
          ctx.strokeStyle = prof.isNight
            ? `rgba(186, 214, 245, ${bucketAlphas[b]})`
            : `rgba(226, 240, 255, ${bucketAlphas[b]})`;
          ctx.lineWidth = bucketWidths[b];
          const depthMult = 0.68 + b * 0.28;

          for (let i = b; i < activeRain; i += 3) {
            const vy = speedBase * (0.85 + rainD[i] * 0.12) * depthMult;
            const len = 13 + rainD[i] * 9 * depthMult;
            const invLen = len / Math.max(1, Math.hypot(vx * depthMult, vy));
            const sx = vx * depthMult * invLen;
            const sy = vy * invLen;

            if (b === 0) {
              // Update only once per particle slot (i loop already splits by b cleanly)
            }
            rainX[i] += vx * depthMult * dt;
            rainY[i] += vy * dt;

            if (rainY[i] > height + 30) {
              rainY[i] = -30 - Math.random() * 80;
              rainX[i] = Math.random() * width * 1.4 - width * 0.2;
            }
            if (rainX[i] > width + 100) rainX[i] -= width + 200;
            if (rainX[i] < -100) rainX[i] += width + 200;

            ctx.moveTo(rainX[i], rainY[i]);
            ctx.lineTo(rainX[i] + sx, rainY[i] + sy);
          }
          ctx.stroke();
        }
      }

      // 8. Nakaya Snow + Bridson 2D Curl-Noise
      if (prof.isSnow) {
        const activeSnow = Math.floor(MAX_SNOW * Math.max(0.35, prof.snowRate ?? 0.5) * pScale);
        const wetFactor = Math.max(0, Math.min(1, ((cur.temperature_2m ?? 0) + 15) / 16)); // wet heavy near 0°C
        ctx.fillStyle = prof.isNight ? 'rgba(220, 234, 255, 0.78)' : 'rgba(255, 255, 255, 0.88)';
        ctx.beginPath();
        for (let i = 0; i < activeSnow; i++) {
          curlNoise2D(snowX[i], snowY[i], timeSec, curlOut);
          const fall = (32 + wetFactor * 48) * (0.65 + snowR[i] * 0.2);
          snowX[i] += (windBiasX * 0.85 + curlOut[0] * 18 + Math.sin(timeSec + snowP[i]) * 14) * dt;
          snowY[i] += (fall + curlOut[1] * 8) * dt;

          if (snowY[i] > height + 10) {
            snowY[i] = -10;
            snowX[i] = Math.random() * width;
          }
          if (snowX[i] > width + 15) snowX[i] = -15;
          if (snowX[i] < -15) snowX[i] = width + 15;

          const rad = snowR[i] * (0.75 + wetFactor * 0.45);
          ctx.moveTo(snowX[i] + rad, snowY[i]);
          ctx.arc(snowX[i], snowY[i], rad, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // 9. Autumn Gale Leaves (Bridson 2D Curl-Noise)
      if ((prof.isWindy || (cur.wind_speed_10m ?? 0) >= 28) && !prof.isRain && !prof.isSnow && !prof.isStorm) {
        const activeLeaves = Math.floor(MAX_LEAVES * pScale);
        for (let i = 0; i < activeLeaves; i++) {
          curlNoise2D(leafX[i], leafY[i], timeSec * 1.4, curlOut);
          leafX[i] += (Math.max(115, Math.abs(windBiasX) * 2.6) + curlOut[0] * 55) * dt;
          leafY[i] += (24 + curlOut[1] * 48) * dt;
          leafA[i] += (2.4 + (i % 3)) * dt;

          if (leafX[i] > width + 30) {
            leafX[i] = -30;
            leafY[i] = Math.random() * height;
          }
          if (leafY[i] > height + 30) leafY[i] = -20;

          ctx.save();
          ctx.translate(leafX[i], leafY[i]);
          ctx.rotate(leafA[i]);
          ctx.fillStyle = leafColors[leafC[i]];
          ctx.beginPath();
          ctx.moveTo(-8 * leafS[i], 0);
          ctx.quadraticCurveTo(0, -5 * leafS[i], 8 * leafS[i], 0);
          ctx.quadraticCurveTo(0, 5 * leafS[i], -8 * leafS[i], 0);
          ctx.fill();
          ctx.restore();
        }
      }

      // 10. Dust / Poor AQI Haze Particles
      if (prof.isDustHaze) {
        const activeDust = Math.floor(MAX_DUST * pScale);
        ctx.fillStyle = 'rgba(232, 194, 138, 0.34)';
        ctx.beginPath();
        for (let i = 0; i < activeDust; i++) {
          curlNoise2D(dustX[i], dustY[i], timeSec * 0.9, curlOut);
          dustX[i] += (Math.max(50, windBiasX * 1.8) + curlOut[0] * 30) * dt;
          dustY[i] += (curlOut[1] * 14 + 4) * dt;
          if (dustX[i] > width + 10) {
            dustX[i] = -10;
            dustY[i] = Math.random() * height;
          }
          if (dustY[i] > height + 10) dustY[i] = -10;
          if (dustY[i] < -10) dustY[i] = height + 10;
          ctx.moveTo(dustX[i] + dustR[i], dustY[i]);
          ctx.arc(dustX[i], dustY[i], dustR[i], 0, Math.PI * 2);
        }
        ctx.fill();
      }

      // 11. Schonland (1934) / DBM Fractal Lightning + Restrike Flickers (No shadowBlur!)
      if (prof.isStorm) {
        nextLightningAt -= dt;
        if (nextLightningAt <= 0 && !runtime.reducedMotion) {
          boltSegments = [];
          const startX = width * (0.15 + Math.random() * 0.7);
          const endX = startX + (Math.random() - 0.5) * width * 0.22;
          generateLightningSegments(startX, -10, endX, height * (0.48 + Math.random() * 0.22), 5, boltSegments);
          boltTimer = 0.24;
          boltFlash = 1.0;
          nextLightningAt = 4.0 + Math.random() * 6.5;

          const distanceKm = 0.9 + Math.random() * 6.0;
          runtime.onLightningStrike?.(distanceKm, cur.temperature_2m ?? 22);
        }

        if (boltTimer > 0) {
          boltTimer -= dt;
          // 2-3 dart-leader restrike flicker envelope
          const phase = 1 - boltTimer / 0.24;
          const flicker = phase < 0.22 ? 1.0 : phase < 0.38 ? 0.18 : phase < 0.56 ? 0.82 : Math.max(0, 1 - phase) * 0.6;
          boltFlash = flicker;
          runtime.lightningFlash = flicker;

          if (flicker > 0.08) {
            ctx.fillStyle = `rgba(215, 228, 255, ${flicker * 0.18})`;
            ctx.fillRect(0, 0, width, height);

            // Layered wide translucent glow + razor core (zero shadowBlur!)
            const layers = [
              { w: 9, a: 0.22, color: '148, 190, 255' },
              { w: 4, a: 0.48, color: '205, 225, 255' },
              { w: 1.5, a: 0.96, color: '255, 255, 255' },
            ];
            for (const l of layers) {
              ctx.beginPath();
              for (let i = 0; i < boltSegments.length; i += 5) {
                ctx.moveTo(boltSegments[i], boltSegments[i + 1]);
                ctx.lineTo(boltSegments[i + 2], boltSegments[i + 3]);
              }
              ctx.strokeStyle = `rgba(${l.color}, ${l.a * flicker})`;
              ctx.lineWidth = l.w;
              ctx.lineCap = 'round';
              ctx.stroke();
            }
          }
        } else {
          boltFlash *= 0.82;
          runtime.lightningFlash = boltFlash;
        }
      } else {
        runtime.lightningFlash = 0;
        boltFlash = 0;
        boltTimer = 0;
        nextLightningAt = 2.4;
        boltSegments = [];
      }

      // 12. Gladstone-Dale Horizon Heat Mirage Shimmer (>= 36°C or Heatwave)
      if (prof.isHeatwave || (cur.temperature_2m ?? 25) >= 36) {
        const horizonY = height * (width < 768 ? 0.74 : 0.79);
        ctx.save();
        for (let b = 0; b < 5; b++) {
          const yOff = horizonY - 12 - b * 9 + Math.sin(timeSec * 6.5 + b * 1.3) * 3;
          const waveAlpha = 0.045 + 0.025 * Math.sin(timeSec * 8 + b);
          const mGrad = ctx.createLinearGradient(0, yOff - 6, 0, yOff + 6);
          mGrad.addColorStop(0, 'rgba(255, 215, 145, 0)');
          mGrad.addColorStop(0.5, `rgba(255, 224, 165, ${waveAlpha.toFixed(3)})`);
          mGrad.addColorStop(1, 'rgba(255, 215, 145, 0)');
          ctx.fillStyle = mGrad;
          ctx.fillRect(0, yOff - 6, width, 12);
        }
        ctx.restore();
      }

      // 13. Kinetic Wind Air-Streamlines (Windy / Storm)
      if ((prof.isWindy || runtime.gustWindKmh >= 28) && !runtime.reducedMotion) {
        ctx.strokeStyle = 'rgba(225, 240, 255, 0.16)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let s = 0; s < 5; s++) {
          const sy = height * (0.22 + s * 0.13) + Math.sin(timeSec * 3.1 + s) * 14;
          const sx = ((timeSec * (460 + s * 65) + s * 290) % (width + 320)) - 220;
          ctx.moveTo(sx, sy);
          ctx.bezierCurveTo(sx + 65, sy - 8, sx + 130, sy + 8, sx + 195, sy - 2);
        }
        ctx.stroke();
      }

      // 14. 2.5D Z-Axis Footstep Splashes, Snow-Kicks & Foreground CoC Bokeh Sweeps
      if (!runtime.reducedMotion) {
        if (runtime.charIsRunning && (prof.isWet || prof.isSnow)) {
          footstepTimer += dt;
          if (footstepTimer >= 0.14) {
            footstepTimer = 0;
            const kind = prof.isSnow ? 1 : 0;
            const burst = kind === 0 ? 5 : 4;
            for (let k = 0; k < burst; k++) {
              zPx[zCursor] = runtime.charGroundX + (Math.random() - 0.5) * 26;
              zPy[zCursor] = runtime.charGroundY - 2;
              zPz[zCursor] = 10;
              zVx[zCursor] = (Math.random() - 0.5) * 150;
              zVy[zCursor] = -(65 + Math.random() * 115);
              zVz[zCursor] = (Math.random() - 0.55) * 320; // -z flies toward camera lens!
              zLife[zCursor] = 0.55 + Math.random() * 0.25;
              zKind[zCursor] = kind;
              zCursor = (zCursor + 1) % MAX_Z_FX;
            }
          }
        }

        // Foreground out-of-focus Circle-of-Confusion snow bokeh sweeping past lens
        if (prof.isSnow) {
          bokehTimer += dt;
          if (bokehTimer >= 0.18) {
            bokehTimer = 0;
            zPx[zCursor] = Math.random() * width;
            zPy[zCursor] = -20;
            zPz[zCursor] = 160;
            zVx[zCursor] = (Math.random() - 0.3) * 45 + windBiasX * 0.18;
            zVy[zCursor] = 75 + Math.random() * 55;
            zVz[zCursor] = -110; // approaches lens
            zLife[zCursor] = 2.4;
            zKind[zCursor] = 2;
            zCursor = (zCursor + 1) % MAX_Z_FX;
          }
        }

        const focal = 280;
        const cx = width * 0.5;
        const cy = height * 0.5;
        for (let i = 0; i < MAX_Z_FX; i++) {
          if (zLife[i] <= 0) continue;
          zLife[i] -= dt;
          if (zLife[i] <= 0) continue;

          if (zKind[i] <= 1) {
            zVy[i] += 360 * dt; // gravity on splashes/snow-kicks
          }
          zPx[i] += zVx[i] * dt;
          zPy[i] += zVy[i] * dt;
          zPz[i] = Math.max(-180, zPz[i] + zVz[i] * dt);

          const denom = Math.max(45, focal + zPz[i]);
          const scale = focal / denom;
          const sx = cx + (zPx[i] - cx) * scale;
          const sy = cy + (zPy[i] - cy) * scale;

          if (zKind[i] === 0) {
            // Water splash droplet scaling with Z-depth
            const rad = Math.max(1.2, Math.min(7.5, 2.2 * scale));
            const alpha = Math.min(0.85, zLife[i] * 1.4);
            ctx.fillStyle = `rgba(210, 236, 255, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, rad, 0, Math.PI * 2);
            ctx.fill();
          } else if (zKind[i] === 1) {
            // Snow kick puff scaling with Z-depth
            const rad = Math.max(2, Math.min(11, 3.6 * scale));
            const alpha = Math.min(0.75, zLife[i] * 1.1);
            ctx.fillStyle = `rgba(242, 249, 255, ${alpha.toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, rad, 0, Math.PI * 2);
            ctx.fill();
          } else if (zKind[i] === 2) {
            // Foreground CoC Bokeh snowflake
            const coc = Math.abs(zPz[i] - 120) * 0.055;
            const rad = Math.max(3, Math.min(18, 2.5 * scale + coc));
            const alpha = Math.min(0.28, (zLife[i] / 2.4) * 0.25);
            ctx.fillStyle = `rgba(235, 246, 255, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    });

    return () => {
      unsubFrame();
      window.removeEventListener('resize', resize);
      window.visualViewport?.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full z-20 pointer-events-none"
      aria-hidden="true"
    />
  );
}
