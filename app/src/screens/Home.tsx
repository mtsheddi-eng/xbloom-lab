import { kashida } from '../ui/kashida';
import { isOriginal } from '../domain/source';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { launchRot, rankRecipesForCoffee, suggestCoffee, VERDICT_AR } from '../lib/insights';
import { Avatar, Sheet, go, useToast } from '../ui/kit';
import { enablePush, pushState, type PushState } from '../lib/push';
import * as I from '../ui/icons';
import { PendingBrewCard, TastingSheet } from './Brew';
import { baseName } from './Recipes';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { useSignedUrl } from '../lib/photos';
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
const Stars = ({ n, size = 14 }: { n: number; size?: number }) => <span className={`hs-st s${n}`} aria-label={`${n} من 3`}>{[0, 1, 2].map(i => <i key={i} className={i < n ? 'on' : ''}><I.Star size={size} filled={i < n} /></i>)}</span>;
const STARS = { needs_work: 1, ok: 2, great: 3 } as const;
const VERDICT_OF = ['needs_work', 'ok', 'great'] as const;

/** «قهوة اليوم»: the bag photo whole (its own blurred copy fills the card), the way (last one I used for this coffee) and «حضّرها» */
// the bag photo's shape, kept for the session: coming back to home the frame is already right (no resize); it blooms in each time
const bagRatio = new Map<string, number>();
function TodayCard({ c, reason }: { c: Coffee; reason: string }) {
  const d = useStore();
  const uid = d.uid!;
  const url = useSignedUrl(c.photo_paths?.[0]);
  const has = !!c.photo_paths?.length;
  // the frame takes the photo's own shape (portrait bag, square shot, landscape) inside a 124×138 box: the whole photo, no bands, no crop
  const key = c.photo_paths?.[0] ?? '';
  const [ratio, setRatio] = useState<number | null>(() => bagRatio.get(key) ?? null);
  const frame = url && ratio ? (ratio >= 124 / 138 ? { width: 124, height: Math.round(124 / ratio) } : { width: Math.round(138 * ratio), height: 138 }) : undefined;   // a coffee with a photo keeps the photo layout while it loads (no flip from the light card to the photo)
  const o = originOf(c);
  const [mode, setMode] = useState<'hot' | 'iced'>(() => d.prefs.lastBrew?.[c.id]?.mode ?? d.prefs.mode);
  useEffect(() => { setMode(d.prefs.lastBrew?.[c.id]?.mode ?? d.prefs.mode); }, [c.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const t = targetFor(d, uid, c.id, mode);
  const v = t ? d.versions.find(x => x.id === t.current_version_id) : undefined;
  const go2 = () => go(t ? `brew?recipe=${t.id}` : `brew?coffee=${c.id}&brew=${mode}&way=lab`);
  const why = reason.split(' · ')[0].replace('أعجبتك في تجاربك السابقة', 'أعجبتك في تجاربك');
  return <div className="tc">
    <div className="tc-top plain lite">
      {url && <div className="tc-bg" style={{ backgroundImage: `url(${url})` }} />}
      <button type="button" className={`tc-bag${url && !ratio ? ' wait' : ''}${url && ratio ? ' bloom' : ''}`} style={frame} aria-label={`صفحة ${c.name}`} onClick={() => go(`coffee/${c.id}`)}>{url ? <img src={url} alt="" onLoad={e => { const im = e.currentTarget; if (im.naturalWidth && im.naturalHeight) { const r = im.naturalWidth / im.naturalHeight; bagRatio.set(key, r); setRatio(r); } }} onError={() => setRatio(r => r ?? 124 / 138)} /> : !has && <I.BagArt seed={c.id} size={64} />}</button>
      <div className="tc-info">
        <span className="tc-eb">قهوة اليوم</span>
        <b dir="auto">{baseName(c.name)}</b>
        {(o || c.process?.trim() || c.roaster?.trim() || c.country?.trim()) && <small className="tc-meta">{o && <span className="tc-fl"><Flag code={o.code} size={22} /></span>}<span className="tc-mt">{c.process?.trim() || o?.ar || c.country?.trim() || ''}{c.roaster?.trim() ? <>{(c.process?.trim() || o?.ar || c.country?.trim()) ? ' · ' : ''}<bdi className="rs" dir="auto">{c.roaster.trim()}</bdi></> : null}</span></small>}
        {why && <span className="tc-why2"><I.Check size={13} strokeWidth={2.8} />{why}</span>}
      </div>
    </div>
    <div className="tc-go">
      <div className="tc-row">
        <div className="tc-seg" role="radiogroup" aria-label="حار أو بارد">
          <button type="button" role="radio" aria-checked={mode === 'hot'} className={mode === 'hot' ? 'on h' : ''} onClick={() => setMode('hot')}>حار</button>
          <button type="button" role="radio" aria-checked={mode === 'iced'} className={mode === 'iced' ? 'on c' : ''} onClick={() => setMode('iced')}>بارد</button>
        </div>
        <button type="button" className="tc-brew two" onClick={go2}><b>حضّرها</b><small>{t ? <>{afterDash(t.title)}{v && <> · <bdi dir="ltr">{v.params.doseG} g</bdi></>}</> : 'نبتكر لك وصفة'}</small></button>
      </div>
    </div>
  </div>;
}

/** «يوميات قهوتنا»: the last 4 cups either of us brewed, each its own card (who, when, coffee, way, dose, the brewer's stars and note) */
function Journal({ onRate }: { onRate: (b: Brew, v: 'great' | 'ok' | 'needs_work') => void }) {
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
  const [full, setFull] = useState<{ who: string; text: string } | null>(null);
  if (!items.length) return null;
  const onScroll = () => { const el = rail.current; if (!el) return; const w = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 1; setAt(Math.min(items.length - 1, Math.round(Math.abs(el.scrollLeft) / (w + 12)))); };
  return <>
    <div className="h-lbl">يوميات قهوتنا</div>
    <div className="jr fade-x" ref={rail} onScroll={onScroll} data-noswipe>
      {items.map(({ b, r, c, mode, t }) => { const p = d.profileOf(b.created_by), o = c ? originOf(c) : null, me = b.created_by === d.uid;
        const cn = c ? baseName(c.name) : '', rn = afterDash(r.title).trim(), big = rn && rn !== cn ? rn : cn || r.title;
        const note = t?.note?.trim();
        // the opinion is the story: first and big; who/when/stars under it; what was brewed last and quiet
        return <div key={b.id} className="jc jc2">
          {note ? <button type="button" className="jc-q" dir="auto" onClick={() => setFull({ who: me ? 'أنت' : p?.display_name ?? '', text: note })}>{note}</button>
            : t ? <div className="jc-q none">{VERDICT_AR[t.verdict]}</div>
            : me ? <div className="jc-rate"><span>كيف طلعت؟</span><span className="jc-rs" role="radiogroup" aria-label="قيّمها">{[0, 1, 2].map(i => <button key={i} type="button" aria-label={VERDICT_AR[VERDICT_OF[i]]} onClick={() => onRate(b, VERDICT_OF[i])}><I.Star size={24} /></button>)}</span></div>
            : <div className="jc-q none wait">بانتظار رأي {p?.display_name ?? 'الثاني'}</div>}
          <div className="jc-who"><Avatar p={p} /><b>{me ? 'أنت' : p?.display_name ?? '—'}</b><span>· {dayTime(b.created_at)}</span>{t && <span className="jc-st"><Stars n={STARS[t.verdict]} size={13} /></span>}</div>
          <div className="jc-what">{o ? <span className="tc-fl"><Flag code={o.code} size={24} /></span> : <span className="tc-fl none" />}
            <span className="jc-wn"><span className="jc-t"><b dir="auto">{big}</b>{isOriginal(r) && <span className="rk-orig"><I.Seal size={13} />الأصلية</span>}</span><small>{cn && big !== cn ? <>{cn} · </> : null}<em className={mode === 'iced' ? 'c' : 'h'}>{mode === 'iced' ? 'بارد' : 'حار'}</em> · <bdi dir="ltr">{b.dose_g} g</bdi></small></span>
            <button type="button" className="jc-ag" aria-label="حضّرها مرة ثانية" onClick={() => go(`brew?rebrew=${b.id}&go=1`)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4h4" /></svg></button></div>
        </div>; })}
    </div>
    {items.length > 1 && <div className="jr-dots" aria-hidden>{items.map((x, i) => <i key={x.b.id} className={i === at ? 'on' : ''} />)}</div>}
    <Sheet open={!!full} onClose={() => setFull(null)} title={full ? `رأي ${full.who}` : ''}><p className="jc-full" dir="auto">{full?.text}</p></Sheet>
  </>;
}

export function HomeScreen() {
  const d = useStore();
  const [rate, setRate] = useState<{ b: Brew; v?: 'great' | 'ok' | 'needs_work' } | null>(null);
  const [, bump] = useState(0);
  const uid = d.uid!;
  useEffect(() => { const h = setInterval(() => bump(x => x + 1), 30000); return () => clearInterval(h); }, []);
  const rateList = toRate(d, uid).slice(0, 1);
  const pending = pendingMine(d, uid);
  const suggestion = useMemo(() => suggestCoffee(d, uid, d.prefs, launchRot), [d, uid]);
  const available = d.coffees.filter(c => !c.archived_at);
  const hr = new Date().getHours(), morning = hr >= 4 && hr < 12;
  const day = new Date().toLocaleDateString('ar', { weekday: 'long' });

  return (<>
    <div className="hh">
      <div className="hh-g"><small>{morning ? 'صباح الخير' : 'مساء الخير'} · {day}{morning ? <I.Sun size={20} /> : <I.Moon size={18} />}</small><h1 aria-label={d.me?.display_name ?? undefined}>{kashida(d.me?.display_name)}</h1></div>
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

    <Journal onRate={(b, v) => setRate({ b, v })} />

    {rate && <TastingSheet brew={rate.b} initialVerdict={rate.v} onClose={() => setRate(null)} />}
  </>);
}
