// «ابتكر لي وصفة»: one to three recipes for the same choices (coffee, amounts, hot/iced, strength, taste).
// Not a second engine: every candidate goes through the same steps as every other recipe in the app —
// baseFor (references) → toMode (hot/iced) → tune (strength + taste + my own tastings, once) → withCup / withIceShare
// (the amounts the person chose) → fit + validate (machine limits).
//
//  - «اختيار المختبر» is the strongest base available: my own tasting I loved → the roaster's recipe for this coffee →
//    a published recipe for this coffee → similar coffees → general rules. It says which one, and whether the result
//    IS an existing recipe or a new suggestion built from it.
//  - Alternatives are other ways of BUILDING the recipe (styles.ts), shown only when they really differ and the coffee
//    does not argue against them. Fewer is fine; none is fine.
import { cupMl, evenWater, iceShareOf, setBrewWater, rewater, withIceShare } from './brew';
import { arCount, POURS, RECIPES } from '../lib/ar';
import { STYLES, difference, type StyleId } from './styles';
import { baseFor, fit, toMode, type BaseInput, type Goal, type RankedRef } from './refEngine';
import { hasErrors, sameParams, validate, type RecipeParams } from './recipe';
import { withCup } from './refEngine';
import { tune, type Learned, type TuneNote } from './tune';
import { contactS } from './styles';

export type BasisKey = 'saved' | 'tried' | 'from_tried' | 'roaster_original' | 'from_roaster' | 'same_coffee' | 'similar' | 'trial';
export const BASIS_AR: Record<BasisKey, string> = {
  saved: 'وصفة محفوظة عندكم، كما هي',
  tried: 'مجرّبة وأعجبتك',
  from_tried: 'مبنية على تجربة أعجبتك',
  roaster_original: 'وصفة المحمصة الأصلية',
  from_roaster: 'مبنية على وصفة المحمصة',
  same_coffee: 'مبنية على وصفة منشورة لنفس المحصول',
  similar: 'مبنية على محاصيل مشابهة',
  trial: 'اقتراح جديد',
};

export interface CreateInput extends BaseInput {
  mode: 'hot' | 'iced';
  goal?: Goal; strength?: -1 | 0 | 1;
  learned?: Learned | null;              // MY tastings of this coffee in this mode (never someone else's)
  cupMl?: number;                        // the cup the person set (hot water + ice); strength is already inside it
  styleVotes?: Partial<Record<StyleId, number>>; // MY ratings of each style (+ liked / − disliked), when known
}
export interface Source { by: string; via?: string; url?: string; link?: string; title?: string }
/** What really differs from the lab's pick, from the settings themselves, and what that is EXPECTED to do (a hypothesis to test by brewing, never a promise). */
export interface Contrast { points: string[]; hypothesis: string; lean: -1 | 0 | 1; risk?: boolean }
export interface Creation {
  contrast?: Contrast;                   // only for alternatives (against the lab's pick)
  key: 'lab' | 'similar' | StyleId;
  name: string;                          // «اختيار المختبر» or the style's name
  aim?: string;
  basis: BasisKey; basisAr: string;
  existingRecipeId: string | null;       // the result IS this saved recipe, unchanged
  params: RecipeParams;
  reasons: string[];                     // what actually shaped it (references used, adjustments made)
  fromSource: string[];                  // numbers taken as published
  derived: string[];                     // what the engine worked out (scaling, ice, adaptation, taste…)
  sources: Source[];
  tuneNotes: TuneNote[];
}

const meanT = (p: RecipeParams) => p.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.brewWaterMl);
const vibes = (p: RecipeParams) => p.pours.reduce((n, x) => n + (x.vibrateBefore ? 1 : 0) + (x.vibrateAfter ? 1 : 0), 0);
const N = (n: number) => String(n);
/** The real method difference between a candidate and the pick: concrete points (≥2 or the candidate is not offered), the extraction
 *  direction they add up to (several pushes the same way is a risk, not an idea), and one hypothesis in plain words. */
