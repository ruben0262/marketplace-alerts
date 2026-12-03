import { useEffect, useReducer } from 'react';

// Captured as early as possible: Chrome fires beforeinstallprompt once, soon after load.
let deferredPrompt = null;
const listeners = new Set();
const notify = () => listeners.forEach(listener => listener());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredPrompt = event; notify(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; notify(); });
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isPhoneLike = () => matchMedia('(max-width: 1023px)').matches && matchMedia('(pointer: coarse)').matches;

export function useInstall() {
  const [, rerender] = useReducer(value => value + 1, 0);
  useEffect(() => { listeners.add(rerender); return () => listeners.delete(rerender); }, []);
  return {
    canPrompt: !!deferredPrompt,
    ios: isIOS(),
    standalone: isStandalone(),
    async prompt() {
      const event = deferredPrompt;
      if (!event) return false;
      deferredPrompt = null; notify();
      await event.prompt();
      const choice = await event.userChoice.catch(() => ({ outcome: 'dismissed' }));
      return choice.outcome === 'accepted';
    },
  };
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return Promise.resolve(null);
  return navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);
}

const DISMISSED = 'scout-install-dismissed';
export const promptDismissed = (key = DISMISSED, days = 14) => {
  try { return Date.now() - Number(localStorage.getItem(key) || 0) < days * 86400000; } catch { return true; }
};
export const dismissPrompt = (key = DISMISSED) => { try { localStorage.setItem(key, String(Date.now())); } catch { /* Storage may be disabled. */ } };
