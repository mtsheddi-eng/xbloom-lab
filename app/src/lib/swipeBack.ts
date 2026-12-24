// Going back by hand: the page leaves under the finger and the page before it is seen waiting underneath; letting go decides, from where and how fast.
// The app keeps one page alive at a time, so a still copy of a page is kept when it is left («shot») and that copy is what lies underneath.
// During the pull both layers are copies in boxes of their own (a moving box would drag its fixed buttons along otherwise); the real page changes behind them once, at the end.

interface Shot { id: string; hash: string; main: HTMLElement; docks: HTMLElement[]; nav: HTMLElement | null; y: number }
export type BackTo = 'step' | 'home';            // where the arrow of a wizard page leads; without it: the page opened before this one
const trail: Shot[] = []; let home: Shot | null = null;
const app = () => document.querySelector<HTMLElement>('main.app');
const stepOf = () => app()?.querySelector<HTMLElement>('.wz-pg')?.dataset.view ?? '';
const hashNow = () => location.hash || '#/home';
const idNow = () => `${hashNow()}|${stepOf()}`;

/** a copy that looks the same: what was drawn on canvases, typed in fields and placed by the bar's height is carried over */
function copy(el: HTMLElement): HTMLElement {
  const c = el.cloneNode(true) as HTMLElement, a = el.querySelectorAll('canvas'), b = c.querySelectorAll('canvas');
  a.forEach((x, i) => { try { if (x.width && x.height) b[i].getContext('2d')?.drawImage(x, 0, 0); } catch { /* an empty one */ } });
  const f = el.querySelectorAll<HTMLInputElement>('input, textarea, select'), g = c.querySelectorAll<HTMLInputElement>('input, textarea, select'); f.forEach((x, i) => { if (x.type !== 'file') g[i].value = x.value; });
  const s = el.querySelectorAll<HTMLElement>('.sticky-cta'), t = c.querySelectorAll<HTMLElement>('.sticky-cta'); s.forEach((x, i) => { t[i].style.bottom = getComputedStyle(x).bottom; });
  return c;
}
function shoot(): Shot | null {
  const m = app(); if (!m) return null;
  const main = copy(m); main.style.padding = getComputedStyle(m).padding; main.querySelectorAll('.sheet-bg').forEach(x => x.remove());
  const docks = [...document.querySelectorAll<HTMLElement>('body > .wz-dock')].map(d => { const c = copy(d); c.style.bottom = getComputedStyle(d).bottom; return c; });
  const n = document.querySelector<HTMLElement>('.nav'), nav = n && n.offsetWidth ? n.cloneNode(true) as HTMLElement : null;
  return { id: idNow(), hash: hashNow(), main, docks, nav, y: window.scrollY };
}
/** called just before a page is left for another one (once: a page that starts to fade before it goes calls it itself) */
export function leaving() {
  try {
    if (busy || trail[trail.length - 1]?.id === idNow()) return;
    const s = shoot(); if (!s) return; trail.push(s); if (trail.length > 4) trail.shift(); if (s.hash === '#/home') home = s;
  } catch { /* no picture: the page underneath stays plain */ }
}
/** the wizard went back to its step before */
export const steppedBack = () => { if (trail[trail.length - 1]?.hash === hashNow()) trail.pop(); };

/** the wizard starts again from its first step */
export const forgetSteps = () => { while (trail.length && trail[trail.length - 1]!.hash === hashNow()) trail.pop(); };
/** signing out: no picture of someone's pages stays behind */
export const forgetTrail = () => { trail.length = 0; home = null; };

let still = false, busy = false;
/** true for a page that was already seen under the finger: it must not fade in again */
export const arrivesStill = () => still;

