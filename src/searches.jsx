import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Plus, ArrowLeft, Pencil, Trash2, RefreshCw, LockKeyhole, SlidersHorizontal, ChevronDown, Check, Banknote, Clock, Tag, Ban, Bell, Mail, ShoppingBag } from 'lucide-react';
import { api, useResource, useAction } from './api';
import { useSession } from './session';
import { BrandLogo, PageHeader, Loading, LoadError, EmptyState, Field, Submit, Switch, Status, ConfirmDialog, relative, sourceName } from './ui';

const ages = [[1, 'Last hour'], [6, '6 hours'], [24, '24 hours'], [72, '3 days'], [168, '7 days'], [null, 'Any time']];
const ageLabel = hours => hours === null || hours === undefined ? 'Any age' : hours === 1 ? 'Last hour' : hours < 48 ? `Last ${hours} hours` : `Last ${Math.round(hours / 24)} days`;
const budget = (min, max) => min === null && max === null ? null : min === null ? `Up to ${max}` : max === null ? `From ${min}` : `${min} to ${max}`;
const destinationNames = (ids = [], bots = []) => bots.filter(bot => ids.includes(bot.id)).map(bot => bot.name);

// One reading of a search's health, shared by Home and My searches.
export function searchHealth(search) {
  if (!search.active) return { tone: 'off', short: 'Paused' };
  const statuses = Object.values(search.statuses || {});
  if (statuses.some(status => !status.ok)) return { tone: 'warn', short: 'Needs attention' };
  if (!search.lastRunAt) return { tone: 'off', short: 'Starting' };
  return { tone: 'good', short: 'Active' };
}

function AlertRoutes({ search, bots }) {
  const telegram = destinationNames(search.telegramBotIds, bots);
  const routes = [search.inAppNotifications !== false && ['app', 'Scout app'], search.emailAlerts && ['email', 'Email'], ...telegram.map(name => ['telegram', name])].filter(Boolean);
  return <div className="routes"><span className="routes-label">Alerts</span>{routes.length ? <ul>{routes.map(([kind, name], index) => <li key={`${kind}${index}`}>{kind === 'app' ? <Bell size={15} aria-hidden="true" /> : kind === 'email' ? <Mail size={15} aria-hidden="true" /> : <img className="routes-telegram" src="/brands/telegram.svg" alt="Telegram" />}<span>{name}</span></li>)}</ul> : <span className="routes-none">Saved to Finds only</span>}</div>;
}

function SearchCard({ search, bots, busy, act, onDelete }) {
  const statuses = Object.entries(search.statuses || {});
  const facts = [
    budget(search.minPrice, search.maxPrice) && [Banknote, budget(search.minPrice, search.maxPrice)],
    [Clock, ageLabel(search.maxAgeHours)],
    search.requiredBrands.length > 0 && [Tag, search.requiredBrands.join(', ')],
    search.excludedSizes.length > 0 && [Ban, `Not ${search.excludedSizes.join(', ')}`],
  ].filter(Boolean);
  return <article className={`search-card ${search.active ? '' : 'is-paused'}`} aria-label={search.name}>
    <div className="search-card-head">
      <div className="search-card-title"><Link to={`/app/searches/${search._id}/edit`}><h2>{search.name}</h2></Link><p>{search.query}</p></div>
      <div className="state-toggle"><span aria-hidden="true">{search.active ? 'Active' : 'Paused'}</span><button type="button" role="switch" className="switch" aria-checked={search.active} aria-label={`${search.name} active`} disabled={busy} onClick={() => act(`/searches/${search._id}`, 'PATCH', { active: !search.active }, search.active ? `${search.name} is paused.` : `${search.name} is active again.`)} /></div>
    </div>
    <ul className="facts">
      <li className="facts-sources">{search.sources.map(source => <BrandLogo key={source} source={source} decorative={false} />)}</li>
      {facts.map(([Icon, text]) => <li key={text}><Icon size={16} aria-hidden="true" />{text}</li>)}
    </ul>
    <AlertRoutes search={search} bots={bots} />
    <div className="health">
      {!search.lastRunAt && !statuses.length ? <Status tone="off">Waiting for the first check</Status> : statuses.map(([source, status]) => <Status key={source} tone={status.ok ? 'good' : 'warn'}>{statuses.length > 1 && `${sourceName(source)}: `}{status.message}</Status>)}
      {search.lastRunAt && <span className="health-time">Checked {relative(search.lastRunAt).toLowerCase()}</span>}
    </div>
    <div className="search-card-foot">
      <Link className="text-link" to={`/app/matches?search=${search._id}`}><ShoppingBag size={16} aria-hidden="true" /> See finds</Link>
      <div className="search-actions">
        <button className="icon-button" disabled={busy || !search.active} aria-label={`Check ${search.name} now`} title="Check now" onClick={() => act(`/searches/${search._id}/run`, 'POST')}><RefreshCw size={18} /></button>
        <Link className="icon-button" aria-label={`Edit ${search.name}`} title="Edit" to={`/app/searches/${search._id}/edit`}><Pencil size={18} /></Link>
        <button className="icon-button danger" aria-label={`Delete ${search.name}`} title="Delete" onClick={onDelete}><Trash2 size={18} /></button>
      </div>
    </div>
  </article>;
}

