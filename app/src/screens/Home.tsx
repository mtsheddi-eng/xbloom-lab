import { GroupSwitch } from './Groups';
import { HOT_W, ICED_W } from '../lib/ar';
import { kashida } from '../ui/kashida';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { approved, launchRot, otherCoffees, rankRecipesForCoffee, ratingsByUser, relTime, steadyCoffee, suggestCoffee } from '../lib/insights';
import { Avatar, RName, Sheet, StarPick, Stars, go, useToast } from '../ui/kit';
import { enablePush, pushState, type PushState } from '../lib/push';
import * as I from '../ui/icons';
import { PendingBrewCard } from './Brew';
import { TastingSheet } from './Rate';
import { Bag } from './Shelf';
import { brewFinal } from '../lib/brewFinal';
import { baseName, LIKED, STAR_WORD, starsOf } from '../domain/taste';
import { labelOf, nextCup } from '../lib/loop';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { SlideCard } from './SlideBrew';
import { NavCup } from '../ui/navIcons';
import { todayPhoto } from '../lib/photos';
import { useBag } from '../lib/freeBag';
import { toRate, pendingMine } from '../lib/homeTasks';
import { askedTogether, pairFor } from '../lib/pair';
import { habit, type Habit } from '../lib/habit';
import type { Brew, Coffee, Recipe, Tasting } from '../lib/supabase';
import { hideRating } from '../lib/rateHide';
import { greetingAt } from '../domain/dayPart';
import { cityOf } from '../domain/cities';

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
  if (st === 'needs-install') return <div className="banner info" style={{ alignItems: 'center' }}><I.Info size={18} /><span className="grow">عشان يجيك تنبيه التقييم، افتح التطبيق من أيقونته في شاشة الجوال.</span><button className="row-x" aria-label="إخفاء" onClick={snooze}><I.Close size={16} /></button></div>;
  const turnOn = async () => {
    setBusy(true);
    try { const r = await enablePush(); setSt(r); if (r === 'on') toast('اشتغلت التنبيهات'); else if (r === 'denied') toast('التنبيهات مقفلة. شغّلها من إعدادات الجوال.', 'err'); }
    catch { toast('ما قدرنا نفعّل التنبيهات. جرّب مرة ثانية.', 'err'); } finally { setBusy(false); }
  };
  return <div className="banner info" style={{ alignItems: 'center' }}><I.Bell size={18} /><span className="grow">فعّل التنبيهات ونذكّرك تقيّم قهوتك بعد التحضير.</span>
    <button className="btn sm primary" disabled={busy} onClick={turnOn}>{busy ? <span className="spinner" /> : 'تفعيل'}</button>
    <button className="row-x" aria-label="لاحقًا" onClick={snooze}><I.Close size={16} /></button></div>;
}

/** what «حضّرها» makes of this coffee this way: mine (pinned or four stars and up), else my last cup with the change I asked for, else the best saved one, else the lab */
function targetFor(d: ReturnType<typeof useStore>, uid: string, c: Coffee, mode: 'hot' | 'iced'): { to: string; name: string; short: string } {
  const by = (n: string) => `بوصفة ${n}`;
  const mine = approved(d, uid, c.id, mode); if (mine) return { to: `brew?recipe=${mine.id}`, name: labelOf(d, mine, c), short: by(labelOf(d, mine, c)) };
  const nx = nextCup(d, uid, c.id, mode); if (nx) return { to: `brew?next=${nx.brewId}&go=1`, name: nx.words, short: nx.words.split('، ')[0] };
  const r = rankRecipesForCoffee(d, uid, c.id, mode).find(x => x.recipe.current_version_id && (x.recipe.mode ?? 'hot') === mode)?.recipe;
  return r ? { to: `brew?recipe=${r.id}`, name: labelOf(d, r, c), short: by(labelOf(d, r, c)) } : { to: `brew?coffee=${c.id}&brew=${mode}&way=lab`, name: '', short: 'وصفة جديدة' };
}
/** «اليوم 7:40 ص» / «أمس 9:15 م» / «قبل 3 أيام» */

