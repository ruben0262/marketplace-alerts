import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, BellRing, Check, CheckCheck, Laptop, Smartphone, Send, BellOff } from 'lucide-react';
import { useSession } from './session';
import { api, useAction } from './api';
import { BrandLogo, EmptyState, Loading, LoadError, PageHeader, Status, Submit, formatPrice, relative, sourceName } from './ui';
import { enablePush, disablePush, usePushDevice, announcePushChange } from './push';
import { isPhoneLike, registerServiceWorker } from './pwa';

const NotificationsContext = createContext(null);
export const useNotifications = () => useContext(NotificationsContext);

// "£28 on Vinted for Weekend jacket": the same line as a push notification.
const knownSource = source => ['vinted', 'ebay', 'facebook'].includes(source);
export function alertDetail(item) {
  const price = formatPrice(item.price, item.currency);
  return [price && `${price} on ${sourceName(item.source)}`, !price && knownSource(item.source) && sourceName(item.source), item.searchName && `for ${item.searchName}`].filter(Boolean).join(' ') || item.body;
}

// While Scout is open, new alerts also appear as system notifications. Push
// delivers the same alert with the same tag, so a device never shows it twice.
async function showOpenPageNotification(item, isCurrent, onOpen) {
  const options = { body: alertDetail(item), tag: `scout-${item._id}`, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: '/app/notifications' }, ...(/^https:\/\//.test(item.image || '') && { image: item.image }) };
  try {
    const registration = await registerServiceWorker();
    if (!isCurrent()) return true;
    if (registration) { await registration.showNotification(item.title, options); return true; }
  } catch { /* A desktop browser can still support the direct notification API. */ }
  if (!isCurrent() || Notification.permission !== 'granted') return true;
  try {
    const notification = new Notification(item.title, options);
    notification.onclick = () => { onOpen(); notification.close(); };
    return true;
  } catch { return false; }
}

export function NotificationsProvider({ children }) {
  const { user } = useSession(), navigate = useNavigate();
  const [data, setData] = useState(null), [error, setError] = useState('');
  const seen = useRef(null), inFlight = useRef(false), alive = useRef(true);
  const browserEnabled = useRef(user.settings.browserNotifications);
  browserEnabled.current = user.settings.browserNotifications;
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const result = await api('/notifications?limit=30');
      if (alive.current) { setData(result); setError(''); }
    } catch (e) { if (alive.current) setError(e.message); }
    finally { inFlight.current = false; }
  }, []);
  useEffect(() => {
    alive.current = true;
    refresh();
    const poll = () => { if (!document.hidden || user.settings.browserNotifications && 'Notification' in window && Notification.permission === 'granted') refresh(); };
    const timer = setInterval(poll, 15000);
    document.addEventListener('visibilitychange', poll);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', poll); };
  }, [refresh, user.settings.browserNotifications]);
  useEffect(() => {
    if (!data) return;
    const incoming = seen.current ? data.notifications.filter(item => !seen.current.has(item._id) && !item.readAt) : [];
    seen.current = new Set(data.notifications.map(item => item._id));
    if (!user.settings.browserNotifications || !('Notification' in window) || Notification.permission !== 'granted') return;
    for (const item of incoming.slice(0, 3)) showOpenPageNotification(item, () => alive.current && browserEnabled.current, () => { window.focus(); navigate('/app/notifications'); });
  }, [data, user.settings.browserNotifications, navigate]);
  const markRead = async ids => {
    const result = await api('/notifications/read', { method: 'POST', body: ids ? { ids } : { all: true } });
    const now = new Date().toISOString();
    setData(current => current && { ...current, unreadCount: result.unreadCount, notifications: current.notifications.map(item => !ids || ids.includes(item._id) ? { ...item, readAt: item.readAt || now } : item) });
  };
  return <NotificationsContext.Provider value={{ data, error, refresh, markRead }}>{children}</NotificationsContext.Provider>;
}

// Opens the install steps: 'ios', 'android', or whichever suits this device.
export const openInstallHelp = (mode = null) => window.dispatchEvent(new CustomEvent('scout-install-help', { detail: typeof mode === 'string' ? mode : null }));

