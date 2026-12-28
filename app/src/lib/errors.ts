// Maps server/RPC errors to short Arabic messages. Never shows tokens or internals.
const MAP: Record<string, string> = {
  invite_invalid: 'رابط الدعوة غير صحيح.',
  invite_used: 'رابط الدعوة مستخدم من قبل.',
  invite_expired: 'رابط الدعوة انتهى. اطلب رابط جديد.',
  invite_revoked: 'رابط الدعوة ملغي.',
  household_full: 'المجموعة مكتملة.',
  already_in_household: 'أنت في هالمجموعة من قبل.',
  not_owner: 'هذا لصاحب الوصفة أو اللي أنشأ المجموعة بس.',
  no_household: 'انضم لمجموعة أول.',
  conflict: 'البيانات تعدّلت قبلك. راجعها واحفظ مرة ثانية.',
  too_many_groups: 'وصلت الحد، 6 مجموعات.',
  owner_stays: 'فيه ناس في المجموعة. أنت اللي أنشأتها، فما تقدر تطلع قبلهم.',
  last_group: 'هذي مجموعتك الوحيدة.',
  signup_closed: 'الدخول بدعوة. اطلب رابط من صاحب المجموعة.',
  no_change: 'ما تغيّر شي.',
  not_found: 'ما لقيناه، يمكن انحذف.',
  session_cancelled: 'هالتجربة ملغية.',
  already_brewed: 'هالتجربة مسجّلة من قبل.',
  bad_code: 'البريد أو الرمز غير صحيح.',
  weak_new: 'كلمة المرور هذي سهلة أو مسرّبة. اختر أقوى.',
  not_allowed: 'هذا للي حضّر الكوب.',
  not_authenticated: 'انتهى دخولك. سجّل دخولك مرة ثانية.',
};

export function arError(e: unknown): string {
  const raw = (e as { message?: string })?.message ?? String(e ?? '');
  const key = raw.split(':')[0].trim();
  if (MAP[key]) return MAP[key];
  if (key === 'duplicate_link') return 'هذا الرابط محفوظ عندكم.';
  if (key === 'duplicate_params') return 'عندكم وصفة بنفس الإعدادات.';
  if (/Failed to fetch|NetworkError|network/i.test(raw)) return 'ما فيه إنترنت، وما انحفظ.';
  if (/JWT|expired/i.test(raw)) return MAP.not_authenticated;
  if (/rate limit/i.test(raw)) return 'محاولات كثيرة. جرّب بعد شوي.';
  if (/Token has expired or is invalid|otp/i.test(raw)) return 'الرمز غير صحيح أو انتهت صلاحيته.';
  if (/already registered|already been registered|user_already_exists/i.test(raw)) return 'هذا البريد مسجّل من قبل. اضغط «دخول».';
  if (/Password should be|weak_password/i.test(raw)) return 'كلمة المرور ضعيفة. خلّها 8 أحرف أو أكثر.';
  if (/Invalid login credentials/i.test(raw)) return 'البريد أو كلمة المرور غير صحيحة.';
  if (/Email not confirmed/i.test(raw)) return 'البريد ما تأكد بعد.';
  if (/row-level security|permission denied/i.test(raw)) return 'ما تقدر تسوي هذا من حسابك.';
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('xbl-err', { detail: e }));   // an error we have no words for: kept in the technical log
  return 'ما ضبطت. جرّب مرة ثانية.';
}

export const duplicateId = (e: unknown): string | null => {
  const m = ((e as { message?: string })?.message ?? '').match(/^duplicate_(?:link|params):([0-9a-f-]{36})/);
  return m ? m[1] : null;
};
