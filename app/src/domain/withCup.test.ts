import { describe, expect, it } from 'vitest';
import { blankRecipe } from './recipe';
import { cupMl, iceShareOf, toIced } from './brew';
import { withCup } from './refEngine';
import { requestTemplate } from './parse';

const hot = { ...blankRecipe({ mode: 'hot' }), doseG: 20, brewWaterMl: 320, pours: [{ volumeMl: 50, temperatureC: 93, flowMlS: 3, pattern: 'spiral' as const, pauseAfterS: 35 }, { volumeMl: 270, temperatureC: 93, flowMlS: 3.2, pattern: 'spiral' as const, pauseAfterS: 0 }] };

describe('withCup: same grams, different cup', () => {
  it('hot: dose stays, water and pours follow exactly', () => {
    const p = withCup(hot, 300);
    expect(p.doseG).toBe(20); expect(p.brewWaterMl).toBe(300); expect(p.pours.reduce((s, x) => s + x.volumeMl, 0)).toBe(300);
    expect(p.grindSize).toBe(hot.grindSize);
  });
  it('iced: cup and ice share are kept, pours match the hot water', () => {
    const ic = toIced(hot, 0.4);
    const p = withCup(ic, 360);
    expect(p.doseG).toBe(20); expect(cupMl(p)).toBe(360); expect(Math.abs(iceShareOf(p) - 0.4)).toBeLessThan(0.01);
    expect(p.pours.reduce((s, x) => s + x.volumeMl, 0)).toBe(p.brewWaterMl); expect(p.grindSize).toBe(ic.grindSize);
  });
  it('unchanged cup returns the same recipe', () => { expect(withCup(hot, 320)).toBe(hot); });
});

describe('assistant request carries a chosen ice split', () => {
  it('fixed split is written out and not left to the assistant', () => {
    const t = requestTemplate({ mode: 'iced', doseG: 20, brewWaterMl: 192, iceG: 128, iceShare: 0.4 });
    expect(t).toContain('192 مل ماء حار + 128 غ ثلج'); expect(t).toContain('40٪'); expect(t).not.toContain('أنت تقرره');
  });
});
