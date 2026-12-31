// «كوبين ورا بعض»: a second cup, prepared as soon as the first is done. Nothing is sent to the machine by itself: the second one is weighed, rinsed and started like any cup.
import type { Data } from './store';
import type { Brew, Coffee, Recipe, Version } from './supabase';
import { approved, rankRecipesForCoffee } from './insights';
import { hasErrors, validate, type RecipeParams } from '../domain/recipe';
import { toMachine } from '../machine/map';

export interface Cup { recipe: Recipe; version: Version; params: RecipeParams }
type D = Data & { prefs: { lastBrew?: Record<string, { mode?: 'hot' | 'iced' }> } };
/** the recipe as it is saved, when the machine can brew it */
export function cupOf(d: Pick<D, 'versions'>, r: Recipe | null | undefined): Cup | null {
  const v = r && d.versions.find(x => x.id === r.current_version_id);
  return v && !hasErrors(validate(v.params)) && toMachine(v.params).ok ? { recipe: r!, version: v, params: v.params } : null;
}
export interface Choice extends Cup { why: 'way' | 'again' | 'mine' }
/** this coffee the other way, the very same cup again, then the ones I approved of my other coffees (the latest brewed first) */
export function secondChoices(d: D, uid: string, cur: Cup, max = 4): Choice[] {
  const out: Choice[] = [], cid = cur.recipe.coffee_id, other = cur.params.mode === 'iced' ? 'hot' : 'iced';
  if (cid) { const w = cupOf(d, approved(d, uid, cid, other)) ?? rankRecipesForCoffee(d, uid, cid).filter(x => (x.recipe.mode ?? 'hot') === other).map(x => cupOf(d, x.recipe)).find(Boolean); if (w) out.push({ ...w, why: 'way' }); }
  out.push({ ...cur, why: 'again' });
  const last = lastBrewed(d);
  for (const c of d.coffees.filter(x => !x.archived_at && x.id !== cid).sort((a, z) => (last.get(z.id) ?? '').localeCompare(last.get(a.id) ?? ''))) {
    if (out.length >= max) break;
    const m = d.prefs.lastBrew?.[c.id]?.mode ?? 'hot', x = cupOf(d, approved(d, uid, c.id, m) ?? approved(d, uid, c.id, m === 'iced' ? 'hot' : 'iced')); if (x) out.push({ ...x, why: 'mine' });
  }
  return out;
}
export function lastBrewed(d: Pick<D, 'recipes' | 'brews'>): Map<string, string> {
  const of = new Map(d.recipes.map(r => [r.id, r.coffee_id])), m = new Map<string, string>();
  for (const b of d.brews) { const c = of.get(b.recipe_id); if (c && b.status === 'brewed' && b.created_at > (m.get(c) ?? '')) m.set(c, b.created_at); }
  return m;
}
/** the two cups offered for this coffee: it leads, the usual way first when it has one; the second is the same coffee the other way, else the one I approved of another. Null when either is missing */
export function pairFor(d: D, uid: string, c: Coffee, first: 'hot' | 'iced'): { first: 'hot' | 'iced'; second: Cup } | null {
  const best = (id: string, m: 'hot' | 'iced') => cupOf(d, approved(d, uid, id, m)) ?? rankRecipesForCoffee(d, uid, id).filter(x => (x.recipe.mode ?? 'hot') === m).map(x => cupOf(d, x.recipe)).find(Boolean) ?? null;
  const flip = first === 'iced' ? 'hot' as const : 'iced' as const, last = lastBrewed(d);
  const others = d.coffees.filter(x => !x.archived_at && x.id !== c.id).sort((a, z) => (last.get(z.id) ?? '').localeCompare(last.get(a.id) ?? ''));
  for (const [a, b] of [[first, flip], [flip, first]] as const) {
    if (!best(c.id, a)) continue;
    const second = best(c.id, b) ?? others.map(x => cupOf(d, approved(d, uid, x.id, b))).find(Boolean); if (second) return { first: a, second };
  }
  return null;
}
/** what both cups take from the tank, each with its rinse; to the next ten. The machine does not say how much is in it */
export const waterFor = (a: RecipeParams, b: RecipeParams, rinseMl: number) => Math.ceil((a.brewWaterMl + b.brewWaterMl + 2 * rinseMl) / 10) * 10;

/** cups made one after the other are asked about together: the newest waiting one, and one made within half an hour of it by the same person */
export function askedTogether(list: Brew[]): Brew[] {
  const a = list[0]; if (!a) return [];
  const b = list.slice(1).find(x => x.created_by === a.created_by && Math.abs(new Date(a.created_at).getTime() - new Date(x.created_at).getTime()) <= 30 * 60000);
  return b ? [b, a] : [a];   // in the order they were made
}
