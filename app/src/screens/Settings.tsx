// «الإعدادات»: a short list (who I am, then five plain-named places) and one page per place. Preferences save themselves; nothing here needs a «حفظ» except a password.
import { peopleLine } from '../lib/group';
import { inviteLink, sendInvite } from './Groups';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { prefFor, useStore, type Prefs } from '../lib/store';
import { Avatar, ModeSwitch, avatarKeyOf, Field, Sheet, back, copyText, go, useAction, useAsk, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { useLabEnabled } from '../lib/lab';
import { XbloomCard } from './XbloomSettings';
import { MachineTools } from './MachineTools';
import { useMachine } from '../machine/store';
import { activeConnection } from '../lib/xbloom';
import { AVATARS, AVATAR_AR, AvatarArt } from '../ui/avatars';
import { SAFE } from '../domain/recipe';
import { ICE } from '../domain/brew';
import { CITIES, cityOf } from '../domain/cities';
import { strengthOf } from '../domain/strength';
import { Stepper } from './BrewBits';
import { chime } from '../lib/awake';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push';

function PushToggle() {
  const toast = useToast();
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setSt); }, []);
  if (!st) return null;
  if ('bluetooth' in navigator && (st === 'needs-install' || st === 'unsupported')) return null;   // Bluetooth browsers can't receive push: the in-app reminder is used
  const toggle = async () => {
    setBusy(true);
    try { if (st === 'on') { await disablePush(); setSt('off'); } else { const r = await enablePush(); setSt(r); if (r === 'on') toast('تم. بيجيك تنبيه بعد التحضير بربع ساعة تقريبًا.'); } }
    catch { toast('ما قدرنا نفعّل الإشعار. جرّب مرة ثانية.', 'err'); } finally { setBusy(false); }
  };
  const hint = st === 'needs-install' ? 'على الآيفون: افتح التطبيق من أيقونة الشاشة الرئيسية (مشاركة ← إضافة للشاشة الرئيسية) ثم فعّل الإشعار.'
    : st === 'denied' ? 'الإشعارات محظورة لهذا التطبيق. فعّلها من إعدادات الجوال ثم ارجع.' : st === 'unsupported' ? 'هذا المتصفح ما يدعم الإشعارات.' : 'بعد التحضير بربع ساعة تقريبًا يجيك تنبيه «قيّم قهوتك»، ونعدّلها لك.';
  return (<div className="stack" style={{ gap: 8 }}>
    <div className="row between"><b>تنبيه التقييم</b><span className={`tag ${st === 'on' ? 'ok' : ''}`}>{st === 'on' ? 'مفعّل' : 'غير مفعّل'}</span></div>
    <p className="muted small" style={{ margin: 0 }}>{hint}</p>
    {(st === 'on' || st === 'off') && <button className="btn block" disabled={busy} onClick={toggle}>{busy ? <span className="spinner" /> : st === 'on' ? 'إيقاف التنبيه' : 'تفعيل التنبيه'}</button>}
  </div>);
}

function Row({ icon, tone, title, sub, tag, to }: { icon: ReactNode; tone: string; title: string; sub: string; tag?: string; to: string }) {
  return <button type="button" className="sx-r" onClick={() => go(`settings/${to}`)}><span className={`sx-i ${tone}`}>{icon}</span><span className="grow"><b>{title}</b><small>{sub}</small></span>{tag && <em>{tag}</em>}<I.Chevron size={16} /></button>;
}
const Page = ({ title, children }: { title: string; children: ReactNode }) => <><div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('settings')}><I.Back /></button><h1 className="grow">{title}</h1></div><div className="sx-p">{children}</div></>;

export function SettingsScreen({ section }: { section?: string }) {
  if (section === 'account') return <Account />;
  if (section === 'coffee') return <MyCoffee />;
  if (section === 'device') return <Device />;
  if (section === 'home') return <OurHome />;
  if (section === 'alerts') return <Page title="التنبيهات والذكاء"><Alerts /></Page>;
  if (section === 'help') return <Page title="المساعدة والخصوصية"><Help /></Page>;
  return <Main />;
}

