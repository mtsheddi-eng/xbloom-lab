import { useEffect, useMemo, useState } from 'react';
import { prefFor, useStore } from '../lib/store';
import { brewTarget, DESCRIPTORS, lastSuccess, launchRot, lowStock, relTime, suggestCoffee, VERDICT_AR, VERDICT_SCORE } from '../lib/insights';
import { Avatar, go, useToast } from '../ui/kit';
import { enablePush, pushState, type PushState } from '../lib/push';
import * as I from '../ui/icons';
import { CoffeeTile, Thumb } from './Coffees';
import { BrewSheet, PendingBrewCard, TastingSheet } from './Brew';
import { RecipeCard, useVersion } from './Recipes';
import { OriginLine } from '../ui/Origin';
import type { Brew } from '../lib/supabase';
import { activeConnection } from '../lib/xbloom';
import { hiddenRatings, hideRating } from '../lib/rateHide';

const PUSH_SNOOZE = 'xbl-push-snooze';

/** Asks (once in a while) to turn on the rating reminder: one tap → the system permission prompt → subscribed.
 *  If the phone already allowed notifications, it subscribes silently without showing anything. */
function PushPrompt() {
  const toast = useToast();
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [snoozed, setSnoozed] = useState(() => { try { return Date.now() - Number(localStorage.getItem(PUSH_SNOOZE) || 0) < 7 * 86400000; } catch { return false; } });
  useEffect(() => {
    let live = true;
    void (async () => {
      let s = await pushState();
      if (s === 'off' && 'Notification' in window && Notification.permission === 'granted') { try { s = await enablePush(); } catch { /* shown below */ } }
      if (live) setSt(s);
    })();
    return () => { live = false; };
  }, []);
  if (!st || snoozed || st === 'on' || st === 'unsupported' || st === 'denied') return null;
  const snooze = () => { try { localStorage.setItem(PUSH_SNOOZE, String(Date.now())); } catch { /* */ } setSnoozed(true); };
  if (st === 'needs-install') return <div className="banner info" style={{ alignItems: 'center' }}><I.Info size={18} /><span className="grow">لتصلك تنبيهات التقييم: افتح التطبيق من أيقونته على الشاشة الرئيسية.</span><button className="row-x" aria-label="إخفاء" onClick={snooze}><I.Close size={16} /></button></div>;
  const turnOn = async () => {
    setBusy(true);
    try { const r = await enablePush(); setSt(r); if (r === 'on') toast('تم تفعيل التنبيهات'); else if (r === 'denied') toast('الإشعارات محظورة. فعّلها من إعدادات الجوال.', 'err'); }
    catch { toast('ما قدرنا نفعّل التنبيهات. جرّب مرة ثانية.', 'err'); } finally { setBusy(false); }
  };
  return <div className="banner info" style={{ alignItems: 'center' }}><I.Bell size={18} /><span className="grow">فعّل التنبيهات ونذكّرك تقيّم قهوتك بعد التحضير.</span>
    <button className="btn sm primary" disabled={busy} onClick={turnOn}>{busy ? <span className="spinner" /> : 'تفعيل'}</button>
    <button className="row-x" aria-label="لاحقًا" onClick={snooze}><I.Close size={16} /></button></div>;
}

