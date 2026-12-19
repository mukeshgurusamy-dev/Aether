import { useEffect, useMemo, useRef } from 'react';
import { lerpHexOklab } from '../../utils/colorAndContrast.js';
import { frameScheduler } from '../core/FrameScheduler.js';
import { hardwareGovernor } from '../core/HardwareGovernor.js';
import { runtime } from '../../store/useNowcastStore.js';
import { detectCityBiome } from './skyPhysics.js';

/**
 * Plane 1 — Multi-Plane Living Horizon Engine (60 FPS, Zero shadowBlur):
 * - Rayleigh/Mie atmospheric sky gradient + Golden Hour horizon bloom
 * - 260-star Dravins-scintillating starfield + Milky Way band + shooting stars
 * - Crisp Solar Core + Mie Corona + rotating Kenny Mitchell Crepuscular God-Rays + Lens Bokeh
 * - Jean Meeus / SunCalc Phased Moon (waxing/waning terminator, earthshine, mare, 22° ice halo)
 * - Volumetric Beer–Powder Cloud Decks with internal lightning scatter
 * - Biome-Aware Parallax Silhouettes (Coastal / Alpine / Urban / Desert) + lit night windows
 * - Lagarde Wet-Ground Reflections & Expanding Puddle Ripples / Snowdrift
 */

const MAX_STARS = 260;
const MAX_CLOUDS = 14;
const MAX_RIPPLES = 24;

