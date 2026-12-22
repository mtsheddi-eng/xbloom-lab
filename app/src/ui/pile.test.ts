import { describe, expect, it } from 'vitest';
import { FULL, pieces, steady } from './pile';
describe('what the dial shows for a reading', () => {
  it('grows with the weight and is full at the target', () => { expect(pieces(9, 18, 'beans')).toBeCloseTo(FULL.beans / 2); expect(pieces(18, 18, 'beans')).toBe(FULL.beans); expect(pieces(150, 150, 'ice')).toBe(FULL.ice); });
  it('draws nothing for a cup, an empty scale, a lifted cup or no reading', () => { for (const n of [250, 0, -120, null]) expect(pieces(n, 18, 'beans')).toBe(0); expect(pieces(5, undefined, 'beans')).toBe(0); });
  it('is not disturbed by the trembling of the scale', () => { let w = steady(0, pieces(17.6, 18, 'beans')); const a = w; for (const g of [17.7, 17.5, 17.6, 17.8]) w = steady(w, pieces(g, 18, 'beans')); expect(w).toBe(a); expect(steady(a, 0)).toBe(0); });
});
