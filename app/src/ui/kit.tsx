import { STAR_WORD } from '../domain/taste';
import { HOT_W, ICED_W } from '../lib/ar';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { arError } from '../lib/errors';
import type { Profile } from '../lib/supabase';
import { leaving } from '../lib/swipeBack';
import * as I from './icons';
import { AvatarArt, isAvatarKey, type AvatarKey } from './avatars';
import { useStore } from '../lib/store';

// ───────── router (hash based: works in an installed iOS PWA without server rewrites) ─────────
export function useRoute(): [string[], (path: string) => void] {
  const parse = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/').map(decodeURIComponent);
  const [r, setR] = useState(parse);
  useEffect(() => { const f = () => { setR(parse()); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return [r, go];
}
/** `instead`: the new page takes the place of this one, so «رجوع» never returns to a page that is over (a finished cup, a deleted recipe, an open add sheet) */
export const go = (p: string, instead = false) => {
  if (location.hash === `#/${p}`) return;
  const n = deep();
  if (instead) location.replace(`${location.pathname}${location.search}#/${p}`); else { leaving(); location.hash = '/' + p; }
  history.replaceState({ n: instead ? n : n + 1 }, '');
};
/** how many of our own pages are behind this one (kept with the page, so a refresh does not lose it): «رجوع» never walks out of the app */
const deep = () => Number((history.state as { n?: number } | null)?.n ?? 0);
/** a page's own choices (tab, search, filter) stay with that visit: «رجوع» finds them as they were, a fresh visit starts clean */
export function usePageState<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => (history.state as { s?: Record<string, T> } | null)?.s?.[key] ?? init);
  const now = useRef(v), timer = useRef<ReturnType<typeof setTimeout>>();
  const set = useCallback((x: T | ((p: T) => T)) => {
    const n = now.current = typeof x === 'function' ? (x as (p: T) => T)(now.current) : x; setV(n);
    const keep = () => { try { const h = (history.state ?? {}) as { s?: object }; history.replaceState({ ...h, s: { ...h.s, [key]: n } }, ''); } catch { /* the browser limits how often: the next change keeps it */ } };
    clearTimeout(timer.current); if (typeof n === 'string') { const at = location.hash; timer.current = setTimeout(() => { if (location.hash === at) keep(); }, 200); } else keep();   // typing is kept once it pauses
  }, [key]);
  return [v, set];
}
export const back = (fallback: string) => { if (deep() > 0) history.back(); else go(fallback, true); };

// ───────── toast ─────────
export type ToastAction = { label: string; to: string };
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'err' | 'info', action?: ToastAction) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; kind: 'ok' | 'err' | 'info'; id: number; action?: ToastAction } | null>(null);
  const show = useCallback((msg: string, kind: 'ok' | 'err' | 'info' = 'ok', action?: ToastAction) => setT({ msg, kind, id: Date.now(), action }), []);
  useEffect(() => { if (!t) return; const h = setTimeout(() => setT(null), t.kind === 'err' ? 5000 : t.kind === 'info' ? 1500 : t.action ? 5000 : 2600); return () => clearTimeout(h); }, [t]);
  return <ToastCtx.Provider value={show}>{children}{t && <div className={`toast ${t.kind === 'err' ? 'err' : ''}`} role="status" aria-live="polite" onClick={() => setT(null)}>{t.kind === 'err' ? <I.Alert size={18} /> : t.kind === 'ok' ? <I.Check size={18} /> : null}<span className="grow">{t.msg}</span>{t.action && <button type="button" className="t-act" onClick={e => { e.stopPropagation(); go(t.action!.to); setT(null); }}>{t.action.label}</button>}</div>}</ToastCtx.Provider>;
}

