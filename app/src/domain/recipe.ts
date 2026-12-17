// Recipe contract (schemaVersion 1) + deterministic validation.
// Pure functions only: no network, no AI. Used by the UI before saving/sending.

export type PourPattern = 'centered' | 'circular' | 'spiral';
export type BrewMode = 'hot' | 'iced';

export interface Pour {
  volumeMl: number;
  temperatureC: number;
  flowMlS: number;
  pattern: PourPattern;
  pauseAfterS: number;
  /** xBloom's agitation before/after this pour (kept from imports and sent back as is) */
  vibrateBefore?: boolean;
  vibrateAfter?: boolean;
}

export interface RecipeParams {
  schemaVersion: 1;
  mode: BrewMode;
  device: 'xbloom_studio';
  dripper: 'omni_dripper_2';
  doseG: number;
  brewWaterMl: number;   // water through the machine (pours only)
  iceG: number;          // iced: added by the user, never sent to pours
  postBrewWaterMl: number; // iced/bypass: added by the user after brewing
  grindSize: number;
  grindRpm: number;
  pours: Pour[];
}

// ───────── Limits and where they come from (keep these three apart) ─────────
// 1) INTEGRATION — what xBloom's recipe API accepts when we create a recipe (API_RANGES below, mirrored server-side in
//    supabase/functions/xbloom/brewcheck.ts). Source: denull0/xbloom-agent README "Recipe Parameters → Coffee (Omni dripper)"
//    (dose 1–31 g, grind 40–120, rpm 60–120, temperature 40–95 °C, flow 3.0–3.5 ml/s, pause 0–255 s, patterns centered/circular/spiral).
//    Pours: up to 9 entries in pourList, the bloom being the first one. Sources: xBloom Help Center, "Update Overview
//    iOS V1.0.10 / Android V1.0.14": "Limit recipe to a maximum of 9 pours"; and a live test on 2026-12-08 in the household
//    account: a 9-pour recipe (bloom + 8) was created (tableId 2536773) and read back with every field matching.
//    No documented minimum pour volume: the server only rejects 0 ml.
// 2) MACHINE — what the xBloom Studio itself is sold with (xbloom.com/pages/xbloom-studio, technical specifications):
//    80 grind settings, 18.75 μm per step, 60–120 RPM; centered / circular / spiral pours. The machine may heat higher than
//    95 °C (xBloom's own pages mention up to 98 °C), but the integration documents 95 °C, so the app never sends more until
//    that is confirmed against the API.
// 3) DRIPPER / BREW-QUALITY — advice only, never blocks a brew: xBloom's 18 g guidance for the Omni Dripper 2 (SAFE.dripperDoseG),
//    pours under 10 ml (SAFE.minPourMl), hot-water ratios under 1:7 iced / 1:8 hot (pages warn). Suggestions made by the app's
//    own engine keep to these; imported recipes and hand edits are only held to (1).

/** (1) Integration ranges — see the note above. */
export const API_RANGES = {
  doseG: { min: 1, max: 31 },
  grindSize: { min: 40, max: 120, step: 1 },
  grindRpm: { min: 60, max: 120, step: 1 },
  temperatureC: { min: 40, max: 95, step: 1 },
  flowMlS: { min: 3.0, max: 3.5, step: 0.1 },
  pauseAfterS: { min: 0, max: 255, step: 1 },
  patterns: ['centered', 'circular', 'spiral'] as PourPattern[],
} as const;

/** Limits used by the app. Dose is open up to what the machine accepts (API range); above
 *  xBloom's Omni Dripper 2 recommendation (18 g) we only show a non-blocking note. */
export const SAFE = {
  doseG: { min: API_RANGES.doseG.min, max: API_RANGES.doseG.max },
  dripperDoseG: 18,
  maxPours: 9,          // (1) integration: 9 pour entries, bloom included — see the note above
  minPourMl: 10,        // (3) advice only: the engine never makes smaller pours; elsewhere it is a warning
  /** heuristic only: a single pour above this multiple of the dose risks overflow in a small dripper */
  pourWarnPerGram: 6,
} as const;

/** Which fields are confirmed writable on the real xBloom integration. Phase 0 fills this in. */
export const FIELD_SUPPORT: Record<string, 'unverified' | 'verified' | 'unsupported'> = {
  doseG: 'unverified', grindSize: 'unverified', grindRpm: 'unverified',
  'pours.volumeMl': 'unverified', 'pours.temperatureC': 'unverified', 'pours.flowMlS': 'unverified',
  'pours.pattern': 'unverified', 'pours.pauseAfterS': 'unverified',
};

