import { lazy, Suspense, useState } from 'react';
import { Routes, Route, Navigate, NavLink, Link, useLocation, useSearchParams } from 'react-router-dom';
import { m } from 'framer-motion';
import { House, Search, Plus, ShoppingBag, Bell, Plug, Check, BellRing, ChevronRight, Download, ArrowRight } from 'lucide-react';
import { useSession, displayName } from './session';
import { api, useResource, useAction } from './api';
import { BrandLogo, Logo, Loading, LoadError, PageHeader, SectionHeader, EmptyState, MatchCard, Segmented, Status, relative, fade } from './ui';
import { Searches, SearchEditor, searchHealth } from './searches';
import Alerts, { NotificationsProvider, useNotifications, openInstallHelp } from './notifications';
import { InstallSheet } from './install';
import { useInstall } from './pwa';
import { usePushDevice } from './push';
import AccountMenu from './account-menu';

const Support = lazy(() => import('./support'));
const Settings = lazy(() => import('./settings'));
const Connections = lazy(() => import('./settings').then(module => ({ default: module.Connections })));

const navigation = [
  { to: '/app', label: 'Home', icon: House, end: true },
  { to: '/app/searches', label: 'Searches', icon: Search },
  { to: '/app/matches', label: 'Finds', icon: ShoppingBag },
  { to: '/app/notifications', label: 'Alerts', icon: Bell, unread: true },
  { to: '/app/connections', label: 'Connections', icon: Plug },
];
const tabs = [navigation[0], navigation[1], { to: '/app/searches/new', label: 'New', name: 'New search', icon: Plus, create: true }, navigation[2], navigation[4]];
const count = value => value > 99 ? '99+' : value;

export default function AppPages() {
  return <NotificationsProvider><Workspace /></NotificationsProvider>;
}

function InstallLink() {
  const install = useInstall();
  if (!install.canPrompt || install.standalone) return null;
  return <button type="button" className="side-install" onClick={() => install.prompt()}><Download size={18} /> Install the Scout app</button>;
}

function Workspace() {
  const location = useLocation(), notifications = useNotifications();
  const unread = notifications.data?.unreadCount || 0;
  const editing = /^\/app\/searches\/(new|[^/]+\/edit)$/.test(location.pathname);
  return <div className={`shell ${editing ? 'is-editing' : ''}`}>
    <aside className="sidebar">
      <Logo />
      <nav aria-label="App navigation" className="side-nav">
        {navigation.map(item => <NavLink key={item.to} to={item.to} end={item.end}>
          <item.icon size={20} aria-hidden="true" /><span>{item.label}</span>
          {item.unread && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{count(unread)}</span>}
        </NavLink>)}
      </nav>
      <div className="sidebar-foot"><InstallLink /><AccountMenu placement="up" /></div>
    </aside>
    <header className="topbar">
      <Logo />
      <div className="topbar-actions">
        <NavLink to="/app/notifications" className="icon-button bell" aria-label={unread ? `Alerts, ${unread} unread` : 'Alerts'}><Bell size={22} aria-hidden="true" />{unread > 0 && <span className="count" aria-hidden="true">{count(unread)}</span>}</NavLink>
        <AccountMenu placement="down" />
      </div>
    </header>
    <main id="main" tabIndex={-1} className="main"><m.div key={location.pathname} {...fade}><Suspense fallback={<Loading />}><Routes>
      <Route index element={<Home />} />
      <Route path="searches" element={<Searches />} />
      <Route path="searches/new" element={<SearchEditor />} />
      <Route path="searches/:id/edit" element={<SearchEditor />} />
      <Route path="matches" element={<Finds />} />
      <Route path="connections" element={<Connections />} />
      <Route path="notifications" element={<Alerts />} />
      <Route path="support" element={<Support inApp />} />
      <Route path="settings" element={['#vinted', '#ebay', '#telegram'].includes(location.hash) ? <Navigate replace to={`/app/connections?tab=${location.hash.slice(1)}`} /> : <Settings />} />
      <Route path="*" element={<EmptyState title="This page doesn’t exist" text="It may have moved. Your searches and finds are safe." action="Go to Home" to="/app" />} />
    </Routes></Suspense></m.div></main>
    <nav aria-label="App navigation" className="tabbar">
      {tabs.map(item => <NavLink key={item.to} to={item.to} end={item.end || item.create} className={item.create ? 'tab-create' : ''} aria-label={item.name}>
        <span className="tab-icon"><item.icon size={item.create ? 24 : 22} aria-hidden="true" /></span><span className="tab-label">{item.label}</span>
      </NavLink>)}
    </nav>
    <InstallSheet />
  </div>;
}

