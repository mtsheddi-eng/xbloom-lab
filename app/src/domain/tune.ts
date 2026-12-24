// Strength + taste engine. Always works from a fixed base recipe (saved or suggested), never from its own previous output,
// so changing the choices back and forth can't pile up. The grams are never touched.
//
//  • Strength sets the cup concentration only: whole cup (hot water + ice) ± a step at the same grams. Operational setting
//    (start value, tuned later from tastings), not a fixed law.
//  • Taste sets how the coffee is extracted, never the amount of water: pour structure, bloom, agitation, and only where the
//    coffee allows it a little heat or grind. Each taste has its own method:
//      حلاوة      — even extraction: longer bloom, more of the early water in the 2nd pour (4:6 method: smaller first part → sweeter).
//      أقل حموضة  — the same 4:6 shift plus more extraction (heat, else a finer grind); little for coffees that are already low-acid.
//      فاكهية     — front-loaded: bigger bloom (brighter, 4:6), heat for light/washed coffees; almost nothing for coffees with no fruit.
//      وضوح       — less agitation: fewer pours, later pours in the centre; coarser only for fines-prone naturals.
//      قوام       — more agitation and contact: one more pour, circular pours, finer grind (less for naturals/dark roasts).
//    Sources (expert practice, adapted): Kasuya 4:6, Hoffmann / Rao / Hedrick pour structure, roast & process tables of
//    the xBloom brewing reference. Values are small and capped; tastings move them per person and per coffee.
//  • Hot vs iced: iced has less hot water, so bloom and pours are kept inside the hot water and extra pours are only added
//    when there is enough water for them.
import { API_RANGES, SAFE, canonical, type Pour, type RecipeParams } from './recipe';
import { cupMl, iceShareOf, rewater, toHot, toIced } from './brew';

export type Strength = -1 | 0 | 1;
export type TasteGoal = 'متوازنة' | 'حلاوة أكثر' | 'فاكهية' | 'قوام أعلى' | 'حموضة أقل' | 'وضوح';
export interface TuneCoffee { roast: number | null; process: 'washed' | 'natural' | 'honey' | 'anaerobic' | null; flavors: Set<string> }
/** What one person's own tastings of this coffee (same hot/iced) keep saying. */
export interface Learned { grind: number; cupPct: number; notes: string[] }
export type Basis = 'تشغيلي' | 'خبرة' | 'تجريبي' | 'تقييماتك';   // تجريبي: the 4:6 pour split, adapted to the Omni Dripper 2, not proven for every coffee
export interface TuneNote { text: string; basis: Basis }

export const STRENGTH_STEP = 0.07;   // ±7 % of the cup at the same grams (start value)
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sum = (ps: Pour[]) => ps.reduce((s, x) => s + x.volumeMl, 0);
const T_MAX = API_RANGES.temperatureC.max; // 95 — what the integration accepts (machine itself may go higher; not used until confirmed)

