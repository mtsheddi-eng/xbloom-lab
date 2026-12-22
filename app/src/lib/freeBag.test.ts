import { describe, expect, it } from 'vitest';
import { seeBag } from './freeBag';
const pic = (W: number, H: number, bg: number[], box?: [number, number, number, number]) => { const p = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = box && x >= box[0] && x < box[2] && y >= box[1] && y < box[3] ? [40, 70, 50] : bg; p.set([...c, 255], (y * W + x) * 4); } return p; };
describe('the bag on its own', () => {
  it('finds a bag on white or ivory paper', () => { for (const bg of [[255, 255, 255], [255, 253, 248], [240, 240, 238]]) expect(seeBag(pic(100, 140, bg, [20, 30, 80, 120]), 100, 140)).toMatchObject({ free: true, x: 20, y: 30, w: 60, h: 90 }); });
  it('leaves a photo on a table, or a bag that fills the frame, whole', () => { expect(seeBag(pic(100, 140, [190, 150, 110], [20, 30, 80, 120]), 100, 140).free).toBe(false); expect(seeBag(pic(100, 140, [255, 255, 255], [0, 0, 100, 135]), 100, 140).free).toBe(false); });
  it('a small print in the corner is not part of the bag', () => { const p = pic(100, 140, [255, 255, 255], [20, 50, 80, 120]); for (let y = 8; y < 14; y++) for (let x = 78; x < 90; x++) p.set([20, 20, 20, 255], (y * 100 + x) * 4); expect(seeBag(p, 100, 140)).toMatchObject({ x: 20, y: 50, w: 60, h: 70 }); });
  it('a blank photo is not a bag', () => { expect(seeBag(pic(60, 60, [255, 255, 255]), 60, 60).free).toBe(false); });
});
