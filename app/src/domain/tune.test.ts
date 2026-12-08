import { describe, expect, it } from 'vitest';
import { tune, learnFrom, type TasteGoal, type TuneCoffee } from './tune';
import { generalBaseline, profileOf } from './refEngine';
import { cupMl, iceShareOf, toIced, withIceShare } from './brew';
import { hasErrors, validate } from './recipe';

const BR = profileOf({ id: 'br', name: 'Mogiana', country: 'البرازيل', process: 'طبيعية', roast_level: 'متوسطة', altitude: '1000', flavor_notes: ['شوكولاتة', 'بندق', 'كراميل'] });
const ET = profileOf({ id: 'et', name: 'Yirgacheffe', country: 'إثيوبيا', process: 'مغسولة', roast_level: 'فاتحة', altitude: '1950', flavor_notes: ['ياسمين', 'ليمون', 'توت'] });
const GOALS: TasteGoal[] = ['متوازنة', 'حلاوة أكثر', 'فاكهية', 'قوام أعلى', 'حموضة أقل', 'وضوح'];
const sum = (p: { pours: { volumeMl: number }[] }) => p.pours.reduce((s, x) => s + x.volumeMl, 0);

describe('tune', () => {
  for (const [name, c] of [['br', BR], ['et', ET]] as [string, TuneCoffee][]) for (const iced of [false, true]) for (const share of iced ? [0.3, 0.4, 0.5] : [0]) {
    const hot = generalBaseline(BR === c ? BR : ET, 18).params; const base = iced ? toIced(hot, share) : hot;
    it(`${name} ${iced ? `iced ${share}` : 'hot'}: grams kept, water exact, machine-valid, taste never changes the cup`, () => {
      for (const s of [-1, 0, 1] as const) for (const g of GOALS) {
        const p = tune(base, { coffee: c, strength: s, goal: g }).params;
        expect(p.doseG).toBe(18);
        expect(sum(p)).toBe(p.brewWaterMl);
        expect(hasErrors(validate(p))).toBe(false);
        expect(p.pours.every(x => x.volumeMl >= 10 && x.temperatureC <= 95)).toBe(true);
        const plain = tune(base, { coffee: c, strength: s, goal: 'متوازنة' }).params;
        expect(cupMl(p)).toBe(cupMl(plain));                                  // taste: same cup
        if (iced) { expect(Math.abs(iceShareOf(p) - share)).toBeLessThan(0.02); expect(p.pours[0].volumeMl).toBeLessThanOrEqual(Math.max(base.pours[0].volumeMl, Math.round(p.brewWaterMl * 0.4))); }
      }
      const strong = tune(base, { coffee: c, strength: 1 }).params, light = tune(base, { coffee: c, strength: -1 }).params;
      expect(cupMl(strong)).toBe(Math.round(cupMl(base) * 0.93)); expect(cupMl(light)).toBe(Math.round(cupMl(base) * 1.07));
    });
  }
  it('pure: same inputs give the same recipe, switching back gives the base', () => {
    const b = generalBaseline(ET, 18).params;
    expect(tune(b, { coffee: ET, goal: 'فاكهية', strength: 1 })).toEqual(tune(b, { coffee: ET, goal: 'فاكهية', strength: 1 }));
    expect(tune(b, { coffee: ET }).params.pours).toEqual(b.pours);
  });
  it('a coffee with no fruit gets only a light touch for «فاكهية»', () => {
    const b = generalBaseline(BR, 18).params; const t = tune(b, { coffee: BR, goal: 'فاكهية' });
    expect(t.params).toEqual(tune(b, { coffee: BR }).params);
    expect(t.notes[0].text).toMatch(/ما فيه/);
  });
  it('each taste has its own method', () => {
    const b = generalBaseline(ET, 18).params; const f = (g: TasteGoal) => tune(b, { coffee: ET, goal: g }).params;
    expect(f('حلاوة أكثر').pours[0].volumeMl).toBeLessThan(b.pours[0].volumeMl);       // smaller first part → sweeter
    expect(f('فاكهية').pours[0].volumeMl).toBeGreaterThan(b.pours[0].volumeMl);         // bigger first part → brighter
    expect(f('وضوح').pours.length).toBeLessThan(b.pours.length);                         // fewer pours
    expect(f('قوام أعلى').pours.length).toBeGreaterThan(b.pours.length);                 // more pours
    expect(f('قوام أعلى').grindSize).toBeLessThan(b.grindSize);
  });
  it('iced at 50/50 with «قوام» does not add pours it cannot fill', () => {
    const b = withIceShare(toIced(generalBaseline(ET, 12).params, 0.5), 0.5);
    const p = tune(b, { coffee: ET, goal: 'قوام أعلى', strength: 1 }).params;
    expect(p.pours.length).toBe(b.pours.length); expect(p.pours.every(x => x.volumeMl >= 10)).toBe(true);
  });
  it('fruit is not acidity: a fruity natural is not front-loaded', () => {
    const NAT = profileOf({ id: 'n', name: 'Guji', country: 'إثيوبيا', process: 'طبيعية', roast_level: 'فاتحة', flavor_notes: ['توت'] });
    const b = generalBaseline(NAT, 18).params; const p = tune(b, { coffee: NAT, goal: 'فاكهية' }).params;
    expect(p.pours[0].volumeMl).toBe(b.pours[0].volumeMl); expect(p.pours[p.pours.length - 1].pattern).toBe('centered');
  });
  it('back to medium + balanced is exactly the base', () => {
    const b = generalBaseline(ET, 18).params;
    expect(tune(b, { coffee: ET, strength: 0, goal: 'متوازنة' }).params.pours).toEqual(tune(b, { coffee: ET }).params.pours);
    expect(tune(b, { coffee: ET }).params.brewWaterMl).toBe(b.brewWaterMl);
  });
  it('learning needs two tastings that agree', () => {
    expect(learnFrom([['حامضة بزيادة']])).toBeNull();
    expect(learnFrom([['حامضة بزيادة'], ['حامضة بزيادة']])?.grind).toBe(-1);
    expect(learnFrom([['حامضة بزيادة'], ['مرّة'], ['حامضة بزيادة'], ['مرّة']])).toBeNull();
  });
});
