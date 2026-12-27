import { describe, expect, it } from 'vitest';
import { openZero, scaleView, stepZero, tareAt, type ZeroState } from './scale';

/** feeds readings 200 ms apart through the same steps as ScalePanel; returns the state and the last shown net */
const run = (raws: number[], from: ZeroState = openZero()) => { let z = from, now = 0; for (const r of raws) { z = stepZero(z, r, true, now); now += 200; } return { z, net: z.zero == null ? null : scaleView(raws[raws.length - 1], 0, 0, z.zero, 20).net }; };
const rep = (v: number, n = 10) => Array<number>(n).fill(v);

describe('opening the scale always zeroes it on what is there', () => {
  for (const [what, raw] of [['a clean platform', 0], ['after a brew', -201.2], ['a cup already on it', 80.4], ['a cup after a brew', -121.2], ['a small leftover', -12], ['a small leftover above zero', 6.3]] as const) it(what, () => expect(run(rep(raw)).net).toBe(0));
  it('a reading that never settles does not keep it shut', () => expect(run(Array.from({ length: 40 }, (_, i) => 50 + (i % 2) * 2)).z.zero).not.toBeNull());
  it('no number while it is still moving', () => expect(run([0, 20, 45, 80, 60]).net).toBeNull());
});
describe('after that', () => {
  it('a cup reads its weight, zeroed it reads only the beans', () => { const a = run([...rep(-201.2), ...rep(-121.2)]); expect(a.net).toBe(80); const b = run(rep(-103.2), tareAt(a.z, -121.2)); expect(b.net).toBe(18); });
  it('the zeroed cup taken away to be filled and put back reads the beans', () => { for (const cup of [80, 12]) expect(run([...rep(cup), ...rep(0), ...rep(cup + 18)]).net).toBe(18); });
  it('also when it is lifted and back quickly', () => expect(run([...rep(80), 30, 0, 40, ...rep(98)]).net).toBe(18));
  it('taken away twice', () => expect(run([...rep(80), ...rep(0), ...rep(90), ...rep(0), ...rep(98)]).net).toBe(18));
  it('another, lighter cup reads its own weight', () => expect(run([...rep(80), ...rep(0), ...rep(50)]).net).toBe(50));
  it('the bean cup left from the step before is not waited for: the ice server reads its own weight', () => { const o = openZero(null, 98); expect(run([...rep(98), ...rep(0), ...rep(200)], o).net).toBe(200); expect(run([...rep(200), ...rep(0), ...rep(300)], o).net).toBe(100); });
  it('drift is zeroed away, beans are not', () => { expect(run([...rep(0), ...rep(-1.4)]).net).toBe(0); expect(run([...rep(0), ...rep(0.8)]).net).toBe(0.8); });
  it('a slow pour is never zeroed', () => expect(run([...rep(80), ...Array.from({ length: 60 }, (_, i) => 80 + i * .3)]).net).toBe(17.7));
  it('old readings change nothing', () => { const z = openZero(); expect(stepZero(z, 50, false, 0)).toBe(z); });
});
