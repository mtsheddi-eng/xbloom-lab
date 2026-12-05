// Forgiving search used everywhere in the app (coffees, recipes, pickers).
// - Arabic: hamza forms (أ إ آ ا), ة/ه, ى/ي, ؤ/و, ئ/ي, diacritics, tatweel, optional «ال».
// - Latin: case and accents (Tarrazú = tarrazu).
// - Digits: Arabic-Indic = Western.
// - Every word of the query must match somewhere (order free); a word may be the start of a longer word.
// - One typo allowed in words of 5+ letters (أثيوبيا ← اثيوببا).
// - Countries match across languages: «ethiopia» finds «إثيوبيا» and vice versa.
import { norm, originAliases, originOf } from './origin';

const stripAl = (w: string) => (w.length > 3 && w.startsWith('ال') ? w.slice(2) : w);
const words = (s: string) => norm(s).split(' ').filter(Boolean);

function within1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

export interface Haystack { text: string; words: string[] }
export function haystack(fields: (string | null | undefined | string[])[]): Haystack {
  const flat = fields.flat().filter((x): x is string => !!x && typeof x === 'string');
  const ws = flat.flatMap(words);
  const all = [...new Set([...ws, ...ws.map(stripAl)])];
  return { text: ' ' + all.join(' ') + ' ', words: all };
}

export function matches(query: string, h: Haystack): boolean {
  const q = words(query);
  if (!q.length) return true;
  return q.every(w0 => {
    const w = stripAl(w0);
    if (h.text.includes(' ' + w) || h.text.includes(' ' + w0)) return true;   // whole word or word start
    if (w.length >= 3 && h.text.includes(w)) return true;                      // inside a word (e.g. «توب» in «فاكهة_توب»)
    if (w.length >= 5) return h.words.some(x => x.length >= 4 && (within1(w, x) || (x.length > w.length && within1(w, x.slice(0, w.length)))));
    return false;
  });
}

/** Search text for a coffee, including every spelling of its origin country. */
export function coffeeHaystack(c: { name: string; roaster?: string | null; country?: string | null; region?: string | null; farm?: string | null; variety?: string | null; process?: string | null; flavor_notes?: string[] }): Haystack {
  const o = originOf(c);
  return haystack([c.name, c.roaster, c.country, c.region, c.farm, c.variety, c.process, c.flavor_notes ?? [], o ? [o.ar, ...originAliases(o.code)] : []]);
}
