// Pure recipe rules shared by the edge function (Deno) and the app's tests (Node). No runtime APIs here.
export interface Pour { volumeMl: number; temperatureC: number; flowMlS: number; pattern: string; pauseAfterS: number; vibrateBefore?: boolean; vibrateAfter?: boolean }
export interface Params { schemaVersion: 1; mode: "hot" | "iced"; doseG: number; brewWaterMl: number; iceG: number; postBrewWaterMl: number; grindSize: number; grindRpm: number; pours: Pour[] }
export const PATTERN_TO_X: Record<string, number> = { centered: 1, spiral: 2, circular: 3 };

/** Server-side guard (mirrors the client validator; the client one is authoritative for UX). */
export function check(p: Params): string[] {
  const e: string[] = [];
  const n = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!n(p.doseG) || p.doseG < 1 || p.doseG > 31) e.push("dose_out_of_range");
  if (!n(p.grindSize) || p.grindSize < 40 || p.grindSize > 120) e.push("grind_out_of_range");
  if (!n(p.grindRpm) || p.grindRpm < 60 || p.grindRpm > 120) e.push("rpm_out_of_range");
  // 9 pour entries, bloom included: xBloom Help Center (iOS V1.0.10 / Android V1.0.14 "maximum of 9 pours") + live test 2026-12-08
  if (!Array.isArray(p.pours) || !p.pours.length || p.pours.length > 9) e.push("pours_invalid");
  else {
    for (const x of p.pours) {
      if (!n(x.volumeMl) || x.volumeMl <= 0) e.push("pour_volume");
      if (!n(x.temperatureC) || x.temperatureC < 40 || x.temperatureC > 95) e.push("pour_temperature");
      if (!n(x.flowMlS) || x.flowMlS < 3 || x.flowMlS > 3.5) e.push("pour_flow");
      if (!(x.pattern in PATTERN_TO_X)) e.push("pour_pattern");
      if (!n(x.pauseAfterS) || x.pauseAfterS < 0 || x.pauseAfterS > 255) e.push("pour_pause");
    }
    const sum = p.pours.reduce((s, x) => s + x.volumeMl, 0);
    if (Math.abs(sum - p.brewWaterMl) > 0.5) e.push("pour_sum_mismatch");
  }
  return [...new Set(e)];
}

/** `b` is `a` as brewed this time: another amount and/or hot ↔ iced (worked out by the app's brew engine).
 *  Everything that defines the recipe's character must match: pours count, temperatures, flow, pattern and pauses;
 *  the grind may move a few steps (iced grinds finer). Volumes are free but still pass check(). */
export function isDerivedFrom(b: Params, a: Params): boolean {
  if (!b || !Array.isArray(b.pours) || b.pours.length !== a.pours.length) return false;
  if (b.mode !== "hot" && b.mode !== "iced") return false;
  if (b.grindRpm !== a.grindRpm || Math.abs(b.grindSize - a.grindSize) > 6) return false;
  return b.pours.every((x, i) => { const y = a.pours[i];
    return x.temperatureC === y.temperatureC && x.flowMlS === y.flowMlS && x.pattern === y.pattern && x.pauseAfterS === y.pauseAfterS && !!x.vibrateBefore === !!y.vibrateBefore && !!x.vibrateAfter === !!y.vibrateAfter; });
}


/** xBloom has no ice field: an iced recipe carries its ice in the name (« · Ice 129g»). */
export const iceFromName = (name: unknown): number | null => { const m = String(name ?? "").match(/Ice (\d+)g/); return m ? Number(m[1]) : null; };
/** A recipe in xBloom fits these settings' ice only if its name says exactly this ice (iced) or no ice at all (hot). */
export const iceMatches = (p: Pick<Params, "mode" | "iceG">, name: unknown) => { const n = iceFromName(name); return p.mode === "iced" ? n === p.iceG : n === null; };

/** xBloom stores water as dose × ratio (2 decimals) and rejects pours that exceed it: round the ratio UP. (1e-9 guards float noise: 270/18 stays 15.) */
export const ratioOf = (p: Params) => Math.ceil((p.brewWaterMl / p.doseG) * 100 - 1e-9) / 100;
/** stored ratio × dose covers the pours (at most 1 ml over, as xBloom's own recipes do) */
export const ratioCovers = (p: Params, stored: unknown) => { const w = Number(stored) * p.doseG; return Number.isFinite(w) && w >= p.brewWaterMl - 0.01 && w - p.brewWaterMl <= 1; };
