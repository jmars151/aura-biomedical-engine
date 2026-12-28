import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import './index.css';
import App from './App.jsx';

if (typeof window !== 'undefined') {
  window.__AURA_BOOTED__ = true;
}

function registerOfflineAppShell() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    if (
      Capacitor?.isNativePlatform?.() ||
      import.meta.env.VITE_TARGET === 'windows' ||
      window.__AURA_WINDOWS__
    ) {
      return;
    }
  } catch {
    // proceed on standard web
  }

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        const assetUrls = ['/', '/index.html', '/favicon.svg', '/icons.svg', '/offline.html'];
        document.querySelectorAll('script[src], link[rel="stylesheet"][href], link[rel="modulepreload"][href]').forEach((el) => {
          const rawUrl = el.getAttribute('src') || el.getAttribute('href');
          if (!rawUrl) return;
          try {
            const parsed = new URL(rawUrl, window.location.origin);
            if (parsed.origin === window.location.origin) {
              assetUrls.push(parsed.pathname);
            }
          } catch {
            // ignore malformed URLs
          }
        });
        const uniqueUrls = Array.from(new Set(assetUrls));
        registration.active?.postMessage({ type: 'CACHE_APP_SHELL', urls: uniqueUrls });
      })
      .catch((err) => {
        console.warn('[AURA] Offline service worker registration skipped:', err);
      });
  });
}

registerOfflineAppShell();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);