// "This device": whether new finds can reach the browser or phone in hand.
function useTurnOnPush(device, action) {
  const { user, setUser } = useSession();
  return () => action.run(async notify => {
    const result = await enablePush();
    device.setPermission(result.permission);
    if (result.permission !== 'granted') { notify('Permission was not granted. Your alerts will still appear in Scout.', 'warning'); return; }
    if (result.user) setUser(result.user);
    else if (!user.settings.browserNotifications) setUser((await api('/settings', { method: 'PATCH', body: { settings: { browserNotifications: true } } })).user);
    notify(result.mode === 'push' ? 'Notifications are on for this device.' : 'Notifications will show while Scout is open in this browser.');
    announcePushChange();
  });
}

export function DeviceNotifications() {
  const { user } = useSession(), device = usePushDevice(), action = useAction();
  const phone = isPhoneLike(), turnOn = useTurnOnPush(device, action);
  const turnOff = () => action.run(async notify => { await disablePush(); notify('Notifications are off for this device.'); announcePushChange(); });
  const test = () => action.run(async notify => notify((await api('/push/test', { method: 'POST' })).message));
  const turnOnButton = <Submit type="button" busy={action.busy} onClick={turnOn}><BellRing size={18} /> Turn on notifications</Submit>;

  let tone = 'off', title = 'Off', text = 'Get a notification the moment a new find appears.', actions = turnOnButton;
  if (device.support === 'unsupported') { title = 'Not available in this browser'; text = 'Use Telegram or email to get alerts on this device.'; actions = null; }
  else if (device.support === 'install') { title = 'Add Scout to your Home Screen'; text = 'On iPhone and iPad, notifications work once Scout is on your Home Screen.'; actions = <button type="button" className="button primary" onClick={openInstallHelp}>Show me how</button>; }
  else if (device.loading) { title = 'Checking…'; actions = null; }
  else if (device.permission === 'denied') { tone = 'bad'; title = 'Blocked'; text = 'Notifications are blocked in this browser. Allow them for this site in your browser settings, then reload Scout.'; actions = null; }
  else if (device.subscribed) {
    tone = 'good'; title = 'On';
    text = user.settings.browserNotifications ? 'New finds arrive here, even when Scout is closed.' : 'Paused. Turn on phone and browser notifications below to resume.';
    actions = <><button type="button" className="button secondary" disabled={action.busy} onClick={test}><Send size={17} /> Send a test</button><button type="button" className="button ghost" disabled={action.busy} onClick={turnOff}>Turn off</button></>;
  }
  else if (device.permission === 'granted') { tone = 'warn'; title = 'Only while Scout is open'; text = 'Turn on notifications to get finds when Scout is closed too.'; }

  const others = Math.max(0, device.devices - (device.subscribed ? 1 : 0));
  return <div className="device-card">
    <span className="device-icon" aria-hidden="true">{phone ? <Smartphone size={24} /> : <Laptop size={24} />}</span>
    <div className="device-text">
      <div className="device-title"><strong>This {phone ? 'phone' : 'device'}</strong><Status tone={tone}>{title}</Status></div>
      <p>{text}</p>
      {others > 0 && <p className="device-others">Also on {others} other {others === 1 ? 'device' : 'devices'}.</p>}
    </div>
    {actions && <div className="device-actions">{actions}</div>}
  </div>;
}

export function TurnOnNotifications({ onDone }) {
  const device = usePushDevice(), action = useAction(), turnOn = useTurnOnPush(device, action);
  return <Submit type="button" className="primary block" busy={action.busy} onClick={async () => { await turnOn(); onDone?.(); }}><BellRing size={18} /> Turn on notifications</Submit>;
}

