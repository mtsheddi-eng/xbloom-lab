import { describe, expect, it, vi } from 'vitest';
vi.mock('../lib/supabase', () => ({ supabase: {} }));
import { suggestFor } from '../screens/Recipes';
import { generalBaseline, profileOf } from './refEngine';

const cof = { id: 'c1', name: 'Guji', country: 'إثيوبيا', process: 'مغسولة', roast_level: 'فاتحة', flavor_notes: ['توت'], archived_at: null };
const params = generalBaseline(profileOf(cof as never), 18).params;
const rec = (id: string, coffee_id: string) => ({ id, title: id, coffee_id, kind: 'structured', source_type: 'manual', current_version_id: `v-${id}`, archived_at: null, mode: 'hot', created_by: 'me' });
const brew = (id: string, recipe_id: string) => ({ id, recipe_id, status: 'brewed', equipment_snapshot: null, created_at: '2026-12-01' });
const taste = (id: string, b: string, user: string, at: string) => ({ id, brew_session_id: b, user_id: user, verdict: 'needs_work', descriptors: ['حامضة بزيادة'], created_at: at });
const D = (over: Record<string, unknown> = {}) => ({
  uid: 'me', prefs: { doseG: 18, brewWaterMl: 288, ratio: 16, mode: 'hot' }, coffees: [cof, { ...cof, id: 'c2', name: 'Other' }],
  recipes: [rec('r1', 'c1'), rec('r2', 'c2')], versions: [{ id: 'v-r1', params }, { id: 'v-r2', params }],
  brews: [brew('b1', 'r1'), brew('b2', 'r1'), brew('b3', 'r2'), brew('b4', 'r2')],
  tastings: [taste('t1', 'b1', 'me', '2026-12-02'), taste('t2', 'b2', 'me', '2026-12-03'), taste('t3', 'b3', 'wife', '2026-12-02'), taste('t4', 'b4', 'wife', '2026-12-03')], ...over,
}) as never;

describe('learning is wired to real tastings', () => {
  it('my two «حامضة» on this coffee make my suggestion finer; not my wife\'s, not another coffee', () => {
    const plain = suggestFor(D({ tastings: [] }), 'c1', 18, 'متوازنة')!.params.grindSize;
    expect(suggestFor(D(), 'c1', 18, 'متوازنة')!.params.grindSize).toBe(plain - 1);
    expect(suggestFor({ ...(D() as object), uid: 'wife' } as never, 'c1', 18, 'متوازنة')!.params.grindSize).toBe(plain);  // her sour notes were on c2
    expect(suggestFor(D(), 'c2', 18, 'متوازنة')!.params.grindSize).toBe(suggestFor(D({ tastings: [] }), 'c2', 18, 'متوازنة')!.params.grindSize);
  });
  it('reset for this coffee forgets it', () => {
    const plain = suggestFor(D({ tastings: [] }), 'c1', 18, 'متوازنة')!.params.grindSize;
    const d = D({ prefs: { doseG: 18, brewWaterMl: 288, ratio: 16, mode: 'hot', learnReset: { c1: '2026-12-05' } } });
    expect(suggestFor(d, 'c1', 18, 'متوازنة')!.params.grindSize).toBe(plain);
  });
  it('learning never changes the grams', () => { expect(suggestFor(D(), 'c1', 21, 'متوازنة')!.params.doseG).toBe(21); });
});
