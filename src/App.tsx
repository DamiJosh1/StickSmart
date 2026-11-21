/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ToastProvider } from './app/ToastContext';
import { AppRouter } from './app/AppRouter';
import { ToastViewport } from './components/Toast';

export default function App() {
  return (
    <ToastProvider>
      <AppRouter />
      <ToastViewport />
    </ToastProvider>
  );
}