export function contrast(c: RecipeParams, ref: RecipeParams): Contrast {
  const pts: string[] = [], hyp: string[] = []; let lean = 0;
  const share = (p: RecipeParams) => p.pours[0].volumeMl / Math.max(1, p.brewWaterMl);
  const dN = c.pours.length - ref.pours.length, dB = Math.round((share(c) - share(ref)) * 100);
  const cs = contactS(c), rs = contactS(ref), dC = cs - rs, dG = c.grindSize - ref.grindSize, dT = Math.round((meanT(c) - meanT(ref)) * 10) / 10;
  const dV = vibes(c) - vibes(ref);
  const centered = (p: RecipeParams) => p.pours.filter(x => x.pattern === 'centered').length / p.pours.length;
  if (dN !== 0) {
    pts.push(`${arCount(c.pours.length, POURS)} بدل ${N(ref.pours.length)}`);
    if (dN < 0) { hyp.push('تحريك أقل: كوب أنظف وقوامه أخف'); lean -= 1; }
    else { hyp.push('نبضات أكثر وتحريك أكثر: ممكن تبان الحلاوة أكثر، وممكن تصير أمرّ'); lean += dN >= 2 ? 2 : 1; }
  }
  if (Math.abs(dB) >= 8) {
    pts.push(`ترطيب \u200E${c.pours[0].volumeMl} ml (${N(Math.round(share(c) * 100))}٪ من الماء) بدل \u200E${ref.pours[0].volumeMl} ml`);
    if (dB > 0) { hyp.push('ترطيب أوفى قبل الصب الرئيسي: ممكن يخفف الحموضة'); lean += 1; } else { hyp.push('ترطيب أقصر: ممكن تبقى الحموضة أوضح'); lean -= 1; }
  }
  if (Math.abs(dC) >= 25) {
    pts.push(`الماء يلامس البن ${N(cs)} ثانية بدل ${N(rs)}`);
    if (dC > 0) { hyp.push('ملامسة أطول: حلاوة وقوام أكثر، وممكن تصير أمرّ'); lean += dC >= 60 ? 2 : 1; } else { hyp.push('ملامسة أقصر: أخف وأوضح'); lean -= dC <= -60 ? 2 : 1; }
  }
  if (Math.abs(dG) >= 2) { pts.push(`طحنة ${dG > 0 ? 'أخشن' : 'أنعم'} بـ${N(Math.abs(dG))}`); lean += dG > 0 ? -1 : 1; hyp.push(dG > 0 ? 'طحن أخشن: أخف وأوضح وأقل مرارة' : 'طحن أنعم: طعم أقوى'); }
  if (Math.abs(dT) >= 1.5) { pts.push(`حرارة ${dT > 0 ? 'أعلى' : 'أقل'} ${N(Math.abs(Math.round(dT)))}°`); lean += dT > 0 ? 1 : -1; }
  if (dV !== 0 && dN === 0) { pts.push(dV > 0 ? 'اهتزاز زيادة بدل التحريك باليد' : 'بدون اهتزاز'); lean += dV > 0 ? 1 : -1; }
  const dCent = Math.round((centered(c) - centered(ref)) * 100);
  if (Math.abs(dCent) >= 30) { pts.push(dCent > 0 ? 'صب مركزي أكثر (تحريك أقل للطبقة)' : 'صب دائري أكثر (تحريك أكثر)'); }
  if (c.mode === 'iced' && c.brewWaterMl / c.doseG < 8 && dN < 0) pts.push(`ماء حار قليل (\u200E${N(c.brewWaterMl)} ml لـ\u200E${N(c.doseG)} g): صبات أقل تحفظ حرارة الطبقة`);
  const l = lean >= 1 ? 1 : lean <= -1 ? -1 : 0;
  return { points: pts, hypothesis: hyp.slice(0, 2).join('، '), lean: (Math.abs(lean) >= 3 ? (lean > 0 ? 1 : -1) : l) as -1 | 0 | 1, ...(Math.abs(lean) >= 3 ? { risk: true } : {}) };
}
/** several changes pushing the extraction the same way (net ≥ 3 steps) is a risk, not a different idea */
const stacked = (c: Contrast) => c.risk === true;

const titles = (us: RankedRef[]) => [...new Set(us.map(u => `«${u.recipe.title}»`))].slice(0, 3).join('، ');
const uniq = (xs: Source[]) => xs.filter((x, i) => xs.findIndex(y => y.by === x.by && y.title === x.title) === i);
const srcOf = (r: RankedRef): Source => r.recipe.shelf
  ? { by: r.recipe.shelf.by, via: r.recipe.shelf.via, url: r.recipe.shelf.page, link: r.recipe.shelf.link, title: r.recipe.title }
  : { by: r.recipe.source_label || 'وصفاتنا', link: r.recipe.source_url ?? undefined, title: r.recipe.title };

