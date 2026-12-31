// «كوبين ورا بعض»: a second cup, prepared as soon as the first is done. Nothing is sent to the machine by itself: the second one is weighed, rinsed and started like any cup.
import type { Data } from './store';
import type { Brew, Coffee, Recipe, Version } from './supabase';
import { approved, rankRecipesForCoffee } from './insights';
import { brewFinal } from './brewFinal';
import { nextCup } from './loop';
import { LIKED, starsOf } from '../domain/taste';
import { hasErrors, validate, type RecipeParams } from '../domain/recipe';
import { toMachine } from '../machine/map';

export interface Cup { recipe: Recipe; version: Version; params: RecipeParams }
type Mode = 'hot' | 'iced';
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
  if (cid) { const w = bestCup(d, uid, cid, other)?.cup; if (w) out.push({ ...w, why: 'way' }); }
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
/** the cup as it was really brewed: an experiment that never went into the library can be made again too */
export function cupOfBrew(d: D, id: string): Cup | null {
  const b = d.brews.find(x => x.id === id), f = b && brewFinal(d, id), v = b && d.versions.find(x => x.id === b.recipe_version_id), r = b && d.recipes.find(x => x.id === b.recipe_id);
  return b && f && v && r && !r.archived_at && !hasErrors(validate(f.params)) && toMachine(f.params).ok ? { recipe: r, version: v, params: f.params } : null;
}
/** my latest cup of this coffee this way that I did not dislike */
function lastCup(d: D, uid: string, coffeeId: string, mode: Mode): { id: string; cup: Cup } | null {
  const rs = new Set(d.recipes.filter(r => r.coffee_id === coffeeId).map(r => r.id));
  for (const b of d.brews.filter(x => x.status === 'brewed' && x.created_by === uid && rs.has(x.recipe_id)).sort((a, z) => z.created_at.localeCompare(a.created_at))) {
    const cup = cupOfBrew(d, b.id), t = d.tastings.find(x => x.brew_session_id === b.id && x.user_id === uid);
    if (cup && cup.params.mode === mode && !(t && starsOf(t) < LIKED)) return { id: b.id, cup };
  }
  return null;
}
/** the best cup of a coffee this way: approved, else the best saved one, else my latest experiment. `ref` is how the address names it */
function bestCup(d: D, uid: string, id: string, m: Mode): { ref: string; cup: Cup } | null {
  const r = cupOf(d, approved(d, uid, id, m)) ?? rankRecipesForCoffee(d, uid, id).filter(x => (x.recipe.mode ?? 'hot') === m).map(x => cupOf(d, x.recipe)).find(Boolean);
  if (r) return { ref: r.recipe.id, cup: r };
  const l = lastCup(d, uid, id, m); return l && { ref: `b:${l.id}`, cup: l.cup };
}
/** the second cup an address names */
export const cupByRef = (d: D, ref?: string): Cup | null => !ref ? null : ref.startsWith('b:') ? cupOfBrew(d, ref.slice(2)) : cupOf(d, d.recipes.find(r => r.id === ref && !r.archived_at));
/** the two cups offered for this coffee: it leads, the usual way first when it has one; the second is the same coffee the other way, else another coffee I have had that way. Null when either is missing.
 *  `again`: the first is an experiment, brewed again as it was (it has no saved recipe and no change is asked for) */
export function pairFor(d: D, uid: string, c: Coffee, first: Mode): { first: Mode; with: string; again?: string } | null {
  const flip: Mode = first === 'iced' ? 'hot' : 'iced', last = lastBrewed(d);
  const others = d.coffees.filter(x => !x.archived_at && x.id !== c.id).sort((a, z) => (last.get(z.id) ?? '').localeCompare(last.get(a.id) ?? ''));
  for (const [a, b] of [[first, flip], [flip, first]] as const) {
    const lead = bestCup(d, uid, c.id, a); if (!lead && !nextCup(d, uid, c.id, a)) continue;
    const second = bestCup(d, uid, c.id, b) ?? others.map(x => bestCup(d, uid, x.id, b)).find(Boolean); if (!second) continue;
    return { first: a, with: second.ref, ...(lead?.ref.startsWith('b:') && !nextCup(d, uid, c.id, a) ? { again: lead.ref.slice(2) } : {}) };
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
