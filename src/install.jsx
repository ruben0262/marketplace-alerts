import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Share, SquarePlus, BellDot } from 'lucide-react';
import { useInstall, isPhoneLike, promptDismissed, dismissPrompt } from './pwa';
import { pushSupport } from './push';
import { Dialog } from './ui';
import { useToast } from './toast';
import { TurnOnNotifications } from './notifications';

const NOTIFY_DISMISSED = 'scout-notify-dismissed';

function PhonePreview() {
  return <div className="sheet-art" aria-hidden="true">
    <img className="sheet-app-icon" src="/icons/icon-192.png" alt="" width="64" height="64" />
    <div className="sheet-notice"><img src="/icons/icon-192.png" alt="" width="20" height="20" /><div><strong>Leather jacket</strong><span>£45 on Vinted for Jacket hunt</span></div><small>now</small></div>
  </div>;
}

// Invites phone users to install Scout, then to turn on notifications from the
// installed app. Each prompt is offered at most once a fortnight.
export function InstallSheet() {
  const install = useInstall(), location = useLocation(), toast = useToast();
  const [mode, setMode] = useState(null);
  const editing = /\/searches\/(new|[^/]+\/edit)$/.test(location.pathname);
  useEffect(() => {
    const help = () => setMode(install.ios ? 'ios' : install.canPrompt ? 'install' : null);
    window.addEventListener('scout-install-help', help);
    return () => window.removeEventListener('scout-install-help', help);
  }, [install.ios, install.canPrompt]);
  useEffect(() => {
    if (mode || editing || !isPhoneLike()) return;
    let next = null;
    if (install.standalone) {
      if (pushSupport() === 'ready' && Notification.permission === 'default' && !promptDismissed(NOTIFY_DISMISSED)) next = 'notify';
    } else if ((install.canPrompt || install.ios) && !promptDismissed()) next = install.ios ? 'ios' : 'install';
    if (!next) return;
    const timer = setTimeout(() => setMode(next), 3500);
    return () => clearTimeout(timer);
  }, [mode, editing, install.standalone, install.canPrompt, install.ios]);
  if (!mode) return null;
  const close = () => { dismissPrompt(mode === 'notify' ? NOTIFY_DISMISSED : undefined); setMode(null); };

  if (mode === 'notify') return <Dialog className="sheet" title="Turn on notifications" onClose={close}>
    <PhonePreview />
    <p>Get a notification on this phone the moment one of your searches finds something new.</p>
    <TurnOnNotifications onDone={() => setMode(null)} />
    <button type="button" className="button ghost block" onClick={close}>Not now</button>
  </Dialog>;

  if (mode === 'ios') return <Dialog className="sheet" title="Get Scout on your iPhone" onClose={close} actions={<button type="button" className="button primary block" onClick={close}>Got it</button>}>
    <PhonePreview />
    <p>Add Scout to your Home Screen to get a notification for every new find.</p>
    <ol className="install-steps">
      <li><span className="install-step-icon"><Share size={20} /></span><span>Tap <strong>Share</strong> in the browser toolbar.</span></li>
      <li><span className="install-step-icon"><SquarePlus size={20} /></span><span>Choose <strong>Add to Home Screen</strong>.</span></li>
      <li><span className="install-step-icon"><BellDot size={20} /></span><span>Open Scout from your Home Screen and turn on notifications.</span></li>
    </ol>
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
