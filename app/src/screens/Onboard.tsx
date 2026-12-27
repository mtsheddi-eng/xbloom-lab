// Signed in, not in any group yet: the invitation is used by itself; without one, a place to paste it.
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../lib/store';
import { arError } from '../lib/errors';
import { Field } from '../ui/kit';
import * as I from '../ui/icons';
import { Door } from './Auth';

export const readInvite = () => { try { return localStorage.getItem('xbl-pending-invite'); } catch { return null; } };
export const keepInvite = (t: string) => { try { localStorage.setItem('xbl-pending-invite', t); } catch { /* */ } };
export const clearInvite = () => { try { localStorage.removeItem('xbl-pending-invite'); } catch { /* */ } };
export function tokenFromInput(s: string): string | null {
  const m = s.trim().match(/(?:join\/)?([A-Za-z0-9_-]{24,})\s*$/);
  return m ? m[1] : null;
}

export function OnboardScreen() {
  const { me, reload, signOut, session } = useStore();
  const meta = (session?.user.user_metadata ?? {}) as { name?: string; invite?: string };
  // the profile starts as the e-mail's first part: not a name anyone chose
  const prefix = session?.user.email?.split('@')[0], known = meta.name?.trim() || (me?.display_name && me.display_name !== prefix ? me.display_name : '');
  const [name, setName] = useState(known), [pasted, setPasted] = useState(''), [invite, setInvite] = useState(readInvite() ?? meta.invite ?? null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(!!(known && invite)), tried = useRef(false);

  const join = async (tok: string, as: string) => {
    setBusy(true); setErr('');
    try { const { error } = await supabase.rpc('accept_invite', { p_token: tok, p_display_name: as.trim() }); if (error) throw error; clearInvite(); await reload(); }
    catch (e) { const m = arError(e); if (navigator.onLine && (e as { code?: string })?.code) { clearInvite(); setInvite(null); } setErr(m); setBusy(false); }
  };
  useEffect(() => { if (tried.current || !invite || !known) return; tried.current = true; void join(invite, known); }, [invite, known]);

  if (busy && !err) return <Door title={known ? `هلا ${known}` : 'لحظة'}><p className="door-t"><span className="spinner" /> ندخلك المجموعة…</p></Door>;
  const token = invite ?? tokenFromInput(pasted);
  return <Door title={invite ? 'باقي خطوة' : 'ادخل بدعوة'}>
    {!invite && <p className="door-t">الصق رابط الدعوة اللي وصلك من صاحب المجموعة.</p>}
    <form className="stack" onSubmit={e => { e.preventDefault(); if (token && name.trim()) void join(token, name); }}>
      <Field label="اسمك"><input value={name} maxLength={40} autoComplete="name" onChange={e => setName(e.target.value)} /></Field>
      {!invite && <Field label="رابط الدعوة"><input dir="ltr" autoCapitalize="none" value={pasted} placeholder="https://" onChange={e => setPasted(e.target.value)} /></Field>}
      <div className="door-e" role="alert">{err && <><I.Alert size={18} /><span>{err}</span></>}</div>
      <button type="submit" className="btn primary big block" disabled={!token || !name.trim()}>انضم</button>
    </form>
    <p className="door-s"><span className="ltr">{session?.user.email}</span><button type="button" onClick={() => void signOut()}>خروج</button></p>
  </Door>;
}
