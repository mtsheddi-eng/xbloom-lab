// What the recipe PLANS (never a reading from the machine). Everything returned here is an estimate and is shown as one.
import type { RecipeParams } from '../domain/recipe';

export interface Seg { i: number; startS: number; pourS: number; endS: number; ml: number; cumMl: number }
export interface Plan { segs: Seg[]; totalS: number; totalMl: number }

export function planOf(P: Pick<RecipeParams, 'pours'>): Plan {
  let t = 0, cum = 0; const segs: Seg[] = [];
  P.pours.forEach((p, i) => {
    const pourS = p.flowMlS > 0 ? p.volumeMl / p.flowMlS : 0;
    cum += p.volumeMl; segs.push({ i, startS: t, pourS, endS: t + pourS + (p.pauseAfterS || 0), ml: p.volumeMl, cumMl: cum });
    t += pourS + (p.pauseAfterS || 0);
  });
  return { segs, totalS: t, totalMl: cum };
}

/** planned poured water at second t (for the dashed «plan» line) */
export function plannedWaterAt(pl: Plan, t: number): number {
  let prev = 0;
  for (const s of pl.segs) {
    if (t < s.startS) return prev;
    if (t < s.startS + s.pourS) return prev + s.ml * ((t - s.startS) / Math.max(0.001, s.pourS));
    prev = s.cumMl;
  }
  return prev;
}

export type Phase = 'pouring' | 'waiting' | 'drawdown';
export interface Progress { pourIndex: number; pourCount: number; phase: Phase; remainingMl: number; remainingS: number }

/** ESTIMATE from the REAL water reading: which pour this is, pouring vs waiting, and what is left. `rising` = the real reading is increasing right now. */
export function progressOf(P: Pick<RecipeParams, 'pours'>, waterG: number, elapsedS: number, rising: boolean): Progress {
  const pl = planOf(P);
  const done = waterG >= pl.totalMl - 1;
  const idx = done ? pl.segs.length - 1 : Math.max(0, pl.segs.findIndex(s => waterG < s.cumMl - 1));
  return {
    pourIndex: idx, pourCount: pl.segs.length, phase: done ? 'drawdown' : rising ? 'pouring' : 'waiting',
    remainingMl: Math.max(0, Math.round((pl.totalMl - waterG) * 10) / 10), remainingS: Math.max(0, Math.round(pl.totalS - elapsedS)),
  };
}

/** the planned second at which the plan had poured `waterG` (inverse of plannedWaterAt): the real water reading mapped onto the plan's clock */
export function plannedTimeAtWater(pl: Plan, waterG: number): number {
  let prev = 0;
  for (const s of pl.segs) {
    if (waterG < s.cumMl - 0.5) return s.startS + s.pourS * Math.max(0, (waterG - prev) / Math.max(0.001, s.ml));
    prev = s.cumMl;
  }
  const l = pl.segs[pl.segs.length - 1];
  return l ? l.startS + l.pourS : 0;
}
