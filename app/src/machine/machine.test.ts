import { describe, expect, it } from 'vitest';
import golden from './golden.json';
import { ratioByte, buildLoadFrames, buildSessionStart, buildStatusQuery, crc16Kermit, fromHex, toHex, type MRecipe } from './protocol';
import { parseNotification } from './telemetry';
import { toMachine } from './map';
import { planOf, plannedWaterAt, progressOf } from './plan';
import { Session } from './session';
import type { Transport } from './transport';
import { blankRecipe, type RecipeParams } from '../domain/recipe';
import { createRecipes } from '../domain/create';
import { shelf } from '../domain/knowledge';

// The golden vectors were produced by the ORIGINAL xbloom-ble Python library (xbloom_ble/protocol.py, telemetry.py).
type GRecipe = { dose_g: number; grind: number; stage_temps: [number, number]; pours: { ml: number; temp_c: number; pattern: 'spiral' | 'ring' | 'center'; agitation?: boolean; pause_s: number; rpm: number; flow_ml_s: number }[] };
const toProto = (r: GRecipe): MRecipe => ({ dose: r.dose_g, grind: r.grind, stage_temps: r.stage_temps, pours: r.pours.map(p => ({ ml: p.ml, temp: p.temp_c, pattern: p.pattern, agitation: !!p.agitation, pause: p.pause_s, rpm: p.rpm, flow: p.flow_ml_s })) });

describe('protocol is byte-identical to the original library', () => {
  it('CRC and fixed frames', () => {
    for (const [h, c] of golden.crc as [string, number][]) expect(crc16Kermit(fromHex(h))).toBe(c);
    expect(toHex(buildStatusQuery())).toBe(golden.status);
    expect(toHex(buildSessionStart())).toBe(golden.session);
  });
  it('load frames for 60 random recipes', () => {
    expect(golden.recipes.length).toBeGreaterThanOrEqual(40);
    let exact = 0, up = 0;
    for (const g of golden.recipes) {
      const r = toProto(g.recipe as unknown as GRecipe), mine = buildLoadFrames(r).map(toHex), tenths = r.pours.reduce((a, p) => a + Math.trunc(p.ml), 0) / Math.trunc(r.dose) * 10;
      if (tenths > 255) continue;   // blocked before it is ever sent
      if (Math.ceil(tenths - 1e-9) === (Math.abs(tenths % 1 - .5) < 1e-9 ? 2 * Math.round(tenths / 2) : Math.round(tenths))) { expect(mine).toEqual(g.frames); exact++; continue; }
      // the one deliberate difference: the original rounds the ratio DOWN here and the machine then never grinds. Only that byte (+1) and its CRC may differ
      const diff = mine.flatMap((h, i) => { const a = fromHex(h), b = fromHex((g.frames as string[])[i]!); expect(a.length).toBe(b.length); return [...a].map((x, j) => ({ d: x - b[j]!, tail: j >= a.length - 2, same: x === b[j] })).filter(x => !x.same); });
      expect(diff.filter(x => !x.tail).map(x => x.d)).toEqual([1]); up++;
    }
    expect(exact).toBeGreaterThan(5); expect(up).toBeGreaterThan(5);
  });
  it('the ratio byte always covers the pours (125 ml on 18 g was sent as 69 → 124.2 and the machine did not grind)', () => {
    for (const [ml, dose, want] of [[125, 18, 70], [250, 18, 139], [270, 18, 150], [240, 16, 150]] as const) expect(ratioByte({ dose, pours: [{ ml }] } as unknown as MRecipe)).toBe(want);
  });
  it('notifications decode like the original (state, water mg→g, coffee g, noise dropped, CRC ok)', () => {
    for (const n of golden.notifs) {
      const e = parseNotification(fromHex(n.hex))!;
      expect(e.crcOk).toBe(true);
      if (n.state != null) { expect(e.state).toBe(n.state); expect(e.stateName).toBe(n.name); }
      if (e.kind === 'water') expect(e.waterG).toBe(n.water);
      if (e.kind === 'coffee') expect(e.coffeeG).toBe(n.coffee);
    }
  });
});

