// Transport-agnostic machine session: open, ask for info, load a recipe, collect REAL telemetry. No DOM, no Bluetooth API.
// Ported from the tested ble-test page; LOAD-ONLY — nothing here can start, commit or cancel a brew.
import { buildLoadFrames, buildSessionStart, buildStatusQuery, toHex, type MRecipe } from './protocol';
import { asciiRuns, parseNotification, TERMINAL, type Notif } from './telemetry';
import type { Transport } from './transport';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const MAX_FRAMES = 4000, MAX_WEIGHTS = 12000;

export interface Run { startT: number; brewingT: number | null; readyT: number | null; maxWater: number; maxCoffee: number; done: boolean }
export type SessionEvent =
  | { kind: 'disconnected' } | { kind: 'junk'; t: number; hex: string } | { kind: 'complete'; t: number; run: Run }
  | { kind: 'state' | 'water' | 'coffee' | 'ack' | 'other'; t: number; e: Notif };
export interface LoadResult { armed: boolean; acks: number[]; reason?: 'timeout' | 'no_water' | 'no_beans' | 'busy'; state: number | null }

export class Session {
  frames: { t: number; hex: string }[] = [];
  weights: { t: number; water?: number; coffee?: number }[] = [];   // REAL samples only
  states: { t: number; state: number; name: string }[] = [];
  counts: Record<number, { n: number; lastHex: string; crcBad: number }> = {};
  state: number | null = null; lastState: number | null = null; lastStateAt = -1;
  water: number | null = null; coffee: number | null = null; waterAt = -1;
  info: { t: number; hex: string; text: string[] } | null = null;
  run: Run | null = null;
  t0: number;
  private listeners = new Set<(e: SessionEvent) => void>();

  constructor(private t: Transport, private now: () => number = () => performance.now()) {
    this.t0 = this.now();
    t.onNotify(d => this.on(d));
    t.onDisconnect(() => this.emit({ kind: 'disconnected' }));
  }
  /** start a clean record (keeps the connection) */
  clear() { this.frames = []; this.weights = []; this.states = []; this.counts = {}; this.run = null; this.water = null; this.coffee = null; this.waterAt = -1; this.t0 = this.now(); this.lastState = null; this.lastStateAt = -1; this.state = null; }
  subscribe(fn: (e: SessionEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit(e: SessionEvent) { for (const l of this.listeners) l(e); }
  nowT() { return this.now() - this.t0; }

  private on(data: Uint8Array) {
    const t = this.nowT(), e = parseNotification(data), hex = toHex(data);
    if (this.frames.length < MAX_FRAMES) this.frames.push({ t, hex });
    if (!e) { this.emit({ kind: 'junk', t, hex }); return; }
    const c = (this.counts[e.type] ??= { n: 0, lastHex: '', crcBad: 0 }); c.n++; c.lastHex = hex; if (!e.crcOk) c.crcBad++;
    if (e.kind === 'water' && e.waterG != null) { this.water = e.waterG; this.waterAt = t; if (this.weights.length < MAX_WEIGHTS) this.weights.push({ t, water: e.waterG }); }
    if (e.kind === 'coffee' && e.coffeeG != null) { this.coffee = e.coffeeG; if (this.weights.length < MAX_WEIGHTS) this.weights.push({ t, coffee: e.coffeeG }); }
    if (e.type === 0x49) this.info = { t, hex, text: asciiRuns(e.raw) };
    if (e.kind === 'state') {
      this.lastState = e.state!; this.lastStateAt = t;
      if (e.state !== this.state) { this.states.push({ t, state: e.state!, name: e.stateName! }); this.track(e, t); this.state = e.state!; }
    }
    this.emit({ kind: e.kind, t, e });
  }
  private track(e: Notif, t: number) {
    const n = e.stateName;
    if (n === 'armed' || n === 'loading') this.run = { startT: t, brewingT: null, readyT: null, maxWater: 0, maxCoffee: 0, done: false };
    const r = this.run;
    if (r && !r.done) {
      if (n === 'brewing' && r.brewingT == null) r.brewingT = t;
      if (n && TERMINAL.has(n) && r.brewingT != null) {   // completion = the machine's own «ready» after REAL brewing
        r.readyT = t; r.done = true;
        for (const w of this.weights) if (w.t >= r.startT) { r.maxWater = Math.max(r.maxWater, w.water ?? 0); r.maxCoffee = Math.max(r.maxCoffee, w.coffee ?? 0); }
        this.emit({ kind: 'complete', t, run: r });
      }
    }
  }

  /** Same as the vendor app on connect: a4 (session start), then 0x56 (status/info request). Neither dispenses water. */
  async open() { await this.t.write(buildSessionStart()); await sleep(500); await this.t.write(buildStatusQuery()); }
  async requestInfo() { await this.t.write(buildStatusQuery()); }

  /** Waits (up to ms) for any status frame — so the machine's state is known before anything is loaded. */
  async knownState(ms = 3500): Promise<number | null> {
    const t0 = this.now();
    if (this.lastState == null) { try { await this.requestInfo(); } catch { /* reported by the caller */ } }
    while (this.lastState == null && this.now() - t0 < ms) await sleep(100);
    return this.lastState;
  }

  /** Load only (a4 → 0x56 → a6 → a8 → pours). Never starts a brew. Accepted ONLY by an «armed» frame the machine sent after the pours frame. */
  async loadRecipe(recipe: MRecipe, { timeoutMs = 12000, log = () => undefined }: { timeoutMs?: number; log?: (s: string) => void } = {}): Promise<LoadResult> {
    const [a4, a6, a8, pours] = buildLoadFrames(recipe) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    const seen = new Set<number>();
    const off = this.subscribe(ev => { if (ev.kind === 'ack') seen.add(ev.e.type); });
    const from = this.states.length;
    try {
      log('a4'); await this.t.write(a4); await sleep(500);
      log('0x56'); await this.t.write(buildStatusQuery()); await sleep(2000);
      let tPours = 0;
      for (const [n, f] of [['a6', a6], ['a8', a8], ['pours', pours]] as const) { log(n); if (f === pours) tPours = this.nowT(); await this.t.write(f); await sleep(400); }
      const t0 = this.now();
      while (this.now() - t0 < timeoutMs) {
        if (this.lastState === 0x1f && this.lastStateAt >= tPours) return { armed: true, state: this.lastState, acks: [...seen] };
        const bad = this.states.slice(from).find(s => s.name === 'no_water' || s.name === 'no_beans');
        if (bad) return { armed: false, state: this.lastState, acks: [...seen], reason: bad.name as 'no_water' | 'no_beans' };
        await sleep(150);
      }
      return { armed: false, state: this.lastState, acks: [...seen], reason: 'timeout' };
    } finally { off(); }
  }
}
