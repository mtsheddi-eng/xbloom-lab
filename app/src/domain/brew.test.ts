import { describe, expect, it } from 'vitest';
import { cupMl, cupRatio, derive, ICE, iceShareOf, scale, setBrewWater, steps, toHot, toIced, withIceShare, yieldMl } from './brew';
import { hasErrors, validate, type RecipeParams } from './recipe';

const mk = (dose: number, water: number, n: number, o: Partial<RecipeParams> = {}): RecipeParams => {
  const bloom = Math.round(dose * 2.5);
  const rest = water - bloom; const each = Math.floor(rest / Math.max(1, n - 1));
  const pours = n === 1 ? [{ volumeMl: water, temperatureC: 93, flowMlS: 3.0, pattern: 'spiral' as const, pauseAfterS: 0 }]
    : Array.from({ length: n }, (_, i) => ({ volumeMl: i === 0 ? bloom : i === n - 1 ? rest - each * (n - 2) : each, temperatureC: 93 - i, flowMlS: i === 0 ? 3.0 : 3.5, pattern: (i % 2 ? 'circular' : 'spiral') as 'spiral', pauseAfterS: i === 0 ? 35 : 10 }));
  return { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: dose, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: 60, grindRpm: 80, pours, ...o };
};
const total = (p: RecipeParams) => p.pours.reduce((s, x) => s + x.volumeMl, 0);
const HOT = [mk(12, 192, 3), mk(15, 240, 4), mk(18, 288, 4), mk(18, 270, 5), mk(20, 320, 4), mk(25, 400, 6), mk(31, 465, 5), mk(16, 256, 1), mk(18, 300, 2)];

describe('every result keeps pours = machine water, and stays valid', () => {
  for (const p of HOT) it(`${p.doseG} g / ${p.brewWaterMl} ml / ${p.pours.length} pours`, () => {
    for (const q of [toIced(p), toIced(p, 0.3), toIced(p, 0.5), toHot(toIced(p)), scale(p, 10), scale(p, 31), scale(toIced(p), 25), derive(p, { mode: 'iced', cupMl: 600 }), derive(p, { cupMl: 600 })]) {
      expect(total(q)).toBe(q.brewWaterMl);
      expect(q.pours.every(x => x.volumeMl >= 10)).toBe(true);
      expect(hasErrors(validate(q))).toBe(false);
    }
  });
});

describe('hot → iced', () => {
  it('keeps the cup strength, splits 60/40, keeps the bloom, grinds finer', () => {
    const p = mk(18, 288, 4); const q = toIced(p);
    expect(q.mode).toBe('iced');
    expect(cupMl(q)).toBe(288);                 // same strength 1:16
    expect(q.brewWaterMl).toBe(173); expect(q.iceG).toBe(115);
    expect(q.pours[0]).toEqual(p.pours[0]);       // bloom untouched
    expect(q.grindSize).toBe(56);
    expect(q.pours.map(x => x.temperatureC)).toEqual(p.pours.map(x => x.temperatureC));
  });
  it('ice is never counted twice: machine water + ice = whole cup', () => {
    for (const p of HOT) { const q = toIced(p); expect(q.brewWaterMl + q.iceG).toBe(p.brewWaterMl); expect(total(q)).toBe(q.brewWaterMl); }
  });
  it('more or less ice keeps the cup and the bloom', () => {
    const q = toIced(mk(20, 320, 4));
    for (const s of [0.3, 0.35, 0.45, 0.5]) { const r = withIceShare(q, s); expect(cupMl(r)).toBe(320); expect(r.pours[0].volumeMl).toBe(q.pours[0].volumeMl); expect(Math.abs(iceShareOf(r) - s)).toBeLessThan(0.01); }
    expect(withIceShare(q, 0.9).iceG).toBe(Math.round(320 * ICE.max)); // capped at 50 %
  });
});

