import { Link } from 'react-router-dom';
import { Component, cloneElement, useEffect, useId, useRef, useState } from 'react';
import { Search, CircleCheck, TriangleAlert, CircleDashed, CircleAlert, Package, KeyRound, Download, Copy, Check, LoaderCircle, RefreshCw } from 'lucide-react';
import { useSession } from './session';

export const fade = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: .25 } };

export function Logo({ to }) {
  const session = useSession();
  return <Link to={to ?? (session?.user ? '/app' : '/')} className="logo" aria-label="Scout home"><img className="logo-mark" src="/favicon.svg?v=3" alt="" width="32" height="32" /><span className="logo-word">scout<span className="logo-dot">.</span></span></Link>;
}

const brandNames = { vinted: 'Vinted', ebay: 'eBay', facebook: 'Facebook Marketplace', telegram: 'Telegram' };
export const sourceName = source => brandNames[source] || 'Scout';
export function BrandLogo({ source, decorative = true, className = '' }) {
  return <span className={`brand-logo brand-${source} ${className}`}><img src={`/brands/${source}.svg`} alt={decorative ? '' : brandNames[source]} /></span>;
}

export function Loading({ label = 'Loading' }) {
  return <div className="loading" aria-busy="true"><span className="loading-dots" aria-hidden="true"><i /><i /><i /></span><span className="sr-only">{label}…</span></div>;
}
export const Spinner = Loading;

// Code for a page that can't load usually means Scout was updated while this copy stayed
// open: an installed app can stay open for days, and each release replaces those files.
// Reloading once picks up the new version. Not more than once a minute, so a page that is
// actually offline shows a message instead of reloading forever.
const RELOADED = 'scout-update-reload';
export const isStaleCode = error => /dynamically imported module|module script failed|Unable to preload|Loading (CSS )?chunk|error loading dynamically/i.test(String(error?.message || error));
export function reloadForUpdate() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED) || 0) < 60000) return false;
    sessionStorage.setItem(RELOADED, String(Date.now()));
  } catch { /* Storage may be disabled; reload anyway. */ }
  window.location.reload();
  return true;
}

// Shows a message with a way back where a broken page would otherwise leave a blank screen.
// It clears when `resetKey` (the address) changes, so the rest of the app keeps working.
export class ErrorBoundary extends Component {
  state = { error: null, reloading: false };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { if (isStaleCode(error) && reloadForUpdate()) this.setState({ reloading: true }); }
  componentDidUpdate(previous) { if (this.state.error && previous.resetKey !== this.props.resetKey) this.setState({ error: null, reloading: false }); }
  render() {
    const { error, reloading } = this.state;
    if (!error) return this.props.children;
    if (reloading) return <Loading label="Updating Scout" />;
    const offline = isStaleCode(error);
    return <div className={this.props.inline ? 'empty' : 'standalone-message'} role="alert">
      <h1>{offline ? 'Scout couldn’t load this page' : 'Something went wrong'}</h1>
      <p>{offline ? 'Check your connection, then reload.' : 'Reload to try again. Your searches and finds are safe.'}</p>
      <button type="button" className="button primary" onClick={() => window.location.reload()}><RefreshCw size={18} aria-hidden="true" /> Reload</button>
    </div>;
  }
}

export function LoadError({ message, retry }) {
  return <div className="load-error" role="alert"><CircleAlert size={22} aria-hidden="true" /><p>{message || 'This didn’t load.'}</p>{retry && <button type="button" className="button secondary small" onClick={retry}><RefreshCw size={16} /> Try again</button>}</div>;
}

export function Field({ label, hint, children, className = '', ...props }) {
  const id = useId(), accessibility = { id, 'aria-describedby': hint ? `${id}-hint` : undefined };
  return <div className={`field ${className}`}><label htmlFor={id}>{label}</label>{children ? cloneElement(children, accessibility) : <input {...accessibility} {...props} />}{hint && <small id={`${id}-hint`}>{hint}</small>}</div>;
}

export function Submit({ busy, children, className = 'primary', ...props }) {
  return <button className={`button ${className}`} disabled={busy} {...props}>{busy && <LoaderCircle size={18} className="spin" aria-hidden="true" />}{children}</button>;
}

// An on/off setting. The label names it; the description explains it.
export function Switch({ label, description, checked, onChange, disabled, icon: Icon, className = '' }) {
  const id = useId();
  return <label className={`switch-row ${disabled ? 'is-disabled' : ''} ${className}`} htmlFor={id}>
    {Icon && <span className="row-icon" aria-hidden="true"><Icon size={20} /></span>}
    <span className="row-text"><strong id={`${id}-label`}>{label}</strong>{description && <small id={`${id}-description`}>{description}</small>}</span>
    <input id={id} type="checkbox" role="switch" className="switch" checked={!!checked} disabled={disabled} onChange={event => onChange(event.target.checked)} aria-labelledby={`${id}-label`} aria-describedby={description ? `${id}-description` : undefined} />
  </label>;
}

