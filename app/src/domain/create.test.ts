import { describe, expect, it } from 'vitest';
import { createRecipes } from './create';
import { shelf } from './knowledge';
import { cupMl } from './brew';
import { difference } from './styles';
import { hasErrors, validate, type RecipeParams } from './recipe';
import { baseFor, rankReferences, type RefCoffee, type RefRecipe, type RefTasting } from './refEngine';

const S = shelf();
const C: Record<string, RefCoffee> = {
  mogiana: { id: 'mog', name: 'موجيانا (Mogiana)', roaster: 'Twelve Cups', country: 'البرازيل', process: 'مجففة', roast_level: 'متوسطة', altitude: '900-1200', flavor_notes: ['أزهار', 'لوز محمص', 'شوكولاتة خام'] },
  guji: { id: 'guji', name: 'قوجي (Guji)', roaster: 'Twelve Cups', country: 'إثيوبيا', region: 'قوجي', variety: 'هيرلوم', process: 'مجففة', roast_level: 'متوسطة', altitude: '1600-1850', flavor_notes: ['فاكهية', 'حلاوة'] },
  chel: { id: 'chel', name: 'شلشلي (Chelchele)', roaster: 'ضحى', country: 'إثيوبيا', process: 'مجففة', altitude: '1800', flavor_notes: ['توفي', 'توت', 'كاكاو'] },
  gent: { id: 'gent', name: 'جينتيانا (Gentiana)', roaster: 'آش (ASH)', country: 'كولومبيا', process: 'مغسولة', flavor_notes: ['خوخ', 'جريب فروت'] },
  kenya: { id: 'ke', name: 'Kenya Nyeri', country: 'Kenya', process: 'Washed', roast_level: 'Light', altitude: '1850' },
  lonya: { id: 'lon', name: 'لونيا غراندي (Lonya Grande)', roaster: 'Twelve Cups', country: 'بيرو', process: 'مجففة', variety: 'بوربون' },
};
const lonyaIced: RecipeParams = { schemaVersion: 1, mode: 'iced', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 20, brewWaterMl: 160, iceG: 140, postBrewWaterMl: 0, grindSize: 55, grindRpm: 80,
  pours: [{ volumeMl: 35, temperatureC: 91, flowMlS: 3, pattern: 'spiral', pauseAfterS: 34 }, { volumeMl: 69, temperatureC: 90, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 18 }, { volumeMl: 56, temperatureC: 89, flowMlS: 3, pattern: 'circular', pauseAfterS: 0 }] };
const house: RefRecipe[] = [{ id: 'h-lon', title: 'لونيا غراندي — مقترح', coffee_id: 'lon', source_type: 'xbloom_import', source_label: 'بيرو بارد', source_url: 'https://share-h5.xbloom.com/?id=mK3T', created_by: 'rano', params: lonyaIced }];
const tastings: RefTasting[] = [{ recipe_id: 'h-lon', user_id: 'rano', verdict: 'great', descriptors: ['حلوة'], created_at: '2026-12-06' }];
const coffees = [...Object.values(C), ...S.coffees];
const recipes = [...house, ...S.recipes];
const run = (c: RefCoffee, mode: 'hot' | 'iced', o: Partial<Parameters<typeof createRecipes>[0]> = {}) =>
  createRecipes({ target: c, coffees, recipes, tastings, uid: 'abu', doseG: 18, mode, iceShare: mode === 'iced' ? 0.4 : undefined, ...o });

describe('knowledge shelf', () => {
  it('keeps what was published and nothing else', () => {
    expect(S.recipes.length).toBe(24);
    for (const r of S.recipes) {
      expect(r.shelf?.link).toMatch(/^https:\/\/share-h5\.xbloom\.com\/\?id=/);
      expect(hasErrors(validate(r.params!))).toBe(false);
      if (r.params!.mode === 'iced' && !r.shelf!.iceKnown) expect(r.params!.iceG).toBe(0);   // unknown ice is never filled in
    }
  });
  it('an iced roaster recipe with no published ice keeps its hot water; the ice comes from the split', () => {
    const b = baseFor({ target: C.guji, coffees, recipes, tastings, uid: 'abu', doseG: 18, mode: 'iced', iceShare: 0.4 });
    expect(b.used[0].recipe.title).toBe('Ethiopia Guji - ICE');
    expect(b.params.brewWaterMl).toBe(153);
    expect(b.params.iceG).toBe(102);
  });
  it('a grind from another dripper is never voted', () => {
    const b = baseFor({ target: { id: 'x', name: 'Hambella test', country: 'إثيوبيا', process: 'مجففة' }, coffees, recipes: S.recipes.filter(r => r.shelf!.dripper === 'other'), tastings: [], uid: 'abu', doseG: 18, mode: 'iced' });
    expect(b.notes.join(' ')).toMatch(/الطحنة تقديرية/);
  });
  it('the same recipe saved twice counts once', () => {
    const dup = { ...house[0], id: 'h-lon-2' };
    const ranked = rankReferences(C.lonya, coffees, [...recipes, dup], tastings, 'abu', 'iced');
    expect(ranked.filter(r => r.recipe.id.startsWith('h-lon')).length).toBe(1);
  });
});

