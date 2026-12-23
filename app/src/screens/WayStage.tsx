// «الطريقة»: four cards that reshape in place. One touch opens a card where it is (its content is inside it), the other three wait small under it;
// touching one of those swaps the two and nothing else on the page moves. The finger may also slide on to a choice and lift there: one touch from start to finish.
// React only gives the content; the shapes are moved here, frame by frame, so a change of mind mid-way just bends the movement.
// Nothing is laid out again while they move (that is what made it stutter on the phone): every card is always as big as an open one and only its
// window (clip-path), its place and its parts (transform, opacity) change. The shadow is a sibling that is scaled; the rims fade in at rest.
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { WayIcon, wake, type WayK } from './WayIcons';

export interface Way { k: WayK; title: string; sub: string; more?: { label: string; onClick: () => void }; off?: boolean; onOff?: () => void; body: ReactNode }
const GAP = 12, CHIP = 70, TOP = 70, BASE = 338;   // px: between cards · a waiting card · where a card's content starts · the least height of an open card
const cl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
interface Sp { v: number; d: number }
interface Tile { k: WayK; n: number; el: HTMLElement; i: HTMLElement; ic: HTMLElement; dc: HTMLElement; tt: HTMLElement; su: HTMLElement; by: HTMLElement; sd: HTMLElement; pl: HTMLElement; gb: HTMLElement; sh: HTMLElement; r1: HTMLElement; r2: HTMLElement; mr: HTMLElement | null; vis: boolean; dirty: boolean;
  x: Sp; y: Sp; w: Sp; h: Sp; e: Sp; c: Sp; op: number; leave: number; a: number; av: number; t: number; until: number; keep: { rot: number; lv: number; d: number; dv: number }; tw: number; th: number; sw: number; bh: number }
/** writes a style only when it really changed */
const was = new WeakMap<HTMLElement, Record<string, string>>();
const put = (el: HTMLElement, k: 'transform' | 'opacity' | 'clipPath' | 'zIndex' | 'visibility', v: string) => { let m = was.get(el); if (!m) was.set(el, m = {}); if (m[k] !== v) { m[k] = v; el.style[k] = v; } };
const sp = (v = 0): Sp => ({ v, d: 0 });
/** one step of a spring; true while it still moves */
const go = (s: Sp, to: number, dt: number, eps = .15) => { s.d += ((to - s.v) * 300 - s.d * 33) * dt; s.v += s.d * dt; if (Math.abs(to - s.v) < eps && Math.abs(s.d) < eps * 20) { s.v = to; s.d = 0; return false; } return true; };

