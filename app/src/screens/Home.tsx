import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { brewRoute, lastSuccess, lowStock, relTime, suggestCoffee, VERDICT_AR } from '../lib/insights';
import { Avatar, Sheet, go } from '../ui/kit';
import * as I from '../ui/icons';
import { CoffeeListItem, CoffeeTile, Thumb } from './Coffees';
import { BrewSheet, PendingBrewCard, TastingSheet } from './Brew';
import { RecipeCard, useVersion } from './Recipes';
import { OriginLine } from '../ui/Origin';
import type { Brew } from '../lib/supabase';
import { activeConnection } from '../lib/xbloom';

export function HomeScreen() {
  const d = useStore();
  const [picker, setPicker] = useState(false);
  const [rebrew, setRebrew] = useState(false);
  const [rate, setRate] = useState<Brew | null>(null);
  const uid = d.uid!;

  const pending = d.brews.filter(b => b.status === 'pending' && Date.now() - new Date(b.created_at).getTime() < 3 * 86400000);
  const toRate = d.brews.filter(b => b.status === 'brewed' && Date.now() - new Date(b.confirmed_at ?? b.created_at).getTime() < 3 * 86400000
    && !d.tastings.some(t => t.brew_session_id === b.id && t.user_id === uid)).slice(0, 3);
  const suggestion = useMemo(() => suggestCoffee(d, uid, d.prefs), [d, uid]);
  const last = useMemo(() => lastSuccess(d, uid), [d, uid]);
  const lastVersion = useVersion(last?.recipe);
  const available = d.coffees.filter(c => !c.archived_at);
  const recent = d.recipes.filter(r => !r.archived_at && r.id !== last?.recipe.id).slice(0, 3);
  const low = lowStock(d, d.prefs.doseG);
  const partnerActivity = useMemo(() => {
    const t = d.tastings.filter(x => x.user_id !== uid).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    if (!t) return null;
    const brew = d.brews.find(b => b.id === t.brew_session_id);
    const r = brew && d.recipes.find(x => x.id === brew.recipe_id);
    return r ? { t, r } : null;
  }, [d, uid]);

  return (<>
    <div className="topbar">
      <div className="brand">
        <img src={`${import.meta.env.BASE_URL}icons/icon-192.png`} alt="" />
        <div className="t"><b>xBloom Lab</b><span className="ellipsis">أهلًا {d.me?.display_name}</span></div>
      </div>
      <div className="row" style={{ gap: 2 }}>
        {(() => { const c = activeConnection(d, uid);
          return <button className={`tag ${c?.status === 'connected' ? 'ok' : c?.status === 'expired' ? 'warn' : ''}`} style={{ cursor: 'pointer' }} onClick={() => go('settings')} title="حالة الربط مع xBloom">
            <I.LinkI size={13} />{c?.status === 'connected' ? 'xBloom متصل' : c?.status === 'expired' ? 'أعد ربط xBloom' : 'xBloom غير مربوط'}</button>; })()}
        <button className="icon-btn" aria-label="الإعدادات" onClick={() => go('settings')}><I.Gear /></button>
      </div>
    </div>

    {pending.map(b => <PendingBrewCard key={b.id} brew={b} onConfirmed={setRate} />)}
    {low.map(({ coffee }) => <div key={coffee.id} className="banner offline"><I.Alert size={18} /><span>{coffee.name}: الكمية المسجلة أقل من جرعتك</span></div>)}

    <div className="hero">
      <h2>وش نشرب اليوم؟</h2>
      {suggestion
        ? <button className="pick" onClick={() => go(`coffee/${suggestion.coffee.id}`)}>
            <Thumb c={suggestion.coffee} size="xs" />
            <div className="grow"><OriginLine c={suggestion.coffee} size={18} /><span className="cname ellipsis">{suggestion.coffee.name}</span><div className="sub ellipsis">{suggestion.reason}</div></div>
            <I.Chevron size={18} />
          </button>
        : <p className="muted" style={{ margin: '0 0 12px', fontSize: 14 }}>{available.length ? 'ما فيه عبوة بكمية كافية. صحّح المخزون أو أضف عبوة.' : 'أضف أول محصول عشان نقترح عليك.'}</p>}
      {available.length
        ? suggestion
          ? <>
              <button className="btn big block" onClick={() => go(brewRoute(d, uid, suggestion.coffee.id))}><I.Cup size={22} />حضّرها</button>
              <button className="link-btn" style={{ width: '100%', justifyContent: 'center', marginTop: 6, color: '#F8F5EF' }} onClick={() => setPicker(true)}>أو اختر محصول ثاني</button>
            </>
          : <button className="btn big block" onClick={() => setPicker(true)}><I.Cup size={22} />حضّر قهوة</button>
        : <button className="btn big block" onClick={() => go('coffees?add=1')}><I.Plus size={22} />أضف أول محصول</button>}
    </div>

    {available.length === 0 && d.recipes.length === 0 && <div className="card stack">
      <h3 style={{ margin: 0 }}>نبدأ؟</h3>
      <div className="steps">
        <div className="step"><div className="grow"><b>أضف محصول</b><div className="small muted">صوّر الكيس، أو الصق بياناته من مساعدك، أو اكتبها.</div></div></div>
        <div className="step"><div className="grow"><b>أضف وصفة</b><div className="small muted">اطلبها من ChatGPT أو Claude والصقها، أو احفظ رابط xBloom.</div></div></div>
        <div className="step"><div className="grow"><b>حضّر وقيّم</b><div className="small muted">كل واحد يقيّم بذائقته، والتطبيق يتعلّم منكم.</div></div></div>
      </div>
      <button className="btn block" onClick={() => go('recipes/new')}><I.Plus size={18} />أضف وصفة</button>
    </div>}

    {d.isOwner && d.members.length < 2 && <button className="list-item" onClick={() => go('settings')}>
      <span className="avatar lg"><I.Users size={20} /></span>
      <div className="grow"><b style={{ display: 'block' }}>ادعُ الطرف الثاني</b><div className="small muted">أرسل رابط دعوة من الإعدادات عشان تشاركون المحاصيل والوصفات.</div></div>
      <I.Chevron size={18} className="go" /></button>}

    {toRate.length > 0 && <>
      <div className="section-t">كيف طلعت؟</div>
      {toRate.map(b => { const r = d.recipes.find(x => x.id === b.recipe_id); return (
        <button key={b.id} className="list-item" onClick={() => setRate(b)}><span className="avatar lg" style={{ background: 'var(--warn-bg)', color: 'var(--warn)' }}><I.Note size={20} /></span>
          <div className="grow"><b className="ellipsis" style={{ display: 'block' }}>{r?.title}</b><div className="small muted">حُضّرت {relTime(b.confirmed_at ?? b.created_at)} — قيّمها</div></div><I.Chevron size={18} className="go" /></button>); })}
    </>}

    {last && lastVersion && <>
      <div className="section-t">آخر وصفة نجحت معك</div>
      <div className="card row" style={{ gap: 12 }}>
        <div className="grow"><b className="ellipsis" style={{ display: 'block' }}>{last.recipe.title}</b>
          <div className="small muted">{VERDICT_AR[last.tasting.verdict]} · {relTime(last.tasting.created_at)} · <span className="num">{lastVersion.params.doseG}</span> غ</div></div>
        <button className="btn primary sm" onClick={() => setRebrew(true)}><I.Undo size={16} />أعدها</button>
      </div>
    </>}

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

    {partnerActivity && <div className="card flat row" style={{ marginTop: 6, gap: 10 }}>
      <Avatar p={d.profileOf(partnerActivity.t.user_id)} />
      <span className="small grow">جرّب{d.profileOf(partnerActivity.t.user_id)?.display_name ? ` ${d.profileOf(partnerActivity.t.user_id)!.display_name}` : ''} «{partnerActivity.r.title}» — {VERDICT_AR[partnerActivity.t.verdict]}{partnerActivity.t.stars ? ` ${partnerActivity.t.stars}/5` : ''}</span>
      <span className="small muted">{relTime(partnerActivity.t.created_at)}</span>
    </div>}

    <Sheet open={picker} onClose={() => setPicker(false)} title="اختر المحصول">
      {available.map(c => <CoffeeListItem key={c.id} c={c} onClick={() => { setPicker(false); go(brewRoute(d, uid, c.id)); }} />)}
      <button className="link-btn" style={{ width: '100%', justifyContent: 'center' }} onClick={() => { setPicker(false); go('recipes'); }}>أو اختر من الوصفات</button>
    </Sheet>
    {rebrew && last && lastVersion && <BrewSheet recipe={last.recipe} version={lastVersion} onClose={() => setRebrew(false)} />}
    {rate && <TastingSheet brew={rate} onClose={() => setRate(null)} />}
  </>);
}
