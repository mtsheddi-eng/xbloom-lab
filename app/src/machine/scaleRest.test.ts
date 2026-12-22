import { describe, expect, it } from 'vitest';
import { restingZero, scaleView, type RestTrack } from './scale';

/** feeds readings 400 ms apart through the same steps as ScalePanel and returns the last shown net */
const run = (raws: number[], zero = 0) => { let tr: RestTrack | null = null, now = 0; for (const r of raws) { const z = restingZero(r, true, zero, tr, now); tr = z.track; if (z.zero != null) zero = z.zero; now += 400; } return { zero, net: scaleView(raws[raws.length - 1], 0, 0, zero, 20).net }; };
const rep = (v: number, n = 5) => Array<number>(n).fill(v);

describe('scale after a finished brew (platform rests at −201 g)', () => {
  it('the empty platform becomes zero', () => expect(run(rep(-201.2)).net).toBe(0));
  it('an 80 g cup then reads 80, and 20 g more reads 100', () => { expect(run([...rep(-201.2), ...rep(-121.2)]).net).toBe(80); expect(run([...rep(-201.2), ...rep(-101.2)]).net).toBe(100); });
  it('the same server put back reads its own weight', () => expect(run([...rep(-201.2), ...rep(0)]).net).toBe(201.2));
  it('a cup already there when the page opens starts at zero and counts beans', () => expect(run([...rep(-121.2), ...rep(-101.2)]).net).toBe(20));
  it('lifting a tared cup finds the platform again', () => expect(run([...rep(-201.2)], -121.2).zero).toBe(-201.2));
  it('normal use is untouched: small dips and a moving hand never re-zero', () => { expect(run([0, 5, 12, 20, 20]).zero).toBe(0); expect(run(rep(-2)).zero).toBe(0); expect(run([-40, -90, -150, -60, -35]).zero).toBe(0); });
});
