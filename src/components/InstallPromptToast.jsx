import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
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

export default function InstallPromptToast() {
  const zenMode = useNowcastStore((s) => s.zenMode);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [iosHint, setIosHint] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isStandaloneApp() || isDismissedRecently()) return;

    let revealTimer = null;

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      clearTimeout(revealTimer);
      revealTimer = setTimeout(() => setVisible(true), 4500);
    };

    const onInstalled = () => {
      setVisible(false);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    if (isIosSafari()) {
      setIosHint(true);
      revealTimer = setTimeout(() => setVisible(true), 5000);
    }

    return () => {
      clearTimeout(revealTimer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (zenMode || !visible || (!deferredPrompt && !iosHint)) return null;

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setVisible(false);
      } else {
        handleDismiss();
      }
    } catch {
      handleDismiss();
    }
    setDeferredPrompt(null);
  };

  return (
    <div
      className="fixed bottom-[calc(108px+env(safe-area-inset-bottom))] sm:bottom-[calc(124px+env(safe-area-inset-bottom))] left-3 sm:left-8 lg:left-10 z-35 max-w-[min(74vw,22rem)] pointer-events-auto animate-optical-bloom"
      role="status"
      aria-live="polite"
    >
      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#070b14]/45 border border-white/20 text-[10px] sm:text-[11px] 2xl:text-xs font-mono-optical text-white/90 optical-text-shadow">
        {deferredPrompt ? (
          <>
            <Download className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="truncate">Install Aether app</span>
            <button
              type="button"
              onClick={handleInstall}
              className="px-2 py-0.5 rounded-full bg-sky-400/25 border border-sky-300/45 text-sky-200 hover:bg-sky-400/35 uppercase tracking-wider cursor-pointer transition-colors shrink-0"
            >
              Install
            </button>
          </>
        ) : (
          <>
            <Share className="w-3.5 h-3.5 text-sky-300 shrink-0" />
            <span className="truncate">Tap Share &rarr; Add to Home Screen</span>
          </>
        )}
        <button
          type="button"
          onClick={handleDismiss}
          className="text-white/55 hover:text-white cursor-pointer shrink-0 ml-0.5"
          aria-label="Dismiss install notification"
        >
          <X className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