describe('iced → hot and round trips', () => {
  it('toHot(toIced(p)) gives the original back', () => {
    for (const p of HOT) {
      const back = toHot(toIced(p));
      expect(back.brewWaterMl).toBe(p.brewWaterMl); expect(back.grindSize).toBe(p.grindSize); expect(back.iceG).toBe(0);
      expect(back.pours[0].volumeMl).toBe(p.pours[0].volumeMl);
      back.pours.forEach((x, i) => expect(Math.abs(x.volumeMl - p.pours[i].volumeMl)).toBeLessThanOrEqual(2)); // two roundings; the app never chains them (derive starts from the original)
    }
  });
  it('switching many times from the original never drifts', () => {
    const p = mk(18, 288, 4);
    const once = derive(p, { mode: 'iced', doseG: 20 });
    let v = p; for (let i = 0; i < 11; i++) v = derive(p, { mode: i % 2 ? 'hot' : 'iced', doseG: 20 });
    expect(v).toEqual(once);
    expect(derive(p, { mode: 'hot' })).toBe(p); // nothing asked → the original itself
  });
  it('an iced original stays as written when viewed iced', () => {
    const iced = { ...mk(20, 190, 4), mode: 'iced' as const, iceG: 110 };
    expect(derive(iced, {})).toBe(iced);
    const hot = derive(iced, { mode: 'hot' });
    expect(hot.brewWaterMl).toBe(300); expect(hot.pours[0].volumeMl).toBe(iced.pours[0].volumeMl);
  });
});

describe('amounts', () => {
  it('grams and water move together, both ways', () => {
    const p = mk(18, 288, 4);
    expect(derive(p, { doseG: 20 }).brewWaterMl).toBe(320);
    expect(derive(p, { cupMl: 600 }).doseG).toBe(37.5 > 31 ? 31 : 37.5);
    expect(derive(p, { cupMl: 400 }).doseG).toBe(25);
  });
  it('iced: the whole cup (hot + ice) sets the grams', () => {
    const p = mk(18, 288, 4);
    const q = derive(p, { mode: 'iced', cupMl: 400 });
    expect(q.doseG).toBe(25); expect(cupMl(q)).toBe(400); expect(cupRatio(q)).toBe(16);
  });
  it('scaling an iced recipe scales the ice too', () => {
    const q = scale(toIced(mk(18, 288, 4)), 27);
    expect(q.brewWaterMl).toBe(260); expect(q.iceG).toBe(173); expect(cupRatio(q)).toBe(16);
  });
  it('dose stays within what the machine accepts', () => {
    expect(scale(mk(18, 288, 4), 50).doseG).toBe(31);
    expect(scale(mk(18, 288, 4), 0.2).doseG).toBe(1);
  });
  it('setBrewWater keeps the exact total even with tiny pours', () => {
    const p = mk(12, 150, 6);
    for (const w of [60, 61, 97, 150, 333]) expect(total({ ...p, pours: setBrewWater(p.pours, w, true), brewWaterMl: w })).toBe(w);
  });
});

describe('what ends up in the cup', () => {
  it('hot: water minus what the grounds keep', () => { expect(yieldMl(mk(18, 288, 4))).toBe(252); });
  it('iced: melted ice counts', () => { expect(yieldMl(toIced(mk(18, 288, 4)))).toBe(252); });
  it('iced steps start with the ice in the server', () => {
    const s = steps(toIced(mk(18, 288, 4)));
    expect(s[0]).toContain('115 g ثلج'); expect(s[2]).toContain('173 ml'); expect(s[2]).toContain('ترطيب البن \u200E45');
  });
});

describe('iced originals with their own split', () => {
  it('scaling keeps the original hot/ice split and grind', () => {
    const p = { ...mk(18, 135, 3), mode: 'iced' as const, iceG: 153, grindSize: 45 };
    const q = derive(p, { doseG: 24 });
    expect(q.grindSize).toBe(45); expect(cupMl(q)).toBe(384); expect(Math.abs(iceShareOf(q) - iceShareOf(p))).toBeLessThan(0.005);
    expect(q.pours.reduce((s, x) => s + x.volumeMl, 0)).toBe(q.brewWaterMl);
  });
  it('a chosen split is exact at any size', () => {
    const p = mk(18, 288, 4);
    for (const [cup, s] of [[400, 0.55], [600, 0.3], [250, 0.5]] as const) { const q = derive(p, { mode: 'iced', cupMl: cup, iceShare: s }); expect(q.iceG).toBe(cupMl(q) - Math.round(cupMl(q) * (1 - s))); }
  });
});
