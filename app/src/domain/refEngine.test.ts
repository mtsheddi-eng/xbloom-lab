import { describe, expect, it } from 'vitest';
import { applyTweak, findSameCoffee, classifyProcess, classifyRoast, kindOf, profileOf, rankReferences, similarity, suggest, type RefCoffee, type RefRecipe, type RefTasting } from './refEngine';
import { hasErrors, validate, type RecipeParams } from './recipe';

// the household's real coffees (shape as stored)
const C: Record<string, RefCoffee> = {
  mogiana: { id: 'mogiana', name: 'موجيانا (Mogiana)', roaster: 'Twelve Cups', country: 'البرازيل', region: 'ساو باولو', variety: 'بوربون تيبيكا', process: 'مجففة', roast_level: 'متوسطة', altitude: '900-1200 متر', flavor_notes: ['أزهار', 'لوز محمص', 'شوكولاتة خام'] },
  guji: { id: 'guji', name: 'قوجي (Guji)', roaster: 'Twelve Cups', country: 'إثيوبيا', region: 'قوجي', variety: 'هيرلوم', process: 'مجففة', roast_level: 'متوسطة', altitude: '1600-1850 متر', flavor_notes: ['فاكهية', 'قوام ممتلئ', 'حلاوة'] },
  gentiana: { id: 'gentiana', name: 'جينتيانا (Gentiana)', roaster: 'آش (ASH)', country: 'كولومبيا', process: 'مغسولة', flavor_notes: ['خوخ', 'جريب فروت', 'عنب أبيض', 'شوكولاتة'] },
  chelchele: { id: 'chelchele', name: 'شلشلي (Chelchele)', roaster: 'ضحى', country: 'إثيوبيا', region: 'يرقاشيفي (Yirgacheffe)', process: 'مجففة (Natural)', altitude: '1800 متر', flavor_notes: ['توفي', 'لوز', 'توت', 'كاكاو'] },
  lonya: { id: 'lonya', name: 'لونيا غراندي (Lonya Grande)', roaster: 'Twelve Cups', country: 'بيرو', region: 'لونيا غراندي', variety: 'بوربون', process: 'مجففة', altitude: '1253-1717 متر', flavor_notes: ['فاكهية', 'حلاوة', 'رمان', 'قوام ممتلئ'], source_url: 'https://12cups.com.sa/products/lonya' },
};
const coffees = Object.values(C);

const P = (dose: number, water: number, grind: number, temp: number, n = 3): RecipeParams => {
  const each = Math.floor(water / n);
  const pours = Array.from({ length: n }, (_, i) => ({ volumeMl: i === n - 1 ? water - each * (n - 1) : each, temperatureC: temp, flowMlS: 3.2, pattern: 'spiral' as const, pauseAfterS: i === 0 ? 30 : 10 }));
  return { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: dose, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: grind, grindRpm: 90, pours };
};
const R = (id: string, coffee_id: string | null, params: RecipeParams | null, o: Partial<RefRecipe> = {}): RefRecipe =>
  ({ id, title: id, coffee_id, source_type: 'manual', source_label: null, source_url: null, created_by: 'u1', params, ...o });

describe('classifiers', () => {
  it('process in Arabic and English', () => {
    expect(classifyProcess('مجففة')).toBe('natural');
    expect(classifyProcess('مجففة (Natural)')).toBe('natural');
    expect(classifyProcess('مغسولة')).toBe('washed');
    expect(classifyProcess('Anaerobic Natural')).toBe('anaerobic');
    expect(classifyProcess('هني')).toBe('honey');
    expect(classifyProcess('')).toBeNull();
  });
  it('roast scale', () => {
    expect(classifyRoast('متوسطة')).toBe(2);
    expect(classifyRoast('فاتحة')).toBe(0);
    expect(classifyRoast('Medium-Light')).toBe(1);
    expect(classifyRoast('متوسطة إلى غامقة')).toBe(3);
    expect(classifyRoast('متوسطة لغامقة')).toBe(3); expect(classifyRoast('فاتحة لمتوسطة')).toBe(1);
    expect(classifyRoast(null)).toBeNull();
  });
  it('profile reads the stored fields', () => {
    const p = profileOf(C.guji);
    expect(p.origin).toBe('et'); expect(p.process).toBe('natural'); expect(p.altitude).toBe(1725);
    expect(p.varieties.has('heirloom')).toBe(true); expect(p.nameKey).toBe('guji'); expect(p.roasterKey).toBe('twelve cups');
  });
});

