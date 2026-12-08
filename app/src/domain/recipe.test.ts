import { describe, expect, it } from 'vitest';
import { blankRecipe, compute, validate, hasErrors, solveQuantity, diffSummary, canonical, type RecipeParams } from './recipe';
import { scale } from './brew';
import { parseRecipe, normalizeUrl, asciiDigits, requestTemplate } from './parse';

// Spec §9 example — a numerical test case, not an official recipe.
const SPEC: RecipeParams = {
  schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2',
  doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 62, grindRpm: 80,
  pours: [
    { volumeMl: 54, temperatureC: 93, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 40 },
    { volumeMl: 81, temperatureC: 92, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 15 },
    { volumeMl: 81, temperatureC: 91, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 15 },
    { volumeMl: 72, temperatureC: 89, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 0 },
  ],
};

describe('A08 — 18 g / 288 ml', () => {
  it('pours sum to 288 and ratio is 1:16', () => {
    const c = compute(SPEC);
    expect(c.pourTotalMl).toBe(288);
    expect(c.ratio).toBe(16);
  });
  it('validates with no errors', () => {
    expect(validate(SPEC).filter(i => i.severity === 'error')).toEqual([]);
  });
  it('rejects a pour total that does not match brew water', () => {
    const bad = { ...SPEC, pours: SPEC.pours.map((p, i) => i === 3 ? { ...p, volumeMl: 70 } : p) };
    const issues = validate(bad);
    expect(hasErrors(issues)).toBe(true);
    expect(issues.find(i => i.field === 'pours')?.suggestion).toContain('2');
  });
});

describe('A09 — unsupported values are rejected with a suggestion', () => {
  it('20 g dose is allowed with a non-blocking note; above the machine limit is an error', () => {
    const issues = validate({ ...SPEC, doseG: 20, brewWaterMl: 320, pours: [{ ...SPEC.pours[0], volumeMl: 320 }] });
    expect(issues.find(i => i.field === 'doseG')?.severity).toBe('warning');
    expect(hasErrors(validate({ ...SPEC, doseG: 21 }).filter(i => i.field === 'doseG'))).toBe(false);
    expect(validate({ ...SPEC, doseG: 32 }).find(i => i.field === 'doseG')?.severity).toBe('error');
  });
  it('temperature 98 is outside the API range', () => {
    const p = canonical(SPEC); p.pours[0].temperatureC = 98;
    expect(validate(p).some(i => i.field === 'pours.0.temperatureC' && i.severity === 'error')).toBe(true);
  });
  it('flow 3.25 is off-step', () => {
    const p = canonical(SPEC); p.pours[1].flowMlS = 3.25;
    expect(validate(p).some(i => i.field === 'pours.1.flowMlS')).toBe(true);
  });
  it('unknown pattern rejected', () => {
    const p = canonical(SPEC); (p.pours[0] as { pattern: string }).pattern = 'zigzag';
    expect(validate(p).some(i => i.field === 'pours.0.pattern')).toBe(true);
  });
});

describe('A22 — iced keeps ice out of the pours', () => {
  const iced: RecipeParams = { ...canonical(SPEC), mode: 'iced', doseG: 18, brewWaterMl: 180, iceG: 100,
    pours: [{ volumeMl: 50, temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 35 }, { volumeMl: 130, temperatureC: 92, flowMlS: 3, pattern: 'spiral', pauseAfterS: 0 }] };
  it('pours equal brew water only; final target includes ice', () => {
    const c = compute(iced);
    expect(c.pourTotalMl).toBe(180);
    expect(c.finalBeverageTargetMl).toBe(280);
    expect(hasErrors(validate(iced))).toBe(false);
  });
  it('pouring the ice through the machine is flagged', () => {
    const wrong = { ...iced, pours: [...iced.pours, { volumeMl: 100, temperatureC: 90, flowMlS: 3, pattern: 'spiral' as const, pauseAfterS: 0 }] };
    expect(hasErrors(validate(wrong))).toBe(true);
  });
  it('hot recipe with ice is an error', () => {
    expect(validate({ ...canonical(SPEC), iceG: 50 }).some(i => i.field === 'iceG' && i.severity === 'error')).toBe(true);
  });
});

