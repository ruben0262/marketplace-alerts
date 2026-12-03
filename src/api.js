import { useEffect, useState, useCallback, useRef } from 'react';
import { useToast } from './toast';

export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, { ...options, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'marketplace-alerts', ...options.headers }, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/login') window.dispatchEvent(new Event('scout-session-expired'));
    throw Object.assign(new Error(data.error || data.message || 'The request failed. Please try again.'), { status: response.status });
  }
  return data;
}

export function useResource(path, interval = 0) {
  const [state, setState] = useState({ data: null, error: '', loading: true });
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setState(current => ({ data: revision && current.data ? current.data : null, error: '', loading: !(revision && current.data) }));
    const load = async () => {
      if (document.hidden) return;
      try {
        const data = await api(path, { signal: controller.signal });
        if (alive) setState({ data, error: '', loading: false });
      } catch (e) { if (alive && e.name !== 'AbortError') setState(s => ({ ...s, error: e.message, loading: false })); }
    };
    load();
    const timer = interval && setInterval(load, interval);
    const visible = () => { if (!document.hidden) load(); };
    if (interval) document.addEventListener('visibilitychange', visible);
    return () => { alive = false; controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [path, revision, interval]);
  return { ...state, refresh };
}

// Runs one request at a time and reports the outcome as a toast. The callback
// receives notify(message, tone) for success messages; thrown errors become
// error toasts, and a retry clears the previous error.
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const running = useRef(false), lastError = useRef(null);
  const run = useCallback(async fn => {
    if (running.current) return;
    running.current = true; setBusy(true);
    if (lastError.current) { toast.dismiss(lastError.current); lastError.current = null; }
    try { return await fn((message, tone = 'success') => toast.show(tone, message)); }
    catch (error) { if (error.name !== 'AbortError') lastError.current = toast.error(error.message); }
    finally { running.current = false; setBusy(false); }
  }, [toast]);
  return { busy, run };
}
