// Code-only recommendations (no AI): suggested coffee, last success, ratings per person.
import type { Data, Prefs } from './store';
import type { Brew, Coffee, Lot, Recipe, Tasting } from './supabase';
import { LIKED, starsOf } from '../domain/taste';


/** a changed recipe that beat the one it came from lives inside it: a hidden tag says where, and its cups count there */
export const IN_TAG = '·in:';
export const rootId = (r: Pick<Recipe, 'id' | 'tags'>) => r.tags?.find(t => t.startsWith(IN_TAG))?.slice(IN_TAG.length) ?? r.id;

export const daysSince = (iso: string | null | undefined) => iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : null;

export function activeLot(d: Pick<Data, 'lots'>, coffeeId: string): Lot | undefined {
  return d.lots
    .filter(l => l.coffee_id === coffeeId && !l.archived_at)
    .sort((a, b) => (b.roast_date ?? b.created_at).localeCompare(a.roast_date ?? a.created_at))[0];
}

export function lotLabel(l: Lot | undefined): string {
  if (!l) return 'لا توجد عبوة';
  const age = daysSince(l.roast_date);
  const parts = [l.remaining_g == null ? 'الكمية غير معروفة' : `\u200E${fmtG(l.remaining_g)} g متبقية`];
  if (age != null) parts.push(age === 0 ? 'محمّص اليوم' : `محمّص قبل ${age} ${age >= 3 && age <= 10 ? 'أيام' : 'يوم'}`);
  return parts.join(' · ');
}
export const fmtG = (n: number | null | undefined) => n == null ? '—' : (Math.round(Number(n) * 10) / 10).toString();

export function brewsForRecipe(d: Pick<Data, 'brews'> & Partial<Pick<Data, 'recipes'>>, recipeId: string): Brew[] {
  const inside = new Set((d.recipes ?? []).filter(r => r.id !== recipeId && rootId(r) === recipeId).map(r => r.id));
  return d.brews.filter(b => (b.recipe_id === recipeId || inside.has(b.recipe_id)) && b.status === 'brewed');
}
/** Latest tasting per user for a recipe — shown separately, never averaged. */
export function ratingsByUser(d: Pick<Data, 'brews' | 'tastings'> & Partial<Pick<Data, 'recipes'>>, recipeId: string): Record<string, Tasting> {
  const ids = new Set(brewsForRecipe(d, recipeId).map(b => b.id));
  const out: Record<string, Tasting> = {};
  for (const t of [...d.tastings].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    if (ids.has(t.brew_session_id)) out[t.user_id] = t;
  return out;
}
export const isSuccess = (t?: Tasting) => !!t && starsOf(t) >= LIKED;

/** The last recipe that worked for *me* (my own tasting), for one-tap re-brew without AI. */
export function lastSuccess(d: Data, uid: string): { recipe: Recipe; brew: Brew; tasting: Tasting } | null {
  const mine = d.tastings.filter(t => t.user_id === uid && isSuccess(t)).sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const t of mine) {
    const brew = d.brews.find(b => b.id === t.brew_session_id);
    const recipe = brew && d.recipes.find(r => r.id === brew.recipe_id && !r.archived_at);
    if (brew && recipe) return { recipe, brew, tasting: t };
  }
  return null;
}

