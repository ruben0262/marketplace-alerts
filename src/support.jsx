import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, KeyRound, Mail, BellRing, Plug } from 'lucide-react';
import { useSession } from './session';
import { api, useAction } from './api';
import { Logo, PageHeader, Field, Submit } from './ui';
import { ThemeControl } from './theme';

export default function Support({ inApp = false }) {
  const { user } = useSession(), action = useAction();
  const requestId = useRef(crypto.randomUUID()), [receipt, setReceipt] = useState(null);
  const submit = event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    action.run(async () => {
      const result = await api('/support', { method: 'POST', body: { ...fields, requestId: requestId.current } });
      setReceipt({ reference: result.reference, email: fields.email });
    });
  };
  const help = [
    !user && { icon: KeyRound, title: 'Can’t sign in?', text: 'Reset your password by email or with your recovery key.', to: '/forgot-password', action: 'Reset password' },
    user && { icon: BellRing, title: 'Not getting alerts?', text: 'Check notifications for this device and your alert settings.', to: '/app/settings#notifications', action: 'Notification settings' },
    user && { icon: Plug, title: 'A marketplace isn’t working?', text: 'Test the connection to see what Scout sees.', to: '/app/connections', action: 'Open Connections' },
    { icon: Mail, title: 'Prefer email?', text: 'Write to us from your own email app.', href: 'mailto:hello@flow-solutions.xyz', action: 'hello@flow-solutions.xyz' },
  ].filter(Boolean);
  const content = <>
    <PageHeader title="Help & support" description="Tell us what’s going on and we’ll get back to you by email." />
    <div className="support-grid">
      <section className="form-card support-form" aria-label="Contact support">{receipt ? <div className="receipt" role="status">
        <CircleCheck size={36} aria-hidden="true" /><h2>Message received.</h2>
        <p>Your reference is <strong>{receipt.reference}</strong>. We’ll reply to {receipt.email}.</p>
        <Link className="button primary" to={user ? '/app' : '/'}>{user ? 'Back to Home' : 'Back to Scout'}</Link>
      </div> : <form onSubmit={submit}>
        <h2>Send us a message</h2>
        <Field label="Your email" name="email" type="email" autoComplete="email" defaultValue={user?.email || ''} maxLength={254} required hint="We’ll reply to this address." />
        <Field label="Subject" name="subject" required minLength={5} maxLength={120} placeholder="What do you need help with?" />
        <Field label="Message" hint="What were you trying to do, and what happened? Please don’t include passwords, bot tokens or API keys."><textarea name="message" rows={6} required minLength={20} maxLength={4000} placeholder="Tell us a little more…" /></Field>
        <div className="form-actions"><Submit busy={action.busy}>Send message</Submit></div>
      </form>}</section>
      <aside className="quick-help" aria-label="Quick help">
        {help.map(item => <div className="quick-help-item" key={item.title}>
          <span className="row-icon" aria-hidden="true"><item.icon size={20} /></span>
          <div><strong>{item.title}</strong><p>{item.text}</p>{item.href ? <a className="text-link" href={item.href}>{item.action}</a> : <Link className="text-link" to={item.to}>{item.action}</Link>}</div>
        </div>)}
        <p className="quick-help-note">Messages go to the FlowSolutions team, who run Scout.</p>
      </aside>
    </div>
  </>;
  return inApp ? content : <div className="public-page"><header className="public-header"><Logo /><ThemeControl /></header><main id="main" tabIndex={-1} className="public-main">{content}</main></div>;
}