function Main() {
  const d = useStore(), m = useMachine(), [ask, askSheet] = useAsk();
  const xb = activeConnection(d, d.uid)?.status === 'connected';
  return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('home')}><I.Back /></button><h1 className="grow">الإعدادات</h1></div>
    <button type="button" className="sx-me" onClick={() => go('settings/account')}><Avatar p={d.me} lg /><span className="grow"><b>{d.me?.display_name}</b><small>حسابي، كلمة المرور، المدينة</small></span><I.Chevron size={18} /></button>
    <div className="sx-c">
      <Row icon={<I.Cup />} tone="br" title="قهوتي" sub="مقاديرك المعتادة للحار والبارد" to="coffee" />
      <Row icon={<I.Machine />} tone="gr" title="جهازي" sub="الاتصال والميزان وحساب xBloom" tag={m.status === 'connected' ? 'متصل' : xb ? 'الحساب مربوط' : undefined} to="device" />
      <Row icon={<I.House />} tone="bl" title={d.household?.name ?? 'المجموعة'} sub={d.others.length ? peopleLine(d.others.map(p => p.display_name)) : 'أنت لحالك · ادع شخص يشاركك'} to="home" />
    </div>
    <div className="sx-c">
      <Row icon={<I.Bell />} tone="go" title="التنبيهات والذكاء" sub="صوت الانتهاء، التذكير، وقراءة الكيس" to="alerts" />
      <Row icon={<I.Help />} tone="gy" title="المساعدة والخصوصية" sub="كيف يشتغل، ووين تنحفظ بياناتك" to="help" />
    </div>
    <div className="sx-c red"><button type="button" className="sx-r" onClick={async () => { if (await ask({ title: 'تسجيل الخروج؟', text: 'وصفاتك وتقييماتك محفوظة في حسابك، وترجع لك لما تدخل مرة ثانية.', yes: 'خروج' })) void d.signOut(); }}><span className="sx-i"><I.Out /></span><span className="grow"><b>تسجيل الخروج</b></span></button></div>
    <p className="center muted small">من أبو تركي بحب <span aria-label="حب">❤️</span></p>
    {askSheet}
  </>);
}

