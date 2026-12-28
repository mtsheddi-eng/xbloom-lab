// «الكوب الفايز»: of all my cups of one coffee (hot and iced apart), the one no later cup beat. It wins by my own word («أحلى» in the rating),
// or by more stars when I was not asked. The same settings brewed again are the same cup: its latest rating is the one that counts.
import type { Data } from './store';
import type { Brew, Recipe, Tasting } from './supabase';
import { brewFinal } from './brewFinal';
import { rootId } from './insights';
import { sameParams, type RecipeParams } from '../domain/recipe';
import { differs, LIKED, starsOf } from '../domain/taste';

export interface Champ { brew: Brew; recipe: Recipe; params: RecipeParams; stars: number;
  /** I said it myself, against another cup */ won: boolean; beaten?: { brew: Brew; params: RecipeParams } }
type D = Pick<Data, 'brews' | 'recipes' | 'versions' | 'tastings'>;

/** the reigning cup; `before`: as it stood before this brew (what a new cup is compared with) */
export function champion(d: D, uid: string, coffeeId: string, mode: 'hot' | 'iced', before?: Brew): Champ | null {
  const rated = new Map<string, Tasting>(d.tastings.filter(t => t.user_id === uid).map(t => [t.brew_session_id, t]));
  if (!rated.size) return null;
  const rec = new Map(d.recipes.filter(r => r.coffee_id === coffeeId).map(r => [r.id, r]));
  let c: Champ | null = null;
  for (const b of d.brews.filter(x => x.status === 'brewed' && rec.has(x.recipe_id) && rated.has(x.id) && (!before || (x.id !== before.id && x.created_at < before.created_at))).sort((a, z) => a.created_at.localeCompare(z.created_at))) {
    const f = brewFinal(d, b.id); if (!f || f.params.mode !== mode) continue;
    const t = rated.get(b.id)!, me: Champ = { brew: b, recipe: rec.get(b.recipe_id)!, params: f.params, stars: starsOf(t), won: false };
    if (!c) { c = me; continue; }
    if (sameParams(f.params, c.params)) { c = { ...me, won: c.won, ...(c.beaten ? { beaten: c.beaten } : {}) }; continue; }
    const asked: boolean = t.vs_brew_id === c.brew.id && t.vs != null, on: { brew: Brew; params: RecipeParams } = { brew: c.brew, params: c.params };
    if (asked ? t.vs === 1 : me.stars > c.stars || (me.stars === c.stars && !c.won)) c = { ...me, won: asked, beaten: on };
  }
  return c;
}
/** worth showing as a winner: I liked it, and it really stood against another cup */
export const winner = (d: D, uid: string, coffeeId: string, mode: 'hot' | 'iced'): Champ | null => { const c = champion(d, uid, coffeeId, mode); return c && c.beaten && c.stars >= LIKED ? c : null; };
/** the recipe a cup I called better belongs to: it goes before the others of its coffee */
export const wonRecipe = (d: D, uid: string, coffeeId: string, mode: 'hot' | 'iced'): string | null => { const c = winner(d, uid, coffeeId, mode); return c?.won ? rootId(c.recipe) : null; };

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
/** which cup it was, as we would say it: «كوبك اللي قبل» / «كوب أمس» / «كوب الأحد» / «كوب 12 ديسمبر» */
export function cupDay(iso: string, now = new Date()): string {
  const t = new Date(iso), day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((day(now) - day(t)) / 86400000);
  return n <= 0 ? 'كوبك اللي قبل' : n === 1 ? 'كوب أمس' : n < 7 ? `كوب ${DAYS[t.getDay()]}` : `كوب ${t.getDate()} ${MONTHS[t.getMonth()]}`;
}
/** up to two differences that can be tasted; null when they are the same, or two different recipes altogether */
export function gap(a: RecipeParams, b: RecipeParams): string | null {
  const x = differs(a, b); return !x.length || x.length > 2 ? null : x.map(([w]) => /^(أنعم|أخشن)$/.test(w) ? `طحنة ${w}` : w).join('، ');
}
