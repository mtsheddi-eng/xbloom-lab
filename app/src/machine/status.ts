// What the machine's state byte MEANS for the app. Pure. Only states documented by the original library are named; anything else is shown as
// «حالة غير معروفة» with its hex and is never acted on. Nothing here sends a command.
export type Group = 'unknown' | 'ready' | 'armed' | 'busy' | 'finished' | 'blocked';
export interface DeviceStatus { group: Group; ar: string; hint?: string; canLoad: boolean; state: number | null }

export function classifyState(state: number | null): DeviceStatus {
  if (state == null) return { group: 'unknown', ar: 'بانتظار الجهاز…', canLoad: false, state };
  switch (state) {
    case 0x01: return { group: 'ready', ar: 'جاهز', canLoad: true, state };
    case 0x1f: return { group: 'armed', ar: 'استلم الوصفة', canLoad: true, state };
    case 0x1d: case 0x1e: case 0x20: case 0x22: case 0x10: case 0x23: case 0x3b:
      return { group: 'busy', ar: state === 0x1e ? 'ينتظر التأكيد' : state === 0x1d ? 'يستقبل الوصفة' : state === 0x22 ? 'يطحن' : 'يحضّر', hint: 'الجهاز شغّال، انتظر لين يخلص.', canLoad: false, state };
    case 0x43: case 0x25:
      return { group: 'busy', ar: 'يحفظ مقابض A/B/C', hint: 'تطبيق xBloom يحفظ على الجهاز. انتظر لين يخلص.', canLoad: false, state };
    case 0x24:
      return { group: 'finished', ar: 'اكتمل التحضير', hint: 'ارفع الكوب، وتقدر تبدأ تحضير جديد.', canLoad: true, state };
    case 0x41:
      return { group: 'finished', ar: 'اكتمل التحضير', canLoad: true, state,
        hint: 'ارفع الكوب، وتقدر تبدأ تحضير جديد.' };
    case 0x0c: return { group: 'blocked', ar: 'خلص الماء', hint: 'خلص الماء. عبّ الخزان وجرّب مرة ثانية.', canLoad: false, state };
    case 0x0f: return { group: 'blocked', ar: 'ينتظر البن', hint: 'الجهاز ينتظر البن. حطّه وجرّب مرة ثانية.', canLoad: false, state };
    default:
      return { group: 'unknown', ar: 'مشغول', canLoad: false, state,
        hint: 'الجهاز مشغول بشي ثاني. انتظر لين يخلص وجرّب.' };
  }
}

/** why a recipe cannot be sent right now (null = it can be attempted). From «finished» a load is attempted: it only arms, and counts only if the machine answers «armed». */
export function sendBlock(state: number | null): string | null {
  const c = classifyState(state);
  if (c.canLoad) return null;
  if (state == null) return 'لحظة، الجهاز ما رد. جرّب بعد ثواني.';
  return c.hint ?? `الجهاز مو جاهز: ${c.ar}.`;
}