export interface Ranked { recipe: Recipe; why: string; stars?: number; pinned?: boolean }
/** Recipes of a coffee in my order: the one I pinned, then my own stars, then the other's, then newest. One never tried stands between «ينقصها شيء» and «زينة». */
export function rankRecipesForCoffee(d: Data, uid: string, coffeeId: string, mode?: 'hot' | 'iced'): Ranked[] {
  const rs = d.recipes.filter(r => r.coffee_id === coffeeId && !r.archived_at && r.in_library !== false);
  return rs.map(r => {
    const by = ratingsByUser(d, r.id), pinned = isPinned(d, uid, r.id);
    const mine = by[uid]; const other = Object.entries(by).find(([u]) => u !== uid)?.[1];
    const score = (pinned ? 1000 : 0) + (mine ? starsOf(mine) : 2.5) * 30 + (other ? (starsOf(other) - 2.5) * 6 : 0) + (r.created_by === uid ? 1 : 0) + (mode && r.mode === mode ? 2 : 0);
    const t = mine ?? other;
    return { recipe: r, why: mine ? 'تقييمك' : other ? 'other' : '', score, ...(t ? { stars: starsOf(t) } : {}), ...(pinned ? { pinned } : {}) };
  }).sort((a, b) => b.score - a.score || b.recipe.updated_at.localeCompare(a.recipe.updated_at));
}
export const isPinned = (d: Pick<Data, 'favorites'>, uid: string | null | undefined, recipeId: string) => d.favorites.some(f => f.recipe_id === recipeId && f.user_id === uid);
/** «معتمدتي» for a coffee, hot or iced: the one I pinned, else my best with four stars or more; null while nothing earned it */
export function approved(d: Data, uid: string, coffeeId: string, mode: 'hot' | 'iced'): Recipe | null {
  const top = rankRecipesForCoffee(d, uid, coffeeId).find(x => (x.recipe.mode ?? 'hot') === mode && x.recipe.current_version_id);
  if (!top) return null;
  return top.pinned || isSuccess(ratingsByUser(d, top.recipe.id)[uid]) ? top.recipe : null;
}

/** Counts app launches (per device): the home suggestion rotates among the good candidates each time the app is opened. */
export const launchRot: number = (() => { try { const n = (Number(localStorage.getItem('xbl-launch')) || 0) + 1; localStorage.setItem('xbl-launch', String(n)); return n; } catch { return 0; } })();

export function suggestCoffee(d: Data, uid: string, prefs: Prefs, rot = 0): { coffee: Coffee; reason: string } | null {
  const track = false;   // stock tracking is retired: every coffee is a candidate, bags and quantities play no part
  const scored = d.coffees.filter(c => !c.archived_at).map(c => {
    const lot = track ? activeLot(d, c.id) : undefined;
    if (track && !lot) return null;
    if (lot && lot.remaining_g != null && lot.remaining_g < (prefs.mode === "iced" ? prefs.iced?.doseG ?? prefs.doseG : prefs.doseG)) return null;
    const recipeIds = new Set(d.recipes.filter(r => r.coffee_id === c.id).map(r => r.id));
    const brewIds = new Set(d.brews.filter(b => recipeIds.has(b.recipe_id) && b.status === 'brewed').map(b => b.id));
    const mine = d.tastings.filter(t => t.user_id === uid && brewIds.has(t.brew_session_id));
    const avg = mine.length ? mine.reduce((s, t) => s + starsOf(t), 0) / mine.length : null;
    const age = lot ? daysSince(lot.roast_date) : null;
    const fresh = age == null ? 0 : age < 5 ? -1 : age <= 35 ? 1 : age <= 60 ? 0 : -1;
    const lastBrew = d.brews.filter(b => recipeIds.has(b.recipe_id) && b.status === 'brewed').sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const restDays = daysSince(lastBrew?.created_at) ?? 99;
    const score = (avg ?? 3) * 1.2 + fresh + Math.min(restDays, 3) * 0.3;
    const reasons: string[] = [];
    if (avg != null && avg >= LIKED) reasons.push('أعجبتك في تجاربك السابقة');
    else if (avg == null) reasons.push('ما جرّبته بعد');
    if (age != null && age >= 5 && age <= 35) reasons.push(`عمر التحميص ${age} ${age >= 3 && age <= 10 ? 'أيام' : 'يوم'}`);
    if (age != null && age < 5) reasons.push('التحميص جديد جدًا');
    if (lot && lot.remaining_g != null && lot.remaining_g < 60) reasons.push('الكمية قاربت تنتهي');
    return { coffee: c, reason: reasons.join(' · ') || '', score };
  }).filter(Boolean) as { coffee: Coffee; reason: string; score: number }[];
  scored.sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  // rotate among the strong candidates (within 1.2 points of the best, at most 4) so the home card isn't stuck on one coffee
  const pool = scored.filter(x => x.score >= scored[0].score - 1.2).slice(0, 4);
  return pool[rot % pool.length];
}

