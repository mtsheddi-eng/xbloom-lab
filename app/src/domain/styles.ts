// Extraction styles: different ways to BUILD a recipe (pours, bloom, agitation, grind, heat), not different targets.
// Every style keeps the dose, the mode, the hot water and the ice it is given (it is built for the final cup); strength and taste are applied later, once, by tune().
// The methods come from published manual-brewing techniques; their grind and temperature are anchored on the
// reference recipe for OUR machine (Studio + Omni Dripper 2) and moved by a small, stated offset — never copied
// from another grinder or dripper. Fit rules are hypotheses (soft scores), not laws: they only rank styles, and the
// person's own ratings of a style can override them (styleVotes).
import { API_RANGES, SAFE, type Pour, type RecipeParams } from './recipe';
import type { Profile } from './refEngine';

export type StyleId = 'pulse46' | 'bloomDrive' | 'gentlePulse';
export interface Style {
  id: StyleId; name: string; aim: string;
  source: { by: string; url: string };
  adapted: string;                       // how the method was moved onto our machine, in one line
  build(anchor: RecipeParams, tp: Profile): RecipeParams;
  fit(tp: Profile): { score: number; why: string[]; against: string[] };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const meanT = (p: RecipeParams) => p.pours.reduce((s, x) => s + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.pours.reduce((s, x) => s + x.volumeMl, 0));
const tOf = (anchor: RecipeParams, d: number) => Math.round(clamp(meanT(anchor) + d, 80, API_RANGES.temperatureC.max));
const pour = (volumeMl: number, temperatureC: number, o: Partial<Pour> = {}): Pour => ({ volumeMl, temperatureC, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 0, ...o });
/** n equal parts of `total`, the last one taking the rounding. */
const parts = (total: number, n: number) => { const a = Math.round(total / n); return Array.from({ length: n }, (_, i) => i < n - 1 ? a : total - a * (n - 1)); };
const natural = (tp: Profile) => tp.process === 'natural' || tp.process === 'anaerobic' || tp.process === 'honey';
const light = (tp: Profile) => tp.roast == null || tp.roast <= 1;
const dark = (tp: Profile) => tp.roast != null && tp.roast >= 3;

export const STYLES: Style[] = [
  {
    id: 'pulse46', name: 'نبضات ٤:٦', aim: 'أول ٤٠٪ من الماء في صبتين تضبطان الحلاوة والحموضة، والباقي نبضات متساوية، بطحن أخشن',
    source: { by: 'تيتسو كاسويا — بطل العالم للتحضير اليدوي ٢٠١٦', url: 'https://honestcoffeeguide.com/brew-recipes/tetsu-kasuya-4-6-method/' },
    adapted: 'الصبات والنسب من الطريقة، والطحن أخشن لأن الطريقة تعتمد طحنًا خشنًا، والانتظار يقارب ٤٥ ثانية لكل صبة',
    build(a) {
      const W = a.brewWaterMl, T = tOf(a, 0);
      const first = Math.round(W * 0.4);
      const rest = W - first;
      const n = rest / 3 >= 30 ? 3 : 2;                     // small cups (iced) keep two strength pours
      const vols = [...parts(first, 2), ...parts(rest, n)];
      const pours = vols.map((v, i) => pour(v, T, { pauseAfterS: i === vols.length - 1 ? 0 : Math.max(8, Math.round(45 - v / 3)) }));
      return { ...a, grindSize: a.grindSize + 4, pours };
    },
    fit(tp) {
      const why: string[] = [], against: string[] = []; let score = 0;
      if (!dark(tp)) { score += 1; why.push('صُممت للتحميص الفاتح والمتوسط'); } else { score -= 2; against.push('التحميص الغامق لا يحتاج طحنًا أخشن'); }
      if (tp.flavors.has('sweet') || tp.flavors.has('fruit')) { score += 1; why.push('إيحاءات حلوة أو فاكهية تستفيد من ضبط الصبتين الأوليين'); }
      return { score, why, against };
    },
  },
  {
    id: 'bloomDrive', name: 'ترطيب قوي وصبتان', aim: 'ترطيب بضعف وزن البن مع اهتزاز، ثم صبتان طويلتان: استخلاص أعلى ووضوح مع قوام',
    source: { by: 'جيمس هوفمان — The Ultimate V60 Technique', url: 'https://www.hario-usa.com/blogs/recipes-and-more-from-friends/james-hoffmann-uitimate-v60-technique' },
    adapted: 'الترطيب ضعف وزن البن ٤٥ ثانية، واهتزاز الآلة مكان التدوير اليدوي، وطحن أنعم وحرارة أعلى للفاتح المغسول فقط',
    build(a, tp) {
      const W = a.brewWaterMl, D = a.doseG;
      const T = tOf(a, light(tp) && !natural(tp) ? 2 : 0);
      const bloom = Math.max(SAFE.minPourMl, Math.min(Math.round(D * 2), Math.round(W * 0.25)));
      const toSixty = Math.max(SAFE.minPourMl, Math.round(W * 0.6) - bloom);
      const last = W - bloom - toSixty;
      const pours = [
        pour(bloom, T, { pauseAfterS: 45, vibrateAfter: true }),
        pour(toSixty, T, { flowMlS: 3.2, pauseAfterS: 10 }),
        pour(last, T, { pauseAfterS: 0, vibrateAfter: true }),
      ];
      return { ...a, grindSize: a.grindSize - 2, pours };
    },
    fit(tp) {
      const why: string[] = [], against: string[] = []; let score = 0;
      if (tp.process === 'washed') { score += 1; why.push('المغسولة تستفيد من استخلاص أعلى ووضوح'); }
      if (tp.roast != null && tp.roast <= 1) { score += 1; why.push('التحميص الفاتح يتحمل حرارة أعلى وطحنًا أنعم'); }
      if (tp.altitude != null && tp.altitude >= 1800) { score += 1; why.push('حبة مرتفعة كثيفة'); }
      if (natural(tp)) { score -= 1; against.push('المجففة قد تميل للقبض مع الطحن الأنعم (فرضية تحتاج تجربة)'); }
      if (dark(tp)) { score -= 2; against.push('التحميص الغامق مع استخلاص أعلى قد يزيد المرارة'); }
      return { score, why, against };
    },
  },
  {
    id: 'gentlePulse', name: 'نبضات هادئة', aim: 'ترطيب ثم نبضات صغيرة متساوية في المركز بلا اهتزاز: تحريك أقل لكوب أنظف وأحلى',
    source: { by: 'أدلة قمع Kalita Wave المسطح (Ozone, Prima)', url: 'https://ozonecoffee.co.uk/pages/kalita-wave-brew-guide' },
    adapted: 'النبضات والصب الهادئ من الطريقة، وطحن أخشن قليلًا، وحرارة أقل قليلًا للمجففة',
    build(a, tp) {
      const W = a.brewWaterMl, D = a.doseG;
      const T = tOf(a, natural(tp) ? -1 : 0);
      const bloom = Math.max(SAFE.minPourMl, Math.min(Math.round(D * 2), Math.round(W * 0.25)));
      const rest = W - bloom;
      const n = rest / 4 >= 35 ? 4 : 3;
      const pulses = parts(rest, n);
      const pours = [pour(bloom, T, { pauseAfterS: 35 }), ...pulses.map((v, i) => pour(v, T, { pattern: 'centered', pauseAfterS: i === n - 1 ? 0 : 8 }))];
      return { ...a, grindSize: a.grindSize + 1, pours };
    },
    fit(tp) {
      const why: string[] = [], against: string[] = []; let score = 0;
      if (natural(tp)) { score += 1; why.push('المجففة غالبًا أنظف مع تحريك أقل'); }
      if (tp.roast != null && tp.roast >= 2) { score += 1; why.push('التحميص المتوسط وما فوق لا يحتاج تحريكًا قويًا'); }
      if (tp.flavors.has('choc-nut') || tp.flavors.has('body')) { score += 1; why.push('إيحاءات شوكولاتة أو قوام'); }
      if (tp.process === 'washed' && light(tp)) { score -= 1; against.push('مغسولة فاتحة قد تحتاج تحريكًا أكثر لتكتمل'); }
      return { score, why, against };
    },
  },
];

/** What makes two recipes different approaches (not just a nudge): counted on structure, grind and heat. */
export function difference(a: RecipeParams, b: RecipeParams): number {
  const share = (p: RecipeParams) => p.pours[0].volumeMl / Math.max(1, p.brewWaterMl);
  const centered = (p: RecipeParams) => p.pours.filter(x => x.pattern === 'centered').length / p.pours.length;
  const vib = (p: RecipeParams) => p.pours.filter(x => x.vibrateAfter || x.vibrateBefore).length;
  let d = 0;
  if (a.pours.length !== b.pours.length) d += 1;
  if (Math.abs(share(a) - share(b)) >= 0.06) d += 1;
  if (Math.abs(a.grindSize - b.grindSize) >= 2) d += 1;
  if (Math.abs(meanT(a) - meanT(b)) >= 1.5) d += 1;
  if (Math.abs(centered(a) - centered(b)) >= 0.3) d += 1.5;   // pouring in the centre vs spiralling is a different agitation, not a nudge
  if (vib(a) !== vib(b)) d += 0.5;
  return d;
}