const NEAR = 9, FAR = .3, FLICK = .32, UNDER = .24;   // px before it counts as sideways · share of the width that means «back» · px per ms that means it at once · how far aside the page underneath waits
export function installSwipeBack() {
  const onHash = () => { const t = trail[trail.length - 1]; if (t && t.hash === hashNow()) { trail.pop(); if (!busy) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, t.y))); } };
  window.addEventListener('hashchange', onHash);

  const vis = (b: HTMLElement) => b.offsetParent !== null || getComputedStyle(b).position === 'fixed';
  const last = (sel: string) => [...document.querySelectorAll<HTMLButtonElement>(sel)].filter(b => vis(b) && !b.closest('.swl')).pop();
  const taken = (el: Element | null) => { for (let e = el as HTMLElement | null; e && e !== document.body; e = e.parentElement) { if (e.dataset?.noswipe != null || /^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(e.tagName)) return true; if (e.scrollWidth > e.clientWidth + 6 && /auto|scroll/.test(getComputedStyle(e).overflowX)) return true; } return false; };
  let s: { id: number; x: number; y: number; t: number; close: HTMLButtonElement | null; btn: HTMLButtonElement | null; on: boolean; d: number; at: number; tr: [number, number][] } | null = null;
  let L: { under: HTMLElement; top: HTMLElement; shade: HTMLElement; w: number; shot: Shot | null; hidden: HTMLElement[] } | null = null, raf = 0;

  const box = (cls: string, x: Shot | null) => {
    const b = document.createElement('div'); b.className = `swl ${cls}`; b.setAttribute('aria-hidden', 'true');
    if (x) { const i = document.createElement('div'); i.className = 'swi'; i.style.top = `${-x.y}px`; i.append(x.main); b.append(i, ...x.docks); }
    return b;
  };
  const raise = (btn: HTMLButtonElement) => {
    const now = shoot(), to = btn.dataset.back as BackTo | undefined, t = trail[trail.length - 1];
    const shot = to === 'home' ? home : t && (to !== 'step' || t.hash === hashNow()) ? t : null;
    const under = box('un', shot), top = box('to', now), shade = document.createElement('div'); shade.className = 'swl sh';
    const nav = document.querySelector<HTMLElement>('.nav'); if (shot?.nav && !nav?.offsetWidth) under.append(shot.nav);
    document.getElementById('root')!.append(under, shade, top);
    const hidden = [app()!, ...document.querySelectorAll<HTMLElement>('body > .wz-dock')]; hidden.forEach(h => { h.style.visibility = 'hidden'; });
    L = { under, top, shade, w: window.innerWidth, shot, hidden }; busy = true;
  };
  const paint = (x: number) => { if (!L) return; const p = Math.min(1, Math.abs(x) / L.w), d = Math.sign(x) || 1;
    L.top.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`; L.under.style.transform = `translate3d(${(-d * (1 - p) * L.w * UNDER).toFixed(2)}px,0,0)`; L.shade.style.opacity = (.16 * (1 - p)).toFixed(3); };
  const drop = () => { if (!L) return; const l = L; L = null; l.hidden.forEach(h => { h.style.visibility = ''; }); l.under.remove(); l.shade.remove(); l.top.remove(); busy = false; still = false; };
  const settle = (x: number, v: number, yes: boolean, d: number, btn: HTMLButtonElement) => {
    const to = yes ? d * L!.w : 0; let t0 = performance.now(); v *= 1000;
    const step = (t: number) => {
      const dt = Math.min(.032, Math.max(0, t - t0) / 1000); t0 = t; for (let i = 0; i < 4; i++) { v += ((to - x) * 330 - v * 34) * dt / 4; x += v * dt / 4; }
      if ((Math.abs(to - x) < .6 && Math.abs(v) < 30) || (yes && Math.abs(x) >= L!.w)) { paint(to); if (yes) land(btn); else drop(); return; }
      paint(x); raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  /** whatever the arriving page would have moved into place is in place already */
  const rest = () => { if (still) for (const a of document.getAnimations()) { const t = (a.effect as KeyframeEffect | null)?.target; if (t && app()?.contains(t) && a.effect!.getComputedTiming().endTime !== Infinity) try { a.finish(); } catch { /* endless */ } } };
  /** the copy is in place: the real page changes behind it, and only then is the copy taken away */
  const land = (btn: HTMLButtonElement) => {
    const was = idNow(), y = L?.shot?.y ?? 0, t0 = performance.now(); still = !!L?.shot;   // nothing was seen underneath: the page comes in with its usual entry
    btn.click();
    const wait = () => { if (idNow() === was && performance.now() - t0 < 700) { requestAnimationFrame(wait); return; }
      requestAnimationFrame(() => { window.scrollTo(0, y); rest(); requestAnimationFrame(() => { rest(); requestAnimationFrame(() => { rest(); drop(); }); }); }); };
    requestAnimationFrame(wait);
  };

  /** anything that breaks a pull half-way (a second finger, the app going to the background) lets the page fall back into place */
  const letGo = () => { const q = s; s = null; if (q?.on && L) { cancelAnimationFrame(raf); settle(q.at, 0, false, q.d, q.btn!); } };
  const start = (e: TouchEvent) => {
    letGo(); if (busy || e.touches.length !== 1 || taken(e.target as Element)) return;
    const close = last('button[aria-label="إغلاق"]') ?? null, btn = close ? null : last('button[aria-label="رجوع"]') ?? null; if (!close && (!btn || btn.disabled || document.querySelector('.lb'))) return;   // never away from a cup that is being poured or rated
    const t = e.touches[0]; s = { id: t.identifier, x: t.clientX, y: t.clientY, t: Date.now(), close, btn, on: false, d: 1, at: 0, tr: [[e.timeStamp, t.clientX]] };
    // the element under the finger can leave the page meanwhile (a step that confirms itself): its events then only reach the element, not the document
    const el = e.target as Element; own?.(); el.addEventListener('touchmove', stray as EventListener, { passive: false }); el.addEventListener('touchend', stray as EventListener); el.addEventListener('touchcancel', stray as EventListener);
    own = () => { el.removeEventListener('touchmove', stray as EventListener); el.removeEventListener('touchend', stray as EventListener); el.removeEventListener('touchcancel', stray as EventListener); own = null; };
  };
  let own: (() => void) | null = null;
  const stray = (e: TouchEvent) => { if ((e.target as Element).isConnected) return; if (e.type === 'touchmove') move(e); else end(e); };
  const move = (e: TouchEvent) => {
    if (!s || !s.btn) return; const id = s.id, t = [...e.touches].find(q => q.identifier === id); if (!t) return; const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.on) {
      if (e.touches.length > 1 || (Math.abs(dy) > NEAR && Math.abs(dy) > Math.abs(dx))) { s = null; return; }
      if (Math.abs(dx) < NEAR || Math.abs(dx) < Math.abs(dy) * 1.2) return; if (!e.cancelable) { s = null; return; }
      try { raise(s.btn); } catch { drop(); s = null; return; } s.on = true; s.d = Math.sign(dx);
    }
    e.preventDefault(); s.tr.push([e.timeStamp, t.clientX]); if (s.tr.length > 6) s.tr.shift();
    let x = dx - s.d * NEAR; if (x * s.d < 0) x *= .12; s.at = x; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => paint(x));
  };
  const end = (e: TouchEvent) => {
    const q = s; s = null; own?.(); if (!q) return;
    if (q.close) { const t = e.changedTouches[0], dx = t.clientX - q.x, dy = t.clientY - q.y; if (e.type === 'touchend' && Math.abs(dx) >= 80 && Math.abs(dy) <= Math.abs(dx) * .55 && Date.now() - q.t <= 800 && q.close.isConnected && !q.close.disabled) q.close.click(); return; }
    if (!q.on || !L) return; cancelAnimationFrame(raf);
    const a = q.tr[0], b = q.tr[q.tr.length - 1], v = e.timeStamp - b[0] > 90 ? 0 : (b[1] - a[1]) / Math.max(1, b[0] - a[0]), far = q.at * q.d / L.w;
    const yes = e.type === 'touchend' && !!q.btn?.isConnected && !q.btn.disabled && ((v * q.d > FLICK && far > .04) || (far > FAR && v * q.d > -.15));
    settle(q.at, v, yes, q.d, q.btn!);
  };
  const away = () => { if (document.visibilityState === 'hidden') { letGo(); if (busy) { cancelAnimationFrame(raf); drop(); } } };
  document.addEventListener('visibilitychange', away);
  document.addEventListener('touchstart', start, { passive: true }); document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end, { passive: true }); document.addEventListener('touchcancel', end, { passive: true });
  return () => { document.removeEventListener('visibilitychange', away); own?.(); window.removeEventListener('hashchange', onHash); document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', move); document.removeEventListener('touchend', end); document.removeEventListener('touchcancel', end); cancelAnimationFrame(raf); drop(); };
}
