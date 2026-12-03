import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { isIOS, isStandalone, registerServiceWorker } from './pwa';

// support: 'ready' | 'install' (iPhone/iPad: add to Home Screen first) | 'unsupported'
export function pushSupport() {
  if (typeof window === 'undefined' || !window.isSecureContext || !('serviceWorker' in navigator)) return 'unsupported';
  if (!('Notification' in window) || !('PushManager' in window)) return isIOS() && !isStandalone() ? 'install' : 'unsupported';
  return 'ready';
}

const keyBytes = base64 => {
  const raw = atob((base64 + '='.repeat((4 - base64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, character => character.charCodeAt(0));
};
const sameKey = (subscription, publicKey) => {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const expected = keyBytes(publicKey), actual = new Uint8Array(current);
  return actual.length === expected.length && actual.every((byte, index) => byte === expected[index]);
};

export function deviceName() {
  const agent = navigator.userAgent;
  const device = /iPhone/.test(agent) ? 'iPhone' : /iPad/.test(agent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /Android/.test(agent) ? 'Android' : /Mac/.test(agent) ? 'Mac' : /Windows/.test(agent) ? 'Windows' : /Linux/.test(agent) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(agent) ? 'Edge' : /Firefox\//.test(agent) ? 'Firefox' : /SamsungBrowser/.test(agent) ? 'Samsung Internet' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : '';
  return isStandalone() ? `${device} app` : [device, browser].filter(Boolean).join(' · ');
}

async function currentSubscription() {
  if (pushSupport() !== 'ready') return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  return registration?.pushManager.getSubscription().catch(() => null) ?? null;
}

// Asks for permission, then subscribes this browser. Returns 'push' when finds can
// arrive while Scout is closed, or 'open' when only an open tab can show them.
export async function enablePush() {
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted' || Notification.permission !== 'granted') return { permission: Notification.permission === 'granted' ? 'granted' : permission === 'granted' ? 'denied' : permission };
  const registration = await registerServiceWorker();
  if (!registration?.pushManager) return { permission: 'granted', mode: 'open' };
  try {
    const { publicKey } = await api('/push');
    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !sameKey(subscription, publicKey)) { await subscription.unsubscribe(); subscription = null; }
    subscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const result = await api('/push/subscriptions', { method: 'POST', body: { ...subscription.toJSON(), device: deviceName() } });
    return { permission: 'granted', mode: 'push', ...result };
  } catch (error) {
    if (error.status) throw error;
    return { permission: 'granted', mode: 'open' };
  }
}

export async function disablePush() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await api('/push/subscriptions', { method: 'DELETE', body: { endpoint: subscription.endpoint } }).catch(() => null);
  await subscription.unsubscribe().catch(() => null);
}

export function usePushDevice() {
  const support = pushSupport();
  const [state, setState] = useState({ loading: support === 'ready', subscribed: false, devices: 0, permission: support === 'ready' ? Notification.permission : 'unavailable' });
  const refresh = useCallback(async () => {
    const [subscription, server] = await Promise.all([currentSubscription(), api('/push').catch(() => null)]);
    setState({ loading: false, subscribed: !!subscription && Notification.permission === 'granted', devices: server?.devices || 0, permission: 'Notification' in window ? Notification.permission : 'unavailable' });
  }, []);
  useEffect(() => {
    refresh();
    const changed = () => refresh();
    window.addEventListener('scout-push-changed', changed);
    return () => window.removeEventListener('scout-push-changed', changed);
  }, [refresh]);
  return { support, ...state, refresh, setPermission: permission => setState(current => ({ ...current, permission })) };
}
export const announcePushChange = () => window.dispatchEvent(new Event('scout-push-changed'));
