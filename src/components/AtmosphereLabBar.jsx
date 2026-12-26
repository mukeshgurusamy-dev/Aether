import { useEffect } from 'react';
import { X } from 'lucide-react';
import { ATMOSPHERE_PRESETS } from '../services/wmoCodes.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Subtle Floating Atmosphere Lab Bar.
 * Lets anyone preview all 11 weather & season worlds (Storm, Snow, Golden Hour,
 * Monsoon, Heatwave, Gale, Dust, Aurora, Fog) live on ANY real 3D city.
 */

export default function AtmosphereLabBar() {
  const labOpen = useNowcastStore((s) => s.labOpen);
  const zenMode = useNowcastStore((s) => s.zenMode);
  const setLabOpen = useNowcastStore((s) => s.setLabOpen);
  const activePresetId = useNowcastStore((s) => s.activePresetId);
  const applyPreset = useNowcastStore((s) => s.applyPreset);

  useEffect(() => {
    if (!labOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setLabOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [labOpen, setLabOpen]);

  if (!labOpen || zenMode) return null;

  return (
    <div
      className="aether-lab-bar fixed top-[calc(76px+env(safe-area-inset-top))] sm:top-[calc(84px+env(safe-area-inset-top))] lg:top-[calc(60px+env(safe-area-inset-top))] inset-x-0 z-45 px-2.5 sm:px-8 flex justify-center pointer-events-none animate-optical-bloom"
      role="dialog"
      aria-label="Atmosphere Lab weather simulator"
    >
      <div className="pointer-events-auto max-w-[96vw] flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-white/[0.06] border border-white/15 optical-text-shadow">
        <span className="text-[10px] font-mono-optical uppercase tracking-widest text-sky-200 pl-1 pr-1.5 shrink-0">
          Lab
        </span>
        {ATMOSPHERE_PRESETS.map((p) => {
          const active = activePresetId === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={active}
              onClick={() => applyPreset(p.id)}
              className={`aether-lab-pill px-2.5 py-1 rounded-full text-[11px] font-mono-optical whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-white/25 text-white border border-white/45 font-semibold'
                  : 'bg-transparent text-white/85 border border-transparent hover:text-white hover:bg-white/10 hover:border-white/20'
              }`}
            >
              {p.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setLabOpen(false)}
          className="text-white/75 hover:text-white p-1 shrink-0 cursor-pointer"
          aria-label="Close Atmosphere Lab"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
