/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { ToastProvider } from './app/ToastContext';
import { AppRouter } from './app/AppRouter';
import { ToastViewport } from './components/Toast';
import { Preloader } from './components/Preloader';

export default function App() {
  const [booting, setBooting] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    return true;
  });

  useEffect(() => {
    if (!booting) return;
    const timer = window.setTimeout(() => {
      setBooting(false);
    }, 420);
    return () => window.clearTimeout(timer);
  }, [booting]);

  if (booting) {
    return <Preloader />;
  }

  return (
    <ToastProvider>
      <AppRouter />
      <ToastViewport />
    </ToastProvider>
  );
}
