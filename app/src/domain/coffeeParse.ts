// Deterministic parsing of coffee-bag data pasted from an external assistant (no API).
// Accepts "label: value" lines (Arabic or English) or a JSON object. Unknown values stay empty.
import { asciiDigits } from './parse';

export interface CoffeeFields {
  name?: string; roaster?: string; country?: string; region?: string; farm?: string; variety?: string;
  process?: string; roast_level?: string; altitude?: string; flavor_notes?: string[];
  roast_date?: string; bag_weight_g?: number; source_url?: string;
}
export type CoffeeKey = keyof CoffeeFields;

const LABELS: [CoffeeKey, string[]][] = [
  ['name', ['المحصول', 'اسم المحصول', 'الاسم', 'اسم القهوة', 'name', 'coffee', 'coffee name', 'product']],
  ['roaster', ['المحمصة', 'roaster', 'roastery', 'brand']],
  ['country', ['البلد', 'الدولة', 'بلد المنشأ', 'المنشأ', 'country', 'origin']],
  ['region', ['المنطقة', 'الإقليم', 'region']],
  ['farm', ['المزرعة', 'المحطة', 'المزرعة / المحطة', 'المنتج', 'farm', 'producer', 'washing station', 'station']],
  ['variety', ['السلالة', 'الصنف', 'variety', 'varietal', 'cultivar']],
  ['process', ['المعالجة', 'طريقة المعالجة', 'process', 'processing']],
  ['roast_level', ['درجة التحميص', 'التحميص', 'roast', 'roast level']],
  ['altitude', ['الارتفاع', 'altitude', 'elevation']],
  ['flavor_notes', ['الإيحاءات', 'النكهات', 'الملاحظات', 'notes', 'tasting notes', 'flavor notes', 'flavour notes']],
  ['roast_date', ['تاريخ التحميص', 'roast date', 'roasted on', 'roasted']],
  ['bag_weight_g', ['وزن العبوة', 'الوزن', 'الوزن الصافي', 'weight', 'bag weight', 'net weight']],
  ['source_url', ['الرابط', 'رابط المحمصة', 'url', 'link']],
];
const norm = (s: string) => s.trim().toLowerCase().replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ');
const keyFor = (label: string): CoffeeKey | undefined => {
  const l = norm(label);
  for (const [k, names] of LABELS) if (names.some(n => norm(n) === l) || norm(k) === l) return k;
  return undefined;
};
const UNKNOWN = /^(?:\(.*\)|غير\s*(?:معروف|مذكور|متوفر|موجود|واضح)|لا\s*يوجد|n\/?a|unknown|not\s*(?:stated|listed|specified|visible)|none|-+|—|\?)$/i;

function clean(k: CoffeeKey, raw: unknown): CoffeeFields[CoffeeKey] | undefined {
  if (raw == null) return undefined;
  if (k === 'flavor_notes') {
    const arr = Array.isArray(raw) ? raw.map(String) : String(raw).split(/[،,;/|]| و /);
    const out = arr.map(s => s.trim()).filter(s => s && !UNKNOWN.test(s));
    return out.length ? out : undefined;
  }
  const s = String(raw).trim();
  if (!s || UNKNOWN.test(s)) return undefined;
  if (k === 'bag_weight_g') {
    const m = asciiDigits(s).match(/(\d+(?:\.\d+)?)\s*(kg|كغ|كيلو)?/i);
    if (!m) return undefined;
    const n = Number(m[1]) * (m[2] ? 1000 : 1);
    return n > 0 && n < 20000 ? n : undefined;
  }
  if (k === 'roast_date') {
    const t = asciiDigits(s);
    let m = t.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return iso(+m[1], +m[2], +m[3]);
    m = t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); // day/month/year (common on bags outside the US)
    if (m) return iso(+m[3], +m[2], +m[1]);
    return undefined; // never guess a date from vague text
  }
  if (k === 'source_url') return /^https?:\/\//i.test(s) ? s : undefined;
  return s.slice(0, 120);
}
const iso = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return undefined;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

export interface CoffeeParse { ok: boolean; fields: CoffeeFields; found: CoffeeKey[] }

export function parseCoffee(text: string): CoffeeParse {
  const fields: CoffeeFields = {};
  const t = text.trim();
  let obj: Record<string, unknown> | null = null;
  const j = t.match(/\{[\s\S]*\}/);
  if (j) { try { const o = JSON.parse(j[0]); if (o && typeof o === 'object' && !Array.isArray(o)) obj = o; } catch { /* not JSON */ } }
  if (obj) {
    for (const [label, v] of Object.entries(obj)) { const k = keyFor(label); if (k) { const c = clean(k, v); if (c !== undefined) (fields as Record<string, unknown>)[k] = c; } }
  } else {
    for (const line0 of t.split(/\r?\n/)) {
      const line = line0.replace(/^[\s>*•\-–]+/, '').replace(/\*\*/g, '');
      const m = line.match(/^([^:：]{2,30})[:：]\s*(.*)$/);
      if (!m) continue;
      const k = keyFor(m[1]); if (!k) continue;
      const c = clean(k, m[2]); if (c !== undefined) (fields as Record<string, unknown>)[k] = c;
    }
  }
  const found = Object.keys(fields) as CoffeeKey[];
  return { ok: found.length > 0, fields, found };
}

/** Looks like coffee-bag data rather than a recipe? (used to route a paste to the right form) */
export const looksLikeCoffee = (text: string) => {
  const p = parseCoffee(text);
  return p.found.length >= 2 && !/(?:الصبات|pours|brewWaterMl|ماء التحضير|grind)/i.test(text);
};

export function coffeeTemplate(): string {
  return `اقرأ صورة كيس القهوة المرفقة (أو صفحة المحمصة) واكتب البيانات بهذا الشكل بالضبط، كل سطر لوحده.
اكتب «غير مذكور» لأي معلومة ما تظهر بوضوح، ولا تخمّن أبدًا.

المحصول:
المحمصة:
البلد:
المنطقة:
المزرعة:
السلالة:
المعالجة:
درجة التحميص:
الارتفاع:
الإيحاءات: (افصل بينها بفاصلة)
تاريخ التحميص: (بصيغة YYYY-MM-DD)
وزن العبوة: (بالغرام)
الرابط:`;
}