describe('quantity helpers', () => {
  it('scaling keeps the sum exact and creates a new object', () => {
    const s = scale(SPEC, 15);
    expect(s.brewWaterMl).toBe(240);
    expect(compute(s).pourTotalMl).toBe(240);
    expect(SPEC.doseG).toBe(18);
  });
  it('locking ratio recalculates water', () => {
    expect(solveQuantity({ doseG: 15, brewWaterMl: 288, ratio: 16 }, 'doseG', 'ratio')).toMatchObject({ brewWaterMl: 240, recalculated: 'brewWaterMl' });
  });
  it('locking water recalculates ratio', () => {
    expect(solveQuantity({ doseG: 15, brewWaterMl: 288, ratio: 16 }, 'doseG', 'brewWaterMl')).toMatchObject({ ratio: 19.2, recalculated: 'ratio' });
  });
  it('diff summary is one line', () => {
    expect(diffSummary(SPEC, { ...SPEC, grindSize: 60 })).toBe('الطحنة 62 ← 60');
  });
});

describe('A28 — paste JSON from an external assistant', () => {
  it('parses a fenced JSON block with prose around it', () => {
    const text = `أكيد! هذه وصفتك:\n\`\`\`json\n${JSON.stringify({ title: 'شلشلي', ...SPEC })}\n\`\`\`\nبالعافية`;
    const r = parseRecipe(text);
    expect(r.format).toBe('json');
    expect(r.missing).toEqual([]);
    expect(r.title).toBe('شلشلي');
    expect(hasErrors(validate(r.params))).toBe(false);
    expect(compute(r.params as RecipeParams).pourTotalMl).toBe(288);
  });
  it('accepts snake_case aliases (xbloom-agent style)', () => {
    const r = parseRecipe(JSON.stringify({ mode: 'hot', dose_g: 18, brew_water_ml: 288, grind_size: 62, grind_rpm: 80,
      pours: SPEC.pours.map(p => ({ volume_ml: p.volumeMl, temperature_c: p.temperatureC, flow_rate: p.flowMlS, pattern: p.pattern, pause_seconds: p.pauseAfterS })) }));
    expect(r.missing).toEqual([]);
    expect(hasErrors(validate(r.params))).toBe(false);
  });
  it('the request template itself contains a parseable example', () => {
    const r = parseRecipe(requestTemplate());
    expect(r.format).toBe('json');
  });
});

describe('A29 — incomplete or unsupported text is never filled in', () => {
  it('missing grind and temperature are reported, not invented', () => {
    const r = parseRecipe(JSON.stringify({ mode: 'hot', doseG: 18, brewWaterMl: 288, pours: [{ volumeMl: 288, flowMlS: 3, pattern: 'spiral', pauseAfterS: 0 }] }));
    expect(r.missing).toEqual(expect.arrayContaining(['grindSize', 'grindRpm', 'pours.0.temperatureC']));
    expect(r.params.grindSize).toBeUndefined();
  });
  it('parses the Arabic text template with Arabic digits', () => {
    const t = `الوصفة: تجربة
النوع: حار
البن: ١٨ غ
الماء: ٢٨٨ مل
الطحنة: ٦٢
سرعة المطحنة: ٨٠
الصبات:
1) 54 مل، 93°م، 3.0 مل/ث، حلزوني، انتظار 40 ث
2) 81 مل، 92°م، 3.0 مل/ث، حلزوني، انتظار 15 ث
3) 81 مل، 91°م، 3.0 مل/ث، حلزوني، انتظار 15 ث
4) 72 مل، 89°م، 3.0 مل/ث، حلزوني، بدون انتظار`;
    const r = parseRecipe(t);
    expect(r.format).toBe('text');
    expect(r.missing).toEqual([]);
    expect(r.params.doseG).toBe(18);
    expect(r.params.pours?.[0]).toEqual({ volumeMl: 54, temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 40 });
    expect(hasErrors(validate(r.params))).toBe(false);
  });
  it('parses English text', () => {
    const r = parseRecipe(`Dose: 15g\nWater: 240ml\nGrind: 60\nRPM: 90\nMode: hot\nPour 1: 240ml, 92C, 3.0 ml/s, circular, pause 0`);
    expect(r.missing).toEqual([]);
    expect(r.params.pours?.[0].pattern).toBe('circular');
  });
  it('free prose is not guessed', () => {
    const r = parseRecipe('اطحن ناعم شوي وصب الماء على دفعات');
    expect(r.ok).toBe(false);
  });
});

describe('links', () => {
  it('normalizes for duplicate detection', () => {
    expect(normalizeUrl('https://www.Share-H5.xbloom.com/?id=MTIz&utm_source=x')).toBe('share-h5.xbloom.com?id=MTIz');
    expect(normalizeUrl('https://share-h5.xbloom.com/?utm_medium=y&id=MTIz')).toBe('share-h5.xbloom.com?id=MTIz');
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
  });
  it('converts Arabic digits', () => expect(asciiDigits('١٨٫٥')).toBe('18.5'));
});