// ───────── building blocks ─────────
/** Bottom sheet: slides up, slides down on close, and can be dragged down from its header. */
export function Sheet({ open, onClose: close, title, children, footer, dirty }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; footer?: ReactNode; dirty?: boolean }) {   // dirty: something was typed and not saved, so closing asks first
  const [leave, setLeave] = useState(false);
  const onClose = useCallback(() => { if (dirty) setLeave(true); else close(); }, [dirty, close]);
  useEffect(() => { if (!open || !dirty) setLeave(false); }, [open, dirty]);
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y0: number; dy: number; t0: number } | null>(null);
  useEffect(() => {
    if (open) { setMounted(true); setClosing(false); return; }
    if (!mounted) return;
    setClosing(true);
    const h = setTimeout(() => { setMounted(false); setClosing(false); }, 290);
    return () => clearTimeout(h);
  }, [open, mounted]);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', k); };
  }, [open, onClose]);
  if (!mounted) return null;
  const down = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button')) return; drag.current = { y0: e.clientY, dy: 0, t0: Date.now() }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, el = sheetRef.current; if (!d || !el) return;
    d.dy = Math.max(0, e.clientY - d.y0); el.style.transition = 'none'; el.style.transform = `translateY(${d.dy}px)`;
  };
  const up = () => {
    const d = drag.current, el = sheetRef.current; drag.current = null; if (!d || !el) return;
    const fast = d.dy / Math.max(1, Date.now() - d.t0) > 0.6;
    if (d.dy > 110 || (fast && d.dy > 30)) { if (dirty) { el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)'; el.style.transform = ''; } else el.style.setProperty('--dy', `${d.dy}px`), el.style.transform = ''; onClose(); }
    else { el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)'; el.style.transform = ''; }
  };
  return (
    <div className={`sheet-bg ${closing ? 'closing' : ''}`} onClick={onClose}>
      <div className="sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className="grab" />
          <div className="row between"><h2 className="ellipsis">{title}</h2><button className="icon-btn" aria-label="إغلاق" onClick={onClose}><I.Close /></button></div>
        </div>
        <div className="sheet-body">{children}</div>
        {leave ? <div className="sheet-foot sheet-ask" role="alertdialog" aria-label="تطلع بدون حفظ؟"><b>تطلع بدون حفظ؟</b><div className="row"><button type="button" className="btn grow" onClick={() => setLeave(false)}>كمّل التعديل</button><button type="button" className="btn danger grow" onClick={() => { setLeave(false); close(); }}>اطلع</button></div></div>
          : footer && <div className="sheet-foot">{footer}</div>}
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
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; w: number } | null>(null);
  const [anim, setAnim] = useState(false);
  const measure = useCallback(() => {
    const b = ref.current?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    setPos(b && b.offsetWidth ? { x: b.offsetLeft, w: b.offsetWidth } : null);
  }, []);
  useLayoutEffect(measure, [measure, value, options.length]);
  useEffect(() => {
    const r = requestAnimationFrame(() => setAnim(true));
    const el = ref.current; let ro: ResizeObserver | undefined;
    if (el && typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(measure); ro.observe(el); }
    return () => { cancelAnimationFrame(r); ro?.disconnect(); };
  }, [measure]);
  return <div className={`seg ${pos ? 'has-ind' : ''} ${anim ? 'anim' : ''}`} role="group" aria-label={label} ref={ref} style={pos ? { ['--ix' as string]: `${pos.x}px`, ['--iw' as string]: `${pos.w}px` } : undefined}>
    {pos && <i className="seg-ind" aria-hidden />}
    {options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
  </div>;
}

export function Field({ label, children, src }: { label: string; children: ReactNode; src?: string }) {
  return <label className="field"><span>{label}{src && <em className="src">({src})</em>}</span>{children}</label>;
}

export function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><div className="art">{icon}</div><b>{title}</b>{text && <p>{text}</p>}{children}</div>;
}

/** a page whose thing is gone (deleted, or an old link) */
export function Gone({ title, to }: { title: string; to: string }) {
  return <><div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back(to)}><I.Back /></button></div>
    <div className="gone"><Empty icon={<I.Search size={28} />} title={title} text={`يمكن ${title.includes('المحصول') ? 'انحذف' : 'انحذفت'}، أو الرابط قديم.`}><button className="btn" onClick={() => go(to, true)}>رجوع للقائمة</button></Empty></div></>;
}

export function Busy({ on, children }: { on: boolean; children: ReactNode }) {
  return <>{on ? <span className="spinner" aria-label="لحظة" /> : children}</>;
}

