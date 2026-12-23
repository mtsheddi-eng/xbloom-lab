// «الإعدادات»: a short list (who I am, then five plain-named places) and one page per place. Preferences save themselves; nothing here needs a «حفظ» except a password.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '../lib/supabase';
import { prefFor, useStore, type Prefs } from '../lib/store';
import { Avatar, ModeSwitch, avatarKeyOf, Field, Sheet, back, copyText, go, shareOrCopy, useAction, useAsk, useToast } from '../ui/kit';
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
    : st === 'denied' ? 'الإشعارات محظورة لهذا التطبيق. فعّلها من إعدادات الجوال ثم ارجع.' : st === 'unsupported' ? 'هذا المتصفح ما يدعم الإشعارات.' : 'بعد ما تبدأ التحضير بربع ساعة يجيك تنبيه «قيّم قهوتك»، وتعدّلها لك.';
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
      <Row icon={<I.House />} tone="bl" title={d.household?.name ?? 'المنزل'} sub={d.partner ? `أنت و${d.partner.display_name}` : 'أنت لحالك · ادعُ شخص يشاركك'} to="home" />
    </div>
    <div className="sx-c">
      <Row icon={<I.Bell />} tone="go" title="التنبيهات والذكاء" sub="صوت الانتهاء، التذكير، وقراءة الكيس" to="alerts" />
      <Row icon={<I.Help />} tone="gy" title="المساعدة والخصوصية" sub="كيف يشتغل، ووين تنحفظ بياناتك" to="help" />
    </div>
    <div className="sx-c red"><button type="button" className="sx-r" onClick={async () => { if (await ask({ title: 'تسجيل الخروج؟', text: 'وصفاتك وتقييماتك محفوظة في حسابك، وترجع لك لما تدخل مرة ثانية.', yes: 'خروج' })) void d.signOut(); }}><span className="sx-i"><I.Out /></span><span className="grow"><b>تسجيل الخروج</b></span></button></div>
    <p className="center muted small">صُنع بحب <span style={{ color: '#C0392B' }} aria-label="حب">❤️</span> بواسطة أبو تركي</p>
    {askSheet}
  </>);
}