/** «قهوة اليوم»: the bag, its name and one circle; hot or cold is asked only when the circle is touched (SlideBrew) */
const TALL = [124, 170], WIDE = [146, 146];   // the most room a photo takes: a tall one goes down beside the circle, a wide one stands above it; the card's height never changes with the photo
function TodayCard({ c, fresh, now }: { c: Coffee; fresh: boolean; now: Habit | null }) {
  const d = useStore();
  const uid = d.uid!;
  const { bag, has, late } = useBag(c, true);
  const wide = !!bag && bag.ratio > .8, [mw, mh] = wide ? WIDE : TALL, bw = bag ? Math.round(Math.min(mw - (bag.free ? 0 : 6), mh * bag.ratio)) : 0;
  const o = originOf(c);
  const last = d.prefs.lastBrew?.[c.id]?.mode ?? d.prefs.mode;
  const t = { hot: targetFor(d, uid, c, 'hot'), iced: targetFor(d, uid, c, 'iced') };
  const seen = targetFor(d, uid, c, last), mine = approved(d, uid, c.id, last), st = mine ? ratingsByUser(d, mine.id)[uid] : undefined, nx = mine ? null : nextCup(d, uid, c.id, last);
  // why this one, in one line (it steps aside while the circle says what it will make)
  const why = nx ? <>نفسها، ونغيّر شي واحد<br /><b>{nx.words}</b></> : mine && st && starsOf(st) >= LIKED ? <><b><RName t={labelOf(d, mine, c)} /></b> أعجبتك<br /><Stars n={starsOf(st)} size={15} /></> : mine ? <>معتمدتك <b><RName t={seen.name} /></b></> : fresh ? <>تجربة جديدة عليك</> : null;
  // this hour is usually two cups: one tap leads to the prep page with both chosen
  const pair = now?.kind === 'two' ? pairFor(d, uid, c, now.first) : null, lean = now?.kind === 'one' ? now.mode : undefined;
  const offer = pair && <button type="button" className="tc-two" onClick={() => go(`${pair.again ? `brew?rebrew=${pair.again}&go=1` : t[pair.first].to}&with=${pair.with}`)}>{pair.first === 'iced' ? <><I.Snow size={18} />بارد وبعده حار؟<I.Flame size={18} /></> : <><I.Flame size={18} />حار وبعده بارد؟<I.Snow size={18} /></>}</button>;
  const said = (x: { name: string; short: string }) => x.short.startsWith('بوصفة ') ? <>بوصفة <RName t={x.name} /></> : x.short;
  return <SlideCard label={`حضّر ${baseName(c.name)}: اسحبها يمين للحار أو يسار للبارد`} last={last} name={{ hot: said(t.hot), iced: said(t.iced) }} cup={<NavCup />} lean={lean} why={offer ?? why} onGo={m => go(t[m].to)}
    bag={<button type="button" className={`tc-bag${has ? '' : ' art'}${bag && late ? ' in' : ''}${wide ? ' w' : ''}`} aria-label={`صفحة ${c.name}`} onClick={() => go(`coffee/${c.id}`)}>
      {bag ? <span className={bag.free ? 'fr' : 'wh'} style={{ width: bw, height: Math.round(bw / bag.ratio), marginBottom: wide ? 18 : 0 }}><img src={bag.src} alt="" decoding="sync" draggable={false} /></span> : !has && <span className="fr"><I.BagArt seed={c.id} size={112} /></span>}</button>}>
    <span className="tc-eb">{fresh ? 'تجربة اليوم' : 'قهوة اليوم'}{now?.kind === 'one' && !fresh && <i> · {now.words}</i>}</span>
    <b dir="auto" className={baseName(c.name).length > 13 ? 'lg' : undefined}>{baseName(c.name)}</b>
    {(o || c.roaster?.trim() || c.country?.trim()) && <small className="tc-meta">{o && <span className="tc-fl"><Flag code={o.code} size={24} /></span>}<bdi>{[o ? '' : c.country?.trim(), c.roaster?.trim()].filter(Boolean).join(' · ')}</bdi></small>}
  </SlideCard>;
}

