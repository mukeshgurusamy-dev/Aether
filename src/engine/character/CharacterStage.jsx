import { useCallback, useEffect, useRef } from 'react';
import { RotateCw } from 'lucide-react';
import ChromaKeyVideo from './ChromaKeyVideo.jsx';
import { CHARACTER_CLIPS } from '../../services/wmoCodes.js';
import { frameScheduler } from '../core/FrameScheduler.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * Plane 2 — Choreographs the 4-Beat Character Performance on the Living Horizon:
 *   Beat 1: Window-Break Entrance (scene1) -> glass shatter SFX
 *   Beat 2: Live Weather Performance Run (scene2/3/4/5/7/9/10/11/12) across horizon
 *   Beat 3: Skid-Stop & Friendly Wave (scene6) -> skid SFX
 *   Beat 4: Settles cleanly on the horizon with a subtle Replay option
 */

export default function CharacterStage({ profile, ambientTint }) {
  const beat = useNowcastStore((s) => s.beat);
  const introSequenceId = useNowcastStore((s) => s.introSequenceId);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const setBeat = useNowcastStore((s) => s.setBeat);
  const replayIntro = useNowcastStore((s) => s.replayIntro);
  const skipToIdle = useNowcastStore((s) => s.skipToIdle);

  const stageRef = useRef(null);
  const shadowRef = useRef(null);
  const shatterFiredRef = useRef(false);
  const skidFiredRef = useRef(false);
  const runStartRef = useRef(0);

  const weatherClip = profile?.clip || CHARACTER_CLIPS.sunny;
  let activeSrc = CHARACTER_CLIPS.intro;
  let preloadSrc = weatherClip;
  let holdLastFrame = false;

  if (beat === 'beat1_intro') {
    activeSrc = CHARACTER_CLIPS.intro;
    preloadSrc = weatherClip;
  } else if (beat === 'beat2_run') {
    activeSrc = weatherClip;
    preloadSrc = CHARACTER_CLIPS.wave;
  } else {
    activeSrc = CHARACTER_CLIPS.wave;
    preloadSrc = null;
    holdLastFrame = true;
  }

  useEffect(() => {
    shatterFiredRef.current = false;
    skidFiredRef.current = false;
    if (beat === 'beat2_run') {
      runStartRef.current = performance.now();
    }
  }, [introSequenceId, beat]);

  // Safety timeouts so intro never stalls on slow connections
  useEffect(() => {
    if (beat === 'beat1_intro') {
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
        runtime.onSkidStop?.();
      }
      const id = setTimeout(() => {
        if (useNowcastStore.getState().beat === 'beat3_wave') {
          setBeat('beat4_idle');
        }
      }, 4000);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [beat, introSequenceId, setBeat]);

  // Direct DOM positioning locked to FrameScheduler
  useEffect(() => {
    const unsub = frameScheduler.register('project', (_dt, _t, now) => {
      const el = stageRef.current;
      const sh = shadowRef.current;
      if (!el) return;

      const curBeat = useNowcastStore.getState().beat;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mobile = w < 768;

      const charH = mobile ? Math.min(220, h * 0.27) : Math.min(340, h * 0.42);
      const charW = (charH * 16) / 9;
      const groundY = mobile ? h * 0.74 : h * 0.79;

      let centerX = w * 0.26;
      if (curBeat === 'beat1_intro') {
        centerX = mobile ? w * 0.34 : w * 0.26;
      } else if (curBeat === 'beat2_run') {
        const elapsed = Math.min(1, (now - runStartRef.current) / 4200);
        const startX = mobile ? w * 0.34 : w * 0.26;
        const endX = mobile ? w * 0.56 : w * 0.68;
        centerX = startX + (endX - startX) * elapsed;
      } else {
        centerX = mobile ? w * 0.56 : w * 0.68;
      }

      el.style.width = `${charW}px`;
      el.style.height = `${charH}px`;
      el.style.transform = `translate3d(${centerX - charW * 0.5}px, ${groundY - charH * 0.88}px, 0)`;

      if (sh) {
        sh.style.opacity = '0.32';
        sh.style.transform = `translate3d(${centerX - 36}px, ${groundY - 9}px, 0) scale(${mobile ? 0.88 : 1.12})`;
      }
    });

    return () => unsub();
  }, []);

  const handleTimeUpdate = useCallback(
    (timeSec) => {
      if (beat === 'beat1_intro' && !shatterFiredRef.current && timeSec >= 0.12) {
        shatterFiredRef.current = true;
        runtime.onGlassShatter?.();
      }
    },
    [beat]
  );

  const handleEnded = useCallback(() => {
    if (beat === 'beat1_intro') setBeat('beat2_run');
    else if (beat === 'beat2_run') setBeat('beat3_wave');
    else if (beat === 'beat3_wave') setBeat('beat4_idle');
  }, [beat, setBeat]);

  const showLanternGlow = activeSrc === CHARACTER_CLIPS.lantern;

  return (
    <>
      <div
        className={`fixed inset-0 z-10 pointer-events-none transition-opacity duration-500 ${
          zenMode ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden="true"
      >
        <div
          ref={shadowRef}
          className="fixed top-0 left-0 w-[72px] h-[16px] rounded-full bg-black/70 pointer-events-none will-change-transform"
          style={{ filter: 'blur(4px)', opacity: 0.3 }}
        />

        <div ref={stageRef} className="fixed top-0 left-0 will-change-transform pointer-events-none">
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
            src={activeSrc}
            preloadSrc={preloadSrc}
            holdLastFrame={holdLastFrame}
            ambientTint={ambientTint}
            tintStrength={0.12}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleEnded}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* Subtle corner Replay / Skip control */}
      {!zenMode && (
        <div className="fixed bottom-[124px] sm:bottom-[128px] right-4 sm:right-10 z-35 pointer-events-auto">
          {beat === 'beat4_idle' || beat === 'beat3_wave' ? (
            <button
              type="button"
              onClick={replayIntro}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#070b14]/45 border border-white/20 text-[10px] font-mono-optical uppercase tracking-widest text-white/80 hover:text-white hover:border-white/45 transition-colors cursor-pointer optical-text-shadow"
            >
              <RotateCw className="w-3 h-3" />
              <span>Replay Scene</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={skipToIdle}
              className="text-[10px] font-mono-optical uppercase tracking-widest px-3 py-1 rounded-full bg-[#070b14]/40 border border-white/20 text-white/80 hover:text-white cursor-pointer optical-text-shadow"
            >
              Skip →
            </button>
          )}
        </div>
      )}
    </>
  );
}
