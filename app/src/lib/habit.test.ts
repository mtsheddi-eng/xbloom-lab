import { describe, expect, it } from 'vitest';
import { habit } from './habit';
const at = (day: number, h: number, m = 0, mo = 11) => new Date(2026, mo, day, h, m);
type C = [day: number, h: number, m: number, mode: 'hot' | 'iced', by?: string];
const make = (cups: C[]) => ({ recipes: [{ id: 'hot', mode: 'hot' }, { id: 'iced', mode: 'iced' }], versions: ['hot', 'iced'].map(m => ({ id: `v${m}`, recipe_id: m, params: { mode: m } })),
  brews: cups.map(([dd, h, m, mode, by = 'me'], i) => ({ id: `b${i}`, recipe_id: mode, recipe_version_id: `v${mode}`, status: 'brewed', created_by: by, created_at: at(dd, h, m).toISOString() })) }) as never;
// his real December
const REAL: C[] = [[16, 15, 44, 'hot'], [17, 16, 16, 'hot'], [18, 13, 33, 'hot'], [19, 14, 7, 'hot'], [20, 6, 6, 'hot'], [22, 6, 3, 'hot'], [23, 5, 57, 'hot'], [24, 5, 56, 'hot'], [25, 14, 40, 'iced'], [25, 14, 49, 'hot'], [26, 12, 46, 'hot'], [26, 13, 6, 'hot'], [27, 16, 52, 'iced'], [27, 16, 59, 'hot'], [28, 16, 42, 'hot'], [28, 17, 44, 'iced'], [29, 16, 26, 'iced'], [29, 16, 32, 'hot']];
describe('what this hour usually is', () => {
  it('his mornings are hot, his afternoons two cups, iced first', () => {
    expect(habit(make(REAL), 'me', at(31, 6))).toEqual({ kind: 'one', mode: 'hot', words: 'زي كل صباح' });
    expect(habit(make(REAL), 'me', at(31, 15, 30))).toEqual({ kind: 'two', first: 'iced' }); expect(habit(make(REAL), 'me', at(31, 16, 30))).toEqual({ kind: 'two', first: 'iced' });
    expect(habit(make(REAL), 'me', at(31, 22))).toBeNull();
  });
  it('three days at least, mine only, and not after I had it today', () => {
    expect(habit(make(REAL.slice(4, 6)), 'me', at(31, 6))).toBeNull(); expect(habit(make(REAL), 'her', at(31, 6))).toBeNull();
    expect(habit(make([...REAL, [31, 5, 50, 'hot']]), 'me', at(31, 6, 30))).toBeNull();
  });
  it('goes away when I stop or change', () => {
    expect(habit(make(REAL), 'me', at(20, 6, 0, 12))).toBeNull();
    expect(habit(make([...REAL, [30, 16, 0, 'hot'], [31, 16, 0, 'hot'], [32, 16, 0, 'hot']]), 'me', at(33, 16))).toBeNull();
  });
});
