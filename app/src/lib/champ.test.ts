import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Data } from './store';
import { champion, cupDay, gap, winner, wonRecipe } from './champ';
import { approved, rankRecipesForCoffee } from './insights';
import { toRate } from './homeTasks';
beforeEach(() => { const m = new Map<string, string>(); vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) }); });
const P = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 58, grindRpm: 80,
  pours: [54, 81, 81, 72].map(v => ({ volumeMl: v, temperatureC: 91, flowMlS: 3, pattern: 'spiral', pauseAfterS: 10 })) };
type Row = [recipe: string, grind: number, stars: number | null, vs?: [number, -1 | 0 | 1]];
const make = (rows: Row[]): Data => { const ids = [...new Set(rows.map(r => r[0]))]; return { coffees: [{ id: 'c', name: 'x' }], favorites: [],
  recipes: ids.map(id => ({ id, title: id, coffee_id: 'c', mode: 'hot', tags: [], parent_recipe_id: null, in_library: true, archived_at: null, current_version_id: `v${id}`, updated_at: '2026-12-01', created_by: 'me' })),
  versions: ids.map(id => ({ id: `v${id}`, recipe_id: id, params: P })),
  brews: rows.map(([r, g], i) => ({ id: `b${i}`, recipe_id: r, recipe_version_id: `v${r}`, status: 'brewed', created_by: 'me', created_at: `2026-12-0${i + 1}T10:00:00Z`, equipment_snapshot: { brewed: { params: { ...P, grindSize: g } } } })),
  tastings: rows.flatMap(([, , s, v], i) => s ? [{ id: `t${i}`, brew_session_id: `b${i}`, user_id: 'me', stars: s, verdict: 'ok', descriptors: [], created_at: `2026-12-0${i + 1}T11:00:00Z`, ...(v ? { vs_brew_id: `b${v[0]}`, vs: v[1] } : {}) }] : []) } as unknown as Data; };
const at = (d: Data) => champion(d, 'me', 'c', 'hot')?.brew.id;
describe('the winning cup', () => {
  it('my word beats the stars', () => {
    expect(at(make([['A', 58, 5], ['B', 56, 5, [0, -1]]]))).toBe('b0');
    expect(at(make([['A', 58, 5], ['B', 56, 5, [0, 0]]]))).toBe('b0');
    expect(at(make([['A', 58, 5], ['B', 56, 4, [0, 1]]]))).toBe('b1');
  });
  it('without a word: more stars, and a tie goes to the later until I have said one', () => {
    expect(at(make([['A', 58, 4], ['B', 56, 3]]))).toBe('b0'); expect(at(make([['A', 58, 5], ['B', 56, 5]]))).toBe('b1');
    expect(at(make([['A', 58, 5], ['B', 56, 5, [0, 1]], ['C', 60, 5]]))).toBe('b1');
  });
  it('the same settings again are the same cup, with its latest rating', () => {
    const c = champion(make([['A', 58, 4], ['B', 56, 5, [0, 1]], ['B', 56, 4]]), 'me', 'c', 'hot')!; expect(c).toMatchObject({ won: true, stars: 4 }); expect(c.brew.id).toBe('b2'); expect(c.beaten?.brew.id).toBe('b0');
  });
  it('one cup alone, or a cup I did not like, wins nothing; iced stands apart', () => {
    expect(winner(make([['A', 58, 5]]), 'me', 'c', 'hot')).toBeNull(); expect(winner(make([['A', 58, 2], ['B', 56, 3, [0, 1]]]), 'me', 'c', 'hot')).toBeNull(); expect(champion(make([['A', 58, 5]]), 'me', 'c', 'iced')).toBeNull();
  });
  it('what a cup is compared with is only what came before it', () => { const d = make([['A', 58, 4], ['B', 56, 5], ['C', 60, 5]]); expect(champion(d, 'me', 'c', 'hot', d.brews[1])?.brew.id).toBe('b0'); });
  it('its recipe goes first, under a pinned one; stars alone change nothing', () => {
    const d = make([['A', 58, 5], ['B', 56, 4, [0, 1]]]); expect(wonRecipe(d, 'me', 'c', 'hot')).toBe('B'); expect(rankRecipesForCoffee(d, 'me', 'c')[0].recipe.id).toBe('B'); expect(approved(d, 'me', 'c', 'hot')?.id).toBe('B');
    d.favorites = [{ user_id: 'me', recipe_id: 'A' }]; expect(rankRecipesForCoffee(d, 'me', 'c')[0].recipe.id).toBe('A'); expect(wonRecipe(make([['A', 58, 4], ['B', 56, 5]]), 'me', 'c', 'hot')).toBeNull();
  });
  it('days and differences as we say them', () => {
    const now = new Date(2026, 11, 28, 18); expect([28, 27, 25, 12].map(n => cupDay(new Date(2026, 11, n, 23).toISOString(), now))).toEqual(['كوبك اللي قبل', 'كوب أمس', 'كوب الجمعة', 'كوب 12 ديسمبر']);
    expect(gap({ ...P, grindSize: 56 } as never, P as never)).toBe('طحنة أنعم'); expect(gap(P as never, P as never)).toBeNull();
  });
});
describe('who is asked to rate', () => {
  const d = (min: number, o: object = {}, mode = 'hot', by: string[] = []) => ({ brews: [{ id: 'b', status: 'brewed', created_by: 'me', created_at: new Date(Date.now() - min * 60000).toISOString(), equipment_snapshot: { brewed: { mode } }, shared_with: [], ...o }], tastings: by.map(u => ({ brew_session_id: 'b', user_id: u })) }) as unknown as Data;
  const n = (x: Data, u = 'me') => toRate(x, u).length;
  it('hot after 18 minutes, iced after 8, for two days', () => { expect([n(d(17)), n(d(19)), n(d(7, {}, 'iced')), n(d(9, {}, 'iced')), n(d(47 * 60)), n(d(49 * 60))]).toEqual([0, 1, 0, 1, 1, 0]); });
  it('a shared cup waits for each alone; one not shared is closed by whoever drank it', () => {
    const s = { shared_with: ['her'] }; expect([n(d(30, s)), n(d(30, s), 'her'), n(d(30), 'her')]).toEqual([1, 1, 0]);
    expect([n(d(30, s, 'hot', ['me'])), n(d(30, s, 'hot', ['me']), 'her'), n(d(30, {}, 'hot', ['her'])), n(d(30, s, 'hot', ['her']))]).toEqual([0, 1, 0, 1]);
  });
});
