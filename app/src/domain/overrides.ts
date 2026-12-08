// Hand edits made on «حضّر» for this brew only (grind, mill speed, the pours). They sit on top of whatever the page computed
// (saved / suggested / pasted recipe, amounts, strength, taste), so changing the water or the strength keeps them:
//  • grind / rpm / temperature / flow / pattern / pause stay exactly as typed;
//  • pour sizes are kept as shares of the hot water and re-split when the water changes;
//  • hot ↔ iced moves a typed grind by the same step the engine uses (iced is ground a little finer), so the relation is kept.
// If a kept pour split can't fit the new water (a pour under the machine minimum), only the split goes back to the
// computed one and the rest of the edits stay.
import { API_RANGES, SAFE, canonical, type PourPattern, type RecipeParams } from './recipe';
import { ICE, iceShareOf } from './brew';

export interface Overrides {
  grind?: { v: number; mode: 'hot' | 'iced'; share: number };
  rpm?: number;
  pours?: { frac: number; temperatureC: number; flowMlS: number; pattern: PourPattern; pauseAfterS: number }[];
}
export const hasOverrides = (o: Overrides | null | undefined) => !!o && (o.grind != null || o.rpm != null || !!o.pours);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const step = (share: number) => Math.round(share * ICE.grindPerShare);

export function applyOverrides(q: RecipeParams, o: Overrides | null | undefined): { params: RecipeParams; dropped: boolean } {
  if (!hasOverrides(o)) return { params: q, dropped: false };
  let p: RecipeParams = { ...q };
  if (o!.grind) {
    let g = o!.grind.v;
    if (o!.grind.mode === 'hot' && q.mode === 'iced') g -= step(iceShareOf(q));
    if (o!.grind.mode === 'iced' && q.mode === 'hot') g += step(o!.grind.share);
    p.grindSize = Math.round(clamp(g, API_RANGES.grindSize.min, API_RANGES.grindSize.max));
  }
  if (o!.rpm != null) p.grindRpm = o!.rpm;
  let dropped = false;
  if (o!.pours?.length) {
    const water = q.brewWaterMl; let acc = 0;
    const pours = o!.pours.map((x, i) => {
      const v = i === o!.pours!.length - 1 ? water - acc : Math.round(water * x.frac); acc += v;
      return { volumeMl: v, temperatureC: x.temperatureC, flowMlS: x.flowMlS, pattern: x.pattern, pauseAfterS: x.pauseAfterS };
    });
    if (pours.length <= SAFE.maxPours && pours.every(x => x.volumeMl >= SAFE.minPourMl)) p = { ...p, pours };
    else dropped = true;
  }
  return { params: canonical(p), dropped };
}

/** What the user changed in the details editor, compared with what was shown. Amount changes are reported separately. */
export function editsFrom(shown: RecipeParams, next: RecipeParams, prev: Overrides | null): { amount?: { dose?: number; cup?: number; share?: number; mode?: 'hot' | 'iced' }; overrides: Overrides | null } {
  if (next.mode !== shown.mode) return { amount: { mode: next.mode }, overrides: prev };
  if (next.doseG !== shown.doseG) return { amount: { dose: next.doseG }, overrides: prev };
  const sumNext = next.pours.reduce((s, x) => s + x.volumeMl, 0);
  const o: Overrides = { ...(prev ?? {}) };
  const poursChanged = JSON.stringify(next.pours) !== JSON.stringify(shown.pours);
  if (poursChanged) o.pours = next.pours.map(x => ({ frac: sumNext > 0 ? x.volumeMl / sumNext : 0, temperatureC: x.temperatureC, flowMlS: x.flowMlS, pattern: x.pattern, pauseAfterS: x.pauseAfterS }));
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
