import { describe, expect, it } from 'vitest';
import { parseRecipe, requestTemplate } from './parse';
import { recipeToText } from './format';
import { toIced } from './brew';
import { hasErrors, validate, type RecipeParams } from './recipe';

const HOT: RecipeParams = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 60, grindRpm: 80,
  pours: [{ volumeMl: 45, temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 35 }, { volumeMl: 120, temperatureC: 93, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 15 }, { volumeMl: 123, temperatureC: 92, flowMlS: 3.2, pattern: 'circular', pauseAfterS: 0 }] };

describe('iced recipes survive export → paste without losing anything', () => {
  it('text round trip keeps hot water, ice and pours', () => {
    const iced = toIced(HOT);
    const r = parseRecipe(recipeToText(iced, 'تجربة'));
    expect(r.missing).toEqual([]);
    expect(r.params.mode).toBe('iced'); expect(r.params.brewWaterMl).toBe(iced.brewWaterMl); expect(r.params.iceG).toBe(iced.iceG);
    expect(r.params.pours?.map(x => x.volumeMl)).toEqual(iced.pours.map(x => x.volumeMl));
    expect(hasErrors(validate(r.params))).toBe(false);
  });
  it('JSON with ice keeps the ice', () => {
    const r = parseRecipe(JSON.stringify({ ...toIced(HOT), title: 'x' }));
    expect(r.params.iceG).toBe(115); expect(r.params.brewWaterMl).toBe(173);
  });
  it('an assistant that put hot water + ice in brewWaterMl is corrected (ice not counted twice)', () => {
    const iced = toIced(HOT);
    const r = parseRecipe(JSON.stringify({ ...iced, brewWaterMl: iced.brewWaterMl + iced.iceG }));
    expect(r.params.brewWaterMl).toBe(173); expect(r.notes.join()).toContain('يشمل الثلج');
  });
  it('iced without ice is flagged', () => {
    const r = parseRecipe(JSON.stringify({ ...HOT, mode: 'iced' }));
    expect(r.notes.join()).toContain('بدون كمية ثلج');
  });
  it('a filter rinse is never part of the recipe water', () => {
    const j = parseRecipe(JSON.stringify({ ...HOT, rinseMl: 100, pours: [{ name: 'Rinse filter', volumeMl: 100, temperatureC: 93, flowMlS: 3.5, pattern: 'centered', pauseAfterS: 0 }, ...HOT.pours] }));
    expect(j.params.pours).toHaveLength(3); expect(hasErrors(validate(j.params))).toBe(false);
    const t = parseRecipe(`النوع: حار\nالبن: 18 غ\nالماء: 288 مل\nترطيب الفلتر: 100 مل\nالطحنة: 60\nسرعة المطحنة: 80\n1) 45 مل، 93°م، 3.0 مل/ث، حلزوني، انتظار 35 ث\n2) 243 مل، 93°م، 3.2 مل/ث، دائري، بدون انتظار`);
    expect(t.params.brewWaterMl).toBe(288); expect(t.params.pours).toHaveLength(2); expect(t.notes.join()).toContain('ترطيب الفلتر');
  });
});

describe('assistant request', () => {
  it('iced asks for a real iced recipe with hot water and ice', () => {
    const t = requestTemplate({ mode: 'iced', doseG: 20, brewWaterMl: 192, iceG: 128, strength: 1, note: 'لشخصين' });
    expect(t).toContain('بارد'); expect(t).toContain('الكوب كامل (ماء حار + ثلج): 320 مل'); expect(t).toContain('أنت تقرره');
    expect(t).toContain('brewWaterMl + iceG = 320'); expect(t).toContain('"mode": "iced"');
    // the split is not imposed: no ratio, no preset hot-water / ice amounts
    expect(t).not.toContain('192 مل ماء حار'); expect(t).not.toContain('128 غ ثلج'); expect(t).not.toMatch(/٪|60\/40/); expect(t).toContain('أقوى'); expect(t).toContain('لشخصين');
    expect(t).toContain('ترطيب البن'); expect(t).toContain('لا تضف ترطيب الفلتر');
  });
  it('hot asks for hot with no ice', () => {
    const t = requestTemplate({ mode: 'hot', doseG: 18, brewWaterMl: 288 });
    expect(t).toContain('"iceG": 0'); expect(t).toContain('النسبة 1:16'); expect(t).toContain('لا تضف ترطيب الفلتر');
  });
});

