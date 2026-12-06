import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Settings, CircleHelp, LogOut, ChevronsUpDown } from 'lucide-react';
import { ThemeControl } from './theme';
import { useSession, displayName } from './session';
import { api, useAction } from './api';
import { Avatar } from './ui';
import { disablePush } from './push';
import { isStandalone } from './pwa';

export default function AccountMenu({ placement = 'up' }) {
  const { user } = useSession(), action = useAction();
  const [open, setOpen] = useState(false), root = useRef(null), trigger = useRef(null), id = useId();
  const name = displayName(user);
  useEffect(() => {
    if (!open) return;
    const outside = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    const escape = event => { if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  // Signing out stops this device's notifications for the account. A fresh page load
  // (clearing the user first raced the app's redirect to /login) leaves nothing of the
  // account in memory. The installed app opens its login page, the browser the home page.
  const logout = () => action.run(async () => {
    await disablePush().catch(() => null);
    await api('/auth/logout', { method: 'POST' });
    window.location.assign(isStandalone() ? '/login' : '/');
  });
  return <div className={`account account-${placement}`} ref={root} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button type="button" className="account-trigger" ref={trigger} aria-label="Account menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <Avatar name={name} /><span className="account-name" title={name}>{name}</span><ChevronsUpDown className="account-chevron" size={16} aria-hidden="true" />
    </button>
    {open && <div id={id} className="account-pop" role="region" aria-label="Account options">
      <div className="account-head"><Avatar name={name} size="lg" /><div><strong>{name}</strong><small>{user.email || user.username}</small></div></div>
      <ThemeControl labeled />
      <Link to="/app/settings" onClick={() => setOpen(false)}><Settings size={19} /> Settings</Link>
      <Link to="/app/support" onClick={() => setOpen(false)}><CircleHelp size={19} /> Help & support</Link>
      <button type="button" className="account-logout" disabled={action.busy} onClick={logout}><LogOut size={19} /> Log out</button>
    </div>}
  </div>;
}
