// Beans and ice that really pile up in the dial: as many as the scale says. Drawn by hand on a canvas (React never re-renders for it),
// and asleep whenever nothing changes, so a still scale costs nothing.
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const dpr = () => Math.min(3, window.devicePixelRatio || 1);
/** sizes a canvas to its box; drawing is in CSS pixels from then on */
export function fit(c: HTMLCanvasElement): [CanvasRenderingContext2D, number] {
  const w = c.clientWidth || 216, k = dpr(), x = c.getContext('2d')!; c.width = c.height = Math.round(w * k); x.setTransform(k, 0, 0, k, 0, 0); return [x, w];
}
const sprite = (s: number, f: (x: CanvasRenderingContext2D) => void) => { const k = dpr(), c = document.createElement('canvas'); c.width = c.height = Math.round(s * k); const x = c.getContext('2d')!; x.scale(k, k); x.translate(s / 2, s / 2); f(x); return c; };
// (roundRect is missing on older phones)
const box = (x: CanvasRenderingContext2D, l: number, t: number, w: number, h: number, r: number) => { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); };
let beans: HTMLCanvasElement[] | null = null, cube: HTMLCanvasElement | null = null;
export const beanSprites = () => (beans ??= ['#7B5333', '#6A442A', '#8B6040'].map(k => sprite(20, x => {
  x.fillStyle = k; x.beginPath(); x.ellipse(0, 0, 7.4, 5.2, 0, 0, 7); x.fill(); x.fillStyle = 'rgba(255,226,190,.2)'; x.beginPath(); x.ellipse(-1, -2.2, 4.6, 1.7, -.1, 0, 7); x.fill();
  x.strokeStyle = '#3F2614'; x.lineWidth = 1.25; x.lineCap = 'round'; x.beginPath(); x.moveTo(-6, .8); x.bezierCurveTo(-2.4, -2, 2.2, 2.6, 6, -.6); x.stroke();
})));
export const cubeSprite = () => (cube ??= sprite(28, x => {
  x.fillStyle = 'rgba(196,222,244,.86)'; x.strokeStyle = '#7FAFD8'; x.lineWidth = 1.3; box(x, -9.4, -9.4, 18.8, 18.8, 4.6); x.fill(); x.stroke();
  x.fillStyle = 'rgba(255,255,255,.75)'; box(x, -6.4, -6.6, 8, 3.4, 1.6); x.fill(); x.fillStyle = 'rgba(255,255,255,.35)'; box(x, -6.4, -1.6, 3, 6.4, 1.4); x.fill();
}));

export type PileKind = 'beans' | 'ice';
export const FULL: Record<PileKind, number> = { beans: 50, ice: 14 };
/** how many pieces a reading shows. A reading far over the target is a cup standing on the scale, not coffee: nothing is drawn for it */
export function pieces(net: number | null, target: number | undefined, kind: PileKind): number {
  if (net == null || !target || target <= 0 || net <= 0 || net > target * 1.5) return 0;
  return Math.min(net / target, 1.2) * FULL[kind];
}
/** the scale trembles by a tenth of a gram: a piece comes or goes only on a real change */
export const steady = (now: number, next: number) => (next < .3 ? 0 : Math.abs(next - now) >= .8 ? Math.round(next) : now);

interface Bit { x: number; y: number; px: number; py: number; r: number; a: number; s: HTMLCanvasElement; o: number; up: boolean }
export class Pile {
  private x: CanvasRenderingContext2D; private W: number; private B: Bit[] = []; private want = 0; private raf = 0; private last = 0; private due = 0; private still = 0; private k = 0;
  private r: number; private spr: HTMLCanvasElement[]; private z: number;
  constructor(c: HTMLCanvasElement, kind: PileKind) { [this.x, this.W] = fit(c); this.spr = kind === 'ice' ? [cubeSprite()] : beanSprites(); this.r = kind === 'ice' ? 10.4 : 5.5; this.z = kind === 'ice' ? 28 : 20; }
  set(n: number) { const w = steady(this.want, n); if (w === this.want) return; this.want = w; this.wake(); }
  shake(k: number) { for (const b of this.B) { b.px -= rnd(-k, k) * .5; b.py += rnd(0, k) * .16; } this.wake(); }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  private wake() { this.still = 0; if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private step(h: number) {
    const { B } = this, C = this.W / 2, R = C * (146 / 184) - 2;
    for (const b of B) { if (b.up) { b.y -= h * 230; b.o -= h * 4.2; continue; } const vx = (b.x - b.px) * .992, vy = (b.y - b.py) * .992; b.px = b.x; b.py = b.y; b.x += vx; b.y += vy + 1500 * h * h; b.o = Math.min(1, b.o + h * 12); }
    for (let i = 0; i < 7; i++) for (let m = 0; m < B.length; m++) {
      const p = B[m]; if (p.up) continue;
      for (let n = m + 1; n < B.length; n++) { const q = B[n]; if (q.up) continue; const dx = q.x - p.x, dy = q.y - p.y, s = p.r + q.r, d2 = dx * dx + dy * dy; if (d2 < s * s && d2 > 1e-4) { const d = Math.sqrt(d2), o = (s - d) / d * .5; p.x -= dx * o; p.y -= dy * o; q.x += dx * o; q.y += dy * o; } }
      const dx = p.x - C, dy = p.y - C, d = Math.hypot(dx, dy), L = R - p.r; if (d > L) { p.x = C + dx / d * L; p.y = C + dy / d * L; }
    }
    for (const b of B) { if (b.up) continue; const vx = b.x - b.px, vy = b.y - b.py, sp = Math.hypot(vx, vy); b.a += vx * .09; if (sp < .018) { b.px = b.x; b.py = b.y; } else { b.px = b.x - vx * .985; b.py = b.y - vy * .985; if (sp > .12) this.still = 0; } }
  }
  private tick = (t: number) => {
    const { x, W, z } = this, C = W / 2, dt = Math.min(.034, Math.max(.001, (t - this.last) / 1000)); this.last = t; this.due -= dt;
    // a slow frame lets several fall at once, so the pile keeps up with the hand that pours
    for (let guard = 0; guard < 4 && this.due < 0; guard++) {
      const live = this.B.reduce((n, b) => n + (b.up ? 0 : 1), 0);
      if (live < this.want) { const a = rnd(-26, 26), y = C - C * .66; this.B.push({ x: C + a, y, px: C + a - rnd(-.5, .5), py: y - 2.4, r: this.r * rnd(.95, 1.06), a: rnd(0, 6.3), s: this.spr[this.k++ % this.spr.length], o: 0, up: false }); this.due += Math.min(.05, .5 / (this.want - live)); this.still = 0; }
      else if (live > this.want) { let top: Bit | null = null; for (const b of this.B) if (!b.up && (!top || b.y < top.y)) top = b; top!.up = true; this.due += Math.min(.03, .4 / (live - this.want)); this.still = 0; }
      else this.due = 0;
    }
    for (let i = 0; i < 3; i++) this.step(dt / 3);
    this.B = this.B.filter(b => !b.up || b.o > 0); x.clearRect(0, 0, W, W);
    for (const b of this.B) { const o = Math.max(0, Math.min(1, b.o)); x.save(); x.globalAlpha = o; x.translate(b.x, b.y); x.rotate(b.a); x.drawImage(b.s, -z / 2, -z / 2, z, z); x.restore(); }
    this.raf = ++this.still < 26 ? requestAnimationFrame(this.tick) : 0;
  };
}
