import { describe, expect, it } from 'vitest';
import { createRecipes } from './create';
import { shelf } from './knowledge';
import { labIceShare, rankReferences } from './refEngine';
import { ICE } from './brew';

const S = shelf();
const mk = (n: string, mode: 'hot' | 'iced', dose: number, cupMl?: number, iceShare?: number) => {
  const t = S.coffees.find(c => c.name.includes(n))!;
  return createRecipes({ target: t, coffees: S.coffees, recipes: S.recipes, tastings: [], uid: 'u', doseG: dose, mode, cupMl, iceShare });
};
describe('اختيار المختبر للثلج', () => {
  it('without references falls back to the general share, with a reason', () => {
    const l = labIceShare([]);
    expect(l.share).toBe(ICE.share);
    expect(l.why).toContain('التوزيع العام');
  });
  it('keeps the requested total and an explicit user share wins', () => {
    const a = mk('Lonya', 'iced', 20, 300)[0].params;
    expect(a.brewWaterMl + a.iceG).toBe(300);
    const b = mk('Lonya', 'iced', 20, 300, 0.5)[0].params;
    expect(b.iceG).toBe(150);
    expect(b.brewWaterMl + b.iceG).toBe(300);
  });
  it('alternatives always carry ≥2 concrete differences', () => {
    for (const n of ['Chelchele', 'Lonya', 'Mogiana']) for (const m of ['hot', 'iced'] as const)
      for (const c of mk(n, m, 18, 288).slice(1)) { expect(c.contrast!.points.length).toBeGreaterThanOrEqual(2); expect(c.contrast!.hypothesis).toContain('فرضية'); }
  });
});
