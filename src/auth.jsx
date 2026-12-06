import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { m } from 'framer-motion';
import { MailCheck, KeyRound } from 'lucide-react';
import { api, useAction } from './api';
import { useSession } from './session';
import { ThemeControl } from './theme';
import { useToast } from './toast';
import { Logo, Field, Submit, RecoveryKey, Loading, fade } from './ui';

// Log in, create an account, reset a password and confirm an email: one page each, with
// one job each. With email set up on the server, a new account is confirmed by a link
// before it can log in, and a forgotten password is reset by a link; accounts from before
// email sign-up can still reset with their recovery key.

function AuthArt() {
  return <aside className="auth-art" aria-hidden="true">
    <div className="auth-collage">
      <img className="auth-photo auth-photo-1" src="/landing/leather-jacket.webp" alt="" />
      <img className="auth-photo auth-photo-2" src="/landing/film-camera.webp" alt="" />
      <img className="auth-photo auth-photo-3" src="/landing/sneakers.webp" alt="" />
      <div className="auth-notice"><img src="/icons/icon-192.png" alt="" width="36" height="36" /><div><span>Scout<small>now</small></span><strong>Pentax K1000 film camera</strong><p>£85 on Vinted for 35mm film camera</p></div></div>
    </div>
    <p className="auth-tagline">Save a search once. Scout tells you the moment something new is listed.</p>
  </aside>;
}

export default function Auth({ mode }) {
  const Page = pages[mode];
  return <div className="auth">
    <AuthArt />
    <main id="main" tabIndex={-1} className="auth-main">
      <div className="auth-top"><Logo /><ThemeControl /></div>
      <m.div {...fade} key={mode} className="auth-card"><Page /></m.div>
      <p className="auth-help"><Link to="/support">Need help? Contact support</Link></p>
    </main>
  </div>;
}

// Where to go once signed in: back to the page that asked for it, inside the app only.
const destination = from => typeof from === 'string' && /^\/app(?:[/?#]|$)/.test(from) ? from : '/app';
const identifierFor = value => value.includes('@') ? { email: value } : { username: value };
const PasswordFields = ({ label = 'Password' }) => <>
  <Field label={label} name="password" type="password" required minLength={10} maxLength={128} autoComplete="new-password" hint="At least 10 characters." />
  <Field label={`Confirm ${label.toLowerCase()}`} name="confirmPassword" type="password" required minLength={10} maxLength={128} autoComplete="new-password" />
</>;
function chosenPassword(form) {
  if (form.get('password') !== form.get('confirmPassword')) throw new Error('The two passwords aren’t the same.');
  return form.get('password');
}

function LogIn() {
  const { user, setUser, loading } = useSession(), location = useLocation(), action = useAction();
  const [email, setEmail] = useState(''), [unconfirmed, setUnconfirmed] = useState('');
  if (loading) return <Loading />;
  if (user) return <Navigate to={destination(location.state?.from)} replace />;
  if (unconfirmed) return <CheckEmail email={unconfirmed} kind="signup" title="Confirm your email first" onBack={() => setUnconfirmed('')} />;
  const submit = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget), identifier = email.trim();
    action.run(async () => {
      try { setUser((await api('/auth/login', { method: 'POST', body: { ...identifierFor(identifier), password: form.get('password') } })).user); }
      catch (error) { if (error.reason !== 'unverified') throw error; setUnconfirmed(identifier); }
    });
  };
  return <>
    <h1>Log in</h1>
    <p className="auth-intro">Welcome back. Your searches are waiting.</p>
    <form onSubmit={submit}>
      <Field label="Email" name="email" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
      <Field label="Password" name="password" type="password" required maxLength={128} autoComplete="current-password" />
      <Link className="forgot-link" to="/forgot-password">Forgot password?</Link>
      <Submit className="primary block" busy={action.busy}>Log in</Submit>
    </form>
    <p className="auth-alt">New to Scout? <Link to="/signup">Create an account</Link></p>
  </>;
}

