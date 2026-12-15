// Transport-agnostic machine session: open, ask for info, load a recipe, collect REAL telemetry. No DOM, no Bluetooth API.
import { buildLoadFrames, buildSessionStart, buildStatusQuery, toHex } from './protocol.js';
import { toProtocol, validate } from './recipe.js';
import { parseNotification, asciiRuns, TERMINAL } from './telemetry.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAX_FRAMES = 40000;

export class Session {
  /** @param transport {connect, write, onNotify, onDisconnect, disconnect} */
  constructor(transport, { now = () => performance.now() } = {}) {
    this.t = transport; this.now = now;
    this.listeners = new Set();
    this.reset();
    transport.onNotify(d => this._on(d));
    transport.onDisconnect(() => this._emit({ kind: 'disconnected' }));
  }
  reset() {
    this.frames = [];            // every raw ffe2 frame: {t, hex}
    this.weights = [];           // REAL weight samples only: {t, water?, coffee?}
    this.states = [];            // REAL state changes: {t, state, name}
    this.counts = {};            // frame type -> {n, lastHex, crcBad}
    this.state = null; this.lastState = null; this.lastStateAt = -1; this.water = null; this.coffee = null; this.info = null;
    this.run = null;             // {startT, brewingT, readyT, maxWater, maxCoffee}
    this.t0 = this.now();
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit(e) { for (const l of this.listeners) l(e); }

  _on(data) {
    const t = this.now() - this.t0, e = parseNotification(data);
    const hex = toHex(data);
    if (this.frames.length < MAX_FRAMES) this.frames.push({ t, hex });
    if (!e) return this._emit({ kind: 'junk', t, hex });
    const c = (this.counts[e.type] ??= { n: 0, lastHex: '', crcBad: 0 }); c.n++; c.lastHex = hex; if (!e.crcOk) c.crcBad++;
    if (e.kind === 'water' && e.waterG != null) { this.water = e.waterG; this.weights.push({ t, water: e.waterG }); }
    if (e.kind === 'coffee' && e.coffeeG != null) { this.coffee = e.coffeeG; this.weights.push({ t, coffee: e.coffeeG }); }
    if (e.type === 0x49) { this.info = { t, hex, text: asciiRuns(e.raw) }; }
    if (e.kind === 'state') {
      this.lastState = e.state; this.lastStateAt = t;
      if (e.state !== this.state) {
        this.states.push({ t, state: e.state, name: e.stateName });
        this._track(e, t);
        this.state = e.state;
      }
    }
    this._emit({ kind: e.kind, t, e });
  }
  _track(e, t) {
    const n = e.stateName;
    if (n === 'armed' || n === 'loading') this.run = { startT: t, brewingT: null, readyT: null, maxWater: 0, maxCoffee: 0, done: false };
    if (this.run && !this.run.done) {
      if (n === 'brewing' && this.run.brewingT == null) this.run.brewingT = t;
      if (TERMINAL.has(n) && this.run.brewingT != null) { // completion = the machine's own "ready" signal after real brewing
        this.run.readyT = t; this.run.done = true;
        for (const w of this.weights) { if (w.t >= this.run.startT) { this.run.maxWater = Math.max(this.run.maxWater, w.water ?? 0); this.run.maxCoffee = Math.max(this.run.maxCoffee, w.coffee ?? 0); } }
        this._emit({ kind: 'complete', t, run: this.run });
      }
    }
  }

  /** Phase 1. Same as the vendor app on connect: a4 (session start), then 0x56 (status/info request). Neither dispenses water. */
  async open() {
    await this.t.write(buildSessionStart());
    await sleep(500);
    await this.t.write(buildStatusQuery());
  }
  async requestInfo() { await this.t.write(buildStatusQuery()); }

  /** Phase 2. Load only (a4 → 0x56 → a6 → a8 → pours). Resolves {armed, state, acks} — never starts a brew. */
  async loadRecipe(recipe, { timeoutMs = 12000, log = () => {} } = {}) {
    const errs = validate(recipe);
    if (errs.length) throw new Error('الوصفة غير صالحة: ' + errs.join('؛ '));
    const [a4, a6, a8, pours] = buildLoadFrames(toProtocol(recipe));
    const seen = new Set(); const off = this.subscribe(ev => { if (ev.kind === 'ack') seen.add(ev.e.type); });
    const from = this.states.length;
    try {
      log('a4 جلسة'); await this.t.write(a4); await sleep(500);
      log('0x56 حالة'); await this.t.write(buildStatusQuery()); await sleep(2000);
      let tPours = 0;
      for (const [n, f] of [['a6 الجرعة', a6], ['a8 الحرارة', a8], [`0x${pours[3].toString(16)} الصبات`, pours]]) { log(n); if (f === pours) tPours = this.now() - this.t0; await this.t.write(f); await sleep(400); }
      const t0 = this.now();
      while (this.now() - t0 < timeoutMs) {
        // accepted only by an 'armed' status frame the machine sent AFTER the pours frame (an older one proves nothing)
        if (this.lastState === 0x1f && this.lastStateAt >= tPours) return { armed: true, state: this.lastState, acks: [...seen] };
        const bad = this.states.slice(from).find(s => ['no_water', 'no_beans'].includes(s.name));
        if (bad) return { armed: false, state: this.state, acks: [...seen], reason: bad.name };
        await sleep(150);
      }
      return { armed: false, state: this.state, acks: [...seen], reason: 'timeout' };
    } finally { off(); }
  }
}
