// RecipeParams (our recipe) → what the machine is sent, and whether it can be sent over Bluetooth at all.
// Nothing is changed silently: anything the direct path cannot carry faithfully is reported, and then the official-app path stays.
import type { PourPattern, RecipeParams } from '../domain/recipe';
import type { MRecipe } from './protocol';

export interface DirectCheck { ok: boolean; blockers: string[]; notes: string[]; recipe?: MRecipe }

const PAT: Record<PourPattern, 'center' | 'ring' | 'spiral'> = { centered: 'center', circular: 'ring', spiral: 'spiral' };

export function toMachine(P: RecipeParams): DirectCheck {
  const blockers: string[] = [], notes: string[] = [];
  if (!Number.isInteger(P.doseG)) blockers.push('البن بالجرام الصحيح فقط في الاتصال المباشر');
  // The 80-step grinder is a hardware fact; our API range (40–120) is wider, and what a byte above 80 would do is unproven
  if (!(P.grindSize >= 1 && P.grindSize <= 80)) blockers.push(`الطحنة ${P.grindSize} خارج 1–80 (مدى الطاحونة)`);
  if (P.pours.length < 2) blockers.push('تحتاج ترطيبًا وصبة على الأقل');
  if (P.pours.length > 9) blockers.push('أكثر من 9 صبات');
  P.pours.forEach((p, i) => {
    if (p.vibrateBefore || p.vibrateAfter) {
      if (p.pattern === 'spiral') { notes.push(`الصبة ${i + 1}: الاهتزاز يُرسل كتحريك للصبة (قد يختلف توقيته عن تطبيق xBloom)`); }
      else blockers.push(`الصبة ${i + 1}: الاهتزاز مع نمط غير حلزوني غير مدعوم مباشرة`);
    }
    if (!(p.volumeMl >= 1)) blockers.push(`الصبة ${i + 1}: بلا ماء`);
  });
  if (P.doseG > 18) notes.push('البن فوق 18 غ: حدّ مكتبة xBloom-ble، غير مثبت كحدّ للجهاز. إن لم يقبلها الجهاز سنخبرك.');
  const first = P.pours[0];
  if (first && P.grindRpm && first.pattern !== 'centered' && !(P.grindRpm >= 60 && P.grindRpm <= 120)) blockers.push('سرعة الدوران خارج 60–120');
  const recipe: MRecipe = {
    dose: P.doseG, grind: P.grindSize,
    pours: P.pours.map((p, i) => ({
      ml: Math.round(p.volumeMl), temp: Math.round(p.temperatureC), pattern: PAT[p.pattern] ?? 'spiral',
      agitation: p.pattern === 'spiral' && !!(p.vibrateBefore || p.vibrateAfter), pause: Math.round(p.pauseAfterS),
      rpm: i === 0 && p.pattern !== 'centered' ? Math.round(P.grindRpm) : 0, flow: p.flowMlS,
    })),
  };
  if (Math.round(recipe.pours.reduce((a, p) => a + p.ml, 0) / Math.max(1, P.doseG) * 10) > 255) blockers.push('نسبة الماء إلى البن أكبر من حد الجهاز');
  return { ok: blockers.length === 0, blockers, notes, recipe: blockers.length ? undefined : recipe };
}
