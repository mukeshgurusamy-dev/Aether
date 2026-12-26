import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Share, Sparkles, X } from 'lucide-react';
import { useNowcastStore } from '../store/useNowcastStore.js';

const DISMISS_KEY = 'aether_install_dismissed_v1';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isDismissedRecently() {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function isStandaloneApp() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosSafari() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isWebkit = /WebKit/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isWebkit;
}

const INSTALL_STAGES = [
  { at: 18, label: 'Preparing Aethers...' },
  { at: 52, label: 'Setting up live sky & sound...' },
  { at: 84, label: 'Adding to home screen...' },
];

export default function InstallPromptToast() {
  const zenMode = useNowcastStore((s) => s.zenMode);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [iosHint, setIosHint] = useState(false);
  const [manualHint, setManualHint] = useState(false);
  const [visible, setVisible] = useState(false);
  // 'idle' | 'installing' | 'installed'
  const [phase, setPhase] = useState('idle');
  const [progress, setProgress] = useState(0);
  const progressTimerRef = useRef(null);
  const hideTimerRef = useRef(null);
  const manualTimerRef = useRef(null);

  useEffect(() => {
    if (isStandaloneApp() || isDismissedRecently()) return;

    let revealTimer = null;

    const activatePrompt = (evt) => {
      if (!evt) return;
      setDeferredPrompt(evt);
      clearTimeout(revealTimer);
      setVisible(true);
    };

    if (window.__aetherInstallPrompt) {
      activatePrompt(window.__aetherInstallPrompt);
    }

    const onReady = () => activatePrompt(window.__aetherInstallPrompt);
    const onBeforeInstall = (e) => {
      e.preventDefault();
      window.__aetherInstallPrompt = e;
      activatePrompt(e);
    };

    const onInstalled = () => {
      clearInterval(progressTimerRef.current);
      window.__aetherInstallPrompt = null;
      setPhase('installed');
      setProgress(100);
      try {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
      } catch {
        // ignore storage errors
      }
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
        setVisible(false);
        setDeferredPrompt(null);
      }, 2200);
    };

    window.addEventListener('aether-install-ready', onReady);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    if (isIosSafari()) {
      setIosHint(true);
      revealTimer = setTimeout(() => setVisible(true), 3500);
    } else {
      // Fallback reveal if browser delays/omits beforeinstallprompt so user still sees the transparent install pill
      revealTimer = setTimeout(() => setVisible(true), 4200);
    }

    return () => {
      clearTimeout(revealTimer);
      clearInterval(progressTimerRef.current);
      clearTimeout(hideTimerRef.current);
      clearTimeout(manualTimerRef.current);
      window.removeEventListener('aether-install-ready', onReady);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (zenMode || !visible) return null;

  const handleDismiss = () => {
    clearInterval(progressTimerRef.current);
    clearTimeout(hideTimerRef.current);
    clearTimeout(manualTimerRef.current);
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const startProgressAnimation = () => {
    setPhase('installing');
    setProgress(8);
    clearInterval(progressTimerRef.current);
    progressTimerRef.current = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 92) return 92;
        const step = prev < 45 ? 7 : prev < 75 ? 4 : 1.5;
        return Math.min(92, Math.round(prev + step));
      });
    }, 110);
  };

  const handleInstall = async () => {
    const promptEvt = deferredPrompt || window.__aetherInstallPrompt;
    startProgressAnimation();
    if (!promptEvt) {
      // Smoothly animate preparation percentage before showing the browser menu guide
      clearTimeout(manualTimerRef.current);
      manualTimerRef.current = setTimeout(() => {
        clearInterval(progressTimerRef.current);
        setProgress(100);
        setPhase('idle');
        setManualHint(true);
      }, 950);
      return;
    }
    try {
      await promptEvt.prompt();
      const choice = await promptEvt.userChoice;
      if (choice?.outcome === 'accepted') {
        clearInterval(progressTimerRef.current);
        setProgress(100);
        setPhase('installed');
        try {
          localStorage.setItem(DISMISS_KEY, String(Date.now()));
        } catch {
          // ignore storage errors
        }
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => setVisible(false), 2200);
      } else {
        clearInterval(progressTimerRef.current);
        setPhase('idle');
        setProgress(0);
      }
    } catch {
      clearInterval(progressTimerRef.current);
      setPhase('idle');
      setProgress(0);
    }
    window.__aetherInstallPrompt = null;
    setDeferredPrompt(null);
  };

  const stageLabel =
    phase === 'installed'
      ? 'Aethers installed'
      : INSTALL_STAGES.find((s) => progress <= s.at)?.label || 'Finalizing install...';

  return (
    <div
      className="aether-install-toast fixed bottom-[calc(176px+env(safe-area-inset-bottom))] sm:bottom-[calc(184px+env(safe-area-inset-bottom))] lg:bottom-[calc(138px+env(safe-area-inset-bottom))] left-3 sm:left-8 lg:left-10 z-35 max-w-[min(86vw,23rem)] pointer-events-auto animate-optical-bloom"
      role="status"
      aria-live="polite"
    >
      <div className="aether-install-card relative overflow-hidden rounded-2xl bg-[#070b14]/45 backdrop-blur-md border border-white/20 px-3 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.28)] optical-text-shadow">
        <div className="flex items-center gap-2.5">
          {/* App Emblem with live pulse */}
          <div className="relative shrink-0">
            <img
              src="/logo-sm.webp"
              alt=""
              width="28"
              height="28"
              className="w-7 h-7 rounded-lg object-cover ring-1 ring-white/25"
            />
            <span
              className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ring-2 ring-[#070b14] ${
                phase === 'installed'
                  ? 'bg-emerald-400'
                  : phase === 'installing'
                    ? 'bg-sky-300 animate-ping'
                    : 'bg-sky-400 animate-pulse'
              }`}
            />
          </div>

          {/* Copy / Live Stage */}
          <div className="min-w-0 flex-1">
            {phase === 'idle' ? (
              <>
                <div className="aether-install-title flex items-center gap-1.5 text-[11px] sm:text-xs font-medium text-white/95 truncate">
                  <Sparkles className="w-3 h-3 text-sky-300 shrink-0" />
                  <span className="truncate">
                    {iosHint ? 'Add Aethers to Home Screen' : 'Install Aethers'}
                  </span>
                </div>
                <p className="aether-install-sub text-[9.5px] sm:text-[10px] font-mono-optical text-white/65 truncate">
                  {iosHint
                    ? 'Tap Share → Add to Home Screen'
                    : manualHint
                      ? 'Use browser menu (⊕ or ⋮) → Install Aethers'
                      : 'Instant launch · Fullscreen sky & sound'}
                </p>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-medium text-white/95">
                  <span className="truncate flex items-center gap-1.5">
                    {phase === 'installed' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />}
                    <span>{stageLabel}</span>
                  </span>
                  <span className="font-mono-optical text-[10px] text-sky-200 tabular-nums shrink-0">
                    {progress}%
                  </span>
                </div>
                <p className="text-[9.5px] font-mono-optical text-white/60 truncate">
                  {phase === 'installed' ? 'Open anytime from your home screen' : 'Instant, lightweight app'}
                </p>
              </>
            )}
          </div>

          {/* Action / Close */}
          {phase === 'idle' && !iosHint && !manualHint && (
            <button
              type="button"
              onClick={handleInstall}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-400/25 hover:bg-sky-400/38 border border-sky-300/45 text-[10px] font-mono-optical uppercase tracking-wider text-sky-100 cursor-pointer transition-all active:scale-95 shrink-0"
            >
              <Download className="w-3 h-3" />
              <span>Install</span>
            </button>
          )}

          {phase === 'idle' && iosHint && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 border border-white/20 text-[9px] font-mono-optical uppercase tracking-wider text-sky-200 shrink-0">
              <Share className="w-2.5 h-2.5" />
              <span>Share</span>
            </span>
          )}

          {phase !== 'installed' && (
            <button
              type="button"
              onClick={handleDismiss}
              className="text-white/50 hover:text-white cursor-pointer shrink-0 p-0.5 transition-colors"
              aria-label="Dismiss install notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Hairline Transparent Progress Track */}
        {phase !== 'idle' && (
          <div className="mt-2 h-[2.5px] w-full rounded-full bg-white/12 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-150 ease-out ${
                phase === 'installed'
                  ? 'bg-gradient-to-r from-sky-300 via-emerald-300 to-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.75)]'
                  : 'bg-gradient-to-r from-sky-400 via-cyan-300 to-sky-200 shadow-[0_0_10px_rgba(125,211,252,0.75)]'
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
