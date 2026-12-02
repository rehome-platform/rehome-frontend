export const PRELOAD_RELOAD_KEY = 'rehome_vite_preload_reloaded';

export function registerVitePreloadErrorHandler(
  targetWindow = typeof window !== 'undefined' ? window : null,
) {
  if (!targetWindow || typeof targetWindow.addEventListener !== 'function') {
    return () => {};
  }

  const handlePreloadError = (event) => {
    let alreadyReloaded = false;
    try {
      alreadyReloaded = targetWindow.sessionStorage?.getItem(PRELOAD_RELOAD_KEY) === '1';
    } catch {
      alreadyReloaded = false;
    }

    if (alreadyReloaded) {
      return;
    }

    event?.preventDefault?.();
    try {
      targetWindow.sessionStorage?.setItem(PRELOAD_RELOAD_KEY, '1');
    } catch {
      // Ignore storage errors (private mode / quota exceeded)
    }
    targetWindow.location?.reload?.();
  };

  targetWindow.addEventListener('vite:preloadError', handlePreloadError);
  return () => targetWindow.removeEventListener('vite:preloadError', handlePreloadError);
}
