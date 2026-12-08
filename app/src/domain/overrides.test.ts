import { describe, expect, it } from 'vitest';
import { applyOverrides, editsFrom } from './overrides';
import { generalBaseline, profileOf, withCup } from './refEngine';
import { toIced } from './brew';
import { tune } from './tune';

const prof = profileOf({ id: 'e', name: 'Guji', country: 'إثيوبيا', process: 'مغسولة', roast_level: 'فاتحة', flavor_notes: ['توت'] });
const base = generalBaseline(prof, 18).params;
const sum = (p: { pours: { volumeMl: number }[] }) => p.pours.reduce((s, x) => s + x.volumeMl, 0);

describe('hand edits on «حضّر»', () => {
  it('a recipe with vibration keeps it through hand edits and a water change', () => {
    const vib = { ...base, pours: base.pours.map((x, i) => i === 1 ? { ...x, vibrateBefore: true, vibrateAfter: true } : x) };
    const e = editsFrom(vib, { ...vib, pours: vib.pours.map(x => ({ ...x, temperatureC: 92 })) }, null);
    const after = applyOverrides(withCup(vib, 330), e.overrides).params;
    expect(after.pours[1].vibrateBefore).toBe(true); expect(after.pours[1].vibrateAfter).toBe(true); expect(after.pours[0].vibrateBefore).toBeUndefined();
  });
  it('grind + temperature typed by hand survive a water change; pours re-split to the new water', () => {
    const shown = base;
    const typed = { ...shown, grindSize: 60, pours: shown.pours.map(x => ({ ...x, temperatureC: 92, flowMlS: 3.4 })) };
    const e = editsFrom(shown, typed, null);
    expect(e.amount).toBeUndefined();
    const after = applyOverrides(withCup(base, 340), e.overrides).params;
    expect(after.grindSize).toBe(60); expect(after.pours.every(x => x.temperatureC === 92 && x.flowMlS === 3.4)).toBe(true);
    expect(after.brewWaterMl).toBe(340); expect(sum(after)).toBe(340); expect(after.doseG).toBe(18);
  });
  it('typed edits win over a later taste, and nothing is applied twice', () => {
    const e = editsFrom(base, { ...base, grindSize: 60 }, null);
    const t = tune(base, { coffee: prof, goal: 'قوام أعلى' }).params;           // taste wants a finer grind
    expect(applyOverrides(t, e.overrides).params.grindSize).toBe(60);
    expect(applyOverrides(applyOverrides(t, e.overrides).params, e.overrides).params).toEqual(applyOverrides(t, e.overrides).params);
  });
  it('a changed pour total becomes the water; the grams stay', () => {
    const typed = { ...base, pours: base.pours.map((x, i) => i === 1 ? { ...x, volumeMl: x.volumeMl + 20 } : x) };
    const e = editsFrom(base, typed, null);
    expect(e.amount?.cup).toBe(base.brewWaterMl + 20); expect(e.amount?.dose).toBeUndefined();
  });
  it('hot → iced keeps a typed grind exactly and only suggests the usual iced step', () => {
    const e = editsFrom(base, { ...base, grindSize: 60 }, null);
    const r = applyOverrides(toIced(base, 0.4), e.overrides);
    expect(r.params.grindSize).toBe(60); expect(r.grindHint).toBe(56);
  });
  it('more water: a typed bloom keeps its size, the extra goes to the other pours', () => {
    const typed = { ...base, pours: base.pours.map((x, i) => i === 0 ? { ...x, volumeMl: 50 } : i === 1 ? { ...x, volumeMl: x.volumeMl - 5 } : x) };
    const e = editsFrom(base, typed, null);
    const r = applyOverrides(withCup(base, 400), e.overrides).params;
    expect(r.pours[0].volumeMl).toBe(50); expect(sum(r)).toBe(400);
  });
  it('a pour split that can\'t be sent at all falls back, other edits stay', () => {
    const typed = { ...base, grindSize: 61, pours: [...base.pours.slice(0, 3), { ...base.pours[3], volumeMl: base.pours[3].volumeMl - 60 }, { ...base.pours[3], volumeMl: 60 }] };
    const e = editsFrom(base, typed, null);
    const r = applyOverrides({ ...base, doseG: 1, brewWaterMl: 4, pours: base.pours.map(x => ({ ...x, volumeMl: 1 })) }, e.overrides);
    expect(r.dropped).toBe(true); expect(r.params.grindSize).toBe(61);
  });
});
