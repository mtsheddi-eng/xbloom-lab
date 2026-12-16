import { describe, expect, it } from 'vitest';
import { buildCancel, buildCommit, buildLoadFrames, buildStart, crc16Kermit, toHex } from './protocol';
import { Session } from './session';
import { classifyState, sendBlock } from './status';
import { scaleView } from './scale';
import { deviceReport } from './report';
import type { Transport } from './transport';

// Byte-exact vs the ORIGINAL library (xbloom_ble.protocol.build_commit/start/cancel, from the vendor app's captures).
describe('brew-control frames', () => {
  it('match the original library byte for byte', () => {
    expect(toHex(buildCommit())).toBe('580101421f0c000000017fcf');
    expect(toHex(buildStart())).toBe('580101469e0c0000000180a1');
    expect(toHex(buildCancel())).toBe('580101479e0c00000001553e');
  });
  it('are only ever produced by their own builders: load frames never carry them', () => {
    const f = buildLoadFrames({ dose: 16, grind: 60, pours: [{ ml: 50, temp: 93 }, { ml: 200, temp: 92 }] });
    expect(f.map(x => x[3])).toEqual([0xa4, 0xa6, 0xa8, 0x41]);
  });
});

const notif = (t: number, payload: number[]) => { const b = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...payload]; b[5] = b.length + 2; const c = crc16Kermit(Uint8Array.from(b)); return Uint8Array.from([...b, c & 255, c >> 8]); };
const f32 = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)];
/** after a commit/start the fake machine answers with the given states (undefined = stays silent) */
function rig(afterCommit?: number, afterStart?: number) {
  const written: Uint8Array[] = []; let cb: (d: Uint8Array) => void = () => undefined;
  const tr = { written, name: 'X', deviceId: 'x', connected: true, onNotify: (f: (d: Uint8Array) => void) => { cb = f; }, onDisconnect: () => undefined, push: (d: Uint8Array) => cb(d),
    connect: async () => undefined, disconnect: async () => undefined,
    write: async (b: Uint8Array) => { written.push(b); if (b[3] === 0x42 && afterCommit != null) setTimeout(() => cb(notif(0x57, [afterCommit])), 20); if (b[3] === 0x46 && afterStart != null) setTimeout(() => cb(notif(0x57, [afterStart])), 20); } };
  return tr;
}
const armed = () => { const tr = rig(); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f])); return { tr, s }; };
const ops = (tr: { written: Uint8Array[] }) => tr.written.map(f => f[3]);

describe('startBrew (FAKE transport: proves the logic only)', () => {
  it('refuses when nothing was armed by this session — writes nothing', async () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport);
    expect(await s.startBrew({ settleMs: 100, nudgeMs: 100 })).toMatchObject({ started: false, reason: 'not_armed' });
    tr.push(notif(0x57, [0x01]));
    expect(await s.startBrew({ settleMs: 100, nudgeMs: 100 })).toMatchObject({ started: false, reason: 'not_armed' });
    expect(tr.written).toHaveLength(0);
  });
  it('commit only, when the machine proceeds by itself (0x46 into a running brew would abort it)', async () => {
    const tr = rig(0x22); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    expect(await s.startBrew({ settleMs: 1500, nudgeMs: 300 })).toEqual({ started: true, sentStart: false });
    expect(ops(tr)).toEqual([0x42]);
  });
  it('commit, then 0x46 only if it stalls in awaiting-confirm', async () => {
    const tr = rig(0x1e, 0x3b); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    expect(await s.startBrew({ settleMs: 300, nudgeMs: 1500 })).toEqual({ started: true, sentStart: true });
    expect(ops(tr)).toEqual([0x42, 0x46]);
  });
  it('machine refuses (no water): reported, and cancelled back to idle like the original CLI', async () => {
    const tr = rig(0x0c); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    expect(await s.startBrew({ settleMs: 1500, nudgeMs: 300 })).toMatchObject({ started: false, reason: 'no_water' });
    expect(ops(tr)).toEqual([0x42, 0x47]);
  });
  it('silent machine: both frames sent, reported as unconfirmed (never as started)', async () => {
    const { tr, s } = armed();
    expect(await s.startBrew({ settleMs: 200, nudgeMs: 200 })).toEqual({ started: false, reason: 'unconfirmed', sentStart: true });
    expect(ops(tr)).toEqual([0x42, 0x46]);
  });
  it('cannot start twice once brewing began', async () => {
    const tr = rig(0x3b); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    await s.startBrew({ settleMs: 1500 }); tr.written.length = 0;
    expect(await s.startBrew({ settleMs: 100 })).toMatchObject({ reason: 'not_armed' }); expect(tr.written).toHaveLength(0);
  });
  it('cancelBrew only while a brew of ours is armed/running', async () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport);
    tr.push(notif(0x57, [0x3b])); expect(await s.cancelBrew()).toBe(false);          // brewing something we did not load (e.g. a filter rinse)
    tr.push(notif(0x57, [0x1f])); expect(await s.cancelBrew()).toBe(true);
    expect(ops(tr)).toEqual([0x47]);
  });
});

describe('device states', () => {
  it('only idle/armed accept a recipe; every other state is explained, unknown ones are never acted on', () => {
    for (const n of [0x01, 0x1f]) expect(classifyState(n).canLoad).toBe(true);
    for (const n of [0x1d, 0x1e, 0x22, 0x10, 0x23, 0x3b, 0x43, 0x25, 0x24, 0x41, 0x0c, 0x0f, 0x7a, null]) expect(classifyState(n as number | null).canLoad).toBe(false);
    expect(classifyState(0x41).hint).toContain('افصل كهرباء');
    expect(classifyState(0x7a).ar).toContain('0x7a'); expect(classifyState(0x7a).group).toBe('unknown');
    expect(sendBlock(0x01)).toBeNull(); expect(sendBlock(null)).toContain('لا نعرف'); expect(sendBlock(0x41)).toContain('اكتمل');
  });
  it('a filter rinse / self-check is never logged as a brew: a run exists only after OUR load armed the machine', () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport); const done: unknown[] = [];
    s.subscribe(e => { if (e.kind === 'complete') done.push(e); });
    for (const st of [0x7a, 0x3b, 0x3b, 0x24, 0x41, 0x01]) tr.push(notif(0x57, [st]));
    expect(s.run).toBeNull(); expect(done).toHaveLength(0);
  });
});

describe('scale', () => {
  it('shows only real readings; zero is an app-side subtraction; target compares the net value', () => {
    expect(scaleView(null, -1, 0, 0, 15).state).toBe('none');
    expect(scaleView(18.2, 1000, 1500, 0, 15)).toMatchObject({ state: 'live', net: 18.2, status: 'over', diff: 3.2 });
    expect(scaleView(118.2, 1000, 1500, 100, 18)).toMatchObject({ net: 18.2, status: 'ok' });
    expect(scaleView(10, 1000, 1500, 0, 15).status).toBe('under');
    expect(scaleView(10, 1000, 9000, 0, null).state).toBe('stale');
  });
});

describe('device report', () => {
  it('lists real states with their raw frames and the frame types, and says when no weight arrived', () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport);
    tr.push(notif(0x57, [0x7a])); tr.push(notif(0x4b, f32(1000)));
    const r = deviceReport(s, { name: 'XBLOOM-1' });
    expect(r).toContain('0x7a'); expect(r).toContain('unknown_0x7a'); expect(r).toContain('0x4b: 1'); expect(r).toContain('لم تصل أي قراءة');
  });
});
