// The taste loop in plain rules: five stars with a word each, the taste compass (one tap instead of a list of complaints),
// what the next cup changes, and the name a recipe earns from what was liked about it.
import { cupMl } from './brew';
import type { RecipeParams } from './recipe';
import { feedbackTweak, type SmartTweak } from './refEngine';

export type Verdict = 'great' | 'ok' | 'needs_work';
export const STAR_WORD = ['', 'ما عجبتني', 'ينقصها شيء', 'زينة', 'عجبتني', 'رهيبة'] as const;
/** the engine still thinks in three verdicts; the stars are what the person sees */
export const verdictOf = (stars: number): Verdict => stars >= 4 ? 'great' : stars === 3 ? 'ok' : 'needs_work';
/** a rating from the three-star days is read as 5 / 3 / 2 until its owner changes it */
export const starsOf = (t: { stars?: number | null; verdict: Verdict }): number => t.stars ?? { great: 5, ok: 3, needs_work: 2 }[t.verdict];
export const LIKED = 4;

// ───────── the compass ─────────
export const LOW_WORDS = ['حامضة بزيادة', 'مرّة', 'تجفّف الفم', 'ناقصة حلاوة', 'خفيفة', 'نكهات ضعيفة', 'ثقيلة', 'مضبوطة'];
export const HIGH_WORDS = ['حلوة', 'متوازنة', 'واضحة', 'ثقيلة'];
export type Spot = { x: -1 | 0 | 1; y: -1 | 0 | 1 };   // x: sour −1 … bitter +1 · y: light −1 … heavy +1
export const CENTRE = 'مضبوطة';
/** where a tap lands (dx to the right, dy upwards, both as a share of the radius): the centre, or the nearest of eight directions */
export function spotAt(dx: number, dy: number): Spot {
  if (Math.hypot(dx, dy) < 0.36) return { x: 0, y: 0 };
  const k = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)), a = k * Math.PI / 4;
  return { x: Math.round(Math.cos(a)) as Spot['x'] || 0, y: Math.round(Math.sin(a)) as Spot['y'] || 0 };
}
export const wordsAt = (s: Spot): string[] => !s.x && !s.y ? [CENTRE] : [...(s.x < 0 ? ['حامضة بزيادة'] : s.x > 0 ? ['مرّة'] : []), ...(s.y < 0 ? ['خفيفة'] : s.y > 0 ? ['ثقيلة'] : [])];
/** the spot the words stand for (older and typed words included); null when nothing was said, or it was said both ways */
export function spotOf(words: string[]): Spot | null {
  const has = (...k: string[]) => k.some(w => words.includes(w));
  const sour = has('حامضة بزيادة', 'ناقصة حلاوة'), bitter = has('مرّة', 'تجفّف الفم', 'جفاف'), light = has('خفيفة', 'نكهات ضعيفة'), heavy = has('ثقيلة');
  // «ناقصة حلاوة» next to bitter is the bitter side (that is how the engine reads it)
  const x = has('حامضة بزيادة') && bitter ? 0 : bitter ? 1 : sour ? -1 : 0, y = light && heavy ? 0 : heavy ? 1 : light ? -1 : 0;
  if (!x && !y) return words.includes(CENTRE) ? { x: 0, y: 0 } : null;
  return { x, y };
}

/** what the next cup changes, in words that match exactly what the engine will do; null when there is nothing to change */
/** one thing at a time: of what a complaint asks for, only the strongest is changed, so the next cup says whether it was the reason */
export function oneTweak(words: string[]): SmartTweak | null {
  const t = feedbackTweak(words)?.tweak; if (!t) return null;
  const g = Math.abs(t.grind) / 2, h = Math.abs(t.temp) / 1.5, r = Math.abs(t.ratio) / 0.4, top = Math.max(g, h, r); if (!top) return null;
  return { grind: g === top ? t.grind : 0, temp: g !== top && h === top ? t.temp : 0, ratio: g !== top && h !== top ? t.ratio : 0, bloomPause: 0 };
}
export function nextWords(words: string[]): string | null {
  const t = oneTweak(words); if (!t) return null;
  const out = [
    t.grind <= -2 ? 'طحنة أنعم' : t.grind < 0 ? 'طحنة أنعم شوي' : t.grind >= 2 ? 'طحنة أخشن' : t.grind > 0 ? 'طحنة أخشن شوي' : '',
    t.temp > 0 ? 'حرارة أعلى درجة' : t.temp < 0 ? 'حرارة أقل درجة' : '',
    t.ratio < 0 ? 'ماء أقل' : t.ratio > 0 ? 'ماء أكثر' : ''].filter(Boolean);
  return out.length ? out.join('، ') : null;
}

