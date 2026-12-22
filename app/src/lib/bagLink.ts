// Client of the `bagphoto` function: the official photos behind a product link.
import { supabase } from './supabase';

async function call(body: Record<string, unknown>) {
  if (!navigator.onLine) throw new Error('offline');
  const { data, error } = await supabase.functions.invoke('bagphoto', { body });
  if (error) { let code = 'server_error'; try { const j = await (error as { context?: Response }).context?.json(); if (j?.code) code = j.code; } catch { /* keep default */ } throw new Error(code); }
  return data;
}
/** `page` = the shop's own address after any redirects (a search-ad link must not be what we keep) */
export const findPhotos = async (url: string): Promise<{ images: string[]; page: string }> => { const r = await call({ action: 'find', url }) as { images: string[]; page?: string }; return { images: r.images, page: r.page ?? url }; };
export const getPhoto = async (url: string): Promise<Blob> => { const d = await call({ action: 'get', url }); return d instanceof Blob ? d : new Blob([d as ArrayBuffer]); };

const MSG: Record<string, string> = {
  offline: 'ما فيه اتصال بالإنترنت.', bad_url: 'الرابط غير صحيح. انسخ رابط صفحة المحصول كامل.', not_found: 'الصفحة غير موجودة. تأكد من الرابط.',
  no_photo: 'ما لقيت صورة للمحصول في هذي الصفحة.', too_big: 'الصورة أكبر من المسموح.', site_refused: 'الموقع رفض الطلب. احفظ الصورة من المتصفح وأضفها من جوالك.', site_unreachable: 'الموقع ما رد. جرّب بعد شوي.',
};
export const linkMessage = (e: unknown) => MSG[(e as Error)?.message] ?? 'ما قدرت أجيب الصورة. جرّب بعد شوي.';