export type Severity = 'error' | 'warning';
export interface Issue { field: string; severity: Severity; message: string; suggestion?: string }

export interface Computed { pourTotalMl: number; ratio: number | null; finalBeverageTargetMl: number; estTimeS: number }

const round1 = (n: number) => Math.round(n * 10) / 10;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const onStep = (v: number, step: number) => Math.abs(v / step - Math.round(v / step)) < 1e-6;

export function compute(p: Pick<RecipeParams, 'doseG' | 'brewWaterMl' | 'pours' | 'iceG' | 'postBrewWaterMl'>): Computed {
  const pourTotalMl = round1((p.pours ?? []).reduce((s, x) => s + (isNum(x.volumeMl) ? x.volumeMl : 0), 0));
  const ratio = isNum(p.doseG) && p.doseG > 0 && isNum(p.brewWaterMl) ? round1(p.brewWaterMl / p.doseG) : null;
  // rough: pour time at flow rate + pauses (drawdown unknown → excluded, shown as "تقريبي")
  const estTimeS = Math.round((p.pours ?? []).reduce((s, x) =>
    s + (isNum(x.volumeMl) && isNum(x.flowMlS) && x.flowMlS > 0 ? x.volumeMl / x.flowMlS : 0) + (isNum(x.pauseAfterS) ? x.pauseAfterS : 0), 0));
  return { pourTotalMl, ratio, finalBeverageTargetMl: round1((p.brewWaterMl || 0) + (p.iceG || 0) + (p.postBrewWaterMl || 0)), estTimeS };
}

