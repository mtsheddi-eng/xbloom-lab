import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useStore } from '../lib/store';
import { Field, useAction } from '../ui/kit';

export const readInvite = () => { try { return localStorage.getItem('xbl-pending-invite'); } catch { return null; } };
export const clearInvite = () => { try { localStorage.removeItem('xbl-pending-invite'); } catch { /* */ } };
export function tokenFromInput(s: string): string | null {
  const m = s.trim().match(/(?:join\/)?([A-Za-z0-9_-]{24,})\s*$/);
  return m ? m[1] : null;
}

export function OnboardScreen() {
  const { me, reload, signOut, session } = useStore();
  const { busy, run } = useAction();
  // start empty if the profile name is just the e-mail prefix, so each person picks a real name
  const emailPrefix = session?.user.email?.split('@')[0];
  const [name, setName] = useState(me?.display_name && me.display_name !== emailPrefix ? me.display_name : '');
  const [house, setHouse] = useState('بيتنا');
  const [pasted, setPasted] = useState('');
  const invite = readInvite();

  const join = (tok: string) => run(async () => {
    const { error } = await supabase.rpc('accept_invite', { p_token: tok, p_display_name: name.trim() || null });
    if (error) throw error;
    clearInvite(); await reload();
  }, 'انضممت للمنزل');
  const create = () => run(async () => {
    const { error } = await supabase.rpc('create_household', { p_name: house.trim(), p_display_name: name.trim() || null });
    if (error) throw error;
    await reload();
  }, 'تم إنشاء المنزل');

  return (
    <div className="app">
      <div className="topbar"><div className="brand"><img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" /><div className="t"><b>أهلًا بك</b><span>xBloom Lab</span></div></div><button className="btn sm ghost" onClick={signOut}>خروج</button></div>
      <p className="muted">مسجل باسم <span className="ltr">{session?.user.email}</span></p>
      <div className="card stack">
        <Field label="اسمك كما يظهر للطرف الآخر"><input value={name} maxLength={40} onChange={e => setName(e.target.value)} /></Field>
      </div>
      {invite ? (
        <div className="card stack">
          <h3>دعوة للانضمام</h3>
          <p className="muted">ستظهر لك كل المحاصيل والوصفات المشتركة فور الانضمام.</p>
          <button className="btn primary block big" disabled={busy || !name.trim()} onClick={() => join(invite)}>انضم للمنزل</button>
          <button className="btn ghost block" onClick={() => { clearInvite(); location.reload(); }}>تجاهل الدعوة</button>
        </div>
      ) : (<>
        <div className="card stack">
          <h3>أنشئ منزلًا جديدًا</h3>
          <Field label="اسم المنزل"><input value={house} maxLength={60} onChange={e => setHouse(e.target.value)} /></Field>
          <button className="btn primary block" disabled={busy || !house.trim() || !name.trim()} onClick={create}>إنشاء المنزل</button>
          <p className="muted small">بعدها ترسل رابط دعوة للطرف الآخر من الإعدادات.</p>
        </div>
        <div className="card stack">
          <h3>أو انضم برابط دعوة</h3>
          <Field label="الصق رابط الدعوة"><input dir="ltr" value={pasted} onChange={e => setPasted(e.target.value)} /></Field>
          <button className="btn block" disabled={busy || !tokenFromInput(pasted) || !name.trim()} onClick={() => join(tokenFromInput(pasted)!)}>انضمام</button>
        </div>
      </>)}
    </div>
  );
}