function Account() {
  const d = useStore(), toast = useToast(), { busy, run } = useAction();
  const [name, setName] = useState(d.me?.display_name ?? ''), [pw, setPw] = useState(false);
  const myRole = d.members.find(m => m.user_id === d.uid)?.role;
  const saveProfile = (patch: { display_name?: string; avatar?: string }) => run(async () => { const { error } = await supabase.from('profiles').update(patch).eq('id', d.uid!); if (error) throw error; await d.reload(['profiles']); }, 'تم الحفظ');
  const saveName = () => { const n = name.trim(); if (n && n !== d.me?.display_name) void saveProfile({ display_name: n }); else if (!n) setName(d.me?.display_name ?? ''); };
  const exportData = async () => {
    const payload = {
      exportedAt: new Date().toISOString(), app: 'xBloom Lab', schema: 1, household: d.household?.name,
      members: d.profiles.map(p => ({ id: p.id, name: p.display_name })),
      coffees: d.coffees, lots: d.lots, recipes: d.recipes, versions: d.versions, brews: d.brews, tastings: d.tastings,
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
      <Field label="مدينتي"><select value={cityOf(d.prefs.city).key} onChange={e => { void d.savePrefs({ city: e.target.value }).then(() => toast('تم الحفظ')).catch(() => toast('تعذر الحفظ. جرّب مرة ثانية.', 'err')); }}>{CITIES.map(c => <option key={c.key} value={c.key}>{c.ar}</option>)}</select></Field>
      <small className="muted">عشان الشمس والقمر في ترحيب الرئيسية يمشون مع فجر مدينتك ومغربها.</small>
    </div>
    <div className="sx-c">
      <div className="sx-r"><span className="sx-i gy"><I.User /></span><span className="grow"><b>البريد</b><small className="ltr" style={{ textAlign: 'right' }}>{d.session?.user.email}</small></span></div>
      <button type="button" className="sx-r" onClick={() => setPw(true)}><span className="sx-i gr"><I.Lock /></span><span className="grow"><b>تغيير كلمة المرور</b></span><I.Chevron size={16} /></button>
      <button type="button" className="sx-r" onClick={() => void exportData()}><span className="sx-i bl"><I.Share /></span><span className="grow"><b>تنزيل نسخة من بياناتي</b><small>محاصيلكم ووصفاتكم وتقييماتكم في ملف</small></span></button>
    </div>
    {pw && <PasswordSheet onClose={() => setPw(false)} />}
  </Page>;
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const d = useStore(), toast = useToast(), email = d.session?.user.email ?? '';
  const [old, setOld] = useState(''), [next, setNext] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const save = async () => {
    if (next.length < 8) { setErr('الجديدة لازم 8 أحرف أو أكثر.'); return; }
    if (next === old) { setErr('الجديدة نفس الحالية. اختر وحدة غيرها.'); return; }
    if (!navigator.onLine) { setErr('ما فيه اتصال بالإنترنت.'); return; }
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
  const pick = (p: Prefs) => { const i = prefFor(p, 'iced'); return { dose: p.doseG, water: p.brewWaterMl, mode: p.mode, mug: p.mugMl ?? 380, iDose: i.doseG, iCup: i.cupMl, iShare: i.iceShare }; };
  const [v, setV] = useState(() => pick(d.prefs)), [st, setSt] = useState<'idle' | 'saving' | 'saved'>('idle');
  // saved half a second after the last tap, and at once when leaving the page; what arrives from the server is shown unless I am in the middle of a change
  const dirty = useRef(false), timer = useRef(0), now = useRef({ v, save: d.savePrefs }); now.current = { v, save: d.savePrefs };
  const flush = async (last = false) => {
    window.clearTimeout(timer.current); if (!dirty.current) return; dirty.current = false;
    const x = now.current.v; if (!last) setSt('saving');
    try { await now.current.save({ doseG: x.dose, brewWaterMl: x.water, ratio: Math.round(x.water / x.dose * 10) / 10, mode: x.mode, mugMl: x.mug, iced: { doseG: x.iDose, cupMl: x.iCup, iceShare: x.iShare } }); if (!last) setSt('saved'); }
    catch { if (!last) setSt('idle'); toast('تعذر الحفظ. جرّب مرة ثانية.', 'err'); }
  };
  const set = (p: Partial<typeof v>) => { now.current.v = { ...now.current.v, ...p }; setV(now.current.v); dirty.current = true; setSt('idle'); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 500); };
  useEffect(() => { if (!dirty.current) setV(pick(d.prefs)); }, [JSON.stringify(d.prefs)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { void flush(true); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const hot = tab === 'hot', hotMl = Math.round(v.iCup * (1 - v.iShare)), ice = v.iCup - hotMl;
  const s = hot ? strengthOf(v.water / v.dose) : strengthOf(v.iCup / v.iDose), G = SAFE.doseG;
  const line = (title: string, sub: string, ctl: ReactNode) => <div className="sx-s"><span className="grow"><b>{title}</b><small>{sub}</small></span>{ctl}</div>;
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
      {line('سعة كوبك', 'عشان ما يفيض', <Stepper label="سعة الكوب" unit="ml" value={v.mug} step={10} lo={100} hi={1000} onChange={mug => set({ mug })} />)}
    </div>
    <div className={`sx-n ${hot ? '' : 'cold'}`}><b>{s.word} <bdi dir="ltr">(1:{s.ratio})</bdi></b>
      <p>{hot ? 'ماء أكثر يخليها أخف، وبن أكثر يخليها أثقل.' : <>الجهاز يصب <bdi dir="ltr">{hotMl} ml</bdi> ماء حار، وأنت تحط <bdi dir="ltr">{ice} g</bdi> ثلج في الإبريق قبلها.</>}</p></div>
    <label className="sx-c sx-s sx-t"><span className="grow"><b>{hot ? 'ابدأ دايمًا بالحار' : 'ابدأ دايمًا بالبارد'}</b><small>تقدر تغيّره في أي تحضير</small></span>
      <input type="checkbox" className="switch" checked={v.mode === tab} onChange={e => set({ mode: e.target.checked ? tab : hot ? 'iced' : 'hot' })} /></label>
    <div className={`autosave ${st}`} aria-live="polite">{st === 'saving' ? <><span className="spinner" />نحفظ…</> : st === 'saved' ? <><I.Check size={16} />انحفظ</> : <><I.Check size={16} />كل تغيير ينحفظ لحاله{d.partner ? '، ولك وحدك' : ''}</>}</div>
  </Page>;
}

function Device() {
  return <Page title="جهازي">
    <div className="card stack"><b>الجهاز</b><MachineTools /></div>
    <div className="card stack"><XbloomCard /></div>
    <div className="card stack"><b>العدة</b><dl className="kv" style={{ margin: 0 }}><dt>الجهاز</dt><dd>xBloom Studio</dd><dt>القمع</dt><dd>Omni Dripper 2</dd></dl><small className="muted">حسابات الوصفات مبنية على هذي العدة، وما تتغيّر حاليًا.</small></div>
  </Page>;
}

function OurHome() {
  const d = useStore(), toast = useToast(), { busy, run } = useAction();
  const [inviteUrl, setInviteUrl] = useState<string | null>(null), [house, setHouse] = useState(d.household?.name ?? '');
  const full = d.members.length >= (d.household?.max_members ?? 2);
  const saveHouse = () => { const n = house.trim(); if (!n) { setHouse(d.household?.name ?? ''); return; } if (n !== d.household?.name) void run(async () => { const { error } = await supabase.from('households').update({ name: n.slice(0, 60) }).eq('id', d.household!.id); if (error) throw error; await d.reload(); }, 'تم الحفظ'); };
  const makeInvite = () => run(async () => {
    const { data, error } = await supabase.rpc('create_invite', { p_hours: 72 }); if (error) throw error;
    const url = `${location.origin}${import.meta.env.BASE_URL}#/join/${data}`;
    setInviteUrl(url);
    const r = await shareOrCopy({ title: 'xBloom Lab', text: `انضم لمنزلنا في xBloom Lab (الرابط صالح 3 أيام ولمرة واحدة)`, url });
    if (r === 'copied') toast('تم نسخ رابط الدعوة');
  });
  const revoke = () => run(async () => { const { error } = await supabase.rpc('revoke_invites'); if (error) throw error; setInviteUrl(null); }, 'تم إلغاء الدعوة');
  return <Page title={d.household?.name ?? 'المنزل'}>
    <div className="card stack">
      {d.members.map(m => <div key={m.user_id} className="row"><Avatar p={d.profileOf(m.user_id)} /><span className="grow">{d.profileOf(m.user_id)?.display_name}{m.user_id === d.uid ? ' (أنت)' : ''}</span><span className="tag">{m.role === 'owner' ? 'منشئ المنزل' : 'عضو'}</span></div>)}
      <small className="muted">{full ? 'المنزل مكتمل: شخصين كحد أقصى.' : 'المنزل يكفي شخصين. تتشاركون المحاصيل والوصفات واليوميات، ولكل واحد تقييمه ومقاديره.'}</small>
    </div>
    {d.isOwner && <div className="card stack"><Field label="اسم المنزل"><input value={house} maxLength={60} enterKeyHint="done" onChange={e => setHouse(e.target.value)} onBlur={saveHouse} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></Field></div>}
    {d.isOwner && !full && <div className="card stack">
      <button className="btn primary block" disabled={busy} onClick={makeInvite}><I.Share size={18} />أرسل رابط دعوة</button>
      {inviteUrl && <><pre className="code fade-x">{inviteUrl}</pre><div className="row"><button className="btn sm grow" onClick={async () => { await copyText(inviteUrl); toast('تم النسخ'); }}>نسخ</button><button className="btn sm ghost grow" onClick={revoke}>إلغاء الدعوة</button></div></>}
      <small className="muted">الرابط لمرة وحدة، وينتهي بعد 3 أيام. إنشاء رابط جديد يلغي السابق.</small></div>}
  </Page>;
}

function Alerts() {
  const d = useStore(), toast = useToast(), sound = d.prefs.doneSound !== false;
  const labOn = useLabEnabled();
  const push = import.meta.env.VITE_PUSH === '1';
  return <>
    <div className="card stack"><label className="row between" style={{ cursor: 'pointer' }}><b>صوت لما تخلص القهوة</b><input type="checkbox" className="switch" checked={sound} onChange={e => { void d.savePrefs({ doneSound: e.target.checked }).catch(() => toast('تعذر الحفظ. جرّب مرة ثانية.', 'err')); }} /></label>
      <p className="muted small" style={{ margin: 0 }}>نغمة هادية وقت التحضير المباشر، والتطبيق مفتوح. إذا الجوال على الصامت ممكن ما تسمعها.</p>
      <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => void chime().then(ok => { if (!ok) toast('المتصفح ما سمح بالصوت.', 'err'); })}><I.Play size={16} />اسمعها</button></div>
    <div className="card stack"><b>تذكير التقييم</b><p className="muted small" style={{ margin: 0 }}>بعد التحضير بربع ساعة تقريبًا، يطلع لك «ينتظرك» في الرئيسية عشان تقيّم كوبك.</p>{push && <PushToggle />}</div>
    <div className="card stack"><div className="row between"><b>الذكاء الاصطناعي</b><span className={`tag ${labOn ? 'ok' : ''}`}>{labOn ? 'شغّال' : 'غير مفعّل'}</span></div>
      <p className="muted small" style={{ margin: 0 }}>{labOn ? 'يقرأ صورة الكيس ويعبّي بيانات المحصول، ويقترح تحسين بسيط للوصفة. الباقي كله يشتغل بدونه.' : 'يحتاج مفتاح من صاحب التطبيق. كل شيء ثاني يشتغل بدونه.'}</p></div>
  </>;
}

const HELP: [string, ReactNode][] = [
  ['كيف أبدأ؟', <>أضف محصولك من «قهوتنا» (صورة الكيس تكفي)، ثم اضغط «حضّر» واختر الطريقة. بعد ما تشرب، قيّم الكوب، والتطبيق يعدّل الوصفة الجاية على ذوقك.</>],
  ['ليش ما يتصل بجهازي؟', <>التحضير المباشر يحتاج متصفح يدعم البلوتوث. في الآيفون: افتح التطبيق من Portal أو Bluefy، لأن سفاري ما يدعمه. في الأندرويد: كروم. وتأكد إن تطبيق xBloom الرسمي مقفول.</>],
  ['ما عندي متصفح بلوتوث؟', <>اربط حساب xBloom من «جهازي»، والتطبيق يرسل الوصفة لتطبيقهم الرسمي وتحضّرها منه. أو انسخ الإعدادات وعبّها بنفسك.</>],
  ['وش معنى النسبة 1:16؟', <>كل جرام بن يقابله 16 جرام ماء. رقم أصغر يعني قهوة أثقل، ورقم أكبر يعني أخف.</>],
  ['الميزان ما يقرأ؟', <>شيل كل شيء عن المنصة وانتظر لين يطلع 0.0، ثم حط الكوب واضغط «صفّر». إذا استمر، انسخ «تقرير الجهاز» من «جهازي».</>],
];
const PRIVACY: [string, ReactNode][] = [
  ['وين تنحفظ بياناتي؟', <>في قاعدة بيانات التطبيق على خدمة Supabase. ما يشوفها داخل التطبيق إلا أعضاء منزلك. وصاحب التطبيق يدير القاعدة، فيقدر تقنيًا يوصل لها.</>],
  ['كلمة مرور xBloom؟', <>تُرسل مرة وحدة لتسجيل الدخول في xBloom وما تنحفظ. نحفظ جلسة الدخول بس، وتقدر تفصلها متى ما تبي. والتطبيق غير تابع لشركة xBloom.</>],
  ['صور الأكياس؟', <>تنحفظ لمنزلك فقط. ولما تستخدم القراءة التلقائية، تُرسل الصورة لخدمة Claude من Anthropic عشان تقرأ المكتوب عليها.</>],
  ['موقعي؟', <>ما نقرأ موقع جوالك. المدينة تختارها بنفسك، ونستخدمها للترحيب بس.</>],
];
function Help() {
  const list = (title: string, xs: [string, ReactNode][]) => <><div className="section-t">{title}</div><div className="sx-c">{xs.map(([q, a]) => <details key={q} className="sx-q"><summary><b>{q}</b><I.Chevron size={16} /></summary><p>{a}</p></details>)}</div></>;
  return <>{list('المساعدة', HELP)}{list('الخصوصية', PRIVACY)}</>;
}
