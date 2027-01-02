import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

type Listener = () => void;

let deferredPromptRef: BeforeInstallPromptEvent | null = null;
let installedState = false;
let listenersInitialized = false;
const subscribers = new Set<Listener>();

function notify() {
  subscribers.forEach((fn) => fn());
}

function detectIsInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
    nav.standalone === true
  );
}

function ensureGlobalListeners() {
  if (typeof window === 'undefined' || listenersInitialized) return;
  listenersInitialized = true;
  installedState = detectIsInstalled();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPromptRef = e as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    installedState = true;
    deferredPromptRef = null;
    notify();
  });

  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)');
  standaloneMedia?.addEventListener?.('change', (ev) => {
    if (ev.matches) {
      installedState = true;
      deferredPromptRef = null;
      notify();
    }
  });
}

// Capture beforeinstallprompt immediately so fast navigation never drops it.
ensureGlobalListeners();

export async function triggerPWAInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  ensureGlobalListeners();
  if (installedState || !deferredPromptRef) return 'unavailable';

  const promptEvent = deferredPromptRef;
  deferredPromptRef = null;
  notify();

  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      installedState = true;
    }
    notify();
    return outcome;
  } catch {
    notify();
    return 'unavailable';
  }
}

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    ensureGlobalListeners();
    const onChange = () => setTick((n) => n + 1);
    subscribers.add(onChange);
    const latestInstalled = detectIsInstalled();
    if (latestInstalled !== installedState) {
      installedState = latestInstalled;
      onChange();
    }
    return () => {
      subscribers.delete(onChange);
    };
  }, []);

  return {
    isInstallable: Boolean(deferredPromptRef),
    isInstalled: installedState,
    install: triggerPWAInstall,
  };
}