import { recipeToText, recipeToJson } from './format';
describe('export round-trips through the paste parser', () => {
  it('text', () => {
    const r = parseRecipe(recipeToText(SPEC, 'شلشلي'));
    expect(r.missing).toEqual([]);
    expect(canonical(r.params as RecipeParams)).toEqual(canonical(SPEC));
    expect(r.title).toBe('شلشلي');
  });
  it('json', () => {
    const r = parseRecipe(recipeToJson(SPEC, 'x'));
    expect(canonical(r.params as RecipeParams)).toEqual(canonical(SPEC));
  });
  it('iced text keeps ice separate', () => {
    const iced = { ...canonical(SPEC), mode: 'iced' as const, brewWaterMl: 180, iceG: 100, pours: [{ volumeMl: 180, temperatureC: 93, flowMlS: 3, pattern: 'spiral' as const, pauseAfterS: 0 }] };
    const r = parseRecipe(recipeToText(iced));
    expect(r.params.iceG).toBe(100);
    expect(r.params.brewWaterMl).toBe(180);
  });
});

import { nearlySame } from './recipe';
describe('near-duplicate recipes', () => {
  it('same recipe with tiny differences is flagged; a real change is not', () => {
    expect(nearlySame(SPEC, { ...SPEC, grindSize: SPEC.grindSize + 1 })).toBe(true);
    expect(nearlySame(SPEC, { ...SPEC, grindSize: SPEC.grindSize + 4 })).toBe(false);
    expect(nearlySame(SPEC, { ...SPEC, pours: SPEC.pours.map(p => ({ ...p, temperatureC: p.temperatureC - 3 })) })).toBe(false);
  });
});

import { check } from '../../../supabase/functions/xbloom/brewcheck';
describe('pour count limit (9 entries, bloom included)', () => {
  const mk = (n: number) => { const pours = Array.from({ length: n }, (_, i) => ({ volumeMl: i === 0 ? 45 : 0, temperatureC: 93, flowMlS: 3.2, pattern: 'spiral' as const, pauseAfterS: 5 }));
    const rest = 288 - 45, each = Math.floor(rest / (n - 1)); pours.forEach((x, i) => { if (i) x.volumeMl = i === n - 1 ? rest - each * (n - 2) : each; });
    return { ...blankRecipe({ mode: 'hot' }), doseG: 18, brewWaterMl: 288, grindSize: 62, grindRpm: 80, pours }; };
  it('9 is accepted by the app and the server guard, 10 is not', () => {
    expect(validate(mk(9)).filter(x => x.severity === 'error' && x.field === 'pours')).toEqual([]);
    expect(check(mk(9) as never)).toEqual([]);
    expect(validate(mk(10)).some(x => x.severity === 'error' && x.field === 'pours')).toBe(true);
    expect(check(mk(10) as never)).toContain('pours_invalid');
  });
});

import { sameParams } from './recipe';
describe('same recipe in substance', () => {
  it('a copy with the keys in another order (as the database returns it) is the same; a real change is not', () => {
    const a = { ...blankRecipe({ mode: 'hot' }), doseG: 18, brewWaterMl: 288, grindSize: 62, grindRpm: 80 } as RecipeParams;
    const reordered = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(a).reverse()))) as RecipeParams;
    reordered.pours = a.pours.map(x => Object.fromEntries(Object.entries(x).reverse())) as RecipeParams['pours'];
    expect(sameParams(a, reordered)).toBe(true);
    expect(sameParams(a, { ...a, grindSize: 63 })).toBe(false);
  });
});

import { iceMatches } from '../../../supabase/functions/xbloom/brewcheck';
describe('xBloom link: ice is checked from the name, everything else by content', () => {
  it('iced needs exactly its ice in the name; hot needs none', () => {
    expect(iceMatches({ mode: 'iced', iceG: 120 }, 'شلشلي — قوية · Ice 120g')).toBe(true);
    expect(iceMatches({ mode: 'iced', iceG: 120 }, 'شلشلي — قوية · Ice 115g')).toBe(false);
    expect(iceMatches({ mode: 'iced', iceG: 120 }, 'شلشلي — قوية')).toBe(false);   // unknown ice → not used
    expect(iceMatches({ mode: 'hot', iceG: 0 }, 'شلشلي · Ice 120g')).toBe(false);
    expect(iceMatches({ mode: 'hot', iceG: 0 }, 'any name at all')).toBe(true);
  });
});
