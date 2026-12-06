import React, { useEffect, useState, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { LazyMotion, MotionConfig } from 'framer-motion';
import { api } from './api';
import { Loading, ErrorBoundary, reloadForUpdate } from './ui';
import { Session } from './session';
import { ThemeProvider } from './theme';
import { ToastProvider } from './toast';
import { registerServiceWorker } from './pwa';
import './app.css';

const Landing = lazy(() => import('./landing'));
const Support = lazy(() => import('./support'));
const Auth = lazy(() => import('./auth'));
const AppPages = lazy(() => import('./pages'));
const loadMotion = () => import('./motion-features').then(module => module.default);
// A file this version needs is gone because Scout was updated: load the new version.
window.addEventListener('vite:preloadError', event => { if (reloadForUpdate()) event.preventDefault(); });

function App() {
  const [user, setUser] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const location = useLocation();
  const refresh = async () => { const data = await api('/me'); setUser(data.user); return data.user; };
  useEffect(() => { const expired = () => setUser(null); window.addEventListener('scout-session-expired', expired); return () => window.removeEventListener('scout-session-expired', expired); }, []);
  useEffect(() => { api('/me').then(data => setUser(data.user)).catch(e => { if (e.status !== 401) setError('We couldn’t reach your account. Check your connection and reload.'); }).finally(() => setLoading(false)); }, []);
  useEffect(() => { window.scrollTo(0, 0); document.title = 'Scout'; }, [location.pathname]);
  // Installable app shell and push notifications; harmless where unsupported.
  useEffect(() => { if (user) registerServiceWorker(); }, [user?.id]);
  const from = `${location.pathname}${location.search}${location.hash}`;
  return <Session.Provider value={{ user, setUser, loading, refresh }}><ToastProvider><ThemeProvider user={user} setUser={setUser}><a className="skip-link" href="#main">Skip to content</a><ErrorBoundary resetKey={location.pathname}><Suspense fallback={<Loading />}><Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/support" element={<Support />} />
    {['login', 'signup', 'forgot-password', 'reset-password', 'verify-email'].map(mode => <Route key={mode} path={`/${mode}`} element={<Auth mode={mode} />} />)}
    <Route path="/app/*" element={loading ? <Loading /> : user ? <AppPages /> : error ? <div className="standalone-message" role="alert"><h1>Can’t connect</h1><p>{error}</p><button className="button primary" onClick={() => window.location.reload()}>Reload</button></div> : <Navigate to="/login" replace state={{ from }} />} />
    <Route path="*" element={<div className="standalone-message"><h1>Nothing on the radar here.</h1><p>This page doesn’t exist.</p><Link className="button primary" to={user ? '/app' : '/'}>{user ? 'Go to Home' : 'Back to Scout'}</Link></div>} />
  </Routes></Suspense></ErrorBoundary></ThemeProvider></ToastProvider></Session.Provider>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><BrowserRouter><LazyMotion features={loadMotion}><MotionConfig reducedMotion="user" transition={{ duration: .25, ease: [.22, 1, .36, 1] }}><App /></MotionConfig></LazyMotion></BrowserRouter></React.StrictMode>);
