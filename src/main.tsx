import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({
      immediate: true,
      onRegisterError() {
        // Ignore service worker registration errors inside restricted preview iframes.
      },
    });
  } catch {
    // Ignore registration errors in unsupported environments.
  }
}

createRoot(document.getElementById('root')!).render(<App />);
