import { describe, expect, it } from 'vitest';
import { clearPaper, seeBag } from './freeBag';
const pic = (W: number, H: number, bg: number[], box?: [number, number, number, number]) => { const p = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = box && x >= box[0] && x < box[2] && y >= box[1] && y < box[3] ? [40, 70, 50] : bg; p.set([...c, 255], (y * W + x) * 4); } return p; };
describe('the bag on its own', () => {
  it('finds a bag on white or ivory paper', () => { for (const bg of [[255, 255, 255], [255, 253, 248], [240, 240, 238]]) expect(seeBag(pic(100, 140, bg, [20, 30, 80, 120]), 100, 140)).toMatchObject({ free: true, x: 20, y: 30, w: 60, h: 90 }); });
  it('leaves a photo on a table, or a bag that fills the frame, whole', () => { expect(seeBag(pic(100, 140, [190, 150, 110], [20, 30, 80, 120]), 100, 140).free).toBe(false); expect(seeBag(pic(100, 140, [255, 255, 255], [0, 0, 100, 135]), 100, 140).free).toBe(false); });
  it('a small print in the corner is not part of the bag', () => { const p = pic(100, 140, [255, 255, 255], [20, 50, 80, 120]); for (let y = 8; y < 14; y++) for (let x = 78; x < 90; x++) p.set([20, 20, 20, 255], (y * 100 + x) * 4); expect(seeBag(p, 100, 140)).toMatchObject({ x: 20, y: 50, w: 60, h: 70 }); });
  it('clears the paper around the bag and keeps white inside its design', () => { const p = pic(60, 80, [255, 255, 255], [10, 10, 50, 70]); for (let y = 30; y < 40; y++) for (let x = 20; x < 40; x++) p.set([255, 255, 255, 255], (y * 60 + x) * 4);
    expect(clearPaper(p, 60, 80)).toBe(true); const a = (x: number, y: number) => p[(y * 60 + x) * 4 + 3]; expect([a(2, 2), a(30, 20), a(30, 35)]).toEqual([0, 255, 255]); });
  it('never eats into a white bag', () => { const p = pic(60, 80, [255, 255, 255], [25, 30, 35, 34]); for (const [x0, x1, y0, y1] of [[12, 48, 10, 13], [12, 48, 66, 69], [12, 15, 10, 30], [45, 48, 10, 30]]) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p.set([90, 90, 90, 255], (y * 60 + x) * 4);
    const before = p.slice(); expect(clearPaper(p, 60, 80)).toBe(false); expect(p).toEqual(before); });
  it('a blank photo is not a bag', () => { expect(seeBag(pic(60, 60, [255, 255, 255]), 60, 60).free).toBe(false); });
});