type Cup = { b: Brew; r: Recipe; c?: Coffee; mode: string; ts: Tasting[]; t?: Tasting };
const partOf = (h: number) => h < 4 ? 'الليل' : h < 7 ? 'الفجر' : h < 11 ? 'الصباح' : h < 15 ? 'الظهر' : h < 18 ? 'العصر' : h < 20 ? 'المغرب' : 'الليل';
/** «قبل 20 د»، then «اليوم الفجر»، «أمس العصر», then how many days */
const cupTime = (iso: string) => { const t = new Date(iso), n = new Date(); if (+n - +t < 3600000) return relTime(iso); const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), k = Math.round((day(n) - day(t)) / 86400000); return k === 0 ? `اليوم ${partOf(t.getHours())}` : k === 1 ? `أمس ${partOf(t.getHours())}` : k === 2 ? 'قبل يومين' : k < 11 ? `قبل ${k} أيام` : `قبل ${k} يوم`; };

/** «يوميات قهوتنا»: the last two cups either of us had, a line each: the bag, what it was and when, how it was, and whose it was. A tap opens the cup */
function Journal({ onRate }: { onRate: (b: Brew, n: number) => void }) {
  const d = useStore();
  const items = useMemo<Cup[]>(() => d.brews.filter(b => b.status === 'brewed').sort((a, b) => b.created_at.localeCompare(a.created_at)).flatMap(b => {
    const r = d.recipes.find(x => x.id === b.recipe_id); if (!r) return [];
    const cid = r.coffee_id;
    const c = cid ? d.coffees.find(x => x.id === cid) : undefined;
    const v = d.versions.find(x => x.id === b.recipe_version_id);
    const ts = d.tastings.filter(x => x.brew_session_id === b.id);
    return [{ b, r, c, mode: (v?.params.mode ?? r.mode ?? 'hot') as string, ts, t: ts.find(x => x.user_id === d.uid) ?? ts[0] }];   // either of us may rate any cup: my opinion first, else the other's
  }).slice(0, 2), [d.brews, d.recipes, d.coffees, d.versions, d.tastings, d.uid]);
  const [open, setOpen] = useState<string | null>(null), kept = useRef<Cup>();
  const cup = items.find(x => x.b.id === open); if (cup) kept.current = cup;
  if (!items.length) return null;
  return <>
    <div className="h-lbl dy-h">تجاربنا<button type="button" onClick={() => go('recipes?tab=exp')}>الكل</button></div>
    <div className="dy-l">{items.map(({ b, r, c, t }) => <button key={b.id} type="button" className="dy" onClick={() => setOpen(b.id)}>
      {c ? <Bag c={c} w={44} h={54} /> : <span className="bg-b" style={{ width: 44, height: 54 }} />}
      <span className="dy-t"><b dir="auto">{c ? baseName(c.name) : r.title}</b><small>{c && <><bdi><RName t={labelOf(d, r, c)} /></bdi><i>·</i></>}<span>{cupTime(b.created_at)}</span></small></span>
      <span className="dy-e">{t ? <><Stars n={starsOf(t)} size={14} />{t.descriptors[0] && <small>{t.descriptors[0]}</small>}</> : <em>قيّمها</em>}</span>
      <span className="dy-w" role="img" aria-label={`حضّرها ${d.profileOf(b.created_by)?.display_name ?? ''}`}><Avatar p={d.profileOf(b.created_by)} /></span></button>)}</div>
    <Sheet open={!!cup} onClose={() => setOpen(null)} title="الكوب" footer={kept.current && <button className="btn primary big block" onClick={() => { const id = kept.current!.b.id; setOpen(null); go(`brew?rebrew=${id}&go=1`); }}>عيدها</button>}>
      {kept.current && <CupBody x={kept.current} onRate={n => { setOpen(null); onRate(kept.current!.b, n); }} onMore={() => { setOpen(null); go(`exp/${kept.current!.b.id}`); }} />}</Sheet>
  </>;
}
/** one cup: what it was made with, who made it, what each of us said */
function CupBody({ x: { b, r, c, ts }, onRate, onMore }: { x: Cup; onRate: (n: number) => void; onMore: () => void }) {
  const d = useStore(), f = brewFinal(d, b.id), P = f?.params, who = d.profileOf(b.created_by);
  const iced = P?.mode === 'iced', t0 = P?.pours[0]?.temperatureC;
  return <div className="cup">
    <div className="cup-h">{c && <Bag c={c} w={84} h={104} />}<div><h3 dir="auto">{c ? baseName(c.name) : r.title}</h3>
      <div className="cup-r">{c && <bdi><RName t={labelOf(d, r, c)} /></bdi>}<span className={`ph-mode ${iced ? 'cold' : 'hot'}`}>{iced ? ICED_W : HOT_W}</span></div>
      <div className="cup-w"><Avatar p={who} /><span>{who?.display_name ?? '—'} · {cupTime(b.created_at)}</span></div></div></div>
    {P && <div className="cup-n">{([['البن', `${P.doseG} g`], ['الماء', `${P.brewWaterMl} ml`], ...(iced ? [['الثلج', `${P.iceG} g`]] : []), ...(t0 ? [['الحرارة', `${t0}°`]] : [])] as [string, string][]).map(([k, v]) => <div key={k}><b dir="ltr">{v}</b><small>{k}</small></div>)}</div>}
    {ts.map(t => <div key={t.id} className="cup-o"><Avatar p={d.profileOf(t.user_id)} /><span className="grow">{t.descriptors.join('، ') || STAR_WORD[starsOf(t)]}{t.note?.trim() && <q dir="auto">{t.note.trim()}</q>}</span><Stars n={starsOf(t)} size={16} /></div>)}
    {!ts.some(t => t.user_id === d.uid) && <div className="cup-q"><span>{ts.length ? 'ورأيك أنت؟' : 'كيف طلعت؟'}</span><StarPick size={26} className="jc-rs" onPick={onRate} /></div>}
    <button type="button" className="link-btn cup-m" onClick={onMore}>كل تفاصيل الكوب<I.Chevron size={14} /></button>
  </div>;
}

