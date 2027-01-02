/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { ToastProvider } from './app/ToastContext';
import { AppRouter } from './app/AppRouter';
import { ToastViewport } from './components/Toast';
import { PWAInstallGuideModal } from './components/PWAInstallButton';
import { Preloader } from './components/Preloader';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useAppStore } from './hooks/useAppStore';
import { initAuthListener } from './services/authService';

export default function App() {
  const { authReady } = useAppStore();
  const [booting, setBooting] = useState(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    const unsubscribe = initAuthListener();
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!booting) return;
    const timer = window.setTimeout(() => {
      setBooting(false);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [booting]);

  if (booting || !authReady) {
    return <Preloader />;
  }

  return (
    <ErrorBoundary>
      <ToastProvider>
        <AppRouter />
        <PWAInstallGuideModal />
        <ToastViewport />
      </ToastProvider>
    </ErrorBoundary>
  );
}
