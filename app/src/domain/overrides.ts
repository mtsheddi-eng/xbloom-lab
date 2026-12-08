// Hand edits made on «حضّر» for this brew only (grind, mill speed, the pours). They sit on top of whatever the page computed
// (saved / suggested / pasted recipe, amounts, strength, taste), so changing the water or the strength keeps them:
//  • grind / rpm / temperature / flow / pattern / pause stay exactly as typed;
//  • the bloom keeps its size per gram of coffee (it wets the grounds, it doesn't follow the cup), capped at 40 % of the hot
//    water so enough is left to extract; the other pours keep their shares of what is left;
//  • a typed grind is never moved, also not hot ↔ iced — the page only suggests the usual iced step.
// Hand edits are respected inside what the machine accepts: only a split that can't be sent at all (a pour of 0 ml, too many
// pours) goes back to the computed one; a very small pour is the user's call and is only pointed out on the page.
import { API_RANGES, SAFE, canonical, type PourPattern, type RecipeParams } from './recipe';
import { ICE, iceShareOf } from './brew';

export interface Overrides {
  grind?: { v: number; mode: 'hot' | 'iced'; share: number };
  rpm?: number;
  pours?: { frac: number; temperatureC: number; flowMlS: number; pattern: PourPattern; pauseAfterS: number; vibrateBefore?: boolean; vibrateAfter?: boolean }[];
  bloom?: { ml: number; dose: number };   // first pour as typed, per gram of coffee
}
export const hasOverrides = (o: Overrides | null | undefined) => !!o && (o.grind != null || o.rpm != null || !!o.pours);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const step = (share: number) => Math.round(share * ICE.grindPerShare);

export function applyOverrides(q: RecipeParams, o: Overrides | null | undefined): { params: RecipeParams; dropped: boolean; grindHint: number | null } {
  if (!hasOverrides(o)) return { params: q, dropped: false, grindHint: null };
  let p: RecipeParams = { ...q };
  let grindHint: number | null = null;
  if (o!.grind) {
    const g = o!.grind.v;
    p.grindSize = Math.round(clamp(g, API_RANGES.grindSize.min, API_RANGES.grindSize.max));
    // typed for hot and now iced (or the reverse): keep it, and only say what the usual step would be
    const h = o!.grind.mode === 'hot' && q.mode === 'iced' ? g - step(iceShareOf(q)) : o!.grind.mode === 'iced' && q.mode === 'hot' ? g + step(o!.grind.share) : null;
    if (h != null && h !== g) grindHint = Math.round(clamp(h, API_RANGES.grindSize.min, API_RANGES.grindSize.max));
  }
  if (o!.rpm != null) p.grindRpm = o!.rpm;
  let dropped = false;
  if (o!.pours?.length) {
    const water = q.brewWaterMl, ps = o!.pours;
    const bloom = ps.length > 1 && o!.bloom ? Math.min(Math.round(o!.bloom.ml * q.doseG / o!.bloom.dose), Math.round(water * 0.4)) : null;
    const restW = bloom != null ? water - bloom : water, rest = bloom != null ? ps.slice(1) : ps;
    const restFrac = rest.reduce((a, x) => a + x.frac, 0) || 1; let acc = 0;
    const vols = rest.map((x, i) => { const v = i === rest.length - 1 ? restW - acc : Math.round(restW * x.frac / restFrac); acc += v; return v; });
    const all = bloom != null ? [bloom, ...vols] : vols;
    // every pour property the machine knows is kept (vibration included), only the volumes are re-split
    const pours = ps.map((x, i) => ({ volumeMl: all[i], temperatureC: x.temperatureC, flowMlS: x.flowMlS, pattern: x.pattern, pauseAfterS: x.pauseAfterS, ...(x.vibrateBefore ? { vibrateBefore: true } : {}), ...(x.vibrateAfter ? { vibrateAfter: true } : {}) }));
    if (pours.length <= SAFE.maxPours && pours.every(x => x.volumeMl >= 1)) p = { ...p, pours };
    else dropped = true;
  }
  return { params: canonical(p), dropped, grindHint };
}

/** What the user changed in the details editor, compared with what was shown. Amount changes are reported separately. */
export function editsFrom(shown: RecipeParams, next: RecipeParams, prev: Overrides | null): { amount?: { dose?: number; cup?: number; share?: number; mode?: 'hot' | 'iced' }; overrides: Overrides | null } {
  if (next.mode !== shown.mode) return { amount: { mode: next.mode }, overrides: prev };
  if (next.doseG !== shown.doseG) return { amount: { dose: next.doseG }, overrides: prev };
  const sumNext = next.pours.reduce((s, x) => s + x.volumeMl, 0);
  const o: Overrides = { ...(prev ?? {}) };
  const poursChanged = JSON.stringify(next.pours) !== JSON.stringify(shown.pours);
  if (poursChanged) { o.pours = next.pours.map(x => ({ frac: sumNext > 0 ? x.volumeMl / sumNext : 0, temperatureC: x.temperatureC, flowMlS: x.flowMlS, pattern: x.pattern, pauseAfterS: x.pauseAfterS, ...(x.vibrateBefore ? { vibrateBefore: true } : {}), ...(x.vibrateAfter ? { vibrateAfter: true } : {}) })); o.bloom = next.pours.length > 1 ? { ml: next.pours[0].volumeMl, dose: next.doseG } : undefined; }
  if (next.grindSize !== shown.grindSize) o.grind = { v: next.grindSize, mode: next.mode, share: iceShareOf(next) };
  if (next.grindRpm !== shown.grindRpm) o.rpm = next.grindRpm;
  // the water follows what was typed: the hot water field, or the pours when their total no longer matches it
  const water = next.brewWaterMl !== shown.brewWaterMl ? next.brewWaterMl : poursChanged && sumNext !== shown.brewWaterMl ? sumNext : null;
  if (water != null || next.iceG !== shown.iceG) {
    const hot = water ?? shown.brewWaterMl, ice = next.mode === 'iced' ? next.iceG : 0, cup = hot + ice;
    return { amount: { cup, ...(next.mode === 'iced' && cup > 0 ? { share: ice / cup } : {}) }, overrides: o };
  }
  return { overrides: o };
}
