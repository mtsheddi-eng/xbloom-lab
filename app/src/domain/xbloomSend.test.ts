import { describe, it, expect } from 'vitest';
import { ratioOf, ratioCovers, type Params } from '../../../supabase/functions/xbloom/brewcheck';

const P = (doseG: number, brewWaterMl: number) => ({ doseG, brewWaterMl } as Params);

describe('xBloom ratio: dose × ratio must cover the pours', () => {
  it('Gentiana 19 g / 294 ml: the rejected case (was 15.47 → 293.93 < 294)', () => {
    expect(ratioOf(P(19, 294))).toBe(15.48);
    expect(19 * 15.47).toBeLessThan(294);
    expect(ratioCovers(P(19, 294), 15.48)).toBe(true);
    expect(ratioCovers(P(19, 294), 15.47)).toBe(false);
  });
  it('the imported link itself (15.5) is accepted as matching', () => expect(ratioCovers(P(19, 294), 15.5)).toBe(true));
  it('exact ratios stay exact', () => { expect(ratioOf(P(18, 270))).toBe(15); expect(ratioOf(P(20, 300))).toBe(15); });
  it('xBloom-stored 23 g × 6.96 for 160 ml', () => { expect(ratioOf(P(23, 160))).toBe(6.96); expect(ratioCovers(P(23, 160), 6.96)).toBe(true); });
  it('never under the pours, never more than 1 ml over, for every dose and water', () => {
    for (let d = 5; d <= 31; d++) for (let w = 40; w <= 600; w++) {
      const r = ratioOf(P(d, w)); const total = r * d;
      expect(total).toBeGreaterThanOrEqual(w - 0.01);
      expect(total - w).toBeLessThan(1);
      expect(ratioCovers(P(d, w), r)).toBe(true);
    }
  });
  it('a ratio far from the recipe is not "covering"', () => { expect(ratioCovers(P(19, 294), 12)).toBe(false); expect(ratioCovers(P(19, 294), 20)).toBe(false); });
});
