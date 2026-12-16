// «ترطيب الفلتر»: a service recipe that only pours water (grinder OFF), sent through the SAME load path as any recipe.
// Wire facts (xbloom-ble, confirmed on hardware by its author): grind 0 → grinder-off pours opcode 0x44 with grind byte 0xFE.
// A rinse is never a coffee: it is never logged as an experiment, never touches stock, ratings or learning, never appears in the library.
import type { MPour, MRecipe } from './protocol';

export type RinsePattern = 'spiral' | 'ring' | 'center';
export interface RinseCfg { ml: number; tempC: number; pattern: RinsePattern }
/** the person's own rinse recipe in the official app: Omni, 54 ml, 90 °C, grinder OFF, one pour, nominal dose 6 g */
export const DEFAULT_RINSE: RinseCfg = { ml: 54, tempC: 90, pattern: 'spiral' };
export const RINSE_DOSE_G = 6;
export const RINSE_LIMITS = { mlMin: 20, mlMax: 150, tMin: 40, tMax: 95 };   // ml max: the ratio byte (ml/dose×10) must stay ≤ 255

export const sanitizeRinse = (c?: Partial<RinseCfg> | null): RinseCfg => {
  const n = (v: unknown, lo: number, hi: number, d: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
  const pat = c?.pattern === 'ring' || c?.pattern === 'center' || c?.pattern === 'spiral' ? c.pattern : DEFAULT_RINSE.pattern;
  return { ml: n(c?.ml, RINSE_LIMITS.mlMin, RINSE_LIMITS.mlMax, DEFAULT_RINSE.ml), tempC: n(c?.tempC, RINSE_LIMITS.tMin, RINSE_LIMITS.tMax, DEFAULT_RINSE.tempC), pattern: pat };
};

export function rinseRecipe(cfg?: Partial<RinseCfg> | null): MRecipe {
  const c = sanitizeRinse(cfg);
  const pour: MPour = { ml: c.ml, temp: c.tempC, pattern: c.pattern, agitation: false, pause: 0, rpm: 0, flow: 3.0 };
  return { dose: RINSE_DOSE_G, grind: 0, pours: [pour] };
}