function DeviceBanner() {
  const device = usePushDevice(), action = useAction(), turnOn = useTurnOnPush(device, action);
  if (device.loading || device.subscribed || device.support === 'unsupported' || device.permission === 'denied') return null;
  const install = device.support === 'install';
  return <div className="banner">
    <span className="banner-icon" aria-hidden="true"><BellRing size={20} /></span>
    <p><strong>{install ? 'Get alerts on your iPhone' : 'Don’t miss the next one'}</strong>{install ? 'Add Scout to your Home Screen to get a notification for every new find.' : 'Turn on notifications to hear about new finds even when Scout is closed.'}</p>
    {install ? <button type="button" className="button primary small" onClick={openInstallHelp}>Show me how</button> : <Submit type="button" className="primary small" busy={action.busy} onClick={turnOn}>Turn on</Submit>}
  </div>;
}

const dayLabel = date => {
  const day = new Date(date), today = new Date();
  const difference = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(day.getFullYear(), day.getMonth(), day.getDate())) / 86400000);
  return difference <= 0 ? 'Today' : difference === 1 ? 'Yesterday' : day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};

function AlertRow({ item, busy, onRead }) {
  const [failed, setFailed] = useState(false);
  const url = /^https:\/\//.test(item.url || '') ? item.url : undefined;
  const photo = /^https:\/\//.test(item.image || '') && !failed;
  const known = knownSource(item.source);
  return <article className={`alert-row ${item.readAt ? '' : 'is-unread'}`} aria-label={item.title}>
    <span className="unread-dot" role="img" aria-label={item.readAt ? 'Read' : 'Unread'} />
    <a className="alert-link" href={url} target="_blank" rel="noopener noreferrer" onClick={() => { if (!item.readAt) onRead([item._id]); }}>
      <span className="alert-thumb">{photo ? <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : known ? <BrandLogo source={item.source} /> : <Bell size={20} aria-hidden="true" />}</span>
      <span className="alert-text">
        <strong>{item.title}</strong>
        <span className="alert-detail">{alertDetail(item)}</span>
      </span>
      <time dateTime={item.foundAt}>{relative(item.foundAt)}</time>
    </a>
    {!item.readAt && <button type="button" className="icon-button" disabled={busy} aria-label="Mark as read" title="Mark as read" onClick={() => onRead([item._id])}><Check size={18} /></button>}
  </article>;
}

export default function Alerts() {
  const { data, error, refresh, markRead } = useNotifications(), action = useAction();
  const [older, setOlder] = useState([]), [cursor, setCursor] = useState(undefined);
  const rows = [...new Map([...(data?.notifications || []), ...older].map(item => [item._id, item])).values()];
  const next = cursor === undefined ? data?.nextCursor : cursor;
  const read = ids => action.run(async () => {
    await markRead(ids);
    setOlder(items => items.map(item => !ids || ids.includes(item._id) ? { ...item, readAt: item.readAt || new Date().toISOString() } : item));
  });
  const groups = [];
  for (const item of rows) {
    const label = dayLabel(item.foundAt);
    if (groups.at(-1)?.label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(item);
  }
  return <>
    <PageHeader title="Alerts" description="New finds from your searches, as they arrive.">{!!data?.unreadCount && <button type="button" className="button secondary" disabled={action.busy} onClick={() => read()}><CheckCheck size={18} /> Mark all as read</button>}</PageHeader>
    <DeviceBanner />
    {!data && !error ? <Loading /> : !data && error ? <LoadError message={error} retry={refresh} /> : rows.length ? <div className="alert-groups">
      {groups.map(group => <section key={group.label} className="alert-group" aria-label={group.label}>
        <h2 className="group-label">{group.label}</h2>
        <div className="alert-list">{group.items.map(item => <AlertRow key={item._id} item={item} busy={action.busy} onRead={read} />)}</div>
      </section>)}
      {next && <button className="button secondary load-more" disabled={action.busy} onClick={() => action.run(async () => { const result = await api(`/notifications?limit=30&before=${encodeURIComponent(next)}`); setOlder(items => [...items, ...result.notifications]); setCursor(result.nextCursor); })}>Show older alerts</button>}
    </div> : <EmptyState icon={BellOff} title="You’re all caught up." text="New finds show up here as soon as a search spots them. A new search’s first check fills your feed quietly." action="View your searches" to="/app/searches" />}
    <p className="page-foot"><Link className="text-link" to="/app/settings#notifications">Notification settings</Link></p>
  </>;
}
