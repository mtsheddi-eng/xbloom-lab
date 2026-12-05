// Coffee origin → ISO code + Arabic name, read from the saved country field (Arabic or English, any spelling).
// Falls back to scanning the coffee name / region when the country field is empty. Never guesses beyond the list.

export interface Origin { code: string; ar: string }

// [iso, Arabic display, ...aliases (Arabic/English, regions that imply the country)]
const LIST: [string, string, ...string[]][] = [
  ['et', 'إثيوبيا', 'ethiopia', 'ethiopian', 'اثيوبيا', 'أثيوبيا', 'الحبشة', 'yirgacheffe', 'yirgachefe', 'يرقاتشيفي', 'يرجاتشيفي', 'sidamo', 'سيدامو', 'guji', 'قوجي', 'غوجي', 'jimma', 'harrar', 'harar', 'هرر'],
  ['ke', 'كينيا', 'kenya', 'kenyan', 'nyeri', 'نييري', 'kirinyaga'],
  ['co', 'كولومبيا', 'colombia', 'colombian', 'huila', 'هويلا', 'نارينو', 'narino', 'nariño', 'cauca', 'tolima'],
  ['br', 'البرازيل', 'brazil', 'brasil', 'brazilian', 'برازيل', 'cerrado', 'minas gerais'],
  ['ye', 'اليمن', 'yemen', 'yemeni', 'يمن', 'haraz', 'حراز', 'mocha', 'mokha', 'المخا', 'يافع', 'bani matar', 'بني مطر'],
  ['sa', 'السعودية', 'saudi arabia', 'saudi', 'ksa', 'المملكة العربية السعودية', 'جازان', 'jazan', 'jizan', 'الخولاني', 'khawlani'],
  ['pa', 'بنما', 'panama', 'panamá', 'boquete', 'بوكيتي'],
  ['cr', 'كوستاريكا', 'costa rica', 'tarrazu', 'tarrazú', 'كوستا ريكا'],
  ['gt', 'غواتيمالا', 'guatemala', 'جواتيمالا', 'huehuetenango', 'antigua'],
  ['hn', 'هندوراس', 'honduras'],
  ['sv', 'السلفادور', 'el salvador', 'salvador'],
  ['ni', 'نيكاراغوا', 'nicaragua', 'نيكاراجوا'],
  ['mx', 'المكسيك', 'mexico', 'méxico', 'مكسيك', 'chiapas', 'oaxaca'],
  ['pe', 'بيرو', 'peru', 'perú', 'البيرو'],
  ['bo', 'بوليفيا', 'bolivia'],
  ['ec', 'الإكوادور', 'ecuador', 'اكوادور', 'الاكوادور'],
  ['ve', 'فنزويلا', 'venezuela'],
  ['rw', 'رواندا', 'rwanda'],
  ['bi', 'بوروندي', 'burundi'],
  ['tz', 'تنزانيا', 'tanzania'],
  ['ug', 'أوغندا', 'uganda', 'اوغندا'],
  ['cd', 'الكونغو', 'dr congo', 'congo', 'democratic republic of the congo', 'drc', 'كونغو'],
  ['mw', 'مالاوي', 'malawi'],
  ['zm', 'زامبيا', 'zambia'],
  ['zw', 'زيمبابوي', 'zimbabwe'],
  ['cm', 'الكاميرون', 'cameroon'],
  ['ci', 'ساحل العاج', "cote d'ivoire", 'ivory coast', 'côte d’ivoire'],
  ['mg', 'مدغشقر', 'madagascar'],
  ['in', 'الهند', 'india', 'indian', 'هند', 'karnataka', 'chikmagalur'],
  ['id', 'إندونيسيا', 'indonesia', 'اندونيسيا', 'sumatra', 'سومطرة', 'java', 'جاوة', 'sulawesi', 'bali', 'aceh', 'flores'],
  ['pg', 'بابوا غينيا الجديدة', 'papua new guinea', 'png', 'بابوا'],
  ['tl', 'تيمور الشرقية', 'timor-leste', 'east timor', 'timor'],
  ['vn', 'فيتنام', 'vietnam', 'viet nam'],
  ['cn', 'الصين', 'china', 'yunnan', 'يونان'],
  ['th', 'تايلاند', 'thailand'],
  ['mm', 'ميانمار', 'myanmar', 'burma'],
  ['la', 'لاوس', 'laos'],
  ['ph', 'الفلبين', 'philippines'],
  ['tw', 'تايوان', 'taiwan'],
  ['np', 'نيبال', 'nepal'],
  ['jm', 'جامايكا', 'jamaica', 'blue mountain', 'بلو ماونتن'],
  ['do', 'الدومينيكان', 'dominican republic', 'dominicana'],
  ['ht', 'هايتي', 'haiti'],
  ['cu', 'كوبا', 'cuba'],
  ['pr', 'بورتوريكو', 'puerto rico'],
  ['us', 'الولايات المتحدة', 'usa', 'united states', 'hawaii', 'هاواي', 'kona', 'كونا'],
  ['au', 'أستراليا', 'australia', 'استراليا'],
];

/** Arabic + Latin normalisation so «إثيوبيا», «اثيوبيا», «ETHIOPIA» all meet. */
export function norm(s: string): string {
  return s.toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')       // Latin accents
    .replace(/[ً-ٰٟـ]/g, '')             // Arabic diacritics + tatweel
    .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ء/g, '')
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[گ]/g, 'ك').replace(/[چ]/g, 'ج').replace(/[پ]/g, 'ب').replace(/[ڤ]/g, 'ف')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const INDEX: { key: string; o: Origin }[] = LIST.flatMap(([code, ar, ...aliases]) =>
  [ar, ...aliases].map(a => ({ key: norm(a), o: { code, ar } })))
  .sort((a, b) => b.key.length - a.key.length); // longest first: «costa rica» before «rica»

const hit = (text: string): Origin | null => {
  const t = ` ${norm(text)} `;
  if (!t.trim()) return null;
  for (const { key, o } of INDEX) if (t.includes(` ${key} `) || t.includes(` ال${key} `)) return o;
  return null;
};

/** Country field first (whole value, then its first part), then region / name / farm as a fallback. */
export function originOf(c: { country?: string | null; region?: string | null; name?: string | null; farm?: string | null }): Origin | null {
  if (c.country?.trim()) {
    const first = c.country.split(/[،,\-–—/|(]/)[0];
    const o = hit(c.country) ?? hit(first);
    if (o) return o;
  }
  return hit(c.region ?? '') ?? hit(c.name ?? '') ?? hit(c.farm ?? '');
}

/** Every known spelling of this origin (Arabic + English + regions) — lets search match across languages. */
export function originAliases(code: string): string[] {
  const row = LIST.find(r => r[0] === code);
  return row ? row.slice(1) as string[] : [];
}
