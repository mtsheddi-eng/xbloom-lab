import { HOT_W, ICED_W } from '../lib/ar';
import { labelOf } from '../lib/loop';
import { baseName, changeWord, LIKED, starsOf } from '../domain/taste';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Brew, type Recipe, type Version } from '../lib/supabase';
import { useStore } from '../lib/store';
import { endBrew, isLive, logBrew, waiting } from '../lib/outbox';
import { logBrewId } from '../lib/machineLog';
import { Together } from '../ui/Together';
import type { Cup } from '../lib/pair';
import { PairRow, cupLabel } from './Pair';
import { getSession, machine, useMachine } from '../machine/store';
import { ratingsByUser, rootId } from '../lib/insights';
import { arError } from '../lib/errors';
import { recipeToText } from '../domain/format';
import { RName, copyText, go, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { activeConnection, fieldAr, mappingFor, xb, xbMessage, type SyncResult } from '../lib/xbloom';
import { hasErrors, sameParams, validate, type RecipeParams } from '../domain/recipe';
import { steps } from '../domain/brew';
import { TastingSheet } from './Rate';
import { DirectBrew, type ConfirmResult, type PrepDone } from './Direct';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import type { Coffee } from '../lib/supabase';

/** true once the machine has sent a weight since it connected (at most 1.6 s of waiting), until it disconnects */
function useScaleUp(connected: boolean): boolean {
  const [up, setUp] = useState(() => connected && getSession().coffeeAt >= 0);
  useEffect(() => {
    if (!connected) { setUp(false); return; }
    if (getSession().coffeeAt >= 0) { setUp(true); return; }
    const t = window.setTimeout(() => setUp(true), 1600), off = getSession().subscribe(e => { if (e.kind === 'coffee') setUp(true); });
    return () => { window.clearTimeout(t); off(); };
  }, [connected]);
  return up;
}

/** The prep page: takes the final settings from «حضّر» as they are, prepares + checks them in xBloom when it is linked, and logs the brew. The saved recipe stays unchanged. */
export function BrewSheet({ onSecond, onBrewed, withCup, ...o }: { /** a second cup already chosen on the way here */ withCup?: Cup | null; recipe: Recipe; version: Version; params: RecipeParams; onClose: () => void; /** the cup this page was opened for was really logged */ onBrewed?: () => void; onBusy?: (b: boolean) => void; /** the first cup is done, the second is on the page */ onSecond?: () => void }) {
  const mine: Cup = { recipe: o.recipe, version: o.version, params: o.params };
  // the cups of this sitting: null stands for the one the page was opened for (its amounts live in the page)
  const [cups, setCups] = useState<(Cup | null)[]>(() => withCup ? [null, withCup] : [null]), [at, setAt] = useState(0);
  const cup = cups[at] ?? mine, rest = at === 0 && cups.length > 1 ? cups[1] ?? mine : null;
  return <OneCup key={`${at}|${cups[at] ? cup.recipe.id : 'page'}`} {...cup} onClose={o.onClose} onBusy={o.onBusy} onBrewed={cups[at] ? undefined : onBrewed} isSecond={at > 0} second={rest}
    onPick={c => setCups(x => c ? [x[0] ?? null, c] : [x[0] ?? null])} onSwap={() => setCups(([a, b]) => [b ?? null, a ?? null])} onNext={() => { setAt(1); onSecond?.(); window.scrollTo(0, 0); }} />;
}

function OneCup({ recipe, version, params, onClose, onBrewed, onBusy, second, isSecond, onPick, onSwap, onNext }: Cup & { onClose: () => void; onBrewed?: () => void; onBusy?: (b: boolean) => void; second: Cup | null; isSecond: boolean; onPick: (c: Cup | null) => void; onSwap: () => void; onNext: () => void }) {
  const d = useStore();
  // a passed recipe that is the saved one in substance (key order, a fresh copy) is the saved one: same xBloom link, no resize name
  const P0 = params;
  const same = sameParams(P0, version.params);
  const P = same ? version.params : P0;
  const brewId = useRef(crypto.randomUUID());
  const starting = useRef(false);
  const scaled = !same;
  const toast = useToast();
  const m = useMachine();
  const coffee = recipe.coffee_id ? d.coffees.find(c => c.id === recipe.coffee_id) : undefined;
  const [rateN, setRateN] = useState<number | null>(null), [rateVs, setRateVs] = useState<-1 | 0 | 1 | undefined>();   // rated in the circle, before leaving the live screen
  const ratedBrew = rateN ? d.brews.find(b => b.id === brewId.current) : undefined;
  // a trial made from a cup I rated below «حلوة»: at the end the question is only whether the change helped
  const before = useMemo(() => {
    const up = recipe.in_library === false && recipe.parent_recipe_id ? d.recipes.find(r => r.id === recipe.parent_recipe_id) : undefined; if (!up || !d.uid) return null;
    const t = ratingsByUser(d, rootId(up))[d.uid] ?? ratingsByUser(d, up.id)[d.uid], v = d.versions.find(x => x.id === up.current_version_id);
    if (!t || !v || starsOf(t) >= LIKED || v.params.mode !== P.mode) return null;
    const words = changeWord(P, v.params); return words === 'نفسها' || words === 'وصفة ثانية' ? null : { id: t.brew_session_id, stars: starsOf(t), words: /^(أنعم|أخشن)$/.test(words) ? `طحنة ${words}` : words };
  }, [recipe.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [prepW, setPrepW] = useState<PrepDone>({});
  const prepRedo = useRef<((k: 'beans' | 'ice') => void) | undefined>(undefined);
  // the prep page is a focus page: the tab bar steps aside, the start button takes its place
  useLayoutEffect(() => { document.body.classList.add('wz-pre'); return () => document.body.classList.remove('wz-pre'); }, []);
  const [work, setWork] = useState(false);   // the machine is taking, pouring or rinsing
  const [busy, setBusy] = useState(false);
  const conn = activeConnection(d, d.uid);
  const connected = conn?.status === 'connected';
  const mapping = scaled ? undefined : mappingFor(d, version.id, conn?.id);
  const [syncRaw, setSync] = useState<{ sig: string; r: SyncResult } | null>(null);
  const sigOf = (q: typeof P) => JSON.stringify([version.id, q.mode, q.doseG, q.brewWaterMl, q.iceG, q.grindSize, q.grindRpm, q.pours]);
  const sync = syncRaw && syncRaw.sig === sigOf(P) ? syncRaw.r : null; // a result for other amounts is never shown
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const invalid = hasErrors(validate(P));
  const shown: SyncResult | null = sync ?? (mapping ? { status: mapping.verified ? 'synced_verified' : 'synced_unverified', share_url: mapping.share_url ?? undefined, share_verified: mapping.share_verified, diffs: mapping.diffs ?? [], reused: true } : null);
  const send = async () => {
    setSyncBusy(true); setSyncErr(null);
    try { const sig = sigOf(P); const r = await xb<SyncResult>({ action: 'sync', recipe_version_id: version.id, ...(scaled ? { params: P } : {}) }); setSync({ sig, r }); }
    catch (e) { setSyncErr(xbMessage(e)); }
    finally { setSyncBusy(false); d.reload(['xbloomMappings', 'xbloomJobs', 'xbloomConnections']); }
  };
  // Connected: the recipe is prepared in the background so «افتح في xBloom» is one tap. Re-prepared whenever any brew value changes.
  const sig = sigOf(P), have = !!shown && shown.status !== 'sending';
  useEffect(() => {
    if (!connected || invalid || have || syncBusy || syncErr) return;
    const h = setTimeout(() => { void send(); }, 900);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, invalid, have, sig, syncBusy, syncErr]);
  useEffect(() => { setSyncErr(null); }, [sig]);

  /** logs this cup (one id per cup: a retry, a double tap or the direct path can never log it twice). Without internet it waits on the phone. */
  const log = async (live = false) => {   // live: over Bluetooth, the app sees how it ends
    const eq = d.equipment.find(e => e.is_default) ?? null;
    const sent = await logBrew(d.uid!, {
      id: brewId.current, household_id: recipe.household_id, recipe_id: recipe.id, recipe_version_id: version.id, dose_g: P.doseG,
      // the full settings this cup really used (mode, amounts, pours), so the cup and its rating stay true even if the recipe changes
      equipment_snapshot: { ...(eq ?? {}), brewed: { mode: P.mode, doseG: P.doseG, brewWaterMl: P.brewWaterMl, iceG: P.iceG, grindSize: P.grindSize, derived: scaled, params: P, ...(live ? { live: true } : {}) } },
    });
    if (sent === 'saved') await d.reload(['brews']);
    return sent;
  };
  const start = async (opened = false) => {
    if (starting.current) return;            // a second tap while the first is on its way
    starting.current = true; setBusy(true);
    try {
      const sent = await log();
      toast(sent === 'saved' ? 'سجّلنا الكوب، ونذكّرك تقيّمه بعد ربع ساعة تقريبًا.' : 'ما فيه إنترنت. الكوب محفوظ في جوالك وينضاف أول ما يرجع.');
      onBrewed?.();   // memory of my choices is updated only by a cup that was really logged
      setTimeout(() => { onClose(); go('home', true); }, opened ? 150 : 0);
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); starting.current = false; }
  };

  // direct (Bluetooth) path: the cup is logged when the machine really starts pouring, and confirmed when it says «done»
  const directLog = async () => { logBrewId(brewId.current); try { await log(true); onBrewed?.(); return true; } catch (e) { toast(arError(e), 'err'); return false; } };
  const directDiscard = async () => { try { await endBrew(d.uid!, brewId.current, 'cancel'); await d.reload(['brews']); } catch { toast('ما قدرنا نلغي الكوب. الغه من الرئيسية تحت «حضّرت؟».', 'err'); } };
  const directConfirm = async (): Promise<ConfirmResult> => { try { const r = await endBrew(d.uid!, brewId.current, 'confirm'); if (r === 'saved') await d.reload(['brews']); return r; } catch { return 'error'; } };

  // proven different in xBloom (read back, fields differ) → no brewing from here; could not read back → said plainly, never shown as a match
  const mismatch = connected && shown?.status === 'synced_unverified' && (shown.diffs ?? []).some(x => x.field !== 'readback');
  // connected: a brew is logged only once xBloom really holds the recipe — never while it is being prepared, after a refusal,
  // or after a lost connection (nothing would have been brewed, so no experiment, no coffee deducted, no memory, no rating)
  const notReady = connected && !(shown?.status === 'synced_verified' || (shown?.status === 'synced_unverified' && !mismatch));
  // Bluetooth path available: the device button is the main action; the xBloom-cloud path is a quieter second button and never blocks it
  // the steps open together with the scale's first number (or after a moment if it stays quiet), never as an empty dial that fills in later
  const scaleUp = useScaleUp(m.status === 'connected');
  const bleMode = m.supported && m.status === 'connected' && !invalid && scaleUp;
  // prep page, device not connected yet: a calm «connect» card; the xBloom-app path stays one tap away (and is the only one without Bluetooth)
  const [manual, setManual] = useState(false);
  const waitDevice = !bleMode && m.supported && !invalid && !manual;
  const connecting = m.status !== 'off';
  const altLabel = 'حضّر الوصفة في تطبيق xBloom';
  // quiet second button: only when the recipe is really ready on the xBloom side; no retry, no error text (those live in the device details)
  const alt = bleMode && connected && shown?.status === 'synced_verified' && shown.share_url
    ? <a className="btn dash block" href={shown.share_url} target="_blank" rel="noopener noreferrer" onClick={() => { if (!busy) void start(true); }}><I.LinkI size={18} />{altLabel}</a> : null;
  const footer = bleMode || waitDevice ? undefined
    : connected && shown?.status === 'synced_verified' && shown.share_url && !invalid
    ? <a className="btn primary big block" href={shown.share_url} target="_blank" rel="noopener noreferrer" onClick={() => { if (!busy) void start(true); }}><I.Machine size={20} />افتح في xBloom وابدأ</a>
    : <button className="btn primary big block" disabled={busy || invalid || mismatch || notReady} onClick={() => start()}>{busy || (connected && syncBusy) ? <span className="spinner" /> : mismatch ? <><I.Alert size={20} />مختلفة في xBloom، أرسلها ثانية</> : notReady && (syncErr || shown) ? <><I.Alert size={20} />ما وصلت الوصفة لـxBloom</> : notReady ? <span className="spinner" /> : <><I.Dripper size={20} />بدأت التحضير</>}</button>;
  const inner = (
      <div className="stack pp">
        {<PrepHead P={P} names={brewName(d, recipe, coffee)} coffee={coffee} w={prepW} redo={prepRedo.current} isSecond={isSecond} />}
        {bleMode && !isSecond && <PairRow first={{ recipe, version, params: P }} second={second} off={work} begun={prepW.beans !== undefined || prepW.ice !== undefined} onPick={onPick} onSwap={onSwap} />}
        {waitDevice && <div className="pc-card pc-conn">
          <span className={`pc-ic${connecting ? ' on' : ''}`} aria-hidden><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 7l10 10-5 4V3l5 4L7 17" /></svg></span>
          <b>{m.status === 'connected' ? 'نجهّز الميزان…' : connecting ? 'نتصل بالجهاز…' : 'الجهاز غير متصل'}</b>
          <small>{connecting ? 'ثواني ويكون جاهز للتجهيز' : 'شغّل الجهاز وقرّب الجوال منه'}</small>
          {!connecting && m.error && <small className="bad" role="alert">{m.error}</small>}
          {!connecting && <button type="button" className="btn primary pc-go" onClick={() => { void machine.connect(false); }}>اتصل</button>}
        </div>}
        {waitDevice && <button type="button" className="pc-alt" onClick={() => setManual(true)}>أو حضّرها من تطبيق xBloom</button>}
        {!bleMode && !waitDevice && <div className="pc-card pc-man">
          <div className="pc-h"><b>حضّرها من تطبيق xBloom</b>{manual && m.supported && <button type="button" className="link-btn" onClick={() => setManual(false)}>رجوع للجهاز</button>}</div>
          <div className="pc-rows">
            <span><small>البن</small><b><bdi dir="ltr">{P.doseG} g</bdi></b></span>
            <span><small>{P.mode === 'iced' ? 'الماء الحار' : 'الماء'}</small><b><bdi dir="ltr">{P.brewWaterMl} ml</bdi></b></span>
            <span><small>الطحنة</small><b className="num">{P.grindSize}</b></span>
            <span><small>الصبات</small><b className="num">{P.pours.length}</b></span>
          </div>
          <details className="pc-steps"><summary>الصبات بالتفصيل<I.Chevron size={15} /></summary><ol>{steps(P).map(x => <li key={x}>{x}</li>)}</ol></details>
          <button type="button" className="btn soft block" onClick={async () => { await copyText(recipeToText(P, recipe.title)); toast('نسخنا الإعدادات'); }}><I.Copy size={17} />انسخ الإعدادات</button>
        </div>}
        {!invalid && <div className={!bleMode ? 'pc-hide' : undefined} style={{ display: 'contents' }}><DirectBrew P={P} title={recipe.title} label={(() => { const [a, b] = brewName(d, recipe, coffee); return b ? `${a} · ${b}` : a; })()} flag={coffee ? originOf(coffee)?.code : undefined} invalid={invalid} renew={() => { brewId.current = crypto.randomUUID(); }} log={directLog} confirm={directConfirm} discard={directDiscard} onDone={() => { onClose(); go('home', true); }} below={<Together id={brewId.current} live />} onRate={(n, k) => { setRateVs(k); if (d.brews.some(x => x.id === brewId.current && x.status === 'brewed')) setRateN(n); else toast(waiting(d.uid) ? 'ما فيه إنترنت. قيّمه لما يرجع.' : 'لحظة، نحفظ التجربة وتقيّمها', 'info'); }} before={before} next={second && { label: cupLabel(d, second), go: onNext }} alt={alt} dock onBusy={b => { setWork(b); onBusy?.(b); }} onWeights={(w, r) => { prepRedo.current = r; setPrepW(w); }} /></div>}
        {bleMode || waitDevice ? null : !connected ? <>
          <div className="pc-link"><span>{conn?.status === 'expired' ? 'انتهى دخول xBloom' : 'xBloom غير مربوط'}</span><button className="link-btn" onClick={() => { onClose(); go('settings/device'); }}>{conn?.status === 'expired' ? 'أعد الربط' : 'اربطه'}</button></div>
        </> : <div className="xb-state">
          {invalid && <div className="issue error"><I.Alert size={18} /><span>في الوصفة أرقام ما يقبلها الجهاز. عدّلها أول.</span></div>}
          {!invalid && (syncBusy || (!have && !syncErr)) && <div className="issue okay"><span className="spinner" /><span>نجهّز الوصفة في xBloom ونتحقق منها…</span></div>}
          {syncErr && <><div className="issue error"><I.Alert size={18} /><span>{syncErr}</span></div><button className="btn block" onClick={send}>جرّب مرة ثانية</button></>}
          {shown?.status === 'unknown' && <div className="issue warning"><I.Alert size={18} /><span>انقطع الاتصال أثناء الإرسال. <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={send}>تحقق الآن</button></span></div>}
          {shown?.status === 'sending' && <div className="issue warning"><I.Clock size={18} /><span>فيه إرسال شغال الحين. <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={send}>تحقق</button></span></div>}
          {shown?.status === 'synced_verified' && <div className="issue okay"><I.Check size={18} /><span>{shown.original ? 'الرابط الأصلي مطابق' : 'مطابقة في xBloom'}: <bdi dir="ltr"><span className="num">{P.doseG}</span> g</bdi> · <bdi dir="ltr"><span className="num">{P.brewWaterMl}</span> ml</bdi> · طحن <span className="num">{P.grindSize}</span>{P.mode === 'iced' && <> · ثلج <bdi dir="ltr"><span className="num">{P.iceG}</span> g</bdi> بالكوب</>}</span></div>}
          {shown?.status === 'synced_unverified' && <><div className="issue warning"><I.Info size={18} /><span>{mismatch ? 'الوصفة في xBloom تختلف عن المعروضة هنا، فوقّفنا. أرسلها مرة ثانية:' : 'ما قدرنا نتأكد إن الوصفة وصلت صح. راجعها في تطبيق xBloom قبل ما تبدأ.'}</span></div>
            {mismatch && shown.diffs && <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{shown.diffs.filter(x => x.field !== 'readback').map(x => <li key={x.field}>{fieldAr(x.field)}: أرسلنا <span className="num">{String(x.sent)}</span>، المحفوظ <span className="num">{String(x.stored ?? '—')}</span></li>)}</ul>}
            <button className="btn block" onClick={send}>أرسلها مرة ثانية</button></>}
        </div>}
        {!connected && recipe.source_url && !scaled && P.mode === 'hot' && version.params.mode === 'hot' && <a className="btn ghost block" href={recipe.source_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={18} />فتح الرابط الأصلي</a>}
      </div>
  );
  const rating = ratedBrew && createPortal(<div className="over-lb"><TastingSheet brew={ratedBrew} initialStars={rateN!} answered={before && rateVs !== undefined ? { id: before.id, vs: rateVs } : undefined} onClose={() => { setRateN(null); if (second) onNext(); else { onClose(); go('home', true); } }} /></div>, document.body);
  return (<>{inner}{rating}{footer && createPortal(<div className="wz-dock">{footer}</div>, document.body)}</>);
}

/** "حضّرت؟" card: done / cancel / later. */
export function PendingBrewCard({ brew, onConfirmed }: { brew: Brew; onConfirmed: (b: Brew) => void }) {
  const d = useStore();
  const toast = useToast();
  const r = d.recipes.find(x => x.id === brew.recipe_id);
  const [busy, setBusy] = useState(false);

  const confirmBrew = async () => {
    setBusy(true);
    try {
      const sent = await endBrew(d.uid!, brew.id, 'confirm');
      if (sent === 'queued') { toast('ما فيه إنترنت. نثبّته أول ما يرجع.', 'info'); return; }
      await d.reload(['brews']); toast('سجّلناها في تجاربنا');
      onConfirmed(brew); // parent owns the tasting sheet: this card unmounts once the brew is no longer pending
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true);
    try { const sent = await endBrew(d.uid!, brew.id, 'cancel'); if (sent === 'saved') await d.reload(['brews']); toast(sent === 'saved' ? 'ألغيناه، وما ينحسب' : 'ما فيه إنترنت. نلغيه أول ما يرجع.', sent === 'saved' ? 'ok' : 'info'); }
    catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };

  const left = Math.max(1, 15 - Math.floor((Date.now() - new Date(brew.created_at).getTime()) / 60000));
  return <div className="ht">
    <span className="ht-ic" style={{ background: '#F1ECE3', color: '#8C6A2A' }}><I.Clock size={22} /></span>
    <div className="grow" style={{ minWidth: 0 }}><b>حضّرت؟</b>
      <small className="ht-s ellipsis" dir="auto">{(() => { const c = r && d.coffees.find(x => x.id === r.coffee_id); return c ? baseName(c.name) : r?.title ?? 'وصفة'; })()} · <bdi dir="ltr">{brew.dose_g} g</bdi>{isLive(brew) ? '' : ` · ينحسب لحاله بعد ${left} د`}</small></div>
    <button className="ht-btn" disabled={busy} onClick={cancel}>لا</button><button className="ht-btn ok" disabled={busy} onClick={() => confirmBrew()}>إيه</button>
  </div>;
}

/** the brew's name in two parts: the coffee, then the recipe's own name — never the same word twice */
function brewName(d: ReturnType<typeof useStore>, r: Recipe, coffee?: Coffee): [string, string | null] {
  return coffee ? [baseName(coffee.name), labelOf(d, r, coffee)] : [r.title, null];
}

/** the prep page's top: the coffee as the title, the recipe's numbers as small tags (a weighed one turns green; tapping it weighs again) */
function PrepHead({ P, names, coffee, w, redo, isSecond }: { isSecond?: boolean; P: RecipeParams; names: [string, string | null]; coffee?: Coffee; w: PrepDone; redo?: (k: 'beans' | 'ice') => void }) {
  const o = coffee ? originOf(coffee) : null;
  const [main, sub] = names;
  const iced = P.mode === 'iced';
  const tag = (k: 'beans' | 'ice', label: string, target: number) => {
    const v = w[k];
    return typeof v === 'number'
      ? <button type="button" className="ph-tag ok" aria-label={`${label} ${v.toFixed(1)} g، اضغط للوزن من جديد`} onClick={() => redo?.(k)}><I.Check size={14} />{label} <bdi dir="ltr">{k === 'ice' ? Math.round(v) : v.toFixed(1)} g</bdi></button>
      : <span className="ph-tag">{label} <bdi dir="ltr">{target} g</bdi></span>;
  };
  return <div className="ph">
    <div className="ph-t">
      {o && <span className="ph-flag"><Flag code={o.code} size={46} /></span>}
      <div className="ph-n"><small>{isSecond ? 'الكوب الثاني' : 'بسم الله نبدأ نجهّز'}</small><h2 dir="auto">{main}{sub && <span> · <RName t={sub} /></span>}</h2></div>
    </div>
    <div className={`ph-tags fade-x${P.mode === 'iced' ? ' four' : ''}`}>
      <span className={`ph-mode ${iced ? 'cold' : 'hot'}`}>{iced ? ICED_W : HOT_W}</span>
      {tag('beans', 'البن', P.doseG)}
      <span className="ph-tag">الماء <bdi dir="ltr">{P.brewWaterMl} ml</bdi></span>
      {iced && P.iceG > 0 && tag('ice', 'ثلج', P.iceG)}
    </div>
  </div>;
}