function hexToRgb(hex) {
  const clean = (hex || '#1559ad').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export default function SkyBackdropLayer({ palette, solar, profile, activeCity, current, visible = true }) {
  const canvasRef = useRef(null);
  const biome = useMemo(() => detectCityBiome(activeCity, current), [activeCity, current]);

  const propsRef = useRef({ palette, solar, profile, current, biome, visible });
  propsRef.current = { palette, solar, profile, current, biome, visible };

  const skyGradient = useMemo(() => {
    const top = palette?.skyTop || '#1559ad';
    const mid = lerpHexOklab(top, palette?.horizon || '#cfe6fb', 0.55);
    const horizon = palette?.horizon || '#cfe6fb';
    const ground = palette?.fog || '#1b2638';
    const groundDeep = lerpHexOklab(ground, '#070b14', profile?.isNight ? 0.76 : 0.48);
    return `linear-gradient(180deg, ${top} 0%, ${mid} 46%, ${horizon} 74%, ${ground} 86%, ${groundDeep} 100%)`;
  }, [palette, profile?.isNight]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, hardwareGovernor.getProfile().tier <= 1 ? 1.0 : 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const tierCap = hardwareGovernor.getProfile().tier <= 1 ? 1.0 : 1.5;
      dpr = Math.min(window.devicePixelRatio || 1, tierCap);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Pre-allocated Starfield (SoA)
    const starX = new Float32Array(MAX_STARS);
    const starY = new Float32Array(MAX_STARS);
    const starR = new Float32Array(MAX_STARS);
    const starP = new Float32Array(MAX_STARS);
    const starHue = new Uint8Array(MAX_STARS); // 0=white, 1=blue-white, 2=warm amber
    for (let i = 0; i < MAX_STARS; i++) {
      starX[i] = Math.random();
      starY[i] = Math.pow(Math.random(), 1.35) * 0.68; // denser near upper sky
      starR[i] = 0.55 + Math.pow(Math.random(), 2.2) * 1.65;
      starP[i] = Math.random() * Math.PI * 2;
      starHue[i] = i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0;
    }

    // Shooting star state
    let meteor = { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, timer: 4 + Math.random() * 6 };

    // Volumetric Cloud Decks (normalized x, y, width, puffs, speed)
    const clouds = Array.from({ length: MAX_CLOUDS }, (_, i) => ({
      x: (i / MAX_CLOUDS) * 1.3 - 0.15,
      y: 0.11 + (i % 5) * 0.085 + (Math.random() - 0.5) * 0.03,
      scale: 0.72 + (i % 4) * 0.28,
      speed: 0.004 + (i % 3) * 0.0025,
      seed: i * 1.73,
    }));

    // Pre-baked Urban Skyline Buildings (deterministic so zero flicker)
    const buildings = Array.from({ length: 28 }, (_, i) => ({
      u: i / 28,
      w: 0.024 + ((i * 37) % 19) * 0.0014,
      h: 0.045 + ((i * 53) % 23) * 0.0048,
      rows: 2 + (i % 4),
      cols: 2 + ((i * 3) % 3),
      litSeed: (i * 17) % 11,
    }));

    // Lagarde Puddle Ripples on Ground Plane
    const ripX = new Float32Array(MAX_RIPPLES);
    const ripY = new Float32Array(MAX_RIPPLES);
    const ripAge = new Float32Array(MAX_RIPPLES);
    const ripMax = new Float32Array(MAX_RIPPLES);
    for (let i = 0; i < MAX_RIPPLES; i++) {
      ripAge[i] = 1.1; // inactive initially
    }
    let ripCursor = 0;
    let ripSpawnAcc = 0;

    const unsub = frameScheduler.register('sky', (dt, t) => {
      const { palette: pal, solar: sol, profile: prof, current: cur, biome: curBiome, visible: isVis } = propsRef.current;
      if (!isVis) return;

      ctx.clearRect(0, 0, width, height);

      const alt = sol?.altitudeDeg ?? 35;
      const az = sol?.azimuthDeg ?? 180;
      const cloudPct = Math.max(0, Math.min(1, (cur?.cloud_cover ?? 20) / 100));
      const horizonY = height * (width < 768 ? 0.74 : 0.79);
      const flash = runtime.lightningFlash || 0;

      // -----------------------------------------------------------------------
      // 1. STARFIELD + MILKY WAY + METEORS (Visible when alt < 6°)
      // -----------------------------------------------------------------------
      const nightVisibility = Math.max(0, Math.min(1, (5 - alt) / 14)) * (1 - cloudPct * 0.85) * (prof?.isFog ? 0.25 : 1);
      if (nightVisibility > 0.02) {
        // Subtle Milky Way diagonal dust band on dark clear nights
        if (nightVisibility > 0.35 && !prof?.isStorm) {
          ctx.save();
          ctx.translate(width * 0.52, height * 0.32);
          ctx.rotate(-0.46);
          const mwGrad = ctx.createLinearGradient(0, -height * 0.14, 0, height * 0.14);
          mwGrad.addColorStop(0, 'rgba(140, 175, 235, 0)');
          mwGrad.addColorStop(0.5, `rgba(170, 200, 255, ${(0.075 * nightVisibility).toFixed(3)})`);
          mwGrad.addColorStop(1, 'rgba(140, 175, 235, 0)');
          ctx.fillStyle = mwGrad;
          ctx.fillRect(-width * 0.8, -height * 0.14, width * 1.6, height * 0.28);
          ctx.restore();
        }

        // Dravins airmass scintillation: stars closer to horizon twinkle faster
        const tierCount = hardwareGovernor.getProfile().tier <= 1 ? 130 : MAX_STARS;
        for (let i = 0; i < tierCount; i++) {
          const sx = starX[i] * width;
          const sy = starY[i] * height;
          const horizonFactor = 1 + (sy / Math.max(1, horizonY)) * 1.4;
          const twinkle = 0.55 + 0.45 * Math.sin(t * (2.2 * horizonFactor) + starP[i]);
          const alpha = nightVisibility * twinkle * (0.45 + starR[i] * 0.28);
          if (alpha < 0.04) continue;

          if (starHue[i] === 1) ctx.fillStyle = `rgba(195, 224, 255, ${alpha.toFixed(3)})`;
          else if (starHue[i] === 2) ctx.fillStyle = `rgba(255, 226, 185, ${alpha.toFixed(3)})`;
          else ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;

          ctx.fillRect(sx, sy, starR[i], starR[i]);
        }

        // Shooting star on clear nights
        meteor.timer -= dt;
        if (!meteor.active && meteor.timer <= 0 && nightVisibility > 0.5) {
          meteor = {
            active: true,
            x: width * (0.2 + Math.random() * 0.6),
            y: height * (0.08 + Math.random() * 0.22),
            vx: (Math.random() < 0.5 ? 1 : -1) * (380 + Math.random() * 240),
            vy: 140 + Math.random() * 120,
            life: 0.65,
            timer: 7 + Math.random() * 10,
          };
        }
        if (meteor.active) {
          meteor.x += meteor.vx * dt;
          meteor.y += meteor.vy * dt;
          meteor.life -= dt;
          if (meteor.life <= 0) {
            meteor.active = false;
          } else {
            const mAlpha = Math.min(1, meteor.life * 2) * nightVisibility * 0.85;
            const grad = ctx.createLinearGradient(
              meteor.x,
              meteor.y,
              meteor.x - meteor.vx * 0.14,
              meteor.y - meteor.vy * 0.14
            );
            grad.addColorStop(0, `rgba(255, 255, 255, ${mAlpha.toFixed(3)})`);
            grad.addColorStop(1, 'rgba(180, 220, 255, 0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(meteor.x, meteor.y);
            ctx.lineTo(meteor.x - meteor.vx * 0.14, meteor.y - meteor.vy * 0.14);
            ctx.stroke();
          }
        }
      }

      // -----------------------------------------------------------------------
      // 2. CRISP SUN + CORONA + KENNY MITCHELL GOD-RAYS + LENS BOKEH
      // -----------------------------------------------------------------------
      const sunNormX = 0.18 + ((((az % 360) + 360) % 360) / 360) * 0.64;
      // Clamped cleanly to 13% - 54% of viewport height so HUD never buries the sun
      const sunNormY = Math.max(0.13, Math.min(0.54, 0.54 - (Math.max(-4, alt) / 68) * 0.4));
      const sunX = width * sunNormX;
      const sunY = height * sunNormY;

      const sunVis = Math.max(0, Math.min(1, (alt + 4) / 7)) * (prof?.isStorm ? 0.12 : prof?.isFog ? 0.32 : 1 - cloudPct * 0.45);
      if (sunVis > 0.03) {
        const isGolden = alt < 14;
        const coreCol = isGolden ? '255, 232, 185' : '255, 253, 242';
        const haloCol = isGolden ? '255, 165, 92' : '255, 238, 190';

        // Outer Mie scattering aureole
        const outerR = Math.min(width, height) * (isGolden ? 0.34 : 0.25);
        const aureole = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, outerR);
        aureole.addColorStop(0, `rgba(${coreCol}, ${(0.88 * sunVis).toFixed(3)})`);
        aureole.addColorStop(0.16, `rgba(${haloCol}, ${(0.42 * sunVis).toFixed(3)})`);
        aureole.addColorStop(0.5, `rgba(${haloCol}, ${(0.12 * sunVis).toFixed(3)})`);
        aureole.addColorStop(1, `rgba(${haloCol}, 0)`);
        ctx.fillStyle = aureole;
        ctx.beginPath();
        ctx.arc(sunX, sunY, outerR, 0, Math.PI * 2);
        ctx.fill();

        // Kenny Mitchell Crepuscular God-Rays (radial light shafts)
        const rayCount = 9;
        const rayLen = Math.max(width, height) * 0.55;
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let r = 0; r < rayCount; r++) {
          const baseAng = (r / rayCount) * Math.PI * 2 + t * 0.025;
          const spread = 0.055 + (r % 3) * 0.025;
          const rayAlpha = (0.045 + 0.035 * Math.sin(t * 0.6 + r * 1.9)) * sunVis;
          const rayGrad = ctx.createRadialGradient(sunX, sunY, 18, sunX, sunY, rayLen);
          rayGrad.addColorStop(0, `rgba(${coreCol}, ${rayAlpha.toFixed(3)})`);
          rayGrad.addColorStop(1, `rgba(${haloCol}, 0)`);
          ctx.fillStyle = rayGrad;
          ctx.beginPath();
          ctx.moveTo(sunX, sunY);
          ctx.arc(sunX, sunY, rayLen, baseAng - spread, baseAng + spread);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        // Crisp luminous Solar Disc
        const discR = width < 768 ? 16 : 22;
        const discGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, discR * 1.4);
        discGrad.addColorStop(0, `rgba(255, 255, 250, ${Math.min(1, sunVis * 1.15).toFixed(3)})`);
        discGrad.addColorStop(0.68, `rgba(${coreCol}, ${(0.95 * sunVis).toFixed(3)})`);
        discGrad.addColorStop(1, `rgba(${haloCol}, 0)`);
        ctx.fillStyle = discGrad;
        ctx.beginPath();
        ctx.arc(sunX, sunY, discR * 1.4, 0, Math.PI * 2);
        ctx.fill();

        // Optical Camera Lens Aperture Bokeh (gentle cursor parallax on clear sunny days)
        if (sunVis > 0.45 && !prof?.isRain && !prof?.isFog) {
          const pxOffset = runtime.pointerActive ? (runtime.pointerX / width - 0.5) * 28 : 0;
          const pyOffset = runtime.pointerActive ? (runtime.pointerY / height - 0.5) * 18 : 0;
          const cx = width * 0.5 + pxOffset;
          const cy = height * 0.5 + pyOffset;
          const dx = cx - sunX;
          const dy = cy - sunY;
          const bokehStops = [0.45, 0.85, 1.35, 1.75];
          const bokehRadii = [12, 22, 16, 30];
          for (let b = 0; b < bokehStops.length; b++) {
            const bx = sunX + dx * bokehStops[b];
            const by = sunY + dy * bokehStops[b];
            const br = bokehRadii[b];
            ctx.fillStyle =
              b % 2 === 0
                ? `rgba(255, 220, 160, ${(0.07 * sunVis).toFixed(3)})`
                : `rgba(170, 225, 255, ${(0.055 * sunVis).toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(bx, by, br, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // -----------------------------------------------------------------------
      // 3. JEAN MEEUS / SUNCALC PHASED MOON + EARTHSHINE + 22° ICE HALO
      // -----------------------------------------------------------------------
      const moonVis = Math.max(0, Math.min(1, (3 - alt) / 10)) * (prof?.isStorm ? 0.14 : prof?.isFog ? 0.25 : 1 - cloudPct * 0.55);
      if (moonVis > 0.03) {
        const moonPhase = sol?.moon?.phase ?? 0.5; // 0=new, 0.25=firstQ, 0.5=full, 0.75=lastQ
        const moonX = width * (1 - sunNormX * 0.85);
        const moonY = height * Math.max(0.14, Math.min(0.42, 0.34 - Math.min(0, alt) * 0.004));
        const moonR = width < 768 ? 19 : 26;

        // Atmospheric Moon Corona
        const mCorona = ctx.createRadialGradient(moonX, moonY, moonR * 0.5, moonX, moonY, moonR * 5.2);
        mCorona.addColorStop(0, `rgba(220, 236, 255, ${(0.42 * moonVis).toFixed(3)})`);
        mCorona.addColorStop(0.4, `rgba(155, 190, 240, ${(0.14 * moonVis).toFixed(3)})`);
        mCorona.addColorStop(1, 'rgba(140, 175, 230, 0)');
        ctx.fillStyle = mCorona;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR * 5.2, 0, Math.PI * 2);
        ctx.fill();

        // 22° Ice Crystal Halo on cold/snow/high-cirrus nights
        if (prof?.isSnow || (cur?.temperature_2m ?? 20) <= 6 || cloudPct > 0.35) {
          ctx.strokeStyle = `rgba(205, 226, 255, ${(0.11 * moonVis).toFixed(3)})`;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(moonX, moonY, moonR * 4.4, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Crisp Lunar Disc with accurate waxing/waning phase terminator + Earthshine
        ctx.save();
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.clip();

        // Earthshine (dim cool glow on dark side)
        ctx.fillStyle = `rgba(38, 52, 82, ${(0.72 * moonVis).toFixed(3)})`;
        ctx.fillRect(moonX - moonR, moonY - moonR, moonR * 2, moonR * 2);

        // Lit side via phase curve
        const waxing = moonPhase <= 0.5;
        const illumCos = Math.cos(moonPhase * Math.PI * 2); // +1 new, 0 quarter, -1 full
        ctx.fillStyle = `rgba(238, 244, 255, ${(0.96 * moonVis).toFixed(3)})`;
        ctx.beginPath();
        if (waxing) {
          ctx.arc(moonX, moonY, moonR, -Math.PI / 2, Math.PI / 2, false);
          ctx.ellipse(moonX, moonY, Math.abs(illumCos) * moonR, moonR, 0, Math.PI / 2, -Math.PI / 2, illumCos < 0);
        } else {
          ctx.arc(moonX, moonY, moonR, Math.PI / 2, -Math.PI / 2, false);
          ctx.ellipse(moonX, moonY, Math.abs(illumCos) * moonR, moonR, 0, -Math.PI / 2, Math.PI / 2, illumCos < 0);
        }
        ctx.closePath();
        ctx.fill();

        // Subtle Mare shading patches
        ctx.fillStyle = `rgba(175, 190, 215, ${(0.22 * moonVis).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(moonX - moonR * 0.22, moonY - moonR * 0.15, moonR * 0.28, 0, Math.PI * 2);
        ctx.arc(moonX + moonR * 0.24, moonY + moonR * 0.12, moonR * 0.22, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // -----------------------------------------------------------------------
      // 4. VOLUMETRIC BEER-POWDER CLOUDS + INTERNAL LIGHTNING SCATTER
      // -----------------------------------------------------------------------
      const effectiveClouds = prof?.isStorm || prof?.isRain ? Math.max(0.65, cloudPct) : cloudPct;
      if (effectiveClouds > 0.08) {
        const windFactor = 0.4 + Math.min(2.5, (runtime.gustWindKmh || 12) / 22);
        const [hr, hg, hb] = hexToRgb(pal?.horizon || '#cfe6fb');
        const isDarkCloud = prof?.isStorm || prof?.isRain || alt < -2;
        const cloudBase = isDarkCloud
          ? [Math.round(hr * 0.28 + 18), Math.round(hg * 0.32 + 24), Math.round(hb * 0.4 + 34)]
          : [Math.round(hr * 0.55 + 115), Math.round(hg * 0.55 + 115), Math.round(hb * 0.52 + 120)];
        const rimAlpha = pal?.isGoldenHour ? 0.55 : isDarkCloud ? 0.18 : 0.42;
        const activeCount = Math.max(3, Math.round(effectiveClouds * MAX_CLOUDS));

        for (let i = 0; i < activeCount; i++) {
          const c = clouds[i];
          c.x += c.speed * windFactor * dt;
          if (c.x > 1.25) c.x = -0.25;

          const cx = c.x * width;
          const cy = c.y * height;
          const cw = width * 0.16 * c.scale;
          const ch = height * 0.055 * c.scale;
          const alpha = Math.min(0.86, 0.24 + effectiveClouds * 0.52);

          // Internal lightning flash glow inside storm clouds
          if (flash > 0.05 && prof?.isStorm) {
            const flashGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, cw * 1.1);
            flashGlow.addColorStop(0, `rgba(210, 232, 255, ${(flash * 0.65).toFixed(3)})`);
            flashGlow.addColorStop(1, 'rgba(140, 180, 255, 0)');
            ctx.fillStyle = flashGlow;
            ctx.beginPath();
            ctx.arc(cx, cy, cw * 1.1, 0, Math.PI * 2);
            ctx.fill();
          }

          // Multi-puff Beer-Powder cloud silhouette
          ctx.fillStyle = `rgba(${cloudBase[0]}, ${cloudBase[1]}, ${cloudBase[2]}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(cx, cy, cw * 0.55, ch * 0.72, 0, 0, Math.PI * 2);
          ctx.ellipse(cx - cw * 0.34, cy + ch * 0.16, cw * 0.38, ch * 0.54, 0, 0, Math.PI * 2);
          ctx.ellipse(cx + cw * 0.36, cy + ch * 0.14, cw * 0.4, ch * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();

          // Beer-Powder silver/golden upper rim highlight
          ctx.fillStyle = pal?.isGoldenHour
            ? `rgba(255, 195, 130, ${(rimAlpha * alpha).toFixed(3)})`
            : `rgba(245, 250, 255, ${(rimAlpha * alpha).toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(cx, cy - ch * 0.28, cw * 0.44, ch * 0.3, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // -----------------------------------------------------------------------
      // 5. BIOME-AWARE PARALLAX HORIZON SILHOUETTES + LIT NIGHT WINDOWS
      // -----------------------------------------------------------------------
      const ridgeFarHex = lerpHexOklab(pal?.horizon || '#8ab4e8', '#0c1526', prof?.isNight ? 0.78 : 0.46);
      const ridgeNearHex = lerpHexOklab(pal?.fog || '#1b2638', '#070b14', prof?.isNight ? 0.85 : 0.62);

      // Far ridge (shared across biomes, sharper for alpine)
      ctx.fillStyle = ridgeFarHex;
      ctx.globalAlpha = 0.58;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      if (curBiome === 'alpine') {
        const peaks = [0, 0.14, 0.28, 0.45, 0.62, 0.78, 0.91, 1.0];
        const pH = [0.06, 0.15, 0.08, 0.19, 0.09, 0.17, 0.07, 0.1];
        for (let p = 0; p < peaks.length; p++) {
          ctx.lineTo(width * peaks[p], horizonY - height * pH[p]);
        }
      } else if (curBiome === 'desert') {
        ctx.bezierCurveTo(width * 0.25, horizonY - height * 0.07, width * 0.55, horizonY - height * 0.02, width, horizonY - height * 0.06);
      } else {
        ctx.bezierCurveTo(width * 0.28, horizonY - height * 0.08, width * 0.62, horizonY - height * 0.03, width, horizonY - height * 0.07);
      }
      ctx.lineTo(width, horizonY + 10);
      ctx.lineTo(0, horizonY + 10);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;

      // Mid Biome Silhouette Layer
      ctx.fillStyle = ridgeNearHex;
      if (curBiome === 'urban') {
        const nightWinAlpha = alt < 4 ? Math.min(0.85, (4 - alt) / 10) : 0;
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          const bx = b.u * width;
          const bw = b.w * width;
          const bh = b.h * height;
          const by = horizonY - bh;
          ctx.fillStyle = ridgeNearHex;
          ctx.fillRect(bx, by, bw + 1, bh + 2);

          // Warm lit windows at dusk/night
          if (nightWinAlpha > 0.05) {
            ctx.fillStyle = `rgba(255, 214, 130, ${nightWinAlpha.toFixed(2)})`;
            const padX = bw / (b.cols + 1);
            const padY = bh / (b.rows + 1);
            for (let r = 1; r <= b.rows; r++) {
              for (let c = 1; c <= b.cols; c++) {
                if ((r + c + b.litSeed) % 3 === 0) {
                  ctx.fillRect(bx + c * padX - 1.5, by + r * padY - 1.5, 2.5, 3);
                }
              }
            }
          }
        }
      } else if (curBiome === 'coastal') {
        // Coastal headland + lighthouse + sweeping dusk beacon
        const lhX = width * 0.84;
        const lhTop = horizonY - height * 0.085;
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.quadraticCurveTo(width * 0.22, horizonY - height * 0.04, width * 0.48, horizonY);
        ctx.lineTo(width, horizonY);
        ctx.lineTo(width, horizonY + 4);
        ctx.lineTo(0, horizonY + 4);
        ctx.fill();
        ctx.fillRect(lhX - 4, lhTop, 8, horizonY - lhTop);
        if (alt < 4) {
          const beamAng = Math.sin(t * 0.9) * 0.22;
          const bAlpha = Math.min(0.28, (4 - alt) * 0.04);
          ctx.save();
          ctx.translate(lhX, lhTop + 4);
          ctx.rotate(beamAng);
          const bGrad = ctx.createLinearGradient(0, 0, -width * 0.22, 0);
          bGrad.addColorStop(0, `rgba(255, 240, 175, ${bAlpha.toFixed(3)})`);
          bGrad.addColorStop(1, 'rgba(255, 240, 175, 0)');
          ctx.fillStyle = bGrad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(-width * 0.22, -16);
          ctx.lineTo(-width * 0.22, 16);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      } else if (curBiome === 'alpine') {
        // Snow-capped foreground ridge
        ctx.beginPath();
        ctx.moveTo(0, horizonY);
        ctx.lineTo(width * 0.18, horizonY - height * 0.09);
        ctx.lineTo(width * 0.36, horizonY - height * 0.03);
        ctx.lineTo(width * 0.58, horizonY - height * 0.11);
        ctx.lineTo(width * 0.82, horizonY - height * 0.04);
        ctx.lineTo(width, horizonY - height * 0.08);
        ctx.lineTo(width, horizonY + 4);
        ctx.lineTo(0, horizonY + 4);
        ctx.closePath();
        ctx.fill();
      }

      // Wind-bent foreground trees along horizon
      const windLean = Math.min(10, (runtime.gustWindKmh || 12) * 0.16) * (0.7 + 0.3 * Math.sin(t * 2.8));
      ctx.fillStyle = ridgeNearHex;
      const treeSlots = [0.07, 0.11, 0.15, 0.89, 0.93];
      for (let i = 0; i < treeSlots.length; i++) {
        const tx = width * treeSlots[i];
        const th = height * (0.032 + (i % 2) * 0.014);
        ctx.beginPath();
        ctx.moveTo(tx - 6, horizonY + 2);
        ctx.lineTo(tx + windLean, horizonY - th);
        ctx.lineTo(tx + 6, horizonY + 2);
        ctx.closePath();
        ctx.fill();
      }

      // -----------------------------------------------------------------------
      // 6. WEATHER-REACTIVE GROUND PLANE (Lagarde Wet Ripples / Snowdrift)
      // -----------------------------------------------------------------------
      const groundH = height - horizonY;
      const gGrad = ctx.createLinearGradient(0, horizonY, 0, height);
      gGrad.addColorStop(0, prof?.isSnow ? 'rgba(215, 232, 250, 0.24)' : 'rgba(10, 16, 28, 0.44)');
      gGrad.addColorStop(1, 'rgba(5, 8, 16, 0.78)');
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, horizonY, width, groundH);

      // Crisp horizon seam
      ctx.strokeStyle = prof?.isSnow ? 'rgba(235, 246, 255, 0.35)' : 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      ctx.lineTo(width, horizonY);
      ctx.stroke();

      // Lagarde expanding puddle ripples during Rain/Storm
      if (prof?.isWet) {
        ripSpawnAcc += dt * (8 + (prof.rainRateMmHr || 4) * 1.4);
        while (ripSpawnAcc >= 1) {
          ripSpawnAcc -= 1;
          ripX[ripCursor] = Math.random() * width;
          ripY[ripCursor] = horizonY + 6 + Math.random() * Math.max(18, groundH * 0.72);
          ripAge[ripCursor] = 0;
          ripMax[ripCursor] = 10 + Math.random() * 18;
          ripCursor = (ripCursor + 1) % MAX_RIPPLES;
        }

        ctx.lineWidth = 1;
        for (let i = 0; i < MAX_RIPPLES; i++) {
          if (ripAge[i] >= 1) continue;
          ripAge[i] += dt * 1.35;
          if (ripAge[i] >= 1) continue;
          const rx = ripAge[i] * ripMax[i];
          const ry = rx * 0.32;
          const rAlpha = (1 - ripAge[i]) * 0.38;
          ctx.strokeStyle = `rgba(195, 225, 255, ${rAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.ellipse(ripX[i], ripY[i], rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    });

    return () => {
      unsub();
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      className={`fixed inset-0 z-0 pointer-events-none transition-opacity duration-700 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ background: skyGradient }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
}