function SignUp() {
  const { user, setUser, loading } = useSession(), action = useAction();
  const [sentTo, setSentTo] = useState(''), [recovery, setRecovery] = useState('');
  if (recovery) return <RecoveryKey value={recovery} onDone={() => setRecovery('')} />;
  if (loading) return <Loading />;
  if (user) return <Navigate to="/app" replace />;
  if (sentTo) return <CheckEmail email={sentTo} kind="signup" onBack={() => setSentTo('')} />;
  const submit = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    action.run(async () => {
      const address = String(form.get('email')).trim();
      const result = await api('/auth/signup', { method: 'POST', body: { email: address, password: chosenPassword(form) } });
      // A server without email signs in at once and gives a recovery key to keep.
      if (result.user) { setRecovery(result.recoveryKey || ''); setUser(result.user); }
      else setSentTo(address);
    });
  };
  return <>
    <h1>Create your account</h1>
    <p className="auth-intro">Free, and ready in a minute.</p>
    <form onSubmit={submit}>
      <Field label="Email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} />
      <PasswordFields />
      <Submit className="primary block" busy={action.busy}>Create account</Submit>
    </form>
    <p className="auth-alt">Already have an account? <Link to="/login">Log in</Link></p>
    <p className="auth-fine">You don’t need a Vinted, eBay or Facebook account.</p>
  </>;
}

// After signing up or asking for a reset: where the link went, and a new one if it's late.
function CheckEmail({ email, kind, title = 'Check your email', onBack }) {
  const action = useAction();
  const resend = () => action.run(async notify => {
    await api(kind === 'signup' ? '/auth/resend' : '/auth/forgot', { method: 'POST', body: kind === 'signup' ? { email } : identifierFor(email) });
    notify('Sent. The newest link is in your inbox.');
  });
  const heading = useRef(null);
  // The form this replaces had focus; the news goes to its heading, for screen readers too.
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  return <div className="auth-sent">
    <span className="auth-sent-icon" aria-hidden="true"><MailCheck size={26} /></span>
    <h1 ref={heading} tabIndex={-1}>{title}</h1>
    <p className="auth-intro">{kind === 'signup'
      ? <>We sent a link to <strong>{email}</strong>. Open it to finish creating your account.</>
      : <>If <strong>{email}</strong> has a Scout account, a link to choose a new password is on its way. It works for an hour.</>}</p>
    <p className="auth-hint">Nothing there after a minute? Check your spam folder, or send it again.</p>
    <Submit type="button" className="secondary block" busy={action.busy} onClick={resend}>Send a new link</Submit>
    <p className="auth-alt"><button type="button" className="text-link" onClick={onBack}>Use a different email</button></p>
  </div>;
}

function ForgotPassword() {
  const { user, loading } = useSession(), action = useAction();
  const [sentTo, setSentTo] = useState(''), [withKey, setWithKey] = useState(false);
  if (withKey) return <RecoveryKeyReset onBack={() => setWithKey(false)} />;
  if (loading) return <Loading />;
  if (user) return <Navigate to="/app" replace />;
  if (sentTo) return <CheckEmail email={sentTo} kind="reset" onBack={() => setSentTo('')} />;
  const submit = event => {
    event.preventDefault();
    const address = String(new FormData(event.currentTarget).get('email')).trim();
    action.run(async () => { await api('/auth/forgot', { method: 'POST', body: identifierFor(address) }); setSentTo(address); });
  };
  return <>
    <h1>Reset your password</h1>
    <p className="auth-intro">Enter the email you signed up with. We’ll send you a link to choose a new password.</p>
    <form onSubmit={submit}>
      <Field label="Email" name="email" type="text" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} />
      <Submit className="primary block" busy={action.busy}>Send reset link</Submit>
    </form>
    <p className="auth-alt">Remembered it? <Link to="/login">Log in</Link></p>
    <p className="auth-fine"><button type="button" className="text-button" onClick={() => setWithKey(true)}>Have a recovery key? Use it instead</button></p>
  </>;
}

// Accounts made before email sign-up were given a recovery key; it still resets them.
function RecoveryKeyReset({ onBack }) {
  const { setUser } = useSession(), action = useAction();
  const [recovery, setRecovery] = useState(''), [done, setDone] = useState(false);
  if (recovery) return <RecoveryKey value={recovery} onDone={() => setRecovery('')} />;
  if (done) return <Navigate to="/app" replace />;
  const submit = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    action.run(async notify => {
      const result = await api('/auth/reset', { method: 'POST', body: { ...identifierFor(String(form.get('identifier')).trim()), recoveryKey: String(form.get('recoveryKey')).trim(), password: chosenPassword(form) } });
      if (result.recoveryKey) setRecovery(result.recoveryKey);
      else notify('Password changed. You’re logged in.');
      setUser(result.user); setDone(true);
    });
  };
  return <>
    <span className="auth-sent-icon" aria-hidden="true"><KeyRound size={26} /></span>
    <h1>Use your recovery key</h1>
    <p className="auth-intro">Enter the key you saved when you created your account, then choose a new password.</p>
    <form onSubmit={submit}>
      <Field label="Email or username" name="identifier" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} />
      <Field label="Recovery key" name="recoveryKey" required autoComplete="off" spellCheck={false} />
      <PasswordFields label="New password" />
      <Submit className="primary block" busy={action.busy}>Reset password</Submit>
    </form>
    <p className="auth-alt"><button type="button" className="text-link" onClick={onBack}>Send a reset link instead</button></p>
  </>;
}