const rp = (over: Partial<RecipeParams> = {}): RecipeParams => ({
  ...blankRecipe({ mode: 'hot' }), doseG: 16, brewWaterMl: 240, grindSize: 62, grindRpm: 100,
  pours: [
    { volumeMl: 45, temperatureC: 93, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 40, vibrateAfter: true },
    { volumeMl: 100, temperatureC: 91, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 10 },
    { volumeMl: 95, temperatureC: 90, flowMlS: 3.2, pattern: 'circular', pauseAfterS: 0 },
  ], ...over,
});

describe('our recipe → machine recipe', () => {
  it('maps patterns, agitation, rpm (first pour only) and keeps every amount', () => {
    const c = toMachine(rp()); expect(c.ok).toBe(true);
    const r = c.recipe!; expect(r.dose).toBe(16); expect(r.grind).toBe(62);
    expect(r.pours.map(p => p.ml)).toEqual([45, 100, 95]);
    expect(r.pours.map(p => p.pattern)).toEqual(['spiral', 'spiral', 'ring']);
    expect(r.pours.map(p => !!p.agitation)).toEqual([true, false, false]);
    expect(r.pours.map(p => p.rpm)).toEqual([100, 0, 0]);
    expect(buildLoadFrames(r).every(f => ![0x42, 0x46, 0x47].includes(f[3]!))).toBe(true);
  });
  it('blocks what cannot be carried faithfully, and says why (no silent changes)', () => {
    expect(toMachine(rp({ grindSize: 95 })).blockers.join()).toContain('الطحنة');
    expect(toMachine(rp({ doseG: 16.5 })).ok).toBe(false);
    const v = rp(); v.pours[1] = { ...v.pours[1]!, pattern: 'circular', vibrateBefore: true };
    expect(toMachine(v).ok).toBe(false);
  });
  it('dose above 18 g is not blocked and carries no warning (the device accepted 20 g; if it ever refuses, the refusal is shown then)', () => {
    const c = toMachine(rp({ doseG: 20, brewWaterMl: 300, pours: [{ volumeMl: 60, temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 30 }, { volumeMl: 120, temperatureC: 92, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 5 }, { volumeMl: 120, temperatureC: 91, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 0 }] }));
    expect(c.ok).toBe(true); expect(c.notes.join()).not.toContain('18');
  });
  it('recipes made by our own engine map without blockers (hot, grind within the grinder range)', () => {
    const S = shelf(); let n = 0, ok = 0;
    for (const cf of S.coffees.slice(0, 8)) for (const mode of ['hot', 'iced'] as const) {
      for (const c of createRecipes({ target: cf, coffees: S.coffees, recipes: S.recipes, tastings: [], uid: 'u', doseG: 16, mode })) { n++; if (toMachine(c.params).ok) ok++; }
    }
    expect(n).toBeGreaterThan(8); expect(ok / n).toBeGreaterThan(0.8);
  });
});

describe('plan / estimates', () => {
  it('plan totals and progress from the REAL water reading', () => {
    const P = rp(); const pl = planOf(P);
    expect(pl.totalMl).toBe(240); expect(pl.segs).toHaveLength(3);
    expect(plannedWaterAt(pl, 0)).toBe(0); expect(plannedWaterAt(pl, 1e6)).toBe(240);
    expect(progressOf(P, 20, 8, true)).toMatchObject({ pourIndex: 0, phase: 'pouring', remainingMl: 220 });
    expect(progressOf(P, 45, 20, false)).toMatchObject({ pourIndex: 1, phase: 'waiting' });
    expect(progressOf(P, 240, 100, false).phase).toBe('drawdown');
  });
});

