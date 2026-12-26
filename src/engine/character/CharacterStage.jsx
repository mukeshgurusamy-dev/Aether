import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw, Volume2 } from 'lucide-react';
import ChromaKeyVideo from './ChromaKeyVideo.jsx';
import { CHARACTER_CLIPS } from '../../services/wmoCodes.js';
import { frameScheduler } from '../core/FrameScheduler.js';
import { isMobileDevice } from '../core/HardwareGovernor.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * Plane 2 — Choreographs the 4-Beat Character Performance on the Living Horizon:
 *   Beat 1: Window-Break Entrance (scene1) -> glass shatter SFX
 *   Beat 2: Live Weather Performance Run (scene2/3/4/5/7/9/10/11/12) across horizon
 *   Beat 3: Skid-Stop & Friendly Wave (scene6) -> skid SFX
 *   Beat 4: Settles cleanly on the horizon with a subtle Replay option
 */

export default function CharacterStage({ profile, ambientTint, isScrubbing = false, previewTimeLabel = null }) {
  const beat = useNowcastStore((s) => s.beat);
  const introSequenceId = useNowcastStore((s) => s.introSequenceId);
  const scrubHourIndex = useNowcastStore((s) => s.scrubHourIndex);
  const activePresetId = useNowcastStore((s) => s.activePresetId);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const audioEnabled = useNowcastStore((s) => s.audioEnabled);
  const setBeat = useNowcastStore((s) => s.setBeat);
  const setAudioEnabled = useNowcastStore((s) => s.setAudioEnabled);
  const replayIntro = useNowcastStore((s) => s.replayIntro);
  const skipToIdle = useNowcastStore((s) => s.skipToIdle);
  const [soundPrompt, setSoundPrompt] = useState(false);

  const stageRef = useRef(null);
  const shadowRef = useRef(null);
  const puddleRef = useRef(null);
  const shatterFiredRef = useRef(false);
  const skidFiredRef = useRef(false);
  const foleyFiredRef = useRef(false);
  const runStartRef = useRef(0);
  const walkStartedRef = useRef(false);
  const beat3TriggeredRef = useRef(false);
  const walkEndTimerRef = useRef(null);

  const weatherClip = profile?.clip || CHARACTER_CLIPS.sunny;
  const sceneKey = `${profile?.category || 'clear'}:${weatherClip}`;
  const prevSceneKeyRef = useRef(sceneKey);
  const prevIntroIdRef = useRef(introSequenceId);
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
    holdLastFrame = false;
  }

  const prevBeatForWalkRef = useRef(beat);
  const prevIntroForWalkRef = useRef(introSequenceId);

  useEffect(() => {
    shatterFiredRef.current = false;
    skidFiredRef.current = false;
    foleyFiredRef.current = false;
    const enteredBeat2 =
      beat === 'beat2_run' &&
      (prevBeatForWalkRef.current !== 'beat2_run' || prevIntroForWalkRef.current !== introSequenceId);
    prevBeatForWalkRef.current = beat;
    prevIntroForWalkRef.current = introSequenceId;
    if (enteredBeat2) {
      walkStartedRef.current = false;
      beat3TriggeredRef.current = false;
      runStartRef.current = performance.now();
    }
  }, [introSequenceId, beat, sceneKey]);

  useEffect(() => {
    if (beat === 'beat2_run' && audioEnabled && !foleyFiredRef.current) {
      foleyFiredRef.current = true;
      runtime.onSceneFoley?.(profile?.category || 'clear');
    }
  }, [beat, audioEnabled, introSequenceId, sceneKey, profile?.category]);

  // Background-warm core character clips on desktop only (mobile preserves bandwidth & MediaCodec decoders)
  useEffect(() => {
    if (isMobileDevice()) return undefined;
    const coreClips = [
      CHARACTER_CLIPS.sunny,
      CHARACTER_CLIPS.wave,
      CHARACTER_CLIPS.rain,
      CHARACTER_CLIPS.storm,
      CHARACTER_CLIPS.snow,
      CHARACTER_CLIPS.sunsetChill,
      CHARACTER_CLIPS.clearNight,
      CHARACTER_CLIPS.dawn,
      CHARACTER_CLIPS.overcast,
      CHARACTER_CLIPS.lantern,
      CHARACTER_CLIPS.heatwave,
      CHARACTER_CLIPS.windy,
      CHARACTER_CLIPS.dust,
      CHARACTER_CLIPS.aurora,
    ];
    let cancelled = false;
    const timers = [];
    const warm = () => {
      if (cancelled) return;
      coreClips.forEach((url, i) => {
        const t = setTimeout(() => {
          if (!cancelled) {
            fetch(url, { priority: 'low' }).catch(() => {});
          }
        }, i * 280);
        timers.push(t);
      });
    };
    const id = setTimeout(warm, 1800);
    return () => {
      cancelled = true;
      clearTimeout(id);
      timers.forEach(clearTimeout);
    };
  }, []);

  // Instant zero-lag Time-Scrubbing & Atmosphere Lab Reactive Scene Director
  useEffect(() => {
    if (prevIntroIdRef.current !== introSequenceId) {
      prevIntroIdRef.current = introSequenceId;
      prevSceneKeyRef.current = sceneKey;
      return;
    }
    if (sceneKey === prevSceneKeyRef.current) return;
    prevSceneKeyRef.current = sceneKey;
    // Never cut off the initial Beat 1 window-break entrance when live weather data arrives;
    // Beat 2 will automatically play the updated weatherClip as soon as Beat 1 finishes.
    if (beat === 'beat1_intro' && !isScrubbing && activePresetId === 'live') {
      return;
    }
    // Keep horizontal walk progress continuous when scrubbing across hourly boundaries
    if (beat !== 'beat2_run') {
      runStartRef.current = performance.now();
      setBeat('beat2_run');
    }
  }, [sceneKey, introSequenceId, beat, isScrubbing, activePresetId, setBeat]);

  // Safety timeouts: Beat 1 waits generously for cold mobile download; Beat 2 finishes only AFTER full 4.6s walk
  useEffect(() => {
    clearTimeout(walkEndTimerRef.current);
    if (beat === 'beat1_intro') {
      const id = setTimeout(() => {
        if (useNowcastStore.getState().beat === 'beat1_intro') {
          setBeat('beat2_run');
        }
      }, 18000);
      return () => clearTimeout(id);
    }
    if (beat === 'beat2_run') {
      // Fallback only if video fails to load within 11s; normal completion is driven by elapsed >= 1 + walkEndTimerRef
      const fallbackId = setTimeout(() => {
        if (useNowcastStore.getState().beat === 'beat2_run' && !walkStartedRef.current) {
          beat3TriggeredRef.current = true;
          setBeat('beat3_wave');
        }
      }, 11000);
      return () => {
        clearTimeout(fallbackId);
        clearTimeout(walkEndTimerRef.current);
      };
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
      }, 4200);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [beat, introSequenceId, setBeat]);

  // Direct DOM positioning locked to FrameScheduler
  useEffect(() => {
    const unsub = frameScheduler.register('project', (_dt, _t, now) => {
      const el = stageRef.current;
      const sh = shadowRef.current;
      const pud = puddleRef.current;
      if (!el) return;

      const curBeat = useNowcastStore.getState().beat;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mobile = w < 768;

      const charH = mobile
        ? Math.max(108, Math.min(h * 0.25, w * 0.45, 250))
        : h < 500
          ? Math.max(136, Math.min(h * 0.34, 210))
          : Math.max(200, Math.min(h * 0.41, w * 0.34, 720));
      const charW = (charH * 16) / 9;
      const groundY = mobile ? h * 0.74 : h * 0.79;

      let centerX = w * 0.14;
      const startX = mobile ? w * 0.18 : w * 0.14;
      const endX = mobile ? w * 0.78 : w * 0.84;
      if (curBeat === 'beat1_intro') {
        centerX = startX;
      } else if (curBeat === 'beat2_run') {
        const elapsed = walkStartedRef.current
          ? Math.min(1, Math.max(0, (now - runStartRef.current) / 4600))
          : 0;
        centerX = startX + (endX - startX) * elapsed;
        // Single source of truth: the exact frame he reaches endX, transition to Beat 3 (skid & wave)
        if (walkStartedRef.current && elapsed >= 1 && !beat3TriggeredRef.current) {
          beat3TriggeredRef.current = true;
          clearTimeout(walkEndTimerRef.current);
          useNowcastStore.getState().setBeat('beat3_wave');
        }
      } else {
        centerX = endX;
      }

      runtime.charGroundX = centerX;
      runtime.charGroundY = groundY;
      runtime.charIsRunning = curBeat === 'beat2_run';

      el.style.width = `${charW}px`;
      el.style.height = `${charH}px`;
      el.style.transform = `translate3d(${centerX - charW * 0.5}px, ${groundY - charH * 0.88}px, 0)`;

      // Dynamic solar/lunar directional shadow
      if (sh) {
        const alt = runtime.solarAltDeg ?? 35;
        const azRad = ((runtime.solarAzDeg ?? 180) * Math.PI) / 180;
        const shadowDir = Math.sin(azRad) * -18;
        const stretchX = Math.max(0.85, Math.min(1.9, 1.35 - Math.max(0, alt) * 0.008));
        sh.style.opacity = alt < -6 ? '0.24' : '0.38';
        sh.style.transform = `translate3d(${centerX - 36 + shadowDir}px, ${groundY - 8}px, 0) scale(${
          (mobile ? 0.88 : 1.12) * stretchX
        }, 1)`;
      }

      if (pud) {
        pud.style.transform = `translate3d(${centerX - 58}px, ${groundY - 4}px, 0)`;
      }
    });

    return () => unsub();
  }, []);

  const handleTimeUpdate = useCallback(
    (currentTime, _duration, clipSrc) => {
      if (beat === 'beat2_run' && !walkStartedRef.current && clipSrc === weatherClip) {
        walkStartedRef.current = true;
        runStartRef.current = performance.now() - Math.min((currentTime || 0) * 1000, 250);
        clearTimeout(walkEndTimerRef.current);
        walkEndTimerRef.current = setTimeout(() => {
          if (useNowcastStore.getState().beat === 'beat2_run' && !beat3TriggeredRef.current) {
            beat3TriggeredRef.current = true;
            setBeat('beat3_wave');
          }
        }, 4650);
      }
    },
    [beat, weatherClip, setBeat]
  );

  const handleEnded = useCallback(() => {
    if (beat === 'beat1_intro') setBeat('beat2_run');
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
          style={{ filter: 'blur(4px)', opacity: 0.34 }}
        />

        {profile?.isWet && (
          <div
            ref={puddleRef}
            className="fixed top-0 left-0 w-[116px] h-[18px] rounded-full pointer-events-none will-change-transform"
            style={{
              background:
                'radial-gradient(ellipse at center, rgba(165, 210, 255, 0.26) 0%, rgba(120, 175, 235, 0.1) 55%, rgba(0, 0, 0, 0) 78%)',
            }}
          />
        )}

        <div ref={stageRef} className="fixed top-0 left-0 will-change-transform pointer-events-none transition-opacity duration-200">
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
            playKey={`${beat === 'beat4_idle' ? 'beat3_wave' : beat}:${introSequenceId}`}
            loop={beat !== 'beat1_intro'}
            holdLastFrame={holdLastFrame}
            unmuteAudio={beat === 'beat1_intro' && audioEnabled}
            tryUnmuteOnStart={beat === 'beat1_intro'}
            onAutoplayFallback={() => {
              if (!useNowcastStore.getState().audioEnabled) {
                setSoundPrompt(true);
              }
            }}
            ambientTint={ambientTint}
            tintStrength={0.12}
            onTimeUpdate={handleTimeUpdate}
            onEnded={handleEnded}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* Subtle corner Time-Travel + Replay / Skip control */}
      {!zenMode && (
        <div className="aether-stage-controls fixed bottom-[calc(138px+env(safe-area-inset-bottom))] right-3 sm:right-8 lg:right-10 left-3 sm:left-auto z-35 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 pointer-events-auto">
          {soundPrompt && !audioEnabled && (
            <button
              type="button"
              onClick={() => {
                setSoundPrompt(false);
                setAudioEnabled(true);
                replayIntro();
              }}
              className="aether-stage-btn inline-flex items-center gap-1 px-2.5 py-1 2xl:px-3.5 2xl:py-1.5 rounded-full bg-sky-400/20 border border-sky-300/45 text-[10px] 2xl:text-xs font-mono-optical uppercase tracking-wider text-sky-200 hover:bg-sky-400/30 transition-colors cursor-pointer optical-text-shadow shrink-0"
            >
              <Volume2 className="w-3 h-3" />
              <span>Tap for Sound</span>
            </button>
          )}
          {activePresetId !== 'live' && !isScrubbing && (
            <span className="aether-preview-badge px-2.5 py-1 rounded-full bg-[#070b14]/50 border border-white/15 text-[10px] 2xl:text-xs font-mono-optical uppercase tracking-widest text-amber-200/90 optical-text-shadow truncate max-w-[54vw] sm:max-w-none">
              {profile?.label || 'Scene'}
            </span>
          )}
          {beat === 'beat4_idle' || beat === 'beat3_wave' ? (
            <button
              type="button"
              onClick={replayIntro}
              className="aether-stage-btn inline-flex items-center gap-1 px-3 py-1 2xl:px-4 2xl:py-1.5 rounded-full bg-[#070b14]/45 border border-white/20 text-[10px] 2xl:text-xs font-mono-optical uppercase tracking-widest text-white/80 hover:text-white hover:border-white/45 transition-colors cursor-pointer optical-text-shadow shrink-0"
            >
              <RotateCw className="w-3 h-3" />
              <span>Replay Scene</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={skipToIdle}
              className="aether-stage-btn text-[10px] 2xl:text-xs font-mono-optical uppercase tracking-widest px-3 py-1 2xl:px-4 2xl:py-1.5 rounded-full bg-[#070b14]/40 border border-white/20 text-white/80 hover:text-white cursor-pointer optical-text-shadow shrink-0"
            >
              Skip →
            </button>
          )}
        </div>
      )}
    </>
  );
}
