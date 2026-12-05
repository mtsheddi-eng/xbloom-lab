// Maps server/RPC errors to short Arabic messages. Never shows tokens or internals.
const MAP: Record<string, string> = {
  invite_invalid: 'رابط الدعوة غير صحيح.',
  invite_used: 'تم استخدام رابط الدعوة من قبل.',
  invite_expired: 'انتهت صلاحية رابط الدعوة. اطلب رابطًا جديدًا.',
  invite_revoked: 'تم إلغاء رابط الدعوة.',
  household_full: 'المنزل مكتمل (عضوان).',
  already_in_household: 'حسابك منضم لمنزل بالفعل.',
  not_owner: 'هذا الإجراء لصاحب الوصفة أو منشئ المنزل فقط.',
  no_household: 'أنشئ منزلًا أو انضم لمنزل أولًا.',
  conflict: 'تم تعديل هذه البيانات من الطرف الآخر.',
  no_change: 'لا يوجد تغيير لحفظه.',
  not_found: 'العنصر غير موجود أو لا تملك صلاحية عليه.',
  session_cancelled: 'هذا التحضير ملغى.',
  already_brewed: 'تم تأكيد هذا التحضير بالفعل.',
  negative_stock: 'لا يمكن أن يكون المخزون سالبًا.',
  not_authenticated: 'انتهت الجلسة. سجّل الدخول مرة أخرى.',
};

export function arError(e: unknown): string {
  const raw = (e as { message?: string })?.message ?? String(e ?? '');
  const key = raw.split(':')[0].trim();
  if (MAP[key]) return MAP[key];
  if (key === 'duplicate_link') return 'هذا الرابط محفوظ مسبقًا في المكتبة.';
  if (key === 'duplicate_params') return 'وصفة بنفس الإعدادات محفوظة مسبقًا.';
  if (/Failed to fetch|NetworkError|network/i.test(raw)) return 'لا يوجد اتصال. لم يتم الحفظ.';
  if (/JWT|expired/i.test(raw)) return MAP.not_authenticated;
  if (/rate limit/i.test(raw)) return 'محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.';
  if (/Token has expired or is invalid|otp/i.test(raw)) return 'الرمز غير صحيح أو انتهت صلاحيته.';
  if (/already registered|already been registered|user_already_exists/i.test(raw)) return 'هذا البريد مسجل من قبل. اضغط «عندي حساب — دخول».';
  if (/Password should be|weak_password/i.test(raw)) return 'كلمة المرور ضعيفة. استخدم 8 أحرف أو أكثر.';
  if (/Invalid login credentials/i.test(raw)) return 'البريد أو كلمة المرور غير صحيحة.';
  if (/Email not confirmed/i.test(raw)) return 'البريد لم يتم تأكيده بعد.';
  if (/row-level security|permission denied/i.test(raw)) return 'لا تملك صلاحية لهذا الإجراء.';
  return 'تعذر تنفيذ العملية. حاول مرة أخرى.';
}

export const duplicateId = (e: unknown): string | null => {
  const m = ((e as { message?: string })?.message ?? '').match(/^duplicate_(?:link|params):([0-9a-f-]{36})/);
  return m ? m[1] : null;
};