export function Searches() {
  const { data, error, loading, refresh } = useResource('/searches', 12000), action = useAction();
  const [deleting, setDeleting] = useState(null);
  const { user } = useSession();
  const act = (path, method, body, message) => action.run(async notify => { const result = await api(path, { method, body }); notify(message || result.message || 'Search updated.'); setDeleting(null); refresh(); });
  if (loading) return <Loading />;
  return <>
    <PageHeader title="My searches" description="Scout checks each active search for new listings.">{data?.searches.length > 0 && <Link className="button primary hide-mobile" to="/app/searches/new"><Plus size={18} /> New search</Link>}</PageHeader>
    {error && !data ? <LoadError message={error} retry={refresh} /> : data?.searches.length ? <div className="search-grid">{data.searches.map(search => <SearchCard key={search._id} search={search} bots={user.telegramBots || []} busy={action.busy} act={act} onDelete={() => setDeleting(search)} />)}</div>
      : <EmptyState title="What’s on your wish list?" text="Tell Scout what you’re looking for. It checks Vinted for you and lets you know when something new appears." action="Create your first search" to="/app/searches/new" />}
    {deleting && <ConfirmDialog title={`Delete “${deleting.name}”?`} text="Scout stops checking this search. Finds it already collected stay in your feed." confirm="Delete search" cancel="Keep search" busy={action.busy} onClose={() => setDeleting(null)} onConfirm={() => act(`/searches/${deleting._id}`, 'DELETE', undefined, 'Search deleted.')} />}
  </>;
}

const blank = { name: '', query: '', sources: ['vinted'], minPrice: null, maxPrice: null, maxAgeHours: 24, requiredBrands: [], excludedSizes: [], includeKeywords: [], excludeKeywords: [], includeAnyGroups: [], ebayCategoryIds: [], vintedCatalogIds: [], active: true, notifyExisting: false, telegramBotIds: [], inAppNotifications: true, emailAlerts: false };
const listFields = [['requiredBrands', 'Only these brands', 'Adidas, Nike', 'Leave empty for any brand.'], ['excludedSizes', 'Skip these sizes', 'XS, S', 'Sizes you don’t want, separated by commas.'], ['includeKeywords', 'Must include these words', 'vintage, jacket', 'Every word or phrase must appear.'], ['excludeKeywords', 'Skip these words', 'kids, replica, damaged', 'Hide listings with any of these.']];
const split = value => value.split(',').map(v => v.trim()).filter(Boolean);
const capitalize = value => value.charAt(0).toUpperCase() + value.slice(1);

function NotificationPreview({ form, user }) {
  const name = form.name.trim() || capitalize(form.query.trim()) || 'your search';
  const title = capitalize(form.query.trim()) || 'A new listing';
  const sources = form.sources.map(sourceName);
  const channels = [form.inAppNotifications && 'Scout app', form.emailAlerts && 'Email', ...destinationNames(form.telegramBotIds, user.telegramBots)].filter(Boolean);
  return <aside className="preview" aria-label="Search summary">
    <div className="phone" aria-hidden="true">
      <span className="phone-time">9:41</span>
      <div className="phone-notice"><img src="/icons/icon-192.png" alt="" width="34" height="34" /><div><span className="phone-app">Scout<small>now</small></span><strong>{title}</strong><span>{form.maxPrice !== null ? `Under ${form.maxPrice}` : 'New'} on {sources[0] || 'Vinted'} for {name}</span></div></div>
    </div>
    <p className="preview-caption">How a new find reaches you</p>
    <dl className="preview-facts">
      <div><dt>Looking on</dt><dd>{sources.join(' and ') || 'Choose a marketplace'}</dd></div>
      <div><dt>Budget</dt><dd>{budget(form.minPrice, form.maxPrice) || 'Any price'}</dd></div>
      <div><dt>Listed</dt><dd>{ageLabel(form.maxAgeHours)}</dd></div>
      <div><dt>Checks</dt><dd>Every {Math.round(user.settings.pollInterval / 60)} min</dd></div>
      <div><dt>Alerts to</dt><dd>{channels.join(', ') || 'Finds only'}</dd></div>
    </dl>
    {!user.settings.notifications && <p className="preview-note">Telegram and email alerts are paused in <Link to="/app/settings#notifications">Settings</Link>.</p>}
  </aside>;
}