describe('createRecipes', () => {
  const cases: [string, RefCoffee, 'hot' | 'iced', Partial<Parameters<typeof createRecipes>[0]>?][] = [
    ['brazil hot', C.mogiana, 'hot'], ['brazil iced', C.mogiana, 'iced'], ['guji hot', C.guji, 'hot'], ['guji iced', C.guji, 'iced'],
    ['chelchele hot', C.chel, 'hot'], ['chelchele iced', C.chel, 'iced'], ['gentiana hot', C.gent, 'hot'], ['gentiana iced', C.gent, 'iced'],
    ['kenya hot', C.kenya, 'hot'], ['kenya iced', C.kenya, 'iced'],
    ['guji strong sweet cup', C.guji, 'hot', { goal: 'حلاوة أكثر', strength: 1, cupMl: 260 }],
    ['lonya iced custom split', C.lonya, 'iced', { doseG: 20, iceShare: 0.45, cupMl: 300 }],
  ];
  it.each(cases)('%s: 1–3 valid recipes, same amounts, really different', (_n, c, mode, o) => {
    const out = run(c, mode, o);
    expect(out.length).toBeGreaterThanOrEqual(1); expect(out.length).toBeLessThanOrEqual(3);
    expect(out[0].name).toBe('اختيار المعمل');
    const p0 = out[0].params;
    for (const x of out) {
      expect(hasErrors(validate(x.params))).toBe(false);
      expect(x.params.mode).toBe(mode);
      expect(x.params.doseG).toBe(p0.doseG);
      expect(x.params.brewWaterMl).toBe(p0.brewWaterMl);
      expect(x.params.iceG).toBe(p0.iceG);
      if (o?.cupMl) expect(cupMl(x.params)).toBe(o.cupMl);
    }
    for (let i = 1; i < out.length; i++) {
      expect(out[i].basis === 'trial' || out[i].basis === 'similar').toBe(true);
      expect(out[i].params.pours[0].volumeMl).toBeLessThanOrEqual(Math.round(out[i].params.brewWaterMl * 0.4) + 1);
      for (let j = 0; j < i; j++) expect(difference(out[i].params, out[j].params)).toBeGreaterThanOrEqual(2);
    }
  });
  it('the roaster recipe unchanged is called the original; a changed one is «built on» it', () => {
    expect(run(C.guji, 'hot')[0].basis).toBe('roaster_original');
    expect(run(C.guji, 'hot', { goal: 'حلاوة أكثر' })[0].basis).toBe('from_roaster');
    expect(run(C.guji, 'iced')[0].basis).toBe('from_roaster');          // ice completed → not the original
  });
  it('a tasting I loved is mine only: Rano gets her recipe, Abu does not', () => {
    const rano = run(C.lonya, 'iced', { uid: 'rano', doseG: 20, iceShare: 140 / 300 });
    expect(rano[0].basis).toBe('tried'); expect(rano[0].existingRecipeId).toBe('h-lon');
    const abu = run(C.lonya, 'iced', { uid: 'abu', doseG: 20, iceShare: 140 / 300 });
    expect(abu[0].basis).not.toBe('tried'); expect(abu[0].basis).not.toBe('from_tried');
  });
  it('no references → general start, honestly labelled', () => {
    const out = run(C.kenya, 'hot');
    expect(out[0].basis).toBe('trial'); expect(out[0].sources).toEqual([]);
  });
  it('the lab’s own amounts keep a whole-tenth ratio, so the machine and the xBloom app take them', () => {
    for (const c of Object.values(C)) for (const mode of ['hot', 'iced'] as const) for (const strength of [-1, 0, 1] as const) for (const x of run(c, mode, { strength })) {
      const w = x.params.pours.reduce((a, p) => a + p.volumeMl, 0); expect(w).toBe(x.params.brewWaterMl);
      if (!x.existingRecipeId) expect([x.key, c.name, mode, strength, w, (w * 10) % 18, x.derived.join()]).toEqual([x.key, c.name, mode, strength, w, 0, x.derived.join()]);
    }
  });
  it('strength is applied once: alternatives carry the pick cup, not a second 7 %', () => {
    const plain = run(C.guji, 'hot'), strong = run(C.guji, 'hot', { strength: 1 });
    expect(Math.abs(cupMl(strong[0].params) - cupMl(plain[0].params) * 0.93)).toBeLessThanOrEqual(5.5);   // a few ml to a whole-tenth ratio
    for (const x of strong) expect(cupMl(x.params)).toBe(cupMl(strong[0].params));
  });
});