describe('matching', () => {
  it('same coffee by name across languages', () => {
    expect(similarity(profileOf(C.guji), profileOf({ id: 'x', name: 'Guji', roaster: 'Twelve Cups' })).level).toBe('same');
    expect(similarity(profileOf(C.guji), profileOf({ id: 'x', name: 'Guji', roaster: 'Other' })).level).not.toBe('same');
  });
  it('two Ethiopian naturals are closer than Ethiopia vs washed Colombia', () => {
    const a = similarity(profileOf(C.guji), profileOf(C.chelchele));
    const b = similarity(profileOf(C.guji), profileOf(C.gentiana));
    expect(a.score).toBeGreaterThan(b.score);
    expect(['close', 'similar']).toContain(a.level);
    expect(b.level).toBe('far');
  });
});

describe('reliability from what was saved', () => {
  it('roaster by label, by roaster name or by roaster site', () => {
    expect(kindOf(R('a', 'lonya', null, { source_label: 'المحمصة' }), C.lonya)).toBe('roaster');
    expect(kindOf(R('a', 'lonya', null, { source_label: 'Twelve Cups' }), C.lonya)).toBe('roaster');
    expect(kindOf(R('a', 'lonya', null, { source_url: 'https://12cups.com.sa/pages/recipes' }), C.lonya)).toBe('roaster');
    expect(kindOf(R('a', 'gentiana', null, { source_label: 'xBloom washed' }), C.gentiana)).toBe('community'); // «ash» inside «washed» is not the roaster
    expect(kindOf(R('a', 'guji', null, { source_type: 'xbloom_import', source_label: 'xBloom' }), C.guji)).toBe('community');
    expect(kindOf(R('a', 'guji', null, { source_type: 'paste_text' }), C.guji)).toBe('assistant');
    expect(kindOf(R('a', 'guji', null, { source_label: 'خبير' }), C.guji)).toBe('expert');
  });
});

