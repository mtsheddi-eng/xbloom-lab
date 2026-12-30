// Transport-agnostic machine session: open, ask for info, load a recipe, collect REAL telemetry. No DOM, no Bluetooth API.
// Ported from the tested ble-test page. Loading only arms the machine. startBrew()/cancelBrew() exist but are gated on an armed recipe THIS session loaded,
// and the UI calls them only after an explicit confirmation.
import { buildCancel, buildCommit, buildLoadFrames, buildSessionStart, buildStatusQuery, toHex, type MRecipe } from './protocol';
import { asciiRuns, parseNotification, splitFrames, TERMINAL, type Notif } from './telemetry';
import type { Transport } from './transport';

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const MAX_FRAMES = 4000, MAX_WEIGHTS = 12000;

export type RunKind = 'brew' | 'rinse';
export interface Run { kind: RunKind; startSent: boolean; startT: number; brewingT: number | null; readyT: number | null; maxWater: number; maxCoffee: number; done: boolean; forced?: boolean; targetMl?: number; gap?: boolean }   // gap: the link dropped while it ran, so what we heard from it may have holes
export type SessionEvent =
  | { kind: 'disconnected' } | { kind: 'junk'; t: number; hex: string } | { kind: 'complete'; t: number; run: Run }
  | { kind: 'stopped'; t: number; run: Run }   // the machine went back to «ready» before the recipe's water was out
  | { kind: 'state' | 'water' | 'coffee' | 'ack' | 'other'; t: number; e: Notif };
export interface StartResult { started: boolean; reason?: 'not_armed' | 'already_sent' | 'no_water' | 'no_beans' | 'unconfirmed' }
/** a job the person walked away from: nothing more may be written for it */
export const ABORTED = 'aborted';
const live = (sig?: AbortSignal) => { if (sig?.aborted) throw new Error(ABORTED); };
export interface LoadResult { armed: boolean; acks: number[]; reason?: 'timeout' | 'no_water' | 'no_beans' | 'busy' | 'loaded_unconfirmed'; state: number | null }

export class Session {
  frames: { t: number; hex: string }[] = [];
  weights: { t: number; water?: number; coffee?: number }[] = [];   // REAL samples only
  states: { t: number; state: number; name: string; hex: string }[] = [];
  counts: Record<number, { n: number; lastHex: string; crcBad: number }> = {};
  state: number | null = null; lastState: number | null = null; lastStateAt = -1;
  water: number | null = null; coffee: number | null = null; waterAt = -1; coffeeAt = -1;
  info: { t: number; hex: string; text: string[] } | null = null;
  run: Run | null = null;
  runKind: RunKind = 'brew';   // what the NEXT armed recipe is: a coffee brew or the service rinse (a rinse is never an experiment)
  t0: number;
  private listeners = new Set<(e: SessionEvent) => void>();