const statusIcons = { good: CircleCheck, warn: TriangleAlert, bad: CircleAlert, off: CircleDashed };
export function Status({ tone = 'off', children, className = '' }) {
  const Icon = statusIcons[tone];
  return <span className={`status status-${tone} ${className}`}><Icon size={16} aria-hidden="true" />{children}</span>;
}

export function Note({ tone = 'info', children, icon: Icon }) {
  return <div className={`note note-${tone}`}>{Icon && <Icon size={18} aria-hidden="true" />}<div>{children}</div></div>;
}

export function PageHeader({ title, description, children, before }) {
  return <header className="page-header">{before}<div className="page-title"><h1>{title}</h1>{description && <p>{description}</p>}</div>{children && <div className="page-actions">{children}</div>}</header>;
}
export const PageHead = PageHeader;

export function SectionHeader({ title, to, action, id }) {
  return <div className="section-header"><h2 id={id}>{title}</h2>{to && <Link className="text-link" to={to}>{action}</Link>}</div>;
}

export function EmptyState({ icon: Icon = Search, title, text, action, to, art, children }) {
  return <div className="empty">{art || <span className="empty-icon" aria-hidden="true"><Icon size={26} /></span>}<h2>{title}</h2>{text && <p>{text}</p>}{to && <Link className="button primary" to={to}>{action}</Link>}{children}</div>;
}
export const Empty = EmptyState;

export function Segmented({ label, options, value, onChange }) {
  return <div className="segmented" role="group" aria-label={label}>{options.map(([optionValue, optionLabel]) => <button key={optionValue} type="button" aria-pressed={value === optionValue} onClick={() => onChange(optionValue)}>{optionLabel}</button>)}</div>;
}

export function Avatar({ name, size = 'md' }) {
  return <span className={`avatar avatar-${size}`} aria-hidden="true">{(name || '?').trim().charAt(0).toUpperCase()}</span>;
}

// A native modal: focus stays inside, Escape and the backdrop close it.
export function Dialog({ title, children, actions, onClose, className = '' }) {
  const ref = useRef(null), id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className={`dialog ${className}`} aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-inner">
      <div className="dialog-body"><h2 id={`${id}-title`}>{title}</h2>{children}</div>
      {actions && <div className="dialog-actions">{actions}</div>}
    </div>
  </dialog>;
}

export function ConfirmDialog({ title, text, confirm, cancel = 'Cancel', onConfirm, onClose, busy }) {
  return <Dialog title={title} onClose={onClose} actions={<>
    <button type="button" className="button secondary" onClick={onClose}>{cancel}</button>
    <Submit type="button" className="danger" busy={busy} onClick={onConfirm}>{confirm}</Submit>
  </>}><p>{text}</p></Dialog>;
}

export function relative(date) {
  if (!date) return 'Not checked yet';
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  if (minutes < 2880) return 'Yesterday';
  return new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function formatPrice(price, currency) {
  if (price === null || price === undefined || price === '') return null;
  const amount = Number(price);
  if (!Number.isFinite(amount)) return null;
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'GBP', maximumFractionDigits: amount % 1 ? 2 : 0 }).format(amount); }
  catch { return `${currency || ''} ${amount.toLocaleString()}`.trim(); }
}