// ───────── what changed between two cups ─────────
const meanT = (p: RecipeParams) => p.pours.reduce((s, x) => s + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.pours.reduce((s, x) => s + x.volumeMl, 0));
/** the differences that can be tasted, the clearest first, as [adverb for a label, adjective for a name] */
export function differs(a: RecipeParams, b: RecipeParams): [string, string][] {
  const out: [number, string, string][] = [];
  const ra = cupMl(a) / a.doseG, rb = cupMl(b) / b.doseG, dR = ra / rb - 1, dG = a.grindSize - b.grindSize, dT = Math.round(meanT(a) - meanT(b));
  if (Math.abs(dR) >= 0.02) out.push([Math.abs(dR) / 0.04, dR < 0 ? 'ماء أقل' : 'ماء أكثر', dR < 0 ? 'الأثقل' : 'الأخف']);
  if (dG) out.push([Math.abs(dG) / 2, dG < 0 ? 'أنعم' : 'أخشن', dG < 0 ? 'الأنعم' : 'الأخشن']);
  if (dT) out.push([Math.abs(dT) / 2, dT < 0 ? 'حرارة أقل' : 'حرارة أعلى', dT < 0 ? 'الأهدى' : 'الأحر']);
  if (!out.length && a.pours.length !== b.pours.length) out.push([1, 'صبّ مختلف', a.pours.length > b.pours.length ? 'بصبّات أكثر' : 'بصبّات أقل']);
  return out.sort((x, y) => y[0] - x[0]).map(([, w, n]) => [w, n]);
}
/** one or two words under a cup on the coffee's line: what this cup did differently from the one before it */
export function changeWord(a: RecipeParams, b: RecipeParams): string {
  if (a.mode !== b.mode) return a.mode === 'iced' ? 'بارد' : 'حار';
  const d = differs(a, b);
  return !d.length ? 'نفسها' : d.length >= 3 || a.pours.length !== b.pours.length && d.length ? 'وصفة ثانية' : d[0][0];
}

// ───────── names ─────────
export const baseName = (n?: string | null) => (n ?? '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
/** the recipe's own name, without the coffee's in front of it */
export function ownTitle(title: string, coffeeName?: string | null): string {
  const cn = baseName(coffeeName), m = title.match(/^(.+?)\s+[—–-]\s+(.+)$/);
  if (m && cn && (m[1].trim() === cn || cn.startsWith(m[1].trim()) || m[1].trim().startsWith(cn))) return m[2].trim();
  return title.trim();
}
/** a name the app made by itself (it says where the recipe came from, not how it tastes) */
export const isAutoTitle = (title: string, coffeeName?: string | null) => {
  const t = ownTitle(title, coffeeName);
  return t !== title.trim() || t === baseName(coffeeName) || /^(مقترحة|مبتكرة|معدّلة من|إعادة تجربة|من رابط|من مساعد|وصفة)(\s|$)/.test(t) && !/^وصفة\s+\S/.test(t);
};
const NAME: Record<string, string> = { 'حلوة': 'الحلوة', 'متوازنة': 'المتوازنة', 'واضحة': 'الواضحة', 'ثقيلة': 'الثقيلة' };
/** the name a cup earned: what was liked first; a second recipe of the same coffee with that name gets the one word that tells them apart */
export function earnedName(liked: string[], stars: number, p: RecipeParams, siblings: { title: string; params?: RecipeParams | null }[]): string {
  const taken = new Set(siblings.map(s => s.title.trim())), names = liked.map(w => NAME[w]).filter(Boolean);
  const base = names[0] ?? (stars >= 5 ? 'الرهيبة' : 'الطيبة');
  const free = [base, ...names.slice(1)].find(n => !taken.has(n)); if (free) return free;
  const twin = siblings.find(s => s.title.trim() === base);
  if (twin?.params) for (const [, w] of differs(p, twin.params)) if (!taken.has(`${base} ${w}`)) return `${base} ${w}`;
  let n = 2; while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

// ───────── when it suits ─────────
export const OCCASIONS = ['الصباح', 'المساء', 'الضيوف'] as const;
export type Occasion = typeof OCCASIONS[number];
const OLD: Record<string, Occasion> = { 'صباحية': 'الصباح', 'للضيوف': 'الضيوف' };
export const occasionsOf = (tags: string[]): Occasion[] => OCCASIONS.filter(o => tags.some(t => t === o || OLD[t] === o));

// ───────── suggestions are named by what they promise ─────────
// The words follow the lab's own comparison with its pick (the first effect it expects), so a name never disagrees with the line under it.
const PROMISE: [string, string][] = [['تحريك أقل', 'أنظف وأخف'], ['نبضات أكثر', 'أحلى'], ['ترطيب أوفى', 'أقل حموضة'], ['ترطيب أقصر', 'حموضتها أوضح'], ['ملامسة أطول', 'أحلى وأثقل'], ['ملامسة أقصر', 'أخف وأوضح'], ['طحن أخشن', 'أقل مرارة'], ['طحن أنعم', 'أثقل']];
export const promiseOf = (c: { key: string; name: string; basis: string; contrast?: { hypothesis: string } }) => c.key === 'lab' ? (/tried/.test(c.basis) ? 'أقرب لذوقك' : 'الأنسب لقهوتك')
  : c.key === 'similar' ? 'مثل القهاوي القريبة' : PROMISE.find(([k]) => c.contrast?.hypothesis.startsWith(k))?.[1] ?? c.name;
