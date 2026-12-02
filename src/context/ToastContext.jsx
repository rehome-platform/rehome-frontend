import React, { createContext, useContext, useState, useCallback, useMemo, useRef } from 'react';

const ToastContext = createContext(null);
const DEDUPE_WINDOW_MS = 1500;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const recentToastsRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    setToasts((prev) => {
      const removed = prev.find((t) => t.id === id);
      if (removed) {
        const key = `${removed.type}::${String(removed.message || '').trim()}`;
        recentToastsRef.current.delete(key);
      }
      return prev.filter((t) => t.id !== id);
    });
  }, []);

  const showToast = useCallback(({ type = 'info', message = '', duration }) => {
    const trimmed = String(message || '').trim();
    const dedupeKey = `${type}::${trimmed}`;
    const now = Date.now();
    const existingRecord = recentToastsRef.current.get(dedupeKey);
    if (existingRecord && now - existingRecord.ts < DEDUPE_WINDOW_MS) {
      return existingRecord.id;
    }

    const id = `toast-${now}-${Math.random().toString(36).substring(2, 7)}`;
    recentToastsRef.current.set(dedupeKey, { id, ts: now });
    const resolvedDuration = duration ?? (type === 'error' ? 6000 : 4000);
    const newToast = { id, type, message, duration: resolvedDuration };
    setToasts((prev) => {
      if (prev.some((t) => t.type === type && String(t.message || '').trim() === trimmed)) {
        return prev;
      }
      return [...prev, newToast];
    });
    if (type === 'success' && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rehome:self-action', { detail: { source: 'toast' } }));
    }
    return id;
  }, []);

  const toast = useMemo(() => {
    const fn = (message, duration) => showToast({ type: 'info', message, duration });
    fn.success = (message, duration) => showToast({ type: 'success', message, duration });
    fn.error = (message, duration) => showToast({ type: 'error', message, duration });
    fn.info = (message, duration) => showToast({ type: 'info', message, duration });
    fn.warn = (message, duration) => showToast({ type: 'warn', message, duration });
    fn.dismiss = dismissToast;
    return fn;
  }, [showToast, dismissToast]);

  const value = useMemo(
    () => ({
      toasts,
      showToast,
      dismissToast,
      toast,
    }),
    [toasts, showToast, dismissToast, toast]
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    // Return a safe fallback if used outside ToastProvider
    const fallback = (msg) => console.log('[Toast]', msg);
    fallback.success = (msg) => console.log('[Toast:success]', msg);
    fallback.error = (msg) => console.error('[Toast:error]', msg);
    fallback.info = (msg) => console.info('[Toast:info]', msg);
    fallback.warn = (msg) => console.warn('[Toast:warn]', msg);
    fallback.dismiss = () => {};
    return fallback;
  }
  return context.toast;
}

export default ToastContext;

