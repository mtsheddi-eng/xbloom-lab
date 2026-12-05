import { describe, expect, it } from 'vitest';
import { coffeeTemplate, looksLikeCoffee, parseCoffee } from './coffeeParse';

describe('coffee paste (no AI)', () => {
  it('reads the Arabic template filled by an assistant, skipping unknowns', () => {
    const r = parseCoffee(`المحصول: شلشلي ضحى
المحمصة: محمصة تجريبية
البلد: إثيوبيا
المنطقة: غوجي
المزرعة: غير مذكور
السلالة: هيرلوم
المعالجة: مغسولة
درجة التحميص: فاتح
الارتفاع: 2100-2300 م
الإيحاءات: ياسمين، خوخ، عسل
تاريخ التحميص: ٢٠٢٦-١١-٢٨
وزن العبوة: 250 غ
الرابط: غير مذكور`);
    expect(r.fields).toEqual({ name: 'شلشلي ضحى', roaster: 'محمصة تجريبية', country: 'إثيوبيا', region: 'غوجي', variety: 'هيرلوم',
      process: 'مغسولة', roast_level: 'فاتح', altitude: '2100-2300 م', flavor_notes: ['ياسمين', 'خوخ', 'عسل'], roast_date: '2026-11-28', bag_weight_g: 250 });
    expect(r.fields.farm).toBeUndefined();
  });
  it('reads English markdown and JSON', () => {
    expect(parseCoffee('**Coffee:** Huila\n- Roaster: X\n- Weight: 0.5kg\n- Roast date: 05/11/2026').fields)
      .toEqual({ name: 'Huila', roaster: 'X', bag_weight_g: 500, roast_date: '2026-11-05' });
    expect(parseCoffee('{"name":"A","process":"Natural","notes":["berry","cocoa"]}').fields)
      .toEqual({ name: 'A', process: 'Natural', flavor_notes: ['berry', 'cocoa'] });
  });
  it('an unfilled template yields nothing and vague dates are not guessed', () => {
    expect(parseCoffee(coffeeTemplate()).ok).toBe(false);
    expect(parseCoffee('تاريخ التحميص: الأسبوع الماضي').fields.roast_date).toBeUndefined();
  });
  it('tells coffee data from a recipe', () => {
    expect(looksLikeCoffee('المحصول: س\nالمحمصة: ص')).toBe(true);
    expect(looksLikeCoffee('البن: 18 غ\nماء التحضير: 288 مل\nالمحصول: س\nالمحمصة: ص')).toBe(false);
  });
});