/** Re-split pours to `water` keeping their proportions; the last pour takes the rounding. */
function fitPours(pours: Pour[], water: number): Pour[] {
  const tot = sum(pours) || 1; let acc = 0;
  return pours.map((x, i) => { const v = i === pours.length - 1 ? water - acc : Math.round(water * x.volumeMl / tot); acc += v; return { ...x, volumeMl: v }; });
}
/** Same grams, cup × (1 + pct); hot/iced split kept. */
function cupBy(p: RecipeParams, pct: number): RecipeParams {
  if (!pct) return p;
  const share = iceShareOf(p);
  const h = toHot(p);
  const cup = Math.round(cupMl(p) * (1 + pct));
  const hot = { ...h, brewWaterMl: cup, postBrewWaterMl: 0, pours: rewater(h.pours, cup) };
  return p.mode === 'iced' ? toIced(hot, share, true) : hot;
}
/** Move `frac` of the first two pours from the bloom to the 2nd pour (+) or back (−), bloom kept in a sane range. */
function shiftFront(p: RecipeParams, frac: number): RecipeParams {
  if (p.pours.length < 2 || !frac) return p;
  const [a, b] = p.pours; const front = a.volumeMl + b.volumeMl;
  const lo = Math.max(SAFE.minPourMl, Math.round(p.doseG * 2)), hi = Math.min(Math.round(p.doseG * 3), Math.round(p.brewWaterMl * 0.4));
  const bloom = clamp(Math.round(a.volumeMl - front * frac), Math.min(lo, a.volumeMl), Math.max(hi, a.volumeMl));
  const second = front - bloom;
  if (second < SAFE.minPourMl) return p;
  return { ...p, pours: [{ ...a, volumeMl: bloom }, { ...b, volumeMl: second }, ...p.pours.slice(2)] };
}
const merge = (p: RecipeParams): RecipeParams => {
  if (p.pours.length < 4) return p;
  const ps = p.pours.slice(0, -1).map(x => ({ ...x })); const last = p.pours[p.pours.length - 1];
  ps[ps.length - 1] = { ...ps[ps.length - 1], volumeMl: ps[ps.length - 1].volumeMl + last.volumeMl, pauseAfterS: last.pauseAfterS };
  return { ...p, pours: ps };
};
const split = (p: RecipeParams): RecipeParams => {
  if (p.pours.length >= Math.min(6, SAFE.maxPours) || p.pours.length < 2) return p;
  let i = 1; for (let j = 2; j < p.pours.length; j++) if (p.pours[j].volumeMl > p.pours[i].volumeMl) i = j;
  const x = p.pours[i]; if (x.volumeMl < 60) return p;           // not enough water for two real pours
  const h = Math.round(x.volumeMl / 2);
  return { ...p, pours: [...p.pours.slice(0, i), { ...x, volumeMl: h, pauseAfterS: Math.max(10, x.pauseAfterS || 10) }, { ...x, volumeMl: x.volumeMl - h }, ...p.pours.slice(i + 1)] };
};
const temp = (p: RecipeParams, d: number): RecipeParams => d ? { ...p, pours: p.pours.map(x => ({ ...x, temperatureC: clamp(x.temperatureC + d, Math.min(80, x.temperatureC), T_MAX) })) } : p;
const meanT = (p: RecipeParams) => sum(p.pours) ? p.pours.reduce((s, x) => s + x.temperatureC * x.volumeMl, 0) / sum(p.pours) : 0;

