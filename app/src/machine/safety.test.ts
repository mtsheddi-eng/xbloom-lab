import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ABORTED, Session } from './session';
import { rinseRecipe } from './rinse';
import type { Transport } from './transport';
import { crc16Kermit } from './protocol';

// Hot water only from a tap, once; a cup's end is never guessed. (Fake machine: proves the app's side.)
const n = (t: number, pl: number[]) => { const a = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...pl]; a[5] = a.length + 2; const c = crc16Kermit(Uint8Array.from(a)); return Uint8Array.from([...a, c & 255, c >> 8]); };
const f = (x: number) => [...new Uint8Array(new Float32Array([x]).buffer)];
const st = (x: number) => n(0x57, [x]);
function rig(onWrite: (op: number, push: (u: Uint8Array) => void) => void = () => undefined) {
  let cb: (d: Uint8Array) => void = () => undefined, off: () => void = () => undefined; const w: number[] = []; let t = 0;
  const tr: Transport = { name: 'x', deviceId: 'x', connected: true, connect: async () => undefined, disconnect: async () => undefined, onDisconnect: c => { off = c; }, onNotify: c => { cb = c; }, write: async b => { w.push(b[3]!); onWrite(b[3]!, cb); } };
  const s = new Session(tr, () => Date.now() + t), ev: string[] = []; s.subscribe(e => ev.push(e.kind));
  return { s, w, ev, push: (u: Uint8Array) => cb(u), drop: () => off(), skip: (ms: number) => { t += ms; } };
}
beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });

describe('a job that was left', () => {
  it('writes nothing after it is aborted, and never the start', async () => {
    const r = rig((op, push) => { if (op === 0x44) setTimeout(() => push(st(0x1f)), 20); }), ctl = new AbortController(); r.push(st(0x01));
    const p = r.s.loadRecipe(rinseRecipe(), { kind: 'rinse', signal: ctl.signal }).catch(e => (e as Error).message);
    await vi.advanceTimersByTimeAsync(700); ctl.abort(); await vi.advanceTimersByTimeAsync(20000);
    expect(await p).toBe(ABORTED); expect(r.w).toEqual([0xa4, 0x56]);
  });
  it('aborted while waiting for the start: reported as aborted, nothing more is sent', async () => {
    const r = rig(), ctl = new AbortController(); r.push(st(0x1f));
    const p = r.s.startBrew({ signal: ctl.signal }).catch(e => (e as Error).message); await vi.advanceTimersByTimeAsync(500); ctl.abort(); await vi.advanceTimersByTimeAsync(20000);
    expect(await p).toBe(ABORTED); expect(r.w).toEqual([0x42]);
  });
});
describe('one start per load', () => {
  it('a late «armed» after a forced start does not allow a second start', async () => {
    const r = rig(); r.push(st(0x41)); r.s.forceArm('rinse');
    const a = r.s.startBrew(); await vi.advanceTimersByTimeAsync(300); r.push(st(0x1f)); await vi.advanceTimersByTimeAsync(20000); await a;
    const k = r.w.length, b = r.s.startBrew(); await vi.advanceTimersByTimeAsync(20000); expect((await b).reason).toBe('already_sent'); expect(r.w.length).toBe(k);
  });
  it('refused (no water): the next start needs a fresh load', async () => {
    const r = rig((op, push) => { if (op === 0x42) setTimeout(() => push(st(0x0c)), 50); if (op === 0x47) setTimeout(() => push(st(0x01)), 50); });
    r.push(st(0x41)); r.s.forceArm(); const a = r.s.startBrew(); await vi.advanceTimersByTimeAsync(1000); expect((await a).reason).toBe('no_water');
    expect((await r.s.startBrew()).reason).toBe('not_armed'); expect(r.w).toEqual([0x42, 0x47]);
  });
  it('0x41: a machine that answers the other frames but not the recipe did not take it', async () => {
    const r = rig((op, push) => { if (op === 0xa6 || op === 0xa8) setTimeout(() => push(n(op, [1])), 10); }); r.push(st(0x41));
    const p = r.s.loadRecipe(rinseRecipe(), { kind: 'rinse' }); await vi.advanceTimersByTimeAsync(30000); expect(await p).toMatchObject({ armed: false, reason: 'timeout' });
  });
});
describe('how a cup ends', () => {
  const pour = (r: ReturnType<typeof rig>, ml: number) => { for (let i = 1; i <= ml; i++) { r.skip(100); r.push(n(0x4b, f(i * 1000))); } };
  const load = async (r: ReturnType<typeof rig>) => { const p = r.s.loadRecipe({ dose: 15, grind: 60, pours: [{ ml: 100, temp: 92 }] } as never); await vi.advanceTimersByTimeAsync(5000); return p; };
  const mk = () => rig((op, push) => { if (op === 0x41) setTimeout(() => push(st(0x1f)), 20); });
  it('back to «ready» with the water half out = stopped, not finished', async () => {
    const r = mk(); await load(r); r.push(st(0x3b)); pour(r, 40); r.push(st(0x01)); expect(r.ev).toContain('stopped'); expect(r.ev).not.toContain('complete'); expect(r.s.run!.done).toBe(true);
  });
  it('back to «ready» with all the water out = finished', async () => {
    const r = mk(); await load(r); r.push(st(0x3b)); pour(r, 100); r.push(st(0x01)); expect(r.ev).toContain('complete'); expect(r.s.run!.maxWater).toBe(100);
  });
  it('the cup lifted at once: the counter is 0 again before «done» (0x41 or idle), still a finished cup; lifted half way it is not', async () => {
    for (const [ml, end, want] of [[100, 0x41, 'complete'], [100, 0x01, 'complete'], [40, 0x41, 'stopped']] as const) {
      const r = mk(); await load(r); r.push(st(0x10)); pour(r, ml); r.skip(300); r.push(n(0x4b, f(0))); r.push(st(end));
      expect(r.ev.filter(k => k === 'complete' || k === 'stopped')).toEqual([want]); expect(r.s.run!.maxWater).toBe(ml);
    }
  });
  it('out of water mid-pour can be stopped', async () => {
    const r = mk(); await load(r); r.push(st(0x3b)); r.push(st(0x0c)); expect(await r.s.cancelBrew()).toBe(true);
  });
  it('a dropped link is remembered on the cup', async () => { const r = mk(); await load(r); r.push(st(0x3b)); r.drop(); expect(r.s.run!.gap).toBe(true); });
  it('readings are kept however long the connection lasted', async () => {
    const r = mk(); for (let i = 0; i < 13000; i++) { r.skip(100); r.push(n(0x15, f(1))); }
    await load(r); r.push(st(0x3b)); for (let i = 1; i <= 100; i++) { r.skip(300); r.push(n(0x4b, f(i * 1000))); r.push(n(0x15, f(i * .9))); }
    for (let i = 0; i < 100; i++) { r.skip(300); r.push(n(0x15, f(90))); }
    expect(r.s.settle(100)).toBe(true); expect(r.s.run!.maxWater).toBe(100);
  });
});
