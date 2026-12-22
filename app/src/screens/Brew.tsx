import { readNote } from '../domain/noteWords';
import { HOT_W, ICED_W } from '../lib/ar';
import { isOriginal, ORIGINAL_TAG, sourceOf, SRC_KEYS, SRC_LABEL, type SrcKey } from '../domain/source';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase, type Brew, type Recipe, type Version } from '../lib/supabase';
import { stockOn, useStore } from '../lib/store';
import { machine, useMachine } from '../machine/store';
import { activeLot, fmtG, VERDICT_AR } from '../lib/insights';
import { arError } from '../lib/errors';
import { recipeToText } from '../domain/format';
import { Avatar, Sheet, copyText, go, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { OriginLine } from '../ui/Origin';
import { activeConnection, fieldAr, mappingFor, xb, xbMessage, type SyncResult } from '../lib/xbloom';
import { hasErrors, sameParams, validate, type RecipeParams } from '../domain/recipe';
import { steps } from '../domain/brew';
import { feedbackTweak } from '../domain/refEngine';
import { ConnChip } from './MachineBits';
import { DirectBrew, type ConfirmResult, type PrepDone } from './Direct';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import type { Coffee } from '../lib/supabase';

/**
 * Brew flow without a proven xBloom link: we never fake a send.
 * The user brews from the official app (or by hand), then confirms here. Stock moves only on confirm.
 */
/** `params`: this brew's version of the recipe (other amount and/or hot ↔ iced), worked out on the recipe page.
 *  Opened without it (home, coffee page), the sheet offers the same switch and starts on the user's own preferred mode.
 *  Either way the saved recipe stays unchanged; xBloom gets exactly what is shown. */
/** Confirm: takes the final settings from «حضّر» as they are (no re-working), prepares + checks them in xBloom, logs the brew. */
export function BrewSheet({ recipe, version, params, onClose, inPage, onBrewed, page, onBusy }: { recipe: Recipe; version: Version; params: RecipeParams; onClose: () => void; inPage?: () => void; onBrewed?: () => void; page?: boolean; onBusy?: (b: boolean) => void }) {
  const d = useStore();
  // a passed recipe that is the saved one in substance (key order, a fresh copy) is the saved one: same xBloom link, no resize name
  const P0 = params;
  const same = sameParams(P0, version.params);
  const P = same ? version.params : P0;
  const brewId = useRef(crypto.randomUUID());
  const starting = useRef(false);
  const scaled = !same;
  const toast = useToast();
  const track = stockOn(d.prefs);   // my own switch: off = no bags, no quantities, no deduction (lot_id stays empty)
  const m = useMachine();
  const lots = track && recipe.coffee_id ? d.lots.filter(l => l.coffee_id === recipe.coffee_id && !l.archived_at) : [];
  const coffee = recipe.coffee_id ? d.coffees.find(c => c.id === recipe.coffee_id) : undefined;
  const [prepW, setPrepW] = useState<PrepDone>({});
  const prepRedo = useRef<((k: 'beans' | 'ice') => void) | undefined>(undefined);
  // the prep page is a focus page: the tab bar steps aside, the start button takes its place
  useEffect(() => { if (!page) return; document.body.classList.add('wz-pre'); return () => document.body.classList.remove('wz-pre'); }, [page]);
  const def = track && recipe.coffee_id ? activeLot(d, recipe.coffee_id) : undefined;
  const [lotId, setLotId] = useState(def?.id ?? '');
  const [busy, setBusy] = useState(false);
  const lot = lots.find(l => l.id === lotId);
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
  const low = lot?.remaining_g != null && lot.remaining_g < P.doseG;
  // Connected: the recipe is prepared in the background so «افتح في xBloom» is one tap. Re-prepared whenever any brew value changes.
  const sig = sigOf(P), have = !!shown && shown.status !== 'sending';
  useEffect(() => {
    if (!connected || invalid || have || syncBusy || syncErr) return;
    const h = setTimeout(() => { void send(); }, 900);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, invalid, have, sig, syncBusy, syncErr]);
  useEffect(() => { setSyncErr(null); }, [sig]);

  /** logs this brew (one id per sheet: a retry, a double tap or the direct path can never log it twice) */
  const logBrew = async () => {
    const eq = d.equipment.find(e => e.is_default) ?? null;
    const { error } = await supabase.from('brew_sessions').insert({
      id: brewId.current,                  // one id per press of this sheet: a retry or double tap can't log the same brew twice
      household_id: recipe.household_id, recipe_id: recipe.id, recipe_version_id: version.id, lot_id: lotId || null,
      dose_g: P.doseG,
      // what was actually brewed this time (mode and amounts), so a rating of an iced brew is never read as the hot original
      // the full settings this brew used (pours, temperatures… as brewed), so the experiment and its rating stay true even if the recipe changes
      equipment_snapshot: { ...(eq ?? {}), brewed: { mode: P.mode, doseG: P.doseG, brewWaterMl: P.brewWaterMl, iceG: P.iceG, grindSize: P.grindSize, derived: scaled, params: P } },
    });
    if (error && error.code !== '23505') throw error;
    await d.reload(['brews']);
  };
  const start = async (opened = false) => {
    if (!navigator.onLine) { toast('لا يوجد اتصال.', 'err'); return; }
    if (starting.current) return;            // a second tap while the first is on its way
    starting.current = true; setBusy(true);
    try {
      await logBrew();
      toast(track ? 'سجّلنا التحضير. نثبّته تلقائيًا بعد ربع ساعة ونذكّرك بالتقييم.' : 'سجّلنا التحضير. نذكّرك بتقييمه بعد 18 دقيقة.');
      onBrewed?.();   // memory of my choices is updated only by a brew that was really logged
      setTimeout(() => { onClose(); go('home'); }, opened ? 150 : 0);
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); starting.current = false; }
  };

  // direct (Bluetooth) path: the brew is logged when the machine really starts pouring, and confirmed (stock, rating reminder) when it says «ready»
  const directLog = async () => { try { await logBrew(); onBrewed?.(); return true; } catch (e) { toast(arError(e), 'err'); return false; } };
  const directDiscard = async () => { try { await supabase.rpc('cancel_brew', { p_session_id: brewId.current }); await d.reload(['brews']); } catch { /* it stays pending; the person can delete it from «حضّرت؟» */ } };
  const directConfirm = async (): Promise<ConfirmResult> => {
    try {
      const { data, error } = await supabase.rpc('confirm_brew', { p_session_id: brewId.current, p_allow_shortfall: false });
      if (error) throw error;
      await d.reload(['brews', 'lots']);
      return { status: data?.status === 'insufficient' ? 'insufficient' : data?.status === 'already_confirmed' ? 'already_confirmed' : 'confirmed', deducted: Number(data?.deducted ?? 0) };
    } catch { return { status: 'error' }; }
  };

  // proven different in xBloom (read back, fields differ) → no brewing from here; could not read back → said plainly, never shown as a match
  const mismatch = connected && shown?.status === 'synced_unverified' && (shown.diffs ?? []).some(x => x.field !== 'readback');
  // connected: a brew is logged only once xBloom really holds the recipe — never while it is being prepared, after a refusal,
  // or after a lost connection (nothing would have been brewed, so no experiment, no coffee deducted, no memory, no rating)
  const notReady = connected && !(shown?.status === 'synced_verified' || (shown?.status === 'synced_unverified' && !mismatch));
  // Bluetooth path available: the device button is the main action; the xBloom-cloud path is a quieter second button and never blocks it
  const bleMode = m.supported && m.status === 'connected' && !invalid;
  // prep page, device not connected yet: a calm «connect» card; the xBloom-app path stays one tap away (and is the only one without Bluetooth)
  const [manual, setManual] = useState(false);
  const waitDevice = page && !bleMode && m.supported && !invalid && !manual;
  const connecting = m.status === 'connecting' || m.status === 'lost';
  const foldEl = (
<div className="stack" style={{ gap: 6 }}>
          <details className="fold">
            <summary><span>تفاصيل التحضير</span><span className="grow" /><span className="muted small">طحنة <b className="num">{P.grindSize}</b></span><I.Chevron size={16} /></summary>
            <ol className="brew-steps small" style={{ paddingBottom: 6 }}>{steps(P).map(s => <li key={s}>{s}</li>)}</ol>
          </details>
          {scaled && <span className="small muted">لهذا التحضير فقط — الوصفة الأصلية ما تتغير</span>}
        </div>
  );
  const altLabel = 'حضّر الوصفة في تطبيق xBloom';
  // quiet second button: only when the recipe is really ready on the xBloom side; no retry, no error text (those live in the device details)
  const alt = bleMode && connected && shown?.status === 'synced_verified' && shown.share_url
    ? <a className="btn dash block" href={shown.share_url} target="_blank" rel="noopener noreferrer" onClick={() => { if (!busy) void start(true); }}><I.LinkI size={18} />{altLabel}</a> : null;
  const footer = bleMode || waitDevice ? undefined
    : connected && shown?.status === 'synced_verified' && shown.share_url && !invalid
    ? <a className="btn primary big block" href={shown.share_url} target="_blank" rel="noopener noreferrer" onClick={() => { if (!busy) void start(true); }}><I.Machine size={20} />افتح في xBloom وابدأ</a>
    : <button className="btn primary big block" disabled={busy || invalid || mismatch || notReady} onClick={() => start()}>{busy || (connected && syncBusy) ? <span className="spinner" /> : mismatch ? <><I.Alert size={20} />مختلفة في xBloom، أعد الإرسال</> : notReady && (syncErr || shown) ? <><I.Alert size={20} />ما وصلت الوصفة لـxBloom</> : notReady ? <span className="spinner" /> : <><I.Dripper size={20} />بدأت التحضير</>}</button>;
  const inner = (
      <div className={`stack${page ? ' pp' : ''}`}>
        {page && <PrepHead P={P} title={recipe.title} orig={isOriginal(recipe)} coffee={coffee} w={prepW} redo={prepRedo.current} />}
        {waitDevice && <div className="pc-card pc-conn">
          <span className={`pc-ic${connecting ? ' on' : ''}`} aria-hidden><svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 7l10 10-5 4V3l5 4L7 17" /></svg></span>
          <b>{connecting ? 'نتصل بالجهاز…' : 'الجهاز غير متصل'}</b>
          <small>{connecting ? 'ثواني ويكون جاهز للتجهيز' : 'شغّل الجهاز وقرّب الجوال منه'}</small>
          {!connecting && <button type="button" className="btn primary pc-go" onClick={() => { void machine.connect(false); }}>اتصل</button>}
        </div>}
        {waitDevice && <button type="button" className="pc-alt" onClick={() => setManual(true)}>أو حضّرها من تطبيق xBloom</button>}
        {!page && <div className="row" style={{ gap: 8, minWidth: 0 }}>
          {bleMode && <ConnChip />}
          {coffee ? <><OriginLine c={coffee} size={16} /><span className="small muted ellipsis grow" dir="auto">{[coffee.name, coffee.roaster].filter(Boolean).join(' · ')}</span></> : <span className="grow" />}
          {recipe.coffee_id && <button className="icon-btn soft sm" aria-label="غيّر الوصفة" title="غيّر الوصفة" onClick={() => { onClose(); if (inPage) inPage(); else go(`brew?coffee=${recipe.coffee_id}&src=ours`); }}><I.Swap size={18} /></button>}
        </div>}
        {!bleMode && !page && <div className="brew-sum"><span><bdi dir="ltr"><b className="num">{P.doseG}</b> g</bdi> بن</span><span><bdi dir="ltr"><b className="num">{P.brewWaterMl}</b> ml</bdi> ماء حار</span>{P.mode === 'iced' && <span><bdi dir="ltr"><b className="num">{P.iceG}</b> g</bdi> ثلج بالكوب</span>}</div>}
        {!bleMode && !page && foldEl}
        {page && !bleMode && !waitDevice && <div className="pc-card pc-man">
          <div className="pc-h"><b>حضّرها من تطبيق xBloom</b>{manual && m.supported && <button type="button" className="link-btn" onClick={() => setManual(false)}>رجوع للجهاز</button>}</div>
          <div className="pc-rows">
            <span><small>البن</small><b><bdi dir="ltr">{P.doseG} g</bdi></b></span>
            <span><small>{P.mode === 'iced' ? 'الماء الحار' : 'الماء'}</small><b><bdi dir="ltr">{P.brewWaterMl} ml</bdi></b></span>
            <span><small>الطحنة</small><b className="num">{P.grindSize}</b></span>
            <span><small>الصبات</small><b className="num">{P.pours.length}</b></span>
          </div>
          <details className="pc-steps"><summary>الصبات بالتفصيل<I.Chevron size={15} /></summary><ol>{steps(P).map(x => <li key={x}>{x}</li>)}</ol></details>
          <button type="button" className="btn soft block" onClick={async () => { await copyText(recipeToText(P, recipe.title)); toast('تم نسخ الإعدادات'); }}><I.Copy size={17} />انسخ الإعدادات</button>
        </div>}
        {!invalid && <div className={page && !bleMode ? 'pc-hide' : undefined} style={{ display: 'contents' }}><DirectBrew P={P} orig={isOriginal(recipe)} title={recipe.title} label={(() => { const [a, b] = brewName(recipe.title, coffee); return b ? `${a} · ${b}` : a; })()} flag={coffee ? originOf(coffee)?.code : undefined} invalid={invalid} log={directLog} confirm={directConfirm} discard={directDiscard} onDone={() => { onClose(); go('home'); }} alt={alt} fold={bleMode && !page ? foldEl : undefined} dock={page} onBusy={onBusy} onWeights={(w, r) => { prepRedo.current = r; setPrepW(w); }} /></div>}
        {bleMode || waitDevice ? null : !connected ? <>
          {page ? <div className="pc-link"><span>{conn?.status === 'expired' ? 'انتهت جلسة xBloom' : 'xBloom غير مربوط'}</span><button className="link-btn" onClick={() => { onClose(); go('settings/device'); }}>{conn?.status === 'expired' ? 'أعد الربط' : 'اربطه'}</button></div>
          : <div className="xb-line"><I.Machine size={16} /><span className="grow">{conn?.status === 'expired' ? 'انتهت جلسة xBloom' : 'xBloom غير مربوط'} — حضّرها من تطبيق xBloom بنفس الإعدادات</span>
            <button className="link-btn" onClick={() => { onClose(); go('settings/device'); }}>{conn?.status === 'expired' ? 'أعد الربط' : 'ربط'}</button>
            <button className="icon-btn soft sm" aria-label="نسخ الإعدادات" onClick={async () => { await copyText(recipeToText(P, recipe.title)); toast('تم نسخ الإعدادات'); }}><I.Copy size={16} /></button></div>}
        </> : <div className="xb-state">
          {invalid && <div className="issue error"><I.Alert size={18} /><span>في الوصفة قيم خارج حدود الجهاز. عدّلها أولًا.</span></div>}
          {!invalid && (syncBusy || (!have && !syncErr)) && <div className="issue okay"><span className="spinner" /><span>نجهّز الوصفة في xBloom ونتحقق منها…</span></div>}
          {syncErr && <><div className="issue error"><I.Alert size={18} /><span>{syncErr}</span></div><button className="btn block" onClick={send}>حاول مرة ثانية</button></>}
          {shown?.status === 'unknown' && <div className="issue warning"><I.Alert size={18} /><span>انقطع الاتصال أثناء الإرسال. <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={send}>تحقق الآن</button></span></div>}
          {shown?.status === 'sending' && <div className="issue warning"><I.Clock size={18} /><span>فيه إرسال شغال الحين. <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={send}>تحقق</button></span></div>}
          {shown?.status === 'synced_verified' && <div className="issue okay"><I.Check size={18} /><span>{shown.original ? 'الرابط الأصلي مطابق' : 'مطابقة في xBloom'}: <bdi dir="ltr"><span className="num">{P.doseG}</span> g</bdi> · <bdi dir="ltr"><span className="num">{P.brewWaterMl}</span> ml</bdi> · طحن <span className="num">{P.grindSize}</span>{P.mode === 'iced' && <> · ثلج <bdi dir="ltr"><span className="num">{P.iceG}</span> g</bdi> بالكوب</>}</span></div>}
          {shown?.status === 'synced_unverified' && <><div className="issue warning"><I.Info size={18} /><span>{mismatch ? 'الوصفة في xBloom تختلف عن المعروضة هنا، فأوقفنا التحضير. أعد الإرسال:' : 'تعذّر التحقق من الوصفة في xBloom، فما نقدر نقول إنها مطابقة. راجعها في التطبيق قبل التشغيل.'}</span></div>
            {mismatch && shown.diffs && <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{shown.diffs.filter(x => x.field !== 'readback').map(x => <li key={x.field}>{fieldAr(x.field)}: أرسلنا <span className="num">{String(x.sent)}</span>، المحفوظ <span className="num">{String(x.stored ?? '—')}</span></li>)}</ul>}
            <button className="btn block" onClick={send}>أعد الإرسال والتحقق</button></>}
        </div>}
        {!connected && recipe.source_url && !scaled && P.mode === 'hot' && version.params.mode === 'hot' && <a className="btn ghost block" href={recipe.source_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={18} />فتح الرابط الأصلي</a>}
        {lots.length > 0 && <div className="lot-pick"><span className="muted small">من أي عبوة؟</span>
          <div className="chips" role="radiogroup" aria-label="من أي عبوة؟" style={{ margin: 0 }}>
            {lots.map(l => <button key={l.id} type="button" role="radio" className="chip sm" aria-checked={lotId === l.id} aria-pressed={lotId === l.id} onClick={() => setLotId(l.id)}>{l.remaining_g == null ? 'عبوة' : <><bdi dir="ltr"><span className="num">{fmtG(l.remaining_g)}</span> g</bdi></>}</button>)}
            <button type="button" role="radio" className="chip sm" aria-checked={!lotId} aria-pressed={!lotId} onClick={() => setLotId('')}>بدون خصم</button>
          </div></div>}
        {low && <div className="issue warning small"><I.Alert size={16} /><span>المخزون <bdi dir="ltr"><span className="num">{fmtG(lot!.remaining_g)}</span> g</bdi> أقل من الجرعة <bdi dir="ltr"><span className="num">{P.doseG}</span> g</bdi>.</span></div>}
        {track && !bleMode && <p className="muted small" style={{ margin: 0 }}>البن ينخصم تلقائيًا بعد ربع ساعة من البدء.</p>}
      </div>
  );
  if (page) return (<>{inner}{footer && createPortal(<div className="wz-dock">{footer}</div>, document.body)}</>);
  return (<>
    <Sheet open onClose={onClose} title={`حضّر: ${recipe.title}`} footer={footer}>
      {inner}
    </Sheet>
  </>);
}

/** "حضّرت؟" card: done / cancel / later. */
export function PendingBrewCard({ brew, onConfirmed }: { brew: Brew; onConfirmed: (b: Brew) => void }) {
  const d = useStore();
  const toast = useToast();
  const r = d.recipes.find(x => x.id === brew.recipe_id);
  const [busy, setBusy] = useState(false);
  const [shortfall, setShortfall] = useState<number | null>(null);

  const confirmBrew = async (allow = false) => {
    if (!navigator.onLine) { toast('لا يوجد اتصال. لم يتم التأكيد.', 'err'); return; }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('confirm_brew', { p_session_id: brew.id, p_allow_shortfall: allow });
      if (error) throw error;
      if (data?.status === 'insufficient') { setShortfall(Number(data.remaining)); return; }
      setShortfall(null);
      await d.reload(['brews', 'lots']);
      toast(data?.deducted ? `تم — خصمنا \u200E${fmtG(data.deducted)} g من العبوة` : 'تم التأكيد');
      onConfirmed(brew); // parent owns the tasting sheet: this card unmounts once the brew is no longer pending
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true);
    try { const { error } = await supabase.rpc('cancel_brew', { p_session_id: brew.id }); if (error) throw error; await d.reload(['brews']); toast('تم الإلغاء — بدون خصم'); }
    catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };

  const left = Math.max(1, 15 - Math.floor((Date.now() - new Date(brew.created_at).getTime()) / 60000));
  return <div className="ht">
    <span className="ht-ic" style={{ background: '#F1ECE3', color: '#8C6A2A' }}><I.Clock size={22} /></span>
    <div className="grow" style={{ minWidth: 0 }}><b>حضّرت؟</b>
      <small className="ht-s ellipsis" dir="auto">{(r?.title ?? 'وصفة').split(/\s+[—–-]\s+/)[0]} · <bdi dir="ltr">{brew.dose_g} g</bdi> · يتثبّت بعد {left} د</small></div>
    {shortfall !== null
      ? <button className="ht-btn ok" disabled={busy} onClick={() => confirmBrew(true)}>تم</button>
      : <><button className="ht-btn" disabled={busy} onClick={cancel}>إلغاء</button><button className="ht-btn ok" disabled={busy} onClick={() => confirmBrew()}>تم</button></>}
  </div>;
}

