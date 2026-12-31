import { describe, expect, it } from 'vitest';
import { askedTogether, cupByRef, cupOf, pairFor, secondChoices, waterFor } from './pair';
const P = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 58, grindRpm: 80,
  pours: [54, 81, 81, 72].map(v => ({ volumeMl: v, temperatureC: 91, flowMlS: 3, pattern: 'spiral', pauseAfterS: 10 })) };
const I = { ...P, mode: 'iced', brewWaterMl: 180, iceG: 108, pours: [60, 60, 60].map(v => ({ volumeMl: v, temperatureC: 92, flowMlS: 3, pattern: 'spiral', pauseAfterS: 10 })) };
const R = (id: string, c: string, mode = 'hot') => ({ id, title: id, coffee_id: c, mode, tags: [], parent_recipe_id: null, in_library: true, archived_at: null, current_version_id: `v${id}`, updated_at: '2026-12-01', created_by: 'me' });
const V = (id: string, p: object) => ({ id: `v${id}`, recipe_id: id, params: p });
const brew = (id: string, r: string, at: string, by = 'me') => ({ id, recipe_id: r, recipe_version_id: `v${r}`, status: 'brewed', created_by: by, created_at: at });
const d = { coffees: [{ id: 'c' }, { id: 'k' }, { id: 'g' }, { id: 'x' }], favorites: [], prefs: {}, recipes: [R('H', 'c'), R('C', 'c', 'iced'), R('K', 'k'), R('G', 'g'), R('X', 'x')], versions: [V('H', P), V('C', I), V('K', P), V('G', P), V('X', { ...P, grindSize: 95 })],
  brews: [brew('b1', 'K', '2026-12-01T10:00:00Z'), brew('b2', 'G', '2026-12-02T10:00:00Z')], tastings: ['b1', 'b2'].map(b => ({ id: b, brew_session_id: b, user_id: 'me', stars: 5, verdict: 'great', descriptors: [], created_at: '2026-12-02T11:00:00Z' })) } as never;
const cup = (id: string) => cupOf(d, (d as { recipes: { id: string }[] }).recipes.find(r => r.id === id) as never)!;
describe('two cups in a row', () => {
  it('offers this coffee the other way, the same cup again, then what I approved, latest first', () => {
    expect(secondChoices(d, 'me', cup('C')).map(c => `${c.why}:${c.recipe.id}`)).toEqual(['way:H', 'again:C', 'mine:G', 'mine:K']);
    expect(secondChoices(d, 'me', cup('K')).map(c => `${c.why}:${c.recipe.id}`)).toEqual(['again:K', 'mine:G']);
  });
  it('never a recipe the machine cannot take', () => { expect(cupOf(d, R('X', 'x') as never)).toBeNull(); expect(cupOf(d, null)).toBeNull(); });
  it('two cups for today: experiments out of the library count, a disliked one does not, another coffee fills in', () => {
    const go = (stars: number | null, first: 'hot' | 'iced' = 'iced') => { const e = { ...(d as object), recipes: [R('H', 'c'), { ...R('C', 'c', 'iced'), in_library: false }, R('K', 'k')], brews: [brew('i1', 'C', '2026-12-03T10:00:00Z')], tastings: stars ? [{ id: 't', brew_session_id: 'i1', user_id: 'me', stars, verdict: 'ok', descriptors: [], created_at: '2026-12-03T11:00:00Z' }] : [] } as never; return { p: pairFor(e, 'me', { id: 'c' } as never, first), k: pairFor(e, 'me', { id: 'k' } as never, first), e }; };
    const a = go(null); expect(a.p).toEqual({ first: 'iced', with: 'H', again: 'i1' }); expect(a.k).toEqual({ first: 'hot', with: 'b:i1' }); expect(cupByRef(a.e, 'b:i1')?.params.mode).toBe('iced');
    expect(go(2).p).toBeNull(); expect(go(null, 'hot').p).toEqual({ first: 'hot', with: 'b:i1' });
  });
  it('water of both with a rinse each', () => { expect(waterFor(I as never, P as never, 54)).toBe(580); });
  it('asks together only about cups of one sitting by one person, in their order', () => {
    const l = (...x: [string, string, string?][]) => askedTogether(x.map(([i, t, u]) => brew(i, 'H', `2026-12-30T${t}:00Z`, u)) as never).map(b => b.id);
    expect(l(['2', '16:32'], ['1', '16:26'])).toEqual(['1', '2']); expect(l(['2', '16:32'], ['1', '15:26'])).toEqual(['2']); expect(l(['2', '16:32'], ['1', '16:26', 'her'])).toEqual(['2']); expect(l()).toEqual([]);
  });
});
