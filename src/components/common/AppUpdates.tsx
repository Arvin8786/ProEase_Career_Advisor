import { useEffect, useRef, useState } from 'react';

/** Keep installed apps current without silently throwing away pending input. */
export function AppUpdates() {
  const [updateReady, setUpdateReady] = useState(false);
  const applyUpdate = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    let disposed = false;
    let dirty = false;
    let reloading = false;
    let updateApproved = false;
    let hadController = Boolean(navigator.serviceWorker.controller);
    let registration: ServiceWorkerRegistration | undefined;
    const cleanups: Array<() => void> = [];

    const markEdited = (event: Event) => {
      const element = event.target;
      if (element instanceof HTMLElement && element.matches('input:not([type=button]):not([type=submit]), textarea, select, [contenteditable=true]')) dirty = true;
    };
    const markCanvasEdited = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('canvas, [data-pwa-editor]')) dirty = true;
    };
    const reload = () => {
      if (!reloading) {
        reloading = true;
        window.location.reload();
      }
    };
    const offerUpdate = (apply: () => void) => {
      if (dirty && !updateApproved) {
        applyUpdate.current = () => {
          updateApproved = true;
          apply();
        };
        setUpdateReady(true);
      } else apply();
    };
    const controllerChanged = () => {
      // Installing for the first time should not reload the current session.
      if (!hadController) {
        hadController = true;
        return;
      }
      offerUpdate(reload);
    };
    const checkWaiting = () => {
      if (registration?.waiting && navigator.serviceWorker.controller) {
        offerUpdate(() => registration?.waiting?.postMessage({ type: 'SKIP_WAITING' }));
      }
    };
    const checkForUpdates = () => {
      if (navigator.onLine && document.visibilityState === 'visible') {
        registration?.update().then(checkWaiting).catch(() => {
          // Offline or a transient deployment error: keep the current app usable.
        });
      }
    };
    document.addEventListener('input', markEdited, true);
    document.addEventListener('change', markEdited, true);
    document.addEventListener('pointerdown', markCanvasEdited, true);
    document.addEventListener('visibilitychange', checkForUpdates);
    window.addEventListener('online', checkForUpdates);
    navigator.serviceWorker.addEventListener('controllerchange', controllerChanged);
    const interval = window.setInterval(checkForUpdates, 60_000);

    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
      updateViaCache: 'none',
    }).then(result => {
      if (disposed) return;
      registration = result;
      const updateFound = () => {
        const worker = result.installing;
        if (!worker) return;
        const stateChanged = () => {
          if (worker.state === 'installed') checkWaiting();
        };
        worker.addEventListener('statechange', stateChanged);
        cleanups.push(() => worker.removeEventListener('statechange', stateChanged));
      };
      result.addEventListener('updatefound', updateFound);
      cleanups.push(() => result.removeEventListener('updatefound', updateFound));
      updateFound();
      checkWaiting();
      checkForUpdates();
    }).catch(error => console.warn('App update registration failed:', error));

    return () => {
      disposed = true;
      window.clearInterval(interval);
      document.removeEventListener('input', markEdited, true);
      document.removeEventListener('change', markEdited, true);
      document.removeEventListener('pointerdown', markCanvasEdited, true);
      document.removeEventListener('visibilitychange', checkForUpdates);
      window.removeEventListener('online', checkForUpdates);
      navigator.serviceWorker.removeEventListener('controllerchange', controllerChanged);
      cleanups.forEach(cleanup => cleanup());
      applyUpdate.current = null;
    };
  }, []);

  if (!updateReady) return null;
  return (
    <aside role="status" className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl">
      <p className="text-sm">A new version is ready. Save your work before updating.</p>
      <button className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white" onClick={() => {
        if (window.confirm('Reload the app now? Save any unsaved work first.')) applyUpdate.current?.();
      }}>Update app</button>
    </aside>
  );
}
