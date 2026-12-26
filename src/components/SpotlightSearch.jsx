import { useEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';
import { History, MapPin, Navigation, Pin, Search, X } from 'lucide-react';
import { reverseLookupCity, searchCities, SUGGESTED_CITIES } from '../services/weatherApi.js';
import { countryCodeToFlag, formatCoord } from '../utils/time.js';
import { useNowcastStore } from '../store/useNowcastStore.js';

/**
 * Plane 5 — Invisible Spotlight Command Search ('/' or click city name).
 * Powered by cmdk (shouldFilter={false}) + AbortController async Open-Meteo Geocoding.
 */

export default function SpotlightSearch({ onSelectCity }) {
  const open = useNowcastStore((s) => s.spotlightOpen);
  const setOpen = useNowcastStore((s) => s.setSpotlightOpen);
  const pinnedCities = useNowcastStore((s) => s.pinnedCities);
  const recentCities = useNowcastStore((s) => s.recentCities);
  const currentLocationCity = useNowcastStore((s) => s.currentLocationCity);
  const togglePinCity = useNowcastStore((s) => s.togglePinCity);
  const addRecentCity = useNowcastStore((s) => s.addRecentCity);
  const setCurrentLocationCity = useNowcastStore((s) => s.setCurrentLocationCity);
  const clearRecentCities = useNowcastStore((s) => s.clearRecentCities);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState(SUGGESTED_CITIES);
  const [searching, setSearching] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const inputRef = useRef(null);

  // Global '/' or Cmd/Ctrl+K hotkey
  useEffect(() => {
    const onKey = (e) => {
      if ((e.key === '/' && !e.metaKey && !e.ctrlKey) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return;
        e.preventDefault();
        setOpen(true);
      } else if (e.key === 'Escape' && useNowcastStore.getState().spotlightOpen) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setResults(SUGGESTED_CITIES);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // Debounced Open-Meteo Geocoding with AbortController
  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults(SUGGESTED_CITIES);
      setSearching(false);
      return;
    }

    const ac = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const found = await searchCities(q, { signal: ac.signal });
        setResults(found);
      } catch (err) {
        if (err.name !== 'AbortError') {
          setResults([]);
        }
      } finally {
        if (!ac.signal.aborted) {
          setSearching(false);
        }
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [query, open]);

  const handleUseGps = () => {
    if (!navigator.geolocation) return;
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const city = await reverseLookupCity(pos.coords.latitude, pos.coords.longitude);
          setCurrentLocationCity(city);
          addRecentCity(city);
          setOpen(false);
          onSelectCity(city);
        } catch {
          // ignore lookup errors
        } finally {
          setGpsBusy(false);
        }
      },
      () => {
        setGpsBusy(false);
      },
      { enableHighAccuracy: false, timeout: 7000 }
    );
  };

  if (!open) return null;

  return (
    <div
      className="aether-spotlight fixed inset-0 z-50 flex items-start justify-center pt-[max(3.5rem,10dvh)] px-3 sm:px-4 bg-[#070b14]/92"
      role="dialog"
      aria-modal="true"
      aria-label="Search cities"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl 2xl:max-w-2xl animate-optical-bloom"
        onClick={(e) => e.stopPropagation()}
      >
        <Command shouldFilter={false} className="w-full text-white">
          <div className="flex items-center gap-2 sm:gap-3 border-b border-white/30 pb-3">
            <Search className="w-5 h-5 text-sky-300 shrink-0" />
            <Command.Input
              ref={inputRef}
              value={query}
              onValueChange={(v) => setQuery(v.startsWith('/') ? v.slice(1) : v)}
              placeholder="Search any city or neighborhood on Earth..."
              className="aether-spotlight-input flex-1 min-w-0 bg-transparent text-lg sm:text-xl font-display text-white placeholder:text-white/45 outline-none"
            />
            <button
              type="button"
              onClick={handleUseGps}
              disabled={gpsBusy}
              aria-label="Use current GPS location"
              className="flex items-center gap-1.5 text-xs font-mono-optical text-sky-300 hover:text-white border border-sky-300/35 rounded-full px-2.5 sm:px-3 py-1 shrink-0 cursor-pointer transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>{gpsBusy ? 'LOCATING' : 'GPS'}</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-white/55 hover:text-white p-1 cursor-pointer"
              aria-label="Close search"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <Command.List className="mt-3 max-h-[55vh] overflow-y-auto no-scrollbar divide-y divide-white/10">
            {searching && (
              <div className="py-4 text-xs font-mono-optical text-white/60">
                Searching global gazetteer...
              </div>
            )}
            {!searching && results.length === 0 && (
              <Command.Empty className="py-6 text-sm text-white/60">
                No matching places found. Try another city name.
              </Command.Empty>
            )}
            {(() => {
              const isEmptyQuery = query.trim().length < 2;
              const showCurrent = isEmptyQuery && Boolean(currentLocationCity);
              const showRecent = isEmptyQuery && recentCities.length > 0;
              const isSameCity = (a, b) =>
                a &&
                b &&
                (a.id === b.id ||
                  (a.name === b.name &&
                    Math.abs(a.latitude - b.latitude) < 0.2 &&
                    Math.abs(a.longitude - b.longitude) < 0.2));

              const recentFiltered = showCurrent
                ? recentCities.filter((rc) => !isSameCity(rc, currentLocationCity))
                : recentCities;

              const baseCombined = isEmptyQuery
                ? [
                    ...(showCurrent ? [currentLocationCity] : []),
                    ...recentFiltered,
                    ...results.filter(
                      (r) =>
                        !(showCurrent && isSameCity(r, currentLocationCity)) &&
                        !recentFiltered.some((rc) => isSameCity(rc, r))
                    ),
                  ]
                : results;

              return (
                <>
                  {(showCurrent || showRecent) && (
                    <div className="flex items-center justify-between px-2 py-1.5 text-[10px] font-mono-optical uppercase tracking-widest text-white/55">
                      <span className="inline-flex items-center gap-1.5">
                        {showCurrent ? (
                          <Navigation className="w-3 h-3 text-sky-300/90" />
                        ) : (
                          <History className="w-3 h-3 text-sky-300/80" />
                        )}
                        <span>{showCurrent && showRecent ? 'Current & Recent' : showCurrent ? 'Current Location' : 'Recent Searches'}</span>
                      </span>
                      {showRecent && (
                        <button
                          type="button"
                          onClick={clearRecentCities}
                          className="hover:text-white/90 cursor-pointer transition-colors"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  )}
                  {baseCombined.map((city) => {
                    const isPinned = pinnedCities.some((p) => isSameCity(p, city));
                    const isCurrent = Boolean(
                      (currentLocationCity && isSameCity(currentLocationCity, city)) ||
                        city.isCurrentLocation ||
                        String(city.id || '').startsWith('gps-')
                    );
                    const isRecent = !isCurrent && showRecent && recentFiltered.some((rc) => isSameCity(rc, city));
                    return (
                      <Command.Item
                        key={`${isCurrent ? 'current-' : isRecent ? 'recent-' : ''}${city.id}`}
                        value={`${city.name} ${city.admin1 || ''} ${city.country} ${city.id}`}
                        onSelect={() => {
                          addRecentCity(city);
                          setOpen(false);
                          onSelectCity(city);
                        }}
                        className="flex items-center justify-between gap-3 px-2 py-3 rounded-lg cursor-pointer transition-colors hover:bg-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="text-lg shrink-0">{countryCodeToFlag(city.country_code)}</span>
                          <div className="min-w-0">
                            <div className="aether-spotlight-city font-display text-sm sm:text-base font-medium truncate flex items-center gap-2">
                              <span className="truncate">
                                {city.name}
                                {city.admin1 ? <span className="text-white/55 font-normal">, {city.admin1}</span> : null}
                              </span>
                              {isCurrent && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-mono-optical uppercase tracking-wider px-1.5 py-0.5 rounded bg-sky-400/20 border border-sky-300/35 text-sky-200 shrink-0">
                                  <Navigation className="w-2.5 h-2.5 shrink-0" />
                                  <span>Current</span>
                                </span>
                              )}
                              {isRecent && (
                                <span className="text-[9px] font-mono-optical uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/10 text-sky-200/85 shrink-0">
                                  Recent
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-white/50 truncate">{city.country}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <span className="hidden sm:inline font-mono-optical text-[11px] text-white/50">
                            {formatCoord(city.latitude, city.longitude)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePinCity(city);
                            }}
                            aria-label={isPinned ? `Unpin ${city.name}` : `Pin ${city.name}`}
                            aria-pressed={isPinned}
                            className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                              isPinned ? 'text-sky-300' : 'text-white/35 hover:text-white/80'
                            }`}
                            title={isPinned ? 'Unpin city' : 'Pin city'}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </Command.Item>
                    );
                  })}
                </>
              );
            })()}
          </Command.List>

          <div className="mt-3 pt-2 border-t border-white/10 flex items-center justify-between text-[11px] font-mono-optical text-white/45">
            <span className="flex items-center gap-1.5">
              <MapPin className="w-3 h-3" /> Open-Meteo Global Geocoding
            </span>
            <span>↑↓ Navigate · Enter Fly · Esc Close</span>
          </div>
        </Command>
      </div>
    </div>
  );
}
