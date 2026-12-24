// RecipeParams (our recipe) → what the machine is sent, and whether it can be sent over Bluetooth at all.
// Nothing is changed silently: anything the direct path cannot carry faithfully is reported, and then the official-app path stays.
import type { PourPattern, RecipeParams } from '../domain/recipe';
import type { MRecipe } from './protocol';

export interface DirectCheck { ok: boolean; blockers: string[]; notes: string[]; recipe?: MRecipe }

const PAT: Record<PourPattern, 'center' | 'ring' | 'spiral'> = { centered: 'center', circular: 'ring', spiral: 'spiral' };

export function toMachine(P: RecipeParams): DirectCheck {
  const blockers: string[] = [], notes: string[] = [];
  if (!Number.isInteger(P.doseG)) blockers.push('خلّ البن رقم بدون كسور (مثل 15)');
  // The 80-step grinder is a hardware fact; our API range (40–120) is wider, and what a byte above 80 would do is unproven
  if (!(P.grindSize >= 1 && P.grindSize <= 80)) blockers.push(P.grindSize > 80 ? `الطحنة ${P.grindSize} أكبر من 80` : `الطحنة ${P.grindSize} أقل من 1`);
  if (P.pours.length < 2) blockers.push('تحتاج صبتين على الأقل');
  if (P.pours.length > 9) blockers.push('أكثر من 9 صبات');
  P.pours.forEach((p, i) => {
    if (p.vibrateBefore || p.vibrateAfter) {
      if (p.pattern === 'spiral') { notes.push(`الصبة ${i + 1}: الاهتزاز يُرسل كتحريك للصبة (قد يختلف توقيته عن تطبيق xBloom)`); }
      else blockers.push(`الصبة ${i + 1}: الاهتزاز يحتاج صب حلزوني`);
    }
    if (!(p.volumeMl >= 1)) blockers.push(`الصبة ${i + 1}: بدون ماء`);
  });
  const first = P.pours[0];
  if (first && P.grindRpm && first.pattern !== 'centered' && !(P.grindRpm >= 60 && P.grindRpm <= 120)) blockers.push('سرعة المطحنة لازم بين 60 و120');
  const recipe: MRecipe = {
    dose: P.doseG, grind: P.grindSize,
    pours: P.pours.map((p, i) => ({
      ml: Math.round(p.volumeMl), temp: Math.round(p.temperatureC), pattern: PAT[p.pattern] ?? 'spiral',
      agitation: p.pattern === 'spiral' && !!(p.vibrateBefore || p.vibrateAfter), pause: Math.round(p.pauseAfterS),
      rpm: i === 0 && p.pattern !== 'centered' ? Math.round(P.grindRpm) : 0, flow: p.flowMlS,
    })),
  };
  if (Math.ceil(recipe.pours.reduce((a, p) => a + p.ml, 0) / Math.max(1, P.doseG) * 10 - 1e-9) > 255) blockers.push('الماء كثير على كمية البن');
  return { ok: blockers.length === 0, blockers, notes, recipe: blockers.length ? undefined : recipe };
}
