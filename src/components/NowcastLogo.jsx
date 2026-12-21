export default function NowcastLogo({ size = 24, showWordmark = false, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-2 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="ncSkyBg" x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0b1834" />
            <stop offset="100%" stopColor="#060a13" />
          </linearGradient>
          <radialGradient id="ncSunOrb" cx="0.38" cy="0.35" r="0.65">
            <stop offset="0%" stopColor="#fef3c7" />
            <stop offset="55%" stopColor="#fbbf24" />
            <stop offset="100%" stopColor="#d97706" />
          </radialGradient>
          <linearGradient id="ncWave" x1="8" y1="40" x2="56" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="52%" stopColor="#e0f2fe" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
          <linearGradient id="ncRim" x1="8" y1="8" x2="56" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#7dd3fc" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.16" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#ncSkyBg)" stroke="url(#ncRim)" strokeWidth="1.5" />
        <path
          d="M12 36 C18 15, 46 15, 52 36"
          stroke="#93c5fd"
          strokeOpacity="0.3"
          strokeWidth="1.5"
          strokeDasharray="2.5 3"
          strokeLinecap="round"
        />
        <path d="M47 16 L48 18.5 L50.5 19.5 L48 20.5 L47 23 L46 20.5 L43.5 19.5 L46 18.5 Z" fill="#e0f2fe" fillOpacity="0.9" />
        <circle cx="32" cy="28" r="10.5" fill="url(#ncSunOrb)" />
        <path d="M4 42 L18 33 L30 43 L44 30 L60 39 L60 56 C60 58 58 60 56 60 L8 60 C6 60 4 58 4 56 Z" fill="#060a13" fillOpacity="0.86" />
        <path
          d="M9 43 L20 33.5 L31.5 43 L44.5 29.5 L55 37.5"
          stroke="url(#ncWave)"
          strokeWidth="3.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {showWordmark && (
        <span className="hidden md:inline font-display text-xs font-semibold tracking-[0.2em] uppercase text-white/90">
          Nowcast
        </span>
      )}
    </span>
  );
}
