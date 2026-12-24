import { describe, expect, it } from 'vitest';
import { buildCancel, buildCommit, buildLoadFrames, crc16Kermit, toHex } from './protocol';
import { Session } from './session';
import { classifyState, sendBlock } from './status';
import { scaleView } from './scale';
import { deviceReport } from './report';
import { DEFAULT_RINSE, rinseRecipe, sanitizeRinse } from './rinse';
import type { Transport } from './transport';

// Byte-exact vs the ORIGINAL library (xbloom_ble.protocol.build_commit/start/cancel, from the vendor app's captures).
describe('brew-control frames', () => {
  it('match the original library byte for byte', () => {
    expect(toHex(buildCommit())).toBe('580101421f0c000000017fcf');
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
const ops = (tr: { written: Uint8Array[] }) => tr.written.map(f => f[3]);

describe('startBrew (FAKE transport: proves the logic only)', () => {
  it('refuses when nothing was armed by this session — writes nothing', async () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport);
    expect(await s.startBrew({ settleMs: 100 })).toMatchObject({ started: false, reason: 'not_armed' });
    tr.push(notif(0x57, [0x01]));
    expect(await s.startBrew({ settleMs: 100 })).toMatchObject({ started: false, reason: 'not_armed' });
    expect(tr.written).toHaveLength(0);
  });
  it('commit only, when the machine proceeds by itself (0x46 into a running brew would abort it)', async () => {
    const tr = rig(0x22); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    expect(await s.startBrew({ settleMs: 1500 })).toEqual({ started: true });
    expect(ops(tr)).toEqual([0x42]);
  });
  it('a stalled or silent machine never gets 0x46: that is its pause', async () => {
    for (const after of [0x1e, undefined]) {
      const tr = rig(after); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
      expect(await s.startBrew({ settleMs: 300 })).toEqual({ started: false, reason: 'unconfirmed' });
      expect(ops(tr)).toEqual([0x42]);
    }
  });
  it('a state hidden behind a water reading in the same packet is still seen', async () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    setTimeout(() => tr.push(Uint8Array.from([...notif(0x4b, f32(0)), ...notif(0x57, [0x22])])), 50);
    expect(await s.startBrew({ settleMs: 1000 })).toEqual({ started: true }); expect(s.lastState).toBe(0x22);
  });
  it('paused in the middle (0x1f) and resumed: still the same cup, finished once', () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport); const kinds: string[] = [];
    s.subscribe(e => { if (e.kind === 'complete' || e.kind === 'stopped') kinds.push(e.kind); });
    for (const x of [0x1f, 0x22, 0x3b]) tr.push(notif(0x57, [x])); const run = s.run;
    for (const x of [0x1f, 0x23, 0x24]) tr.push(notif(0x57, [x]));
    expect(s.run).toBe(run); expect(kinds).toEqual(['complete']);
  });
  it('machine refuses (no water): reported, and cancelled back to idle like the original CLI', async () => {
    const tr = rig(0x0c); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    expect(await s.startBrew({ settleMs: 1500 })).toMatchObject({ started: false, reason: 'no_water' });
    expect(ops(tr)).toEqual([0x42, 0x47]);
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
    for (const n of [0x01, 0x1f, 0x24, 0x41]) expect(classifyState(n).canLoad).toBe(true);   // «finished»: a load is attempted; it counts only if the machine answers armed
    for (const n of [0x1d, 0x1e, 0x22, 0x10, 0x23, 0x3b, 0x43, 0x25, 0x0c, 0x0f, 0x7a, null]) expect(classifyState(n as number | null).canLoad).toBe(false);
    expect(classifyState(0x41).hint).not.toContain('افصل');
    expect(classifyState(0x7a).ar).toBe('مشغول'); expect(classifyState(0x7a).group).toBe('unknown');
    expect(sendBlock(0x01)).toBeNull(); expect(sendBlock(0x41)).toBeNull(); expect(sendBlock(null)).toContain('الجهاز ما رد'); expect(sendBlock(0x3b)).toContain('شغّال'); expect(sendBlock(0x7a)).toContain('مشغول بشي ثاني');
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
    expect(scaleView(18.2, 1000, 1500, 0, 15)).toMatchObject({ state: 'live', net: 18.2, status: 'high', diff: 3.2 });
    expect(scaleView(118.8, 1000, 1500, 100, 18).status).toBe('over');
    expect(scaleView(119.0, 1000, 1500, 100, 18).status).toBe('over');
    expect(scaleView(119.1, 1000, 1500, 100, 18).status).toBe('high');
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

// Golden frames produced by the ORIGINAL library's build_load_frames for the rinse recipe (dose 6, grind 0, one 54 ml / 90 °C pour).
const RINSE_GOLDEN: Record<string, string[]> = {
  spiral: ['580101a41f1400000001b900000001000000bdd1', '580101a61f18000000010000000000000000060000003304', '580101a81f14000000010000dc420000b44221a1', '580101441f170000000108365a02000000001efe5ab427'],
  ring: ['580101a41f1400000001b900000001000000bdd1', '580101a61f18000000010000000000000000060000003304', '580101a81f14000000010000dc420000b44221a1', '580101441f170000000108365a01000000001efe5a64ad'],
  center: ['580101a41f1400000001b900000001000000bdd1', '580101a61f18000000010000000000000000060000003304', '580101a81f14000000010000dc420000b44221a1', '580101441f170000000108365a00010000001efe5a0eb3'],
};
describe('filter rinse = a normal recipe with the grinder off', () => {
  it('its load frames are byte-identical to the original library (grinder-off opcode 0x44, grind byte 0xFE, one pour)', () => {
    for (const pat of ['spiral', 'ring', 'center'] as const) {
      const f = buildLoadFrames(rinseRecipe({ ...DEFAULT_RINSE, pattern: pat }));
      expect(f.map(toHex)).toEqual(RINSE_GOLDEN[pat]);
      expect(f[3]![3]).toBe(0x44); expect(f.every(x => ![0x42, 0x46, 0x47].includes(x[3]!))).toBe(true);
    }
  });
  it('settings are clamped to what the protocol carries (ratio byte ≤ 255) and default to the person\'s own recipe', () => {
    expect(sanitizeRinse(null)).toEqual({ ml: 54, tempC: 90, pattern: 'spiral' });
    expect(sanitizeRinse({ ml: 9999, tempC: 500, pattern: 'x' as never })).toEqual({ ml: 150, tempC: 95, pattern: 'spiral' });
    expect(sanitizeRinse({ ml: NaN, tempC: 10 }).tempC).toBe(40);
    const f = buildLoadFrames(rinseRecipe({ ml: 150, tempC: 95, pattern: 'ring' })); expect(f[3]![f[3]!.length - 3]).toBe(250);   // ratio byte = 150/6×10
  });
});

describe('start is never repeated, and a run knows whether it is a rinse', () => {
  it('a second startBrew after the first was sent does nothing (slow answer, double tap, reconnect)', async () => {
    const tr = rig(); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    await s.startBrew({ settleMs: 100 }); const n = tr.written.length;
    expect(await s.startBrew({ settleMs: 100 })).toMatchObject({ started: false, reason: 'already_sent' });
    expect(tr.written).toHaveLength(n);
  });
  it('after a refusal (no water) the start may be retried', async () => {
    const tr = rig(0x0c); const s = new Session(tr as unknown as Transport); tr.push(notif(0x57, [0x1f]));
    expect(await s.startBrew({ settleMs: 1500 })).toMatchObject({ reason: 'no_water' });
    expect(s.run!.startSent).toBe(false);
  });
  it('a rinse run is tagged as such, completes on the machine\'s own ready, and is never mistaken for a brew', async () => {
    const tr = rig(); let t = 0; const s = new Session(tr as unknown as Transport, () => (t += 100)); const kinds: string[] = [];
    s.subscribe(e => { if (e.kind === 'complete') kinds.push(e.run.kind); });
    tr.write = async (b: Uint8Array) => { tr.written.push(b); if (b[3] === 0x44) setTimeout(() => tr.push(notif(0x57, [0x1f])), 20); };
    const res = await s.loadRecipe(rinseRecipe(), { kind: 'rinse', timeoutMs: 6000 });
    expect(res.armed).toBe(true); expect(s.run!.kind).toBe('rinse');
    tr.push(notif(0x57, [0x3b])); tr.push(notif(0x57, [0x24]));
    expect(kinds).toEqual(['rinse']);
  }, 15000);
  it('after a finished brew/rinse (state 0x41) the recipe is loaded but never reported armed: loadRecipe says so, and a forced start still sends the normal commit', async () => {
    const tr = rig(); let t = 0; const s = new Session(tr as unknown as Transport, () => (t += 100));
    tr.push(notif(0x57, [0x41]));
    const res = await s.loadRecipe(rinseRecipe(), { kind: 'brew', timeoutMs: 8000 });
    expect(res).toMatchObject({ armed: false, reason: 'loaded_unconfirmed' });
    expect(ops(tr)).not.toContain(0x42);
    s.forceArm('brew');
    const r = await s.startBrew({ settleMs: 100 });
    expect(ops(tr)).toContain(0x42);
    expect(r.started === true || r.reason === 'unconfirmed').toBe(true);
  }, 15000);
  it('a rinse right after a cup (state 0x41) starts too, and ends as a rinse when the machine is done', async () => {
    const tr = rig(); let t = 0; const s = new Session(tr as unknown as Transport, () => (t += 100));
    const kinds: string[] = []; s.subscribe(e => { if (e.kind === 'complete') kinds.push(e.run.kind); });
    tr.push(notif(0x57, [0x41]));
    expect(await s.loadRecipe(rinseRecipe(), { kind: 'rinse', timeoutMs: 8000 })).toMatchObject({ armed: false, reason: 'loaded_unconfirmed' });
    s.forceArm('rinse');
    await s.startBrew({ settleMs: 100 });
    expect(ops(tr)).toContain(0x42);
    for (const x of [0x22, 0x3b, 0x41]) tr.push(notif(0x57, [x]));
    expect(kinds).toEqual(['rinse']);
  }, 15000);
});
