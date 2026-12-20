'use client';

import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'derma_install_banner_dismissed_v1';

export function InstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as unknown as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);
    setDismissed(localStorage.getItem(DISMISS_KEY) === '1');

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
      setShowGuide(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (isStandalone || dismissed) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        setShowGuide(false);
        return;
      }
    }
    setShowGuide((prev) => !prev);
  };

  return (
    <div className="no-print sticky top-0 z-50 border-b border-purple-200 bg-purple-50/95 px-3 py-2 text-xs text-slate-900 backdrop-blur dark:border-purple-500/30 dark:bg-slate-900/95 dark:text-slate-100">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <img
            src="/icons/icon-192.png"
            alt="Derma Portal"
            className="h-7 w-7 shrink-0 rounded-lg bg-white p-0.5 shadow-sm"
          />
          <div className="min-w-0">
            <p className="truncate font-semibold">Derma Portal App</p>
            <p className="truncate text-[11px] text-slate-600 dark:text-slate-300">
              Fast attendance &amp; payroll on home screen
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={handleInstallClick}
            className="cursor-pointer rounded-md bg-purple-600 px-3 py-1.5 font-medium text-white shadow-sm transition hover:bg-purple-700"
          >
            Install App
          </button>
          <button
            type="button"
            aria-label="Dismiss install banner"
            onClick={() => {
              localStorage.setItem(DISMISS_KEY, '1');
              setDismissed(true);
            }}
            className="cursor-pointer rounded-md px-2 py-1 text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            ✕
          </button>
        </div>
      </div>
      {showGuide && (
        <div className="mx-auto mt-2 max-w-7xl rounded-md bg-white p-2.5 text-[11px] text-slate-700 shadow-sm dark:bg-slate-800 dark:text-slate-200">
          Android Chrome: <strong>⋮ → Install app / Add to Home screen</strong>. iPhone Safari:{' '}
          <strong>Share → Add to Home Screen</strong>.
        </div>
      )}
    </div>
  );
}