export function tune(base: RecipeParams, o: { coffee: TuneCoffee; strength?: Strength; goal?: TasteGoal; learned?: Learned | null }): { params: RecipeParams; notes: TuneNote[] } {
  const notes: TuneNote[] = [];
  const c = o.coffee; const roast = c.roast ?? 2; const iced = base.mode === 'iced';
  const natural = c.process === 'natural' || c.process === 'anaerobic';
  const fruity = c.flavors.has('fruit') || c.flavors.has('floral') || ((c.process === 'washed' || natural) && roast <= 1);
  const lowAcid = roast >= 3 || (c.flavors.has('choc-nut') && !c.flavors.has('fruit'));
  const canHeat = roast <= 2 && meanT(base) < T_MAX;
  let p = base;

  // strength: concentration only
  const s = o.strength ?? 0;
  if (s) { p = cupBy(p, -s * STRENGTH_STEP); notes.push({ text: s > 0 ? 'أقوى: نفس البن بماء أقل' : 'أخف: نفس البن بماء أكثر', basis: 'تشغيلي' }); }

  let grind = 0;
  switch (o.goal ?? 'متوازنة') {
    case 'حلاوة أكثر':
      p = shiftFront(p, 0.12);
      p = { ...p, pours: p.pours.map((x, i) => i === 0 ? { ...x, pauseAfterS: x.pauseAfterS + 10 } : x) };
      notes.push({ text: 'للحلاوة: ترطيب أطول وصبة ثانية أكبر', basis: 'تجريبي' });
      break;
    case 'حموضة أقل':
      p = shiftFront(p, lowAcid ? 0.08 : 0.15);
      if (!lowAcid) { if (canHeat) p = temp(p, 1); else grind -= 1; }
      notes.push({ text: lowAcid ? 'محصولك حموضته قليلة أصلًا: تعديل خفيف في توزيع الصب' : `لحموضة أقل: صبة ثانية أكبر و${canHeat ? 'حرارة أعلى درجة' : 'طحنة أنعم شوي'}`, basis: 'تجريبي' });
      break;
    case 'فاكهية':
      // fruit is not acidity: only a washed coffee's bright fruit gets the front-loaded (brighter) split and heat;
      // a natural's jammy fruit is kept by gentler late pours instead (front-loading would only add sourness)
      if (!fruity) { notes.push({ text: 'محصولك ما فيه إيحاءات فاكهية واضحة، فما غيّرنا الوصفة', basis: 'خبرة' }); break; }
      if (natural || c.process === 'honey') {
        p = { ...p, pours: p.pours.map((x, i) => i === p.pours.length - 1 && i >= 2 ? { ...x, pattern: 'centered' as const } : x) };
        notes.push({ text: 'للفاكهية: آخر صبة في الوسط بهدوء، بدون رفع الحموضة', basis: 'خبرة' });
      } else {
        p = shiftFront(p, -0.08);
        if (canHeat) p = temp(p, 1);
        notes.push({ text: `للفاكهية: ترطيب أكبر${canHeat ? ' وحرارة أعلى درجة' : ''}`, basis: 'تجريبي' });
      }
      break;
    case 'وضوح': {
      p = merge(p);
      p = { ...p, pours: p.pours.map((x, i) => i >= 2 ? { ...x, pattern: 'centered' } : x) };
      if (natural) grind += 1;
      notes.push({ text: `للوضوح: صبات أقل وتحريك أقل${natural ? '، وطحنة أخشن شوي' : ''}`, basis: 'خبرة' });
      break;
    }
    case 'قوام أعلى': {
      const before = p.pours.length;
      if (!iced || p.brewWaterMl >= 160) p = split(p);
      p = { ...p, pours: p.pours.map((x, i) => i >= 1 ? { ...x, pattern: 'circular', flowMlS: 3.0 } : x) };
      grind -= natural || roast >= 3 ? 1 : 2;
      notes.push({ text: `للقوام: ${p.pours.length > before ? 'صبة إضافية، ' : ''}صب دائري وطحنة أنعم`, basis: 'خبرة' });
      break;
    }
  }

  // this person's own tastings of this coffee (same hot/iced)
  const L = o.learned;
  if (L && (L.grind || L.cupPct)) { grind += L.grind; if (L.cupPct) p = cupBy(p, L.cupPct); notes.push(...L.notes.map(text => ({ text, basis: 'تقييماتك' as Basis }))); }

  grind = clamp(grind, -2, 2);
  if (grind) p = { ...p, grindSize: p.grindSize + grind };
  p = { ...p, grindSize: Math.round(clamp(p.grindSize, API_RANGES.grindSize.min, API_RANGES.grindSize.max)), pours: fitPours(p.pours, p.brewWaterMl) };
  return { params: canonical(p), notes };
}

/** Learn from one person's recent tastings of this coffee in this mode. Needs two that agree; small and capped. */
export function learnFrom(descs: string[][]): Learned | null {
  const recent = descs.slice(0, 5);
  const n = (k: string[]) => recent.filter(d => d.some(x => k.includes(x))).length;
  const BIT = ['مرّة', 'جفاف', 'تجفّف الفم'];
  const sour = recent.filter(d => d.includes('حامضة بزيادة') || (d.includes('ناقصة حلاوة') && !d.some(x => BIT.includes(x)))).length, bitter = n(BIT), weak = n(['خفيفة', 'نكهات ضعيفة']), heavy = n(['ثقيلة']);
  // the note repeats the word that was really tapped most, not a stand-in for it
  const most = (ks: string[]) => ks.map(k => [k, n([k])] as const).sort((a, b) => b[1] - a[1])[0][0];
  const out: Learned = { grind: 0, cupPct: 0, notes: [] };
  if (sour >= 2 && sour > bitter) { out.grind = sour >= 3 ? -2 : -1; out.notes.push(`قلت أكثر من مرة إنها ${most(['حامضة بزيادة', 'ناقصة حلاوة'])}: طحنة أنعم`); }
  else if (bitter >= 2 && bitter > sour) { out.grind = bitter >= 3 ? 2 : 1; out.notes.push(`قلت أكثر من مرة إنها ${most(BIT).replace('مرّة', 'مُرّة')}: طحنة أخشن`); }
  if (weak >= 2 && weak > heavy) { out.cupPct = -0.03; out.notes.push(`قلت أكثر من مرة إنها ${most(['خفيفة', 'نكهات ضعيفة'])}: ماء أقل شوي`); }
  else if (heavy >= 2 && heavy > weak) { out.cupPct = 0.03; out.notes.push('قلت أكثر من مرة إنها ثقيلة: ماء أكثر شوي'); }
  return out.notes.length ? out : null;
}