// The emailed link lands here: /reset-password#<token>. The token stays out of server logs.
function ResetPassword() {
  const { setUser } = useSession(), action = useAction();
  const [resetToken] = useState(() => window.location.hash.slice(1));
  const [recovery, setRecovery] = useState(''), [done, setDone] = useState(false);
  if (recovery) return <RecoveryKey value={recovery} onDone={() => setRecovery('')} />;
  if (done) return <Navigate to="/app" replace />;
  if (!resetToken) return <>
    <h1>This link is incomplete</h1>
    <p className="auth-intro">Open the whole link from your email, or ask for a new one.</p>
    <Link className="button primary block" to="/forgot-password">Ask for a new link</Link>
  </>;
  const submit = event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    action.run(async notify => {
      const result = await api('/auth/reset', { method: 'POST', body: { resetToken, password: chosenPassword(form) } });
      // The link is spent: out of the address bar, the history and any screen being shared.
      window.history.replaceState(null, '', '/reset-password');
      if (result.recoveryKey) setRecovery(result.recoveryKey);
      else notify('Password changed. You’re logged in.');
      setUser(result.user); setDone(true);
    });
  };
  return <>
    <h1>Choose a new password</h1>
    <p className="auth-intro">You’ll be logged in here, and logged out on your other devices.</p>
    <form onSubmit={submit}>
      <PasswordFields label="New password" />
      <Submit className="primary block" busy={action.busy}>Save new password</Submit>
    </form>
    <p className="auth-alt">Link expired? <Link to="/forgot-password">Ask for a new one</Link></p>
  </>;
}

// The confirmation link lands here: /verify-email#<token>. It confirms on arrival and signs in.
function VerifyEmail() {
  const { setUser } = useSession(), toast = useToast();
  const [verifyToken] = useState(() => window.location.hash.slice(1));
  const [state, setState] = useState(verifyToken ? 'checking' : 'failed'), [problem, setProblem] = useState('');
  const requested = useRef(false);
  useEffect(() => {
    // A link works once, and development mode runs effects twice.
    if (!verifyToken || requested.current) return;
    requested.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token: verifyToken } }).then(result => {
      window.history.replaceState(null, '', '/verify-email');
      toast.success('Your email is confirmed.');
      setUser(result.user); setState('done');
    }).catch(error => { setProblem(error.message); setState('failed'); });
  }, [verifyToken]);
  if (state === 'done') return <Navigate to="/app" replace />;
  if (state === 'checking') return <><h1>Confirming your email…</h1><Loading label="Confirming" /></>;
  return <>
    <h1>That link didn’t work</h1>
    <p className="auth-intro">{verifyToken ? problem || 'It may have expired.' : 'Open the whole link from your email.'} Enter your email and we’ll send a new one.</p>
    <ResendForm />
    <p className="auth-alt">Already confirmed? <Link to="/login">Log in</Link></p>
  </>;
}

function ResendForm() {
  const action = useAction(), [sentTo, setSentTo] = useState('');
  if (sentTo) return <p className="auth-hint" role="status">If <strong>{sentTo}</strong> is waiting to be confirmed, a new link is on its way.</p>;
  const submit = event => {
    event.preventDefault();
    const address = String(new FormData(event.currentTarget).get('email')).trim();
    action.run(async () => { await api('/auth/resend', { method: 'POST', body: { email: address } }); setSentTo(address); });
  };
  return <form onSubmit={submit}>
    <Field label="Email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} />
    <Submit className="primary block" busy={action.busy}>Send a new link</Submit>
  </form>;
}

const pages = { login: LogIn, signup: SignUp, 'forgot-password': ForgotPassword, 'reset-password': ResetPassword, 'verify-email': VerifyEmail };
