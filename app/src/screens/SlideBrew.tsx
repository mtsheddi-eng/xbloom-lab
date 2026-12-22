// «حضّرها» on «قهوة اليوم»: one circle. Hold the cup and slide it right for hot or left for cold (or tap it, then tap a side); letting go opens the prep page.
// The whole card follows the finger: its colour, steam or snow, the bag's lean, and the recipe that way will make. Moved by hand (refs), so a drag never re-renders.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as I from '../ui/icons';

export type Side = 'hot' | 'iced';
const TINT = { hot: '#F9D6C4', iced: '#CFE2F4' } as const;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** the next page opens out of the circle that was let go: a wash of its colour covers the screen, the page changes under it, and it clears */
function openFrom(el: HTMLElement, side: Side, then: () => void) {
  if (still()) { then(); return; }
  const r = el.getBoundingClientRect(), w = document.createElement('div'); w.className = 'sb-open'; w.style.background = TINT[side];
  w.style.setProperty('--x', `${r.left + r.width / 2}px`); w.style.setProperty('--y', `${r.top + r.height / 2}px`); document.body.append(w); void w.offsetWidth; w.classList.add('on');
  setTimeout(() => { then(); w.classList.add('off'); setTimeout(() => w.remove(), 420); }, 360);
}

export function SlideCard({ label, last, name, onGo, cup, bag, children }: { label: string; last: Side; name: Record<Side, ReactNode>; onGo: (s: Side) => void; cup: ReactNode; bag: ReactNode; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null), lane = useRef<HTMLDivElement>(null), knob = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [side, setSide] = useState<Side | null>(null);
  const [hint] = useState(() => { try { const n = Number(localStorage.getItem('xbl-slide-hint')) || 0; if (n < 3) localStorage.setItem('xbl-slide-hint', String(n + 1)); return n < 3; } catch { return false; } });   // the circle shows its two ways the first three times
  const cb = useRef(onGo); cb.current = onGo;
  const api = useRef<{ set: (o: boolean) => void; go: (s: Side) => void }>(null as never);
  useEffect(() => {
    const el = card.current!, k = knob.current!, l = lane.current!, q = (s: string) => el.querySelector<HTMLElement>(s)!;
    const wh = q('.sb-w.h'), wc = q('.sb-w.c'), ah = q('.sb-air.h'), ac = q('.sb-air.c'), eh = q('.sb-end.h'), ec = q('.sb-end.c'), bg = q('.sb-bag');
    let x = 0, to = 0, v = 0, raf = 0, done = false, isOpen = false, now: Side | null = null, down: { id: number; x0: number; sx: number; moved: boolean; was: boolean } | null = null;
    const max = () => l.clientWidth / 2 - 31, calm = still();
    const paint = () => {
      const p = Math.max(-1, Math.min(1, x / max())), h = Math.max(0, p), c = Math.max(0, -p), e = (t: number) => 1 - (1 - t) ** 2;
      k.style.transform = x ? `translateX(${x}px)` : '';
      wh.style.transform = `scale(${e(h)})`; wh.style.opacity = String(Math.min(1, h * 1.6)); wc.style.transform = `scale(${e(c)})`; wc.style.opacity = String(Math.min(1, c * 1.6));
      for (const [a, t] of [[ah, h], [ac, c]] as const) { a.style.opacity = String(Math.max(0, (t - .3) / .7)); a.classList.toggle('run', t > .25); }
      if (!calm) bg.style.transform = p ? `rotate(${p * 3.5}deg) scale(${1 + Math.abs(p) * .04})` : '';
      eh.style.opacity = h > .72 ? '0' : ''; ec.style.opacity = c > .72 ? '0' : '';
      const s: Side | null = h > .62 ? 'hot' : c > .62 ? 'iced' : null; if (s !== now) { now = s; setSide(s); if (s) navigator.vibrate?.(12); }
    };
    const run = () => { if (!raf) raf = requestAnimationFrame(tick); };
    const tick = () => { raf = 0; if (down?.moved) x += (to - x) * .55; else { v = (v + (to - x) * .16) * .72; x += v; } if (Math.abs(to - x) > .3 || Math.abs(v) > .3) { paint(); run(); } else { x = to; v = 0; paint(); } };
    const set = (o: boolean) => { if (done) return; isOpen = o; setOpen(o); if (!o) { to = 0; run(); } };
    const go = (s: Side) => { if (done) return; done = true; down = null; to = (s === 'hot' ? 1 : -1) * max(); run(); setTimeout(() => openFrom(k, s, () => cb.current(s)), calm ? 0 : 230); };
    api.current = { set, go };
    const dn = (e: globalThis.PointerEvent) => { if (done || down || (e.pointerType === 'mouse' && e.button)) return; e.preventDefault(); try { k.setPointerCapture(e.pointerId); } catch { /* the finger already left */ } down = { id: e.pointerId, x0: e.clientX - x, sx: e.clientX, moved: false, was: isOpen }; set(true); };
    const mv = (e: globalThis.PointerEvent) => { if (!down || e.pointerId !== down.id) return; if (!down.moved && Math.abs(e.clientX - down.sx) < 5) return; down.moved = true; const m = max(); let t = Math.max(-m, Math.min(m, e.clientX - down.x0)); if (Math.abs(t) > m * .8) t = Math.sign(t) * m; to = t; run(); };
    const up = (e: globalThis.PointerEvent) => { if (!down || e.pointerId !== down.id) return; const g = down; down = null; if (e.type === 'pointercancel') { set(false); return; } if (!g.moved) { if (g.was) set(false); return; } if (Math.abs(to) > max() * .6) go(to > 0 ? 'hot' : 'iced'); else set(false); };
    const out = (e: globalThis.PointerEvent) => { if (isOpen && !l.contains(e.target as Node)) set(false); };
    k.addEventListener('pointerdown', dn); k.addEventListener('pointermove', mv); k.addEventListener('pointerup', up); k.addEventListener('pointercancel', up); document.addEventListener('pointerdown', out);
    return () => { cancelAnimationFrame(raf); k.removeEventListener('pointerdown', dn); k.removeEventListener('pointermove', mv); k.removeEventListener('pointerup', up); k.removeEventListener('pointercancel', up); document.removeEventListener('pointerdown', out); };
  }, []);
  const tap = (s: Side) => (open ? api.current.go(s) : api.current.set(true));
  return <div className={`tc sb${open ? ' open' : ''}${hint && !open ? ' hint' : ''}`} ref={card}>
    <div className="sb-w h" aria-hidden /><div className="sb-w c" aria-hidden />
    <div className="sb-air h" aria-hidden>{[8, 24, 41, 58, 74, 90].map((x, i) => <i key={x} style={{ left: `${x}%`, animationDelay: `${-i * .55}s` }} />)}</div>
    <div className="sb-air c" aria-hidden>{[6, 18, 31, 44, 57, 70, 83, 94].map((x, i) => <i key={x} style={{ left: `${x}%`, animationDelay: `${-i * .62}s` }}><I.Snow size={12 + i % 3 * 5} /></i>)}</div>
    <div className="sb-tx">{children}<div className={`sb-say${side ? ` on ${side}` : ''}`} aria-live="polite">{side && name[side]}</div></div>
    <div className="sb-bag">{bag}</div>
    <div className="sb-lane" ref={lane} data-noswipe onContextMenu={e => e.preventDefault()}>
      <div className="sb-rail" aria-hidden />
      <button type="button" className={`sb-end h${last === 'hot' ? ' last' : ''}`} tabIndex={open ? 0 : -1} aria-label="حضّرها حار" onClick={() => tap('hot')}><I.Flame size={24} /><span>حار</span></button>
      <button type="button" className={`sb-end c${last === 'iced' ? ' last' : ''}`} tabIndex={open ? 0 : -1} aria-label="حضّرها بارد" onClick={() => tap('iced')}><span>بارد</span><I.Snow size={24} /></button>
      <button type="button" className={`sb-k${side ? ` ${side}` : ''}`} ref={knob} aria-label={label} aria-expanded={open}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.current.set(!open); } else if (open && e.key === 'ArrowRight') api.current.go('hot'); else if (open && e.key === 'ArrowLeft') api.current.go('iced'); else if (e.key === 'Escape') api.current.set(false); }}>
        <span className="cup">{cup}</span><span className="g kh"><I.Flame size={30} /></span><span className="g kc"><I.Snow size={30} /></span></button>
    </div>
  </div>;
}
