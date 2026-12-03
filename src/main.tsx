import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { initNativeAndroidBridge } from './lib/capacitorBridge';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Failed to find the root element');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

void initNativeAndroidBridge();

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  const swUrl = '/sw.js';
  try {
    const probe = await fetch(swUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      credentials: 'same-origin',
    });

    const contentType = probe.headers.get('content-type') || '';
    const isRedirect =
      probe.type === 'opaqueredirect' ||
      probe.redirected ||
      (probe.status >= 300 && probe.status < 400);
    const isValidScript = probe.ok && /javascript|ecmascript/i.test(contentType);

    // Skip registration when the host proxy intercepts /sw.js with a redirect (e.g. preview auth proxy)
    if (isRedirect || !isValidScript) {
      return;
    }

    const reg = await navigator.serviceWorker.register(swUrl, {
      scope: '/',
      updateViaCache: 'none',
    });
    void reg.update().catch(() => undefined);
  } catch {
    // Ignore SW registration failures when offline or blocked by host/iframe policy
  }
}

async function cleanupDevServiceWorkers() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.map((reg) => reg.unregister()));
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.includes('workbox') || key.includes('precache') || key.includes('vite-pwa'))
          .map((key) => window.caches.delete(key))
      );
    }
  } catch {
    // Ignore SW cleanup failures in restricted contexts
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.DEV) {
      void cleanupDevServiceWorkers();
      return;
    }
    void registerServiceWorker();
  });
}

