import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { api } from './api';
import { useToast } from './toast';

const Theme = createContext(null);
export const useTheme = () => useContext(Theme);
const validTheme = value => value === 'dark' ? 'dark' : 'light';
const barColors = { light: '#f6f5f3', dark: '#111113' };

export function ThemeProvider({ user, setUser, children }) {
  const toast = useToast();
  const [theme, setThemeState] = useState(() => validTheme(document.documentElement.dataset.theme));
  const [saving, setSaving] = useState(false);
  const busy = useRef(false), account = useRef(user?.id), failure = useRef(null);
  account.current = user?.id;
  const apply = value => {
    document.documentElement.dataset.theme = value;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barColors[value]);
    setThemeState(value);
    try { localStorage.setItem('scout-theme', value); } catch { /* Storage may be disabled. */ }
  };
  useEffect(() => { if (user) apply(validTheme(user.settings.theme)); }, [user?.id, user?.settings.theme]);
  useEffect(() => { apply(validTheme(document.documentElement.dataset.theme)); }, []);
  useEffect(() => {
    const sync = event => { if (event.key === 'scout-theme' && !account.current) apply(validTheme(event.newValue)); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const saveTheme = async next => {
    const userId = account.current;
    if (!userId || busy.current) return;
    busy.current = true; setSaving(true);
    if (failure.current) { toast.dismiss(failure.current); failure.current = null; }
    try {
      await api('/settings', { method: 'PATCH', body: { settings: { theme: next } } });
      if (account.current === userId) setUser(current => current?.id === userId ? { ...current, settings: { ...current.settings, theme: next } } : current);
    } catch {
      if (account.current === userId) failure.current = toast.warning('Using this theme on this device. Couldn’t save it to your account.', { duration: 0, action: { label: 'Retry saving theme', onClick: () => saveTheme(next) } });
    } finally { busy.current = false; setSaving(false); }
  };
  const setTheme = next => {
    if (busy.current || next === theme) return;
    // Saving is independent of animation support or an interrupted transition.
    const update = () => flushSync(() => apply(next));
    if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      try { document.startViewTransition(update).finished.catch(() => {}); }
      catch { update(); }
    } else update();
    void saveTheme(next);
  };
  const toggleTheme = () => setTheme(theme === 'light' ? 'dark' : 'light');
  return <Theme.Provider value={{ theme, setTheme, toggleTheme, saving }}>{children}</Theme.Provider>;
}

export function ThemeControl({ className = '', labeled = false }) {
  const { theme, toggleTheme, saving } = useTheme();
  const label = `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`;
  return <button type="button" className={`theme-control ${labeled ? 'theme-control-labeled' : ''} ${className}`} onClick={toggleTheme} aria-disabled={saving} aria-label={label} title={label}>
    {theme === 'light' ? <Moon size={19} aria-hidden="true" /> : <Sun size={19} aria-hidden="true" />}
    {labeled && <><span>Dark mode</span><span className={`mini-switch ${theme === 'dark' ? 'on' : ''}`} aria-hidden="true"><i /></span></>}
  </button>;
}

export function ThemePicker() {
  const { theme, setTheme } = useTheme();
  return <div className="theme-picker" role="radiogroup" aria-label="Theme">
    {[['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => <label key={value} className={`theme-option ${theme === value ? 'is-selected' : ''}`}>
      <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => setTheme(value)} />
      <span className={`theme-preview theme-preview-${value}`} aria-hidden="true"><i /><i /><i /><i /></span>
      <span className="theme-option-label">{label}</span>
    </label>)}
  </div>;
}
