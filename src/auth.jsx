import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { m } from 'framer-motion';
import { api, useAction } from './api';
import { useSession } from './session';
import { ThemeControl } from './theme';
import { Logo, Field, Submit, RecoveryKey, fade } from './ui';

function AuthArt() {
  return <aside className="auth-art" aria-hidden="true">
    <div className="auth-collage">
      <img className="auth-photo auth-photo-1" src="/landing/leather-jacket.webp" alt="" />
      <img className="auth-photo auth-photo-2" src="/landing/film-camera.webp" alt="" />
      <img className="auth-photo auth-photo-3" src="/landing/sneakers.webp" alt="" />
      <div className="auth-notice"><img src="/icons/icon-192.png" alt="" width="36" height="36" /><div><span>Scout<small>now</small></span><strong>35mm film camera</strong><p>£85 on Vinted for Camera hunt</p></div></div>
    </div>
    <p className="auth-tagline">Save a search once. Hear about new listings on Vinted and eBay as they appear.</p>
  </aside>;
}

export default function Auth({ mode }) { return <AuthForm key={mode} mode={mode} />; }
function AuthForm({ mode }) {
  const navigate = useNavigate(), { user, setUser, refresh } = useSession();
  const action = useAction();
  const [recovery, setRecovery] = useState(''), [useKey, setUseKey] = useState(false), [verified, setVerified] = useState(false), [sent, setSent] = useState('');
  const [linkToken] = useState(() => ['reset-password', 'verify-email'].includes(mode) ? window.location.hash.slice(1) : '');
  const signup = mode === 'signup', login = mode === 'login', forgot = mode === 'forgot-password', verify = mode === 'verify-email';
  const title = verify ? verified ? 'Email verified.' : 'Verify your email' : signup ? 'Create your account' : login ? 'Welcome back' : 'Reset your password';
  const intro = verify ? verified ? 'You can now turn on email alerts for any search.' : 'Confirm your email address to get new finds in your inbox.' : signup ? 'Free to use. Set up your first search in a minute.' : login ? 'Log in to see what Scout found for you.' : useKey || mode === 'reset-password' ? 'Choose a new password.' : 'We’ll send a reset link to your email or private Telegram chat.';
  const submit = e => {
    e.preventDefault(); const form = Object.fromEntries(new FormData(e.currentTarget));
    action.run(async notify => {
      if (verify) {
        await api('/auth/verify-email', { method: 'POST', body: { token: linkToken } });
        setVerified(true); window.history.replaceState(null, '', '/verify-email');
        if (user) await refresh();
        return;
      }
      if (form.confirmPassword !== undefined && form.confirmPassword !== form.password) throw new Error('Your passwords do not match.');
      delete form.confirmPassword;
      if (form.identifier !== undefined) {
        const identifier = form.identifier.trim(); delete form.identifier;
        form[identifier.includes('@') ? 'email' : 'username'] = identifier;
      }
      const endpoint = forgot && !useKey ? '/auth/forgot' : forgot || mode === 'reset-password' ? '/auth/reset' : `/auth/${mode}`;
      if (linkToken) { form.resetToken = linkToken; delete form.username; delete form.email; }
      const result = await api(endpoint, { method: 'POST', body: form });
      if (result.user) setUser(result.user);
      if (result.recoveryKey) { setRecovery(result.recoveryKey); if (linkToken) window.history.replaceState(null, '', '/reset-password'); }
      else if (result.message) { setSent(result.message); notify(result.message); }
      else navigate('/app');
    });
  };
  return <div className="auth">
    <AuthArt />
    <main id="main" tabIndex={-1} className="auth-main">
      <div className="auth-top"><Logo /><ThemeControl /></div>
      <m.div {...fade} className="auth-card">{recovery ? <RecoveryKey value={recovery} onDone={() => navigate('/app')} /> : <>
        <h1>{title}</h1>
        <p className="auth-intro">{sent && forgot && !useKey ? 'Check your inbox and Telegram for the reset link. It expires soon.' : intro}</p>
        {verified ? <Link className="button primary block" to={user ? '/app/settings' : '/login'}>{user ? 'Back to Settings' : 'Log in'}</Link> : <form onSubmit={submit}>
          {signup ? <Field label="Email" name="email" type="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" /> : !linkToken && !verify && <Field label="Email or username" name="identifier" autoComplete="username" required maxLength={254} placeholder="you@example.com" />}
          {(useKey || (mode === 'reset-password' && !linkToken)) && <Field label="Recovery key" name="recoveryKey" required autoComplete="off" placeholder="Paste your saved recovery key" />}
          {!verify && (!forgot || useKey) && <Field label={login || signup ? 'Password' : 'New password'} name="password" type="password" required minLength={login ? 1 : 10} maxLength={128} autoComplete={login ? 'current-password' : 'new-password'} placeholder={login ? 'Your password' : 'At least 10 characters'} />}
          {(signup || useKey || mode === 'reset-password') && <Field label="Confirm password" name="confirmPassword" type="password" required minLength={10} autoComplete="new-password" placeholder="Type it again" />}
          {login && <Link className="forgot-link" to="/forgot-password">Forgot password?</Link>}
          {verify && !linkToken && <p className="field-note" role="alert">Open the full link from your verification email. You can request a new one in Settings.</p>}
          <Submit className="primary block" busy={action.busy} disabled={action.busy || (verify && !linkToken)}>{verify ? 'Verify email' : signup ? 'Create your account' : login ? 'Log in' : forgot && !useKey ? 'Send reset link' : 'Reset password'}</Submit>
        </form>}
        {forgot && <button type="button" className="text-link auth-switch-method" onClick={() => setUseKey(v => !v)}>{useKey ? 'Send a reset link instead' : 'Use my recovery key instead'}</button>}
        <p className="auth-alt">{signup ? <>Already have an account? <Link to="/login">Log in</Link></> : login ? <>New to Scout? <Link to="/signup">Create an account</Link></> : !verified && <Link to="/login">Back to log in</Link>}</p>
        {signup && <p className="auth-fine">Your searches and connections are private to you. After signing up you’ll get a recovery key to keep.</p>}
      </>}</m.div>
      <p className="auth-help"><Link to="/support">Need help? Contact support</Link></p>
    </main>
  </div>;
}
