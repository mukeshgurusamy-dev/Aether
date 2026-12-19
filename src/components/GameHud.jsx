import { useEffect, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { formatTemp } from '../utils/units.js';
import { runtime, useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Beat 5 — Minimal Borderless Street Gameplay HUD + Fitts-ergonomic 360° Mobile Joystick.
 * Shows live score, streak, meters explored, Live Real Street Name, and ESC Exit.
 */

export default function GameHud({ activeCity, effectiveCurrent, profile }) {
  const beat = useNowcastStore((s) => s.beat);
  const unit = useNowcastStore((s) => s.unit);
  const exitStreetGame = useNowcastStore((s) => s.exitStreetGame);

  const [hudStats, setHudStats] = useState({
    score: 0,
    streak: 0,
    meters: 0,
    street: activeCity?.name || '',
  });

  const joyBaseRef = useRef(null);
  const joyKnobRef = useRef(null);

  useEffect(() => {
    if (beat !== 'beat5_game') return undefined;
    runtime.onGameHudTick = () => {
      setHudStats({
        score: runtime.score,
        streak: runtime.streak,
        meters: Math.round(runtime.metersWalked),
        street: runtime.streetName || activeCity?.name || '',
      });
    };
    return () => {
      runtime.onGameHudTick = null;
    };
  }, [beat, activeCity?.name]);

  if (beat !== 'beat5_game') return null;

  const updateJoystick = (clientX, clientY) => {
    const base = joyBaseRef.current;
    const knob = joyKnobRef.current;
    if (!base || !knob) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.42;

    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const normR = clamped / maxR;

    // Deadzone 0.12 + response curve (r')^1.6
    const deadzone = 0.12;
    const adjusted = normR <= deadzone ? 0 : Math.pow((normR - deadzone) / (1 - deadzone), 1.6);
    const angle = Math.atan2(dy, dx);

    runtime.joyX = Math.cos(angle) * adjusted;
    runtime.joyY = Math.sin(angle) * adjusted;
    runtime.joyActive = true;

    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    knob.style.transform = `translate3d(${kx}px, ${ky}px, 0)`;
  };

  const resetJoystick = () => {
    runtime.joyX = 0;
    runtime.joyY = 0;
    runtime.joyActive = false;
    if (joyKnobRef.current) {
      joyKnobRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
  };

  return (
    <div className="fixed inset-0 z-40 pointer-events-none select-none">
      {/* Top Left: City, Weather & Live Real Street Name */}
      <div className="fixed top-4 left-4 sm:left-8 optical-text-shadow">
        <div className="flex items-center gap-2 text-xs font-mono-optical uppercase tracking-wider text-white/90">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-shimmer-pulse" />
          <span>
            {activeCity?.name} · {formatTemp(effectiveCurrent?.temperature_2m, unit)} · {profile?.label}
          </span>
        </div>

        <div className="mt-1 flex items-center gap-1.5 text-sm sm:text-base font-display font-medium text-sky-300">
          <MapPin className="w-4 h-4 shrink-0" />
          <span>{hudStats.street || `${activeCity?.name} Streets`}</span>
        </div>

        <p className="mt-0.5 text-[11px] font-mono-optical text-white/65">
          {profile?.gameMode?.title}: {profile?.gameMode?.objective}
        </p>
      </div>

      {/* Top Right: Score, Distance & Exit */}
      <div className="fixed top-4 right-4 sm:right-8 flex flex-col items-end gap-2 pointer-events-auto optical-text-shadow">
        <div className="flex items-center gap-4 font-mono-optical text-xs sm:text-sm">
          <span>
            SCORE <strong className="text-sky-300">{String(hudStats.score).padStart(4, '0')}</strong>
          </span>
          <span className="text-white/75">{hudStats.meters}m</span>
          <button
            type="button"
            onClick={exitStreetGame}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#070b14]/60 border border-white/35 text-xs hover:bg-white hover:text-[#070b14] transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>EXIT TO WEATHER</span>
          </button>
        </div>
      </div>

      {/* Bottom Desktop Controls Hint */}
      <div className="hidden md:block fixed bottom-4 inset-x-0 text-center font-mono-optical text-[11px] text-white/65 optical-text-shadow">
        WASD / Arrow Keys to Run Real Streets · SPACE to Jump · ESC to Exit
      </div>

      {/* Bottom Mobile Touch Controls (Fitts thumb-arc ergonomics) */}
      <div className="md:hidden fixed bottom-6 inset-x-5 flex items-end justify-between pointer-events-auto">
        <div
          ref={joyBaseRef}
          className="relative w-28 h-28 rounded-full border border-white/30 bg-[#070b14]/35 flex items-center justify-center touch-none"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            updateJoystick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (runtime.joyActive) updateJoystick(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            resetJoystick();
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerCancel={resetJoystick}
        >
          <div
            ref={joyKnobRef}
            className="w-11 h-11 rounded-full bg-white/85 shadow-[0_0_16px_rgba(125,211,252,0.7)] pointer-events-none"
          />
        </div>

        <button
          type="button"
          onPointerDown={() => {
            runtime.jumpQueued = true;
          }}
          className="w-20 h-20 rounded-full border border-white/45 bg-[#070b14]/45 active:bg-sky-300/40 font-display text-xs uppercase tracking-widest text-white flex items-center justify-center touch-none"
        >
          JUMP
        </button>
      </div>
    </div>
  );
}
