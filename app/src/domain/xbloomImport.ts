// Turning an xBloom import (server reply) into the app's recipe without inventing anything.
import type { RecipeParams } from './recipe';

export interface ImportLike { params: RecipeParams; warnings: string[]; title?: string; raw?: Record<string, unknown> }

/** Fields xBloom did not send, in the app's own names (so the form can ask for them instead of guessing). */
export const importMissing = (r: ImportLike) => (r.warnings.find(w => w.startsWith('missing:'))?.slice(8).split(',') ?? [])
  .map(k => ({ dose: 'doseG', grinderSize: 'grindSize', rpm: 'grindRpm' } as Record<string, string>)[k] ?? k);

/** An ice amount written in text: «Ice 120g», «ثلج 120 غ», «الثلج: 120 جم», «120g ice», «١٢٠ غ ثلج». */
export function iceFromText(s: unknown): number | null {
  const t = String(s ?? '').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660));
  const m = t.match(/(?:\bice|الثلج|ثلج)\s*[:：-]?\s*(\d{2,3})\s*(?:g|gr|grams?|غ|غم|جم|جرام|ml|مل)?/i)
    ?? t.match(/(\d{2,3})\s*(?:g|gr|grams?|غ|غم|جم|جرام)\s*(?:of\s+)?(?:ice|ثلج)/i);
  const n = m ? Number(m[1]) : NaN;
  return n >= 10 && n <= 600 ? n : null;
}

/** Ice of an imported iced recipe: only what the source itself says (name, then any description / notes field). */
export function importIce(r: ImportLike): { iceG: number; known: boolean; from?: 'name' | 'description' } {
  const byName = iceFromText(r.title);
  if (byName != null) return { iceG: byName, known: true, from: 'name' };
  for (const [k, v] of Object.entries(r.raw ?? {})) {
    if (typeof v !== 'string' || !/desc|remark|note|intro|content|instruction|detail|tips|summary/i.test(k)) continue;
    const n = iceFromText(v); if (n != null) return { iceG: n, known: true, from: 'description' };
  }
  return { iceG: 0, known: false };
}

/** JSON turns NaN into null; back to NaN so the validator reports the gap. The server's suggested ice (1:16) is never used:
 *  an iced recipe gets the ice its source states, or none (to be chosen on «حضّر»). */
export const importParams = (r: ImportLike): RecipeParams => {
  const n = (v: unknown) => (typeof v === 'number' ? v : NaN);
  const iced = r.params.mode === 'iced';
  return { ...r.params, doseG: n(r.params.doseG), grindSize: n(r.params.grindSize), grindRpm: n(r.params.grindRpm), brewWaterMl: n(r.params.brewWaterMl),
    iceG: iced ? importIce(r).iceG : 0, postBrewWaterMl: n(r.params.postBrewWaterMl) || 0,
    pours: (r.params.pours ?? []).map(x => ({ ...x, volumeMl: n(x.volumeMl), temperatureC: n(x.temperatureC), flowMlS: n(x.flowMlS), pauseAfterS: n(x.pauseAfterS),
      pattern: (['spiral', 'circular', 'centered'].includes(x.pattern) ? x.pattern : '') as never })) };
};
