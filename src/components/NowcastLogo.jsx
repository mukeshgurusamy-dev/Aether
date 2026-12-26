export default function NowcastLogo({ showWordmark = false, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2 select-none shrink-0 ${className}`}>
      <img
        src="/logo-sm.webp"
        alt={showWordmark ? '' : 'Aethers logo'}
        width="32"
        height="32"
        decoding="async"
        className="w-6 h-6 sm:w-7 sm:h-7 2xl:w-8 2xl:h-8 rounded-lg object-cover ring-1 ring-white/20 shrink-0"
      />
      {showWordmark && (
        <span className="hidden md:inline font-display text-xs 2xl:text-sm font-semibold tracking-[0.2em] uppercase text-white/90">
          Aethers
        </span>
      )}
    </span>
  );
}