export function HomeScreen() {
  const d = useStore();
  const [quick, setQuick] = useState<string | null>(null); // recipe id brewed straight from home
  const [rebrew, setRebrew] = useState(false);
  const [rate, setRate] = useState<Brew | null>(null);
  const [, bump] = useState(0);
  const uid = d.uid!;

  const pending = d.brews.filter(b => b.status === 'pending' && Date.now() - new Date(b.created_at).getTime() < 3 * 86400000);
  const toRate = d.brews.filter(b => b.status === 'brewed' && Date.now() - new Date(b.confirmed_at ?? b.created_at).getTime() < 3 * 86400000
    && !d.tastings.some(t => t.brew_session_id === b.id && t.user_id === uid) && !hiddenRatings().includes(b.id)).slice(0, 3);
  const suggestion = useMemo(() => suggestCoffee(d, uid, d.prefs, launchRot), [d, uid]);
  const last = useMemo(() => lastSuccess(d, uid), [d, uid]);
  const lastVersion = useVersion(last?.recipe);
  const available = d.coffees.filter(c => !c.archived_at);
  const recent = d.recipes.filter(r => !r.archived_at && r.in_library !== false && r.id !== last?.recipe.id).slice(0, 3);
  const low = lowStock(d, prefFor(d.prefs, d.prefs.mode).doseG);
  const quickR = quick ? d.recipes.find(r => r.id === quick) : undefined;
  const quickV = quickR ? d.versions.find(v => v.id === quickR.current_version_id) : undefined;
  const brewCoffee = (cid: string) => { const t = brewTarget(d, uid, cid, d.prefs.mode); if (t) setQuick(t.recipe.id); else go(`brew?coffee=${cid}`); };
  // patterns from each person's tastings (moved from the old Lab page; shown only when there is one)
  const findings = useMemo(() => {
    const out: { uid: string; text: string }[] = [];
    for (const m of d.members) {
      const mine = d.tastings.filter(t => t.user_id === m.user_id);
      if (mine.length < 3) continue;
      const counts = Object.fromEntries(DESCRIPTORS.map(x => [x, mine.filter(t => t.descriptors.includes(x)).length]));
      const top = Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])[0];
      if (top) out.push({ uid: m.user_id, text: `يتكرر وصف «${top[0]}» في ${top[1]} من ${mine.length} تقييمات.` });
      const ratios: number[] = [];
      for (const t of mine.filter(t => t.verdict === 'great')) {
        const b = d.brews.find(x => x.id === t.brew_session_id); const v = b && d.versions.find(x => x.id === b.recipe_version_id);
        if (v) ratios.push(v.params.brewWaterMl / v.params.doseG);
      }
      if (ratios.length >= 2) out.push({ uid: m.user_id, text: `الممتازة عنده بنسبة بين 1:${Math.min(...ratios).toFixed(1)} و1:${Math.max(...ratios).toFixed(1)}.` });
      const avg = mine.reduce((s, t) => s + VERDICT_SCORE[t.verdict], 0) / mine.length;
      if (avg >= 2.5 && !top) out.push({ uid: m.user_id, text: `أغلب تجاربه ناجحة (${mine.filter(t => t.verdict === 'great').length} ممتازة من ${mine.length}).` });
    }
    return out.slice(0, 3);
  }, [d]);

  return (<>
    <div className="topbar">
      <div className="brand">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
        <div className="t"><b>xBloom Lab</b><span className="ellipsis">أهلًا {d.me?.display_name}</span></div>
      </div>
      <div className="row" style={{ gap: 2 }}>
        {(() => { const c = activeConnection(d, uid);
          return <button className={`tag ${c?.status === 'connected' ? 'ok' : c?.status === 'expired' ? 'warn' : ''}`} style={{ cursor: 'pointer' }} onClick={() => go('settings')} title="حالة الربط مع xBloom">
            <I.Machine size={13} />{c?.status === 'connected' ? 'xBloom متصل' : c?.status === 'expired' ? 'أعد ربط xBloom' : 'xBloom غير مربوط'}</button>; })()}
        <button className="icon-btn" aria-label="الإعدادات" onClick={() => go('settings')}><I.Gear /></button>
      </div>
    </div>

    {import.meta.env.VITE_PUSH === '1' && <PushPrompt />}
    {pending.map(b => <PendingBrewCard key={b.id} brew={b} onConfirmed={setRate} />)}
    {low.map(({ coffee }) => <div key={coffee.id} className="banner offline"><I.Alert size={18} /><span>{coffee.name}: الكمية المسجلة أقل من جرعتك</span></div>)}

    <div className="hero">
      <h2>وش نشرب اليوم؟</h2>
      {suggestion
        ? <button className="pick" onClick={() => go(`coffee/${suggestion.coffee.id}`)}>
            <Thumb c={suggestion.coffee} size="xs" />
            <div className="grow"><OriginLine c={suggestion.coffee} size={18} /><span className="cname ellipsis">{suggestion.coffee.name}</span><div className="sub ellipsis">{[suggestion.coffee.roaster, suggestion.reason].filter(Boolean).join(' · ')}</div></div>
            <I.Chevron size={18} />
          </button>
        : <p className="muted" style={{ margin: '0 0 12px', fontSize: 14 }}>{available.length ? 'ما فيه عبوة بكمية كافية. صحّح المخزون أو أضف عبوة.' : 'أضف أول محصول عشان نقترح عليك.'}</p>}
      {available.length
        ? suggestion
          ? <>
              <button className="btn big block" onClick={() => brewCoffee(suggestion.coffee.id)}><I.Dripper size={22} />{d.prefs.mode === 'iced' ? 'حضّرها باردة' : 'حضّرها'}</button>
            </>
          : <button className="btn big block" onClick={() => go('brew')}><I.Dripper size={22} />حضّر قهوة</button>
        : <button className="btn big block" onClick={() => go('coffees?add=1')}><I.Plus size={22} />أضف أول محصول</button>}
    </div>

    {available.length === 0 && d.recipes.length === 0 && <div className="card stack">
      <h3 style={{ margin: 0 }}>نبدأ؟</h3>
      <div className="steps">
        <div className="step"><div className="grow"><b>أضف محصول</b><div className="small muted">صوّر الكيس، أو الصق بياناته من مساعدك، أو اكتبها.</div></div></div>
        <div className="step"><div className="grow"><b>جهّز وصفة</b><div className="small muted">نقترح لك وحدة من بيانات المحصول، أو الصق رابط xBloom أو رد مساعدك.</div></div></div>
        <div className="step"><div className="grow"><b>حضّر وقيّم</b><div className="small muted">كل واحد يقيّم بذائقته، والتطبيق يتعلّم منكم.</div></div></div>
      </div>
      <button className="btn block" onClick={() => go('brew')}><I.Dripper size={18} />جهّز أول وصفة</button>
    </div>}

    {d.isOwner && d.members.length < 2 && <button className="list-item" onClick={() => go('settings')}>
      <span className="avatar lg"><I.Users size={20} /></span>
      <div className="grow"><b style={{ display: 'block' }}>ادعُ الطرف الثاني</b><div className="small muted">أرسل رابط دعوة من الإعدادات عشان تشاركون المحاصيل والوصفات.</div></div>
      <I.Chevron size={18} className="go" /></button>}

    {(toRate.length > 0 || (last && lastVersion)) && <div className="list-card">
      {toRate.map(b => { const r = d.recipes.find(x => x.id === b.recipe_id); return (
        <div key={b.id} className="row-item"><button className="row-main" onClick={() => setRate(b)}><span className="ri-ic warn"><I.Note size={18} /></span>
          <span className="grow"><b className="ellipsis">قيّم «{r?.title}»</b><small>حُضّرت {relTime(b.confirmed_at ?? b.created_at)}</small></span><I.Chevron size={16} className="go" /></button>
        <button className="row-x" aria-label="إخفاء هذا التذكير" title="إخفاء" onClick={() => { hideRating(b.id); bump(x => x + 1); }}><I.Close size={16} /></button></div>); })}
      {last && lastVersion && <div className="row-item">
        <span className="ri-ic ok"><I.Check size={18} /></span>
        <span className="grow"><b className="ellipsis">{last.recipe.title}</b><small>آخر وصفة نجحت معك · {VERDICT_AR[last.tasting.verdict]} · {relTime(last.tasting.created_at)}</small></span>
        <button className="btn primary sm" onClick={() => setRebrew(true)}><I.Undo size={16} />أعدها</button></div>}
    </div>}

    {available.length > 0 && <>
      <div className="section-t">محاصيلنا <button className="link-btn" onClick={() => go('coffees')}>الكل<I.Chevron size={16} /></button></div>
      <div className="hscroll">
        {available.slice(0, 10).map(c => <CoffeeTile key={c.id} c={c} />)}
        <button className="coffee-tile" style={{ boxShadow: 'none', border: '1.5px dashed var(--sand)', background: 'transparent', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, color: 'var(--primary)', fontWeight: 600 }} onClick={() => go('coffees?add=1')}>
          <I.Plus size={26} />محصول</button>
      </div>
    </>}

    {(recent.length > 0 || available.length > 0) && <>
      <div className="section-t">آخر الوصفات <button className="link-btn" onClick={() => go(recent.length ? 'recipes' : 'recipes/new')}>{recent.length ? <>الكل<I.Chevron size={16} /></> : <><I.Plus size={16} />وصفة</>}</button></div>
      {recent.length ? recent.map(r => <RecipeCard key={r.id} r={r} />)
        : <div className="card flat muted small">ما فيه وصفات بعد. اطلب وصفة من مساعدك والصقها، أو احفظ رابط.</div>}
    </>}

    {findings.length > 0 && <>
      <div className="section-t">اكتشافاتنا</div>
      {findings.map((f, k) => <div key={k} className="card flat row" style={{ gap: 10, marginBottom: 8 }}><Avatar p={d.profileOf(f.uid)} /><span className="small grow">{f.text}</span></div>)}
    </>}

    {quickR && quickV && <BrewSheet recipe={quickR} version={quickV} onClose={() => setQuick(null)} />}
    {rebrew && last && lastVersion && <BrewSheet recipe={last.recipe} version={lastVersion} onClose={() => setRebrew(false)} />}
    {rate && <TastingSheet brew={rate} onClose={() => setRate(null)} />}
  </>);
}
