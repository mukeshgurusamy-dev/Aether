import { useEffect } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import { soundscape } from '../engine/audio/SoundscapeEngine.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Borderless Floating Sound Fader Rack.
 * Controls Master, Rain, Wind, Thunder levels + Open Air / Behind Glass double-glazed filter.
 */

export default function SoundFaderRack() {
  const mixerOpen = useNowcastStore((s) => s.mixerOpen);
  const setMixerOpen = useNowcastStore((s) => s.setMixerOpen);
  const audioEnabled = useNowcastStore((s) => s.audioEnabled);
  const setAudioEnabled = useNowcastStore((s) => s.setAudioEnabled);
  const acousticsMode = useNowcastStore((s) => s.acousticsMode);
  const setAcousticsMode = useNowcastStore((s) => s.setAcousticsMode);
  const audioLevels = useNowcastStore((s) => s.audioLevels);
  const setAudioLevel = useNowcastStore((s) => s.setAudioLevel);

  useEffect(() => {
    if (!mixerOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setMixerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mixerOpen, setMixerOpen]);

  if (!mixerOpen) return null;

  const channels = [
    { key: 'master', label: 'Master' },
    { key: 'rain', label: 'Rain' },
    { key: 'wind', label: 'Wind' },
    { key: 'thunder', label: 'Thunder' },
  ];

  const handleToggleMute = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    soundscape.setEnabled(next);
  };

  const handleAcoustics = (mode) => {
    setAcousticsMode(mode);
    soundscape.setAcousticsMode(mode);
  };

  return (
    <div
      className="aether-sound-rack fixed top-[calc(78px+env(safe-area-inset-top))] lg:top-[calc(56px+env(safe-area-inset-top))] right-3 sm:right-8 z-50 w-[min(88vw,17rem)] 2xl:w-80 px-4 py-3.5 bg-[#070b14]/94 border border-white/25 rounded-xl animate-optical-bloom"
      role="dialog"
      aria-label="Ambient weather sound mixer"
    >
      <div className="flex items-center justify-between border-b border-white/15 pb-2 mb-3">
        <button
          type="button"
          onClick={handleToggleMute}
          aria-pressed={audioEnabled}
          className="flex items-center gap-1.5 text-xs font-mono-optical uppercase tracking-wider text-white hover:text-sky-300 cursor-pointer"
        >
          {audioEnabled ? <Volume2 className="w-3.5 h-3.5 text-sky-300" /> : <VolumeX className="w-3.5 h-3.5 text-white/50" />}
          <span>{audioEnabled ? 'Sound On' : 'Muted'}</span>
        </button>

        <button
          type="button"
          onClick={() => setMixerOpen(false)}
          className="text-white/55 hover:text-white cursor-pointer"
          aria-label="Close sound mixer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Acoustics Surface Switch */}
      <div className="grid grid-cols-2 gap-1.5 mb-3.5 p-0.5 border border-white/15 rounded-lg text-[10px] font-mono-optical uppercase tracking-wider">
        <button
          type="button"
          onClick={() => handleAcoustics('open')}
          aria-pressed={acousticsMode === 'open'}
          className={`py-1 rounded-md cursor-pointer transition-colors ${
            acousticsMode === 'open' ? 'bg-white text-[#070b14] font-semibold' : 'text-white/65 hover:text-white'
          }`}
        >
          Open Air
        </button>
        <button
          type="button"
          onClick={() => handleAcoustics('glass')}
          aria-pressed={acousticsMode === 'glass'}
          className={`py-1 rounded-md cursor-pointer transition-colors ${
            acousticsMode === 'glass' ? 'bg-sky-300 text-[#070b14] font-semibold' : 'text-white/65 hover:text-white'
          }`}
        >
          Behind Glass
        </button>
      </div>

      {/* Channel Faders */}
      <div className="space-y-2.5">
        {channels.map((ch) => (
          <div key={ch.key} className="flex items-center justify-between gap-3">
            <span className="text-[11px] font-mono-optical text-white/70 w-14">{ch.label}</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.02"
              value={audioLevels[ch.key]}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                setAudioLevel(ch.key, v);
                soundscape.setLevels({ [ch.key]: v });
              }}
              className="optical-fader flex-1"
              aria-label={`${ch.label} volume`}
            />
            <span className="text-[10px] font-mono-optical text-white/50 w-7 text-right">
              {Math.round(audioLevels[ch.key] * 100)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