export function SearchEditor() {
  const { id } = useParams(), [params] = useSearchParams(), { user } = useSession(), navigate = useNavigate(), action = useAction();
  const [form, setForm] = useState(() => id ? blank : { ...blank, query: params.get('query')?.slice(0, 160) || '', maxPrice: Number(params.get('max')) > 0 ? Number(params.get('max')) : null });
  const [loading, setLoading] = useState(!!id), [loadError, setLoadError] = useState('');
  const [lists, setLists] = useState(Object.fromEntries([...listFields.map(f => f[0]), 'ebayCategoryIds', 'vintedCatalogIds', 'includeAnyGroups'].map(k => [k, ''])));
  useEffect(() => {
    let alive = true;
    if (id) api('/searches').then(({ searches }) => {
      const search = searches.find(s => s._id === id);
      if (!search) throw new Error('This search could not be found.');
      if (!alive) return;
      setForm(Object.fromEntries(Object.keys(blank).map(k => [k, search[k] ?? blank[k]])));
      setLists(Object.fromEntries(Object.keys(lists).map(k => [k, k === 'includeAnyGroups' ? search[k].map(g => g.join(', ')).join('\n') : search[k].join(', ')])));
    }).catch(e => { if (alive) setLoadError(e.message); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);
  const set = (key, value) => setForm(f => ({ ...f, [key]: value }));
  const ebayAvailable = user.configured.ebayClientId && user.configured.ebayClientSecret;
  const bots = user.telegramBots || [];
  const toggle = source => set('sources', form.sources.includes(source) ? form.sources.filter(s => s !== source) : [...form.sources, source]);
  const submit = e => { e.preventDefault(); action.run(async notify => {
    if (!form.sources.length) throw new Error('Choose at least one marketplace.');
    const payload = { ...form, name: form.name.trim() || capitalize(form.query.trim()).slice(0, 80), ...Object.fromEntries(Object.entries(lists).map(([k, v]) => [k, k === 'includeAnyGroups' ? v.split('\n').filter(s => s.trim()).map(split) : split(v)])) };
    await api(id ? `/searches/${id}` : '/searches', { method: id ? 'PUT' : 'POST', body: payload });
    notify(id ? 'Search saved.' : 'Search created. Scout is checking it now.');
    navigate('/app/searches');
  }); };
  if (loading) return <Loading />;
  if (loadError) return <LoadError message={loadError} />;
  const filtersUsed = listFields.filter(([key]) => lists[key].trim()).length + ['includeAnyGroups', 'vintedCatalogIds', 'ebayCategoryIds'].filter(key => lists[key].trim()).length;
  return <>
    <PageHeader title={id ? 'Edit search' : 'New search'} before={<Link className="back-link" to="/app/searches"><ArrowLeft size={18} /> My searches</Link>} />
    <form className="editor" onSubmit={submit}>
      <div className="editor-main">
        <section className="form-card" aria-labelledby="what-title">
          <h2 id="what-title">What are you looking for?</h2>
          <Field className="field-lg" label="Search for" value={form.query} onChange={e => set('query', e.target.value)} required maxLength={160} placeholder="e.g. vintage adidas jacket" hint="Scout looks for these words in new listings." autoFocus={!id && !form.query} />
          <Field label="Search name" value={form.name} onChange={e => set('name', e.target.value)} maxLength={80} placeholder={capitalize(form.query.trim()) || 'My jacket hunt'} hint="Shown in your alerts. Leave empty to use your search words." />
        </section>

        <section className="form-card" aria-labelledby="where-title">
          <h2 id="where-title">Where should Scout look?</h2>
          <div className="market-picker">
            <button type="button" aria-pressed={form.sources.includes('vinted')} onClick={() => toggle('vinted')}><BrandLogo source="vinted" /><span><strong>Vinted</strong><small>Ready to search</small></span><span className="check-mark" aria-hidden="true"><Check size={14} /></span></button>
            <button type="button" aria-pressed={form.sources.includes('ebay')} disabled={!ebayAvailable} onClick={() => toggle('ebay')}><BrandLogo source="ebay" /><span><strong>eBay</strong><small>{ebayAvailable ? 'Your keys are set up' : 'Add your keys first'}</small></span>{ebayAvailable ? <span className="check-mark" aria-hidden="true"><Check size={14} /></span> : <LockKeyhole size={18} aria-hidden="true" />}</button>
          </div>
          {!ebayAvailable && <Link className="text-link small" to="/app/connections?tab=ebay">Set up eBay in Connections</Link>}
        </section>

        <section className="form-card" aria-labelledby="price-title">
          <h2 id="price-title">Price and age</h2>
          <div className="field-row">
            <Field label="Minimum price" type="number" inputMode="decimal" min="0" max="10000000" step="0.01" value={form.minPrice ?? ''} onChange={e => set('minPrice', e.target.value === '' ? null : Number(e.target.value))} placeholder="No minimum" />
            <Field label="Maximum price" type="number" inputMode="decimal" min="0" max="10000000" step="0.01" value={form.maxPrice ?? ''} onChange={e => set('maxPrice', e.target.value === '' ? null : Number(e.target.value))} placeholder="No maximum" />
          </div>
          <p className="field-note">Prices are in each country’s own currency.</p>
          <fieldset className="choice-chips"><legend>Listed within</legend><div>{ages.map(([hours, label]) => <label key={label}><input type="radio" name="age" checked={form.maxAgeHours === hours} onChange={() => set('maxAgeHours', hours)} /><span>{label}</span></label>)}
            {form.maxAgeHours && !ages.some(([hours]) => hours === form.maxAgeHours) && <label><input type="radio" name="age" checked readOnly /><span>{ageLabel(form.maxAgeHours)}</span></label>}</div></fieldset>
          <details className="disclosure">
            <summary><SlidersHorizontal size={18} aria-hidden="true" /> More precise filters{filtersUsed > 0 && <span className="count-soft">{filtersUsed} on</span>}<ChevronDown className="disclosure-chevron" size={18} aria-hidden="true" /></summary>
            <div className="disclosure-body">
              {listFields.map(([key, label, placeholder, hint]) => <Field key={key} label={label} placeholder={placeholder} hint={hint} value={lists[key]} onChange={e => setLists(l => ({ ...l, [key]: e.target.value }))} />)}
              <Field label="Keyword groups" hint="One group per line. A listing must match at least one word from every group."><textarea rows={3} placeholder={'jacket, sweatshirt\nvintage, retro'} value={lists.includeAnyGroups} onChange={e => setLists(l => ({ ...l, includeAnyGroups: e.target.value }))} /></Field>
              <div className="field-row"><Field label="Vinted category IDs" value={lists.vintedCatalogIds} onChange={e => setLists(l => ({ ...l, vintedCatalogIds: e.target.value }))} placeholder="Optional" /><Field label="eBay category IDs" value={lists.ebayCategoryIds} onChange={e => setLists(l => ({ ...l, ebayCategoryIds: e.target.value }))} placeholder="Optional" /></div>
            </div>
          </details>
        </section>

        <section className="form-card" aria-labelledby="alerts-title">
          <h2 id="alerts-title">How should we tell you?</h2>
          <div className="switch-list">
            <Switch icon={Bell} label="In-app notifications" description="Alerts page, plus notifications on your phone and browser." checked={form.inAppNotifications} onChange={value => set('inAppNotifications', value)} />
            <Switch icon={Mail} label="Email alerts" description={!user.emailDeliveryAvailable ? 'Email isn’t set up on this server.' : !user.emailVerified ? 'Verify your email in Settings to use this.' : `Sent to ${user.email}`} checked={form.emailAlerts} disabled={!user.emailVerified || !user.emailDeliveryAvailable} onChange={value => set('emailAlerts', value)} />
          </div>
          <fieldset className="destinations"><legend><img src="/brands/telegram.svg" alt="" /> Telegram chats</legend>
            {bots.length ? <div className="destination-options">{bots.map(bot => <label className="destination-option" key={bot.id}>
              <input type="checkbox" aria-label={bot.name} checked={form.telegramBotIds.includes(bot.id)} onChange={e => set('telegramBotIds', e.target.checked ? [...form.telegramBotIds, bot.id] : form.telegramBotIds.filter(x => x !== bot.id))} />
              <span><strong>{bot.name}</strong><small>{bot.connection?.ok ? 'Verified' : 'Not verified yet'}</small></span>
            </label>)}</div> : <p className="field-note">No chats yet. <Link className="text-link" to="/app/connections?tab=telegram">Add a Telegram chat</Link></p>}
          </fieldset>
          <div className="switch-list">
            <Switch label="Include existing matches in my first alerts" description="Off: the first check fills your feed quietly and alerts start with new listings." checked={form.notifyExisting} onChange={value => set('notifyExisting', value)} />
            {id && <Switch label="Keep this search active" description="Paused searches aren’t checked." checked={form.active} onChange={value => set('active', value)} />}
          </div>
        </section>

        <div className="editor-actions"><Link to="/app/searches" className="button secondary">Cancel</Link><Submit busy={action.busy}>{id ? 'Save search' : 'Start scouting'}</Submit></div>
      </div>
      <NotificationPreview form={form} user={user} />
    </form>
  </>;
}