const notif = (t: number, payload: number[]) => { const b = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...payload]; b[5] = b.length + 2; const c = crc16Kermit(Uint8Array.from(b)); return Uint8Array.from([...b, c & 255, c >> 8]); };
const f32 = (v: number) => [...new Uint8Array(new Float32Array([v]).buffer)];
function fake(armOnPours = true) {
  const written: Uint8Array[] = []; let cb: (d: Uint8Array) => void = () => undefined;
  const tr = { written, name: 'X', deviceId: 'x', connected: true, onNotify: (f: (d: Uint8Array) => void) => { cb = f; }, onDisconnect: () => undefined,
    push: (d: Uint8Array) => cb(d), connect: async () => undefined, disconnect: async () => undefined,
    write: async (b: Uint8Array) => { written.push(b); if (armOnPours && (b[3] === 0x41 || b[3] === 0x44)) setTimeout(() => cb(notif(0x57, [0x1f])), 20); } };
  return tr;
}
describe('session logic (FAKE transport: proves the logic only, not a real connection)', () => {
  const recipe = toMachine(rp()).recipe!;
  it('load order, never a brew opcode; accepted only by an armed frame AFTER the pours', async () => {
    const tr = fake(); const s = new Session(tr as unknown as Transport);
    tr.push(notif(0x57, [0x1f]));   // an older armed frame proves nothing
    const res = await s.loadRecipe(recipe, { timeoutMs: 6000 });
    expect(tr.written.map(f => f[3])).toEqual([0xa4, 0x56, 0xa6, 0xa8, 0x41]);
    expect(res.armed).toBe(true);
  }, 15000);
  it('no armed frame after the pours → not accepted', async () => {
    const tr = fake(false); const s = new Session(tr as unknown as Transport);
    tr.push(notif(0x57, [0x1f]));
    const res = await s.loadRecipe(recipe, { timeoutMs: 1200 });
    expect(res.armed).toBe(false); expect(res.reason).toBe('timeout');
  }, 15000);
  it('completion needs REAL brewing, then the machine\'s own ready; only real weights are kept', () => {
    const tr = fake(); let t = 0; const s = new Session(tr as unknown as Transport, () => (t += 100)); const done: unknown[] = [];
    s.subscribe(e => { if (e.kind === 'complete') done.push(e); });
    tr.push(notif(0x4b, f32(-3)));                       // noise → dropped
    tr.push(notif(0x57, [0x1f])); tr.push(notif(0x57, [0x24]));
    expect(done).toHaveLength(0);                         // ready without brewing ≠ complete
    tr.push(notif(0x57, [0x1f])); tr.push(notif(0x57, [0x3b]));
    tr.push(notif(0x4b, f32(60000))); tr.push(notif(0x15, f32(12.5)));
    tr.push(notif(0x57, [0x24]));
    expect(done).toHaveLength(1); expect(s.weights).toHaveLength(2); expect(s.water).toBe(60); expect(s.run!.maxWater).toBe(60);
  });
  it('«done» after a cancel (0x41 with the water not poured) is a stopped cup, never a finished one', async () => {
    for (const [water, want] of [[null, 'stopped'], [40, 'stopped'], [190, 'stopped'], [239, 'complete']] as const) {
      const tr = fake(); let t = 0; const s = new Session(tr as unknown as Transport, () => (t += 100)); const kinds: string[] = [];
      s.subscribe(e => { if (e.kind === 'complete' || e.kind === 'stopped') kinds.push(e.kind); });
      void s.loadRecipe(recipe, { timeoutMs: 300 }).catch(() => {});
      await new Promise(r => setTimeout(r, 5));
      tr.push(notif(0x57, [0x1f])); tr.push(notif(0x57, [0x3b])); if (water != null) tr.push(notif(0x4b, f32(water * 1000))); tr.push(notif(0x57, [0x41]));
      expect([water, ...kinds]).toEqual([water, want]);
    }
  });
  it('settle: ends the brew from real readings (all water out, cup steady) — not before', () => {
    const tr = fake(); let t = 0; const s = new Session(tr as unknown as Transport, () => t); const done: unknown[] = [];
    s.subscribe(e => { if (e.kind === 'complete') done.push(e); });
    const at = (ms: number, f: Uint8Array) => { t = ms; tr.push(f); };
    at(0, notif(0x57, [0x1f])); at(100, notif(0x57, [0x3b]));
    for (let i = 0; i <= 20; i++) at(200 + i * 1000, notif(0x4b, f32(i * 12000)));       // pours up to 240 ml
    for (let i = 0; i < 30; i++) at(21000 + i * 500, notif(0x15, f32(150 + Math.min(i, 16) * 2)));   // cup fills, then steady at 182
    t = 25000; expect(s.settle(240)).toBe(false);                                        // cup still filling
    expect(s.settle(250)).toBe(false);                                                    // not all the water out
    t = 37000; expect(s.settle(240)).toBe(true); expect(done).toHaveLength(1);
    expect(s.settle(240)).toBe(false); expect(done).toHaveLength(1);                     // once
  });
});