/** What the suggested adjustment is, in two or three words (first thing the person said was off). */
const tweakLabel = (desc: string[]) =>
  desc.includes('حامضة بزيادة') ? 'طحنة أنعم' : desc.includes('مرّة') || desc.includes('جفاف') ? 'طحنة أخشن' : desc.includes('خفيفة') || desc.includes('نكهات ضعيفة') ? 'نسبة أقل وطحنة أنعم' : desc.includes('ثقيلة') ? 'نسبة أعلى قليلًا' : null;
const STAR_V = ['needs_work', 'ok', 'great'] as const;
const LOW_CHIPS = ['حامضة بزيادة', 'مرّة', 'تجفّف الفم', 'ناقصة حلاوة', 'خفيفة', 'نكهات ضعيفة', 'ثقيلة'];
const HIGH_CHIPS = ['حلوة', 'متوازنة', 'واضحة', 'ثقيلة'];

/** Personal tasting for a brew: 3 stars = 3 verdicts. One per person per brew; editing changes only my own. */
export function TastingSheet({ brew, onClose, initialVerdict }: { brew: Brew; onClose: () => void; initialVerdict?: 'great' | 'ok' | 'needs_work' }) {
  const d = useStore();
  const toast = useToast();
  const mine = d.tastings.find(t => t.brew_session_id === brew.id && t.user_id === d.uid);
  const other = d.tastings.find(t => t.brew_session_id === brew.id && t.user_id !== d.uid);
  const [verdict, setVerdict] = useState<'great' | 'ok' | 'needs_work' | null>(mine?.verdict ?? initialVerdict ?? null);
  const [desc, setDesc] = useState<string[]>(mine?.descriptors ?? []);
  const stars = mine?.stars ?? null; // legacy column, left as it was
  const [note, setNote] = useState(mine?.note ?? '');
  const [busy, setBusy] = useState(false);
  const r = d.recipes.find(x => x.id === brew.recipe_id);
  // an experiment rated «ممتازة» joins «وصفاتنا»: its name, where it came from and «الأصلية» can be set here (defaults are guessed, so nothing has to be touched)
  const [libOpen, setLibOpen] = useState(false);
  const [libName, setLibName] = useState(() => r?.title ?? '');
  const [libSrc, setLibSrc] = useState<SrcKey>(() => r ? sourceOf(r, id => d.recipes.find(x => x.id === id)).key : 'self');
  const [libOrig, setLibOrig] = useState(false);
  const n = verdict ? STAR_V.indexOf(verdict) + 1 : 0;
  const high = verdict === 'great';
  const label = tweakLabel(desc);
  const canTweak = !!verdict && !high && !!label && !!feedbackTweak(desc);
  const addsToLib = high && !!r && r.in_library === false;

  // words in the note that match a chip not chosen yet: one tap makes them count for the next recipe
  const said = verdict ? readNote(note).filter(x => (high ? HIGH_CHIPS : LOW_CHIPS).includes(x) && !desc.includes(x)).slice(0, 3) : [];

  const pick = (i: number) => {
    const v = STAR_V[i];
    setVerdict(v);
    const keep = v === 'great' ? HIGH_CHIPS : LOW_CHIPS;
    setDesc(ds => ds.filter(x => keep.includes(x)));
  };

  const save = async (andTweak: boolean) => {
    if (!verdict) return;
    setBusy(true);
    try {
      const row = { verdict, descriptors: desc, stars, note: note.trim() || null };
      const { error } = mine
        ? await supabase.from('tastings').update(row).eq('id', mine.id)
        : await supabase.from('tastings').insert({ household_id: brew.household_id, brew_session_id: brew.id, ...row });
      if (error) throw error;
      // an experiment rated «ممتازة» earns its place in «وصفاتنا» by itself
      if (addsToLib && r) {
        const tags = libOrig && r.coffee_id ? [...r.tags.filter(t => t !== ORIGINAL_TAG), ORIGINAL_TAG] : r.tags;
        const { error: e2 } = await supabase.from('recipes').update({ in_library: true, title: libName.trim() || r.title, source_label: SRC_LABEL[libSrc], tags }).eq('id', r.id); if (e2) throw e2;
        await d.reload(['tastings', 'recipes']); toast('تم حفظ تقييمك وأضفناها لوصفاتنا', 'ok', { label: 'شوفها', to: `recipe/${r.id}` }); }
      else { await d.reload(['tastings']); toast('تم حفظ تقييمك'); }
      onClose();
      if (andTweak) go(`recipe/${brew.recipe_id}?improve=1`);
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };

  return (<>
    <Sheet open onClose={onClose} title="كيف طلعت القهوة؟">
      <div className="stack">
        <div className="muted small">{r ? (() => { const c = d.coffees.find(x => x.id === r.coffee_id); const [a, b] = brewName(r.title, c); return b ? `${a} · ${b}` : a; })() : null}{r && isOriginal(r) && <> {<span className="rk-orig"><I.Seal size={13} />الأصلية</span>}</>}</div>
        <div className={`rt-stars s${n}`} role="radiogroup" aria-label="التقييم">
          {[0, 1, 2].map(i => <button key={i} role="radio" aria-checked={n === i + 1} aria-label={VERDICT_AR[STAR_V[i]]} className={i < n ? 'on' : ''} onClick={() => pick(i)}><I.Star size={52} filled={i < n} /></button>)}
        </div>
        <div className="rt-word" aria-live="polite">{verdict ? VERDICT_AR[verdict] : 'اضغط على نجمة'}</div>
        {verdict && <div>
          <div className="muted small" style={{ marginBottom: 6 }}>{high ? 'وش عجبك؟' : 'وش لاحظت؟'}</div>
          <div className="chips" style={{ margin: 0 }}>{(high ? HIGH_CHIPS : LOW_CHIPS).map(x =>
            <button key={x} className="chip" aria-pressed={desc.includes(x)} onClick={() => setDesc(s => s.includes(x) ? s.filter(y => y !== x) : [...s, x])}>{x}</button>)}
          </div>
        </div>}
        {verdict && <label className="rt-say">
          <span className="rt-say-h"><b>رأيك</b><small>يطلع في يوميات قهوتنا</small></span>
          <textarea className="rt-note" dir="auto" rows={2} value={note} maxLength={1000} placeholder={high ? 'وش عجبك فيها؟ كلمتين تكفي' : 'وش ودك يتغيّر المرة الجاية؟'} onChange={e => setNote(e.target.value)} />
        </label>}
        {said.length > 0 && <div className="rt-said" aria-live="polite"><span>قصدك؟</span>{said.map(x => <button key={x} type="button" onClick={() => setDesc(s => [...s, x])}><I.Plus size={14} />{x}</button>)}</div>}
        {addsToLib && r && <button type="button" className="rt-lib" onClick={() => setLibOpen(true)}><span className="grow"><small>تنضاف لوصفاتنا باسم</small><b dir="auto">{libName.trim() || r.title}</b></span><span className="rt-lib-s">المصدر: {SRC_LABEL[libSrc]}{libOrig ? ' · الأصلية' : ''}</span><I.Chevron size={16} /></button>}
        <button className="btn primary rt-go" disabled={!verdict || busy} onClick={() => save(canTweak)}>
          {busy ? <span className="spinner" /> : canTweak ? `طبّق: ${label}` : addsToLib ? 'حفظ · تنضاف لوصفاتنا' : mine ? 'تحديث تقييمي' : 'حفظ'}</button>
        <div className="rt-links">
          {canTweak && <><button disabled={busy} onClick={() => save(false)}>حفظ بدون تعديل</button><span aria-hidden>·</span></>}
          <button onClick={onClose}>تخطَّ</button>
        </div>
        {other && <div className="small muted row"><Avatar p={d.profileOf(other.user_id)} /> قيّمها {d.profileOf(other.user_id)?.display_name}: {VERDICT_AR[other.verdict]} — تقييمك مستقل.</div>}
      </div>
    </Sheet>
    {libOpen && r && <Sheet open onClose={() => setLibOpen(false)} title="تنضاف لوصفاتنا" footer={<button className="btn primary block" onClick={() => setLibOpen(false)}>تم</button>}>
      <div className="stack">
        <label className="field"><span>الاسم</span><input dir="auto" value={libName} maxLength={120} onChange={e => setLibName(e.target.value)} /></label>
        <div><div className="muted small" style={{ marginBottom: 6 }}>من وين الوصفة؟</div>
          <div className="src-opts">{SRC_KEYS.map(k => <button key={k} type="button" aria-pressed={libSrc === k} onClick={() => setLibSrc(k)}>{SRC_LABEL[k]}</button>)}</div></div>
        {r.coffee_id && <label className="src-orig"><span><b>الوصفة الأصلية لهالمحصول</b><small>من المحمصة نفسها. التعديل عليها ينسخها والأصلية تبقى كما هي</small></span>
          <input type="checkbox" className="switch" checked={libOrig} onChange={e => setLibOrig(e.target.checked)} /></label>}
      </div>
    </Sheet>}
  </>);
}

/** the brew's name in two parts: the coffee, then the recipe's own name — never the same word twice */
function brewName(title: string, coffee?: Coffee): [string, string | null] {
  const cut = title.split(/\s+[—–-]\s+/), cn = coffee ? coffee.name.replace(/\s*\(.*?\)\s*/g, ' ').trim() : '';
  const rn = (cut.length > 1 ? cut[cut.length - 1] : title).trim(), main = cn || cut[0];
  return !rn || rn === main || (cut.length === 1 && !cn) ? [main || title, null] : [main, rn];
}

/** the prep page's top: the coffee as the title, the recipe's numbers as small tags (a weighed one turns green; tapping it weighs again) */
function PrepHead({ P, title, orig, coffee, w, redo }: { P: RecipeParams; title: string; orig?: boolean; coffee?: Coffee; w: PrepDone; redo?: (k: 'beans' | 'ice') => void }) {
  const o = coffee ? originOf(coffee) : null;
  const [main, sub] = brewName(title, coffee);
  const iced = P.mode === 'iced';
  const tag = (k: 'beans' | 'ice', label: string, target: number) => {
    const v = w[k];
    return typeof v === 'number'
      ? <button type="button" className="ph-tag ok" aria-label={`${label} ${v.toFixed(1)} g، اضغط للوزن من جديد`} onClick={() => redo?.(k)}><I.Check size={14} />{label} <bdi dir="ltr">{v.toFixed(1)} g</bdi></button>
      : <span className="ph-tag">{label} <bdi dir="ltr">{target} g</bdi></span>;
  };
  return <div className="ph">
    <div className="ph-t">
      {o && <span className="ph-flag"><Flag code={o.code} size={46} /></span>}
      <div className="ph-n"><small>بسم الله نبدأ نجهّز</small><h2 dir="auto">{main}{sub && <span> · {sub}</span>}</h2></div>
    </div>
    <div className="ph-tags fade-x">
      <span className={`ph-mode ${iced ? 'cold' : 'hot'}`}>{iced ? ICED_W : HOT_W}</span>
      {tag('beans', 'البن', P.doseG)}
      <span className="ph-tag">الماء <bdi dir="ltr">{P.brewWaterMl} ml</bdi></span>
      {iced && P.iceG > 0 && tag('ice', 'ثلج', P.iceG)}
      {orig && <span className="rk-orig"><I.Seal size={13} />الأصلية</span>}
    </div>
  </div>;
}
