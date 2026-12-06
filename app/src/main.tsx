import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles.css';

// Updates never reload the app under the user's fingers (an open form would be lost):
// a new version is applied when the app goes to the background, or when the user taps «تحديث».
let pending = false;
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { pending = true; window.dispatchEvent(new Event('xbl-update')); },
  onRegisteredSW(_url, reg) { if (reg) setInterval(() => { reg.update().catch(() => undefined); }, 60 * 60 * 1000); },
});
document.addEventListener('visibilitychange', () => { if (pending && document.visibilityState === 'hidden') void updateSW(true); });
(window as unknown as { xblApplyUpdate: () => void }).xblApplyUpdate = () => { void updateSW(true); };

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
