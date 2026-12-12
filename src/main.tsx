import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import App from './App';
import { BUILD_INFO, setSwRegistration } from './utils/buildInfo';
import { applyTheme, getStoredTheme } from './utils/theme';

applyTheme(getStoredTheme());

console.info(
  `KirbyShop v${BUILD_INFO.version} (${BUILD_INFO.gitSha}) — built ${BUILD_INFO.buildTimeIso}`
);

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    setSwRegistration(registration ?? null);
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
