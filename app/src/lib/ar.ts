/** Arabic count + noun: 1 → «وصفة واحدة», 2 → «وصفتان», 3–10 → «3 وصفات», 11+ → «11 وصفة». */
export type ArForms = { one: string; two: string; few: string; many: string; zero?: string };
export function arCount(n: number, f: ArForms): string {
  if (n === 0 && f.zero) return f.zero;
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  const m = n % 100;
  return `${n} ${m >= 3 && m <= 10 ? f.few : f.many}`;
}
export const RECIPES: ArForms = { one: 'وصفة وحدة', two: 'وصفتين', few: 'وصفات', many: 'وصفة', zero: 'لا وصفات' };
export const TRIALS: ArForms = { one: 'تجربة وحدة', two: 'تجربتين', few: 'تجارب', many: 'تجربة', zero: 'ولا تجربة' };
export const RATINGS: ArForms = { one: 'تقييم واحد', two: 'تقييمين', few: 'تقييمات', many: 'تقييم' };
export const FACTS: ArForms = { one: 'معلومة وحدة', two: 'معلومتين', few: 'معلومات', many: 'معلومة' };
export const POURS: ArForms = { one: 'صبة وحدة', two: 'صبتين', few: 'صبات', many: 'صبة' };

/** «حار»/«بارد» with one kashida (tatweel) so the words look long and balanced wherever they are shown */
export const HOT_W = 'حـار';
export const ICED_W = 'بـارد';

/** Process shown in Arabic only: «مجففة (Natural)» → «مجففة» (display only; the stored text is untouched) */
export const processAr = (s?: string | null) => (s ?? '').replace(/\s*\(\s*[A-Za-z][A-Za-z .\/-]*\)/g, '').trim();
