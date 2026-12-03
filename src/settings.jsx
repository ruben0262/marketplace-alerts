import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, LoaderCircle, PlugZap, MailCheck, SlidersHorizontal, KeyRound } from 'lucide-react';
import { useSession } from './session';
import { api, useAction } from './api';
import { BrandLogo, PageHeader, Field, Submit, Switch, Status, Flag, ConfirmDialog, RecoveryKey, relative } from './ui';
import TelegramSettings, { TelegramRecovery } from './telegram';
import { DeviceNotifications } from './notifications';
import { ThemePicker } from './theme';

const regions = { GB: 'United Kingdom', FR: 'France', DE: 'Germany', HU: 'Hungary', NL: 'Netherlands', IT: 'Italy', ES: 'Spain', PL: 'Poland' };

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
  const action = useAction(), [open, setOpen] = useState(false), [recovery, setRecovery] = useState('');
  const changePassword = e => { e.preventDefault(); const formElement = e.currentTarget; const form = Object.fromEntries(new FormData(formElement)); action.run(async () => {
    if (form.password !== form.confirmPassword) throw new Error('Your new passwords do not match.');
    const result = await api('/password', { method: 'POST', body: { currentPassword: form.currentPassword, password: form.password } });
    formElement.reset(); setOpen(false); setRecovery(result.recoveryKey);
  }); };
  if (recovery) return <RecoveryKey value={recovery} onDone={() => setRecovery('')} />;
  return <div className="setting-row-block">
    <div className="setting-row">
      <span className="row-icon" aria-hidden="true"><KeyRound size={20} /></span>
      <div className="row-text"><strong>Password</strong><small>Changing it signs out your other sessions and gives you a new recovery key.</small></div>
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
    const { vintedRegions, ebayRegions, browserNotifications, notifications, theme, ...general } = settings;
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

function RegionPicker({ values, onChange, allowed = Object.keys(regions) }) {
  return <fieldset className="region-picker"><legend>Countries to search</legend><div>{allowed.map(region => <label key={region}>
    <input type="checkbox" checked={values.includes(region)} onChange={e => onChange(e.target.checked ? [...values, region] : values.filter(v => v !== region))} />
    <Flag code={region} /><span>{regions[region]}</span>
  </label>)}</div></fieldset>;
}

function Credentials({ fields, values, setValues, configured }) {
  return fields.map(([key, label, hint]) => <div className="credential-field" key={key}>
    <Field label={label} hint={hint} type="password" autoComplete="new-password" value={values[key] || ''} onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} placeholder={values[key] === null ? 'Will be removed when you save' : configured[key] ? 'Saved securely · enter to replace' : 'Not configured'} />
    {configured[key] && <button type="button" className="text-button" onClick={() => setValues(v => ({ ...v, [key]: v[key] === null ? '' : null }))}>{values[key] === null ? `Keep saved ${label}` : `Clear ${label}`}</button>}
  </div>);
}

const connectionTone = (status, configured) => !configured ? 'off' : status?.ok ? 'good' : status?.checkedAt || status?.message ? 'warn' : 'off';

