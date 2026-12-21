import { describe, it, expect } from 'vitest';
import { feedbackTweak } from './refEngine';
import { learnFrom } from './tune';
describe('new tasting chips', () => {
  it('drying mouth = over-extracted: coarser, cooler', () => { const f = feedbackTweak(['تجفّف الفم'])!; expect(f.tweak.grind).toBe(2); expect(f.tweak.temp).toBe(-1); });
  it('no sweetness alone = under-extracted: finer, hotter', () => { const f = feedbackTweak(['ناقصة حلاوة'])!; expect(f.tweak.grind).toBe(-1); expect(f.tweak.temp).toBe(1); });
  it('no sweetness next to bitter is not made finer', () => { const f = feedbackTweak(['ناقصة حلاوة', 'مرّة'])!; expect(f.tweak.grind).toBe(2); });
  it('learns from two no-sweetness tastings', () => { expect(learnFrom([['ناقصة حلاوة'], ['ناقصة حلاوة']])?.grind).toBe(-1); });
});
