// The one place every amount is worked out: scaling, hot ↔ iced, cup totals and what ends up in the cup.
// Pure functions, no network. Every screen (recipe page, brew sheet, suggestions, editor, xBloom send) goes through here,
// so the same recipe gives the same numbers wherever it is changed from.
//
// Iced = Japanese-style / flash brew: hot water through the machine straight onto ice in the server.
//  - the cup keeps the strength of the recipe (coffee : (hot water + ice)) — common practice puts that around 1:15–1:17;
//  - about 60 % hot water / 40 % ice is the most common split (30–50 % is the usual range);
//  - «ترطيب البن» (bloom) = the first pour on the grounds: part of the recipe and of the brew water, kept as is by a conversion;
//  - «ترطيب الفلتر» (rinse) is NOT part of any recipe here: the user runs it as a separate xBloom recipe, so it never enters water, ice or ratio;
//  - less hot water means less contact time, so the grind goes a little finer, in proportion to the ice share.
import { API_RANGES, SAFE, type BrewMode, type Pour, type RecipeParams } from './recipe';

export const ICE = { share: 0.4, min: 0.2, max: 0.6, step: 0.05, grindPerShare: 10 } as const;
/** Dry grounds keep roughly 2 ml of water per gram (commonly quoted 2–2.2). */
export const ABSORB_ML_PER_G = 2;

const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sum = (ps: Pour[]) => ps.reduce((s, x) => s + x.volumeMl, 0);

/** Everything the coffee meets: machine water + ice + water added after brewing. */
export const cupMl = (p: Pick<RecipeParams, 'brewWaterMl' | 'iceG' | 'postBrewWaterMl'>) => (p.brewWaterMl || 0) + (p.iceG || 0) + (p.postBrewWaterMl || 0);
/** Strength of the finished cup (1:x). For hot recipes this is the brew ratio. */
export const cupRatio = (p: RecipeParams) => p.doseG > 0 ? r1(cupMl(p) / p.doseG) : 0;
export const iceShareOf = (p: RecipeParams) => { const c = cupMl(p); return c > 0 ? (p.iceG || 0) / c : 0; };
/** Roughly what ends up in the cup: machine water minus what the grounds keep, plus ice and added water. */
export const yieldMl = (p: RecipeParams) => Math.max(0, Math.round(p.brewWaterMl - p.doseG * ABSORB_ML_PER_G + (p.iceG || 0) + (p.postBrewWaterMl || 0)));

/**
 * Pours re-sized to `water` ml in total. keepBloom: the first pour stays exactly as it is and only the others change
 * (used for hot ↔ iced). Otherwise all pours keep their proportions (used for amount changes). The total is always exact.
 */
export function setBrewWater(pours: Pour[], water: number, keepBloom: boolean): Pour[] {
  const out = pours.map(x => ({ ...x }));
  if (!out.length) return out;
  const fixed = keepBloom && out.length > 1 ? out[0].volumeMl : 0;
  const from = fixed ? 1 : 0;
  const target = water - fixed;
  // not enough water left for this many pours → the last two become one (heavy ice on a small dose); proportional only when two are left
  if (fixed && target < SAFE.minPourMl * (out.length - 1)) {
    if (out.length <= 2) return setBrewWater(pours, water, false);
    const a = out[out.length - 2], b = out[out.length - 1];
    return setBrewWater([...out.slice(0, -2), { ...a, volumeMl: a.volumeMl + b.volumeMl, pauseAfterS: b.pauseAfterS }], water, true);
  }
  const now = sum(out.slice(from)) || 1;
  for (let i = from; i < out.length; i++) out[i].volumeMl = Math.max(SAFE.minPourMl, Math.round(out[i].volumeMl * target / now));
  // rounding lands on the last pour; if that leaves it too small, the shortfall comes from the largest pour
  const last = out.length - 1;
  out[last].volumeMl += water - sum(out);
  if (out[last].volumeMl < SAFE.minPourMl && last > from) {
    const short = SAFE.minPourMl - out[last].volumeMl; out[last].volumeMl = SAFE.minPourMl;
    let big = from; for (let i = from; i < last; i++) if (out[i].volumeMl > out[big].volumeMl) big = i;
    out[big].volumeMl -= short;
  }
  return out;
}

