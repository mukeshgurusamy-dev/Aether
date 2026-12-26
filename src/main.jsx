import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';

// Capture beforeinstallprompt immediately at boot before lazy UI components mount
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__aetherInstallPrompt = e;
  window.dispatchEvent(new Event('aether-install-ready'));
});

window.addEventListener('appinstalled', () => {
  window.__aetherInstallPrompt = null;
});

createRoot(document.getElementById('root')).render(<App />);

// Load display & mono fonts asynchronously after initial render (zero render blocking, strict-CSP safe)
const loadFonts = () => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&family=Plus+Jakarta+Sans:wght@300;400;500;600;700&family=Space+Grotesk:wght@400;500;600;700&display=swap';
  document.head.appendChild(link);
};

if (typeof requestIdleCallback === 'function') {
  requestIdleCallback(loadFonts, { timeout: 400 });
} else {
  setTimeout(loadFonts, 0);
}

// Register lightweight offline shell Service Worker in production only
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener(
    'load',
    () => {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    },
    { once: true }
  );
}
