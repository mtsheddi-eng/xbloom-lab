// Reference-based recipe suggestion. Pure code: no network, no AI.
//
// References are the household's own saved recipes (from the roaster, an xBloom share link, an expert,
// their own experiments, an assistant). Nothing is fetched or crawled automatically: a reference exists
// only because someone in the house saved it. Priorities:
//   1. a recipe for the same coffee (roaster's first)   2. same coffee from other sources
//   3. recipes for similar coffees (origin, process, roast, variety, region, altitude, flavour)
//   4. rank by match × reliability          5. adapt to dose, taste goal and the device limits
//   6. learn from the user's own ratings    7. general rules only when nothing matches
//   8. say briefly what it is based on — only what the saved data actually says.

import { arCount, RECIPES } from '../lib/ar';
import { ICE, cupMl, iceShareOf, rewater, scale, toHot, toIced } from './brew';
import { tune, type Learned, type TuneNote } from './tune';
import { norm, originOf } from './origin';
import { API_RANGES, SAFE, canonical, type Pour, type PourPattern, type RecipeParams } from './recipe';

// ───────── inputs (subsets of the stored rows) ─────────
export interface RefCoffee {
  id: string; name: string; roaster?: string | null; country?: string | null; region?: string | null; farm?: string | null;
  variety?: string | null; process?: string | null; roast_level?: string | null; altitude?: string | null;
  flavor_notes?: string[] | null; source_url?: string | null;
}
export interface RefRecipe {
  id: string; title: string; coffee_id: string | null; source_type: string; source_label: string | null; source_url: string | null;
  created_by: string | null; params: RecipeParams | null;
  /** set for the knowledge shelf (published references kept apart from «وصفاتنا»); absent for the house's own recipes */
  kind?: RefKind;
  shelf?: ShelfInfo;
}
/** Where a shelf reference comes from and how far its numbers can be trusted on our machine. */
export interface ShelfInfo {
  by: string; via?: string; page: string; link?: string;
  dripper: 'omni_dripper_2' | 'other';   // Studio + Omni Dripper 2 = every number usable; another dripper = no grind
  iceKnown: boolean;                     // iced recipe whose ice amount was published (otherwise only the hot part is known)
  template: string;                      // one roaster template reused across coffees counts once
}
export interface RefTasting { recipe_id: string; user_id: string; verdict: 'great' | 'ok' | 'needs_work'; descriptors: string[]; created_at: string }

export const GOALS = ['متوازنة', 'حلاوة أكثر', 'فاكهية', 'قوام أعلى', 'حموضة أقل', 'وضوح'] as const;
export type Goal = typeof GOALS[number];

