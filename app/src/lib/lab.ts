// Client for the optional `lab` edge function (smart lab). The AI key lives only on the server.
import { useEffect, useState } from 'react';
import { groupId } from './group';
import { supabase } from './supabase';

export class LabError extends Error { constructor(public code: string) { super(code); } }

export async function lab<T>(body: Record<string, unknown>): Promise<T> {
  if (!navigator.onLine) throw new LabError('offline');
  const { data, error } = await supabase.functions.invoke('lab', { body: { household_id: groupId() ?? undefined, ...body } });
  if (error) {
    let code = 'ai_unreachable';
    try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; if (j?.code) code = j.code; } catch { /* keep default */ }
    throw new LabError(code);
  }
  if (!data?.ok) throw new LabError(data?.code ?? 'server_error');
  return data as T;
}

const MSG: Record<string, string> = {
  offline: 'ما فيه إنترنت.',
  ai_not_configured: 'القراءة التلقائية مو مفعّلة.',
  ai_key_invalid: 'القراءة التلقائية واقفة الحين. اكتب البيانات بنفسك أو كلّم أبو تركي.',
  ai_no_credit: 'القراءة التلقائية واقفة الحين. اكتب البيانات بنفسك.',
  ai_busy: 'الخدمة مشغولة، جرّب بعد شوي.',
  ai_bad_output: 'ما قدرنا نقرأها هالمرة. جرّب مرة ثانية.',
  ai_model_unavailable: 'القراءة التلقائية مو متاحة الحين. جرّب بعدين.',
  ai_daily_limit: 'خلصت قراءات اليوم. جرّب بكرة أو اكتب البيانات بنفسك.',
  no_image: 'أضف صورة الكيس أول.',
  bad_image: 'الصورة ما تنفتح. جرّب صورة ثانية.',
};
export const labMessage = (e: unknown) => MSG[(e as LabError)?.code] ?? 'ما قدرنا نقرأ الكيس. جرّب بعد شوي.';

let enabled: boolean | null = null;
let pending: Promise<boolean> | null = null;
const subs = new Set<(v: boolean) => void>();
export function refreshLabStatus(): Promise<boolean> {
  if (!pending) pending = lab<{ enabled: boolean }>({ action: 'status' }).then(r => !!r.enabled).catch(() => enabled ?? false)
    .then(v => { enabled = v; subs.forEach(f => f(v)); return v; }).finally(() => { pending = null; });
  return pending;
}
/** Whether the smart lab is switched on (server has a key). Checked once per app session. */
export function useLabEnabled(): boolean {
  const [v, setV] = useState<boolean>(enabled ?? false);
  useEffect(() => { subs.add(setV); if (enabled === null) void refreshLabStatus(); else setV(enabled); return () => { subs.delete(setV); }; }, []);
  return v;
}

/** Shrink a photo for reading (smaller upload, faster, cheaper) and return base64 JPEG. */
export async function toBase64Jpeg(file: Blob, max = 1280): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d')!; ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.8);
  return url.slice(url.indexOf(',') + 1);
}