function Integration({ source, title, intro, credentials = [], advanced = [], regionKey, allowedRegions }) {
  const { user, setUser, refresh } = useSession(), [values, setValues] = useState({}), [selected, setSelected] = useState(regionKey ? user.settings[regionKey] : []), action = useAction();
  const [test, setTest] = useState(null), [disconnect, setDisconnect] = useState(false);
  const status = test || user.connections[source];
  const allFields = [...credentials, ...advanced];
  const configured = source === 'vinted' || credentials.every(([key]) => user.configured[key]);
  const dirty = Object.values(values).some(v => v === null || v?.trim()) || (regionKey && selected.join() !== user.settings[regionKey].join());
  const tone = connectionTone(status, configured);
  const save = async notify => {
    if (regionKey && !selected.length) throw new Error('Choose at least one country.');
    const updated = Object.fromEntries(Object.entries(values).filter(([, v]) => v === null || v.trim()));
    if (!Object.keys(updated).length && !regionKey) { notify('Your keys are already saved. Test the connection when you’re ready.', 'info'); return; }
    const result = await api('/settings', { method: 'PATCH', body: { ...(Object.keys(updated).length && { credentials: updated }), ...(regionKey && { settings: { [regionKey]: selected } }) } });
    setUser(result.user); setValues({}); setTest(null); notify('Saved. Test the connection to check it works.');
  };
  const testConnection = () => action.run(async notify => {
    if (dirty) throw new Error('Save your changes before testing the connection.');
    try { const result = await api(`/connections/${source}/test`, { method: 'POST' }); setTest(result); notify(result.message); }
    finally { await refresh(); }
  });
  return <section className="panel" id={source}>
    <div className={`connection-status connection-${tone}`}>
      <BrandLogo source={source} />
      <div className="connection-status-text">
        <Status tone={tone}>{tone === 'good' ? 'Connected' : tone === 'warn' ? 'Needs attention' : configured ? 'Not tested yet' : 'Not set up'}</Status>
        <p>{status?.message && (status.ok || tone === 'warn') ? status.message.replace(/^Connected\.\s*/, '') : configured ? 'Run a test to check Scout can reach it.' : intro}{status?.checkedAt && <span className="muted"> {relative(status.checkedAt).toLowerCase()}</span>}</p>
      </div>
      <button className="button secondary" type="button" disabled={action.busy || !configured} onClick={testConnection}>{action.busy ? <LoaderCircle size={17} className="spin" /> : <PlugZap size={17} />} Test connection</button>
    </div>
    <form onSubmit={e => { e.preventDefault(); action.run(save); }}>
      {credentials.length > 0 && !configured && <p className="panel-help">Create production keys in the <a href="https://developer.ebay.com/my/keys" target="_blank" rel="noopener noreferrer">eBay Developers Program <ArrowUpRight size={14} /></a>, with access to the Browse API, then paste them here.</p>}
      <Credentials fields={credentials} configured={user.configured} values={values} setValues={setValues} />
      {regionKey && <RegionPicker values={selected} onChange={setSelected} allowed={allowedRegions} />}
      {advanced.length > 0 && <details className="disclosure">
        <summary><SlidersHorizontal size={18} aria-hidden="true" /> Advanced settings<ChevronDown className="disclosure-chevron" size={18} aria-hidden="true" /></summary>
        <div className="disclosure-body"><Credentials fields={advanced} configured={user.configured} values={values} setValues={setValues} /></div>
      </details>}
      <div className="form-actions">
        {source !== 'vinted' && credentials.some(([key]) => user.configured[key]) && <button type="button" className="button ghost danger push-left" onClick={() => setDisconnect(true)}>Disconnect</button>}
        <Submit busy={action.busy} disabled={action.busy || !dirty}>Save changes</Submit>
      </div>
    </form>
    {disconnect && <ConfirmDialog title={`Disconnect ${title}?`} text={`Your saved ${title} keys will be removed. Searches stop checking ${title} until you add keys again.`} confirm={`Disconnect ${title}`} busy={action.busy} onClose={() => setDisconnect(false)} onConfirm={() => action.run(async notify => {
      const result = await api('/settings', { method: 'PATCH', body: { credentials: Object.fromEntries(allFields.map(([k]) => [k, null])) } });
      setUser(result.user); setValues({}); setTest(null); setDisconnect(false); notify(`${title} disconnected.`);
    })} />}
  </section>;
}

export function Connections() {
  const { user } = useSession(), [params, setParams] = useSearchParams();
  const active = ['vinted', 'ebay', 'telegram'].includes(params.get('tab')) ? params.get('tab') : 'vinted';
  const ebayKeys = user.configured.ebayClientId && user.configured.ebayClientSecret;
  const verified = (user.telegramBots || []).filter(bot => bot.connection?.ok).length, bots = user.telegramBots?.length || 0;
  const choices = [
    { id: 'vinted', name: 'Vinted', kind: 'Marketplace', tone: connectionTone(user.connections.vinted, true), detail: user.connections.vinted?.ok ? 'Connected' : 'Ready' },
    { id: 'ebay', name: 'eBay', kind: 'Marketplace', tone: connectionTone(user.connections.ebay, ebayKeys), detail: !ebayKeys ? 'Not set up' : user.connections.ebay?.ok ? 'Connected' : 'Keys saved' },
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
        {active === 'vinted' && <Integration source="vinted" title="Vinted" intro="Included with Scout. No account needed." regionKey="vintedRegions" advanced={[['vintedProxy', 'Vinted proxy (optional)', 'Only if Vinted blocks your server: http://user:password@host:port']]} />}
        {active === 'ebay' && <Integration source="ebay" title="eBay" intro="Add your own eBay production keys to search eBay." regionKey="ebayRegions" allowedRegions={['GB', 'DE', 'FR', 'IT', 'ES', 'NL']} credentials={[['ebayClientId', 'Production App ID (Client ID)'], ['ebayClientSecret', 'Production Cert ID (Client secret)']]} advanced={[['ebayProxy', 'eBay proxy (optional)', 'Only if eBay blocks your server.']]} />}
        {active === 'telegram' && <TelegramSettings />}
      </div>
    </div>
  </>;
}
