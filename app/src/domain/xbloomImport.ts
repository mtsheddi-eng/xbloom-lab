// Turning an xBloom import (server reply) into the app's recipe without inventing anything.
import type { RecipeParams } from './recipe';

export interface ImportLike { params: RecipeParams; warnings: string[] }

/** Fields xBloom did not send, in the app's own names (so the form can ask for them instead of guessing). */
export const importMissing = (r: ImportLike) => (r.warnings.find(w => w.startsWith('missing:'))?.slice(8).split(',') ?? [])
  .map(k => ({ dose: 'doseG', grinderSize: 'grindSize', rpm: 'grindRpm' } as Record<string, string>)[k] ?? k);

/** JSON turns NaN into null; back to NaN so the validator reports the gap. */
export const importParams = (r: ImportLike): RecipeParams => {
  const n = (v: unknown) => (typeof v === 'number' ? v : NaN);
  return { ...r.params, doseG: n(r.params.doseG), grindSize: n(r.params.grindSize), grindRpm: n(r.params.grindRpm), brewWaterMl: n(r.params.brewWaterMl),
    iceG: n(r.params.iceG) || 0, postBrewWaterMl: n(r.params.postBrewWaterMl) || 0,
    pours: (r.params.pours ?? []).map(x => ({ ...x, volumeMl: n(x.volumeMl), temperatureC: n(x.temperatureC), flowMlS: n(x.flowMlS), pauseAfterS: n(x.pauseAfterS),
      pattern: (['spiral', 'circular', 'centered'].includes(x.pattern) ? x.pattern : '') as never })) };
};
