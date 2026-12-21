export default function NowcastLogo({ size = 28, showWordmark = false, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <img
        src="/logo.jpg"
        alt="Nowcast logo"
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className="rounded-lg object-cover ring-1 ring-white/20 shrink-0"
      />
      {showWordmark && (
        <span className="hidden md:inline font-display text-xs font-semibold tracking-[0.2em] uppercase text-white/90">
          Nowcast
        </span>
      )}
    </span>
  );
}
