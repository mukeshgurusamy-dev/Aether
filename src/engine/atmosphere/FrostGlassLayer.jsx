import { useEffect, useRef } from 'react';
import { frameScheduler } from '../core/FrameScheduler.js';
import { hardwareGovernor } from '../core/HardwareGovernor.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * Plane 4B — Corner & Edge Fractal Frost Vignette (Snow / Freezing <= 2°C).
 * - Unmounts cleanly when temperature > 2°C and not snowing (0 VRAM / 0 CPU)
 * - 6-fold hexagonal crystal fern fronds anchored to viewport corners
 * - Interactive cursor/touch wipe-clear melt trail with slow re-freezing
 */

export default function FrostGlassLayer({ active, intensity = 0.65 }) {
  const canvasRef = useRef(null);
  const intensityRef = useRef(intensity);
  intensityRef.current = intensity;

  const qualityTier = useNowcastStore((s) => s.qualityTier);
  const shouldMount = active && qualityTier > 0;

  useEffect(() => {
    if (!shouldMount) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.25);

    // Offscreen pre-rendered 6-fold dendritic corner frost buffer
    const frostCanvas = document.createElement('canvas');
    const frostCtx = frostCanvas.getContext('2d');

    const drawCrystalBranch = (fctx, x, y, angle, len, depth) => {
      if (depth <= 0 || len < 4) return;
      const ex = x + Math.cos(angle) * len;
      const ey = y + Math.sin(angle) * len;
      fctx.beginPath();
      fctx.moveTo(x, y);
      fctx.lineTo(ex, ey);
      fctx.stroke();

      // 60° hexagonal ice crystal side-arms
      drawCrystalBranch(fctx, x + (ex - x) * 0.45, y + (ey - y) * 0.45, angle - Math.PI / 3, len * 0.52, depth - 1);
      drawCrystalBranch(fctx, x + (ex - x) * 0.45, y + (ey - y) * 0.45, angle + Math.PI / 3, len * 0.52, depth - 1);
      drawCrystalBranch(fctx, ex, ey, angle + (Math.random() - 0.5) * 0.25, len * 0.68, depth - 1);
    };

    const bakeFrostBuffer = () => {
      frostCanvas.width = Math.max(1, width);
      frostCanvas.height = Math.max(1, height);
      frostCtx.clearRect(0, 0, width, height);

      // Soft window breath condensation vignette along edges
      const rad = Math.max(width, height) * 0.62;
      const vig = frostCtx.createRadialGradient(width * 0.5, height * 0.5, rad * 0.52, width * 0.5, height * 0.5, rad * 1.05);
      vig.addColorStop(0, 'rgba(215, 236, 255, 0)');
      vig.addColorStop(0.75, 'rgba(215, 236, 255, 0.08)');
      vig.addColorStop(1, 'rgba(230, 245, 255, 0.34)');
      frostCtx.fillStyle = vig;
      frostCtx.fillRect(0, 0, width, height);

      // 6-fold dendritic ice ferns growing from all 4 corners
      const corners = [
        [0, 0, Math.PI * 0.25],
        [width, 0, Math.PI * 0.75],
        [0, height, -Math.PI * 0.25],
        [width, height, -Math.PI * 0.75],
      ];
      frostCtx.strokeStyle = 'rgba(236, 248, 255, 0.32)';
      frostCtx.lineWidth = 1.15;
      frostCtx.lineCap = 'round';
      const baseLen = Math.min(width, height) * 0.14;
      for (const [cx, cy, baseAng] of corners) {
        for (let k = -2; k <= 2; k++) {
          drawCrystalBranch(frostCtx, cx, cy, baseAng + k * 0.24, baseLen * (0.75 + Math.abs(k) * 0.1), 4);
        }
      }
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, hardwareGovernor.getProfile().tier <= 1 ? 1.0 : 1.25);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bakeFrostBuffer();
    };
    resize();
    window.addEventListener('resize', resize);

    // Interactive melt trail circles
    const melts = [];

    const unsub = frameScheduler.register('glass', (dt, timeSec) => {
      ctx.clearRect(0, 0, width, height);

      const alpha = Math.min(0.95, 0.55 + intensityRef.current * 0.4);
      ctx.globalAlpha = alpha;
      ctx.drawImage(frostCanvas, 0, 0, width, height);
      ctx.globalAlpha = 1;

      // Record cursor/touch wipe-clear melt trail
      if (runtime.pointerActive && timeSec * 1000 - runtime.pointerMovedAt < 180) {
        melts.push({ x: runtime.pointerX, y: runtime.pointerY, life: 1.0 });
        if (melts.length > 40) melts.shift();
      }

      if (melts.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        for (let i = melts.length - 1; i >= 0; i--) {
          const m = melts[i];
          m.life -= dt * 0.22;
          if (m.life <= 0) {
            melts.splice(i, 1);
            continue;
          }
          const g = ctx.createRadialGradient(m.x, m.y, 4, m.x, m.y, 64);
          g.addColorStop(0, `rgba(0,0,0,${m.life.toFixed(2)})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(m.x, m.y, 64, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    });

    return () => {
      unsub();
      window.removeEventListener('resize', resize);
    };
  }, [shouldMount]);

  if (!shouldMount) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full z-30 pointer-events-none"
      aria-hidden="true"
    />
  );
}
