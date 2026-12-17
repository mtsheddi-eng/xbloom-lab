// Client for the `xbloom` edge function. Credentials go straight to our server over HTTPS and are never stored here.
import { supabase } from './supabase';
import type { RecipeParams } from '../domain/recipe';
import type { Data } from './store';

export interface XConnection {
  id: string; household_id: string; scope: 'household' | 'personal'; owner_user_id: string | null;
  status: 'connected' | 'expired' | 'disconnected'; account_hint: string | null; connected_by: string | null; connected_at: string | null;
  last_checked_at: string | null; last_error: string | null; last_test: XTest | null;
}
export interface XRow { field: string; sent: unknown; stored: unknown; ok: boolean }
export interface XTest {
  at: string; ok: boolean; error?: string; tableId?: number; deleted?: boolean;
  steps: { list?: { ok: boolean; count: number }; create?: { ok: boolean; tableId?: number; reason?: string };
    readback?: { ok: boolean; allMatch: boolean; rows: XRow[] }; share?: { ok: boolean; url: string; official: boolean } };
}
export interface XMapping { id: string; recipe_version_id: string; connection_id: string; external_recipe_id: string; share_url: string | null; verified: boolean; share_verified: boolean; diffs: XRow[] | null; created_at: string; updated_at: string }
export interface XJob { id: string; recipe_version_id: string; connection_id: string | null; status: string; error: string | null; share_url: string | null; updated_at: string }
export type SyncStatus = 'synced_verified' | 'synced_unverified' | 'unknown' | 'sending';
export interface SyncResult { status: SyncStatus; share_url?: string; share_verified?: boolean; diffs?: XRow[]; reused?: boolean; original?: boolean }
export interface ImportResult { title: string; params: RecipeParams; warnings: string[]; raw?: Record<string, unknown> }
export { importIce, importMissing, importParams } from '../domain/xbloomImport';

export class XbError extends Error { constructor(public code: string) { super(code); } }

const RETRY_ACTIONS = new Set(['status', 'sync', 'import']); // safe to repeat: a request that never reached the server did nothing, and these are idempotent
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function xb<T>(body: Record<string, unknown>): Promise<T> {
  const tries = RETRY_ACTIONS.has(String(body.action)) ? 3 : 1;
  for (let i = 1; ; i++) {
    if (!navigator.onLine) throw new XbError('offline');
    const { data, error } = await supabase.functions.invoke('xbloom', { body });
    if (!error) {
      if (!data?.ok) throw new XbError(data?.code ?? 'server_error');
      return data as T;
    }
    // the request never got an answer from the server (phone/network side): try again before giving up
    if ((error as Error).name === 'FunctionsFetchError') {
      if (i < tries) { await sleep(700 * i); continue; }
      throw new XbError('network_failed');
    }
    let code = 'server_error';
    try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; if (j?.code) code = j.code; } catch { /* keep default */ }
    // the function answered but could not be reached or run (gateway-level), or xBloom itself is down
    if ((error as Error).name === 'FunctionsRelayError') code = 'service_unavailable';
    throw new XbError(code);
  }
}

const MSG: Record<string, string> = {
  offline: 'لا يوجد اتصال بالإنترنت.',
  not_authenticated: 'انتهت جلستك في التطبيق. سجّل الدخول مرة ثانية.',
  no_household: 'انضم لمنزل أولًا.',
  not_allowed: 'ربط حساب المنزل لمنشئ المنزل. تقدر تربط حسابك الخاص.',
  bad_credentials_input: 'اكتب بريد وكلمة مرور xBloom بشكل صحيح.',
  xbloom_login_failed: 'xBloom رفض الدخول. تأكد من البريد وكلمة المرور (نفس اللي في تطبيق xBloom).',
  xbloom_verify_failed: 'دخلنا لكن ما قدرنا نقرأ وصفاتك. حاول مرة ثانية.',
  xbloom_unreachable: 'خوادم xBloom ما ردّت الآن. ما تم أي إرسال — حاول بعد قليل.',
  network_failed: 'انقطع الاتصال من جوالك قبل ما يوصل الطلب للخادم. ما تم أي إرسال. جرّب الواي فاي أو أعد المحاولة.',
  service_unavailable: 'خدمة التطبيق ما ردّت الآن. ما تم أي إرسال — حاول بعد قليل.',
  server_error: 'صار خطأ في الخادم — حاول مرة ثانية.',
  xbloom_session_expired: 'انتهت جلسة xBloom. أعد ربط الحساب من الإعدادات.',
  xbloom_rejected: 'xBloom رفض الوصفة. ما تم إنشاؤها.',
  xbloom_list_failed: 'تعذر قراءة وصفاتك من xBloom.',
  not_connected: 'حساب xBloom غير مربوط.',
  not_found: 'الوصفة غير موجودة.',
  not_xbloom_link: 'هذا مو رابط وصفة من xBloom.',
  xbloom_recipe_not_found: 'ما لقينا الوصفة في xBloom — يمكن الرابط قديم أو انحذفت.',
  nothing_to_delete: 'ما فيه وصفة اختبار نحذفها.',
  server_not_configured: 'الخادم غير مهيأ. راجع الإعدادات.',
  not_a_scale: 'الكمية المعدّلة ما تطابق الوصفة. ارجع للأصل وجرّب مرة ثانية.',
};
export const xbMessage = (e: unknown) => {
  const code = e instanceof XbError ? e.code : (e as Error)?.message ?? '';
  if (code.startsWith('invalid_recipe')) return 'في الوصفة قيم خارج حدود الجهاز. عدّلها قبل الإرسال.';
  return MSG[code] ?? 'تعذر تنفيذ العملية.';
};

