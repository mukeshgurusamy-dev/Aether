import { useMemo } from 'react';
import { lerpHexOklab } from '../../utils/colorAndContrast.js';

/**
 * Pure Living Atmospheric Sky & Horizon Backdrop (Beats 1 - 4).
 * Replaces the raw street map on initial weather view so Nowcast's
 * zero-card Living Horizon design, giant temp, live clock, and 2.5D character
 * shine over a clean, physical sky without map labels or road clutter.
 */

export default function SkyBackdropLayer({ palette, solar, profile, visible }) {
  const styles = useMemo(() => {
    const top = palette?.skyTop || '#1559ad';
    const mid = lerpHexOklab(top, palette?.horizon || '#cfe6fb', 0.55);
    const horizon = palette?.horizon || '#cfe6fb';
    const ground = palette?.fog || '#1b2638';
    const groundDeep = lerpHexOklab(ground, '#070b14', profile?.isNight ? 0.72 : 0.42);

    return {
      skyGradient: `linear-gradient(180deg, ${top} 0%, ${mid} 46%, ${horizon} 74%, ${ground} 86%, ${groundDeep} 100%)`,
      horizonGlow: palette?.isGoldenHour
        ? 'radial-gradient(ellipse 80% 35% at 50% 74%, rgba(255, 190, 120, 0.42) 0%, rgba(255, 160, 100, 0) 70%)'
        : 'radial-gradient(ellipse 75% 30% at 50% 74%, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0) 70%)',
      ridgeFar: lerpHexOklab(horizon, '#0c1526', profile?.isNight ? 0.78 : 0.45),
      ridgeNear: lerpHexOklab(ground, '#070b14', profile?.isNight ? 0.85 : 0.6),
    };
  }, [palette, profile?.isNight]);

  // Map solar altitude (-30..70°) & azimuth to screen position in upper sky
  const alt = solar?.altitudeDeg ?? 35;
  const az = solar?.azimuthDeg ?? 180;
  const sunNormX = 20 + (((az % 360) + 360) % 360) / 360 * 60;
  const sunNormY = Math.max(12, Math.min(73, 72 - (alt / 65) * 56));
  const showSun = alt > -4 && !profile?.isStorm && !profile?.isFog;
  const showMoon = alt <= 0 && !profile?.isStorm && !profile?.isFog;

  return (
    <div
      className={`fixed inset-0 z-0 pointer-events-none transition-opacity duration-700 ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
      style={{ background: styles.skyGradient }}
      aria-hidden="true"
    >
      {/* Horizon Atmospheric Glow */}
      <div className="absolute inset-0" style={{ background: styles.horizonGlow }} />

      {/* Celestial Sun / Moon */}
      {showSun && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-1000"
          style={{ left: `${sunNormX}%`, top: `${sunNormY}%` }}
        >
          <div
            className="w-48 h-48 sm:w-64 sm:h-64 rounded-full"
            style={{
              background:
                alt < 12
                  ? 'radial-gradient(circle, rgba(255,224,160,0.92) 0%, rgba(255,175,95,0.34) 28%, rgba(255,150,80,0) 70%)'
                  : 'radial-gradient(circle, rgba(255,252,235,0.96) 0%, rgba(255,240,195,0.36) 24%, rgba(255,240,210,0) 68%)',
            }}
          />
        </div>
      )}

      {showMoon && (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-1000"
          style={{ left: `${100 - sunNormX}%`, top: `${Math.max(16, Math.min(58, 42 - alt * 0.4))}%` }}
        >
          <div
            className="w-28 h-28 rounded-full"
            style={{
              background:
                'radial-gradient(circle, rgba(226,238,255,0.9) 0%, rgba(165,195,240,0.28) 28%, rgba(140,175,230,0) 68%)',
            }}
          />
        </div>
      )}

      {/* Subtle Painterly Horizon Ridge + Ground Plane for 2.5D Character */}
      <svg
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        className="absolute bottom-0 inset-x-0 w-full h-[36vh] pointer-events-none"
      >
        <path
          d="M0,165 C180,138 340,178 520,152 C710,126 890,172 1080,148 C1240,128 1350,152 1440,142 L1440,320 L0,320 Z"
          fill={styles.ridgeFar}
          fillOpacity="0.52"
        />
        <path
          d="M0,198 C240,182 420,212 680,194 C940,176 1180,208 1440,188 L1440,320 L0,320 Z"
          fill={styles.ridgeNear}
          fillOpacity="0.72"
        />
        {/* Clean subtle horizon ground plane */}
        <rect x="0" y="216" width="1440" height="104" fill="#070b14" fillOpacity="0.38" />
        <line x1="0" y1="216" x2="1440" y2="216" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
      </svg>
    </div>
  );
}
