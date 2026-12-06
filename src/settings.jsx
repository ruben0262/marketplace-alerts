import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ChevronDown, LoaderCircle, PlugZap, MailCheck, SlidersHorizontal, KeyRound } from 'lucide-react';
import { useSession } from './session';
import { api, useAction } from './api';
import { BrandLogo, PageHeader, Field, Submit, Switch, Status, Flag, RecoveryKey, relative } from './ui';
import { countries, regionGroups, ebaySites, ebaySiteCodes, facebookPlaces, facebookPlaceIds } from '../shared/markets.js';
import TelegramSettings, { TelegramRecovery } from './telegram';
import { DeviceNotifications } from './notifications';
import { ThemePicker } from './theme';

function SettingsSection({ id, title, description, children }) {
  return <section className="settings-section" id={id} aria-labelledby={`${id}-title`}>
    <div className="settings-section-head"><h2 id={`${id}-title`}>{title}</h2>{description && <p>{description}</p>}</div>
    <div className="settings-section-body">{children}</div>
  </section>;
}

function EmailAccount() {
  const { user, setUser, refresh } = useSession(), action = useAction();
  const [editing, setEditing] = useState(false);
  return <div className="setting-row-block">
    <div className="setting-row">
      <span className="row-icon" aria-hidden="true"><MailCheck size={20} /></span>
      <div className="row-text"><strong>Email</strong><small>{user.email || 'No email address added'}</small></div>
      {user.email && <Status tone={user.emailVerified ? 'good' : 'warn'}>{user.emailVerified ? 'Verified' : 'Not verified'}</Status>}
    </div>
    {!user.emailDeliveryAvailable && <p className="field-note">Email isn’t set up on this server, so verification and email alerts are unavailable. Your recovery key still works.</p>}
    {editing ? <form className="inline-form" onSubmit={e => {
      e.preventDefault(); const body = Object.fromEntries(new FormData(e.currentTarget));
      action.run(async notify => { const result = await api('/email', { method: 'PATCH', body }); if (result.user) setUser(result.user); else await refresh(); setEditing(false); notify(result.message || 'Email address updated.'); });
    }}><Field label="Email address" name="email" type="email" defaultValue={user.email || ''} required maxLength={254} autoComplete="email" /><Field label="Confirm current password" name="currentPassword" type="password" required autoComplete="current-password" /><div className="form-actions"><button type="button" className="button secondary" onClick={() => setEditing(false)}>Cancel</button><Submit busy={action.busy}>Save email address</Submit></div></form>
      : <div className="row-actions"><button type="button" className="button secondary small" onClick={() => setEditing(true)}>{user.email ? 'Change email' : 'Add email'}</button>{user.email && !user.emailVerified && <button type="button" className="button secondary small" disabled={action.busy || !user.emailDeliveryAvailable} onClick={() => action.run(async notify => { const result = await api('/email/verification', { method: 'POST' }); notify(result.message); await refresh(); })}>Send verification email</button>}</div>}
  </div>;
}

function PasswordSettings() {
  const { user } = useSession(), action = useAction(), [open, setOpen] = useState(false), [recovery, setRecovery] = useState('');
  const changePassword = e => { e.preventDefault(); const formElement = e.currentTarget; const form = Object.fromEntries(new FormData(formElement)); action.run(async notify => {
    if (form.password !== form.confirmPassword) throw new Error('The two new passwords aren’t the same.');
    const result = await api('/password', { method: 'POST', body: { currentPassword: form.currentPassword, password: form.password } });
    formElement.reset(); setOpen(false);
    // Only accounts that were given a recovery key get a new one.
    if (result.recoveryKey) setRecovery(result.recoveryKey); else notify(result.message);
  }); };
  if (recovery) return <RecoveryKey value={recovery} onDone={() => setRecovery('')} />;
  return <div className="setting-row-block">
    <div className="setting-row">
      <span className="row-icon" aria-hidden="true"><KeyRound size={20} /></span>
      <div className="row-text"><strong>Password</strong><small>Changing it logs you out on your other devices{user.hasRecoveryKey ? ' and gives you a new recovery key' : ''}.</small></div>
      {!open && <button type="button" className="button secondary small" onClick={() => setOpen(true)}>Change password</button>}
    </div>
    {open && <form className="inline-form" onSubmit={changePassword}>
      <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} />
      <div className="field-row"><Field label="New password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} hint="At least 10 characters." /><Field label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} /></div>
      <div className="form-actions"><button type="button" className="button secondary" onClick={() => setOpen(false)}>Cancel</button><Submit busy={action.busy}>Save new password</Submit></div>
    </form>}
  </div>;
}

