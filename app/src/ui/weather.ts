// The weather on «قهوة اليوم» while the cup is slid: frost growing over the card and snow on the cold side; a breathing glow, steam and embers on the hot side.
// One small canvas, drawn only while there is something to see. Everything follows one number: −1 cold … +1 hot.
const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const sheet = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return [c, c.getContext('2d')!] as const; };
const soft = (size: number, stops: [number, string][]) => { const [c, g] = sheet(size, size), r = size / 2, q = g.createRadialGradient(r, r, 0, r, r, r); stops.forEach(([o, s]) => q.addColorStop(o, s)); g.fillStyle = q; g.fillRect(0, 0, size, size); return c; };

interface Bit { x: number; y: number; s: number; v: number; a: number; w: number; life: number; age: number; k: number }

export class Weather {
  private g: CanvasRenderingContext2D; private W = 0; private H = 0; private D = 1; private raf = 0; private last = 0; private t = 0;
  private p = 0; private boost = 0; private frost?: HTMLCanvasElement; private tmp?: readonly [HTMLCanvasElement, CanvasRenderingContext2D]; private glints: [number, number, number][] = [];
  private steam: Bit[] = []; private embers: Bit[] = []; private snow: Bit[] = []; private fire: Bit[] = []; private due = 0;
  private fires = [[[0, 'rgba(255,214,120,.95)'], [.35, 'rgba(255,160,52,.6)'], [1, 'rgba(255,110,20,0)']], [[0, 'rgba(255,140,40,.9)'], [.4, 'rgba(250,96,20,.5)'], [1, 'rgba(235,60,10,0)']], [[0, 'rgba(232,74,20,.7)'], [.45, 'rgba(215,50,14,.32)'], [1, 'rgba(200,40,10,0)']]].map(s => soft(64, s as [number, string][]));
  private puff = soft(96, [[0, 'rgba(255,255,255,.9)'], [.4, 'rgba(255,255,255,.42)'], [1, 'rgba(255,255,255,0)']]);
  private coal = soft(48, [[0, 'rgba(255,246,206,1)'], [.16, 'rgba(255,196,92,.98)'], [.28, 'rgba(255,128,44,.7)'], [.5, 'rgba(240,90,30,.32)'], [1, 'rgba(240,90,30,0)']]);
  private ball = soft(32, [[0, 'rgba(255,255,255,1)'], [.45, 'rgba(255,255,255,.85)'], [1, 'rgba(255,255,255,0)']]);
  private star = this.flake(64);
  constructor(private c: HTMLCanvasElement) { this.g = c.getContext('2d')!; }

  /** −1 … 1; `boost` 0 … 1 carries it over the whole card once the cup is let go at the end */
  set(p: number, boost = 0) { this.p = p; this.boost = boost; if (!this.raf && Math.abs(p) > .01) { this.size(); this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  private size() {
    const W = this.c.clientWidth, H = this.c.clientHeight, D = Math.min(2, devicePixelRatio || 1); if (!W || (W === this.W && H === this.H && this.frost)) return;
    this.W = W; this.H = H; this.D = D; this.c.width = W * D; this.c.height = H * D; this.tmp = sheet(W * D, H * D); this.frost = this.grow();
    this.snow = Array.from({ length: 46 }, (_, i) => ({ x: rnd(0, W), y: rnd(0, H), s: i % 6 === 0 ? rnd(11, 19) : rnd(2.5, 7), v: 0, a: rnd(.55, 1), w: rnd(0, TAU), life: 0, age: rnd(0, TAU), k: i % 6 === 0 ? 1 : 0 })).map(f => ({ ...f, v: 14 + f.s * (f.k ? 1.6 : 5) }));
  }
  private flake(n: number) {
    const [c, g] = sheet(n, n); g.translate(n / 2, n / 2); g.strokeStyle = '#fff'; g.lineCap = 'round'; g.lineWidth = n * .05;
    for (let i = 0; i < 6; i++) { g.rotate(TAU / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, n * .44); for (const [y, l] of [[.18, .1], [.3, .12]]) { g.moveTo(-n * l, n * (y + .09)); g.lineTo(0, n * y); g.lineTo(n * l, n * (y + .09)); } g.stroke(); }
    return c;
  }
  /** ice ferns from the edges inwards, thickest in the cold corner; drawn once, then only uncovered */
  private grow() {
    const { W, H, D } = this, [c, g] = sheet(W * D, H * D); g.scale(D, D); g.lineCap = 'round'; this.glints = [];
    const edge = (x0: number, y0: number, x1: number, y1: number, a: number) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H); };
    edge(0, 0, 70, 0, .8); edge(0, 0, 0, 34, .7); edge(0, H, 0, H - 44, .75); edge(W, 0, W - 26, 0, .5);
    const fern = (x: number, y: number, a: number, len: number, w: number, deep: number) => {
      const n = Math.max(3, Math.round(len / 5)), bend = rnd(-.018, .018); let px = x, py = y;
      for (let i = 0; i < n; i++) {
        const k = i / n, nx = px + Math.cos(a) * len / n, ny = py + Math.sin(a) * len / n; a += bend;
        g.strokeStyle = `rgba(255,255,255,${(.95 - k * .45) * (deep ? .8 : 1)})`; g.lineWidth = Math.max(.5, w * (1 - k * .7)); g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke(); px = nx; py = ny;
        if (deep < 2 && i > 0) for (const s of [-1, 1]) fern(px, py, a + s * rnd(.85, 1.1), len * (deep ? .3 : .34) * (1 - k * .75) * rnd(.7, 1.15), w * .6, deep + 1);
      }
      if (!deep) this.glints.push([px, py, rnd(0, TAU)]);
    };
    for (let y = 6; y < H; y += rnd(17, 25)) fern(-2, y, rnd(-.35, .35), rnd(48, 100) * (.75 + .5 * y / H), 1.7, 0);
    for (let x = 8; x < W; x += rnd(20, 30)) { const k = 1 - x / W; fern(x, -2, Math.PI / 2 + rnd(-.4, .3), rnd(20, 40) + 34 * k * k, 1.4, 0); fern(x, H + 2, -Math.PI / 2 + rnd(-.3, .4), rnd(20, 36) + 40 * k, 1.5, 0); }
    for (let y = 14; y < H; y += rnd(24, 34)) fern(W + 2, y, Math.PI + rnd(-.3, .3), rnd(18, 38), 1.3, 0);
    return c;
  }