import { importMissing, importParams } from './xbloomImport';
import { derive, icedWarnings, scale } from './brew';
import { canonical } from './recipe';

// what the server returns for the real share link of «تشيلشيلي Iced #rashf» (18 g, 1:7.5, 3 pours, agitation after the bloom)
const RASHF = { title: 'تشيلشيلي Iced #rashf', warnings: ['iced_detected:name', 'ice_suggested:153'], params: { schemaVersion: 1 as const, mode: 'iced' as const, device: 'xbloom_studio' as const, dripper: 'omni_dripper_2' as const,
  doseG: 18, brewWaterMl: 135, iceG: 153, postBrewWaterMl: 0, grindSize: 45, grindRpm: 90, pours: [
    { volumeMl: 36, temperatureC: 91, flowMlS: 3.5, pattern: 'spiral' as const, pauseAfterS: 25, vibrateAfter: true },
    { volumeMl: 50, temperatureC: 91, flowMlS: 3.5, pattern: 'spiral' as const, pauseAfterS: 15 },
    { volumeMl: 49, temperatureC: 91, flowMlS: 3.5, pattern: 'spiral' as const, pauseAfterS: 0 }] } };

describe('xBloom link import', () => {
  it('keeps every value of the original, agitation included', () => {
    const p = importParams(RASHF);
    expect(hasErrors(validate(p))).toBe(false);
    expect(canonical(p).pours[0].vibrateAfter).toBe(true);
    expect(canonical(p).pours[1].vibrateAfter).toBeUndefined();
    expect(scale(p, 20).pours[0].vibrateAfter).toBe(true);
    expect(derive(p, { mode: 'hot' }).pours[0].vibrateAfter).toBe(true);
  });
  it('gaps from xBloom stay gaps (no invented values) and are listed', () => {
    const r = { ...RASHF, warnings: ['missing:grinderSize,pours.1.temperatureC'], params: { ...RASHF.params, grindSize: null as unknown as number, pours: RASHF.params.pours.map((x, i) => i === 1 ? { ...x, temperatureC: null as unknown as number } : x) } };
    const p = importParams(r);
    expect(Number.isNaN(p.grindSize)).toBe(true); expect(Number.isNaN(p.pours[1].temperatureC)).toBe(true);
    expect(importMissing(r)).toEqual(['grindSize', 'pours.1.temperatureC']);
    expect(hasErrors(validate(p))).toBe(true);
  });
});

describe('iced split warnings', () => {
  it('too little hot water is flagged', () => {
    const p = { ...importParams(RASHF), iceG: 153 };   // ice as if the source had stated it
    expect(icedWarnings(derive(p, { iceShare: 0.6 })).join()).toContain('قليل');
    expect(icedWarnings(derive(p, { iceShare: 0.4 }))).toEqual([]);
  });
});

import { iceFromText, importIce } from './xbloomImport';
describe('imported iced recipes: ice only from the source', () => {
  it('reads the ice from the name or a description, never invents it', () => {
    expect(iceFromText('Chelbesa Iced · Ice 120g')).toBe(120);
    expect(iceFromText('بارد — ثلج ١٢٠ غ')).toBe(120);
    expect(iceFromText('use 100g ice in the server')).toBe(100);
    expect(iceFromText('تشيلشيلي Iced #rashf')).toBeNull();
    const base = { params: { ...importParams(RASHF) }, warnings: [] };
    expect(importIce({ ...base, title: 'تشيلشيلي Iced #rashf' })).toEqual({ iceG: 0, known: false });
    expect(importIce({ ...base, title: 'x', raw: { theDesc: 'Brew over 90g of ice' } })).toEqual({ iceG: 90, known: true, from: 'description' });
    expect(importParams({ ...RASHF, title: 'تشيلشيلي Iced #rashf' } as never).iceG).toBe(0);   // the server's 1:16 suggestion is not used
  });
  it('completing a missing ice keeps the hot water; the user example (180 ml hot)', () => {
    const ice = (s: number) => Math.round(180 * s / (1 - s));
    expect([ice(0.3), ice(0.4), ice(0.5)]).toEqual([77, 120, 180]);
  });
});