/** The steps every candidate shares, so all of them end with the same amounts and the same strength/taste applied once. */
function finish(p: RecipeParams, input: CreateInput, tp: Parameters<typeof tune>[1]['coffee'], derivedOnly = false, dflt?: number, pick?: RecipeParams, src?: RecipeParams | null) {
  const m = toMode(p, input.mode, input.iceShare ?? dflt);
  const t = tune(m.params, { coffee: tp, strength: input.cupMl != null ? 0 : input.strength, goal: input.goal ?? 'متوازنة', learned: input.learned });
  let q = t.params;
  if (input.cupMl != null) q = withCup(q, input.cupMl);
  if (q.mode === 'iced' && input.iceShare != null) q = withIceShare(q, input.iceShare, true);
  // a recipe the engine built (not a published one) keeps at least 60 % of the hot water after the bloom
  if (derivedOnly && q.pours.length > 1 && q.pours[0].volumeMl > q.brewWaterMl * 0.4) q = { ...q, pours: rewater(q.pours, q.brewWaterMl) };
  let out = fit(q);
  // amounts the lab chose itself (never a typed cup, never a recipe kept as it was written); the other candidates take the pick's exact water and ice
  const w = pick ? pick.brewWaterMl : input.cupMl == null && !(src && src.doseG === out.doseG && src.brewWaterMl === out.brewWaterMl) ? evenWater(out.brewWaterMl, out.doseG) : out.brewWaterMl;
  if (w !== out.brewWaterMl && Math.abs(w - out.brewWaterMl) <= 5) out = fit({ ...out, brewWaterMl: w, ...(pick ? { iceG: pick.iceG } : {}), pours: setBrewWater(out.pours, w, true) });
  const modeNote = m.note ? (out.mode === 'iced' ? `بارد: \u200E${out.brewWaterMl} ml ماء حار فوق \u200E${out.iceG} g ثلج، ترطيب البن كما هو، وطحن أنعم من الحار` : 'حار: الثلج صار ماء تحضير بنفس قوة الكوب، وطحن أخشن') : undefined;
  return { params: out, modeNote, notes: t.notes };
}

