// The taste loop on real data: which recipe is mine for a coffee, what the next cup should change, whether a changed recipe beat the one
// it came from, and the line of cups on the coffee's page.
import type { Data } from './store';
import type { Brew, Coffee, Recipe, Tasting } from './supabase';
import { ratingsByUser, rootId } from './insights';
import { brewFinal } from './brewFinal';
import { applyTweak, feedbackTweak } from '../domain/refEngine';
import { changeWord, LIKED, nextWords, ownTitle, starsOf } from '../domain/taste';
import { isOriginal, ORIGINAL_NAME } from '../domain/source';
import type { RecipeParams } from '../domain/recipe';

/** how a recipe is called next to its coffee: its own name once it earned one, else «تجربة» (or whose change it is) */
export function labelOf(d: Pick<Data, 'recipes'>, r: Recipe, coffee?: Coffee): string {
  const own = (x: Recipe) => {
    if (!isOriginal(x)) return ownTitle(x.title, coffee?.name);
    // a roaster can publish two of the same way: the later one gets a number, nothing else
    const k = d.recipes.filter(y => isOriginal(y) && !y.archived_at && y.coffee_id === x.coffee_id && y.mode === x.mode).sort((a, b) => a.created_at.localeCompare(b.created_at)).findIndex(y => y.id === x.id);
    return k > 0 ? `${ORIGINAL_NAME} ${k + 1}` : ORIGINAL_NAME;
  };
  if (r.in_library !== false) return own(r);
  const root = d.recipes.find(x => x.id === rootId(r)); if (root && root.id !== r.id) return own(root);
  const p = r.parent_recipe_id ? d.recipes.find(x => x.id === r.parent_recipe_id) : undefined;
  return p && p.in_library !== false && p.coffee_id === r.coffee_id ? `${own(p)} · معدّلة` : 'تجربة';
}

const cupsOf = (d: Data, coffeeId: string, mode?: 'hot' | 'iced') => {
  const rec = new Map(d.recipes.filter(r => r.coffee_id === coffeeId).map(r => [r.id, r]));
  return d.brews.filter(b => b.status === 'brewed' && rec.has(b.recipe_id)).map(b => ({ b, r: rec.get(b.recipe_id)!, f: brewFinal(d, b.id) }))
    .filter(x => x.f && (!mode || x.f.params.mode === mode)).sort((a, z) => a.b.created_at.localeCompare(z.b.created_at)) as { b: Brew; r: Recipe; f: NonNullable<ReturnType<typeof brewFinal>> }[];
};

export interface NextCup { brewId: string; words: string; params: RecipeParams; recipe: Recipe }
/** my last rated cup of this coffee asked for a change, and nobody brewed that change yet */
export function nextCup(d: Data, uid: string, coffeeId: string, mode: 'hot' | 'iced'): NextCup | null {
  const since = d.tastings.length ? cupsOf(d, coffeeId, mode) : [];
  let i = -1, t: Tasting | undefined;
  for (let k = since.length - 1; k >= 0 && !t; k--) { t = d.tastings.find(x => x.brew_session_id === since[k].b.id && x.user_id === uid); i = k; }
  if (!t || starsOf(t) >= LIKED) return null;
  const words = nextWords(t.descriptors), fb = feedbackTweak(t.descriptors), c = since[i];
  if (!words || !fb || since.slice(i + 1).some(x => x.r.parent_recipe_id === c.r.id)) return null;
  const params = applyTweak(c.f.params, fb.tweak);
  return { brewId: c.b.id, words, params, recipe: c.r };
}

/** the recipe a better-rated change takes the place of: the one it was made from, when it is mine to replace */
export function beats(d: Data, uid: string, r: Recipe, stars: number): { recipe: Recipe; before: number } | null {
  if (r.in_library !== false || rootId(r) !== r.id || stars < 3) return null;
  const up = r.parent_recipe_id ? d.recipes.find(x => x.id === r.parent_recipe_id) : undefined;
  const p = up && d.recipes.find(x => x.id === rootId(up));
  if (!p || p.id === r.id || p.archived_at || p.in_library === false || p.coffee_id !== r.coffee_id || p.mode !== r.mode || isOriginal(p)) return null;
  const by = ratingsByUser(d, p.id), mine = by[uid];
  if (!mine || starsOf(mine) >= stars) return null;
  // the other one loves it as it is: hers stays, mine becomes a recipe of its own
  if (Object.entries(by).some(([u, t]) => u !== uid && starsOf(t) >= LIKED)) return null;
  return { recipe: p, before: starsOf(mine) };
}

export interface Step { brewId: string; stars: number; word: string }
/** my rated cups of a coffee, oldest first (hot and iced apart: the way with more cups), each with what it changed from the one before */
export function journey(d: Data, uid: string, coffeeId: string, last = 5): Step[] {
  const mine = cupsOf(d, coffeeId).flatMap(x => { const t = d.tastings.find(y => y.brew_session_id === x.b.id && y.user_id === uid); return t ? [{ ...x, stars: starsOf(t) }] : []; });
  const hot = mine.filter(x => x.f.params.mode !== 'iced'), ice = mine.filter(x => x.f.params.mode === 'iced');
  const line = ice.length > hot.length ? ice : hot;
  return line.map((x, i) => ({ brewId: x.b.id, stars: x.stars, word: i ? changeWord(x.f.params, line[i - 1].f.params) : 'البداية' })).slice(-last);
}
