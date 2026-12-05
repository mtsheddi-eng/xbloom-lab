import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { arError } from '../lib/errors';
import { Field, Seg, useToast } from '../ui/kit';

export function AuthScreen() {
  const toast = useToast();
  const [method, setMethod] = useState<'code' | 'password'>('password');
  const CODE_ENABLED = false; // enable after configuring SMTP + {{ .Token }} templates in Supabase
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [stage, setStage] = useState<'email' | 'code' | 'confirm'>('email');
  const [busy, setBusy] = useState(false);
  const invite = (() => { try { return localStorage.getItem('xbl-pending-invite'); } catch { return null; } })();

  const wrap = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); } };
  const cleanEmail = email.trim().toLowerCase();

  const sendCode = () => wrap(async () => {
    const { error } = await supabase.auth.signInWithOtp({ email: cleanEmail, options: { shouldCreateUser: true, emailRedirectTo: location.origin + import.meta.env.BASE_URL } });
    if (error) throw error;
    setStage('code'); toast('أرسلنا رمزًا إلى بريدك.');
  });
  const verify = () => wrap(async () => {
    const { error } = await supabase.auth.verifyOtp({ email: cleanEmail, token: code.trim(), type: 'email' });
    if (error) throw error;
  });
  const signInPw = () => wrap(async () => {
    const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (error) throw error;
  });
  const signUpPw = () => wrap(async () => {
    if (password.length < 8) { toast('كلمة المرور 8 أحرف على الأقل.', 'err'); return; }
    const { data, error } = await supabase.auth.signUp({ email: cleanEmail, password, options: { emailRedirectTo: location.origin + import.meta.env.BASE_URL } });
    if (error) throw error;
    if (!data.session) setStage('confirm');
  });

  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);

  return (
    <div className="app"><div className="login">
      <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
      <h1 className="center" style={{ margin: '0 0 4px' }}>xBloom Lab</h1>
      <p className="center muted" style={{ marginTop: 0 }}>مختبر الإكسبلوم — قهوتنا في البيت</p>
      {invite && <div className="banner info">عندك دعوة للانضمام لمنزل. سجّل دخولك أولًا.</div>}

      {stage === 'confirm' ? (
        <div className="card center"><p>أرسلنا رابط تأكيد إلى <b className="ltr">{cleanEmail}</b>.</p><p className="muted">افتح الرابط ثم ارجع هنا وسجّل الدخول بكلمة المرور.</p>
          <button className="btn ghost" onClick={() => setStage('email')}>رجوع</button></div>
      ) : (
        <div className="card stack">
          {CODE_ENABLED && <Seg value={method} onChange={v => { setMethod(v); setStage('email'); }} options={[['code', 'رمز بالبريد'], ['password', 'كلمة مرور']]} label="طريقة الدخول" />}
          {!CODE_ENABLED && <p className="muted small" style={{ margin: 0 }}>أول مرة؟ اكتب بريدك واختر كلمة مرور بنفسك (8 أحرف أو أكثر) ثم اضغط «حساب جديد». ما يوصلك أي إيميل.</p>}
          <Field label="البريد الإلكتروني">
            <input type="email" inputMode="email" autoComplete="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} disabled={stage === 'code'} />
          </Field>
          {method === 'code' && stage === 'email' && <button className="btn primary block" disabled={!validEmail || busy} onClick={sendCode}>{busy ? '…' : 'أرسل الرمز'}</button>}
          {method === 'code' && stage === 'code' && <>
            <Field label="الرمز المرسل إلى بريدك">
              <input inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={10} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <button className="btn primary block" disabled={code.length < 6 || busy} onClick={verify}>{busy ? '…' : 'دخول'}</button>
            <button className="btn ghost block" onClick={() => { setStage('email'); setCode(''); }}>تغيير البريد أو إعادة الإرسال</button>
          </>}
          {method === 'password' && <>
            <Field label="كلمة المرور">
              <input type="password" autoComplete="new-password" dir="ltr" value={password} onChange={e => setPassword(e.target.value)} />
            </Field>
            <button className="btn primary block" disabled={!validEmail || password.length < 8 || busy} onClick={signUpPw}>{busy ? '…' : 'حساب جديد'}</button>
            <button className="btn ghost block" disabled={!validEmail || !password || busy} onClick={signInPw}>عندي حساب — دخول</button>
          </>}
        </div>
      )}
      <p className="center muted small">حسابك في هذا التطبيق مستقل عن حساب xBloom.</p>
    </div></div>
  );
}
