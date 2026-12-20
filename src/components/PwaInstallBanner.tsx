'use client';

import { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

const DISMISSED_KEY = 'derma_portal_v1_pwa_banner_dismissed';

export function PwaInstallBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosSafari, setIsIosSafari] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Register lightweight service worker for standalone PWA installability
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
    }

    // Hide permanently while running in standalone mode or after install/dismissal
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isStandalone) return;

    try {
      if (window.localStorage.getItem(DISMISSED_KEY) === 'true') return;
    } catch {
      // ignore
    }

    const ua = window.navigator.userAgent || '';
    const ios =
      /iPad|iPhone|iPod/.test(ua) &&
      !(window as Window & { MSStream?: unknown }).MSStream;
    const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|Chrome/.test(ua);
    if (ios && isSafari) {
      setIsIosSafari(true);
      setVisible(true);
    }

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setVisible(false);
      try {
        window.localStorage.setItem(DISMISSED_KEY, 'true');
      } catch {
        // ignore
      }
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const handleDismiss = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(DISMISSED_KEY, 'true');
    } catch {
      // ignore
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        handleDismiss();
      }
    } catch {
      // ignore prompt cancellation errors
    } finally {
      setDeferredPrompt(null);
    }
  };

  if (!visible || (!deferredPrompt && !isIosSafari)) return null;

  return (
    <div className="no-print border-b border-indigo-500/20 bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 px-3 py-2 text-white shadow-sm sm:px-6">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <img
            src="/icons/icon-192.png"
            alt="Derma Portal"
            className="h-8 w-8 shrink-0 rounded-xl bg-white p-0.5 shadow-sm"
          />
          <div className="min-w-0">
            <div className="truncate text-xs font-bold leading-tight">
              Derma Portal App
            </div>
            {deferredPrompt ? (
              <div className="truncate text-[11px] text-white/90">
                Quick check-in, leaves &amp; payroll slips from your home screen
              </div>
            ) : (
              <div className="flex items-center gap-1 truncate text-[11px] text-white/90">
                <span>Tap</span>
                <Share className="inline h-3 w-3 shrink-0" />
                <span className="truncate">then &ldquo;Add to Home Screen&rdquo;</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {deferredPrompt && (
            <button
              type="button"
              onClick={handleInstall}
              className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-extrabold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
            >
              <Download className="h-3 w-3" /> Install App
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install banner"
            className="cursor-pointer rounded-full p-1 text-white/85 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
