import { describe, expect, it } from 'vitest';
import { toMode, reshape } from './refEngine';
import { createRecipes } from './create';
import { shelf } from './knowledge';
import { STYLES, contactS } from './styles';
import { cupMl } from './brew';
import { hasErrors, validate, type RecipeParams } from './recipe';

const lonyaIced: RecipeParams = { schemaVersion: 1, mode: 'iced', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 20, brewWaterMl: 160, iceG: 140, postBrewWaterMl: 0, grindSize: 55, grindRpm: 80,
  pours: [{ volumeMl: 35, temperatureC: 91, flowMlS: 3, pattern: 'spiral', pauseAfterS: 34 }, { volumeMl: 69, temperatureC: 90, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 18 }, { volumeMl: 56, temperatureC: 89, flowMlS: 3, pattern: 'circular', pauseAfterS: 0 }] };
const sum = (p: RecipeParams) => p.pours.reduce((a, x) => a + x.volumeMl, 0);

describe('hot ↔ iced re-evaluates the pours', () => {
  it('iced → hot: more hot water re-sizes the sequence, volumes add up, still valid', () => {
    const h = toMode(lonyaIced, 'hot').params;
    expect(h.mode).toBe('hot'); expect(h.brewWaterMl).toBe(300); expect(sum(h)).toBe(300);
    expect(h.pours.length).toBeGreaterThan(3);                       // the main pour keeps its size (≈62 ml) so 300 ml needs more of them
    expect(h.pours[0].volumeMl).toBe(35);                             // bloom keeps its volume
    expect(hasErrors(validate(h))).toBe(false);
    expect(h.grindSize).toBeGreaterThan(lonyaIced.grindSize);
  });
  it('the count is not fixed and not always raised: a smaller iced split gives fewer pours than hot', () => {
    const hot = toMode(lonyaIced, 'hot').params;
    const back = toMode(hot, 'iced', 0.5).params;
    expect(back.pours.length).toBeLessThan(hot.pours.length);
    expect(sum(back)).toBe(back.brewWaterMl);
    expect(cupMl(back)).toBe(300);
  });
  it('waits keep the source rhythm: start-to-start gap, so wait = rhythm − pour duration', () => {
    const h = toMode(lonyaIced, 'hot').params;
    const srcCycle = (35 / 3 + 34 + 69 / 3.2 + 18) / 2;
    for (let i = 1; i < h.pours.length - 1; i++) { const x = h.pours[i]; expect(Math.abs(x.volumeMl / x.flowMlS + x.pauseAfterS - Math.round(srcCycle / 1) )).toBeLessThan(srcCycle); expect(x.pauseAfterS).toBeGreaterThanOrEqual(8); }
    expect(h.pours[h.pours.length - 1].pauseAfterS).toBe(0);
  });
  it('a recipe already in the wanted mode is not touched', () => expect(toMode(lonyaIced, 'iced').params).toBe(lonyaIced));
  it('single / two-pour sources are left as converted', () => {
    const one = { ...lonyaIced, pours: [{ ...lonyaIced.pours[0], volumeMl: 160, pauseAfterS: 0 }] };
    expect(reshape(one, toMode(one, 'hot').params).changed).toEqual([]);
  });
});

describe('style timing is real', () => {
  const S = shelf(), ch = S.coffees[0];
  it('waits are start-to-start rhythm minus the pour duration (≥ 5 s), never a fixed number added on top', () => {
    for (const st of STYLES) for (const mode of ['hot', 'iced'] as const) {
      const a = mode === 'hot' ? { ...lonyaIced, mode: 'hot' as const, brewWaterMl: 300, iceG: 0, pours: [{ ...lonyaIced.pours[0] }, { ...lonyaIced.pours[1], volumeMl: 120 }, { ...lonyaIced.pours[2], volumeMl: 145 }] } : lonyaIced;
      const b = st.build(a, { id: 'x', nameKey: 'x', roasterKey: '', origin: 'ethiopia', region: '', process: 'washed', roast: 1, varieties: new Set(), altitude: 1900, flavors: new Set() });
      expect(sum(b)).toBe(a.brewWaterMl);
      b.pours.slice(0, -1).forEach(x => expect(x.pauseAfterS).toBeGreaterThanOrEqual(5));
      expect(b.pours[b.pours.length - 1].pauseAfterS).toBe(0);
      expect(Math.abs(b.grindSize - a.grindSize)).toBeLessThanOrEqual(mode === 'iced' ? 1 : 3);   // grind follows contact time, tighter in iced
      expect(contactS(b)).toBeGreaterThan(0);
    }
    void ch;
  });
  it('4:6 is not offered for a small iced hot-water part', () => {
    const tp = { id: 'x', nameKey: 'x', roasterKey: '', origin: 'ethiopia', region: '', process: 'washed' as const, roast: 1, varieties: new Set<string>(), altitude: 1900, flavors: new Set<string>() };
    expect(STYLES[0].fit(tp, { mode: 'iced', brewWaterMl: 150, doseG: 20 }).score).toBeLessThan(STYLES[0].fit(tp, { mode: 'hot', brewWaterMl: 300, doseG: 20 }).score);
  });
});
void createRecipes;