  constructor(private t: Transport, private now: () => number = () => performance.now()) {
    this.t0 = this.now();
    t.onNotify(d => this.on(d));
    t.onDisconnect(() => { if (this.run && !this.run.done) this.run.gap = true; this.emit({ kind: 'disconnected' }); });
  }
  /** start a clean record (keeps the connection) */
  clear() { this.frames = []; this.weights = []; this.states = []; this.counts = {}; this.run = null; this.water = null; this.coffee = null; this.waterAt = -1; this.coffeeAt = -1; this.t0 = this.now(); this.lastState = null; this.lastStateAt = -1; this.state = null; }
  subscribe(fn: (e: SessionEvent) => void) { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private emit(e: SessionEvent) { for (const l of this.listeners) l(e); }
  nowT() { return this.now() - this.t0; }

  trace: ((hex: string) => void) | null = null;   // the technical log listens to what is sent
  private put(b: Uint8Array) { this.trace?.(toHex(b)); return this.t.write(b); }

  private on(packet: Uint8Array) { for (const f of splitFrames(packet)) this.onFrame(f); }
  private onFrame(data: Uint8Array) {
    const t = this.nowT(), e = parseNotification(data), hex = toHex(data);
    if (this.frames.length < MAX_FRAMES) this.frames.push({ t, hex });
    if (!e) { this.emit({ kind: 'junk', t, hex }); return; }
    const c = (this.counts[e.type] ??= { n: 0, lastHex: '', crcBad: 0 }); c.n++; c.lastHex = hex; if (!e.crcOk) c.crcBad++;
    if (e.kind === 'water' && e.waterG != null) { this.water = e.waterG; this.waterAt = t; this.keep({ t, water: e.waterG }); }
    if (e.kind === 'coffee' && e.coffeeG != null) { this.coffee = e.coffeeG; this.coffeeAt = t; this.keep({ t, coffee: e.coffeeG }); }
    if (e.type === 0x49) this.info = { t, hex, text: asciiRuns(e.raw) };
    if (e.kind === 'state') {
      this.lastState = e.state!; this.lastStateAt = t;
      if (e.state !== this.state) { this.states.push({ t, state: e.state!, name: e.stateName!, hex }); this.track(e, t); this.state = e.state!; }
    }
    this.emit({ kind: e.kind, t, e });
  }
  /** the newest readings always have room: when the list is full its older half goes */
  private keep(w: { t: number; water?: number; coffee?: number }) { if (this.weights.length >= MAX_WEIGHTS) this.weights.splice(0, MAX_WEIGHTS / 2); this.weights.push(w); }
  private newRun(kind: RunKind, t: number, more: Partial<Run> = {}): Run { this.weights = []; return { kind, startSent: false, startT: t, brewingT: null, readyT: null, maxWater: 0, maxCoffee: 0, done: false, targetMl: this.targetMl, ...more }; }
  private targetMl: number | undefined;   // the water of the recipe being loaded
  /** the most water of this cup. Not the last reading: lifting the cup puts the machine's counter back to 0 just before it says «done» (its log of 29 Dec) */
  private peak(r: Run) { return this.weights.reduce((m, w) => w.t >= (r.brewingT ?? Infinity) ? Math.max(m, w.water ?? 0) : m, 0); }
  private finish(r: Run, t: number) {
    r.readyT = t; r.done = true;
    for (const w of this.weights) if (w.t >= r.startT) { r.maxWater = Math.max(r.maxWater, w.water ?? 0); r.maxCoffee = Math.max(r.maxCoffee, w.coffee ?? 0); }
  }
  private track(e: Notif, t: number) {
    const n = e.stateName, had = this.run;
    // a start already sent for this recipe stays sent, even when the machine says «armed» late: a second start would stop a running cup
    // «armed» in the middle of a cup is a pause, not a new recipe: the same cup goes on (a real re-load makes its own run in loadRecipe)
    if (n === 'armed' && had && !had.done && had.brewingT != null) return;
    if ((n === 'armed' || n === 'loading') && !(had && !had.done && had.startSent && had.brewingT == null)) this.run = this.newRun(this.runKind, t);
    const r = this.run;
    if (r && !r.done) {
      if (n === 'brewing' && r.brewingT == null) r.brewingT = t;
      if (n && TERMINAL.has(n) && r.brewingT != null) {   // completion = the machine's own «ready» after REAL brewing
        // «done» is also what it says after a cancel: with the recipe's water not poured, this cup was stopped, not finished
        const cut = r.kind === 'brew' && !r.gap && r.targetMl != null && this.peak(r) < r.targetMl * .85;
        this.finish(r, t); this.emit({ kind: cut ? 'stopped' : 'complete', t, run: r });
      } else if (n === 'idle' && r.brewingT != null) {   // back to «ready» without saying «done»: all the water out = a finished cup, else it was stopped
        const whole = r.targetMl != null && this.peak(r) >= r.targetMl - 2;
        this.finish(r, t); this.emit({ kind: whole ? 'complete' : 'stopped', t, run: r });
      }
    }
  }

  /**
   * The machine often stays on its «cup» screen (still reporting brewing) until the cup is lifted, so its own «ready» can come
   * minutes late. Read-only check on what the machine REALLY sent: all the recipe's water is out (≥ target − 2 ml), no water
   * for 12 s, and the cup's weight steady (< 0.6 g change) for the last 8 s with fresh readings → the brew is over.
   * Marks the run done (readyT = when the cup became steady) and emits «complete» once. Sends nothing to the machine.
   */
  settle(targetMl: number): boolean {
    const r = this.run, t = this.nowT();
    if (!r || r.done || r.brewingT == null || this.water == null || this.water < targetMl - 2) return false;
    const ws = this.weights.filter(w => w.t >= r.brewingT!);
    const reached = ws.find(w => w.water != null && w.water >= this.water! - 0.4);   // when the water got to where it is now
    if (!reached || t - reached.t < 12000) return false;
    const cup = ws.filter(w => w.coffee != null);
    const tail = cup.filter(w => w.t >= t - 8000);
    if (tail.length < 4 || t - cup[cup.length - 1]!.t > 3000 || tail[0]!.t > t - 6500) return false;
    const v = tail.map(w => w.coffee!);
    if (Math.max(...v) - Math.min(...v) >= 0.6) return false;
    r.readyT = tail[0]!.t; r.done = true;
    for (const w of ws) { r.maxWater = Math.max(r.maxWater, w.water ?? 0); r.maxCoffee = Math.max(r.maxCoffee, w.coffee ?? 0); }
    this.emit({ kind: 'complete', t, run: r });
    return true;
  }

  /** Same as the vendor app on connect: a4 (session start), then 0x56 (status/info request). Neither dispenses water. */
  async open() { await this.put(buildSessionStart()); await sleep(500); await this.put(buildStatusQuery()); }
  async requestInfo() { await this.put(buildStatusQuery()); }

  /** Waits (up to ms) for any status frame — so the machine's state is known before anything is loaded. */
  async knownState(ms = 3500): Promise<number | null> {
    const t0 = this.now();
    if (this.lastState == null) { try { await this.requestInfo(); } catch { /* reported by the caller */ } }
    while (this.lastState == null && this.now() - t0 < ms) await sleep(100);
    return this.lastState;
  }

  /**
   * Start the brew the machine has armed: commit (0x42), and nothing else. ⚠️ Dispenses hot water: call ONLY after the person confirmed in the UI.
   * 0x46 is never sent: it used to follow a slow answer as «start», but it is the machine's PAUSE (XBRW, settled on hardware 2026-10-08), so it could freeze a running cup.
   * Refuses unless the machine reported «armed» for a recipe this session loaded and no brewing has begun.
   */
  async startBrew({ settleMs = 13000, signal }: { settleMs?: number; signal?: AbortSignal } = {}): Promise<StartResult> {
    const r = this.run;
    if (!r || r.done || r.brewingT != null || (this.lastState !== 0x1f && !r.forced)) return { started: false, reason: 'not_armed' };
    if (r.startSent) return { started: false, reason: 'already_sent' };   // a slow answer or a dropped link never re-sends the start
    r.startSent = true;
    const from = this.states.length;
    const acted = () => this.states.slice(from).find(s => ['starting', 'brewing', 'no_water', 'no_beans'].includes(s.name));
    const outcome = (): StartResult | null => {
      const a = acted(); if (!a) return null;
      return a.name === 'no_water' || a.name === 'no_beans' ? { started: false, reason: a.name } : { started: true };
    };
    // the machine checks water/beans right after commit; if it refused, cancel back to idle (what the original library's CLI does)
    const done = async (o: StartResult) => { if (o.reason === 'no_water' || o.reason === 'no_beans') { r.startSent = false; r.forced = false; await this.put(buildCancel()); } return o; };   // refused: whatever comes next starts with a fresh load
    live(signal);
    await this.put(buildCommit());
    const t0 = this.now();
    while (this.now() - t0 < settleMs) { const o = outcome(); if (o) return done(o); await sleep(150); }
    live(signal);
    return { started: false, reason: 'unconfirmed' };   // sent; the live screen follows the machine's real states
  }
  /** The recipe was sent while the machine still showed «finished»: treat it as loaded, so the start command (the same sequence as always) can follow. */
  forceArm(kind: RunKind = 'brew') { this.runKind = kind; this.run = this.newRun(kind, this.nowT(), { forced: true }); }
  /** Abort an armed/running brew (0x47). Only while a brew of ours is armed or running. */
  async cancelBrew(): Promise<boolean> {
    const r = this.run;
    if (!r || r.done || ![0x1f, 0x1e, 0x20, 0x22, 0x10, 0x23, 0x3b, 0x0c, 0x0f].includes(this.lastState ?? -1)) return false;
    await this.put(buildCancel()); return true;
  }

  /** Load only (a4 → 0x56 → a6 → a8 → pours). Never starts a brew. Accepted ONLY by an «armed» frame the machine sent after the pours frame. */
  async loadRecipe(recipe: MRecipe, { timeoutMs = 12000, log = () => undefined, kind = 'brew', signal }: { timeoutMs?: number; log?: (s: string) => void; kind?: RunKind; signal?: AbortSignal } = {}): Promise<LoadResult> {
    this.runKind = kind; this.targetMl = recipe.pours.reduce((a, p) => a + p.ml, 0);
    const [a4, a6, a8, pours] = buildLoadFrames(recipe) as [Uint8Array, Uint8Array, Uint8Array, Uint8Array];
    const seen = new Set<number>();
    const off = this.subscribe(ev => { if (ev.kind === 'ack') seen.add(ev.e.type); });
    const from = this.states.length;
    try {
      live(signal); log('a4'); await this.put(a4); await sleep(500);
      live(signal); log('0x56'); await this.put(buildStatusQuery()); await sleep(2000);
      let tPours = 0;
      for (const [n, f] of [['a6', a6], ['a8', a8], ['pours', pours]] as const) { live(signal); log(n); if (f === pours) tPours = this.nowT(); await this.put(f); await sleep(400); }
      const t0 = this.now();
      while (this.now() - t0 < timeoutMs) {
        live(signal);
        if (this.lastState === 0x1f && this.lastStateAt >= tPours) {
          // the machine may stay «armed» across a re-load without a state change: make sure the run is THIS recipe's, of the right kind
          if (!this.run || this.run.done || this.run.brewingT != null) this.run = this.newRun(kind, this.nowT());
          else { this.run.kind = kind; this.run.startSent = false; this.run.targetMl = this.targetMl; }
          return { armed: true, state: this.lastState, acks: [...seen] };
        }
        // after a finished brew / rinse the machine (0x41 / 0x24) takes the recipe but never reports «armed»: after a short wait the caller may start anyway
        // (a machine that answers our other frames but not the recipe itself did not take it: never start on top of that, it may still hold an older one)
        if ((this.lastState === 0x41 || this.lastState === 0x24) && this.now() - t0 > 2500 && (seen.has(0x41) || seen.has(0x44) || !(seen.has(0xa6) || seen.has(0xa8)))) return { armed: false, state: this.lastState, acks: [...seen], reason: 'loaded_unconfirmed' };
        const bad = this.states.slice(from).find(s => s.name === 'no_water' || s.name === 'no_beans');
        if (bad) return { armed: false, state: this.lastState, acks: [...seen], reason: bad.name as 'no_water' | 'no_beans' };
        await sleep(150);
      }
      return { armed: false, state: this.lastState, acks: [...seen], reason: 'timeout' };
    } finally { off(); }
  }
}
