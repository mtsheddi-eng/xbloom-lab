import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { arError } from '../lib/errors';
import type { Profile } from '../lib/supabase';
import * as I from './icons';
import { AvatarArt, isAvatarKey, type AvatarKey } from './avatars';
import { useStore } from '../lib/store';

// ───────── router (hash based: works in an installed iOS PWA without server rewrites) ─────────
export function useRoute(): [string[], (path: string) => void] {
  const parse = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/').map(decodeURIComponent);
  const [r, setR] = useState(parse);
  useEffect(() => { const f = () => { setR(parse()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return [r, (p: string) => { location.hash = '/' + p; }];
}
export const go = (p: string) => { location.hash = '/' + p; };
export const back = (fallback: string) => { if (history.length > 1) history.back(); else go(fallback); };

// ───────── toast ─────────
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; kind: 'ok' | 'err'; id: number } | null>(null);
  const show = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => setT({ msg, kind, id: Date.now() }), []);
  useEffect(() => { if (!t) return; const h = setTimeout(() => setT(null), t.kind === 'err' ? 5000 : 2600); return () => clearTimeout(h); }, [t]);
  return <ToastCtx.Provider value={show}>{children}{t && <div className={`toast ${t.kind === 'err' ? 'err' : ''}`} role="status" aria-live="polite" onClick={() => setT(null)}>{t.kind === 'err' ? <I.Alert size={18} /> : <I.Check size={18} />}<span>{t.msg}</span></div>}</ToastCtx.Provider>;
}

// ───────── building blocks ─────────
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', k); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="sheet-head">
          <div className="grab" />
          <div className="row between"><h2 className="ellipsis">{title}</h2><button className="icon-btn" aria-label="إغلاق" onClick={onClose}><I.Close /></button></div>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Initials (first letters of up to two words). Same neutral style for both people. */
export const initials = (name?: string | null) => {
  const w = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return '؟';
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0][0]).toUpperCase();
};
/** A person's drawn avatar: the one they picked, else the owner gets the hot cup and the partner the iced glass. */
export function avatarKeyOf(p: Profile | null | undefined, role?: string): AvatarKey {
  return isAvatarKey(p?.avatar) ? p!.avatar as AvatarKey : role === 'owner' ? 'hot' : 'iced';
}
export function Avatar({ p, lg }: { p?: Profile | null; lg?: boolean }) {
  const d = useStore();
  const role = d.members.find(m => m.user_id === p?.id)?.role;
  return <span className={`avatar ${lg ? 'lg' : ''}`} aria-hidden title={p?.display_name}><AvatarArt k={avatarKeyOf(p, role)} size={lg ? 42 : 24} /></span>;
}
export function Who({ p, prefix }: { p?: Profile | null; prefix?: string }) {
  return <span className="who"><Avatar p={p} /><span className="ellipsis">{prefix}{p?.display_name || '—'}</span></span>;
}

export function Seg<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label?: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Field({ label, children, src }: { label: string; children: ReactNode; src?: string }) {
  return <label className="field"><span>{label}{src && <em className="src">({src})</em>}</span>{children}</label>;
}

export function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><div className="art">{icon}</div><b>{title}</b>{text && <p>{text}</p>}{children}</div>;
}

export function Busy({ on, children }: { on: boolean; children: ReactNode }) {
  return <>{on ? <span className="spinner" aria-label="جارٍ التنفيذ" /> : children}</>;
}

/** Run an async action with busy state + error toast. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string, errMap?: (e: unknown) => string): Promise<T | undefined> => {
    if (!navigator.onLine) { toast('لا يوجد اتصال. لم يتم الحفظ.', 'err'); return undefined; }
    setBusy(true);
    try { const r = await fn(); if (okMsg && r !== false) toast(okMsg); return r; } // fn returns false = nothing was done (no success toast)
    catch (e) { toast((errMap ?? arError)(e), 'err'); return undefined; }
    finally { setBusy(false); }
  }, [toast]);
  return { busy, run };
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}
export async function shareOrCopy(data: { title: string; text?: string; url?: string }): Promise<'shared' | 'copied' | 'failed'> {
  if (navigator.share) { try { await navigator.share(data); return 'shared'; } catch (e) { if ((e as Error).name === 'AbortError') return 'failed'; } }
  return (await copyText([data.text, data.url].filter(Boolean).join('\n'))) ? 'copied' : 'failed';
}