/** «قهوة اليوم» stays put: the coffee of my last cup while it is one I like or one with a change waiting, else the last one I liked, else a suggestion */
export function steadyCoffee(d: Data, uid: string, waiting: (coffeeId: string) => boolean): Coffee | null {
  const coffeeOf = (rid?: string) => { const c = d.coffees.find(x => x.id === d.recipes.find(r => r.id === rid)?.coffee_id); return c && !c.archived_at ? c : null; };
  const brew = new Map(d.brews.filter(b => b.status === 'brewed').map(b => [b.id, b]));
  const mine = d.tastings.filter(t => t.user_id === uid && brew.has(t.brew_session_id)).sort((a, b) => brew.get(b.brew_session_id)!.created_at.localeCompare(brew.get(a.brew_session_id)!.created_at));
  const last = mine[0] && coffeeOf(brew.get(mine[0].brew_session_id)!.recipe_id);
  if (last && (isSuccess(mine[0]) || waiting(last.id))) return last;
  for (const t of mine) { const c = isSuccess(t) && coffeeOf(brew.get(t.brew_session_id)!.recipe_id); if (c) return c; }
  return null;
}
/** «اقترح لي»: something else than `not`: a coffee I never rated first, then the one I have not had for longest; each tap gives the next one */
export function otherCoffees(d: Data, uid: string, not: string): Coffee[] {
  const cof = new Map(d.recipes.map(r => [r.id, r.coffee_id])), of = new Map(d.brews.map(b => [b.id, cof.get(b.recipe_id)]));
  const rated = new Set(d.tastings.filter(t => t.user_id === uid).map(t => of.get(t.brew_session_id)));
  return coffeesByRecentUse(d).reverse().filter(c => c.id !== not).sort((a, b) => Number(rated.has(a.id)) - Number(rated.has(b.id)));
}

export function relTime(iso: string): string {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'الآن';
  if (m < 60) return `قبل ${m} د`;
  const h = Math.round(m / 60); if (h < 24) return `قبل ${h} س`;
  const dd = Math.round(h / 24); return dd === 1 ? 'أمس' : dd === 2 ? 'قبل يومين' : `قبل ${dd} ${dd <= 10 ? 'أيام' : 'يوم'}`;
}

/** The recipe «حضّر» uses for a coffee: best ranked recipe with a version, or null (then a reference suggestion is built). */
export function brewTarget(d: Data, uid: string, coffeeId: string, mode?: 'hot' | 'iced'): { recipe: Recipe; why: string } | null {
  return rankRecipesForCoffee(d, uid, coffeeId, mode).find(x => x.recipe.current_version_id) ?? null;
}

/** How a recipe sits with the two of us, in one short phrase (from each person's latest tasting). */
export type Shared = 'both' | 'me' | 'partner' | 'fix' | 'untried' | 'mixed';
export function sharedTaste(d: Pick<Data, 'brews' | 'tastings'> & Partial<Pick<Data, 'recipes'>>, recipeId: string, uid: string, partnerId?: string | null): Shared {
  const by = ratingsByUser(d, recipeId);
  const me = by[uid], pa = partnerId ? by[partnerId] : undefined;
  if (!me && !pa) return 'untried';
  const ok = (t?: Tasting) => isSuccess(t);
  if (ok(me) && (!partnerId || ok(pa))) return partnerId ? 'both' : 'me';
  if (ok(me) && !ok(pa)) return 'me';
  if (!ok(me) && ok(pa)) return 'partner';
  if (me?.verdict === 'needs_work' || pa?.verdict === 'needs_work') return 'fix';
  return 'mixed';
}

/** active coffees, ordered by the last time each was brewed (never-brewed ones follow, newest first) — used by the home strip and the brew page */
export function coffeesByRecentUse(d: Pick<Data, 'coffees' | 'recipes' | 'brews'>): Coffee[] {
  const coffeeOf = new Map(d.recipes.map(r => [r.id, r.coffee_id]));
  const last = new Map<string, string>();
  for (const b of d.brews) { if (b.status === 'cancelled') continue; const cid = coffeeOf.get(b.recipe_id); if (cid && (last.get(cid) ?? '') < b.created_at) last.set(cid, b.created_at); }
  return d.coffees.filter(c => !c.archived_at).sort((a, b) => (last.get(b.id) ?? '').localeCompare(last.get(a.id) ?? '') || b.updated_at.localeCompare(a.updated_at));
}