export const FIELD_AR: Record<string, string> = {
  name: 'الاسم', doseG: 'البن', ratio: 'النسبة', 'brewWaterMl (dose×ratio)': 'ماء التحضير', grindSize: 'الطحنة', grindRpm: 'سرعة المطحنة', 'pours.count': 'عدد الصبات', readback: 'القراءة بعد الإرسال',
};
export const fieldAr = (f: string) => {
  const m = f.match(/^pours\.(\d+)\.(\w+)$/);
  if (m) return `الصبة ${m[1]}: ${({ volumeMl: 'الكمية', temperatureC: 'الحرارة', flowMlS: 'التدفق', pattern: 'النمط', pauseAfterS: 'الانتظار', vibrate: 'الرج' } as Record<string, string>)[m[2]] ?? m[2]}`;
  return FIELD_AR[f] ?? f;
};
export const WARN_AR = (w: string) => {
  if (w === 'vibration_not_supported') return 'الوصفة الأصلية فيها اهتزاز قبل/بعد الصبة — ما نحفظه حاليًا.';
  if (w === 'iced_detected:name') return 'وصفة باردة (من اسمها في xBloom).';
  if (w === 'iced_detected:ratio') return 'وصفة باردة على الأغلب: ماؤها الحار قليل على كمية البن.';
  if (w.startsWith('ice_suggested:')) return '';   // never used: the ice comes from the source, or you choose it
  if (w === 'ice_from:name') return 'كمية الثلج من اسم الوصفة.';
  if (w === 'ice_from:description') return 'كمية الثلج من وصف الوصفة.';
  if (w === 'ice_unknown') return 'الوصفة ما تذكر كمية الثلج — حددها تحت.';
  if (w.startsWith('missing:')) return 'بعض القيم ما وصلت من xBloom — أكملها تحت قبل الحفظ.';
  if (w.startsWith('bypass:')) return `الوصفة الأصلية تضيف ماء جانبي (${w.slice(7)}) — أضفه بنفسك بعد التحضير.`;
  if (w.startsWith('ratio_vs_pours:')) { const [, a, b] = w.split(':'); return `النسبة في xBloom تعطي \u200E${a} ml لكن مجموع الصبات \u200E${b} ml — اعتمدنا مجموع الصبات.`; }
  if (w.startsWith('cup_type:')) return 'الوصفة لنوع قمع مختلف عن Omni Dripper — راجعها قبل الاستخدام.';
  return w;
};

/** Which connection does the current user send through? Personal (if connected) beats household. */
export function activeConnection(d: Pick<Data, 'xbloomConnections'>, uid: string | null): XConnection | undefined {
  const personal = d.xbloomConnections.find(c => c.scope === 'personal' && c.owner_user_id === uid);
  if (personal?.status === 'connected') return personal;
  return d.xbloomConnections.find(c => c.scope === 'household') ?? personal;
}
export function mappingFor(d: Pick<Data, 'xbloomMappings'>, versionId: string | undefined, connId: string | undefined) {
  return versionId && connId ? d.xbloomMappings.find(m => m.recipe_version_id === versionId && m.connection_id === connId) : undefined;
}