/** Same grams, new amount of hot water: the bloom keeps its size (it wets the grounds, it doesn't follow the cup),
 *  but never more than 40 % of the hot water so enough is left to extract; the other pours share the rest in their proportions. */
export function rewater(pours: Pour[], water: number): Pour[] {
  if (pours.length < 2) return setBrewWater(pours, water, false);
  const cap = Math.round(water * 0.4);
  const p0 = pours[0].volumeMl > cap ? [{ ...pours[0], volumeMl: cap }, ...pours.slice(1)] : pours;
  return setBrewWater(p0, water, true);
}

/** Same recipe for another amount of coffee: water, ice, added water and every pour (bloom included) change together. */
export function scale(p: RecipeParams, doseG: number): RecipeParams {
  const dose = r1(clamp(doseG, SAFE.doseG.min, SAFE.doseG.max));
  if (!(p.doseG > 0) || dose === p.doseG) return p;
  const k = dose / p.doseG;
  const water = Math.round(p.brewWaterMl * k);
  return { ...p, doseG: dose, brewWaterMl: water, iceG: Math.round((p.iceG || 0) * k), postBrewWaterMl: Math.round((p.postBrewWaterMl || 0) * k), pours: setBrewWater(p.pours, water, false) };
}

const grindStep = (share: number) => Math.round(share * ICE.grindPerShare);
const fitGrind = (g: number) => Math.round(clamp(g, API_RANGES.grindSize.min, API_RANGES.grindSize.max));
const fitShare = (s: number) => clamp(Math.round(s / ICE.step) * ICE.step, ICE.min, ICE.max);

/** Hot → iced at the same cup strength: part of the water becomes ice in the server, bloom unchanged, grind a little finer. */
export function toIced(p: RecipeParams, share: number = ICE.share, exact = false): RecipeParams {
  share = Number.isFinite(share) ? share : ICE.share;
  if (p.mode === 'iced') return withIceShare(p, share, exact);
  const s = exact ? clamp(share, 0, ICE.max) : fitShare(share);
  const cup = p.brewWaterMl + (p.postBrewWaterMl || 0);
  const hot = Math.round(cup * (1 - s));
  return { ...p, mode: 'iced', brewWaterMl: hot, iceG: cup - hot, postBrewWaterMl: 0, grindSize: fitGrind(p.grindSize - grindStep(s)), pours: setBrewWater(p.pours, hot, true) };
}

/** Iced → hot at the same cup strength: the ice goes back into the brew water, bloom unchanged, grind back to coarser. */
export function toHot(p: RecipeParams): RecipeParams {
  if (p.mode === 'hot') return p;
  const cup = cupMl(p);
  return { ...p, mode: 'hot', brewWaterMl: cup, iceG: 0, postBrewWaterMl: 0, grindSize: fitGrind(p.grindSize + grindStep(iceShareOf(p))), pours: setBrewWater(p.pours, cup, true) };
}

/** Iced recipe with more or less ice, same cup and strength. */
export function withIceShare(p: RecipeParams, share: number, exact = false): RecipeParams {
  const s = exact ? share : fitShare(share);
  const old = fitShare(iceShareOf(p)); // compared on the same 5 % steps, so rounding never moves the grind
  const cup = cupMl(p), post = p.postBrewWaterMl || 0;
  const hot = Math.round((cup - post) * (1 - s));
  if (hot === p.brewWaterMl) return p;
  const ice = cup - post - hot;
  return { ...p, brewWaterMl: hot, iceG: ice, grindSize: fitGrind(p.grindSize + grindStep(old) - grindStep(s)), pours: setBrewWater(p.pours, hot, true) };
}

