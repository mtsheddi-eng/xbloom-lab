/** Arabic count + noun: 1 → «وصفة واحدة», 2 → «وصفتان», 3–10 → «3 وصفات», 11+ → «11 وصفة». */
export type ArForms = { one: string; two: string; few: string; many: string; zero?: string };
export function arCount(n: number, f: ArForms): string {
  if (n === 0 && f.zero) return f.zero;
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  const m = n % 100;
  return `${n} ${m >= 3 && m <= 10 ? f.few : f.many}`;
}
export const RECIPES: ArForms = { one: 'وصفة واحدة', two: 'وصفتان', few: 'وصفات', many: 'وصفة', zero: 'لا وصفات' };
export const POURS: ArForms = { one: 'صبة وحدة', two: 'صبتان', few: 'صبات', many: 'صبة' };

/** «حار»/«بارد» with one kashida (tatweel) so the words look long and balanced wherever they are shown */
export const HOT_W = 'حـار';
export const ICED_W = 'بـارد';
