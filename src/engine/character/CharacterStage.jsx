import { useCallback, useEffect, useRef, useState } from 'react';
import ChromaKeyVideo from './ChromaKeyVideo.jsx';
import { CHARACTER_CLIPS } from '../../services/wmoCodes.js';
import { cameraDirector } from '../map/CameraDirector.js';
import { frameScheduler } from '../core/FrameScheduler.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * Plane 2 — Choreographs the 5-Beat Character Flow on top of the real 3D city:
 *   Beat 1: Window-Break Entrance (scene1) -> Trauma² + glass shatter SFX
 *   Beat 2: Live Weather Performance Run (scene2/3/4/5/7/9/10/11/12) gliding across horizon
 *   Beat 3: Skid-Stop & Beckoning Wave (scene6) -> skid SFX + Hitchcock Dolly-Zoom
 *   Beat 4: Hold inviting pose alongside "PLAY ON [PLACE] LIVE" CTA
 *   Beat 5: Real-World 3D Street Run (scene8) locked sub-pixel via map.project(playerLngLat)
 */

export default function CharacterStage({ profile, ambientTint }) {
  const beat = useNowcastStore((s) => s.beat);
  const mapIdleReady = useNowcastStore((s) => s.mapIdleReady);
  const introSequenceId = useNowcastStore((s) => s.introSequenceId);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const setBeat = useNowcastStore((s) => s.setBeat);

  const stageRef = useRef(null);
  const shadowRef = useRef(null);
  const shatterFiredRef = useRef(false);
  const skidFiredRef = useRef(false);
  const runStartRef = useRef(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [flipX, setFlipX] = useState(false);

  // Determine which video clip & preload target match the active beat
  const weatherClip = profile?.clip || CHARACTER_CLIPS.sunny;
  let activeSrc = CHARACTER_CLIPS.intro;
  let preloadSrc = weatherClip;
  let loop = false;
  let holdLastFrame = false;

  if (beat === 'beat1_intro') {
    activeSrc = CHARACTER_CLIPS.intro;
    preloadSrc = weatherClip;
  } else if (beat === 'beat2_run') {
    activeSrc = weatherClip;
    preloadSrc = CHARACTER_CLIPS.wave;
  } else if (beat === 'beat3_wave' || beat === 'beat4_cta') {
    activeSrc = CHARACTER_CLIPS.wave;
    preloadSrc = CHARACTER_CLIPS.gameRun;
    holdLastFrame = true;
  } else if (beat === 'beat5_game') {
    activeSrc = CHARACTER_CLIPS.gameRun;
    preloadSrc = null;
    loop = true;
  }

  // Reset intro sound/shake cues on new sequence
  useEffect(() => {
    shatterFiredRef.current = false;
    skidFiredRef.current = false;
    if (beat === 'beat2_run') {
      runStartRef.current = performance.now();
    }
  }, [introSequenceId, beat]);

  // Safety timeout so intro never hangs; starts only once mapIdleReady allows Beat 1 playback
  useEffect(() => {
    if (beat === 'beat1_intro') {
      if (!mapIdleReady) return undefined;
      const id = setTimeout(() => {
        if (useNowcastStore.getState().beat === 'beat1_intro') {
          setBeat('beat2_run');
        }
      }, 6500);
      return () => clearTimeout(id);
    }
    if (beat === 'beat2_run') {
      runStartRef.current = performance.now();
      const id = setTimeout(() => {
        if (useNowcastStore.getState().beat === 'beat2_run') {
          setBeat('beat3_wave');
        }
      }, 4800);
      return () => clearTimeout(id);
    }
    if (beat === 'beat3_wave') {
      if (!skidFiredRef.current) {
        skidFiredRef.current = true;
        cameraDirector.addTrauma(0.24);
        runtime.onSkidStop?.();
      }
      const id = setTimeout(() => {
        if (useNowcastStore.getState().beat === 'beat3_wave') {
          setBeat('beat4_cta');
        }
      }, 4000);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [beat, mapIdleReady, introSequenceId, setBeat]);

  // Direct DOM transform positioning in the EXACT same frame commit as MapLibre jumpTo!
  useEffect(() => {
    let lastRateUpdate = 0;
    let lastFlip = false;

    const unsub = frameScheduler.register('project', (_dt, _t, now) => {
      const el = stageRef.current;
      const sh = shadowRef.current;
      if (!el) return;

      const state = useNowcastStore.getState();
      const curBeat = state.beat;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mobile = w < 768;

      if (curBeat === 'beat5_game') {
        // Sub-pixel projection lock to exact real street coordinates!
        const x = runtime.feetX || w * 0.5;
        const y = runtime.feetY || h * 0.72;
        const alt = runtime.playerAlt || 0;
        const charH = (mobile ? 175 : 230) * runtime.charScale;
        const charW = (charH * 16) / 9;

        // Meter-to-pixel jump lift
        const liftPx = alt * (mobile ? 38 : 48);
        el.style.width = `${charW}px`;
        el.style.height = `${charH}px`;
        el.style.transform = `translate3d(${x - charW * 0.5}px, ${y - charH * 0.88 - liftPx}px, 0)`;

        // Ground-locked contact shadow shrinking & fading with jump altitude
        if (sh) {
          const sScale = 1 / (1 + 0.35 * alt);
          const sAlpha = 0.48 / (1 + 0.5 * alt);
          sh.style.opacity = String(sAlpha);
          sh.style.transform = `translate3d(${x - 36}px, ${y - 8}px, 0) scale(${sScale})`;
        }

        // Sync flip & animation speed (throttle React state updates cleanly)
        const wantFlip = runtime.playerFacing < 0;
        if (wantFlip !== lastFlip) {
          lastFlip = wantFlip;
          setFlipX(wantFlip);
        }
        if (now - lastRateUpdate > 120) {
          lastRateUpdate = now;
          const speedRatio = runtime.playerSpeed / 7.5;
          setPlaybackRate(runtime.playerSpeed < 0.3 ? 0.5 : Math.max(0.6, Math.min(1.45, speedRatio)));
        }
        return;
      }

      // Scenic horizon choreography (Beats 1 - 4)
      const charH = mobile ? Math.min(220, h * 0.28) : Math.min(340, h * 0.42);
      const charW = (charH * 16) / 9;
      const groundY = mobile ? h * 0.76 : h * 0.785;

      let centerX = w * 0.28;
      if (curBeat === 'beat1_intro') {
        centerX = mobile ? w * 0.34 : w * 0.28;
      } else if (curBeat === 'beat2_run') {
        const elapsed = Math.min(1, (now - runStartRef.current) / 4200);
        const startX = mobile ? w * 0.34 : w * 0.28;
        const endX = mobile ? w * 0.62 : w * 0.72;
        centerX = startX + (endX - startX) * elapsed;
      } else if (curBeat === 'beat3_wave' || curBeat === 'beat4_cta') {
        centerX = mobile ? w * 0.62 : w * 0.72;
      }

      el.style.width = `${charW}px`;
      el.style.height = `${charH}px`;
      el.style.transform = `translate3d(${centerX - charW * 0.5}px, ${groundY - charH * 0.88}px, 0)`;

      if (sh) {
        sh.style.opacity = '0.32';
        sh.style.transform = `translate3d(${centerX - 36}px, ${groundY - 9}px, 0) scale(${mobile ? 0.85 : 1.1})`;
      }
    });

    return () => unsub();
  }, []);

  const handleTimeUpdate = useCallback(
    (timeSec) => {
      if (beat === 'beat1_intro' && !shatterFiredRef.current && timeSec >= 0.12) {
        shatterFiredRef.current = true;
        cameraDirector.addTrauma(0.65);
        runtime.onGlassShatter?.();
      }
    },
    [beat]
  );

  const handleEnded = useCallback(() => {
    if (beat === 'beat1_intro') setBeat('beat2_run');
    else if (beat === 'beat2_run') setBeat('beat3_wave');
    else if (beat === 'beat3_wave') setBeat('beat4_cta');
  }, [beat, setBeat]);

  const showLanternGlow =
    activeSrc === CHARACTER_CLIPS.lantern || (beat === 'beat5_game' && (profile?.isNight || profile?.isFog));

  return (
    <div
      className={`fixed inset-0 z-10 pointer-events-none transition-opacity duration-500 ${
        zenMode ? 'opacity-0' : 'opacity-100'
      }`}
      aria-hidden="true"
    >
      {/* Ground-locked contact shadow */}
      <div
        ref={shadowRef}
        className="fixed top-0 left-0 w-[72px] h-[16px] rounded-full bg-black/70 pointer-events-none will-change-transform"
        style={{
          filter: 'blur(4px)',
          opacity: 0.3,
        }}
      />

      {/* Character WebGL2 Chroma-Key Canvas */}
      <div
        ref={stageRef}
        className="fixed top-0 left-0 will-change-transform pointer-events-none"
      >
        {showLanternGlow && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 60% 48%, rgba(255, 200, 108, 0.38) 0%, rgba(255, 165, 70, 0.14) 28%, rgba(255, 140, 40, 0) 62%)',
            }}
          />
        )}
        <ChromaKeyVideo
          src={beat === 'beat1_intro' && !mapIdleReady ? null : activeSrc}
          preloadSrc={preloadSrc}
          flipX={beat === 'beat5_game' ? flipX : false}
          loop={loop}
          holdLastFrame={holdLastFrame}
          playbackRate={beat === 'beat5_game' ? playbackRate : 1.0}
          ambientTint={ambientTint}
          tintStrength={beat === 'beat5_game' ? 0.16 : 0.11}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          className="w-full h-full"
        />
      </div>
    </div>
  );
}