describe('suggest', () => {
  const tastings: RefTasting[] = [];
  it('nothing saved → general rules, valid for the machine', () => {
    const s = suggest({ target: C.guji, coffees, recipes: [], tastings, uid: 'u1', doseG: 15 });
    expect(s.basis).toBe('general');
    expect(s.label).toMatch(/قاعدة عامة/);
    expect(hasErrors(validate(s.params))).toBe(false);
    expect(s.params.doseG).toBe(15);
  });
  it('roaster recipe for the same coffee wins over others and is kept, only resized', () => {
    const recipes = [
      R('community', 'lonya', P(18, 300, 60, 93), { source_type: 'xbloom_import', source_label: 'xBloom' }),
      R('roaster', 'lonya', P(16, 256, 64, 91), { source_label: 'المحمصة' }),
      R('similar', 'guji', P(15, 240, 58, 94)),
    ];
    const s = suggest({ target: C.lonya, coffees, recipes, tastings, uid: 'u1', doseG: 16 });
    expect(s.basis).toBe('reference'); expect(s.baseRecipeId).toBe('roaster');
    expect(s.label).toBe('مبنية على وصفة المحمصة لنفس المحصول');
    expect(s.params.grindSize).toBe(64); expect(s.params.brewWaterMl).toBe(256);
    expect(s.params.pours.every(x => x.temperatureC === 91)).toBe(true);
  });
  it('my bad rating pushes a recipe down; my descriptors adjust the next one', () => {
    const recipes = [R('a', 'guji', P(15, 240, 60, 92)), R('b', 'guji', P(15, 240, 66, 90), { source_label: 'xBloom' })];
    const ts: RefTasting[] = [{ recipe_id: 'a', user_id: 'u1', verdict: 'needs_work', descriptors: [], created_at: '2026-12-01' },
      { recipe_id: 'b', user_id: 'u1', verdict: 'ok', descriptors: ['حامضة بزيادة'], created_at: '2026-12-02' }];
    const ranked = rankReferences(C.guji, coffees, recipes, ts, 'u1');
    expect(ranked[0].recipe.id).toBe('b');
    // one tasting of another recipe no longer moves the suggestion; learning needs two that agree, for this coffee + mode
    const s = suggest({ target: C.guji, coffees, recipes, tastings: ts, uid: 'u1', doseG: 15 });
    expect(s.params.grindSize).toBe(66);
    const l = suggest({ target: C.guji, coffees, recipes, tastings: ts, uid: 'u1', doseG: 15, learned: { grind: -1, cupPct: 0, notes: ['قلت أكثر من مرة إنها حامضة: طحن أنعم'] } });
    expect(l.params.grindSize).toBe(65); expect(l.notes.join(' ')).toMatch(/حامضة/);
  });
  it('partner ratings do not override mine', () => {
    const recipes = [R('a', 'guji', P(15, 240, 60, 92)), R('b', 'guji', P(15, 240, 62, 92))];
    const ts: RefTasting[] = [{ recipe_id: 'a', user_id: 'u1', verdict: 'great', descriptors: [], created_at: '2026-12-01' },
      { recipe_id: 'b', user_id: 'u2', verdict: 'great', descriptors: [], created_at: '2026-12-02' }];
    expect(rankReferences(C.guji, coffees, recipes, ts, 'u1')[0].recipe.id).toBe('a');
    expect(rankReferences(C.guji, coffees, recipes, ts, 'u2')[0].recipe.id).toBe('b');
  });
  it('similar coffees are blended and the label says so honestly', () => {
    const recipes = [R('chel', 'chelchele', P(15, 240, 60, 93)), R('guji2', 'guji', P(15, 240, 62, 92), { source_label: 'xBloom' })];
    const target: RefCoffee = { id: 'new', name: 'Hambela', roaster: 'Other', country: 'Ethiopia', process: 'Natural', altitude: '1900-2100' };
    const s = suggest({ target, coffees: [...coffees, target], recipes, tastings, uid: 'u1', doseG: 15 });
    expect(['blend', 'reference']).toContain(s.basis);
    expect(s.label).toMatch(/مشابه/); expect(s.label).toMatch(/إثيوبيا/);
    expect(s.label).not.toMatch(/المحمصة/);
    expect(hasErrors(validate(s.params))).toBe(false);
  });
  it('dose drives the recipe: water follows the reference ratio', () => {
    const recipes = [R('roaster', 'lonya', P(16, 256, 64, 91), { source_label: 'المحمصة' })];
    for (const [dose, water] of [[18, 288], [20, 320], [21, 336]]) {
      const s = suggest({ target: C.lonya, coffees, recipes, tastings, uid: 'u1', doseG: dose });
      expect(s.params.doseG).toBe(dose); expect(s.params.brewWaterMl).toBe(water);
      expect(s.params.pours.reduce((a, x) => a + x.volumeMl, 0)).toBe(water);
      expect(hasErrors(validate(s.params))).toBe(false);
    }
  });
  it('unrelated recipes are not used', () => {
    const recipes = [R('col', 'gentiana', P(15, 240, 60, 93))];
    const s = suggest({ target: C.guji, coffees, recipes, tastings, uid: 'u1', doseG: 15 });
    expect(s.basis).toBe('general');
  });
  it('goal and dose limits stay inside the machine ranges', () => {
    const recipes = [R('a', 'guji', P(18, 288, 41, 95))];
    for (const goal of ['قوام أعلى', 'حموضة أقل', 'حلاوة أكثر', 'وضوح', 'فاكهية'] as const) {
      const s = suggest({ target: C.guji, coffees, recipes, tastings, uid: 'u1', doseG: 40, goal });
      expect(s.params.doseG).toBe(31);
      expect(hasErrors(validate(s.params))).toBe(false);
    }
  });
});