// ───────── coffee profile ─────────
export type Process = 'washed' | 'natural' | 'honey' | 'anaerobic';
export interface Profile {
  id: string; nameKey: string; roasterKey: string; origin: string | null; region: string;
  process: Process | null; roast: number | null; varieties: Set<string>; altitude: number | null; flavors: Set<string>;
}
const latin = (s: string) => (s.match(/[A-Za-z][A-Za-z0-9 .'&-]*/g) ?? []).join(' ').trim();
/** «قوجي (Guji)» and «Guji» meet; Arabic-only names fall back to the normalised Arabic. */
const key = (s?: string | null) => { if (!s?.trim()) return ''; const l = latin(s); return norm(l || s); };

export function classifyProcess(s?: string | null): Process | null {
  if (!s) return null; const n = norm(s);
  if (/anaerob|لاهوا|لا هوا/.test(n)) return 'anaerobic';
  if (/honey|عسل|هني/.test(n)) return 'honey';
  if (/natur|dry|مجفف|طبيعي|مجففه/.test(n)) return 'natural';
  if (/wash|مغسول|رطب/.test(n)) return 'washed';
  return null;
}
/** 0 light … 4 dark */
export function classifyRoast(s?: string | null): number | null {
  if (!s) return null; const n = norm(s);
  if (/medium ?light|light ?medium|متوسط[هة]? ?(ال[يى] |ل)?فاتح|فاتح[هة]? ?(ال[يى] |ل)?متوسط/.test(n)) return 1;
  if (/medium ?dark|متوسط[هة]? ?(ال[يى] |ل)?(غامق|داكن)/.test(n)) return 3;
  if (/light|فاتح|omni|اومني/.test(n)) return 0;
  if (/dark|غامق|داكن/.test(n)) return 4;
  if (/medium|متوسط/.test(n)) return 2;
  return null;
}
const VARIETY: [RegExp, string][] = [
  [/bourbon|بوربون/, 'bourbon'], [/typica|تيبيكا|تايبيكا/, 'typica'], [/heirloom|landrace|هيرلوم|ارث|محلي/, 'heirloom'],
  [/ge[i]?sha|جيشا|قيشا|غيشا|جيشه/, 'gesha'], [/caturra|كاتورا/, 'caturra'], [/catuai|كاتواي|كاتوي/, 'catuai'],
  [/castillo|كاستيو|كاستيلو/, 'castillo'], [/pacamara|باكامارا/, 'pacamara'], [/pacas|باكاس/, 'pacas'],
  [/sl ?28/, 'sl28'], [/sl ?34/, 'sl34'], [/74110|74112|74158/, 'ethiopian-selection'], [/catimor|كاتيمور/, 'catimor'],
  [/maragogip|ماراجوجيب/, 'maragogipe'], [/mundo ?novo|موندو/, 'mundo-novo'], [/sidra|سيدرا/, 'sidra'], [/java|جافا/, 'java'],
];
export function varieties(s?: string | null): Set<string> {
  const out = new Set<string>(); if (!s) return out; const n = norm(s);
  for (const [re, k] of VARIETY) if (re.test(n)) out.add(k);
  return out;
}
export function altitudeOf(s?: string | null): number | null {
  if (!s) return null;
  const nums = (norm(s).match(/\d{3,4}/g) ?? []).map(Number).filter(n => n >= 300 && n <= 3000);
  return nums.length ? Math.round(nums.reduce((a, b) => a + b, 0) / nums.length) : null;
}
const FLAVOR: [RegExp, string][] = [
  [/فاكه|توت|خوخ|عنب|رمان|كرز|برتقال|ليمون|جريب|تفاح|مانج|اناناس|مشمش|مشمس|فراول|زبيب|تمر|fruit|berry|peach|grape|cherry|citrus|lemon|orange|apple|mango|pineapple|apricot|strawberr|raisin|pomegranate/, 'fruit'],
  [/شوكولا|كاكاو|لوز|بندق|جوز|فول سوداني|chocolate|cocoa|cacao|almond|hazelnut|walnut|nut/, 'choc-nut'],
  [/توفي|كراميل|سكر|عسل|حلاو|دبس|فانيل|toffee|caramel|sugar|honey|sweet|molasses|vanilla|syrup/, 'sweet'],
  [/زهر|ياسمين|ورد|بابونج|floral|flower|jasmine|rose|chamomile/, 'floral'],
  [/قرف|هيل|قرنفل|بهار|فلفل|spice|cinnamon|cardamom|clove|pepper/, 'spice'],
  [/شاي|tea|bergamot|برغموت/, 'tea'],
  [/قوام|ممتلئ|كريمي|body|creamy|syrupy/, 'body'],
];
export function flavorFamilies(notes?: string[] | null): Set<string> {
  const out = new Set<string>();
  for (const x of notes ?? []) { const n = norm(x); for (const [re, k] of FLAVOR) if (re.test(n)) out.add(k); }
  return out;
}
export function profileOf(c: RefCoffee): Profile {
  return {
    id: c.id, nameKey: key(c.name), roasterKey: key(c.roaster), origin: originOf(c)?.code ?? null, region: key(c.region),
    process: classifyProcess(c.process), roast: classifyRoast(c.roast_level), varieties: varieties(c.variety),
    altitude: altitudeOf(c.altitude), flavors: flavorFamilies(c.flavor_notes),
  };
}

// ───────── match ─────────
export type MatchLevel = 'same' | 'close' | 'similar' | 'far';
export const MATCH_AR: Record<MatchLevel, string> = { same: 'نفس المحصول', close: 'محصول مشابه جدًا', similar: 'محصول مشابه', far: 'تشابه ضعيف' };
const jacc = (a: Set<string>, b: Set<string>) => { if (!a.size || !b.size) return null; let i = 0; a.forEach(x => { if (b.has(x)) i++; }); return i / (a.size + b.size - i); };

/** 0–100 similarity + which attributes matched (for the short explanation). */
export function similarity(t: Profile, r: Profile): { score: number; level: MatchLevel; shared: string[] } {
  if (t.id === r.id || (t.nameKey && t.nameKey === r.nameKey && (!t.roasterKey || !r.roasterKey || t.roasterKey === r.roasterKey)))
    return { score: 100, level: 'same', shared: [] };
  let got = 0, avail = 0; const shared: string[] = [];
  const part = (w: number, v: number | null, label?: string) => { if (v == null) return; avail += w; got += w * v; if (label && v >= 0.99) shared.push(label); };
  part(25, t.origin && r.origin ? (t.origin === r.origin ? 1 : 0) : null, 'origin');
  part(20, t.process && r.process ? (t.process === r.process ? 1 : (t.process === 'anaerobic' || r.process === 'anaerobic') ? 0.2 : t.process === 'honey' || r.process === 'honey' ? 0.4 : 0) : null, 'process');
  part(15, t.roast != null && r.roast != null ? Math.max(0, 1 - Math.abs(t.roast - r.roast) / 2) : null, 'roast');
  part(10, jacc(t.varieties, r.varieties), 'variety');
  part(10, t.region && r.region ? (t.region === r.region ? 1 : 0) : null, 'region');
  part(10, t.altitude != null && r.altitude != null ? Math.max(0, 1 - Math.abs(t.altitude - r.altitude) / 600) : null, 'altitude');
  part(10, jacc(t.flavors, r.flavors), 'flavor');
  if (!avail) return { score: 0, level: 'far', shared };
  const coverage = Math.min(1, avail / 45); // little data on either side → low confidence
  let score = (got / avail) * 100 * coverage;
  if (t.roasterKey && t.roasterKey === r.roasterKey) score = Math.min(99, score + 5); // same house roasting style
  score = Math.round(score);
  return { score, level: score >= 70 ? 'close' : score >= 45 ? 'similar' : 'far', shared };
}

// ───────── reliability ─────────
export type RefKind = 'roaster' | 'indirect' | 'official' | 'expert' | 'community' | 'own' | 'assistant';
export const KIND_AR: Record<RefKind, string> = { roaster: 'وصفة المحمصة', indirect: 'وصفة منشورة للمحمصة عبر موقع آخر', official: 'وصفة xBloom الرسمية', expert: 'وصفة خبير', community: 'وصفة منشورة من مجتمع xBloom', own: 'وصفة من تجاربكم', assistant: 'وصفة من مساعد' };
const KIND_W: Record<RefKind, number> = { roaster: 1, indirect: 0.8, official: 0.9, expert: 0.85, own: 0.75, community: 0.7, assistant: 0.5 };
/** Source labels users can pick when saving a link — stored in recipes.source_label. */
export const SOURCE_CHOICES = ['المحمصة', 'xBloom الرسمي', 'خبير', 'مجتمع xBloom'] as const;

const host = (u?: string | null) => { try { return u ? new URL(u).hostname.replace(/^www\./, '') : ''; } catch { return ''; } };
/** Classified only from what was saved (label, link, how it was added) — never guessed beyond that. */
export function kindOf(r: RefRecipe, coffee?: RefCoffee): RefKind {
  if (r.kind) return r.kind;
  const l = norm(r.source_label ?? '');
  const rk = key(coffee?.roaster);
  if (/محمص|roaster|roastery/.test(l) || (rk && l && ` ${l} `.includes(` ${rk} `)) ||
      (host(r.source_url) && host(r.source_url) === host(coffee?.source_url))) return 'roaster';
  if (/رسمي|official/.test(l)) return 'official';
  if (/خبير|expert|barista|باريستا|بطل|champion/.test(l)) return 'expert';
  if (r.source_type === 'xbloom_import' || /xbloom|collective|اكسبلوم|مجتمع/.test(l)) return 'community';
  if (r.source_type === 'paste_json' || r.source_type === 'paste_text' || r.source_type === 'ai') return 'assistant';
  return 'own';
}

// ───────── ranking ─────────
export interface RankedRef { recipe: RefRecipe; coffee?: RefCoffee; level: MatchLevel; score: number; kind: RefKind; weight: number; shared: string[]; mine?: RefTasting }
const VERDICT_W = { great: 0.5, ok: 0.1, needs_work: -0.4 } as const;
const LEVEL_W: Record<MatchLevel, number> = { same: 1, close: 0.75, similar: 0.5, far: 0 };

/** The share id of an xBloom link (so the same recipe imported twice, or also on the shelf, is one recipe). */
export const shareKey = (u?: string | null) => { if (!u) return ''; try { const x = new URL(u); return decodeURIComponent(x.searchParams.get('id') ?? '') || x.href; } catch { return u; } };
const fpOf = (r: RefRecipe, coffeeKey: string) => `${coffeeKey}|${JSON.stringify(canonical(r.params!))}`;

export function rankReferences(target: RefCoffee, coffees: RefCoffee[], recipes: RefRecipe[], tastings: RefTasting[], uid: string, mode?: 'hot' | 'iced'): RankedRef[] {
  const tp = profileOf(target);
  const byId = new Map(coffees.map(c => [c.id, c]));
  const profiles = new Map<string, Profile>();
  const out: RankedRef[] = [];
  // the house's own copy of a shelf link wins (it carries the tastings)
  const houseLinks = new Set(recipes.filter(r => !r.shelf && r.source_url).map(r => shareKey(r.source_url)));
  const seen = new Map<string, number>();
  for (const r of recipes) {
    if (!r.params || !r.coffee_id) continue;
    if (r.shelf?.link && houseLinks.has(shareKey(r.shelf.link))) continue;
    const c = byId.get(r.coffee_id); if (!c) continue;
    if (!profiles.has(c.id)) profiles.set(c.id, profileOf(c));
    const m = similarity(tp, profiles.get(c.id)!);
    if (m.level === 'far') continue;
    const ts = tastings.filter(t => t.recipe_id === r.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const mine = ts.find(t => t.user_id === uid);
    // what the house learned about the RECIPE (everyone's latest verdict, small) is kept apart from MY taste (my verdict only):
    // someone else's rating never moves my personal weight, it only says a little about the recipe itself
    const byUser = new Map<string, RefTasting>(); for (const t of ts) if (!byUser.has(t.user_id)) byUser.set(t.user_id, t);
    const all = [...byUser.values()];
    const quality = 1 + (all.length ? 0.25 * all.reduce((a, t) => a + VERDICT_W[t.verdict], 0) / all.length : 0);
    const personal = 1 + (mine ? VERDICT_W[mine.verdict] : 0);
    const kind = kindOf(r, c);
    const modeW = mode && r.params.mode !== mode ? 0.7 : 1; // hot vs iced recipes are not interchangeable
    // one good experiment says a lot about its own coffee and only a little about other coffees
    const ownFar = kind === 'own' && m.level !== 'same' ? 0.5 : 1;
    const gear = r.shelf?.dripper === 'other' ? 0.8 : 1;
    const weight = LEVEL_W[m.level] * (m.level === 'same' ? 1 : m.score / 100) * KIND_W[kind] * Math.max(0.3, Math.min(2, quality * personal)) * modeW * ownFar * gear;
    // the same recipe for the same coffee saved twice counts once
    const fp = fpOf(r, c.id);
    const prev = seen.get(fp);
    if (prev != null) { if (out[prev].weight >= weight) continue; out[prev] = { recipe: r, coffee: c, level: m.level, score: m.score, kind, weight, shared: m.shared, mine }; continue; }
    seen.set(fp, out.length);
    out.push({ recipe: r, coffee: c, level: m.level, score: m.score, kind, weight, shared: m.shared, mine });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

// ───────── build ─────────
export interface Suggestion {
  params: RecipeParams;
  basis: 'reference' | 'blend' | 'general';
  refs: RankedRef[];       // what it was built from (top first)
  label: string;           // one line: what it is based on + match level
  notes: string[];         // short list of adjustments made
  noteBasis?: TuneNote[];  // the strength / taste / tastings part, each with its basis
  baseRecipeId: string | null;
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const r1 = (n: number) => Math.round(n * 10) / 10;
function wMedian(pairs: [number, number][]): number {
  const s = pairs.filter(([v, w]) => Number.isFinite(v) && w > 0).sort((a, b) => a[0] - b[0]);
  const tot = s.reduce((a, [, w]) => a + w, 0); let acc = 0;
  for (const [v, w] of s) { acc += w; if (acc >= tot / 2) return v; }
  return s[s.length - 1]?.[0] ?? NaN;
}
const meanTemp = (p: RecipeParams) => p.pours.reduce((s, x) => s + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.pours.reduce((s, x) => s + x.volumeMl, 0));
const PROCESS_AR: Record<Process, string> = { washed: 'مغسولة', natural: 'مجففة', honey: 'عسلية', anaerobic: 'لاهوائية' };
const ROAST_AR = ['فاتحة', 'فاتحة لمتوسطة', 'متوسطة', 'متوسطة لغامقة', 'غامقة'];

/** General starting point when no reference matches (common pour-over practice, not attributed to anyone). */
export function generalBaseline(tp: Profile, doseG: number): { params: RecipeParams; notes: string[] } {
  const roast = tp.roast ?? 2;
  const ratio = [16.5, 16, 16, 15.5, 15][roast];
  let temp = [94, 93, 92, 90, 88][roast];
  let grind = 58 + roast * 2;
  const notes = [`نقطة بداية عامة لتحميص ${tp.roast == null ? 'غير محدد (افترضنا متوسط)' : ROAST_AR[roast]}`];
  if (tp.process === 'natural' || tp.process === 'anaerobic') { temp -= tp.process === 'anaerobic' ? 2 : 1; grind += 1; notes.push(`المعالجة ${PROCESS_AR[tp.process]}: حرارة أقل قليلًا`); }
  if (tp.altitude != null && tp.altitude >= 1800) { temp += 1; grind -= 1; notes.push('ارتفاع عالٍ: حبة أكثف، حرارة أعلى وطحن أنعم قليلًا'); }
  else if (tp.altitude != null && tp.altitude < 1200) { temp -= 1; grind += 1; notes.push('ارتفاع منخفض: حرارة أقل وطحن أخشن قليلًا'); }
  const water = Math.round(doseG * ratio);
  const bloom = Math.round(doseG * 2.5);
  const rest = water - bloom; const a = Math.round(rest * 0.4), b = Math.round(rest * 0.3);
  const pours: Pour[] = [
    { volumeMl: bloom, temperatureC: temp, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: 35 },
    { volumeMl: a, temperatureC: temp, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 15 },
    { volumeMl: b, temperatureC: temp, flowMlS: 3.2, pattern: 'circular', pauseAfterS: 10 },
    { volumeMl: rest - a - b, temperatureC: temp, flowMlS: 3.2, pattern: 'circular', pauseAfterS: 0 },
  ];
  return { params: { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: grind, grindRpm: 80, pours }, notes };
}

interface Tweak { temp: number; grind: number; ratio: number; bloomPause: number }
/** What the user's own last tasting of the base recipe said → small, capped corrections. */
function ratingTweak(desc: string[]): Tweak & { notes: string[] } {
  const t = { temp: 0, grind: 0, ratio: 0, bloomPause: 0, notes: [] as string[] };
  const has = (s: string) => desc.includes(s);
  if (has('حامضة بزيادة')) { t.grind -= 2; t.temp += 1; t.notes.push('قلت إنها حامضة بزيادة: طحن أنعم وحرارة +1'); }
  const bitter = has('مرّة') || has('جفاف') || has('تجفّف الفم');
  if (bitter) { t.grind += 2; t.temp -= 1; t.notes.push(`قلت إنها ${has('مرّة') ? 'مرّة' : 'تجفّف الفم'}: طحن أخشن وحرارة −1`); }
  // no sweetness alone reads as under-extracted; next to bitter / drying it is over-extracted, which the line above already corrects
  if (has('ناقصة حلاوة') && !bitter && !has('حامضة بزيادة')) { t.grind -= 1; t.temp += 1; t.notes.push('قلت إنها ناقصة حلاوة: طحن أنعم وحرارة +1'); }
  if (has('خفيفة') || has('نكهات ضعيفة')) { t.ratio -= 0.5; t.grind -= 1; t.notes.push('قلت إنها خفيفة: نسبة أقل وطحن أنعم قليلًا'); }
  if (has('ثقيلة')) { t.ratio += 0.5; t.notes.push('قلت إنها ثقيلة: نسبة أعلى قليلًا'); }
  return t;
}

/** Resize to a dose + ratio; pour proportions stay, last pour absorbs rounding. */
function resize(p: RecipeParams, doseG: number, ratio: number): RecipeParams {
  const water = Math.round(doseG * ratio);
  const total = p.pours.reduce((s, x) => s + x.volumeMl, 0) || 1;
  const pours = p.pours.map(x => ({ ...x, volumeMl: Math.max(SAFE.minPourMl, Math.round(water * x.volumeMl / total)) }));
  pours[pours.length - 1].volumeMl += water - pours.reduce((s, x) => s + x.volumeMl, 0);
  const k = doseG / p.doseG;
  return { ...p, doseG, brewWaterMl: water, iceG: Math.round((p.iceG ?? 0) * k), postBrewWaterMl: Math.round((p.postBrewWaterMl ?? 0) * k), pours };
}
/** Same dose, different cup (hot water + ice): the ratio changes, pours keep their proportions, an iced split keeps its share. */
export function withCup(p: RecipeParams, cup: number): RecipeParams {
  if (!(p.doseG > 0) || !(cup > 0) || Math.round(cup) === cupMl(p)) return p;
  const share = iceShareOf(p);
  const h = { ...toHot(p), postBrewWaterMl: 0 };
  const water = Math.round(cup);
  const r = { ...h, brewWaterMl: water, pours: rewater(h.pours, water) };
  return p.mode === 'iced' ? toIced(r, share, true) : r;
}
/** Keep every value inside what the machine accepts (same ranges the validator enforces). */
export function fit(p: RecipeParams): RecipeParams {
  const T = API_RANGES;
  return canonical({
    ...p,
    grindSize: Math.round(clamp(p.grindSize, T.grindSize.min, T.grindSize.max)),
    grindRpm: Math.round(clamp(Number.isFinite(p.grindRpm) ? p.grindRpm : 80, T.grindRpm.min, T.grindRpm.max)),
    pours: p.pours.slice(0, SAFE.maxPours).map(x => ({
      volumeMl: x.volumeMl,
      temperatureC: Math.round(clamp(x.temperatureC, 80, T.temperatureC.max)),
      flowMlS: r1(clamp(Number.isFinite(x.flowMlS) ? x.flowMlS : 3.0, T.flowMlS.min, T.flowMlS.max)),
      pattern: (T.patterns.includes(x.pattern) ? x.pattern : 'spiral') as PourPattern,
      pauseAfterS: Math.round(clamp(Number.isFinite(x.pauseAfterS) ? x.pauseAfterS : 0, T.pauseAfterS.min, T.pauseAfterS.max)),
      ...(x.vibrateBefore ? { vibrateBefore: true } : {}), ...(x.vibrateAfter ? { vibrateAfter: true } : {}),   // kept: xBloom supports pour vibration
    })),
  });
}

export interface BaseInput {
  target: RefCoffee; coffees: RefCoffee[]; recipes: RefRecipe[]; tastings: RefTasting[]; uid: string;
  doseG: number; mode?: 'hot' | 'iced'; iceShare?: number;
  base?: { id: string; title: string; params: RecipeParams };
}
export interface Base { iceShare?: number; iceWhy?: string; params: RecipeParams; basis: Suggestion['basis']; used: RankedRef[]; ranked: RankedRef[]; label: string; notes: string[]; tp: Profile; doseG: number }

/** An iced reference whose ice was never published: hot water and pours are the source's, the ice comes from the split. */
const iceUnknown = (r: RefRecipe) => r.params?.mode === 'iced' && r.shelf ? !r.shelf.iceKnown : false;

const shareOr = (s?: number) => clamp(s ?? ICE.share, ICE.min, ICE.max);
/** completion, never invention: the published hot water stays, the ice follows the chosen split */
const completeIce = (p: RecipeParams, share?: number): RecipeParams => ({ ...p, iceG: Math.round(p.brewWaterMl * shareOr(share) / (1 - shareOr(share))) });

/** «اختيار المختبر» for the water/ice split: not one fixed ratio — the weighted median of what the closest ICED references
 *  actually published (hot water vs ice), so a coffee with iced references of its own follows them. Nothing published → the general default, said so. */
export function labIceShare(ranked: RankedRef[]): { share: number; why: string; from: 'refs' | 'default' } {
  const pts = ranked.filter(r => r.weight > 0 && r.recipe.params?.mode === 'iced' && !iceUnknown(r.recipe) && (r.recipe.params?.iceG ?? 0) > 0)
    .map(r => { const p = r.recipe.params!; return { share: p.iceG / (p.iceG + p.brewWaterMl), w: r.weight, t: r.recipe.title }; })
    .sort((a, b) => a.share - b.share);
  if (!pts.length) return { share: ICE.share, why: 'لا مرجع بارد بثلج منشور لهذا المحصول أو المشابه: التوزيع العام', from: 'default' };
  const half = pts.reduce((a, x) => a + x.w, 0) / 2; let acc = 0, m = pts[0];
  for (const x of pts) { acc += x.w; m = x; if (acc >= half) break; }
  const share = clamp(Math.round(m.share * 20) / 20, ICE.min, ICE.max);
  return { share, why: `من ${pts.length > 1 ? `${arCount(pts.length, { ...RECIPES, many: "وصفة" })} باردة منشورة` : `«${m.t}»`}`, from: 'refs' };
}

/** Step 1 of every suggestion: the starting recipe at this dose, before hot/iced, strength and taste. */
export function baseFor(input: BaseInput): Base {
  const doseG = clamp(Math.round(input.doseG * 10) / 10 || 18, SAFE.doseG.min, SAFE.doseG.max);
  const tp = profileOf(input.target);
  const ranked = rankReferences(input.target, input.coffees, input.recipes, input.tastings, input.uid, input.mode);
  const notes: string[] = [];
  let params: RecipeParams; let basis: Suggestion['basis']; let used: RankedRef[] = []; let label: string;
  // the split: the person's choice if any, else the lab's choice from the iced references (only used where the base has no published split of its own)
  const labShare = input.mode === 'iced' && input.iceShare == null ? labIceShare(ranked) : null;
  const iceShare = input.iceShare ?? labShare?.share;

  const top = ranked[0];
  if (input.base) {
    basis = 'reference';
    params = scale(input.base.params, doseG);
    label = `مخصّصة من «${input.base.title}»`;
  } else if (top && top.level === 'same') {
    basis = 'reference'; used = [top];
    const p = top.recipe.params!;
    params = scale(p, doseG);
    label = `مبنية على ${KIND_AR[top.kind]} لنفس المحصول`;
    if (Math.abs(p.doseG - doseG) >= 0.5) notes.push(`عدّلنا الكمية من ${p.doseG} إلى ${doseG} غ بنفس النسبة`);
    if (iceUnknown(top.recipe)) {
      params = completeIce(params, iceShare);
      notes.push(`الثلج غير منشور في المصدر: ${params.iceG} غ من توزيع ${Math.round((1 - shareOr(iceShare)) * 100)}/${Math.round(shareOr(iceShare) * 100)} (${input.iceShare != null ? 'اخترته' : `اختيار المختبر ${labShare?.why}`})، والماء الحار كما نُشر`);
    }
  } else if (top) {
    basis = ranked.length > 1 ? 'blend' : 'reference';
    // up to 5 closest references: at most 2 from any one coffee, one per published template, closest weighted most
    const per = new Map<string, number>(); const tpl = new Set<string>();
    used = ranked.filter(x => {
      const t = x.recipe.shelf?.template; if (t && tpl.has(t)) return false;
      const k = x.recipe.coffee_id ?? x.recipe.id; const n = per.get(k) ?? 0; if (n >= 2) return false;
      per.set(k, n + 1); if (t) tpl.add(t); return true;
    }).slice(0, 5);
    // pour structure from the closest reference in the wanted mode (an iced one keeps its hot part; its ice is completed from the split)
    const structure = used.find(x => x.recipe.params!.mode === (input.mode ?? x.recipe.params!.mode)) ?? top;
    const base = iceUnknown(structure.recipe) ? completeIce(structure.recipe.params!, iceShare) : structure.recipe.params!;
    const w = (x: RankedRef) => x.weight;
    const ratioOf = (p: RecipeParams) => (p.brewWaterMl + (p.iceG ?? 0) + (p.postBrewWaterMl ?? 0)) / p.doseG; // whole-cup ratio, so hot and iced refs compare
    const forRatio = used.filter(x => !iceUnknown(x.recipe));
    const forGrind = used.filter(x => !iceUnknown(x.recipe) && x.recipe.shelf?.dripper !== 'other');   // grind numbers only from our machine + dripper
    const ratio = forRatio.length ? Math.round(wMedian(forRatio.map(x => [ratioOf(x.recipe.params!), w(x)])) * 2) / 2 : ratioOf(toHot(base));
    const grind = forGrind.length ? wMedian(forGrind.map(x => [toHot(x.recipe.params!).grindSize, w(x)])) : generalBaseline(tp, doseG).params.grindSize; // iced refs compared at their hot-equivalent grind
    if (!forGrind.length) notes.push('الطحن من القاعدة العامة: المراجع المشابهة لجهاز أو قمع مختلف');
    const rpm = wMedian((forGrind.length ? forGrind : used).map(x => [x.recipe.params!.grindRpm, w(x)]));
    let tMean = wMedian(used.map(x => [meanTemp(x.recipe.params!), w(x)]));
    // roast difference between this coffee and the references: lighter → a little hotter
    const refRoast = used.map(x => classifyRoast(x.coffee?.roast_level)).filter((v): v is number => v != null);
    if (tp.roast != null && refRoast.length) {
      const d = Math.round(refRoast.reduce((a, b) => a + b, 0) / refRoast.length - tp.roast);
      if (d) { tMean += d; notes.push(`تحميص محصولك ${d > 0 ? 'أفتح' : 'أغمق'} من الوصفات المشابهة: الحرارة ${d > 0 ? '+' : '−'}${Math.abs(d)}`); }
    }
    const shift = tMean - meanTemp(base);
    const hotBase = toHot(base);
    params = resize({ ...hotBase, grindSize: grind, grindRpm: rpm, pours: hotBase.pours.map(x => ({ ...x, temperatureC: x.temperatureC + shift })) }, doseG, ratio);
    const traits = describeShared(top, tp);
    label = used.length > 1
      ? `مبنية على ${arCount(used.length, RECIPES)} لمحاصيل مشابهة${traits ? ` (${traits})` : ''}`
      : `مبنية على ${KIND_AR[top.kind]} لمحصول ${top.level === 'close' ? 'مشابه جدًا' : 'مشابه'}${traits ? ` (${traits})` : ''}`;
  } else {
    basis = 'general';
    const g = generalBaseline(tp, doseG);
    params = g.params; notes.push(...g.notes);
    label = 'قاعدة عامة — ما عندكم وصفة محفوظة لمحصول مشابه بعد';
  }
  return { params, basis, used, ranked, label, notes, tp, doseG, ...(iceShare != null ? { iceShare } : {}), ...(labShare ? { iceWhy: labShare.why } : {}) };
}

/** hot ↔ iced: same cup strength, ~60 % hot water / 40 % ice, bloom untouched, grind a little finer (domain/brew.ts) */
/** After hot ↔ iced the pours are re-evaluated, not just re-split: the SIZE of a main pour is kept (what the source chose for
 *  this coffee), so the number of main pours follows the new amount of hot water — fewer or more, never fixed. Each pour takes the
 *  temperature, flow and pattern of the source pour at the same position in the sequence; the bloom keeps its volume and wait;
 *  every wait keeps the source's start-to-start rhythm (xBloom waits AFTER a pour ends, so wait = rhythm − the pour's own duration). */
export function reshape(src: RecipeParams, conv: RecipeParams): { params: RecipeParams; changed: string[] } {
  const sp = src.pours, cp = conv.pours;
  if (sp.length < 3 || cp.length < 2) return { params: conv, changed: [] };
  const mainSrc = sp.slice(1), bloom = cp[0];
  const avg = mainSrc.reduce((a, x) => a + x.volumeMl, 0) / mainSrc.length;
  const mainW = conv.brewWaterMl - bloom.volumeMl;
  const m = clamp(Math.round(mainW / Math.max(1, avg)), 1, 8);
  if (m === mainSrc.length) return { params: conv, changed: [] };
  const share = mainSrc.map(x => x.volumeMl / mainSrc.reduce((a, y) => a + y.volumeMl, 0));
  const pick = (i: number) => mainSrc[m === 1 ? mainSrc.length - 1 : Math.round(i * (mainSrc.length - 1) / (m - 1))];
  // sizes: equal parts of the main water (a clean sequence; the source's own unevenness is carried by temperature/flow/pattern)
  const a0 = Math.round(mainW / m);
  const vols = Array.from({ length: m }, (_, i) => i < m - 1 ? a0 : mainW - a0 * (m - 1));
  void share;
  const rhythm = mainSrc.slice(0, -1).map(x => x.volumeMl / Math.max(1, x.flowMlS) + x.pauseAfterS);
  const cycle = rhythm.length ? rhythm.reduce((a, x) => a + x, 0) / rhythm.length : 30;
  const main = vols.map((v, i) => { const o = pick(i); return { ...o, volumeMl: v, pauseAfterS: i === m - 1 ? 0 : Math.max(8, Math.round(cycle - v / Math.max(1, o.flowMlS))) }; });
  const pours = [bloom, ...main].slice(0, SAFE.maxPours);
  const sum = pours.reduce((a, x) => a + x.volumeMl, 0);
  if (sum !== conv.brewWaterMl) pours[pours.length - 1] = { ...pours[pours.length - 1], volumeMl: pours[pours.length - 1].volumeMl + conv.brewWaterMl - sum };
  return { params: { ...conv, pours }, changed: [`عدد الصبات الرئيسية من ${mainSrc.length} إلى ${m} (حجم الصبة الرئيسية قريب من الأصل: ${Math.round(avg)} مل)`, 'الانتظار بعد كل صبة يحفظ إيقاع الأصل مع مدة الصب الجديدة'] };
}

export function toMode(params: RecipeParams, want: 'hot' | 'iced', iceShare?: number): { params: RecipeParams; note?: string } {
  if (want === 'iced' && params.mode === 'hot') {
    const r = reshape(params, toIced(params, iceShare)), p = r.params;
    return { params: p, note: `بارد: ${p.brewWaterMl} مل ماء حار فوق ${p.iceG} غ ثلج (نفس قوة الكوب)، ترطيب البن كما هو، وطحن أنعم${r.changed.length ? '؛ ' + r.changed.join('؛ ') : ''}` };
  }
  if (want === 'hot' && params.mode === 'iced') { const r = reshape(params, toHot(params)); return { params: r.params, note: `حار: الثلج صار ماء تحضير بنفس قوة الكوب، ترطيب البن كما هو، وطحن أخشن${r.changed.length ? '؛ ' + r.changed.join('؛ ') : ''}` }; }
  return { params };
}

export function suggest(input: BaseInput & {
  goal?: Goal; strength?: -1 | 0 | 1;
  learned?: Learned | null;                                  // this person's tastings of this coffee in this mode
}): Suggestion {
  const goal = input.goal ?? 'متوازنة';
  const b = baseFor(input);
  const notes = [...b.notes];
  const m = toMode(b.params, input.mode ?? b.params.mode, b.iceShare);
  let params = m.params; if (m.note) notes.push(m.note);
  // strength (concentration) and taste (extraction) from the fixed base, then this person's own tastings of this coffee
  const t = tune(params, { coffee: b.tp, strength: input.strength, goal, learned: input.learned });
  params = t.params; notes.push(...t.notes.map(n => n.text));
  return { params: fit(params), basis: b.basis, refs: b.used, label: b.label, notes, noteBasis: t.notes, baseRecipeId: input.base?.id ?? b.used[0]?.recipe.id ?? null };
}

function describeShared(r: RankedRef, tp: Profile): string {
  const out: string[] = [];
  if (r.shared.includes('origin') && r.coffee) { const o = originOf(r.coffee); if (o) out.push(o.ar); }
  if (r.shared.includes('process') && tp.process) out.push(PROCESS_AR[tp.process]);
  if (r.shared.includes('roast') && tp.roast != null) out.push(`تحميص ${ROAST_AR[tp.roast]}`);
  return out.slice(0, 3).join(' · ');
}

/** Apply a small, already-bounded adjustment (e.g. from the smart lab) on top of a suggestion; result stays machine-valid. */
export interface SmartTweak { grind: number; temp: number; ratio: number; bloomPause: number }
export function applyTweak(p: RecipeParams, t: SmartTweak): RecipeParams {
  const grind = clamp(Math.round(t.grind) || 0, -4, 4), temp = clamp(Math.round(t.temp) || 0, -3, 3);
  const ratio = clamp(t.ratio || 0, -1.5, 1.5), bloom = clamp(Math.round(t.bloomPause) || 0, -15, 15);
  let q = ratio ? resize(p, p.doseG, p.brewWaterMl / p.doseG + ratio) : p;
  q = { ...q, grindSize: q.grindSize + grind, pours: q.pours.map((x, i) => ({ ...x, temperatureC: x.temperatureC + temp, pauseAfterS: i === 0 ? x.pauseAfterS + bloom : x.pauseAfterS })) };
  return fit(q);
}

/** Rule-based correction from one tasting (what the user said was wrong) → bounded tweak + short reasons. */
export function feedbackTweak(descriptors: string[]): { tweak: SmartTweak; notes: string[] } | null {
  const t = ratingTweak(descriptors);
  if (!t.notes.length) return null;
  return { tweak: { grind: clamp(t.grind, -4, 4), temp: clamp(t.temp, -3, 3), ratio: clamp(t.ratio, -1.5, 1.5), bloomPause: t.bloomPause }, notes: t.notes.map(n => n.replace(/^قلت إنها /, '')) };
}

// ───────── duplicates ─────────
const lev = (a: string, b: string) => {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
};
const bare = (s: string) => s.replace(/\b(al|el)[ -]/g, '').replace(/(^| )ال/g, '$1').replace(/[^\p{L}\p{N}]+/gu, '');
/** An existing coffee that is very likely the same one: same roaster AND same name (Arabic or Latin, small spelling slips). */
export function findSameCoffee(c: Pick<RefCoffee, 'name' | 'roaster' | 'country'>, existing: RefCoffee[]): RefCoffee | null {
  const k = bare(key(c.name)); const r = key(c.roaster);
  const ar = bare(norm(c.name.replace(/\(.*?\)/g, '')));
  if (!k && !ar) return null;
  for (const e of existing) {
    const ek = bare(key(e.name)); const er = key(e.roaster); const ear = bare(norm(e.name.replace(/\(.*?\)/g, '')));
    // a coffee is the same only from the same roaster: Guji from two roasters = two coffees. Unknown roaster on one side → not a duplicate.
    const roasterOk = (!r && !er) || (!!r && !!er && (r === er || (Math.min(r.length, er.length) >= 4 && (r.includes(er) || er.includes(r)))));
    if (!roasterOk) continue;
    const nameSame = (k && ek && (k === ek || (k.length >= 5 && lev(k, ek) <= 1))) || (ar && ear && (ar === ear || (ar.length >= 4 && lev(ar, ear) <= 1)));
    if (nameSame) return e;
  }
  return null;
}
