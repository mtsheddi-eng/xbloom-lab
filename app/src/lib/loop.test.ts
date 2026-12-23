import { describe, expect, it } from 'vitest';
import type { Data } from './store';
import { approved, IN_TAG, ratingsByUser, steadyCoffee } from './insights';
import { beats, journey, labelOf, nextCup } from './loop';
const P = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 58, grindRpm: 80,
  pours: [54, 81, 81, 72].map(v => ({ volumeMl: v, temperatureC: 91, flowMlS: 3, pattern: 'spiral', pauseAfterS: 10 })) };
type Row = [id: string, parent: string | null, lib: boolean, stars: number | null, by?: string, words?: string[]];
const make = (rows: Row[]): Data => ({ coffees: [{ id: 'c', name: 'كيت كات' }], favorites: [], lots: [],
  recipes: rows.map(([id, p, lib]) => ({ id, title: id, coffee_id: 'c', mode: 'hot', tags: [] as string[], parent_recipe_id: p, in_library: lib, archived_at: null, current_version_id: `v${id}`, updated_at: '2026-12-01', created_by: 'me' })),
  versions: rows.map(([id], i) => ({ id: `v${id}`, recipe_id: id, params: { ...P, grindSize: 58 + i } })),
  brews: rows.map(([id], i) => ({ id: `b${id}`, recipe_id: id, recipe_version_id: `v${id}`, status: 'brewed', created_at: `2026-12-0${i + 1}`, equipment_snapshot: { brewed: { derived: false } } })),
  tastings: rows.flatMap(([id, , , s, by, w], i) => s ? [{ id: `t${id}`, brew_session_id: `b${id}`, user_id: by ?? 'me', stars: s, verdict: 'ok', descriptors: w ?? [], created_at: `2026-12-0${i + 1}` }] : []) }) as unknown as Data;
describe('taste loop', () => {
  it('a better change takes the place of its recipe, never an equal or lower one', () => {
    const d = make([['A', null, true, 4], ['B', 'A', false, null]]), b = d.recipes[1];
    expect(beats(d, 'me', b, 5)).toMatchObject({ before: 4, recipe: { id: 'A' } }); expect(beats(d, 'me', b, 4)).toBeNull();
  });
  it('never touches the original, nor one the other loves', () => {
    const d = make([['A', null, true, 4], ['B', 'A', false, null]]); d.recipes[0].tags = ['·original']; expect(beats(d, 'me', d.recipes[1], 5)).toBeNull();
    const e = make([['A', null, true, 3], ['B', 'A', false, null]]); e.tastings.push({ ...e.tastings[0], id: 'x', user_id: 'her', stars: 5 }); expect(beats(e, 'me', e.recipes[1], 5)).toBeNull();
  });
  it('a trial living inside a recipe counts as its cup', () => {
    const d = make([['A', null, true, 3], ['B', 'A', false, 5]]); d.recipes[1].tags = [IN_TAG + 'A'];
    expect(ratingsByUser(d, 'A').me.stars).toBe(5); expect(approved(d, 'me', 'c', 'hot')?.id).toBe('A'); expect(labelOf(d, d.recipes[1])).toBe('A');
  });
  it('the next cup is my last complaint applied, until it is brewed', () => {
    const d = make([['A', null, true, 3, 'me', ['مرّة']]]), n = nextCup(d, 'me', 'c', 'hot')!;
    expect(n.params.grindSize).toBe(60); expect(n.params.pours[0].temperatureC).toBe(91);
    expect(nextCup(make([['A', null, true, 3, 'me', ['مرّة']], ['B', 'A', false, null]]), 'me', 'c', 'hot')).toBeNull();
    expect(nextCup(make([['A', null, true, 5]]), 'me', 'c', 'hot')).toBeNull();
  });
  it('the coffee of the day stays on what I like, or on a change waiting', () => {
    const none = () => false;
    expect(steadyCoffee(make([['A', null, true, 5]]), 'me', none)?.id).toBe('c');
    expect(steadyCoffee(make([['A', null, true, 2]]), 'me', none)).toBeNull();
    expect(steadyCoffee(make([['A', null, true, 2]]), 'me', () => true)?.id).toBe('c');
  });
  it('the original is called by its seal alone', () => {
    const d = make([['وصفة المحمصة', null, true, 4], ['B', 'وصفة المحمصة', false, null], ['C', null, true, null]]); d.recipes[0].tags = ['·original']; d.recipes[0].created_at = '1'; d.recipes[2].created_at = '2';
    expect(labelOf(d, d.recipes[0])).toBe('الأصلية'); expect(labelOf(d, d.recipes[1])).toBe('الأصلية · معدّلة');
    d.recipes[2].tags = ['·original']; expect(labelOf(d, d.recipes[2])).toBe('الأصلية 2'); expect(labelOf(d, d.recipes[0])).toBe('الأصلية');
  });
  it('mine and hers are apart', () => { const d = make([['A', null, true, 5, 'her'], ['B', null, true, 4, 'me']]); expect(approved(d, 'me', 'c', 'hot')?.id).toBe('B'); expect(approved(d, 'her', 'c', 'hot')?.id).toBe('A'); });
  it('the line reads oldest first', () => { expect(journey(make([['A', null, true, 2], ['B', 'A', false, 3], ['C', 'B', false, 5]]), 'me', 'c').map(s => [s.stars, s.word])).toEqual([[2, 'البداية'], [3, 'أخشن'], [5, 'أخشن']]); });
});