const greeting = () => { const hour = new Date().getHours(); return hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 'es'}`;

function RadarCard({ data, searches }) {
  const lastCheck = searches.map(search => search.lastRunAt).filter(Boolean).sort().at(-1);
  const issues = searches.filter(search => search.active && searchHealth(search).tone === 'warn').length;
  const state = !data.totalSearches ? 'idle' : data.activeSearches ? 'live' : 'paused';
  const title = state === 'live' ? `Watching ${plural(data.activeSearches, 'search')}` : state === 'paused' ? 'All searches are paused' : 'Nothing on the radar yet';
  const detail = state === 'live' ? issues ? `${issues === 1 ? 'One search needs' : `${issues} searches need`} attention.` : lastCheck ? `Last check ${relative(lastCheck).toLowerCase()}.` : 'The first check is starting.'
    : state === 'paused' ? 'Resume a search to start checking again.' : 'Create a search and Scout checks for new listings every few minutes.';
  return <section className={`radar-card is-${state}`} aria-labelledby="radar-title">
    <div className="radar" aria-hidden="true"><span className="radar-sweep" /><i /><i /><i /></div>
    <div className="radar-copy">
      <p className="radar-state"><span className="live-dot" />{state === 'live' ? 'Live' : state === 'paused' ? 'Paused' : 'Not started'}</p>
      <h2 id="radar-title">{title}</h2>
      <p>{detail}</p>
    </div>
    <dl className="radar-stats">
      <div><dt>Finds</dt><dd>{data.totalMatches.toLocaleString()}</dd></div>
      <div><dt>Alerts sent</dt><dd>{data.delivered.toLocaleString()}</dd></div>
      <div><dt>Searches</dt><dd>{data.activeSearches}<small>/{data.totalSearches}</small></dd></div>
    </dl>
  </section>;
}

function Setup({ hasSearch, user }) {
  const device = usePushDevice();
  const telegram = (user.telegramBots || []).some(bot => bot.connection?.ok);
  const hasDestination = telegram || device.devices > 0 || device.subscribed;
  if (device.loading || (hasSearch && hasDestination)) return null;
  const done = [hasSearch, hasDestination].filter(Boolean).length;
  const alertsAction = device.support === 'install'
    ? <button type="button" className="button secondary small" onClick={openInstallHelp}>Show me how</button>
    : device.support === 'ready' && device.permission !== 'denied'
      ? <Link className="button secondary small" to="/app/settings#notifications">Turn on</Link>
      : <Link className="button secondary small" to="/app/connections?tab=telegram">Use Telegram</Link>;
  return <section className="setup" aria-labelledby="setup-title">
    <div className="setup-head">
      <div><h2 id="setup-title">Finish setting up</h2><p>{done} of 2 done</p></div>
      <div className="progress" aria-hidden="true"><i style={{ width: `${done * 50}%` }} /></div>
    </div>
    <ol className="setup-steps">
      <li className={hasSearch ? 'is-done' : ''}><span className="step-mark" aria-hidden="true">{hasSearch ? <Check size={16} /> : <Search size={18} />}</span><div><strong>Create your first search</strong><p>Tell Scout what you’re looking for and your budget.</p></div>{!hasSearch && <Link className="button primary small" to="/app/searches/new">Create</Link>}</li>
      <li className={hasDestination ? 'is-done' : ''}><span className="step-mark" aria-hidden="true">{hasDestination ? <Check size={16} /> : <BellRing size={18} />}</span><div><strong>Get alerts on your phone</strong><p>{device.support === 'install' ? 'Add Scout to your Home Screen, then turn on notifications.' : 'Turn on notifications, or send finds to a Telegram chat.'}</p></div>{!hasDestination && alertsAction}</li>
    </ol>
  </section>;
}

const ideas = [
  { image: 'leather-jacket', query: 'leather jacket', max: 60, label: 'Leather jacket' },
  { image: 'film-camera', query: '35mm film camera', max: 100, label: '35mm film camera' },
  { image: 'sneakers', query: 'running trainers', max: 80, label: 'Running trainers' },
];
function Ideas() {
  return <section aria-labelledby="ideas-title">
    <SectionHeader id="ideas-title" title="Start with an idea" />
    <div className="ideas">{ideas.map(idea => <Link key={idea.image} className="idea" to={`/app/searches/new?query=${encodeURIComponent(idea.query)}&max=${idea.max}`}>
      <img src={`/landing/${idea.image}.webp`} alt="" loading="lazy" />
      <span className="idea-text"><strong>{idea.label}</strong><small>Up to {idea.max}</small></span>
      <span className="idea-go" aria-hidden="true"><ArrowRight size={18} /></span>
    </Link>)}</div>
  </section>;
}

function SearchRow({ search }) {
  const health = searchHealth(search);
  return <Link className="search-row" to={`/app/searches/${search._id}/edit`}>
    <span className="search-row-sources">{search.sources.map(source => <BrandLogo key={source} source={source} />)}</span>
    <span className="search-row-text"><strong>{search.name}</strong><small>{search.query}</small></span>
    <Status tone={health.tone}>{health.short}</Status>
    <ChevronRight className="search-row-chevron" size={18} aria-hidden="true" />
  </Link>;
}

function Home() {
  const { user } = useSession();
  const dashboard = useResource('/dashboard', 15000), saved = useResource('/searches', 30000);
  const data = dashboard.data, searches = saved.data?.searches || [];
  return <div className="home">
    <PageHeader title={`${greeting()}, ${displayName(user)}`}><Link className="button primary hide-mobile" to="/app/searches/new"><Plus size={18} /> New search</Link></PageHeader>
    {!data ? dashboard.error ? <LoadError message={dashboard.error} retry={dashboard.refresh} /> : <Loading /> : <>
      <RadarCard data={data} searches={searches} />
      <Setup hasSearch={data.totalSearches > 0} user={user} />
      {data.latest.length ? <section aria-labelledby="latest-title">
        <SectionHeader id="latest-title" title="Latest finds" to="/app/matches" action="See all" />
        <div className="finds-grid">{data.latest.map(item => <MatchCard key={item._id} item={item} />)}</div>
      </section> : data.totalSearches ? <EmptyState icon={Search} title="Scout is looking" text="Matching listings appear here after the first check. It usually takes a few minutes." /> : <Ideas />}
      {searches.length > 0 && <section aria-labelledby="your-searches-title">
        <SectionHeader id="your-searches-title" title="Your searches" to="/app/searches" action="Manage" />
        <div className="search-rows">{searches.slice(0, 4).map(search => <SearchRow key={search._id} search={search} />)}</div>
      </section>}
    </>}
  </div>;
}

function Finds() {
  const [params, setParams] = useSearchParams();
  const source = params.get('source') || '', search = params.get('search') || '';
  const saved = useResource('/searches');
  const update = (key, value) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); setParams(next, { replace: true }); };
  return <>
    <PageHeader title="Finds" description="Every listing that matched your searches, newest first." />
    <div className="toolbar">
      <Segmented label="Filter by marketplace" options={[['', 'All'], ['vinted', 'Vinted'], ['ebay', 'eBay']]} value={source} onChange={value => update('source', value)} />
      <select className="select" aria-label="Filter by search" value={search} onChange={event => update('search', event.target.value)}><option value="">All searches</option>{saved.data?.searches.map(s => <option key={s._id} value={s._id}>{s.name}</option>)}</select>
    </div>
    <FindsFeed key={`${source}:${search}`} source={source} search={search} />
  </>;
}

function FindsFeed({ source, search }) {
  const query = new URLSearchParams({ ...(source && { source }), ...(search && { search }) });
  const { data, error, loading, refresh } = useResource(`/matches?${query}`, 15000), action = useAction();
  const [older, setOlder] = useState([]), [cursor, setCursor] = useState(undefined);
  const rows = [...new Map([...(data?.matches || []), ...older].map(row => [row._id, row])).values()];
  const next = cursor === undefined ? data?.nextCursor : cursor;
  if (loading) return <Loading />;
  if (error && !data) return <LoadError message={error} retry={refresh} />;
  if (!rows.length) return <EmptyState icon={ShoppingBag} title={source || search ? 'Nothing here yet' : 'No finds yet'} text={source || search ? 'Try another marketplace or search.' : 'Listings that match your searches appear here after a check. Broader words or a higher budget find more.'} action="View your searches" to="/app/searches" />;
  return <>
    <div className="finds-grid">{rows.map(item => <MatchCard key={item._id} item={item} />)}</div>
    {next && <button className="button secondary load-more" disabled={action.busy} onClick={() => action.run(async () => { const result = await api(`/matches?${query}&before=${next}`); setOlder(o => [...o, ...result.matches]); setCursor(result.nextCursor); })}>Show more finds</button>}
  </>;
}
