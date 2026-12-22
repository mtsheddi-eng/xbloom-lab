// What a free note is probably saying, in the words of the tasting chips. Only ever OFFERED («قصدك؟»): nothing counts until the person taps it.
const clean = (s: string) => s.replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/(.)\1{2,}/g, '$1').replace(/[^\u0621-\u064A\s]/g, ' ').replace(/\s+/g, ' ').trim();
const NOT = /^(مو|مب|موب|مهو|مهي|ماهي|ماهو|مي|مش|ليست|ليس|غير|بدون|بلا|ما|لا|ولا|مافيها|مافيه|ماكو)$/;
const FILL = /^(هي|هو|فيها|فيه|كانت|كان|طلعت|طلع|صارت|ب|مره|جدا|واجد|حيل|كثير|بزياده|لها|اي)$/;
type Say = [chip: string, re: RegExp, negated?: string];
const strip = (w0: string, w = w0.replace(/^و(?=(مي|مو|موب|مب|ما|مافيها|مافيه|مش|غير|مر|مره)$)/, '')) => (/^(فيه|فيها|في|ولا|واضح|واجد|وضوح|وحد)/.test(w) ? w : w.replace(/^(و|ف)(?=.{3,})/, '')).replace(/^ب(?=(حلو|حامض|خفيف|ثقيل|متوازن|واضح|مر))/, '').replace(/^ال(?=.{2,})/, '');
const SAY: Say[] = [
  ['حامضة بزيادة', /^(حامض|حامضه|حموضه|حموضتها|حمضيه|حمضانه|حاده|لاذعه)$/],
  ['مرّة', /^(مر|مراره|مرارتها|مريره|مرير|محروقه|محروق|حرق)$/],
  ['تجفّف الفم', /^(تجفف|تنشف|ينشف|جفاف|جافه|ناشفه|قابضه|تقبض|قبض)$/],
  ['خفيفة', /^(خفيفه|خفيف|مويه|مويا|مائيه|مخففه|فاتحه)$/],
  ['ثقيلة', /^(ثقيله|ثقيل|قويه|مركزه|دسمه)$/],
  ['متوازنة', /^(متوازنه|متوازن|موزونه|توازن)$/],
  ['واضحة', /^(واضحه|واضح|نظيفه|صافيه|وضوح)$/],
  ['حلوة', /^(حلوه|حلو|حليوه|حليو|حلاوه|حلاوتها|حاليه|حالي|سكريه|حلا)$/, 'ناقصة حلاوة'],
];
const TASTE = /^(مراره|مرارتها|حموضه|حموضتها|حلاوه|حلاوتها|نكهه|نكهات|نكهتها|طعم|طعمها|ريحه|ريحتها)$/;
const FLAVOUR = /^(نكهه|نكهات|نكهتها|طعم|طعمها|ايحاءات)$/, WEAK = /^(ضعيفه|ضعيف|باهته|باهت|ناقصه|ناقص|قليله|قليل|مختفيه|ميته)$/;
// «مرة» is «bitter» or «very / once»: it is «bitter» only when nothing beside it is being counted or made stronger
const COUNT = /^(اول|ثاني|ثانيه|كل|هذي|هذه|اخر|جايه|الجايه|القادمه|مرات|كم|وحده|واحده|ثالث|هالمره)$/, STRONG = /^(حلو|حليو|حامض|خفيف|ثقيل|ضعيف|واضح|متوازن|زين|جميل|رهيب|روع|لذيذ|ممتاز|عجب|اعجب|سي|شين|قوي|احسن|افضل|بارد|حار|كثير|نظيف|غريب|عادي|احب|حبيت)/;

export function readNote(note: string): string[] {
  const w = clean(note).split(' ').filter(Boolean).map(x => strip(x)), out = new Set<string>();
  const negated = (i: number) => { for (let k = i - 1; k >= 0 && k >= i - 3; k--) { if (NOT.test(w[k])) return true; if (!FILL.test(w[k])) return false; } return false; };
  w.forEach((x, i) => {
    for (const [chip, re, neg] of SAY) if (re.test(x)) {
      if ((chip === 'خفيفة' || chip === 'ثقيلة') && TASTE.test(w[i - 1] ?? '')) continue;   // «مرارة خفيفة»: how strong the bitterness is, not the cup
      const lack = i > 0 && WEAK.test(w[i - 1]) || (i < w.length - 1 && /^(ناقصه|قليله|ضعيفه)$/.test(w[i + 1]));
      if (chip === 'حلوة' && lack) out.add('ناقصة حلاوة'); else if (!negated(i)) out.add(chip); else if (neg) out.add(neg);
    }
    if (x === 'مره' && !negated(i)) { const a = w[i - 1] ?? '', b = w[i + 1] ?? ''; if (!COUNT.test(a) && !COUNT.test(b) && !STRONG.test(a) && !STRONG.test(b) && (w.length <= 2 || /^(شوي|شويه|طعمها|طعم|نهايتها|قليل|بزياده|و)$/.test(b) || /^(شوي|شويه|طعمها|طعم|نهايتها|صارت|طلعت|فيها)$/.test(a))) out.add('مرّة'); }
    if (FLAVOUR.test(x) && (negated(i) || WEAK.test(w[i + 1] ?? '') || WEAK.test(w[i - 1] ?? ''))) out.add('نكهات ضعيفة');
  });
  return [...out];
}
