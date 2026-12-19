import { ArrowRight, Play, RotateCw } from 'lucide-react';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Beat 4 — Luminous zero-card CTA blooming beside the waving teen character:
 * "PLAY ON [SEARCHED PLACE] LIVE ->"
 */

export default function PlayLiveBanner({ activeCity }) {
  const beat = useNowcastStore((s) => s.beat);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const enterStreetGame = useNowcastStore((s) => s.enterStreetGame);
  const replayIntro = useNowcastStore((s) => s.replayIntro);
  const skipToCta = useNowcastStore((s) => s.skipToCta);

  if (zenMode || beat === 'beat5_game') return null;

  const showCta = beat === 'beat4_cta' || beat === 'beat3_wave';

  return (
    <div className="fixed inset-0 z-35 pointer-events-none flex items-end justify-center sm:justify-end px-5 sm:px-10 pb-[148px] sm:pb-[158px]">
      {showCta ? (
        <div className="pointer-events-auto flex flex-col items-center sm:items-end gap-2 animate-optical-bloom">
          <button
            type="button"
            onClick={enterStreetGame}
            className="group relative inline-flex items-center gap-3 px-6 py-3 rounded-full bg-[#070b14]/65 text-white border border-white/65 hover:bg-white hover:text-[#070b14] transition-all duration-300 cursor-pointer animate-cta-glow"
          >
            <Play className="w-4 h-4 fill-current text-sky-300 group-hover:text-[#070b14] transition-colors" />
            <span className="font-display text-xs sm:text-sm font-semibold tracking-[0.18em] uppercase">
              Play on {activeCity?.name || 'City'} Live
            </span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>

          <button
            type="button"
            onClick={replayIntro}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#070b14]/50 border border-white/20 text-[10px] font-mono-optical uppercase tracking-widest text-white/85 hover:text-white cursor-pointer optical-text-shadow"
          >
            <RotateCw className="w-3 h-3" />
            <span>Replay Intro</span>
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={skipToCta}
          className="pointer-events-auto text-[10px] font-mono-optical uppercase tracking-widest text-white/85 hover:text-white px-3 py-1 rounded-full bg-[#070b14]/45 border border-white/25 cursor-pointer optical-text-shadow"
        >
          Skip Intro →
        </button>
      )}
    </div>
  );
}
