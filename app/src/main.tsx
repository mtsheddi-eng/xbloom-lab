import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import { machine } from './machine/store';
import './styles.css';
import { initFadeX } from './ui/fadeX';
import { installLog } from './lib/machineLog';

installLog();

// Updates never reload the app under the user's fingers (an open form would be lost):
// a new version is applied when the app goes to the background, or when the user taps «تحديث».
// A reload would drop the Bluetooth session, so nothing is ever applied while a rinse/brew is armed or running (machine.busy()).
// Installed/linked apps (Portal, Home Screen) are re-checked every time they come to the foreground, so a new version is found at launch.
/** something is being written or weighed: an update waits for the next time */
const editing = () => !!document.querySelector('.sheet, .lb, .dk') || document.body.classList.contains('wz-pre') || [...document.querySelectorAll<HTMLInputElement>('main input:not([type=checkbox]):not([type=range]), main textarea')].some(x => x.value !== '');
let pending = false, lastCheck = 0;
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { pending = true; window.dispatchEvent(new Event('xbl-update')); },
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    setInterval(() => { reg.update().catch(() => undefined); }, 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastCheck > 5 * 60 * 1000) { lastCheck = Date.now(); reg.update().catch(() => undefined); } });
  },
});
document.addEventListener('visibilitychange', () => { if (pending && document.visibilityState === 'hidden' && !machine.busy() && !editing()) void updateSW(true); });
(window as unknown as { xblApplyUpdate: () => void }).xblApplyUpdate = () => { if (!machine.busy()) void updateSW(true); };

// All four font weights are loaded BEFORE the first screen: otherwise a weight used for the first time on a page (Medium on «حضّر») arrives late and the text jumps from the system font.
const faces = ['400', '500', '600', '800'].map(w => document.fonts.load(`${w} 16px "Thmanyah Sans"`, 'عربي Ab').catch(() => undefined));
void Promise.race([Promise.all(faces), new Promise(r => setTimeout(r, 1500))]).then(() => {
  (window as unknown as { __xblUp: boolean }).__xblUp = true;   // index.html: the app is up, nothing to heal
  initFadeX();
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
});