class Stage {
  T: Tile[]; W = 0; fr = BASE; rest = 200; open: Tile | null = null; slot: Tile[] = []; last: Tile | null = null; raf = 0; at = 0;
  constructor(private box: HTMLElement) {
    const shs = box.querySelectorAll<HTMLElement>('.ws-sh');
    this.T = [...box.querySelectorAll<HTMLElement>('.ws-t')].map((el, n) => { const q = (s: string) => el.querySelector<HTMLElement>(s)!;
      return { k: el.dataset.k as WayK, n, el, i: q('.ws-i'), ic: q('.ws-ic'), dc: q('.ws-dc'), tt: q('.ws-tt'), su: q('.ws-su'), by: q('.ws-by'), sd: q('.ws-sd'), pl: q('.ws-pl'), gb: q('.ws-gb'), sh: shs[n], r1: q('.ws-r1'), r2: q('.ws-r2'), mr: el.querySelector<HTMLElement>('.ws-mr'), vis: false, dirty: true,
        x: sp(), y: sp(), w: sp(), h: sp(), e: sp(), c: sp(), op: 1, leave: 0, a: 0, av: 0, t: 0, until: 0, keep: { rot: 0, lv: 0, d: 0, dv: 0 }, tw: 0, th: 0, sw: 0, bh: 0 }; });
  }
  /** what everything measures now. `jump`: no movement (first paint, a turned phone) */
  measure(jump: boolean) {
    const W = this.box.clientWidth; if (!W) return; if (W !== this.W) jump = true; this.W = W;
    for (const o of this.T) { o.by.style.width = `${W - 24}px`; o.bh = TOP + o.by.offsetHeight + 3; o.tw = o.tt.offsetWidth; o.th = o.tt.offsetHeight; o.sw = o.su.offsetWidth; }
    // the four fit above the bar on any phone; an open card may be taller, then the page scrolls
    const top = this.box.getBoundingClientRect().top + window.scrollY, nav = document.querySelector('.nav')?.getBoundingClientRect(), room = (nav && nav.height ? nav.top : window.innerHeight) - top - 14;
    this.rest = (cl(room, 316, BASE + GAP + CHIP) - GAP) / 2;
    this.frame0(); if (jump) { for (const o of this.T) { const g = this.goal(o); o.x = sp(g.x); o.y = sp(g.y); o.w = sp(g.w); o.h = sp(g.h); o.e = sp(o === this.open ? 1 : 0); o.c = sp(this.open && o !== this.open ? 1 : 0); o.op = 1; o.leave = 0; this.place(o); } } else this.run();
  }
  /** a card's content became taller or shorter */
  grew(by: Element, h: number) { const o = this.T.find(x => x.by === by); if (!o) return; const n = TOP + Math.round(h) + 3; if (Math.abs(n - o.bh) < 1) return; o.bh = n; if (o === this.open) { this.frame0(); this.run(); } }
  /** the fixed sizes: set once per change, never while moving */
  private frame0() {
    const { W } = this, S = (W - GAP) / 2, cw = (W - 2 * GAP) / 3; this.fr = Math.max(BASE, this.open?.bh ?? 0); this.box.style.height = `${this.open ? this.fr + GAP + CHIP : 2 * this.rest + GAP}px`;
    for (const o of this.T) { const z = (e: HTMLElement, w: number, h: number) => { e.style.width = `${w}px`; e.style.height = `${h}px`; }; z(o.el, W, this.fr); z(o.sh, W, BASE); z(o.sd, W, BASE + GAP + CHIP); z(o.r1, S, this.rest); z(o.r2, cw, CHIP); }
  }
  private goal(o: Tile) {
    const { W, open, fr, rest } = this, S = (W - GAP) / 2;
    if (!open) return { x: o.n % 2 ? 0 : S + GAP, y: o.n > 1 ? rest + GAP : 0, w: S, h: rest };
    if (o === open || o.leave) return { x: 0, y: 0, w: W, h: fr };
    const i = this.slot.indexOf(o), w = (W - 2 * GAP) / 3; return { x: W - w - i * (w + GAP), y: fr + GAP, w, h: CHIP };
  }
  show(k: WayK | null, jump = false) {
    const o = k ? this.T.find(x => x.k === k) ?? null : null; if (o === this.open) return;
    if (o) {
      if (!this.open) this.slot = this.T.filter(x => x !== o);
      else { const p = this.open; this.slot[this.slot.indexOf(o)] = p; p.leave = performance.now(); p.op = 1; this.last = p; }   // the card on its way out stays where it is while the new one grows over it, then turns up small in the free place
      o.leave = 0; o.op = 1; if (!jump) { o.until = performance.now() + 760; o.t = 0; }
    } else for (const x of this.T) { x.leave = 0; x.op = 1; }
    for (const x of this.T) x.dirty = true;
    this.open = o; if (jump) this.measure(true); else { this.frame0(); this.run(); }
  }
  run() { if (!this.raf) { this.at = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  private tick = (t: number) => {
    const dt = Math.min(.032, Math.max(.001, (t - this.at) / 1000)); this.at = t; let live = false;
    for (const o of this.T) {
      let mv = o.leave !== 0 || o.op < 1 || o.a !== 0;
      if (o === this.open && t < o.until) live = true;
      if (o.leave) { live = true; const q = t - o.leave; if (q < 190) o.op = 1 - cl((q - 60) / 120); else { o.leave = 0; const g = this.goal(o); o.x = sp(g.x); o.y = sp(g.y); o.w = sp(g.w); o.h = sp(g.h); o.e = sp(0); o.c = sp(1); o.op = 0; } }
      else if (o.op < 1) { live = true; o.op = Math.min(1, o.op + dt / .16); }
      const big = o === this.open || !!o.leave, g = this.goal(o);
      for (let i = 0; i < 2; i++) for (const [s, to, eps] of [[o.x, g.x, .15], [o.y, g.y, .15], [o.w, g.w, .15], [o.h, g.h, .15], [o.e, big ? 1 : 0, .002], [o.c, this.open && !big ? 1 : 0, .002]] as [Sp, number, number][]) if (go(s, to, dt / 2, eps)) live = mv = true;
      const on = o === this.open && t < o.until && o.e.v > .97, moving = on || o.a !== 0;
      if (moving || o.keep.rot || o.keep.lv || o.keep.d) {
        o.av += (((on ? 1 : 0) - o.a) * 190 - o.av * 21) * dt; o.a += o.av * dt; if (!on && Math.abs(o.a) < .004 && Math.abs(o.av) < .05) { o.a = 0; o.av = 0; }
        o.t += dt; if (wake(o.k, o.ic, o.a, o.t, on, dt, o.keep) || on || o.a) live = true;
      }
      if (mv || on || o.dirty) { o.dirty = false; this.place(o); }
    }
    this.raf = live ? requestAnimationFrame(this.tick) : 0;
  };
  private place(o: Tile) {
    const w = o.w.v, h = o.h.v, e = cl(o.e.v), c = cl(o.c.v), r = 1 - e - c, P = (a: number, b: number, s: number) => a * r + b * e + s * c, f = (n: number) => n.toFixed(2), open = o === this.open;
    put(o.el, 'transform', `translate3d(${f(o.x.v)}px,${f(o.y.v)}px,0)`); put(o.el, 'clipPath', `inset(0 ${f(Math.max(0, this.W - w))}px ${f(Math.max(0, this.fr - h))}px 0 round 22px)`); put(o.el, 'opacity', f(o.op));
    put(o.sh, 'transform', `translate3d(${f(o.x.v)}px,${f(o.y.v)}px,0) scale(${(w / this.W).toFixed(4)},${(h / BASE).toFixed(4)})`); put(o.sh, 'opacity', f(o.leave ? 0 : o.op * (1 - c * .7))); put(o.sh, 'zIndex', open ? '2' : '0'); put(o.el, 'zIndex', open ? '3' : o.leave ? '1' : o === this.last && e > .02 ? '2' : '1');
    const k = Math.min(1.08, h / 187), ix = P(w / 2, w - 41, w / 2), iy = P(h * .36, 37, 25), is = P(k, .6, .56) * (1 + .09 * o.a), tx = P(w / 2, w - 80 - o.tw * .56, w / 2), ty = P(h * .735, 37, 53), ts = P(1, 1.12, .71);
    put(o.sd, 'transform', `translate3d(${f(-o.x.v)}px,${f(-o.y.v)}px,0)`); put(o.pl, 'opacity', f(c * .78)); const near = (v: number) => f(cl((v - .8) / .2)); put(o.gb, 'opacity', near(e)); put(o.r1, 'opacity', near(r)); put(o.r2, 'opacity', near(c)); put(o.dc, 'opacity', f(cl(1 - c * 1.6)));
    put(o.i, 'transform', `translate(${f(ix - 26)}px,${f(iy - 26)}px) scale(${is.toFixed(3)})`); put(o.tt, 'transform', `translate(${f(tx - o.tw / 2)}px,${f(ty - o.th / 2)}px) scale(${ts.toFixed(3)})`);
    put(o.su, 'transform', `translate(${f(w / 2 - o.sw / 2)}px,${f(h * .735 + 14)}px)`); put(o.su, 'opacity', f(cl(1 - (e + c) * 3.2)));
    const vis = e > .04; if (o.vis !== vis) { o.vis = vis; put(o.by, 'visibility', vis ? 'visible' : 'hidden'); }
    // the content waits until the title has passed over its place: the two never cross
    if (vis) { const q = o.leave ? 1 : open ? cl((e - .84) / .16) : cl((e - .74) / .26); put(o.by, 'opacity', f(q)); put(o.by, 'transform', `translate3d(${f(w - this.W)}px,${f(open ? (1 - q) * 6 : 0)}px,0)`); }
  }
}

const SAND = <svg viewBox="0 0 347 420" preserveAspectRatio="none" aria-hidden><path d="M0 0H347V420H0Z" fill="url(#ws-a)" /><path d="M347 0V420H70L286 0Z" fill="url(#ws-b)" /><path d="M0 420V318L92 420Z" fill="#C6A574" fillOpacity=".13" /></svg>;

export function WayStage({ ways, open, onOpen }: { ways: Way[]; open: WayK | null; onOpen: (k: WayK | null) => void }) {
  const box = useRef<HTMLDivElement>(null), stage = useRef<Stage | null>(null), P = useRef({ ways, open, onOpen }); P.current = { ways, open, onOpen };
  useLayoutEffect(() => {
    const el = box.current!, S = new Stage(el); stage.current = S; S.show(P.current.open, true); S.measure(true);
    const ro = new ResizeObserver(es => { for (const x of es) if (x.target === el) { if (Math.abs(el.clientWidth - S.W) > .5) S.measure(true); } else S.grew(x.target, x.contentRect.height); }); ro.observe(el); for (const o of S.T) ro.observe(o.by);
    void document.fonts?.ready.then(() => { if (stage.current === S) S.measure(!S.raf); });
    // ── the finger: down on a card opens it at once; lifting leaves it open; sliding on to a choice and lifting there takes that choice
    let p: { id: number; x: number; y: number; fresh: boolean; head: boolean; moved: boolean; el: HTMLElement } | null = null, hv: HTMLElement | null = null;
    const hover = (n: HTMLElement | null) => { if (n === hv) return; hv?.classList.remove('hv'); hv = n; n?.classList.add('hv'); };
    // the touch that opened a card must not also press what grew under the finger (the browser aims the click at the place of the lift)
    let opened = -1e9;
    const eat = (e: Event) => { if (e.isTrusted && performance.now() - opened < 700) { opened = -1e9; e.preventDefault(); e.stopPropagation(); } };
    const lift = (e: TouchEvent) => { if ((p?.fresh || performance.now() - opened < 100) && e.cancelable) e.preventDefault(); };
    const down = (e: PointerEvent) => {
      opened = -1e9;
      if (p || e.button) return; const t = e.target as HTMLElement, c = t.closest<HTMLElement>('.ws-t'); if (!c) return; const k = c.dataset.k as WayK, w = P.current.ways.find(x => x.k === k);
      const was = S.open?.k === k; if (was && !t.closest('.ws-h')) return;   // inside an open card its own controls answer
      if (!was && w?.off) { w.onOff?.(); return; }
      p = { id: e.pointerId, x: e.clientX, y: e.clientY, fresh: !was, head: was, moved: false, el: c }; if (!was) { S.show(k); window.setTimeout(() => P.current.onOpen(k), 0); }   // it moves at once; React follows a moment later
    };
    const move = (e: PointerEvent) => { if (!p || e.pointerId !== p.id) return; if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 22) p.moved = true; if (!p.moved || !p.fresh) return; const b = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-slide]') ?? null; hover(b && p.el.contains(b) ? b : null); };
    const up = (e: PointerEvent) => { if (!p || e.pointerId !== p.id) return; const q = p, b = hv; if (q.fresh) opened = performance.now(); p = null; hover(null); if (e.type !== 'pointerup') return; if (b) { b.click(); return; } if (q.head && !q.moved) { S.show(null); window.setTimeout(() => P.current.onOpen(null), 0); } };
    const no = (e: Event) => { if (!(e.target as HTMLElement).closest('textarea,input')) e.preventDefault(); };
    el.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); el.addEventListener('contextmenu', no); el.addEventListener('click', eat, true); el.addEventListener('touchend', lift, { passive: false });
    return () => { S.stop(); ro.disconnect(); stage.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);
  useLayoutEffect(() => { stage.current?.show(open); }, [open]);
    return <div ref={box} className="ws">
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><defs>
      <linearGradient id="ws-a" x1="0" y1="0" x2=".5" y2="1"><stop stopColor="#FCF7ED" /><stop offset="1" stopColor="#F0E2CB" /></linearGradient>
      <linearGradient id="ws-b" x1="1" y1="0" x2="0" y2=".5"><stop stopColor="#C6A574" stopOpacity=".27" /><stop offset="1" stopColor="#C6A574" stopOpacity=".1" /></linearGradient></defs></svg>
    {ways.map(w => <div key={`s${w.k}`} className="ws-sh" aria-hidden />)}
    {ways.map(w => <div key={w.k} className={`ws-t${w.off ? ' off' : ''}${open === w.k ? ' open' : ''}`} data-k={w.k}>
      <div className="ws-sd">{SAND}</div><div className="ws-pl" />
      <div className="ws-i"><span className="ws-dc" /><span className="ws-ic"><WayIcon k={w.k} /></span></div>
      <div className="ws-tt" aria-hidden>{w.title}</div><div className="ws-su" aria-hidden>{w.sub}</div>
      {/* the whole card while it is closed, its heading once open; pointers are handled by the stage, this is for the keyboard and VoiceOver */}
      <button type="button" className="ws-h" data-noswipe aria-expanded={open === w.k} aria-disabled={w.off} aria-label={`${w.title}، ${w.sub}`} onClick={e => { if (e.detail) return; if (w.off) w.onOff?.(); else onOpen(open === w.k ? null : w.k); }} />
      <div className="ws-by">{w.body}</div>
      {w.more && <button type="button" className="ws-mr" tabIndex={open === w.k ? 0 : -1} aria-hidden={open !== w.k} onClick={w.more.onClick}>{w.more.label}</button>}
      <div className="ws-rim ws-r1" /><div className="ws-rim ws-r2" /><div className="ws-gb" />
    </div>)}
  </div>;
}