function Account() {
  const d = useStore(), toast = useToast(), { busy, run } = useAction();
  const [name, setName] = useState(d.me?.display_name ?? ''), [pw, setPw] = useState(false), [rc, setRc] = useState(false);
  const myRole = d.members.find(m => m.user_id === d.uid)?.role;
  const saveProfile = (patch: { display_name?: string; avatar?: string }) => run(async () => { const { error } = await supabase.from('profiles').update(patch).eq('id', d.uid!); if (error) throw error; await d.reload(['profiles']); }, 'انحفظ');
  const saveName = () => { const n = name.trim(); if (n && n !== d.me?.display_name) void saveProfile({ display_name: n }); else if (!n) setName(d.me?.display_name ?? ''); };
  const exportData = async () => {
    const { data: lots } = await supabase.from('coffee_lots').select('*').eq('household_id', d.household!.id);   // old bags: not used any more, still part of a full copy
    const payload = {
      exportedAt: new Date().toISOString(), app: 'xBloom Lab', schema: 1, household: d.household?.name,
      members: d.members.map(m => d.profileOf(m.user_id)).filter(p => !!p).map(p => ({ id: p.id, name: p.display_name })),
      coffees: d.coffees, lots: lots ?? [], recipes: d.recipes, versions: d.versions, brews: d.brews, tastings: d.tastings,
      myFavorites: d.favorites.filter(f => f.user_id === d.uid).map(f => f.recipe_id), equipment: d.equipment,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const file = new File([blob], `xbloom-lab-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: 'xBloom Lab export' }); return; } catch { /* fall through */ } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return <Page title="حسابي">
    <div className="card stack">
      <Field label="اسمي"><input value={name} maxLength={40} enterKeyHint="done" onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></Field>
      <div><div className="muted small" style={{ marginBottom: 8 }}>صورتي</div>
        <div className="avatar-pick" role="radiogroup" aria-label="صورتي">{AVATARS.map(k => <button key={k} type="button" role="radio" aria-checked={avatarKeyOf(d.me, myRole) === k} aria-label={AVATAR_AR[k]} disabled={busy} onClick={() => saveProfile({ avatar: k })}><AvatarArt k={k} size={48} /></button>)}</div></div>
      <Field label="مدينتي"><select value={cityOf(d.prefs.city).key} onChange={e => { void d.savePrefs({ city: e.target.value }).then(() => toast('انحفظ')).catch(() => toast('ما انحفظ. جرّب مرة ثانية.', 'err')); }}>{CITIES.map(c => <option key={c.key} value={c.key}>{c.ar}</option>)}</select></Field>
      <small className="muted">عشان الشمس والقمر في ترحيب الرئيسية يمشون مع فجر مدينتك ومغربها.</small>
    </div>
    <div className="sx-c">
      <div className="sx-r"><span className="sx-i gy"><I.User /></span><span className="grow"><b>البريد</b><small className="ltr" style={{ textAlign: 'right' }}>{d.session?.user.email}</small></span></div>
      <button type="button" className="sx-r" onClick={() => setPw(true)}><span className="sx-i gr"><I.Lock /></span><span className="grow"><b>تغيير كلمة المرور</b></span><I.Chevron size={16} /></button>
      <button type="button" className="sx-r" onClick={() => setRc(true)}><span className="sx-i gr"><I.Lock /></span><span className="grow"><b>رمز الاسترداد</b><small>ترجع به حسابك إذا نسيت كلمة المرور</small></span><I.Chevron size={16} /></button>
      <button type="button" className="sx-r" onClick={() => void exportData()}><span className="sx-i bl"><I.Share /></span><span className="grow"><b>تنزيل نسخة من بياناتي</b><small>محاصيلكم ووصفاتكم وتقييماتكم في ملف</small></span></button>
    </div>
    {pw && <PasswordSheet onClose={() => setPw(false)} />}
    {rc && <RecoverySheet onClose={() => setRc(false)} />}
  </Page>;
}

/** a code made while signed in; it opens the account once, from «نسيت كلمة المرور؟» */
function RecoverySheet({ onClose }: { onClose: () => void }) {
  const toast = useToast(), { busy, run } = useAction();
  const [at, setAt] = useState<string | null | undefined>(undefined), [code, setCode] = useState('');
  useEffect(() => { void supabase.rpc('has_recovery_code').then(({ data }) => setAt((data as string) ?? null)); }, []);
  const make = () => run(async () => { const { data, error } = await supabase.rpc('make_recovery_code'); if (error) throw error; setCode(data as string); });
  const share = async () => { const text = `رمز استرداد xBloom Lab: ${code}`; if (navigator.share) { try { await navigator.share({ text }); } catch { /* closed */ } } else if (await copyText(text)) toast('نسخنا الرمز'); };
  return <Sheet open onClose={onClose} title="رمز الاسترداد" footer={code
    ? <button className="btn primary block big" onClick={onClose}>حفظته</button>
    : <button className="btn primary block big" disabled={busy || at === undefined} onClick={() => void make()}>{busy ? <span className="spinner" /> : at ? 'أنشئ رمز جديد' : 'أنشئ الرمز'}</button>}>
    <div className="stack">
      {code ? <><p style={{ margin: 0 }}>احفظه في مكان ما تضيّعه. ما نقدر نعرضه لك مرة ثانية.</p><b className="rc-code" dir="ltr">{code}</b>
        <div className="row" style={{ gap: 10 }}><button type="button" className="btn grow" onClick={() => void copyText(code).then(ok => toast(ok ? 'نسخنا الرمز' : 'ما قدرنا ننسخه', ok ? 'ok' : 'err'))}><I.Copy size={17} />نسخ</button><button type="button" className="btn grow" onClick={() => void share()}><I.Share size={17} />أرسله لنفسك</button></div></>
      : <><p style={{ margin: 0 }}>إذا نسيت كلمة المرور، تكتب هذا الرمز في صفحة الدخول وتختار كلمة جديدة. يشتغل مرة وحدة.</p>
        {at && <p className="muted small" style={{ margin: 0 }}>عندك رمز من {new Date(at).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long' })}. الرمز الجديد يلغيه.</p>}</>}
    </div>
  </Sheet>;
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const d = useStore(), toast = useToast(), email = d.session?.user.email ?? '';
  const [old, setOld] = useState(''), [next, setNext] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async () => {
    if (next.length < 8) { setErr('الجديدة لازم 8 أحرف أو أكثر.'); return; }
    if (next === old) { setErr('الجديدة نفس الحالية. اختر وحدة غيرها.'); return; }
    if (!navigator.onLine) { setErr('ما فيه إنترنت.'); return; }
    setBusy(true); setErr('');
    try {
      const { error: e1 } = await supabase.auth.signInWithPassword({ email, password: old });   // proves it is really the owner holding the phone
      if (e1) { setErr(/invalid login/i.test(e1.message) ? 'كلمة المرور الحالية غير صحيحة.' : 'ما قدرنا نتأكد من الحالية. جرّب بعد شوي.'); return; }
      const { error: e2 } = await supabase.auth.updateUser({ password: next });
      if (e2) { setErr(/weak|pwned|leaked/i.test(e2.message) ? 'كلمة المرور هذي سهلة أو مسرّبة. اختر أقوى.' : 'ما تغيّرت كلمة المرور. جرّب بعد شوي.'); return; }
      toast('تغيّرت كلمة المرور'); onClose();
    } catch { setErr('ما تغيّرت كلمة المرور. جرّب بعد شوي.'); } finally { setBusy(false); }
  };
  return <Sheet open onClose={onClose} title="تغيير كلمة المرور" footer={<button className="btn primary block big" disabled={busy || !old || !next} onClick={() => void save()}>{busy ? <span className="spinner" /> : 'تغيير كلمة المرور'}</button>}>
    <form className="stack" onSubmit={e => { e.preventDefault(); if (old && next && !busy) void save(); }}>
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <Field label="الحالية"><input type={show ? 'text' : 'password'} autoComplete="current-password" dir="ltr" value={old} onChange={e => { setOld(e.target.value); setErr(''); }} /></Field>
      <Field label="الجديدة (8 أحرف أو أكثر)"><input type={show ? 'text' : 'password'} autoComplete="new-password" dir="ltr" value={next} onChange={e => { setNext(e.target.value); setErr(''); }} /></Field>
      <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setShow(v => !v)}>{show ? 'إخفاء' : 'إظهار'} كلمة المرور</button>
      {err && <div className="issue error"><I.Alert size={18} /><span>{err}</span></div>}
      <button type="submit" hidden />
    </form>
  </Sheet>;
}

/** «قهوتي»: my usual amounts, one tab for hot and one for iced */
function MyCoffee() {
  const d = useStore(), toast = useToast();
  const [tab, setTab] = useState<'hot' | 'iced'>(d.prefs.mode);
  const pick = (p: Prefs) => { const i = prefFor(p, 'iced'); return { dose: p.doseG, water: p.brewWaterMl, mode: p.mode, iDose: i.doseG, iCup: i.cupMl, iShare: i.iceShare }; };
  const [v, setV] = useState(() => pick(d.prefs)), [st, setSt] = useState<'idle' | 'saving' | 'saved'>('idle');
  // saved half a second after the last tap, and at once when leaving the page; what arrives from the server is shown unless I am in the middle of a change
  const dirty = useRef(false), timer = useRef(0), now = useRef({ v, save: d.savePrefs }); now.current = { v, save: d.savePrefs };
  const flush = async (last = false) => {
    window.clearTimeout(timer.current); if (!dirty.current) return; dirty.current = false;
    const x = now.current.v; if (!last) setSt('saving');
    try { await now.current.save({ doseG: x.dose, brewWaterMl: x.water, mode: x.mode, iced: { doseG: x.iDose, cupMl: x.iCup, iceShare: x.iShare } }); if (!last) setSt('saved'); }
    catch { if (!last) setSt('idle'); toast('ما انحفظ. جرّب مرة ثانية.', 'err'); }
  };
  const set = (p: Partial<typeof v>) => { now.current.v = { ...now.current.v, ...p }; setV(now.current.v); dirty.current = true; setSt('idle'); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 500); };
  useEffect(() => { if (!dirty.current) setV(pick(d.prefs)); }, [JSON.stringify(d.prefs)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { void flush(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hot = tab === 'hot', hotMl = Math.round(v.iCup * (1 - v.iShare)), ice = v.iCup - hotMl;
  const s = hot ? strengthOf(v.water / v.dose) : strengthOf(v.iCup / v.iDose), G = SAFE.doseG;
  const line = (title: string, sub: string, ctl: ReactNode) => <div className="sx-s"><span className="grow"><b>{title}</b><small>{sub}</small></span>{ctl}</div>;
  if (!d.prefsLoaded) return <Page title="قهوتي"><div className="center muted" style={{ padding: 40 }}><span className="spinner" /></div></Page>;   // never a change on top of settings that are not here yet
  return <Page title="قهوتي">
    <ModeSwitch value={tab} onChange={setTab} label="مقادير الحار أو البارد" />
    <div className="sx-c">
      {hot ? <>
        {line('البن', 'كم جرام تحط عادةً', <Stepper label="البن" unit="g" value={v.dose} step={1} lo={G.min} hi={G.max} onChange={dose => set({ dose })} />)}
        {line('الماء', 'اللي يصبه الجهاز', <Stepper label="الماء" unit="ml" value={v.water} step={10} lo={60} hi={600} onChange={water => set({ water })} />)}
      </> : <>
        {line('البن', 'كم جرام تحط عادةً', <Stepper label="البن للبارد" unit="g" value={v.iDose} step={1} lo={G.min} hi={G.max} onChange={iDose => set({ iDose })} />)}
        {line('الكوب كامل', 'الماء والثلج مع بعض', <Stepper label="الماء والثلج" unit="ml" value={v.iCup} step={10} lo={60} hi={600} onChange={iCup => set({ iCup })} />)}
        {line('الثلج', 'نصيبه من الكوب', <Stepper label="نسبة الثلج" unit="%" value={Math.round(v.iShare * 100)} step={5} lo={ICE.min * 100} hi={ICE.max * 100} onChange={x => set({ iShare: Math.round(x) / 100 })} />)}
      </>}
    </div>
    <div className={`sx-n ${hot ? '' : 'cold'}`}><b>{s.word} <bdi dir="ltr">(1:{s.ratio})</bdi></b>
      <p>{hot ? 'ماء أكثر يخليها أخف، وبن أكثر يخليها أثقل.' : <>الجهاز يصب <bdi dir="ltr">{hotMl} ml</bdi> ماء حار، وأنت تحط <bdi dir="ltr">{ice} g</bdi> ثلج في الكوب قبلها.</>}</p></div>
    <label className="sx-c sx-s sx-t"><span className="grow"><b>{hot ? 'المحصول الجديد يبدأ بالحار' : 'المحصول الجديد يبدأ بالبارد'}</b><small>واللي حضّرته قبل يفتح على آخر اختيار لك</small></span>
      <input type="checkbox" className="switch" checked={v.mode === tab} onChange={e => set({ mode: e.target.checked ? tab : hot ? 'iced' : 'hot' })} /></label>
    <div className={`autosave ${st}`} aria-live="polite">{st === 'saving' ? <><span className="spinner" />نحفظ…</> : st === 'saved' ? <><I.Check size={16} />انحفظ</> : <><I.Check size={16} />كل تغيير ينحفظ لحاله{d.partner ? '، ولك وحدك' : ''}</>}</div>
  </Page>;
}

function Device() {
  return <Page title="جهازي">
    <div className="card stack"><b>الجهاز</b><MachineTools /></div>
    <div className="card stack"><XbloomCard /></div>
  </Page>;
}

function OurHome() {
  const d = useStore(), toast = useToast(), { busy, run } = useAction(), [ask, askSheet] = useAsk();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null), [house, setHouse] = useState(d.household?.name ?? '');
  const full = d.members.length >= (d.household?.max_members ?? 6);
  const saveHouse = () => { const n = house.trim(); if (!n) { setHouse(d.household?.name ?? ''); return; } if (n !== d.household?.name) void run(async () => { const { error } = await supabase.from('households').update({ name: n.slice(0, 60) }).eq('id', d.household!.id); if (error) throw error; await d.reload(); }, 'انحفظ'); };
  const makeInvite = () => run(async () => {
    const { data, error } = await supabase.rpc('create_invite', { p_hours: 72, p_household: d.household!.id }); if (error) throw error;
    const url = inviteLink(data as string);
    setInviteUrl(url);
    const r = await sendInvite(url);
    if (r === 'copied') toast('نسخنا رابط الدعوة');
  });
  const revoke = () => run(async () => { const { error } = await supabase.rpc('revoke_invites', { p_household: d.household!.id }); if (error) throw error; setInviteUrl(null); }, 'ألغينا الدعوات');
  const leave = async (who: string) => {
    const me = who === d.uid, n = d.profileOf(who)?.display_name ?? '';
    if (!(await ask({ title: me ? `تطلع من «${d.household!.name}»؟` : `تشيل ${n} من المجموعة؟`, text: me ? 'ما عاد تشوف محاصيلها ولا تجاربها. اللي أضفته يبقى فيها، وترجع لها بدعوة.' : 'ما عاد يشوف شي منها. اللي أضافه يبقى في المجموعة.', yes: me ? 'اطلع' : 'شيله' }))) return;
    void run(async () => { const { error } = await supabase.rpc('leave_group', { p_household: d.household!.id, p_user: who }); if (error) throw error; if (me) { const to = d.households.find(h => h.id !== d.household!.id); if (to) await d.switchGroup(to.id); go('home', true); } else await d.reload(); }, me ? 'طلعت من المجموعة' : 'انشال');
  };
  const canLeave = d.households.length > 1 && (!d.isOwner || d.members.length === 1);
  return <Page title={d.household?.name ?? 'المجموعة'}>
    <div className="card stack">
      {d.members.map(m => <div key={m.user_id} className="row"><Avatar p={d.profileOf(m.user_id)} /><span className="grow">{d.profileOf(m.user_id)?.display_name}{m.user_id === d.uid ? ' (أنت)' : ''}</span>{d.isOwner && m.user_id !== d.uid && d.household!.id !== d.households[0]?.id ? <button className="btn sm ghost" disabled={busy} onClick={() => void leave(m.user_id)}>شيله</button> : <span className="tag">{m.role === 'owner' ? 'المنشئ' : 'عضو'}</span>}</div>)}
      <small className="muted">{full ? 'المجموعة مكتملة، 6 أشخاص.' : 'المجموعة تكفي 6 أشخاص. تتشاركون المحاصيل والوصفات والتجارب، ولكل واحد تقييمه ومقاديره.'}</small>
    </div>
    {d.isOwner && <div className="card stack"><Field label="اسم المجموعة"><input value={house} maxLength={60} enterKeyHint="done" onChange={e => setHouse(e.target.value)} onBlur={saveHouse} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></Field></div>}
    {d.isOwner && !full && <div className="card stack">
      <button className="btn primary block" disabled={busy} onClick={makeInvite}><I.Share size={18} />أرسل رابط دعوة</button>
      {inviteUrl && <><pre className="code fade-x">{inviteUrl}</pre><div className="row"><button className="btn sm grow" onClick={async () => { await copyText(inviteUrl); toast('نسخناه'); }}>نسخ</button><button className="btn sm ghost grow" onClick={revoke}>إلغاء الدعوات</button></div></>}
      <small className="muted">الرابط لشخص واحد، وينتهي بعد 3 أيام. كل شخص يحتاج رابط لحاله.</small></div>}
    {canLeave && <button className="btn ghost block" style={{ color: 'var(--danger)' }} disabled={busy} onClick={() => void leave(d.uid!)}>اطلع من المجموعة</button>}
    {askSheet}
  </Page>;
}

function Alerts() {
  const d = useStore(), toast = useToast(), sound = d.prefs.doneSound !== false;
  const labOn = useLabEnabled();
  const push = import.meta.env.VITE_PUSH === '1';
  return <>
    <div className="card stack"><label className="row between" style={{ cursor: 'pointer' }}><b>صوت لما تخلص القهوة</b><input type="checkbox" className="switch" checked={sound} onChange={e => { void d.savePrefs({ doneSound: e.target.checked }).catch(() => toast('ما انحفظ. جرّب مرة ثانية.', 'err')); }} /></label>
      <p className="muted small" style={{ margin: 0 }}>نغمة هادية وقت التحضير المباشر، والتطبيق مفتوح. إذا الجوال على الصامت ممكن ما تسمعها.</p>
      <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => void chime().then(ok => { if (!ok) toast('المتصفح ما سمح بالصوت.', 'err'); })}><I.Play size={16} />اسمعها</button></div>
    <div className="card stack"><b>تذكير التقييم</b><p className="muted small" style={{ margin: 0 }}>بعد الكوب الحار بربع ساعة تقريبًا، والبارد بعد 8 دقايق، يطلع لك «ينتظرك» في الرئيسية عشان تقيّم كوبك. وإذا اخترت «شربناه سوا»، يطلع للثاني بعد.</p>{push && <PushToggle />}</div>
    <div className="card stack"><div className="row between"><b>الذكاء الاصطناعي</b><span className={`tag ${labOn ? 'ok' : ''}`}>{labOn ? 'شغّال' : 'غير مفعّل'}</span></div>
      <p className="muted small" style={{ margin: 0 }}>{labOn ? 'يقرأ صورة الكيس ويعبّي بيانات المحصول. الباقي كله يشتغل بدونه.' : 'يحتاج مفتاح من صاحب التطبيق. كل شيء ثاني يشتغل بدونه.'}</p></div>
  </>;
}

const HELP: [string, ReactNode][] = [
  ['كيف أبدأ؟', <>اضغط «حضّر» وأضف محصولك (صورة الكيس تكفي)، بعدين اختر الطريقة. بعد ما تشرب، قيّم الكوب، والتطبيق يعدّل الوصفة الجاية على ذوقك.</>],
  ['ليش ما يتصل بجهازي؟', <>التحضير المباشر يحتاج متصفح يدعم البلوتوث. في الآيفون: افتح التطبيق من Portal أو Bluefy، لأن سفاري ما يدعمه. في الأندرويد: كروم. وتأكد إن تطبيق xBloom الرسمي مقفول.</>],
  ['ما عندي متصفح بلوتوث؟', <>اربط حساب xBloom من «جهازي»، والتطبيق يرسل الوصفة لتطبيقهم الرسمي وتحضّرها منه. أو انسخ الإعدادات وعبّها بنفسك.</>],
  ['وش معنى النسبة 1:16؟', <>كل جرام بن يقابله 16 جرام ماء. رقم أصغر يعني قهوة أثقل، ورقم أكبر يعني أخف.</>],
  ['الميزان ما يقرأ؟', <>شيل كل شي عن المنصة لين يطلع 0.0، بعدين حط الكوب واضغط «صفّر». إذا استمر، انسخ «تقرير الجهاز» من «جهازي».</>],
];
const PRIVACY: [string, ReactNode][] = [
  ['وين تنحفظ بياناتي؟', <>في قاعدة بيانات التطبيق على خدمة Supabase. وصفاتك وتجاربك وتقييماتك ما يشوفها داخل التطبيق إلا أعضاء مجموعتها. معلومات الكيس وصورته ووصفة المحمصة بس تطلع لغيرهم كمحصول جاهز، بدون ذكر مين أضافها. وصاحب التطبيق يدير القاعدة، فيقدر تقنيًا يوصل لها.</>],
  ['كلمة مرور xBloom؟', <>تُرسل مرة وحدة لتسجيل الدخول في xBloom وما تنحفظ. نحفظ جلسة الدخول بس، وتقدر تفصلها متى ما تبي. والتطبيق غير تابع لشركة xBloom.</>],
  ['صور الأكياس؟', <>يشوفها بس الناس اللي في التطبيق، وتطلع لهم جاهزة لما يضيفون نفس المحصول. ولما تستخدم القراءة التلقائية، تُرسل الصورة لخدمة Claude من Anthropic عشان تقرأ المكتوب عليها.</>],
  ['سجل الجهاز؟', <>نحفظ سجل فني لكل تحضير وترطيب (وش أرسلنا للجهاز ووش رد) ولأخطاء التطبيق، عشان نعرف سبب أي مشكلة. ما يظهر داخل التطبيق، ويشوفه صاحب التطبيق بس، وينحذف بعد 60 يوم.</>],
  ['موقعي؟', <>ما نقرأ موقع جوالك. المدينة تختارها بنفسك، ونستخدمها للترحيب بس.</>],
];
function Help() {
  const list = (title: string, xs: [string, ReactNode][]) => <><div className="section-t">{title}</div><div className="sx-c">{xs.map(([q, a]) => <details key={q} className="sx-q"><summary><b>{q}</b><I.Chevron size={16} /></summary><p>{a}</p></details>)}</div></>;
  return <>{list('المساعدة', HELP)}{list('الخصوصية', PRIVACY)}</>;
}