describe('smart tweak stays bounded and valid', () => {
  it('clamps out-of-range adjustments and keeps the recipe valid', () => {
    const base = suggest({ target: C.guji, coffees, recipes: [], tastings: [], uid: 'u1', doseG: 18 }).params;
    const q = applyTweak(base, { grind: 40, temp: 30, ratio: 9, bloomPause: 999 });
    expect(q.grindSize - base.grindSize).toBe(4);
    expect(q.pours[0].temperatureC).toBeLessThanOrEqual(95);
    expect(q.brewWaterMl).toBe(Math.round(18 * (base.brewWaterMl / 18 + 1.5)));
    expect(hasErrors(validate(q))).toBe(false);
    expect(applyTweak(base, { grind: 0, temp: 0, ratio: 0, bloomPause: 0 })).toEqual(base);
  });
});

describe('hot / iced and strength', () => {
  it('iced from a hot reference: brew + ice keep the cup size, grind finer, valid', () => {
    const recipes = [R('roaster', 'lonya', P(16, 256, 64, 91), { source_label: 'المحمصة' })];
    const s = suggest({ target: C.lonya, coffees, recipes, tastings: [], uid: 'u1', doseG: 18, mode: 'iced' });
    expect(s.params.mode).toBe('iced');
    expect(s.params.iceG).toBeGreaterThan(0);
    expect(s.params.brewWaterMl + s.params.iceG).toBe(288);
    expect(s.params.grindSize).toBe(60);
    expect(hasErrors(validate(s.params))).toBe(false);
  });
  it('stronger / lighter change the cup by one step at the same grams', () => {
    const recipes = [R('roaster', 'lonya', P(16, 256, 64, 91), { source_label: 'المحمصة' })];
    const base = suggest({ target: C.lonya, coffees, recipes, tastings: [], uid: 'u1', doseG: 18 });
    const strong = suggest({ target: C.lonya, coffees, recipes, tastings: [], uid: 'u1', doseG: 18, strength: 1 });
    const light = suggest({ target: C.lonya, coffees, recipes, tastings: [], uid: 'u1', doseG: 18, strength: -1 });
    expect(strong.params.brewWaterMl).toBe(Math.round(base.params.brewWaterMl * 0.93));
    expect(light.params.brewWaterMl).toBe(Math.round(base.params.brewWaterMl * 1.07));
    for (const x of [strong, light]) expect(x.params.doseG).toBe(18);
  });
  it('blend uses at most 2 references from the same coffee', () => {
    const recipes = [1, 2, 3].map(i => R(`chel${i}`, 'chelchele', P(15, 240, 58 + i, 93))).concat([R('g', 'guji', P(15, 240, 62, 92))]);
    const target: RefCoffee = { id: 'new', name: 'Hambela', country: 'Ethiopia', process: 'Natural', altitude: '1900' };
    const s = suggest({ target, coffees: [...coffees, target], recipes, tastings: [], uid: 'u1', doseG: 15 });
    expect(s.refs.filter(x => x.recipe.coffee_id === 'chelchele').length).toBeLessThanOrEqual(2);
  });
});

describe('duplicate coffees', () => {
  it('finds the same coffee across Arabic/Latin names and small slips', () => {
    expect(findSameCoffee({ name: 'Guji', roaster: 'Twelve Cups' }, coffees)?.id).toBe('guji');
    expect(findSameCoffee({ name: 'قوجي (Guji)', roaster: 'Twelve Cups Coffee' }, coffees)?.id).toBe('guji');
    expect(findSameCoffee({ name: 'Mogianna', roaster: 'Twelve Cups' }, coffees)?.id).toBe('mogiana');
    expect(findSameCoffee({ name: 'لونيا جراندي (Lonya Grande)', roaster: 'twelve cups' }, coffees)?.id).toBe('lonya');
  });
  it('does not merge different coffees or other roasters', () => {
    expect(findSameCoffee({ name: 'Guji', roaster: 'Other Roastery' }, coffees)).toBeNull();
    expect(findSameCoffee({ name: 'قوجي', roaster: 'بيت التحميص' }, coffees)).toBeNull(); // same coffee, another roaster
    expect(findSameCoffee({ name: 'قوجي', roaster: null }, coffees)).toBeNull();           // roaster unknown → don't guess
    expect(findSameCoffee({ name: 'Hambela', roaster: 'Twelve Cups' }, coffees)).toBeNull();
    expect(findSameCoffee({ name: 'Sidamo', roaster: 'Twelve Cups' }, coffees)).toBeNull();
  });
});