export type LooseParams = Partial<Omit<RecipeParams, 'pours'>> & { pours?: Partial<Pour>[] };
export function validate(p: LooseParams): Issue[] {
  const issues: Issue[] = [];
  const err = (field: string, message: string, suggestion?: string) => issues.push({ field, severity: 'error', message, suggestion });
  const warn = (field: string, message: string, suggestion?: string) => issues.push({ field, severity: 'warning', message, suggestion });

  if (p.schemaVersion !== 1) err('schemaVersion', 'إصدار الصيغة غير معروف (المتوقع 1).');
  if (p.mode !== 'hot' && p.mode !== 'iced') err('mode', 'نوع التحضير يجب أن يكون حار أو بارد.');
  if (p.device && p.device !== 'xbloom_studio') err('device', 'الجهاز المدعوم حاليًا xBloom Studio فقط.');
  if (p.dripper && p.dripper !== 'omni_dripper_2') err('dripper', 'القمع المدعوم حاليًا Omni Dripper 2 فقط.');

  // dose
  if (!isNum(p.doseG)) err('doseG', 'كمية البن ناقصة.');
  else if (p.doseG < SAFE.doseG.min || p.doseG > SAFE.doseG.max)
    err('doseG', `كمية البن \u200E${p.doseG} g خارج ما يقبله الجهاز (${SAFE.doseG.min}–\u200E${SAFE.doseG.max} g).`);
  else if (p.doseG > SAFE.dripperDoseG)
    warn('doseG', `\u200E${p.doseG} g أكثر من توصية xBloom للقمع (\u200E${SAFE.dripperDoseG} g) — انتبه لامتلاء القمع.`);

  // water
  if (!isNum(p.brewWaterMl) || p.brewWaterMl <= 0) err('brewWaterMl', 'كمية ماء التحضير ناقصة.');

  // grinder
  rangeCheck(p.grindSize, 'grindSize', 'درجة الطحن', API_RANGES.grindSize, err);
  rangeCheck(p.grindRpm, 'grindRpm', 'سرعة المطحنة', API_RANGES.grindRpm, err);

  // iced separation
  if (isNum(p.iceG) && p.iceG < 0) err('iceG', 'وزن الثلج لا يكون سالبًا.');
  if (isNum(p.postBrewWaterMl) && p.postBrewWaterMl < 0) err('postBrewWaterMl', 'الماء المضاف لا يكون سالبًا.');
  if (p.mode === 'hot' && ((p.iceG ?? 0) > 0)) err('iceG', 'وصفة حارة فيها ثلج — غيّر النوع إلى بارد أو احذف الثلج.');
  if (p.mode === 'iced' && !((p.iceG ?? 0) > 0) && !((p.postBrewWaterMl ?? 0) > 0))
    warn('iceG', 'وصفة باردة بدون ثلج أو ماء مضاف؛ تأكد من الكميات.');

  // pours
  const pours = Array.isArray(p.pours) ? p.pours : [];
  if (pours.length === 0) err('pours', 'لا توجد صبات.');
  if (pours.length > SAFE.maxPours) err('pours', `عدد الصبات ${pours.length} أكثر من الحد (${SAFE.maxPours}).`);
  pours.forEach((x, i) => {
    const f = (k: string) => `pours.${i}.${k}`;
    const n = i + 1;
    if (!isNum(x?.volumeMl) || x.volumeMl <= 0) err(f('volumeMl'), `الصبة ${n}: الكمية ناقصة.`);
    else {
      if (x.volumeMl < SAFE.minPourMl) warn(f('volumeMl'), `الصبة ${n}: \u200E${x.volumeMl} ml صغيرة جدًا.`);
      if (isNum(p.doseG) && x.volumeMl > p.doseG * SAFE.pourWarnPerGram)
        warn(f('volumeMl'), `الصبة ${n}: \u200E${x.volumeMl} ml كبيرة لجرعة \u200E${p.doseG} g وقد ترفع الماء في القمع. زمن التصريف يعتمد على البن والفلتر ولا يمكن ضمانه.`,
          `قسّمها إلى صبتين.`);
    }
    if (!isNum(x?.temperatureC)) err(f('temperatureC'), `الصبة ${n}: الحرارة ناقصة.`);
    else rangeCheck(x.temperatureC, f('temperatureC'), `الصبة ${n}: الحرارة`, API_RANGES.temperatureC, err);
    if (!isNum(x?.flowMlS)) err(f('flowMlS'), `الصبة ${n}: سرعة التدفق ناقصة.`);
    else rangeCheck(x.flowMlS, f('flowMlS'), `الصبة ${n}: التدفق`, API_RANGES.flowMlS, err);
    if (!x?.pattern || !API_RANGES.patterns.includes(x.pattern)) err(f('pattern'), `الصبة ${n}: نمط الصب غير مدعوم (${String(x?.pattern ?? 'ناقص')}).`, 'spiral / circular / centered');
    if (!isNum(x?.pauseAfterS)) err(f('pauseAfterS'), `الصبة ${n}: الانتظار ناقص.`);
    else rangeCheck(x.pauseAfterS, f('pauseAfterS'), `الصبة ${n}: الانتظار`, API_RANGES.pauseAfterS, err);
  });

  // totals: pours must equal brew water exactly (computed by code, never trusted from input)
  if (isNum(p.brewWaterMl) && pours.length && pours.every(x => isNum(x?.volumeMl))) {
    const { pourTotalMl } = compute(p as unknown as RecipeParams);
    if (Math.abs(pourTotalMl - p.brewWaterMl) > 0.5)
      err('pours', `مجموع الصبات \u200E${pourTotalMl} ml لا يساوي ماء التحضير \u200E${p.brewWaterMl} ml.`,
        `عدّل الصبة الأخيرة بـ \u200E${round1(p.brewWaterMl - pourTotalMl)} ml أو غيّر ماء التحضير إلى ${pourTotalMl}.`);
  }
  if (isNum(p.doseG) && isNum(p.brewWaterMl) && p.doseG > 0) {
    // iced is judged on the whole cup (hot water + ice); the hot water alone is meant to be short
    const cup = p.brewWaterMl + (p.mode === 'iced' ? (p.iceG ?? 0) + (p.postBrewWaterMl ?? 0) : 0);
    const r = cup / p.doseG;
    if (r < 10 || r > 20) warn('brewWaterMl', p.mode === 'iced' ? `نسبة التحضير (الماء + الثلج) 1:${round1(r)} غير معتادة.` : `النسبة 1:${round1(r)} غير معتادة للتقطير.`);
  }
  return issues;
}

function rangeCheck(v: unknown, field: string, label: string, r: { min: number; max: number; step?: number },
  err: (f: string, m: string, s?: string) => void) {
  if (!isNum(v)) { err(field, `${label} ناقصة.`); return; }
  if (v < r.min || v > r.max) err(field, `${label} ${v} خارج المدى (${r.min}–${r.max}).`);
  else if (r.step && !onStep(v, r.step)) err(field, `${label} ${v} لا تطابق خطوة الجهاز (${r.step}).`,
    `${round1(Math.round(v / r.step) * r.step)}`);
}

export const hasErrors = (issues: Issue[]) => issues.some(i => i.severity === 'error');

/** Canonical form: fixed key order, used for display, export and fingerprints. */
export function canonical(p: RecipeParams): RecipeParams {
  return {
    schemaVersion: 1, mode: p.mode, device: 'xbloom_studio', dripper: 'omni_dripper_2',
    doseG: p.doseG, brewWaterMl: p.brewWaterMl, iceG: p.iceG ?? 0, postBrewWaterMl: p.postBrewWaterMl ?? 0,
    grindSize: p.grindSize, grindRpm: p.grindRpm,
    pours: p.pours.map(x => ({ volumeMl: x.volumeMl, temperatureC: x.temperatureC, flowMlS: x.flowMlS, pattern: x.pattern, pauseAfterS: x.pauseAfterS, ...(x.vibrateBefore ? { vibrateBefore: true } : {}), ...(x.vibrateAfter ? { vibrateAfter: true } : {}) })),
  };
}

