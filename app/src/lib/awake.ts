// While a cup is being made: the phone's screen stays on, and a soft chime says it is ready. Both are asked of the browser; where it says no, nothing breaks.
import { useEffect } from 'react';

type Lock = { release(): Promise<void>; addEventListener?: (t: string, f: () => void) => void };
type WL = { request(t: 'screen'): Promise<Lock> };
const api = () => (navigator as unknown as { wakeLock?: WL }).wakeLock;
/** false: this browser cannot keep the screen on */
export const canStayAwake = () => !!api()?.request && last !== 'refused';
let lock: Lock | null = null, want = 0, asking = false, last: 'on' | 'refused' | 'none' = 'none';

async function take() {
  if (!want || lock || asking || document.visibilityState !== 'visible') return;
  const w = api(); if (!w) { last = 'refused'; return; }
  asking = true;
  try { const l = await w.request('screen'); if (!want) { void l.release().catch(() => undefined); return; } lock = l; last = 'on'; l.addEventListener?.('release', () => { if (lock === l) lock = null; }); }
  catch { last = 'refused'; } finally { asking = false; }
}
/** keeps the screen on while `on` (taken again when the person comes back to the app) */
export function useAwake(on: boolean) {
  useEffect(() => {
    if (!on) return;
    want++; void take();
    const again = () => { void take(); };
    document.addEventListener('visibilitychange', again); window.addEventListener('pointerdown', again);   // some browsers only allow it from a tap
    return () => { want--; document.removeEventListener('visibilitychange', again); window.removeEventListener('pointerdown', again); if (!want && lock) { const l = lock; lock = null; void l.release().catch(() => undefined); } };
  }, [on]);
}

let ctx: AudioContext | null = null;
/** phones only let a page make sound after a tap: called from one, so the chime can play by itself minutes later */
export function readySound() {
  try { const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext; if (!C) return; ctx ??= new C(); if (ctx.state !== 'running') void ctx.resume().catch(() => undefined); } catch { /* no sound here */ }
}
/** three soft rising notes */
export async function chime(): Promise<boolean> {
  readySound(); const c = ctx; if (!c) return false;
  try {
    if (c.state !== 'running') await Promise.race([c.resume(), new Promise(r => setTimeout(r, 400))]);
    if (c.state !== 'running') return false;
    [659.25, 783.99, 1046.5].forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + 0.05 + i * 0.2;
      o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + (i === 2 ? 1.1 : 0.55));
      o.connect(g).connect(c.destination); o.start(t); o.stop(t + 1.2);
    });
    return true;
  } catch { return false; }
}
export const awakeReport = () => `إبقاء الشاشة: ${!api() ? 'المتصفح ما يدعمه' : last === 'on' ? 'يعمل' : last === 'refused' ? 'المتصفح رفضه' : 'مدعوم، ما انطلب بعد'} · الصوت: ${ctx ? ctx.state : 'ما انطلب بعد'}`;