/** Things to tell the user about an iced split before brewing (never blocks; the validator blocks real errors). */
export function icedWarnings(p: RecipeParams): string[] {
  if (p.mode !== 'iced') return [];
  const out: string[] = [];
  const br = p.doseG > 0 ? p.brewWaterMl / p.doseG : 0;
  if (br < 7) out.push(`الماء الحار قليل على البن. قلّل الثلج أو كبّر الكوب.`);
  if (p.pours.length > 1 && p.pours[0].volumeMl > p.brewWaterMl * 0.45) out.push(`ترطيب البن (\u200E${p.pours[0].volumeMl} ml) ياخذ ${Math.round(p.pours[0].volumeMl / p.brewWaterMl * 100)}٪ من الماء الحار، فيبقى للصبات \u200E${p.brewWaterMl - p.pours[0].volumeMl} ml فقط.`);
  if (p.pours.some(x => x.volumeMl < SAFE.minPourMl)) out.push('بعض الصبات صارت أقل من \u200E10 ml. قلّل الثلج.');
  return out;
}

export interface BrewView { mode?: BrewMode; doseG?: number; cupMl?: number; iceShare?: number }

/**
 * The recipe as it will be brewed this time. Always worked out from the saved original, never from a previous view,
 * so switching hot/iced or amounts back and forth can't pile up changes.
 * Amount: either grams (doseG) or the whole cup in ml (cupMl = hot water + ice), keeping the strength.
 */
export function derive(orig: RecipeParams, v: BrewView = {}): RecipeParams {
  const mode = v.mode ?? orig.mode;
  let p: RecipeParams;
  if (mode === 'iced') p = orig.mode === 'iced' ? (v.iceShare != null ? withIceShare(orig, v.iceShare) : orig) : toIced(orig, v.iceShare ?? ICE.share);
  else p = toHot(orig);
  const dose = v.doseG ?? (v.cupMl != null && v.cupMl > 0 ? r1(v.cupMl / (cupMl(p) / p.doseG)) : p.doseG);
  const sized = scale(p, dose);
  // split again at the final size so hot water + ice show the exact chosen share (no rounding drift from scaling)
  return sized.mode === 'iced' && sized !== p ? (v.iceShare != null ? withIceShare(sized, v.iceShare) : withIceShare(sized, iceShareOf(p), true)) : sized;
}

/** Short brewing steps for the card (what to put where, before pressing start). */
export function steps(p: RecipeParams): string[] {
  const out: string[] = [];
  if (p.mode === 'iced' && p.iceG > 0) out.push(`حط \u200E${p.iceG} g ثلج في الكوب قبل ما تبدأ`);
  out.push(`\u200E${p.doseG} g بن على طحنة ${p.grindSize}`);
  out.push(`الجهاز يصب \u200E${p.brewWaterMl} ml ماء حار على ${p.pours.length} ${p.pours.length === 1 ? 'صبة' : 'صبات'}${p.pours.length > 1 ? ` (ترطيب البن \u200E${p.pours[0].volumeMl} ml ضمنها)` : ''}`);
  if (p.postBrewWaterMl > 0) out.push(`بعد التحضير أضف \u200E${p.postBrewWaterMl} ml ماء`);
  if (p.mode === 'iced') out.push('حرّك الكوب لين يذوب أغلب الثلج، وصبّها على ثلج جديد');
  return out;
}

/** water whose ratio to the beans is a whole tenth (18 g → 126 ml, not 125): the machine and the xBloom app both work in tenths. Only a few ml are moved, else it is left */
export function evenWater(waterMl: number, doseG: number): number {
  for (let d = 0; d <= 5; d++) for (const w of [waterMl + d, waterMl - d]) if ((w * 10) % doseG === 0) return w;
  return waterMl;
}
