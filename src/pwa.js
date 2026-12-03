import { useEffect, useReducer } from 'react';

// Captured as early as possible: Chrome fires beforeinstallprompt once, soon after load.
// It only fires while Scout is not installed on this device, so it also tells us
// that an installed copy has since been removed.
let deferredPrompt = null, installedNow = false;
const listeners = new Set();
const notify = () => listeners.forEach(listener => listener());
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); deferredPrompt = event; installedNow = false; notify(); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; installedNow = true; notify(); });
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some(mode => matchMedia(`(display-mode: ${mode})`).matches) || navigator.standalone === true;
export const isPhoneLike = () => matchMedia('(max-width: 1023px)').matches && matchMedia('(pointer: coarse)').matches;
// The kind of device, as the account remembers where its installed app lives.
export const appPlatform = () => isIOS() ? (/iPhone|iPod/.test(navigator.userAgent) ? 'iphone' : 'ipad') : /Android/.test(navigator.userAgent) ? 'android' : 'desktop';

// iPhone and iPad give a browser no way to see Home Screen apps, so the account
// remembers when its app last opened on this kind of device. After this long
// without opening, Scout assumes it may have been removed and offers it again.
export const APP_MEMORY_DAYS = 14;
export function appOpenedRecently(user, platform = appPlatform()) {
  const at = Date.parse(user?.apps?.[platform] || '');
  return Number.isFinite(at) && Date.now() - at < APP_MEMORY_DAYS * 86400000;
}

export function useInstall() {
  const [, rerender] = useReducer(value => value + 1, 0);
  useEffect(() => { listeners.add(rerender); return () => listeners.delete(rerender); }, []);
  return {
    canPrompt: !!deferredPrompt,
    installedNow,
    ios: isIOS(),
    platform: appPlatform(),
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

// What "Get the app" offers on this device, or null when Scout is already here:
// 'prompt' when the browser can install it in one tap (Chrome, Edge, Samsung Internet),
// otherwise 'ios' or 'android' steps. Computers only get the browser's own install.
export function appOffer(install, user) {
  if (install.standalone || install.installedNow) return null;
  if (install.canPrompt) return 'prompt';
  if (install.platform === 'desktop' || appOpenedRecently(user, install.platform)) return null;
  return install.platform === 'android' ? 'android' : 'ios';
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
