import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type BrowserInstallKind =
  | 'ios-safari'
  | 'ios-other'
  | 'android-firefox'
  | 'android-chromium'
  | 'desktop-safari'
  | 'desktop-firefox'
  | 'desktop-chromium'
  | 'other';

type Listener = () => void;

let deferredPromptRef: BeforeInstallPromptEvent | null = null;
let installedState = false;
let guideModalOpen = false;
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

export function detectBrowserInstallKind(): BrowserInstallKind {
  if (typeof window === 'undefined') return 'other';
  const ua = window.navigator.userAgent;
  const lower = ua.toLowerCase();
  const isIOS =
    /iphone|ipad|ipod/.test(lower) ||
    (lower.includes('macintosh') && window.navigator.maxTouchPoints > 1);
  const isAndroid = /android/.test(lower);
  const isFirefox = /firefox|fxios/.test(lower);
  const isEdge = /edg|edga|edgios/.test(lower);
  const isChromeLike = /chrome|crios|brave|opr|opera|samsungbrowser/.test(lower) || isEdge;
  const isSafari = /safari/.test(lower) && !isChromeLike && !isFirefox;

  if (isIOS) {
    return isSafari ? 'ios-safari' : 'ios-other';
  }
  if (isAndroid) {
    return isFirefox ? 'android-firefox' : 'android-chromium';
  }
  if (isSafari) return 'desktop-safari';
  if (isFirefox) return 'desktop-firefox';
  if (isChromeLike) return 'desktop-chromium';
  return 'other';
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
    guideModalOpen = false;
    notify();
  });

  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)');
  standaloneMedia?.addEventListener?.('change', (ev) => {
    if (ev.matches) {
      installedState = true;
      deferredPromptRef = null;
      guideModalOpen = false;
      notify();
    }
  });
}

// Capture beforeinstallprompt immediately at module evaluation time so fast navigation never drops it.
ensureGlobalListeners();

export function openPWAInstallGuide() {
  guideModalOpen = true;
  notify();
}

export function closePWAInstallGuide() {
  guideModalOpen = false;
  notify();
}

export async function triggerPWAInstall(): Promise<'accepted' | 'dismissed' | 'guide'> {
  ensureGlobalListeners();
  if (installedState) return 'dismissed';

  if (deferredPromptRef) {
    const promptEvent = deferredPromptRef;
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        installedState = true;
        deferredPromptRef = null;
      } else {
        // Keep deferredPromptRef null once consumed; Chromium prevents re-calling prompt() on it.
        deferredPromptRef = null;
      }
      notify();
      return outcome;
    } catch {
      deferredPromptRef = null;
      guideModalOpen = true;
      notify();
      return 'guide';
    }
  }

  guideModalOpen = true;
  notify();
  return 'guide';
}

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    ensureGlobalListeners();
    const onChange = () => setTick((n) => n + 1);
    subscribers.add(onChange);
    // Sync standalone state after mount in case environment changed.
    const latestInstalled = detectIsInstalled();
    if (latestInstalled !== installedState) {
      installedState = latestInstalled;
      onChange();
    }
    return () => {
      subscribers.delete(onChange);
    };
  }, []);

  const browserKind = detectBrowserInstallKind();

  return {
    isInstallable: Boolean(deferredPromptRef),
    isInstalled: installedState,
    isIOS: browserKind === 'ios-safari' || browserKind === 'ios-other',
    browserKind,
    guideOpen: guideModalOpen,
    install: triggerPWAInstall,
    openGuide: openPWAInstallGuide,
    closeGuide: closePWAInstallGuide,
  };
}
