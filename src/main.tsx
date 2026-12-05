import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import { LanguageProvider } from './i18n/LanguageContext.tsx';
import { attemptChunkErrorRecovery } from './utils/chunkRecovery.ts';
import './index.css';

// Recover automatically once when a new deployment replaces hashed lazy-loaded chunks.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  void attemptChunkErrorRecovery(event.payload ?? new Error('Failed to fetch dynamically imported module'));
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        void registration.update();
      })
      .catch((error) => {
        console.warn('PWA service worker registration failed:', error);
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <LanguageProvider>
        <App />
      </LanguageProvider>
    </ErrorBoundary>
  </StrictMode>,
);