// Simplified national flags: stripes and crosses, no coats of arms.
const flagParts = {
  IE: ['v', '#169b62', '#fff', '#ff883e'], FR: ['v', '#0055a4', '#fff', '#ef4135'], BE: ['v', '#000', '#fdda24', '#ef3340'],
  IT: ['v', '#009246', '#fff', '#ce2b37'], RO: ['v', '#002b7f', '#fcd116', '#ce1126'],
  NL: ['h', '#ae1c28', '#fff', '#21468b'], LU: ['h', '#ea141d', '#fff', '#51ade5'], DE: ['h', '#000', '#dd0000', '#ffce00'],
  AT: ['h', '#c8102e', '#fff', '#c8102e'], HU: ['h', '#cd2a3e', '#fff', '#436f4d'], LT: ['h', '#fdb913', '#006a44', '#c1272d'],
  SK: ['h', '#fff', '#0b4ea2', '#ee1c25'], SI: ['h', '#fff', '#0b5cad', '#ed1c24'], HR: ['h', '#ff0000', '#fff', '#171796'],
  PL: ['h2', '#fff', '#dc143c'],
  DK: ['nordic', '#c8102e', '#fff'], SE: ['nordic', '#006aa7', '#fecc02'], FI: ['nordic', '#fff', '#002f6c'],
};
export function Flag({ code, className = '' }) {
  const id = useId().replace(/:/g, '');
  const props = { className: `flag ${className}`, viewBox: '0 0 60 40', 'aria-hidden': true, preserveAspectRatio: 'xMidYMid slice' };
  if (code === 'GB') return <svg {...props}><clipPath id={`${id}t`}><path d="M30 20h30v20zv20H0zH0V0zV0h30z" /></clipPath><rect width="60" height="40" fill="#012169" /><path d="M0 0l60 40M60 0L0 40" stroke="#fff" strokeWidth="8" /><path d="M0 0l60 40M60 0L0 40" clipPath={`url(#${id}t)`} stroke="#c8102e" strokeWidth="4" /><path d="M30 0v40M0 20h60" stroke="#fff" strokeWidth="12" /><path d="M30 0v40M0 20h60" stroke="#c8102e" strokeWidth="7" /></svg>;
  if (code === 'ES') return <svg {...props}><rect width="60" height="40" fill="#aa151b" /><rect y="10" width="60" height="20" fill="#f1bf00" /></svg>;
  if (code === 'PT') return <svg {...props}><rect width="60" height="40" fill="#da291c" /><rect width="24" height="40" fill="#046a38" /><circle cx="24" cy="20" r="7" fill="#ffe900" /></svg>;
  if (code === 'CZ') return <svg {...props}><rect width="60" height="20" fill="#fff" /><rect y="20" width="60" height="20" fill="#d7141a" /><path d="M0 0l30 20L0 40z" fill="#11457e" /></svg>;
  if (code === 'GR') return <svg {...props}>{Array.from({ length: 9 }, (_, index) => <rect key={index} y={index * 40 / 9} width="60" height={40 / 9 + .1} fill={index % 2 ? '#fff' : '#0d5eaf'} />)}<rect width="22.2" height="22.2" fill="#0d5eaf" /><path d="M11.1 0v22.2M0 11.1h22.2" stroke="#fff" strokeWidth="4.4" /></svg>;
  const [kind, ...colors] = flagParts[code] || ['h2', '#ccc', '#ccc'];
  return <svg {...props}>
    {kind === 'v' && colors.map((color, index) => <rect key={index} x={index * 20} width="20.2" height="40" fill={color} />)}
    {kind === 'h' && colors.map((color, index) => <rect key={index} y={index * 40 / 3} width="60" height={40 / 3 + .2} fill={color} />)}
    {kind === 'h2' && colors.map((color, index) => <rect key={index} y={index * 20} width="60" height="20" fill={color} />)}
    {kind === 'nordic' && <><rect width="60" height="40" fill={colors[0]} /><path d="M21 0v40M0 20h60" stroke={colors[1]} strokeWidth="8" /></>}
  </svg>;
}

export function MatchCard({ item }) {
  const [failedImage, setFailedImage] = useState(null);
  const price = formatPrice(item.price, item.currency) || 'Price unavailable';
  const safe = /^https:\/\//.test(item.url), photo = /^https:\/\//.test(item.image || '') && failedImage !== item.image;
  const fresh = item.foundAt && Date.now() - new Date(item.foundAt).getTime() < 3600000;
  return <article className="find">
    <a href={safe ? item.url : undefined} target="_blank" rel="noopener noreferrer">
      <div className="find-media">
        {photo ? <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedImage(item.image)} /> : <span className="find-placeholder"><Package size={34} strokeWidth={1.25} role="img" aria-label="Product photo unavailable" /></span>}
        <span className="find-source"><BrandLogo source={item.source} decorative={false} /></span>
        {fresh && <span className="find-new">New</span>}
      </div>
      <div className="find-body">
        <strong className="find-price">{price}</strong>
        <h3>{item.title}</h3>
        <p className="find-meta"><span>{relative(item.foundAt)}</span>{item.attributes?.Size && <span>Size {item.attributes.Size}</span>}{item.attributes?.Location && <span>{item.attributes.Location}</span>}</p>
        {item.searchName && <p className="find-search">{item.searchName}</p>}
      </div>
    </a>
  </article>;
}

export function RecoveryKey({ value, onDone }) {
  const [copied, setCopied] = useState(false);
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`Scout recovery key\n${value}\n`], { type: 'text/plain' }));
    link.download = 'scout-recovery-key.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const copy = async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* Clipboard may be unavailable; the key stays selectable. */ } };
  return <div className="recovery">
    <span className="recovery-icon" aria-hidden="true"><KeyRound size={26} /></span>
    <h2>Keep a way back in.</h2>
    <p>This recovery key lets you reset your password if you forget it. Save it somewhere private. You’ll only see it once.</p>
    <div className="recovery-key"><code data-testid="recovery-key">{value}</code><button type="button" className="icon-button" aria-label={copied ? 'Copied' : 'Copy recovery key'} onClick={copy}>{copied ? <Check size={18} /> : <Copy size={18} />}</button></div>
    <div className="recovery-actions"><button type="button" className="button secondary" onClick={download}><Download size={18} /> Download recovery key</button><button type="button" className="button primary" onClick={onDone}>I’ve saved it. Continue</button></div>
  </div>;
}