/** Same recipe in substance: key order (the database reorders JSON keys) or a fresh copy never count as a change. */
export const sameParams = (a: RecipeParams, b: RecipeParams) => a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

// Scaling and hot ↔ iced live in ./brew.ts (one engine for every screen).

/** Quantity helper: change one of dose/water/ratio while one other is locked. */
export function solveQuantity(input: { doseG?: number; brewWaterMl?: number; ratio?: number }, changed: 'doseG' | 'brewWaterMl' | 'ratio', locked: 'doseG' | 'brewWaterMl' | 'ratio') {
  let { doseG = 0, brewWaterMl = 0, ratio = 16 } = input;
  const free = (['doseG', 'brewWaterMl', 'ratio'] as const).find(k => k !== changed && k !== locked)!;
  if (free === 'brewWaterMl') brewWaterMl = Math.round(doseG * ratio);
  if (free === 'doseG') doseG = round1(brewWaterMl / ratio);
  if (free === 'ratio') ratio = round1(brewWaterMl / doseG);
  return { doseG, brewWaterMl, ratio, recalculated: free };
}

/** One-line diff between two versions, e.g. "الجرعة 18 ← 15، الطحنة 62 ← 60". */
export function diffSummary(a: RecipeParams, b: RecipeParams): string {
  const out: string[] = [];
  const cmp = (label: string, x: unknown, y: unknown) => { if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${label} ${fmt(x)} ← ${fmt(y)}`); };
  cmp('النوع', a.mode, b.mode); cmp('البن', a.doseG, b.doseG); cmp('الماء', a.brewWaterMl, b.brewWaterMl);
  cmp('الثلج', a.iceG, b.iceG); cmp('الطحنة', a.grindSize, b.grindSize); cmp('سرعة المطحنة', a.grindRpm, b.grindRpm);
  if (a.pours.length !== b.pours.length) out.push(`عدد الصبات ${a.pours.length} ← ${b.pours.length}`);
  else a.pours.forEach((x, i) => {
    const y = b.pours[i];
    (['volumeMl', 'temperatureC', 'flowMlS', 'pattern', 'pauseAfterS'] as const).forEach(k => {
      if (x[k] !== y[k]) out.push(`الصبة ${i + 1} ${POUR_LABEL[k]} ${fmt(x[k])} ← ${fmt(y[k])}`);
    });
  });
  return out.join('، ') || 'بدون تغيير';
}
const fmt = (v: unknown) => (v === undefined || v === null ? '—' : String(v));
export const POUR_LABEL = { volumeMl: 'الكمية', temperatureC: 'الحرارة', flowMlS: 'التدفق', pattern: 'النمط', pauseAfterS: 'الانتظار' } as const;
export const PATTERN_AR: Record<PourPattern, string> = { spiral: 'حلزوني', circular: 'دائري', centered: 'مركزي' };

export function blankRecipe(prefs?: { doseG?: number; brewWaterMl?: number; mode?: BrewMode }): RecipeParams {
  const doseG = prefs?.doseG ?? 18, brewWaterMl = prefs?.brewWaterMl ?? 288;
  return {
    schemaVersion: 1, mode: prefs?.mode ?? 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2',
    doseG, brewWaterMl, iceG: 0, postBrewWaterMl: 0, grindSize: NaN, grindRpm: NaN,
    pours: [{ volumeMl: brewWaterMl, temperatureC: NaN, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 0 }],
  };
}

/** Two recipes that would taste practically the same (same mode and pours count, ratio within 0.3, grind within 2, temperature within 1°). */
export function nearlySame(a: RecipeParams, b: RecipeParams): boolean {
  if (a.mode !== b.mode || a.pours.length !== b.pours.length) return false;
  const ratio = (p: RecipeParams) => (p.brewWaterMl + (p.iceG ?? 0)) / p.doseG;
  const t = (p: RecipeParams) => p.pours.reduce((s, x) => s + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.pours.reduce((s, x) => s + x.volumeMl, 0));
  return Math.abs(ratio(a) - ratio(b)) <= 0.3 && Math.abs(a.grindSize - b.grindSize) <= 2 && Math.abs(t(a) - t(b)) <= 1
    && Math.abs((a.iceG ?? 0) / a.doseG - (b.iceG ?? 0) / b.doseG) <= 0.5;
}
