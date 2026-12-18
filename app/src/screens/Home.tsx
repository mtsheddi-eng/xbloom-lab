import { isOriginal, sourceOf, sourceWord } from '../domain/source';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { launchRot, rankRecipesForCoffee, suggestCoffee, VERDICT_AR } from '../lib/insights';
import { Avatar, go, useToast } from '../ui/kit';
import { enablePush, pushState, type PushState } from '../lib/push';
import * as I from '../ui/icons';
import { PendingBrewCard, TastingSheet } from './Brew';
import { baseName } from './Recipes';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { useSignedUrl } from '../lib/photos';
import { machine, useMachine } from '../machine/store';
import { toRate, pendingMine } from '../lib/homeTasks';
import type { Brew, Coffee } from '../lib/supabase';
import { hideRating } from '../lib/rateHide';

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
  if ('bluetooth' in navigator) return null;   // Bluetooth browsers have no push: the in-app reminder below does the job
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

/** the recipe «حضّرها» goes to for this coffee and way (hot / iced): my best saved one of that way, or none (then the lab) */
function targetFor(d: ReturnType<typeof useStore>, uid: string, cid: string, mode: 'hot' | 'iced') {
  return rankRecipesForCoffee(d, uid, cid, mode).find(x => x.recipe.current_version_id && (x.recipe.mode ?? 'hot') === mode)?.recipe ?? null;
}
const afterDash = (t: string) => { const p = t.split(/\s+[—–-]\s+/); return p.length > 1 ? p.slice(1).join(' — ') : t; };
/** «اليوم 7:40 ص» / «أمس 9:15 م» / «قبل 3 أيام» */
function dayTime(iso: string) {
  const t = new Date(iso), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1);
  const hm = t.toLocaleTimeString('ar-u-nu-latn', { hour: 'numeric', minute: '2-digit', hour12: true });
  if (t.toDateString() === n.toDateString()) return `اليوم ${hm}`;
  if (t.toDateString() === y.toDateString()) return `أمس ${hm}`;
  const days = Math.max(2, Math.round((n.getTime() - t.getTime()) / 86400000));
  return days <= 10 ? `قبل ${days} ${days <= 10 ? 'أيام' : 'يوم'}` : t.toLocaleDateString('ar-u-nu-latn', { day: 'numeric', month: 'long' });
}
const Stars = ({ n, size = 14 }: { n: number; size?: number }) => <span className="hs-st" aria-label={`${n} من 3`}>{[0, 1, 2].map(i => <i key={i} className={i < n ? 'on' : ''}><I.Star size={size} filled={i < n} /></i>)}</span>;
const STARS = { needs_work: 1, ok: 2, great: 3 } as const;
const VERDICT_OF = ['needs_work', 'ok', 'great'] as const;