// Switches that save as soon as they change.
function InstantSwitch({ setting, label, description, icon, success }) {
  const { user, setUser } = useSession(), action = useAction();
  const [value, setValue] = useState(!!user.settings[setting]);
  useEffect(() => { setValue(!!user.settings[setting]); }, [user.settings[setting]]);
  return <Switch icon={icon} label={label} description={description} checked={value} disabled={action.busy} onChange={next => action.run(async notify => {
    setValue(next);
    try { const result = await api('/settings', { method: 'PATCH', body: { settings: { [setting]: next } } }); setUser(result.user); notify(success(next)); }
    catch (error) { setValue(!next); throw error; }
  })} />;
}

export default function Settings() {
  const { user, setUser } = useSession(), preferences = useAction(), location = useLocation();
  const [settings, setSettings] = useState(user.settings), [translationKey, setTranslationKey] = useState('');
  useEffect(() => {
    const frame = requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [location.hash]);
  const set = (key, value) => setSettings(s => ({ ...s, [key]: value }));
  const savePreferences = e => { e.preventDefault(); preferences.run(async notify => {
    const { vintedRegions, ebayRegions, facebookLocations, currency, browserNotifications, notifications, theme, ...general } = settings;
    const result = await api('/settings', { method: 'PATCH', body: { settings: general, ...(translationKey && { credentials: { deeplApiKey: translationKey } }) } });
    setUser(result.user); setTranslationKey(''); notify('Preferences saved. They apply from the next check.');
  }); };
  const sections = [['appearance', 'Appearance'], ['notifications', 'Notifications'], ['preferences', 'Search preferences'], ['account', 'Your account']];
  return <>
    <PageHeader title="Settings" />
    <div className="settings-layout">
      <nav className="settings-nav" aria-label="Settings sections">{sections.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
      <div className="settings-sections">
        <SettingsSection id="appearance" title="Appearance" description="Your theme follows you to every device."><ThemePicker /></SettingsSection>

        <SettingsSection id="notifications" title="Notifications" description="Choose where new finds reach you.">
          <DeviceNotifications />
          <div className="switch-list">
            <InstantSwitch setting="browserNotifications" label="Phone and browser notifications" description="Send new finds to every device where notifications are on." success={on => on ? 'Phone and browser notifications are on.' : 'Phone and browser notifications are off. Alerts still appear in Scout.'} />
            <InstantSwitch setting="notifications" label="Telegram and email alerts" description="Your Alerts page still updates when these are off." success={on => on ? 'Telegram and email alerts are on.' : 'Telegram and email alerts are paused.'} />
          </div>
        </SettingsSection>

        <SettingsSection id="preferences" title="Search preferences" description="How often Scout checks, and how listings are shown.">
          <form onSubmit={savePreferences}>
            <Field label="Check for new listings"><select value={settings.pollInterval} onChange={e => set('pollInterval', Number(e.target.value))}>{[60, 120, 300, 600, 900, 1800, 3600].map(n => <option value={n} key={n}>Every {n / 60} {n === 60 ? 'minute' : 'minutes'}</option>)}{![60, 120, 300, 600, 900, 1800, 3600].includes(settings.pollInterval) && <option value={settings.pollInterval}>Every {settings.pollInterval} seconds</option>}</select></Field>
            <div className="switch-list"><Switch label="Translate listings into English" description="Uses your own DeepL API key. Condition labels are always translated." checked={settings.translation} onChange={value => set('translation', value)} /></div>
            {settings.translation && <Field label="DeepL API key" type="password" autoComplete="new-password" value={translationKey} onChange={e => setTranslationKey(e.target.value)} placeholder={user.configured.deeplApiKey ? 'Saved securely · enter to replace' : 'Your DeepL API key'} />}
            <details className="disclosure">
              <summary><SlidersHorizontal size={18} aria-hidden="true" /> Advanced<ChevronDown className="disclosure-chevron" size={18} aria-hidden="true" /></summary>
              <div className="disclosure-body">
                <p className="field-note">More pages and detail lookups make each check slower and send more requests to the marketplace.</p>
                <div className="field-row"><Field label="Vinted pages per search" type="number" min="1" max="5" value={settings.vintedPages} onChange={e => set('vintedPages', Number(e.target.value))} /><Field label="Vinted results per page" type="number" min="5" max="96" value={settings.vintedPerPage} onChange={e => set('vintedPerPage', Number(e.target.value))} /></div>
                <div className="field-row"><Field label="eBay pages per search" type="number" min="1" max="5" value={settings.ebayPages} onChange={e => set('ebayPages', Number(e.target.value))} /><Field label="eBay results per page" type="number" min="1" max="200" value={settings.ebayPerPage} onChange={e => set('ebayPerPage', Number(e.target.value))} /></div>
                <div className="switch-list"><Switch label="Fetch Vinted item details" checked={settings.vintedDetails} onChange={value => set('vintedDetails', value)} /><Switch label="Fetch eBay item details" checked={settings.ebayDetails} onChange={value => set('ebayDetails', value)} /></div>
                <Field label="Custom user agent (optional)" value={settings.userAgent} maxLength={160} onChange={e => set('userAgent', e.target.value)} />
              </div>
            </details>
            <div className="form-actions"><Submit busy={preferences.busy}>Save preferences</Submit></div>
          </form>
        </SettingsSection>

        <SettingsSection id="account" title="Your account" description={`Signed in as ${user.email || user.username}.`}>
          <EmailAccount />
          <PasswordSettings />
          <TelegramRecovery />
        </SettingsSection>
      </div>
    </div>
  </>;
}

const connectionTone = (status, available) => !available ? 'off' : status?.ok ? 'good' : status?.checkedAt || status?.message ? 'warn' : 'off';

function Coverage({ groups }) {
  return <div className="coverage">{groups.map(group => <div className="coverage-group" key={group.name}>
    <h3>{group.name}<span>{group.count ?? group.codes.length} {group.unit?.(group.count ?? group.codes.length) || (group.codes.length === 1 ? 'country' : 'countries')}</span></h3>
    <ul>{group.codes.map(code => <li key={code}><Flag code={group.flag?.(code) || code} />{group.label(code)}</li>)}</ul>
  </div>)}</div>;
}

// Vinted, eBay and Facebook come with Scout: nothing to set up, only a reachability test.
function Marketplace({ source, available, intro, groups, choose = 'Pick the countries for each search in the search editor.' }) {
  const { user, refresh } = useSession(), action = useAction(), [test, setTest] = useState(null);
  const status = test || user.connections[source], tone = connectionTone(status, available);
  const testConnection = () => action.run(async notify => {
    try { const result = await api(`/connections/${source}/test`, { method: 'POST' }); setTest(result); notify(result.message); }
    finally { await refresh(); }
  });
  return <section className="panel" id={source}>
    <div className={`connection-status connection-${tone}`}>
      <BrandLogo source={source} />
      <div className="connection-status-text">
        <Status tone={tone}>{tone === 'good' ? 'Connected' : tone === 'warn' ? 'Needs attention' : available ? 'Not tested yet' : 'Not available'}</Status>
        <p>{status?.message && available ? status.message.replace(/^Connected\.\s*/, '') : available ? 'Run a test to check Scout can reach it.' : 'This server has no eBay keys yet.'}{available && status?.checkedAt && <span className="muted"> {relative(status.checkedAt).toLowerCase()}</span>}</p>
      </div>
      <button className="button secondary" type="button" disabled={action.busy || !available} onClick={testConnection}>{action.busy ? <LoaderCircle size={17} className="spin" /> : <PlugZap size={17} />} Test connection</button>
    </div>
    <p className="panel-help">{intro} {choose}</p>
    <Coverage groups={groups} />
  </section>;
}

const vintedGroups = regionGroups.map(group => ({ name: group.name, codes: group.countries, label: code => countries[code].name }));
const ebayGroups = [{ name: 'eBay sites', codes: ebaySiteCodes, label: code => ebaySites[code].name.replace('eBay ', '') }];
// Facebook's places, by region like Vinted's countries, counted per country: there are
// too many cities to list here.
const citiesIn = code => facebookPlaceIds.filter(id => facebookPlaces[id].country === code).length;
const facebookGroups = regionGroups.map(group => ({ name: group.name, codes: group.countries, count: group.countries.reduce((total, code) => total + citiesIn(code), 0),
  unit: count => count === 1 ? 'city' : 'cities', label: code => `${countries[code].name} · ${citiesIn(code)}` }));

export function Connections() {
  const { user } = useSession(), [params, setParams] = useSearchParams();
  const active = ['vinted', 'ebay', 'facebook', 'telegram'].includes(params.get('tab')) ? params.get('tab') : 'vinted';
  const verified = (user.telegramBots || []).filter(bot => bot.connection?.ok).length, bots = user.telegramBots?.length || 0;
  const choices = [
    { id: 'vinted', name: 'Vinted', kind: 'Marketplace', tone: connectionTone(user.connections.vinted, true), detail: user.connections.vinted?.ok ? 'Connected' : 'Ready' },
    { id: 'ebay', name: 'eBay', kind: 'Marketplace', tone: connectionTone(user.connections.ebay, user.ebayAvailable), detail: !user.ebayAvailable ? 'Not available' : user.connections.ebay?.ok ? 'Connected' : 'Ready' },
    { id: 'facebook', name: 'Facebook', kind: 'Marketplace', tone: connectionTone(user.connections.facebook, true), detail: user.connections.facebook?.ok ? 'Connected' : 'Ready' },
    { id: 'telegram', name: 'Telegram', kind: 'Alerts', tone: verified ? 'good' : bots ? 'warn' : 'off', detail: bots ? `${bots} ${bots === 1 ? 'chat' : 'chats'}` : 'Not set up' },
  ];
  return <>
    <PageHeader title="Connections" description="Where Scout searches, and where it can send your alerts." />
    <div className="connections">
      <div className="connection-tabs" role="tablist" aria-label="Connections">{choices.map(choice => <button type="button" role="tab" aria-label={choice.name} id={`connection-tab-${choice.id}`} aria-controls={`connection-panel-${choice.id}`} aria-selected={active === choice.id} tabIndex={active === choice.id ? 0 : -1} onKeyDown={event => {
        const index = choices.findIndex(item => item.id === choice.id);
        const next = event.key === 'ArrowRight' ? (index + 1) % choices.length : event.key === 'ArrowLeft' ? (index + choices.length - 1) % choices.length : event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : null;
        if (next !== null) { event.preventDefault(); setParams({ tab: choices[next].id }); document.getElementById(`connection-tab-${choices[next].id}`)?.focus(); }
      }} key={choice.id} className="connection-tab" onClick={() => setParams({ tab: choice.id })}>
        <BrandLogo source={choice.id} />
        <span className="connection-tab-text"><strong>{choice.name}</strong><small><span className={`dot dot-${choice.tone}`} aria-hidden="true" />{choice.detail}</small></span>
      </button>)}</div>
      <div role="tabpanel" id={`connection-panel-${active}`} aria-labelledby={`connection-tab-${active}`} className="connection-panel" key={active}>
        {active === 'vinted' && <Marketplace source="vinted" available intro="Included with Scout, no Vinted account needed." groups={vintedGroups} />}
        {active === 'ebay' && <Marketplace source="ebay" available={!!user.ebayAvailable} intro={user.ebayAvailable ? 'Included with Scout, no eBay account or keys needed.' : 'eBay searches appear here once the server is set up for them.'} groups={ebayGroups} />}
        {active === 'facebook' && <Marketplace source="facebook" available intro="Included with Scout, no Facebook account needed. Scout reads Marketplace’s public search, the one you see when you’re logged out." choose="Facebook searches about 65 km around each place. Pick whole countries or cities for each search in the search editor." groups={facebookGroups} />}
        {active === 'telegram' && <TelegramSettings />}
      </div>
    </div>
  </>;
}
