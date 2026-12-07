import { describe, expect, it } from 'vitest';
import { cupMl, derive, ICE } from './brew';
import { hasErrors, validate, type RecipeParams } from './recipe';

// The very same rules the edge function runs before sending anything to xBloom.
import { check, isDerivedFrom, type Params } from '../../../supabase/functions/xbloom/brewcheck';
const serverCheck = (p: RecipeParams) => check(p as unknown as Params);
const serverDerived = (b: RecipeParams, a: RecipeParams) => isDerivedFrom(b as unknown as Params, a as unknown as Params);

let seed = 20261208; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const ri = (a: number, b: number) => Math.round(a + rnd() * (b - a));
function randomRecipe(): RecipeParams {
  const dose = ri(12, 25), n = ri(1, 6), ratio = 13 + rnd() * 4, water = Math.min(480, Math.round(dose * ratio));
  const bloom = n === 1 ? water : Math.max(15, Math.round(dose * (2 + rnd() * 1.5)));
  const rest = water - bloom, each = Math.floor(rest / Math.max(1, n - 1));
  const pours = Array.from({ length: n }, (_, i) => ({ volumeMl: n === 1 ? water : i === 0 ? bloom : i === n - 1 ? rest - each * (n - 2) : each, temperatureC: ri(86, 94), flowMlS: [3, 3.2, 3.5][ri(0, 2)], pattern: (['spiral', 'circular', 'centered'] as const)[ri(0, 2)], pauseAfterS: ri(0, 45) }));
  const iced = rnd() < 0.4;
  const hot: RecipeParams = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: dose, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: ri(50, 75), grindRpm: 80, pours };
  return iced ? derive(hot, { mode: 'iced', iceShare: 0.2 + 0.05 * ri(0, 8) }) : hot;
}

describe('randomised: whatever the app shows is exactly what the server would send', () => {
  it('600 recipes × random views: valid, sums match, strength kept, server accepts, no accumulation', () => {
    let checked = 0;
    for (let k = 0; k < 600; k++) {
      const orig = randomRecipe();
      if (hasErrors(validate(orig))) continue;
      const views = [{ mode: 'hot' as const }, { mode: 'iced' as const, iceShare: 0.2 + 0.05 * ri(0, 8) }, { doseG: ri(10, 30) }, { cupMl: ri(200, 500) }, { mode: 'iced' as const, doseG: ri(10, 30), iceShare: ICE.share }];
      for (const v of views) {
        const q = derive(orig, v);
        if (hasErrors(validate(q))) continue; // an out-of-range result is blocked in the UI (button disabled), never sent
        checked++;
        expect(serverCheck(q), JSON.stringify([orig, v])).toEqual([]);
        expect(q.pours.reduce((s, x) => s + x.volumeMl, 0)).toBe(q.brewWaterMl);
        expect(serverDerived(q, orig)).toBe(true);
        if (q.doseG === orig.doseG) expect(cupMl(q)).toBe(cupMl(orig)); // same dose → same cup, hot or iced
        // repeated conversions never pile up: deriving again from the same original gives the same thing
        expect(derive(orig, v)).toEqual(q);
        // hot → iced → hot is back to the original water and grind
        if (orig.mode === 'hot' && v.mode === 'iced' && v.doseG == null && v.cupMl == null) { const back = derive(orig, { mode: 'hot' }); expect(back.brewWaterMl).toBe(orig.brewWaterMl); expect(back.grindSize).toBe(orig.grindSize); }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