/** «قهوة اليوم»: the bag photo whole (its own blurred copy fills the card), the way (last one I used for this coffee) and «حضّرها» */
function TodayCard({ c, reason }: { c: Coffee; reason: string }) {
  const d = useStore();
  const uid = d.uid!;
  const url = useSignedUrl(c.photo_paths?.[0]);
  const has = !!c.photo_paths?.length;
  // the frame takes the photo's own shape (portrait bag, square shot, landscape) inside a 124×138 box: the whole photo, no bands, no crop
  const [ratio, setRatio] = useState<number | null>(null);
  const frame = url && ratio ? (ratio >= 124 / 138 ? { width: 124, height: Math.round(124 / ratio) } : { width: Math.round(138 * ratio), height: 138 }) : undefined;   // a coffee with a photo keeps the photo layout while it loads (no flip from the light card to the photo)
  const o = originOf(c);
  const [mode, setMode] = useState<'hot' | 'iced'>(() => d.prefs.lastBrew?.[c.id]?.mode ?? d.prefs.mode);
  useEffect(() => { setMode(d.prefs.lastBrew?.[c.id]?.mode ?? d.prefs.mode); }, [c.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const t = targetFor(d, uid, c.id, mode);
  const v = t ? d.versions.find(x => x.id === t.current_version_id) : undefined;
  const go2 = () => go(t ? `brew?recipe=${t.id}` : `brew?coffee=${c.id}&brew=${mode}&way=lab`);
  const why = reason.split(' · ')[0].replace('أعجبتك في تجاربك السابقة', 'أعجبتك في تجاربك');
  return <div className="tc">
    <div className={`tc-top${has ? '' : ' plain'}`}>
      {url && <div className="tc-bg" style={{ backgroundImage: `url(${url})` }} />}
      <span className="tc-tag">قهوة اليوم</span>
      <button type="button" className="tc-bag" style={frame} aria-label={`صفحة ${c.name}`} onClick={() => go(`coffee/${c.id}`)}>{url ? <img src={url} alt="" onLoad={e => { const im = e.currentTarget; if (im.naturalWidth && im.naturalHeight) setRatio(im.naturalWidth / im.naturalHeight); }} /> : !has && <I.BagArt seed={c.id} size={64} />}</button>
      <div className="tc-info">
        <small>{o && <span className="tc-fl"><Flag code={o.code} size={26} /></span>}{c.process?.trim() || o?.ar || c.country?.trim() || ''}</small>
        <b dir="auto">{baseName(c.name)}</b>
        {c.roaster?.trim() && <em dir="auto">{c.roaster.trim()}</em>}
        {why && <span className="tc-why"><I.Check size={13} strokeWidth={2.6} />{why}</span>}
      </div>
    </div>
    <div className="tc-go">
      <div className="tc-to">{t ? <>الوصفة: <b dir="auto">{afterDash(t.title)}</b>{v && <> · <bdi dir="ltr">{v.params.doseG} g</bdi></>}</> : <>ما عندك وصفة {mode === 'iced' ? 'باردة' : 'حارة'} له · نبتكر لك وحدة</>}</div>
      <div className="tc-row">
        <div className="tc-seg" role="radiogroup" aria-label="حار أو بارد">
          <button type="button" role="radio" aria-checked={mode === 'hot'} className={mode === 'hot' ? 'on h' : ''} onClick={() => setMode('hot')}>حار</button>
          <button type="button" role="radio" aria-checked={mode === 'iced'} className={mode === 'iced' ? 'on c' : ''} onClick={() => setMode('iced')}>بارد</button>
        </div>
        <button type="button" className="tc-brew" onClick={go2}>حضّرها</button>
      </div>
    </div>
  </div>;
}

/** «يوميات البيت»: the last 4 cups either of us brewed, each its own card (who, when, coffee, way, dose, the brewer's stars and note) */
function Journal() {
  const d = useStore();
  const items = useMemo(() => d.brews.filter(b => b.status === 'brewed').sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 4).flatMap(b => {
    const r = d.recipes.find(x => x.id === b.recipe_id); if (!r) return [];
    const c = r.coffee_id ? d.coffees.find(x => x.id === r.coffee_id) : undefined;
    const v = d.versions.find(x => x.id === b.recipe_version_id);
    const t = d.tastings.find(x => x.brew_session_id === b.id && x.user_id === b.created_by);
    return [{ b, r, c, mode: (v?.params.mode ?? r.mode ?? 'hot') as string, t }];
  }), [d.brews, d.recipes, d.coffees, d.versions, d.tastings]);
  const rail = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  if (!items.length) return null;
  const onScroll = () => { const el = rail.current; if (!el) return; const w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1; setAt(Math.min(items.length - 1, Math.round(Math.abs(el.scrollLeft) / (w + 12)))); };
  return <>
    <div className="h-lbl">يوميات البيت</div>
    <div className="jr" ref={rail} onScroll={onScroll} data-noswipe>
      {items.map(({ b, r, c, mode, t }) => { const p = d.profileOf(b.created_by), o = c ? originOf(c) : null, me = b.created_by === d.uid;
        return <div key={b.id} className="jc">
          <div className="jc-top"><Avatar p={p} lg /><div><b>{me ? 'أنت' : p?.display_name ?? '—'}</b><small>{dayTime(b.created_at)}</small></div></div>
          {(() => { const cn = c ? baseName(c.name) : '', rn = afterDash(r.title).trim(), big = rn && rn !== cn ? rn : cn || r.title;
            const sw = sourceWord(sourceOf(r, id => d.recipes.find(x => x.id === id))), og = isOriginal(r);
            return <div className="jc-cof">{o && <span className="tc-fl"><Flag code={o.code} size={24} /></span>}<span className="jc-nm"><b dir="auto">{big}</b>{cn && big !== cn && <small dir="auto">{cn}</small>}</span>
              {(og || sw) && <span className="jc-src">{og && <span className="rk-orig"><I.Seal size={12} />الأصلية</span>}{sw && <small>{sw}</small>}</span>}</div>; })()}
          {t?.note?.trim() && <p dir="auto">«{t.note.trim()}»</p>}
          <div className="jc-foot"><span className="jc-meta"><span className={`ph-mode ${mode === 'iced' ? 'cold' : 'hot'}`}>{mode === 'iced' ? 'بارد' : 'حار'}</span><bdi dir="ltr">{b.dose_g} g</bdi>{t ? <Stars n={STARS[t.verdict]} size={13} /> : <span className="jc-wait">ما قيّمها</span>}</span>
            <button type="button" className="jc-again" onClick={() => go(`brew?rebrew=${b.id}&go=1`)}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4h4" /></svg>حضّرها</button></div>
        </div>; })}
    </div>
    {items.length > 1 && <div className="jr-dots" aria-hidden>{items.map((x, i) => <i key={x.b.id} className={i === at ? 'on' : ''} />)}</div>}
  </>;
}

export function HomeScreen() {
  const d = useStore();
  const [rate, setRate] = useState<{ b: Brew; v?: 'great' | 'ok' | 'needs_work' } | null>(null);
  const [, bump] = useState(0);
  const uid = d.uid!;
  const m = useMachine();
  useEffect(() => { const h = setInterval(() => bump(x => x + 1), 30000); return () => clearInterval(h); }, []);
  const rateList = toRate(d, uid).slice(0, 1);
  const pending = pendingMine(d, uid);
  const suggestion = useMemo(() => suggestCoffee(d, uid, d.prefs, launchRot), [d, uid]);
  const available = d.coffees.filter(c => !c.archived_at);
  const hr = new Date().getHours(), morning = hr >= 4 && hr < 12;
  const day = new Date().toLocaleDateString('ar', { weekday: 'long' });
  const btOn = m.supported && m.status === 'connected';

  return (<>
    <div className="hh">
      <div className="hh-g"><small>{morning ? <I.Sun size={20} /> : <I.Moon size={18} />}{morning ? 'صباح الخير' : 'مساء الخير'} · {day}</small><h1>{d.me?.display_name}</h1></div>
      {m.supported && <button type="button" className={`hh-b${btOn ? ' on' : ''}`} aria-label={btOn ? 'الجهاز متصل' : 'اتصل بالجهاز'} onClick={() => { if (!btOn) void machine.connect(false); }}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 7l10 10-5 4V3l5 4L7 17" /></svg></button>}
      <button type="button" className="hh-b" aria-label="الإعدادات" onClick={() => go('settings')}><I.Gear size={21} /></button>
    </div>

    {import.meta.env.VITE_PUSH === '1' && <PushPrompt />}
    {(rateList.length > 0 || pending.length > 0) && <div className="h-lbl">ينتظرك</div>}
    {rateList.map(b => { const r = d.recipes.find(x => x.id === b.recipe_id); const c = r?.coffee_id ? d.coffees.find(x => x.id === r.coffee_id) : undefined;
      return <div key={b.id} className="ht">
        <span className="ht-ic"><I.Star size={22} filled /></span>
        <div className="grow"><b dir="auto">كيف طلعت {c ? `${baseName(c.name)} · ${afterDash(r!.title)}` : r?.title ?? 'قهوتك'}؟</b>
          <div className="ht-stars" role="radiogroup" aria-label="قيّمها">{[0, 1, 2].map(i => <button key={i} type="button" aria-label={VERDICT_AR[VERDICT_OF[i]]} onClick={() => setRate({ b, v: VERDICT_OF[i] })}><I.Star size={26} /></button>)}</div></div>
        <button type="button" className="ht-x" aria-label="ألغِ التذكير" onClick={() => { hideRating(b.id); bump(x => x + 1); }}><I.Close size={16} /></button>
      </div>; })}
    {pending.map(b => <PendingBrewCard key={b.id} brew={b} onConfirmed={x => setRate({ b: x })} />)}

    {suggestion ? <>
        {(rateList.length > 0 || pending.length > 0) && <div className="h-gap" />}
        <TodayCard c={suggestion.coffee} reason={suggestion.reason} />
      </>
      : <div className="ht empty"><div className="grow"><b>{available.length ? 'جاهز تحضّر؟' : 'أضف أول محصول'}</b><small>{available.length ? 'اختر محصول ونبدأ.' : 'صوّر الكيس أو اكتب بياناته، ونقترح لك وصفة.'}</small></div>
        <button type="button" className="tc-brew sm" onClick={() => go(available.length ? 'brew' : 'coffees?add=1')}>{available.length ? 'حضّر' : 'أضف'}</button></div>}

    <Journal />

    {rate && <TastingSheet brew={rate.b} initialVerdict={rate.v} onClose={() => setRate(null)} />}
  </>);
}
