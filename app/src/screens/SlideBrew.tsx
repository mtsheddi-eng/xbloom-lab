// «حضّرها» on «قهوة اليوم»: one circle. Hold the cup and it opens; slide it to the end, right hot or left cold, and let go there:
// the prep page opens straight out of the circle. Let go anywhere earlier and everything goes back as it was. (The small flame and flake do the same by a tap.)
// All by hand (refs): a drag never re-renders. The circle is exactly under the finger; the weather comes after it, a little slower.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as I from '../ui/icons';
import { Weather } from '../ui/weather';

export type Side = 'hot' | 'iced';
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const END = 0.86;       // letting go counts only from here on
const STAY = 800;       // ms to enjoy the weather at the end before the page opens. Time already spent holding there counts, so it never waits twice …
const REST = 220;       // … but letting go is always followed by at least this much

type VT = Document & { startViewTransition?: (f: () => Promise<void>) => { ready: Promise<void>; finished: Promise<void> } };
/** the next page itself opens out of the circle, straight over the card: no pause, no plain colour in between */
function openFrom(el: HTMLElement, side: Side, then: () => void) {
  const r = el.getBoundingClientRect(), at = `${r.left + r.width / 2}px ${r.top + r.height / 2}px`, d = document as VT, root = document.documentElement;
  if (d.startViewTransition) {
    root.classList.add('sb-vt');
    // the picture of this page is held until the next one is really there
    const vt = d.startViewTransition(() => new Promise<void>(ok => { then(); const t0 = performance.now(), look = () => (!el.isConnected || performance.now() - t0 > 300 ? setTimeout(ok, 16) : setTimeout(look, 8)); setTimeout(look, 8); }));
    vt.ready.then(() => root.animate([{ clipPath: `circle(31px at ${at})` }, { clipPath: `circle(150vmax at ${at})` }], { duration: 520, easing: 'cubic-bezier(.4,0,.15,1)', pseudoElement: '::view-transition-new(root)' })).catch(() => undefined);
    vt.finished.finally(() => root.classList.remove('sb-vt')); return;
  }
  // an older browser: a light veil of the colour, quickly gone
  const w = document.createElement('div'); w.className = `sb-open ${side}`; document.body.append(w);
  w.animate([{ opacity: 0 }, { opacity: .55 }], { duration: 110, easing: 'ease-out', fill: 'forwards' }).onfinish = () => { then(); setTimeout(() => { w.animate([{ opacity: .55 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).onfinish = () => w.remove(); }, 30); };
}

export function SlideCard({ label, last, name, onGo, cup, bag, why, lean, children }: { why?: ReactNode; /** what this hour usually is: its side is a little warm (or cold) already, and its button stands out. A tap or a slide works as always */ lean?: Side; label: string; last: Side; name: Record<Side, ReactNode>; onGo: (s: Side) => void; cup: ReactNode; bag: ReactNode; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);
  const [hint] = useState(() => { try { const n = Number(localStorage.getItem('xbl-slide-hint')) || 0; if (n < 3) localStorage.setItem('xbl-slide-hint', String(n + 1)); return n < 3; } catch { return false; } });   // the circle shows its two ways the first three times
  const cb = useRef(onGo); cb.current = onGo;
  const api = useRef<{ set: (o: boolean) => void; go: (s: Side) => void; isOpen: () => boolean; paint: () => void }>(null as never);
  useEffect(() => {
    const el = card.current!, q = <T extends HTMLElement = HTMLElement>(s: string) => el.querySelector<T>(s)!;
    const k = q<HTMLButtonElement>('.sb-k'), l = q('.sb-lane'), wh = q('.sb-w.h'), wc = q('.sb-w.c'), eh = q('.sb-end.h'), ec = q('.sb-end.c'), bg = q('.sb-bag'), sh = q('.sb-say.hot'), sc = q('.sb-say.iced'), rh = q('.sb-ring.h'), rc = q('.sb-ring.c'), kc = q('.sb-k .cup'), kh = q('.sb-k .kh'), ki = q('.sb-k .kc');
    // drawn in full even when the phone asks for less motion: the owner's choice
    const sky = new Weather(q<HTMLCanvasElement>('.sb-sky'));
    let x = 0, v = 0, w = 0, raf = 0, at = 0, m = 1, open = false, gone: { s: Side; t: number; sent: boolean } | null = null, there = 0, hold: { id: number; x0: number } | null = null, side: Side | null = null;
    const pose = (n: HTMLElement, o: number, tf: string) => { n.style.opacity = o.toFixed(3); n.style.transform = tf; };
    const paint = () => {
      const p = clamp(x / m, -1.05, 1.05), a = Math.abs(p), h = clamp(w), c = clamp(-w), ease = (t: number) => 1 - (1 - t) ** 2;
      k.style.transform = `translate3d(${x.toFixed(2)}px,0,0)`;
      // the cup turns into a flame or a flake little by little, with the finger
      const g = clamp((a - .3) / .45); pose(kc, 1 - g, `scale(${1 - .3 * g})`); pose(kh, p > 0 ? g : 0, `scale(${.5 + .5 * g})`); pose(ki, p < 0 ? g : 0, `scale(${.5 + .5 * g}) rotate(${(1 - g) * 60}deg)`);
      rh.style.opacity = String(p > 0 ? g : 0); rc.style.opacity = String(p < 0 ? g : 0);
      eh.style.opacity = p > .45 ? String(clamp(1 - (p - .45) / .3)) : ''; ec.style.opacity = p < -.45 ? String(clamp(1 - (-p - .45) / .3)) : '';
      const L = el.dataset.lean, lh = L === 'hot' ? 1 - clamp(-w * 3) : 0, lc = L === 'iced' ? 1 - clamp(w * 3) : 0;   // the lean leaves as soon as the finger goes the other way
      wh.style.transform = `scale(${Math.max(ease(h), lh * .62)})`; wh.style.opacity = String(Math.max(clamp(h * 1.5), lh * .5)); wc.style.transform = `scale(${Math.max(ease(c), lc * .62)})`; wc.style.opacity = String(Math.max(clamp(c * 1.5), lc * .5));
      pose(sh, clamp((h - .35) / .4), `translateY(${(1 - clamp((h - .35) / .4)) * 7}px)`); pose(sc, clamp((c - .35) / .4), `translateY(${(1 - clamp((c - .35) / .4)) * 7}px)`);
      // the reason and its stars leave with the finger's first steps, in one piece, before anything takes their place
      const y = q('.tc-why') as HTMLElement | null, t = 1 - clamp((Math.max(a, Math.abs(w)) - .015) / .13); if (y) pose(y, t, `translate3d(0,${((t - 1) * 5).toFixed(2)}px,0)`);
      bg.style.transform = `rotate(${(w * 3.2).toFixed(2)}deg) scale(${(1 + Math.abs(w) * .035).toFixed(3)})`;
      sky.set(Math.abs(w) < .01 ? 0 : w);
      const s: Side | null = p >= END ? 'hot' : p <= -END ? 'iced' : null; if (s !== side) { side = s; there = s ? performance.now() : 0; if (s) navigator.vibrate?.(12); }
    };
    const run = () => { if (!raf) { at = performance.now(); raf = requestAnimationFrame(tick); } };
    const tick = (now: number) => {
      const dt = Math.min(.034, (now - at) / 1000); at = now; raf = 0;
      if (!hold) { const to = gone ? (gone.s === 'hot' ? m : -m) : 0; v += ((to - x) * 210 - v * 25) * dt; x += v * dt; if (Math.abs(to - x) < .2 && Math.abs(v) < 4) { x = to; v = 0; } }
      const want = clamp(x / m, -1, 1); w += (want - w) * (1 - Math.exp(-dt * (gone ? 14 : 7))); if (Math.abs(want - w) < .003) w = want;
      paint();
      if (gone && !gone.sent && there && now - there > STAY && now - gone.t > REST && Math.abs(x) > m * .97) { gone.sent = true; const s = gone.s; openFrom(k, s, () => cb.current(s)); }
      if (hold || gone || x !== 0 || w !== 0 || v !== 0) { at = now; raf = requestAnimationFrame(tick); }
    };
    const set = (o: boolean) => { if (gone) return; open = o; m = Math.max(1, l.clientWidth / 2 - 31); el.classList.toggle('open', o); el.classList.remove('hint'); k.setAttribute('aria-expanded', String(o)); run(); };
    const go = (s: Side) => { if (gone) return; set(true); hold = null; gone = { s, t: performance.now(), sent: false }; run(); };
    api.current = { set, go, isOpen: () => open, paint: () => { if (!raf) paint(); } };
    const dn = (e: PointerEvent) => { if (gone || hold || (e.pointerType === 'mouse' && e.button)) return; try { k.setPointerCapture(e.pointerId); } catch { /* the finger already left */ } v = 0; hold = { id: e.pointerId, x0: e.clientX - x }; set(true); };
    // past the end it gives a little and no more: no jump on the way, no wall at the end
    const mv = (e: PointerEvent) => { if (!hold || e.pointerId !== hold.id) return; const d = e.clientX - hold.x0, o = Math.abs(d) - m; x = o > 0 ? Math.sign(d) * (m + 5 * (1 - Math.exp(-o / 40))) : d; run(); };
    const up = (e: PointerEvent) => { if (!hold || e.pointerId !== hold.id) return; hold = null; if (e.type === 'pointerup' && Math.abs(x) >= m * END) go(x > 0 ? 'hot' : 'iced'); else set(false); };
    const on: [string, (e: PointerEvent) => void][] = [['pointerdown', dn], ['pointermove', mv], ['pointerup', up], ['pointercancel', up]]; on.forEach(([n, f]) => k.addEventListener(n, f as EventListener));
    paint();
    return () => { cancelAnimationFrame(raf); sky.stop(); on.forEach(([n, f]) => k.removeEventListener(n, f as EventListener)); };
  }, []);
  useEffect(() => { api.current.paint(); }, [lean]);
  return <div className={`tc sb${hint ? ' hint' : ''}`} data-lean={lean} ref={card}>
    <div className="sb-w h" aria-hidden /><div className="sb-w c" aria-hidden />
    <div className="sb-bag">{bag}</div>
    <canvas className="sb-sky" aria-hidden />
    <div className="sb-tx">{children}<div className="sb-lo">{why && <div className="tc-why">{why}</div>}<div className="sb-says" aria-hidden><div className="sb-say hot">{name.hot}</div><div className="sb-say iced">{name.iced}</div></div></div></div>
    <div className="sb-lane" data-noswipe onContextMenu={e => e.preventDefault()}>
      <div className="sb-rail" aria-hidden />
      <button type="button" className={`sb-end h${last === 'hot' ? ' last' : ''}`} aria-label="حضّرها حار" onClick={() => api.current.go('hot')}><I.Flame size={24} /><span>حار</span></button>
      <button type="button" className={`sb-end c${last === 'iced' ? ' last' : ''}`} aria-label="حضّرها بارد" onClick={() => api.current.go('iced')}><span>بارد</span><I.Snow size={24} /></button>
      <button type="button" className="sb-k" aria-label={label} aria-expanded={false}
        onKeyDown={e => { const a = api.current; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); a.set(!a.isOpen()); } else if (a.isOpen() && e.key === 'ArrowRight') a.go('hot'); else if (a.isOpen() && e.key === 'ArrowLeft') a.go('iced'); else if (e.key === 'Escape') a.set(false); }}>
        <i className="sb-ring h" /><i className="sb-ring c" /><span className="cup">{cup}</span><span className="kh"><I.Flame size={30} /></span><span className="kc"><I.Snow size={30} /></span></button>
    </div>
  </div>;
}