/** Run an async action with busy state + error toast. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, okMsg?: string, errMap?: (e: unknown) => string): Promise<T | undefined> => {
    if (!navigator.onLine) { toast('ما فيه إنترنت، وما انحفظ.', 'err'); return undefined; }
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

/** A whole number that glides to its new value instead of jumping. */
export function Tween({ v, fromZero = false }: { v: number; fromZero?: boolean }) {
  const start = fromZero ? 0 : v;
  const [shown, setShown] = useState(start);
  const cur = useRef(start);
  useEffect(() => {
    if (cur.current === v) return;
    const from = cur.current, t0 = performance.now(), dur = 520; let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      const val = k >= 1 ? v : Math.round(from + (v - from) * e);
      cur.current = val; setShown(val);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [v]);
  return <>{shown}</>;
}

/** «حار» in red / «بارد» in blue — wherever a recipe's mode is written */
export const ModeWord = ({ m, text }: { m: string; text?: string }) => <b className={`mw ${m === 'iced' ? 'c' : 'h'}`}>{text ?? (m === 'iced' ? ICED_W : HOT_W)}</b>;

/** حار / بارد: one switch for the whole app (home, new recipe, lab, own, settings). A tinted thumb slides under the chosen word, the other side stays quiet. */
export function ModeSwitch({ value, onChange, size = 'm', label = 'حار أو بارد' }: { value: 'hot' | 'iced'; onChange: (m: 'hot' | 'iced') => void; size?: 'm' | 'l'; label?: string }) {
  return <div className={`ms sz-${size} ${value === 'iced' ? 'is-c' : 'is-h'}`} role="radiogroup" aria-label={label}>
    <i className="ms-th" aria-hidden />
    <button type="button" role="radio" aria-checked={value === 'hot'} className={`h${value === 'hot' ? ' on' : ''}`} onClick={() => onChange('hot')}><I.Flame size={18} />{HOT_W}</button>
    <button type="button" role="radio" aria-checked={value === 'iced'} className={`c${value === 'iced' ? ' on' : ''}`} onClick={() => onChange('iced')}><I.Snow size={18} />{ICED_W}</button>
  </div>;
}

/** Verdict as three stars (great 3 · ok 2 · needs_work 1) — the one way ratings are drawn everywhere */
export function Stars({ n, size = 13 }: { n: number; size?: number }) {
  return <span className="mw-st" role="img" aria-label={`${n} من 5، ${STAR_WORD[n]}`}>{[0, 1, 2, 3, 4].map(i => <i key={i} className={i < n ? 'on' : ''}><I.Star size={size} filled={i < n} /></i>)}</span>;
}
/** a recipe's name as text, except the original: there the seal itself is the name (same colour and shape, at the size of the text around it) */
export function RName({ t }: { t: string }) {
  const m = t.match(/^(الأصلية(?: \d+)?)( · معدّلة)?$/);
  return m ? <><span className="rn-o"><I.Seal />{m[1]}</span>{m[2]}</> : <>{t}</>;
}
/** five stars to tap (home, journal, the tasting sheet) */
export function StarPick({ n = 0, size, className, onPick }: { n?: number; size: number; className: string; onPick: (n: number) => void }) {
  return <div className={`${className} s${n}`} role="radiogroup" aria-label="التقييم">{[1, 2, 3, 4, 5].map(i => <button key={i} type="button" role="radio" aria-checked={n === i} aria-label={`${i} من 5، ${STAR_WORD[i]}`} className={i <= n ? 'on' : ''} onClick={() => onPick(i)}><I.Star size={size} filled={i <= n} /></button>)}</div>;
}

// ───────── one way to edit anything (coffee, recipe, experiment) ─────────
// The pencil opens ONE sheet with everything editable and one save button; ••• holds the rest (copy, share, archive, delete). Same corner, same order, every page.
export function ItemBar({ onBack, onEdit, editLabel, onMore, children }: { onBack: () => void; onEdit?: () => void; editLabel?: string; onMore?: () => void; children?: ReactNode }) {
  return <div className="topbar ibar"><button className="icon-btn" aria-label="رجوع" onClick={onBack}><I.Back /></button><span className="grow" />
    {children}
    {onEdit && <button className="icon-btn" aria-label={editLabel ?? 'تعديل'} onClick={onEdit}><I.Pencil /></button>}
    {onMore && <button className="icon-btn" aria-label="خيارات أخرى" onClick={onMore}><I.More /></button>}</div>;
}
export interface MenuItem { icon: ReactNode; label: string; onClick: () => void; danger?: boolean; disabled?: boolean }
/** The ••• sheet: ordinary actions first, archive / delete in their own red group under them. */
export function MenuSheet({ open, onClose, items, note }: { open: boolean; onClose: () => void; items: (MenuItem | false | null | undefined)[]; note?: string }) {
  const all = items.filter(Boolean) as MenuItem[], group = (danger: boolean) => all.filter(x => !!x.danger === danger);
  return <Sheet open={open} onClose={onClose} title="خيارات">
    {[false, true].map(k => group(k).length > 0 && <div key={String(k)} className={`mnu${k ? ' red' : ''}`}>{group(k).map(x =>
      <button key={x.label} type="button" disabled={x.disabled} onClick={() => { onClose(); x.onClick(); }}>{x.icon}<span>{x.label}</span></button>)}</div>)}
    {note && <p className="small muted" style={{ margin: '10px 4px 0' }}>{note}</p>}
  </Sheet>;
}
export interface Ask { title: string; text?: string; yes: string }
/** The one confirmation for anything that removes: `if (!(await ask({…}))) return;` and `{askSheet}` somewhere in the page. */
export function useAsk(): [(q: Ask) => Promise<boolean>, ReactNode] {
  const [q, setQ] = useState<Ask | null>(null), [open, setOpen] = useState(false), done = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback((x: Ask) => new Promise<boolean>(res => { done.current?.(false); done.current = res; setQ(x); setOpen(true); }), []);
  const end = useCallback((v: boolean) => { setOpen(false); done.current?.(v); done.current = null; }, []);
  const no = useCallback(() => end(false), [end]);
  return [ask, <Sheet key="ask" open={open} onClose={no} title={q?.title} footer={<div className="row"><button className="btn ghost" onClick={no}>رجوع</button><button className="btn danger" onClick={() => end(true)}>{q?.yes}</button></div>}>
    {q?.text ? <p style={{ margin: 0, whiteSpace: 'pre-line' }}>{q.text}</p> : null}</Sheet>];
}