let turn = 0;
let trying: string | null = null;   // «اقترح لي» holds while the app is open
export function HomeScreen() {
  const d = useStore();
  const [rate, setRate] = useState<{ b: Brew; n?: number } | null>(null);
  const [, bump] = useState(0);
  const uid = d.uid!;
  useEffect(() => { const h = setInterval(() => bump(x => x + 1), 30000); return () => clearInterval(h); }, []);
  const rateList = askedTogether(toRate(d, uid));   // two cups of one sitting are asked about in one card
  const pending = pendingMine(d, uid);
  // the same liked coffee every day until I ask for something else
  const usual = useMemo(() => steadyCoffee(d, uid, id => !!(nextCup(d, uid, id, 'hot') || nextCup(d, uid, id, 'iced'))) ?? suggestCoffee(d, uid, launchRot)?.coffee ?? null, [d, uid]);
  const tick = Math.floor(Date.now() / 300000), usually = useMemo(() => habit(d, uid), [d.brews, d.recipes, d.versions, uid, tick]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [tryId, setTry] = useState(trying);
  const tryCup = tryId && tryId !== usual?.id ? d.coffees.find(c => c.id === tryId && !c.archived_at) : undefined, shown = tryCup ?? usual;
  const others = useMemo(() => usual ? otherCoffees(d, uid, usual.id) : [], [d, uid, usual]);
  const swap = () => { trying = tryCup ? null : others[turn % others.length].id; if (!tryCup) turn++; setTry(trying); };
  const available = d.coffees.filter(c => !c.archived_at);
  const gr = greetingAt(new Date(), cityOf(d.prefs.city));
  const day = new Date().toLocaleDateString('ar', { weekday: 'long' });

  return (<>
    <div className="hh">
      <div className="hh-g"><small>{gr.word} · {day}{gr.sun ? <I.Sun size={20} /> : <I.Moon size={18} />}</small><div className="hh-n"><h1 aria-label={d.me?.display_name ?? undefined}>{kashida(d.me?.display_name)}</h1><GroupSwitch /></div></div>
      <button type="button" className="hh-me" aria-label="الإعدادات وحسابي" onClick={() => go('settings')}><Avatar p={d.me} lg /></button>
    </div>

    {import.meta.env.VITE_PUSH === '1' && <PushPrompt />}
    {(rateList.length > 0 || pending.length > 0) && <div className="h-lbl">ينتظرك</div>}
    {rateList.length === 2 && <div className="ht ht2">
      <div className="ht2-h"><b>كيف طلع الكوبين؟</b><button type="button" className="ht-x" aria-label="ألغِ التذكير" onClick={() => { rateList.forEach(b => hideRating(b.id)); bump(x => x + 1); }}><I.Close size={16} /></button></div>
      {rateList.map(b => { const r = d.recipes.find(x => x.id === b.recipe_id), c = r && d.coffees.find(x => x.id === r.coffee_id), iced = ((b.equipment_snapshot as { brewed?: { mode?: string } } | null)?.brewed?.mode ?? r?.mode) === 'iced';
        return <div key={b.id} className="ht2-r"><span><b dir="auto">{c ? baseName(c.name) : r?.title ?? 'قهوتك'}</b><small className={iced ? 'c' : 'h'}>{iced ? 'بارد' : 'حار'}</small></span><StarPick size={24} className="ht-stars" onPick={n => setRate({ b, n })} /></div>; })}
    </div>}
    {rateList.length === 1 && rateList.map(b => { const r = d.recipes.find(x => x.id === b.recipe_id); const c = r?.coffee_id ? d.coffees.find(x => x.id === r.coffee_id) : undefined;
      return <div key={b.id} className="ht">
        <span className="ht-ic"><I.Star size={22} filled /></span>
        <div className="grow"><b dir="auto">كيف طلعت {c ? baseName(c.name) : r?.title ?? 'قهوتك'}؟</b>
          <StarPick size={26} className="ht-stars" onPick={n => setRate({ b, n })} /></div>
        <button type="button" className="ht-x" aria-label="ألغِ التذكير" onClick={() => { hideRating(b.id); bump(x => x + 1); }}><I.Close size={16} /></button>
      </div>; })}
    {pending.map(b => <PendingBrewCard key={b.id} brew={b} onConfirmed={x => setRate({ b: x })} />)}

    {shown ? <>
        {(rateList.length > 0 || pending.length > 0) && <div className="h-gap" />}
        {/* keyed by the photo: another coffee (or a new photo) never starts from the previous one's picture */}
        <TodayCard key={`${shown.id}|${todayPhoto(shown) ?? ''}`} c={shown} fresh={!!tryCup} now={usually} />
        {others.length > 0 && !rateList.length && !pending.length && <button type="button" className="nw" onClick={swap}><span>{tryCup ? 'ودك بالمضمونة؟' : 'خاطرك بشي جديد؟'}</span><b>{tryCup ? 'رجّع قهوتي' : 'اقترح لي'}</b></button>}
      </>
      : <div className="ht empty"><div className="grow"><b>{available.length ? 'جاهز تحضّر؟' : 'أضف أول محصول'}</b><small>{available.length ? 'اختر محصول ونبدأ.' : 'صوّر الكيس أو اكتب بياناته، ونقترح لك وصفة.'}</small></div>
        <button type="button" className="tc-brew sm" onClick={() => go(available.length ? 'brew' : 'brew?add=1')}>{available.length ? 'حضّر' : 'أضف'}</button></div>}

    <Journal onRate={(b, n) => setRate({ b, n })} />

    {rate && <TastingSheet brew={rate.b} initialStars={rate.n} onClose={() => setRate(null)} />}
  </>);
}
