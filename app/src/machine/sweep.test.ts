import { it, expect } from 'vitest';
import { toMachine } from './map';
import { ratioByte, buildLoadFrames } from './protocol';
import { shelf } from '../domain/knowledge';
import { createRecipes } from '../domain/create';
import { hasErrors, validate } from '../domain/recipe';
it('every recipe the lab makes is sent with a ratio that covers its water', () => {
  const S = shelf(); let n = 0, bad = 0, oldBad = 0, blocked: Record<string, number> = {};
  for (const c of S.coffees.slice(0, 60)) for (const mode of ['hot', 'iced'] as const) for (const doseG of [15, 16, 18, 20]) for (const cup of [undefined, 250, 233, 301]) for (const strength of [-1, 0, 1] as const)
    for (const x of createRecipes({ target: c, coffees: S.coffees, recipes: S.recipes, tastings: [], uid: 'u', doseG, mode, strength, cupMl: cup } as never)) {
      n++; const m = toMachine(x.params); if (!m.ok) { for (const b of m.blockers) blocked[b.replace(/\d+/g, '#')] = (blocked[b.replace(/\d+/g, '#')] ?? 0) + 1; continue; }
      const w = m.recipe!.pours.reduce((a, p) => a + p.ml, 0), r = ratioByte(m.recipe!); buildLoadFrames(m.recipe!);
      if (r * doseG / 10 < w - 1e-9 || r * doseG / 10 - w > doseG / 10 || w !== x.params.brewWaterMl || hasErrors(validate(x.params))) bad++;
      if (Math.round(w / doseG * 10) * doseG / 10 < w - 1e-9) oldBad++;
    }
  expect(n).toBeGreaterThan(500); expect(bad).toBe(0); expect(blocked).toEqual({}); expect(oldBad).toBeGreaterThan(0);   // the old rounding really was short here
}, 110000);
