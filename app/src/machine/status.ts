// What the machine's state byte MEANS for the app. Pure. Only states documented by the original library are named; anything else is shown as
// «حالة غير معروفة» with its hex and is never acted on. Nothing here sends a command.
export type Group = 'unknown' | 'ready' | 'armed' | 'busy' | 'finished' | 'blocked';
export interface DeviceStatus { group: Group; ar: string; hint?: string; canLoad: boolean; state: number | null }

const hex = (n: number) => '0x' + n.toString(16).padStart(2, '0');

export function classifyState(state: number | null): DeviceStatus {
  if (state == null) return { group: 'unknown', ar: 'بانتظار حالة الجهاز…', canLoad: false, state };
  switch (state) {
    case 0x01: return { group: 'ready', ar: 'جاهز', canLoad: true, state };
    case 0x1f: return { group: 'armed', ar: 'استلم وصفة (مُهيَّأ)', canLoad: true, state };
    case 0x1d: case 0x1e: case 0x22: case 0x10: case 0x23: case 0x3b:
      return { group: 'busy', ar: state === 0x1e ? 'ينتظر التأكيد' : state === 0x1d ? 'يستقبل الوصفة' : state === 0x22 ? 'يطحن / يبدأ' : 'يحضّر', hint: 'الجهاز يعمل الآن. انتظر حتى ينتهي.', canLoad: false, state };
    case 0x43: case 0x25:
      return { group: 'busy', ar: 'يحفظ مقابض A/B/C', hint: 'هذه عملية من التطبيق الرسمي. انتظر حتى تنتهي.', canLoad: false, state };
    case 0x24:
      return { group: 'finished', ar: 'اكتمل التحضير', hint: 'ارفع الكوب وانتظر لحظات ليعود الجهاز إلى «جاهز». يمكنك إرسال الوصفة الآن وسنرى إن قبلها الجهاز.', canLoad: true, state };
    case 0x41:
      return { group: 'finished', ar: 'اكتمل (0x41)', canLoad: true, state,
        hint: 'ارفع الكوب وانتظر. يمكنك إرسال الوصفة الآن وسنرى إن قبلها الجهاز دون فصل الكهرباء. لا نرسل أمر «فك» للحالة لأنه غير موثّق.' };
    case 0x0c: return { group: 'blocked', ar: 'لا ماء', hint: 'عبّئ خزان الماء.', canLoad: false, state };
    case 0x0f: return { group: 'blocked', ar: 'ينتظر البن', hint: 'ضع البن كما يطلب الجهاز.', canLoad: false, state };
    default:
      return { group: 'unknown', ar: `حالة غير معروفة (${hex(state)})`, canLoad: false, state,
        hint: 'قد تكون الفحص الذاتي (CHECK) أو ترطيب الفلتر أو غيرها. لا نرسل شيئًا للجهاز في حالة لا نعرفها. انتظر حتى تنتهي أو انسخ «تقرير الجهاز» من الإعدادات لنفحصها.' };
  }
}

/** why a recipe cannot be sent right now (null = it can be attempted). From «finished» a load is attempted: it only arms, and counts only if the machine answers «armed». */
export function sendBlock(state: number | null): string | null {
  const c = classifyState(state);
  if (c.canLoad) return null;
  if (state == null) return 'لا نعرف حالة الجهاز بعد. انتظر لحظات وحاول.';
  return `الجهاز ليس جاهزًا الآن: ${c.ar}. ${c.hint ?? ''}`.trim();
}
