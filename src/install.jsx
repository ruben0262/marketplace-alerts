import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { m } from 'framer-motion';
import { Share, SquarePlus, BellDot, EllipsisVertical, Smartphone, Download } from 'lucide-react';
import { useInstall, appOffer, isPhoneLike, promptDismissed, dismissPrompt, appPlatform } from './pwa';
import { pushSupport } from './push';
import { api } from './api';
import { useSession } from './session';
import { Dialog } from './ui';
import { useToast } from './toast';
import { TurnOnNotifications, openInstallHelp } from './notifications';

const NOTIFY_DISMISSED = 'scout-notify-dismissed';
const CHECK_IN_EVERY = 3600000;

function PhonePreview() {
  return <div className="sheet-art" aria-hidden="true">
    <img className="sheet-app-icon" src="/icons/icon-192.png" alt="" width="64" height="64" />
    <div className="sheet-notice"><img src="/icons/icon-192.png" alt="" width="20" height="20" /><div><strong>Leather jacket</strong><span>£45 on Vinted for Jacket hunt</span></div><small>now</small></div>
  </div>;
}

// The installed app tells the account which kind of device it is on, so the
// browser there stops suggesting it. A browser tab that is suggesting the app
// checks again when the person returns to it, for example after adding Scout.
export function useAppPresence() {
  const { user, refresh } = useSession(), install = useInstall();
  const offer = appOffer(install, user);
  const remembered = offer === 'ios' || offer === 'android';
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!install.standalone) return;
    const key = `scout-app-checked-in:${user.id}`;
    const checkIn = () => {
      if (document.visibilityState !== 'visible') return;
      try { if (Date.now() - Number(localStorage.getItem(key) || 0) < CHECK_IN_EVERY) return; localStorage.setItem(key, String(Date.now())); } catch { /* Check in every time. */ }
      api('/app/opened', { method: 'POST', body: { platform: appPlatform() } }).catch(() => { try { localStorage.removeItem(key); } catch { /* Nothing to undo. */ } });
    };
    checkIn();
    document.addEventListener('visibilitychange', checkIn);
    return () => document.removeEventListener('visibilitychange', checkIn);
  }, [install.standalone, user.id]);
  useEffect(() => {
    if (!remembered) return;
    let last = Date.now();
    const back = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 15000) return;
      last = Date.now();
      latest.current().catch(() => null);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [remembered]);
}

// Shown in the browser until Scout is installed on this device, and again if it is removed.
export function GetAppButton({ placement = 'top' }) {
  const install = useInstall(), { user } = useSession(), toast = useToast();
  const offer = appOffer(install, user);
  if (!offer) return null;
  const computer = install.platform === 'desktop';
  const open = async () => {
    if (offer !== 'prompt') { openInstallHelp(offer); return; }
    if (await install.prompt()) toast.success(computer ? 'Scout is installed. Open it from your apps.' : 'Scout is installed. Open it from your home screen to turn on notifications.');
  };
  const Icon = computer ? Download : Smartphone;
  return <m.button type="button" className={placement === 'side' ? 'side-install' : 'get-app'} onClick={open} initial={{ opacity: 0, scale: .92 }} animate={{ opacity: 1, scale: 1 }}>
    <Icon size={18} aria-hidden="true" /><span>{computer ? 'Install the app' : 'Get the app'}</span>
  </m.button>;
}

const sheetFor = offer => offer === 'prompt' ? 'install' : offer;
const AlreadyAdded = ({ home }) => <p className="sheet-note">Already on your {home}? Open Scout from there once and it stops being suggested here.</p>;

// Invites phone users to install Scout, then to turn on notifications from the
// installed app. Each prompt is offered at most once a fortnight. "Get the app"
// and "Show me how" open the same sheets on request.
export function InstallSheet() {
  const install = useInstall(), { user } = useSession(), location = useLocation(), toast = useToast();
  const [mode, setMode] = useState(null);
  const offer = appOffer(install, user);
  const editing = /\/searches\/(new|[^/]+\/edit)$/.test(location.pathname);
  useEffect(() => {
    const help = event => setMode(sheetFor(event.detail || offer || (install.ios ? 'ios' : install.platform === 'android' ? 'android' : null)));
    window.addEventListener('scout-install-help', help);
    return () => window.removeEventListener('scout-install-help', help);
  }, [offer, install.ios, install.platform]);
  useEffect(() => {
    if (mode || editing || !isPhoneLike()) return;
    let next = null;
    if (install.standalone) {
      if (pushSupport() === 'ready' && Notification.permission === 'default' && !promptDismissed(NOTIFY_DISMISSED)) next = 'notify';
    } else if ((offer === 'prompt' || offer === 'ios') && !promptDismissed()) next = sheetFor(offer);
    if (!next) return;
    const timer = setTimeout(() => setMode(next), 3500);
    return () => clearTimeout(timer);
  }, [mode, editing, install.standalone, offer]);
  if (!mode) return null;
  const close = () => { dismissPrompt(mode === 'notify' ? NOTIFY_DISMISSED : undefined); setMode(null); };
  const gotIt = <button type="button" className="button primary block" onClick={close}>Got it</button>;

  if (mode === 'notify') return <Dialog className="sheet" title="Turn on notifications" onClose={close}>
    <PhonePreview />
    <p>Get a notification on this phone the moment one of your searches finds something new.</p>
    <TurnOnNotifications onDone={() => setMode(null)} />
    <button type="button" className="button ghost block" onClick={close}>Not now</button>
  </Dialog>;

  if (mode === 'ios') return <Dialog className="sheet" title={`Get Scout on your ${install.platform === 'ipad' ? 'iPad' : 'iPhone'}`} onClose={close} actions={gotIt}>
    <PhonePreview />
    <p>Add Scout to your Home Screen to get a notification for every new find.</p>
    <ol className="install-steps">
      <li><span className="install-step-icon"><Share size={20} /></span><span>Tap <strong>Share</strong> in the toolbar. If you don’t see it, tap <strong>•••</strong> first.</span></li>
      <li><span className="install-step-icon"><SquarePlus size={20} /></span><span>Choose <strong>Add to Home Screen</strong>.</span></li>
      <li><span className="install-step-icon"><BellDot size={20} /></span><span>Open Scout from your Home Screen and turn on notifications.</span></li>
    </ol>
    <AlreadyAdded home="Home Screen" />
  </Dialog>;

  if (mode === 'android') return <Dialog className="sheet" title="Get Scout on your phone" onClose={close} actions={gotIt}>
    <PhonePreview />
    <p>Add Scout to your home screen to get a notification for every new find.</p>
    <ol className="install-steps">
      <li><span className="install-step-icon"><EllipsisVertical size={20} /></span><span>Tap the browser’s menu button, <strong>⋮</strong>.</span></li>
      <li><span className="install-step-icon"><SquarePlus size={20} /></span><span>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span></li>
      <li><span className="install-step-icon"><BellDot size={20} /></span><span>Open Scout from your home screen and turn on notifications.</span></li>
    </ol>
    <AlreadyAdded home="home screen" />
  </Dialog>;

  return <Dialog className="sheet" title="Get Scout on your phone" onClose={close} actions={<>
    <button type="button" className="button ghost" onClick={close}>Not now</button>
    <button type="button" className="button primary" onClick={async () => {
      setMode(null);
      if (await install.prompt()) toast.success('Scout is installed. Open it from your home screen to turn on notifications.');
      else dismissPrompt();
    }}>Install app</button>
  </>}>
    <PhonePreview />
    <p>Install Scout to get a notification the moment a new find appears, and open your searches in one tap.</p>
  </Dialog>;
}
