import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { prefFor, useStore } from '../lib/store';
import { Avatar, ModeWord, avatarKeyOf, Field, Seg, back, copyText, shareOrCopy, useAction, useToast } from '../ui/kit';
import { NumInput } from './RecipeEditor';
import * as I from '../ui/icons';
import { useLabEnabled } from '../lib/lab';
import { XbloomCard } from './XbloomSettings';
import { MachineTools } from './MachineTools';
import { activeConnection } from '../lib/xbloom';
import { AVATARS, AVATAR_AR, AvatarArt } from '../ui/avatars';
import { SAFE } from '../domain/recipe';
import { ICE, ICE_PRESETS } from '../domain/brew';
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


export function SettingsScreen() {
  const labOn = useLabEnabled();
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const [name, setName] = useState(d.me?.display_name ?? '');
  const [dose, setDose] = useState(d.prefs.doseG);
  const [water, setWater] = useState(d.prefs.brewWaterMl);
  const [mode, setMode] = useState(d.prefs.mode);
  const ic0 = prefFor(d.prefs, 'iced');
  const [iDose, setIDose] = useState(ic0.doseG);
  const [iCup, setICup] = useState(ic0.cupMl);
  const [iShare, setIShare] = useState(ic0.iceShare);
  const [iCustom, setICustom] = useState(false);
  // prefs arrive after the first render on a fresh load: show the saved values, never the defaults (saving those would overwrite mine)
  useEffect(() => {
    const ic = prefFor(d.prefs, 'iced');
    setDose(d.prefs.doseG); setWater(d.prefs.brewWaterMl); setMode(d.prefs.mode); setMug(d.prefs.mugMl ?? 380);
    setIDose(ic.doseG); setICup(ic.cupMl); setIShare(ic.iceShare);
  }, [JSON.stringify(d.prefs)]); // eslint-disable-line react-hooks/exhaustive-deps
  const iHot = Math.round(iCup * (1 - iShare)), iIce = iCup - Math.round(iCup * (1 - iShare));
  const [mug, setMug] = useState(d.prefs.mugMl ?? 380);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const xbOn = activeConnection(d, d.uid)?.status === 'connected';
  const myRole = d.members.find(m => m.user_id === d.uid)?.role;
  const full = d.members.length >= (d.household?.max_members ?? 2);

  const saveProfile = (patch: { display_name?: string; avatar?: string }) => run(async () => {
    const { error } = await supabase.from('profiles').update(patch).eq('id', d.uid!); if (error) throw error; await d.reload(['profiles']);
  }, 'تم الحفظ');
  // preferences save themselves (no «حفظ» button): a short pause after the last change, only valid values, only when something changed
  const [prefSt, setPrefSt] = useState<'idle' | 'saving' | 'saved' | 'bad'>('idle');
  useEffect(() => {
    const ic = prefFor(d.prefs, 'iced');
    const same = dose === d.prefs.doseG && water === d.prefs.brewWaterMl && mode === d.prefs.mode && mug === (d.prefs.mugMl ?? 380) && iDose === ic.doseG && iCup === ic.cupMl && Math.abs(iShare - ic.iceShare) < 1e-6;
    if (same) return;
    const ok = [dose, iDose].every(g => g >= SAFE.doseG.min && g <= SAFE.doseG.max) && water > 0 && iCup > 0 && mug > 0;
    if (!ok) { const tb = window.setTimeout(() => setPrefSt('bad'), 1600); setPrefSt('idle'); return () => window.clearTimeout(tb); }
    const t = window.setTimeout(async () => {
      setPrefSt('saving');
      try { await d.savePrefs({ doseG: dose, brewWaterMl: water, ratio: Math.round(water / dose * 10) / 10, mode, mugMl: mug, iced: { doseG: iDose, cupMl: iCup, iceShare: iShare } }); setPrefSt('saved'); }
      catch { setPrefSt('idle'); toast('تعذر الحفظ. جرّب مرة ثانية.', 'err'); }
    }, 900);
    return () => window.clearTimeout(t);
  }, [dose, water, mode, mug, iDose, iCup, iShare]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveName = () => { const n = name.trim(); if (n && n !== d.me?.display_name) void saveProfile({ display_name: n }); else if (!n) setName(d.me?.display_name ?? ''); };
  const makeInvite = () => run(async () => {
    const { data, error } = await supabase.rpc('create_invite', { p_hours: 72 }); if (error) throw error;
    const url = `${location.origin}${import.meta.env.BASE_URL}#/join/${data}`;
    setInviteUrl(url);
    const r = await shareOrCopy({ title: 'xBloom Lab', text: `انضمي لمنزلنا في xBloom Lab (الرابط صالح 3 أيام ولمرة واحدة)`, url });
    if (r === 'copied') toast('تم نسخ رابط الدعوة');
  });
  const revoke = () => run(async () => { const { error } = await supabase.rpc('revoke_invites'); if (error) throw error; setInviteUrl(null); }, 'تم إلغاء الدعوة');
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

  return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('home')}><I.Back /></button><h1 className="grow">الإعدادات</h1></div>

    <details className="card set">
      <summary><b>ملفي</b><span className="set-sum"><Avatar p={d.me} />{d.me?.display_name}</span><I.Chevron size={18} /></summary>
      <div className="stack set-body">

      <div className="row"><Avatar p={d.me} lg /><div className="grow"><b>{d.me?.display_name}</b><div className="muted small ltr" style={{ textAlign: 'right' }}>{d.session?.user.email}</div></div></div>
      <div>
        <div className="muted small" style={{ marginBottom: 8 }}>صورتي</div>
        <div className="avatar-pick" role="radiogroup" aria-label="صورتي">
          {AVATARS.map(k => <button key={k} type="button" role="radio" aria-checked={avatarKeyOf(d.me, myRole) === k} aria-label={AVATAR_AR[k]} disabled={busy}
            onClick={() => saveProfile({ avatar: k })}><AvatarArt k={k} size={48} /></button>)}
        </div>
      </div>
      <Field label="اسمي"><input value={name} maxLength={40} enterKeyHint="done" onChange={e => setName(e.target.value)} onBlur={saveName} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></Field>
      </div>
    </details>
    <details className="card set">
      <summary><b>تفضيلات التحضير</b><span className="set-sum">{d.prefs.mode === 'iced' ? <>أفضّل <ModeWord m="iced" /></> : <>أفضّل <ModeWord m="hot" /></>}</span><I.Chevron size={18} /></summary>
      <div className="stack set-body">

      <div className="muted small">أفضّل عادةً</div>
      <div className={`mode-seg ${mode === 'iced' ? 'is-iced' : 'is-hot'}`}><Seg value={mode} onChange={setMode} options={[['hot', 'حار'], ['iced', 'بارد']]} label="أفضّل عادةً" /></div>
      <p className="muted small" style={{ margin: 0 }}>نبدأ فيه الاقتراحات و«حضّر» من الرئيسية، وتقدر تغيّره في كل تحضير.</p>

      <div className="pref-block hot"><b><I.Flame size={16} /> الحار</b>
        <div className="grid2">
          <Field label="البن (g)"><NumInput value={dose} onChange={setDose} /></Field>
          <Field label="الماء (ml)"><NumInput value={water} onChange={setWater} /></Field>
        </div>
        <div className="row between small"><span className="muted">النسبة</span><span className="num">1:{dose > 0 ? Math.round(water / dose * 10) / 10 : '—'}</span></div>
      </div>

      <div className="pref-block iced"><b><I.Snow size={16} /> البارد</b>
        <div className="grid2">
          <Field label="البن (g)"><NumInput value={iDose} onChange={setIDose} /></Field>
          <Field label="إجمالي الماء والثلج"><NumInput value={iCup} onChange={setICup} /></Field>
        </div>
        <div className="muted small">توزيع الماء الحار / الثلج</div>
        <div className="split-opts" role="group" aria-label="توزيع الماء والثلج">
          {ICE_PRESETS.map(v => <button key={v} type="button" className="chip sm" aria-pressed={!iCustom && Math.abs(iShare - v) < 0.01} onClick={() => { setICustom(false); setIShare(v); }}><span className="num">{Math.round((1 - v) * 100)}/{Math.round(v * 100)}</span></button>)}
          <button type="button" className="chip sm" aria-pressed={iCustom || !ICE_PRESETS.some(v => Math.abs(iShare - v) < 0.01)} onClick={() => setICustom(true)}>مخصص</button>
        </div>
        {(iCustom || !ICE_PRESETS.some(v => Math.abs(iShare - v) < 0.01)) && <div className="row between small"><span className="muted">الثلج <b className="num">{Math.round(iShare * 100)}٪</b></span>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="icon-btn soft sm" aria-label="ثلج أقل" disabled={iShare <= ICE.min + 1e-6} onClick={() => setIShare(Math.round((iShare - ICE.step) * 20) / 20)}><I.Minus size={18} /></button>
            <button type="button" className="icon-btn soft sm" aria-label="ثلج أكثر" disabled={iShare >= ICE.max - 1e-6} onClick={() => setIShare(Math.round((iShare + ICE.step) * 20) / 20)}><I.Plus size={18} /></button></div></div>}
        {iDose > 0 && iCup > 0 && <div className="split">
          <div className="part hotw"><I.Flame size={16} /><span><bdi dir="ltr"><b className="num">{iHot}</b> ml</bdi></span><small>ماء حار — يصبه الجهاز</small></div>
          <div className="part ice"><I.Snow size={16} /><span><bdi dir="ltr"><b className="num">{iIce}</b> g</bdi></span><small>ثلج — في السيرفر</small></div>
        </div>}
        <div className="row between small"><span className="muted">نسبة التحضير</span><span className="num">1:{iDose > 0 ? Math.round(iCup / iDose * 10) / 10 : '—'}</span></div>
      </div>
      <Field label="سعة المق (ml)"><NumInput value={mug} onChange={setMug} /></Field>
      <p className="muted small">الكمية في الكوب أقل من ماء التحضير لأن البن والفلتر يحتفظان بجزء منه.</p>
      <div className={`autosave ${prefSt}`} aria-live="polite">{prefSt === 'saving' ? <><span className="spinner" />نحفظ…</> : prefSt === 'saved' ? <><I.Check size={16} />انحفظ · إعدادات {d.partner?.display_name ?? 'الطرف الآخر'} ما تتغير</> : prefSt === 'bad' ? <><I.Alert size={16} />الجرعة لازم تكون {SAFE.doseG.min}–{SAFE.doseG.max} g، وما ينحفظ قبلها</> : 'أي تغيير ينحفظ تلقائيًا'}</div>
      </div>
    </details>
    <details className="card set">
      <summary><b>المنزل: {d.household?.name}</b><span className="set-sum">{d.members.length} {d.members.length === 1 ? 'عضو' : 'أعضاء'}</span><I.Chevron size={18} /></summary>
      <div className="stack set-body">

      {d.members.map(m => <div key={m.user_id} className="row"><Avatar p={d.profileOf(m.user_id)} /><span className="grow">{d.profileOf(m.user_id)?.display_name}{m.user_id === d.uid ? ' (أنت)' : ''}</span><span className="tag">{m.role === 'owner' ? 'منشئ المنزل' : 'عضو'}</span></div>)}
      {d.isOwner && !full && <>
        <button className="btn primary block" disabled={busy} onClick={makeInvite}>إرسال رابط دعوة</button>
        {inviteUrl && <div className="stack"><pre className="code fade-x">{inviteUrl}</pre>
          <div className="row"><button className="btn sm grow" onClick={async () => { await copyText(inviteUrl); toast('تم النسخ'); }}>نسخ</button><button className="btn sm ghost grow" onClick={revoke}>إلغاء الدعوة</button></div></div>}
        <p className="muted small" style={{ margin: 0 }}>الرابط لمرة وحدة، وينتهي بعد 3 أيام. إنشاء رابط جديد يلغي السابق.</p>
      </>}
      {full && <p className="muted small">المنزل مكتمل (عضوان).</p>}
      </div>
    </details>
    <details className="card set">
      <summary><b>الأدوات المنزلية</b><span className="set-sum">xBloom Studio · Omni</span><I.Chevron size={18} /></summary>
      <div className="stack set-body">

      <dl className="kv"><dt>الجهاز</dt><dd>xBloom Studio</dd><dt>القمع</dt><dd>Omni Dripper 2</dd></dl>
      </div>
    </details>
    <details className="card set">
      <summary><b>الربط والذكاء</b><span className="set-sum">{xbOn ? 'xBloom مربوط' : 'xBloom غير مربوط'}</span><I.Chevron size={18} /></summary>
      <div className="stack set-body">

      {import.meta.env.VITE_PUSH === '1' && <><PushToggle />
      <hr style={{ border: 0, borderTop: 'var(--line)', margin: '14px 0' }} /></>}
      <XbloomCard />
      <hr style={{ border: 0, borderTop: 'var(--line)', margin: '14px 0' }} />
      <div className="row between"><b>المختبر الذكي</b><span className={`tag ${labOn ? 'ok' : ''}`}>{labOn ? 'مفعّل' : 'غير مفعّل'}</span></div>
      <p className="muted small" style={{ margin: 0 }}>{labOn ? 'يقرأ صورة الكيس ويعبّي بيانات المحصول، ويقترح تحسين بسيط للوصفة بزر «تحسين ذكي». كل شيء ثاني يشتغل بدونه.' : 'المكتبة والتحضير والتقييم كلها تشتغل بدونه.'}</p>
      </div>
    </details>
    <details className="card set">
      <summary><b>أدوات الجهاز</b><span className="set-sum">اتصال · ميزان · تشخيص</span><I.Chevron size={18} /></summary>
      <div className="stack set-body"><MachineTools /></div>
    </details>
    <details className="card set">
      <summary><b>البيانات</b><span className="set-sum">تصدير · خروج</span><I.Chevron size={18} /></summary>
      <div className="stack set-body">

      <button className="btn block" onClick={exportData}><I.Share size={18} />تصدير نسخة من بياناتنا</button>
      <button className="btn danger block" onClick={() => d.signOut()}>تسجيل الخروج</button>
      </div>
    </details>

    <p className="center muted small">صُنع بحب <span style={{ color: '#C0392B' }} aria-label="حب">❤️</span> بواسطة أبو تركي</p>
  </>);
}