  private tick = (now: number) => {
    const dt = Math.min(.05, (now - this.last) / 1000); this.last = now; this.t += dt;
    const { g, W, H, D } = this, hot = clamp(this.p), cold = clamp(-this.p); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height); g.setTransform(D, 0, 0, D, 0, 0);
    if (cold > .01) this.cold(cold, dt);
    if (hot > .01 || this.steam.length || this.embers.length || this.fire.length) this.heat(hot, dt);
    g.globalAlpha = 1;
    if (Math.abs(this.p) > .01 || (this.steam.length + this.embers.length + this.fire.length)) this.raf = requestAnimationFrame(this.tick); else { this.raf = 0; g.clearRect(0, 0, W, H); }
  };
  private cold(c: number, dt: number) {
    const { g, W, H, D, t } = this, [tc, tg] = this.tmp!, far = Math.hypot(W, H), R = far * (c * .92 + this.boost * .6);
    // the frost shows from the cold corner outwards, its front melting softly into the card
    tg.setTransform(1, 0, 0, 1, 0, 0); tg.globalCompositeOperation = 'copy'; tg.drawImage(this.frost!, 0, 0); tg.setTransform(D, 0, 0, D, 0, 0); tg.globalCompositeOperation = 'destination-in';
    const q = tg.createRadialGradient(0, H * .8, Math.max(0, R - far * .34), 0, H * .8, Math.max(1, R)); q.addColorStop(0, '#fff'); q.addColorStop(1, 'rgba(255,255,255,0)'); tg.fillStyle = q; tg.fillRect(0, 0, W, H);
    g.globalAlpha = clamp(c * 1.5); g.drawImage(tc, 0, 0, W, H);
    // light catching the tips
    for (const [x, y, k] of this.glints) { if (Math.hypot(x, y - H * .8) > R - far * .2) continue; const a = Math.max(0, Math.sin(t * 2.2 + k)) ** 8; if (a > .05) { g.globalAlpha = a * c; g.drawImage(this.star, x - 7 * a, y - 7 * a, 14 * a, 14 * a); } }
    // cold breath along the bottom
    for (let i = 0; i < 5; i++) { const x = ((i * .27 + t * .035) % 1.3 - .15) * W, s = 150 + 30 * Math.sin(t * .7 + i); g.globalAlpha = .3 * c; g.drawImage(this.puff, x - s / 2, H - 34 - s / 4, s, s / 2); }
    for (const f of this.snow) { f.age += dt; f.y += f.v * dt * (.5 + c * .7); f.x += (Math.sin(f.age * 1.3 + f.w) * 10 - 12) * dt; if (f.y > H + 12) { f.y = -14; f.x = rnd(0, W + 30); } if (f.x < -14) f.x = W + 10;
      g.globalAlpha = f.a * clamp((c - .12) / .5); if (f.k) { g.save(); g.translate(f.x, f.y); g.rotate(f.age * .5 + f.w); g.drawImage(this.star, -f.s / 2, -f.s / 2, f.s, f.s); g.restore(); } else g.drawImage(this.ball, f.x - f.s / 2, f.y - f.s / 2, f.s, f.s); }
  }
  /** real-looking fire: soft drops of light that rise, narrow and cool from yellow to red, added to each other so the heart of the fire is the brightest */
  private fireUp(h: number, dt: number) {
    const { W, H } = this, reach = W * (.22 + .5 * h + .35 * this.boost); this.due += dt * (30 + 95 * h) * h;
    while (this.due > 1 && this.fire.length < 120) { this.due--; const u = Math.random() ** 1.7, near = 1 - u; this.fire.push({ x: W + 8 - u * reach, y: H + rnd(2, 12), s: rnd(30, 54) * (.5 + .7 * near), v: rnd(80, 165) * (.45 + .75 * near), a: rnd(.5, .95), w: rnd(0, TAU), life: rnd(.55, 1.05) * (.7 + .5 * near), age: 0, k: 0 }); }
    if (this.due > 1) this.due = 0;
  }
  private fireDraw(dt: number) {
    const { g, W, H, D } = this, [tc, tg] = this.tmp!; if (!this.fire.length) return;
    tg.setTransform(1, 0, 0, 1, 0, 0); tg.globalCompositeOperation = 'source-over'; tg.globalAlpha = 1; tg.clearRect(0, 0, tc.width, tc.height); tg.setTransform(D, 0, 0, D, 0, 0); tg.globalCompositeOperation = 'lighter';
    this.fire = this.fire.filter(b => (b.age += dt) < b.life);
    for (const b of this.fire) { const k = b.age / b.life; b.y -= b.v * dt * (.7 + k); b.x += Math.sin(b.age * 6 + b.w) * 22 * dt; const s = b.s * (1 - k * .82), i = k < .22 ? 0 : k < .55 ? 1 : 2; tg.globalAlpha = b.a * (k < .12 ? k / .12 : 1 - (k - .12) / .88) * .8; tg.drawImage(this.fires[i], b.x - s / 2, b.y - s * 1.1, s, s * 1.9); }
    tg.globalAlpha = 1; g.globalAlpha = 1; g.drawImage(tc, 0, 0, W, H);
  }
  private heat(h: number, dt: number) {
    const { g, W, H, t } = this, far = Math.hypot(W, H), fl = 1 + .07 * Math.sin(t * 7.3) + .05 * Math.sin(t * 13.1 + 1) + .03 * Math.sin(t * 23);
    if (h > .01) {
      // a fire just out of sight: it breathes
      const r = far * (.34 + .34 * h + .3 * this.boost) * fl, q = g.createRadialGradient(W, H + 6, 0, W, H + 6, r); q.addColorStop(0, `rgba(255,96,28,${.62 * h})`); q.addColorStop(.35, `rgba(255,128,54,${.36 * h})`); q.addColorStop(1, 'rgba(255,150,80,0)'); g.globalAlpha = 1; g.fillStyle = q; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 9; i++) { const k = i / 8, s = (92 - 34 * k) * (1 + .16 * Math.sin(t * (3 + i * .7) + i * 2)); g.globalAlpha = clamp(h * 1.5 - k * .8) * (.42 + .16 * Math.sin(t * (4 + i) + i)); g.drawImage(this.coal, W - k * W * (.72 + .28 * this.boost) - s / 2, H + 8 - s / 2, s, s); }
      this.fireUp(h, dt);
      if (this.steam.length < 13 && Math.random() < dt * (3 + 9 * h) * h) this.steam.push({ x: rnd(W * .3, W * .98), y: H - rnd(10, 50), s: rnd(22, 36), v: rnd(34, 58), a: rnd(.5, .85), w: rnd(0, TAU), life: rnd(2, 3.1), age: 0, k: 0 });
      if (this.embers.length < 30 && Math.random() < dt * 26 * h * h) this.embers.push({ x: rnd(W * .35, W), y: H + 4, s: rnd(4, 10), v: rnd(46, 104), a: rnd(.7, 1), w: rnd(0, TAU), life: rnd(1.3, 2.6), age: 0, k: 0 });
    }
    this.fireDraw(dt);
    const alive = (b: Bit) => (b.age += dt) < b.life; this.steam = this.steam.filter(alive); this.embers = this.embers.filter(alive);
    for (const b of this.steam) { const k = b.age / b.life; b.y -= b.v * dt; b.x += Math.sin(b.age * 2 + b.w) * 16 * dt; const s = b.s + 62 * k; g.globalAlpha = b.a * Math.sin(Math.PI * k) * (h > .01 ? 1 : .5); g.save(); g.translate(b.x, b.y); g.rotate(Math.sin(b.age + b.w) * .5); g.drawImage(this.puff, -s * .36, -s * .7, s * .72, s * 1.4); g.restore(); }
    for (const b of this.embers) { const k = b.age / b.life; b.y -= b.v * dt; b.x += (Math.sin(b.age * 5 + b.w) * 26 - 10) * dt; const s = b.s * (1 - k * .5); g.globalAlpha = b.a * (1 - k * k) * (.7 + .3 * Math.sin(t * 20 + b.w)); g.drawImage(this.coal, b.x - s, b.y - s, s * 2, s * 2); }
  }
}