export function createRecipes(input: CreateInput): Creation[] {
  const probe = baseFor(input);
  // 1) my own tasting I loved, for this coffee, in this mode, on the house's recipes (never the shelf)
  const loved = probe.ranked.find(r => r.level === 'same' && !r.recipe.shelf && r.mine?.verdict === 'great' && r.recipe.params?.mode === input.mode);
  const b = loved ? baseFor({ ...input, base: { id: loved.recipe.id, title: loved.recipe.title, params: loved.recipe.params! } }) : probe;
  const top: RankedRef | undefined = loved ?? b.used[0];

  const lab = finish(b.params, input, b.tp, false, b.iceShare, undefined, top?.recipe.params);
  // every other candidate gets exactly the pick's amounts: the person's cup (or the pick's, strength already inside) and ice split
  const same: CreateInput = { ...input, cupMl: input.cupMl ?? cupMl(lab.params), iceShare: input.iceShare ?? (lab.params.mode === 'iced' ? iceShareOf(lab.params) : undefined) };
  const orig = top?.recipe.params ? fit(top.recipe.params) : null;
  const unchanged = !!orig && sameParams(lab.params, orig);
  let basis: BasisKey;
  if (loved) basis = unchanged ? 'tried' : 'from_tried';
  else if (top && top.level === 'same' && b.basis === 'reference') basis = top.kind === 'roaster' ? (unchanged ? 'roaster_original' : 'from_roaster') : unchanged && !top.recipe.shelf ? 'saved' : 'same_coffee';
  else if (b.basis === 'general') basis = 'trial';
  else basis = 'similar';

  const reasons: string[] = [];
  if (loved) reasons.push(`من تجربتك «${loved.recipe.title}» اللي عجبتك`);
  else if (basis === 'similar') reasons.push(`${b.label}: ${titles(b.used)}`);
  else reasons.push(b.label);
  reasons.push(...b.notes.slice(0, 2));
  const derived = [...b.notes, ...(lab.modeNote ? [lab.modeNote] : []), ...lab.notes.map(n => n.text)];
  const fromSource = basis === 'trial' ? [] : basis === 'similar'
    ? [`توزيع الصبات وأنماطها من «${(b.used.find(u => !u.recipe.shelf || u.recipe.shelf.iceKnown || u.recipe.params?.mode === 'hot') ?? b.used[0]).recipe.title}»`]
    : unchanged ? ['كل الإعدادات مثل ما انكتبت'] : ['الصبات وتوزيعها', 'الحرارة', ...(top?.recipe.shelf?.dripper === 'other' ? [] : ['الطحنة وسرعة المطحنة']), 'التدفق والاهتزاز'];
  if (basis === 'similar') derived.unshift(`النسبة والطحنة والحرارة: وسط بين ${arCount(b.used.length, RECIPES)}`);

  const out: Creation[] = [{
    key: 'lab', name: 'اختيار المعمل', basis, basisAr: BASIS_AR[basis],
    existingRecipeId: unchanged && top && !top.recipe.shelf ? top.recipe.id : null,
    params: lab.params, reasons, fromSource, derived, sources: top ? uniq(basis === 'similar' ? b.used.map(srcOf) : [srcOf(top)]) : [], tuneNotes: lab.notes,
  }];

  // 2) when the pick stands on this coffee's own recipe: what roasters published for CLOSE coffees, if it really differs
  if (b.basis === 'reference' && top?.level === 'same') {
    const sameIds = new Set(b.ranked.filter(r => r.level === 'same').map(r => r.recipe.coffee_id));
    const sim = baseFor({ ...input, base: undefined, recipes: input.recipes.filter(r => !sameIds.has(r.coffee_id)) });
    if (sim.basis !== 'general') {
      const done = finish(sim.params, same, b.tp, true, undefined, lab.params);
      const ct = contrast(done.params, lab.params);
      if (!hasErrors(validate(done.params)) && out.every(o => difference(o.params, done.params) >= 2) && ct.points.length >= 2 && !stacked(ct) && Math.abs(done.params.grindSize - lab.params.grindSize) <= 4) out.push({   // a grind far from the pick is sources disagreeing, not a method
        contrast: ct,
        key: 'similar', name: 'من محاصيل قريبة', aim: 'وصفات محامص لمحاصيل قريبة من محصولك',
        basis: 'similar', basisAr: BASIS_AR.similar, existingRecipeId: null, params: done.params,
        reasons: [`${sim.label}: ${titles(sim.used)}`, ...sim.notes.slice(0, 1)],
        fromSource: [`توزيع الصبات من «${sim.used[0].recipe.title}»`],
        derived: [`النسبة والطحنة والحرارة: وسط بين ${arCount(sim.used.length, RECIPES)}`, ...sim.notes, ...(done.modeNote ? [done.modeNote] : []), ...done.notes.map(n => n.text)],
        sources: uniq(sim.used.map(srcOf)), tuneNotes: done.notes,
      });
    }
  }

  // 3) other ways of building it, for the final cup (same dose, same hot water and ice as the pick)
  // styles are built at the FINAL cup (the chosen amounts), so their pour durations and waits are the real ones
  const anchor = (() => { let q = toMode(b.params, input.mode, b.iceShare ?? input.iceShare).params; if (same.cupMl != null) q = withCup(q, same.cupMl); if (q.mode === 'iced' && same.iceShare != null) q = withIceShare(q, same.iceShare, true); return q; })();
  const anchorFrom = basis === 'trial' ? 'البداية العامة' : top ? `«${top.recipe.title}»` : 'المرجع';
  const ranked = STYLES.map(s => { const f = s.fit(b.tp, { mode: input.mode, brewWaterMl: anchor.brewWaterMl, doseG: anchor.doseG }); return { s, f, score: f.score + (input.styleVotes?.[s.id] ?? 0) }; })
    .filter(x => x.score >= 1)   // a style the coffee does not clearly suit is not offered
    .sort((x, y) => y.score - x.score);
  for (const { s, f } of ranked) {
    if (out.length >= 3) break;
    const built = s.build(anchor, b.tp);
    const dG = built.grindSize - anchor.grindSize;
    const mT = (p: RecipeParams) => Math.round(p.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.pours.reduce((a, x) => a + x.volumeMl, 0)));
    const dT = mT(built) - mT(anchor);
    const calib = `مقارنة بوصفة جهازنا: الطحنة ${dG ? `${dG > 0 ? 'أخشن' : 'أنعم'} ${Math.abs(dG)}` : 'كما هو'}، الحرارة ${dT ? `${dT > 0 ? '+' : '−'}${Math.abs(dT)}` : 'كما هي'}`;
    const done = finish(built, same, b.tp, true, undefined, lab.params);
    if (hasErrors(validate(done.params))) continue;
    if (out.some(o => difference(o.params, done.params) < 2)) continue;   // not really a different approach
    const ct = contrast(done.params, lab.params);
    if (ct.points.length < 2 || stacked(ct)) continue;                      // no clear extraction reason, or every change pushes the same way
    out.push({
      contrast: ct,
      key: s.id, name: s.name, aim: s.aim, basis: 'trial', basisAr: BASIS_AR.trial, existingRecipeId: null,
      params: done.params,
      reasons: [s.aim, ...f.why.slice(0, 2), ...f.against.slice(0, 1).map(a => `تنبيه: ${a}`)],
      fromSource: [`طريقة الصب والترطيب من ${s.source.by}`],
      derived: [s.adapted, `${calib} (${anchorFrom})`, ...(done.modeNote ? [done.modeNote] : []), ...done.notes.map(n => n.text)],
      sources: [{ by: s.source.by, url: s.source.url }, ...(top ? [srcOf(top)] : [])],
      tuneNotes: done.notes,
    });
  }
  return out;
}
