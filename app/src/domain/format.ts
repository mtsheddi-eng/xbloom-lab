import { compute, PATTERN_AR, type RecipeParams } from './recipe';
import { cupRatio } from './brew';

/** Human-readable recipe in the standard Arabic text template (parseable back by parseRecipe). */
export function recipeToText(p: RecipeParams, title?: string): string {
  const c = compute(p);
  const lines = [
    title ? `الوصفة: ${title}` : null,
    `النوع: ${p.mode === 'iced' ? 'بارد' : 'حار'}`,
    `البن: ${p.doseG} غ`,
    p.mode === 'iced' ? `الماء الحار (الجهاز): ${p.brewWaterMl} مل` : `الماء: ${p.brewWaterMl} مل`,
    p.iceG ? `الثلج (في السيرفر قبل التشغيل): ${p.iceG} غ` : null,
    p.postBrewWaterMl ? `ماء بعد التقطير: ${p.postBrewWaterMl} مل` : null,
    `الطحنة: ${p.grindSize}`,
    `سرعة المطحنة: ${p.grindRpm}`,
    p.mode === 'iced' ? `قوة الكوب: 1:${cupRatio(p)} (ماء الجهاز 1:${c.ratio})` : `النسبة: 1:${c.ratio}`,
    'الصبات:',
    ...p.pours.map((x, i) => `${i + 1}) ${x.volumeMl} مل، ${x.temperatureC}°م، ${x.flowMlS.toFixed(1)} مل/ث، ${PATTERN_AR[x.pattern]}، ${x.pauseAfterS ? `انتظار ${x.pauseAfterS} ث` : 'بدون انتظار'}`),
  ];
  return lines.filter(Boolean).join('\n');
}

export const recipeToJson = (p: RecipeParams, title?: string) => JSON.stringify({ title, ...p }, null, 2);
