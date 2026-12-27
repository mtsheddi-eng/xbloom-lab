import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { appUrl } from '../lib/group';
import { supabase } from '../lib/supabase';
import { arError } from '../lib/errors';
import { Field } from '../ui/kit';
import { NavCup } from '../ui/navIcons';
import * as I from '../ui/icons';
import { keepInvite, readInvite, tokenFromInput } from './Onboard';

/** the frame of every page before the app itself: the cup in its gold ring on the card of «قهوة اليوم», then what is asked */
export function Door({ title, low, children }: { title: string; low?: boolean; children: ReactNode }) {
  return <div className="door">
    <div className={`door-h${low ? ' low' : ''}`}><span className="door-c"><NavCup h={50} /></span><b>xBloom Lab</b><small>قهوتنا على ذوقنا</small></div>
    <div className="door-b"><h1>{title}</h1>{children}</div>
  </div>;
}

export function AuthScreen() {
  const [invite, setInvite] = useState(readInvite), [group, setGroup] = useState<string | null>(null);
  const [up, setUp] = useState(!!invite);   // someone who came with an invitation is most likely new
  const [name, setName] = useState(''), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [link, setLink] = useState('');
  const [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [sent, setSent] = useState(false);
  useEffect(() => { if (invite) void supabase.rpc('invite_name', { p_token: invite }).then(({ data }) => setGroup((data as string) ?? null)); }, [invite]);
  const mail = email.trim().toLowerCase();
  const swap = () => { setUp(x => !x); setErr(''); setPassword(''); };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return;
    const token = invite ?? tokenFromInput(link);
    const wrong = up && !name.trim() ? 'اكتب اسمك.' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? 'اكتب بريدك بشكل صحيح.' : !password ? 'اكتب كلمة المرور.' : up && password.length < 8 ? 'كلمة المرور 8 أحرف أو أكثر.' : up && !token ? 'الصق رابط الدعوة اللي وصلك.' : '';
    setErr(wrong); if (wrong) return;
    setBusy(true);
    try {
      if (!up) { const { error } = await supabase.auth.signInWithPassword({ email: mail, password }); if (error) throw error; return; }
      keepInvite(token!); setInvite(token);
      // the name and the invitation travel with the account too: a confirmation opened in another browser still ends inside the group
      const { data, error } = await supabase.auth.signUp({ email: mail, password, options: { emailRedirectTo: appUrl(), data: { name: name.trim(), invite: token } } });
      if (error) throw error;
      if (!data.session) setSent(true);
    } catch (x) { setErr(arError(x)); } finally { setBusy(false); }
  };

  if (sent) return <Door title="افتح بريدك"><p className="door-t">أرسلنا رسالة تأكيد إلى <b className="ltr">{mail}</b>. افتح الرابط اللي فيها، ثم ارجع هنا وسجّل دخولك.</p>
    <button className="btn primary big block" onClick={() => { setSent(false); setUp(false); setPassword(''); }}>تسجيل الدخول</button></Door>;

  return <Door low={up} title={up ? 'حساب جديد' : 'تسجيل الدخول'}>
    {invite && <div className="door-i"><I.Users size={20} /><span>{group ? <>دعوة لمجموعة <b dir="auto">«{group}»</b></> : 'وصلتك دعوة لمجموعة'}</span></div>}
    <form className="stack" noValidate onSubmit={submit}>
      {up && <Field label="اسمك"><input value={name} maxLength={40} autoComplete="name" enterKeyHint="next" onChange={e => setName(e.target.value)} /></Field>}
      <Field label="البريد الإلكتروني"><input type="email" inputMode="email" autoComplete={up ? 'email' : 'username'} autoCapitalize="none" dir="ltr" value={email} enterKeyHint="next" onChange={e => setEmail(e.target.value)} /></Field>
      <Field label={up ? 'كلمة المرور (8 أحرف أو أكثر)' : 'كلمة المرور'}><span className="door-p"><input type={show ? 'text' : 'password'} autoComplete={up ? 'new-password' : 'current-password'} autoCapitalize="none" dir="ltr" value={password} enterKeyHint="go" onChange={e => setPassword(e.target.value)} />
        <button type="button" aria-pressed={show} onClick={e => { e.preventDefault(); setShow(x => !x); }}>{show ? 'إخفاء' : 'إظهار'}</button></span></Field>
      {up && !invite && <Field label="رابط الدعوة"><input dir="ltr" autoCapitalize="none" value={link} placeholder="https://" onChange={e => setLink(e.target.value)} /></Field>}
      <div className="door-e" role="alert">{err && <><I.Alert size={18} /><span>{err}</span></>}</div>
      <button type="submit" className="btn primary big block" disabled={busy}>{busy ? <span className="spinner" /> : up ? 'أنشئ الحساب' : 'دخول'}</button>
    </form>
    <p className="door-s">{up ? 'عندك حساب؟' : 'ما عندك حساب؟'}<button type="button" onClick={swap}>{up ? 'سجّل دخولك' : 'أنشئ حساب'}</button></p>
    <small className="door-n">هذا الحساب غير حسابك في تطبيق xBloom.</small>
  </Door>;
}
