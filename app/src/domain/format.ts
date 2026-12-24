import { compute, PATTERN_AR, type RecipeParams } from './recipe';
import { cupRatio } from './brew';

/** Human-readable recipe in the standard Arabic text template (parseable back by parseRecipe). */
export function recipeToText(p: RecipeParams, title?: string): string {
  const c = compute(p);
  const lines = [
    title ? `الوصفة: ${title}` : null,
    `النوع: ${p.mode === 'iced' ? 'بارد' : 'حار'}`,
    `البن: ${p.doseG} g`,
    p.mode === 'iced' ? `الماء الحار (الجهاز): ${p.brewWaterMl} ml` : `الماء: ${p.brewWaterMl} ml`,
    p.iceG ? `الثلج (في الكوب قبل ما تبدأ): ${p.iceG} g` : null,
    p.postBrewWaterMl ? `ماء بعد التقطير: ${p.postBrewWaterMl} ml` : null,
    `الطحنة: ${p.grindSize}`,
    `سرعة المطحنة: ${p.grindRpm}`,
    p.mode === 'iced' ? `قوة الكوب: 1:${cupRatio(p)} (ماء الجهاز 1:${c.ratio})` : `النسبة: 1:${c.ratio}`,
    'الصبات:',
    ...p.pours.map((x, i) => `${i + 1}) ${x.volumeMl} ml، ${x.temperatureC}°م، ${x.flowMlS.toFixed(1)} ml/s، ${PATTERN_AR[x.pattern]}، ${x.pauseAfterS ? `انتظار ${x.pauseAfterS} ث` : 'بدون انتظار'}`),
  ];
  return lines.filter(Boolean).join('\n');
}

export const recipeToJson = (p: RecipeParams, title?: string) => JSON.stringify({ title, ...p }, null, 2);
