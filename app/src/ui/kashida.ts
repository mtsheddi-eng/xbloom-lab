// Display-only calligraphic stretch: one tatweel (ـ) per Arabic word of 3+ letters, after the first
// letter that joins forward to the next one. The stored name is never changed.
const NO_FWD = new Set('ادذرزوأإآؤةءىئ'.split(''));
const ARABIC = /[\u0621-\u064A]/;
export function kashida(name: string | null | undefined): string {
  if (!name) return '';
  return name.split(' ').map(w => {
    if (w.includes('ـ') || w.replace(/[^\u0621-\u064A]/g, '').length < 3) return w;
    for (let i = 0; i < w.length - 1; i++) {
      const c = w[i], n = w[i + 1];
      if (ARABIC.test(c) && !NO_FWD.has(c) && ARABIC.test(n) && n !== 'ء') return w.slice(0, i + 1) + 'ـ' + w.slice(i + 1);
    }
    return w;
  }).join(' ');
}
