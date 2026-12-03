import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { CircleCheck, CircleAlert, TriangleAlert, Info, X } from 'lucide-react';

// One place for every save, error and status message. Toasts drop in under the
// header on phones and tablets and stack bottom-right on desktop. They pause while
// a mouse is over them or one is focused, and leave on their own.
const ToastContext = createContext(null);
const icons = { success: CircleCheck, error: CircleAlert, warning: TriangleAlert, info: Info };
const durations = { success: 4000, info: 5000, warning: 7000, error: 8000 };
let nextId = 0;
const fromTop = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches;

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map()), paused = useRef(false);
  const dismiss = useCallback(id => {
    clearTimeout(timers.current.get(id)?.timer);
    timers.current.delete(id);
    setToasts(list => list.filter(toast => toast.id !== id));
  }, []);
  const show = useCallback((tone, message, options = {}) => {
    if (!message) return null;
    const id = ++nextId, ms = options.duration ?? durations[tone];
    setToasts(list => [...list.filter(toast => toast.message !== message), { id, tone, message, action: options.action }].slice(-3));
    if (ms) timers.current.set(id, { ms, timer: paused.current ? null : setTimeout(() => dismiss(id), ms) });
    return id;
  }, [dismiss]);
  const pause = () => {
    paused.current = true;
    for (const entry of timers.current.values()) clearTimeout(entry.timer);
  };
  const resume = event => {
    if (event?.currentTarget.contains(event.relatedTarget)) return;
    paused.current = false;
    for (const [id, entry] of timers.current) entry.timer = setTimeout(() => dismiss(id), Math.max(2000, entry.ms / 2));
  };
  const value = useMemo(() => ({
    show, dismiss,
    success: (message, options) => show('success', message, options),
    error: (message, options) => show('error', message, options),
    warning: (message, options) => show('warning', message, options),
    info: (message, options) => show('info', message, options),
  }), [show, dismiss]);

  return <ToastContext.Provider value={value}>
    {children}
    {/* A tap on a phone also fires mouse events; only a real mouse pauses the timers. */}
    <div className="toaster" onPointerEnter={event => { if (event.pointerType === 'mouse') pause(); }} onPointerLeave={event => { if (event.pointerType === 'mouse') resume(event); }} onFocus={pause} onBlur={resume}>
      <AnimatePresence initial={false}>
        {toasts.map(toast => {
          const Icon = icons[toast.tone];
          return <m.div key={toast.id} className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} aria-label={toast.tone === 'warning' ? 'Warning' : undefined}
            initial={{ opacity: 0, y: fromTop() ? -16 : 16, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: .97, transition: { duration: .15 } }}>
            <Icon className="toast-icon" size={20} aria-hidden="true" />
            <p>{toast.message}</p>
            {toast.action && <button type="button" className="toast-action" onClick={() => { dismiss(toast.id); toast.action.onClick(); }}>{toast.action.label}</button>}
            <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => dismiss(toast.id)}><X size={16} aria-hidden="true" /></button>
          </m.div>;
        })}
      </AnimatePresence>
    </div>
  </ToastContext.Provider>;
}
