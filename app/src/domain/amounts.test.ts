import { describe, expect, it } from 'vitest';
import { createRecipes } from './create';
import { shelf } from './knowledge';
import { cupMl, iceShareOf } from './brew';
import type { RefCoffee, RefRecipe, RefTasting } from './refEngine';

const S = shelf();
const lon: RefCoffee = { id: 'lon', name: 'لونيا غراندي (Lonya Grande)', roaster: 'Twelve Cups', country: 'بيرو', process: 'مجففة', variety: 'بوربون' };
const coffees = [lon, ...S.coffees];
const recipes: RefRecipe[] = S.recipes;
const tastings: RefTasting[] = [];
const go = (uid: string, mode: 'hot' | 'iced', cup: number, dose: number, share?: number) =>
  createRecipes({ target: lon, coffees, recipes, tastings, uid, doseG: dose, mode, iceShare: share, cupMl: cup });

describe('explicit amounts are never moved by references, people or strength', () => {
  for (const uid of ['abu', 'rano']) for (const [mode, share] of [['iced', 0.4], ['iced', 0.47], ['hot', undefined]] as const) for (const strength of [-1, 0, 1] as const)
    it(`${uid} ${mode} share ${share ?? '-'} strength ${strength}: dose 20 g, cup 300 ml in every alternative`, () => {
      const out = createRecipes({ target: lon, coffees, recipes, tastings, uid, doseG: 20, mode, iceShare: share, cupMl: 300, strength });
      expect(out.length).toBeGreaterThan(0);
      for (const o of out) {
        expect(o.params.doseG).toBe(20);
        expect(cupMl(o.params)).toBeGreaterThanOrEqual(299); expect(cupMl(o.params)).toBeLessThanOrEqual(301);
        expect(o.params.mode).toBe(mode);
        if (share != null) expect(Math.abs(iceShareOf(o.params) - share)).toBeLessThan(0.03);
        const pours = o.params.pours.reduce((s, x) => s + x.volumeMl, 0);
        expect(pours).toBe(o.params.brewWaterMl);
      }
    });
  it('same amounts for two people with different tastings', () => {
    const t: RefTasting[] = S.recipes.slice(0, 3).map(r => ({ recipe_id: r.id, user_id: 'rano', verdict: 'great', descriptors: [], created_at: '2026-12-01' }));
    const a = createRecipes({ target: lon, coffees, recipes, tastings: t, uid: 'abu', doseG: 20, mode: 'iced', iceShare: 0.47, cupMl: 300 });
    const b = createRecipes({ target: lon, coffees, recipes, tastings: t, uid: 'rano', doseG: 20, mode: 'iced', iceShare: 0.47, cupMl: 300 });
    expect(cupMl(a[0].params)).toBe(cupMl(b[0].params));
    expect(a[0].params.iceG).toBe(b[0].params.iceG);
  });
});
void go;
