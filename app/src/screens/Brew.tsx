import { useState } from 'react';
import { supabase, type Brew, type Recipe, type Version } from '../lib/supabase';
import { prefFor, useStore } from '../lib/store';
import { activeLot, DESCRIPTORS, fmtG, relTime, VERDICT_AR } from '../lib/insights';
import { arError } from '../lib/errors';
import { recipeToText } from '../domain/format';
import { Avatar, Field, Sheet, copyText, go, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { OriginLine } from '../ui/Origin';
import { activeConnection, fieldAr, mappingFor, xb, xbMessage, type SyncResult } from '../lib/xbloom';
import { hasErrors, validate, type RecipeParams } from '../domain/recipe';
import { steps } from '../domain/brew';
import { feedbackTweak } from '../domain/refEngine';
import { BrewPlan, useBrewView } from './BrewPlan';

/**
 * Brew flow without a proven xBloom link: we never fake a send.
 * The user brews from the official app (or by hand), then confirms here. Stock moves only on confirm.
 */
/** `params`: this brew's version of the recipe (other amount and/or hot ↔ iced), worked out on the recipe page.
 *  Opened without it (home, coffee page), the sheet offers the same switch and starts on the user's own preferred mode.
 *  Either way the saved recipe stays unchanged; xBloom gets exactly what is shown. */
export function BrewSheet({ recipe, version, params, onClose }: { recipe: Recipe; version: Version; params?: RecipeParams; onClose: () => void }) {
  const d = useStore();
  const plan = useBrewView(version.params, params ? undefined : d.prefs.mode, prefFor(d.prefs, 'iced').iceShare);
  const P = params ?? plan.P ?? version.params;
  const scaled = P !== version.params;
  const toast = useToast();
  const lots = recipe.coffee_id ? d.lots.filter(l => l.coffee_id === recipe.coffee_id && !l.archived_at) : [];
  const coffee = recipe.coffee_id ? d.coffees.find(c => c.id === recipe.coffee_id) : undefined;
  const def = recipe.coffee_id ? activeLot(d, recipe.coffee_id) : undefined;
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

  const start = async () => {
    if (!navigator.onLine) { toast('لا يوجد اتصال.', 'err'); return; }
    setBusy(true);
    try {
      const eq = d.equipment.find(e => e.is_default) ?? null;
      const { error } = await supabase.from('brew_sessions').insert({
        household_id: recipe.household_id, recipe_id: recipe.id, recipe_version_id: version.id, lot_id: lotId || null,
        dose_g: P.doseG,
        // what was actually brewed this time (mode and amounts), so a rating of an iced brew is never read as the hot original
        equipment_snapshot: { ...(eq ?? {}), brewed: { mode: P.mode, doseG: P.doseG, brewWaterMl: P.brewWaterMl, iceG: P.iceG, grindSize: P.grindSize, derived: scaled } },
      });
      if (error) throw error;
      await d.reload(['brews']);
      toast('سجّلنا نية التحضير. بعد ما تخلص اضغط «تم التحضير».');
      onClose(); go('home');
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };

  return (
    <Sheet open onClose={onClose} title={`حضّر: ${recipe.title}`}
      footer={<button className="btn primary big block" disabled={busy || invalid} onClick={start}>{busy ? <span className="spinner" /> : <><I.Dripper size={20} />بدأت التحضير</>}</button>}>
      <div className="stack">
        {coffee && <div className="row" style={{ gap: 8, minWidth: 0 }}><OriginLine c={coffee} size={16} /><span className="small muted ellipsis" dir="auto">{[coffee.name, coffee.roaster].filter(Boolean).join(' · ')}</span></div>}
        {params ? <div className="stack" style={{ gap: 6 }}>
          <ol className="brew-steps small">{steps(P).map(s => <li key={s}>{s}</li>)}</ol>
          {scaled && <span className="small muted">لهذا التحضير فقط — الوصفة الأصلية ما تتغير</span>}
        </div> : plan.P && <BrewPlan orig={version.params} {...plan} P={plan.P} showSteps />}
        {recipe.coffee_id && <button className="link-btn" style={{ alignSelf: 'flex-start', minHeight: 0, padding: 0 }} onClick={() => { onClose(); go(`brew?coffee=${recipe.coffee_id}&src=ours`); }}><I.Book size={16} />غيّر الوصفة</button>}
        {!connected ? <>
          <div className="xb-line"><I.Machine size={16} /><span className="grow">{conn?.status === 'expired' ? 'انتهت جلسة xBloom' : 'xBloom غير مربوط'} — حضّرها من تطبيق xBloom بنفس الإعدادات</span>
            <button className="link-btn" onClick={() => { onClose(); go('settings'); }}>{conn?.status === 'expired' ? 'أعد الربط' : 'ربط'}</button>
            <button className="icon-btn soft sm" aria-label="نسخ الإعدادات" onClick={async () => { await copyText(recipeToText(P, recipe.title)); toast('تم نسخ الإعدادات'); }}><I.Copy size={16} /></button></div>
        </> : <div className="card flat stack" style={{ marginBottom: 0 }}>
          <div className="row between"><b>تطبيق xBloom</b><span className="small muted ltr">{conn?.account_hint}</span></div>
          {!shown && !syncBusy && <button className="btn primary block" disabled={invalid} onClick={send}><I.Share size={18} />أرسل الوصفة إلى xBloom</button>}
          {invalid && <div className="issue error"><I.Alert size={18} /><span>في الوصفة قيم خارج حدود الجهاز. عدّلها أولًا.</span></div>}
          {syncBusy && <div className="issue okay"><span className="spinner" /><span>جارٍ الإرسال والتحقق…</span></div>}
          {syncErr && <div className="issue error"><I.Alert size={18} /><span>{syncErr}</span></div>}
          {syncErr && <button className="btn block" onClick={send}>حاول مرة ثانية</button>}
          {shown?.status === 'sending' && <div className="issue warning"><I.Clock size={18} /><span>فيه إرسال لنفس الوصفة شغال الحين (يمكن من الجوال الثاني). انتظر ثواني ثم <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={send}>تحقق</button>.</span></div>}
          {shown?.status === 'unknown' && <div className="issue warning"><I.Alert size={18} /><span>انقطع الاتصال أثناء الإرسال، وما نعرف إذا وصلت. ما نعيد الإنشاء أعمى — <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={send}>تحقق الآن</button> وبنبحث عنها في حسابك أولًا.</span></div>}
          {(shown?.status === 'synced_verified' || shown?.status === 'synced_unverified') && <>
            <div className={`issue ${shown.status === 'synced_verified' ? 'okay' : 'warning'}`}>{shown.status === 'synced_verified' ? <I.Check size={18} /> : <I.Info size={18} />}
              <span>{shown.status === 'synced_verified' ? (shown.reused ? 'الوصفة موجودة في حسابك وكل إعداداتها مطابقة.' : 'تمت المزامنة والتحقق: الوصفة في «وصفاتي» بتطبيق xBloom وكل الإعدادات مطابقة.') : 'تمت المزامنة دون تحقق كامل — بعض القيم مختلفة:'}</span></div>
            {shown.status === 'synced_unverified' && shown.diffs && shown.diffs.length > 0 && <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>{shown.diffs.map(x => <li key={x.field}>{fieldAr(x.field)}: أرسلنا <span className="num">{String(x.sent)}</span>، المحفوظ <span className="num">{String(x.stored ?? '—')}</span></li>)}</ul>}
            {shown.share_url && shown.status === 'synced_verified' && <a className="btn block" href={shown.share_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={18} />افتح الوصفة في xBloom</a>}
            <p className="muted small" style={{ margin: 0 }}>{shown.share_verified ? 'الرابط يفتح نفس الوصفة. ' : ''}ابدأ التحضير من تطبيق xBloom، ثم ارجع واضغط «بدأت التحضير». الإرسال ما يشغّل الجهاز.</p>
          </>}
        </div>}
        {recipe.source_url && !scaled && P.mode === 'hot' && version.params.mode === 'hot' && <a className="btn ghost block" href={recipe.source_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={18} />فتح الرابط الأصلي</a>}
        {lots.length > 0 && <div className="lot-pick"><span className="muted small">من أي عبوة؟</span>
          <div className="chips" role="radiogroup" aria-label="من أي عبوة؟" style={{ margin: 0 }}>
            {lots.map(l => <button key={l.id} type="button" role="radio" className="chip sm" aria-checked={lotId === l.id} aria-pressed={lotId === l.id} onClick={() => setLotId(l.id)}>{l.remaining_g == null ? 'عبوة' : <><span className="num">{fmtG(l.remaining_g)}</span> غ</>}</button>)}
            <button type="button" role="radio" className="chip sm" aria-checked={!lotId} aria-pressed={!lotId} onClick={() => setLotId('')}>بدون خصم</button>
          </div></div>}
        {low && <div className="issue warning small"><I.Alert size={16} /><span>المخزون <span className="num">{fmtG(lot!.remaining_g)}</span> غ أقل من الجرعة <span className="num">{P.doseG}</span> غ.</span></div>}
        <p className="muted small" style={{ margin: 0 }}>البن ينخصم لما تضغط «تم التحضير».</p>
      </div>
    </Sheet>
  );
}

/** "حضّرت؟" card: done / cancel / later. */
export function PendingBrewCard({ brew, onConfirmed }: { brew: Brew; onConfirmed: (b: Brew) => void }) {
  const d = useStore();
  const toast = useToast();
  const r = d.recipes.find(x => x.id === brew.recipe_id);
  const [busy, setBusy] = useState(false);
  const [shortfall, setShortfall] = useState<number | null>(null);
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;

  const confirmBrew = async (allow = false) => {
    if (!navigator.onLine) { toast('لا يوجد اتصال. لم يتم التأكيد.', 'err'); return; }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc('confirm_brew', { p_session_id: brew.id, p_allow_shortfall: allow });
      if (error) throw error;
      if (data?.status === 'insufficient') { setShortfall(Number(data.remaining)); return; }
      setShortfall(null);
      await d.reload(['brews', 'lots']);
      toast(data?.deducted ? `تم — خصمنا ${fmtG(data.deducted)} غ من العبوة` : 'تم التأكيد');
      onConfirmed(brew); // parent owns the tasting sheet: this card unmounts once the brew is no longer pending
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true);
    try { const { error } = await supabase.rpc('cancel_brew', { p_session_id: brew.id }); if (error) throw error; await d.reload(['brews']); toast('تم الإلغاء — بدون خصم'); }
    catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };

  return (<>
    {<div className="card" style={{ borderInlineStart: '4px solid var(--accent)' }}>
      <div className="row between"><span className="row"><I.Clock size={18} style={{ color: 'var(--accent)' }} /><b>حضّرت؟</b></span><span className="small muted">{relTime(brew.created_at)}</span></div>
      <div className="small muted" style={{ margin: '4px 0 10px' }}>{r?.title ?? 'وصفة'} · <span className="num">{brew.dose_g}</span> غ{brew.created_by !== d.uid ? ` · بدأها ${d.profileOf(brew.created_by)?.display_name ?? ''}` : ''}</div>
      {shortfall !== null ? <div className="stack">
        <div className="issue warning"><I.Alert size={18} /><span>المخزون المسجل <span className="num">{fmtG(shortfall)}</span> غ فقط. نكمل ونصفّر العبوة؟</span></div>
        <div className="row"><button className="btn primary grow" disabled={busy} onClick={() => confirmBrew(true)}>نعم، صفّرها</button><button className="btn grow" onClick={() => setShortfall(null)}>رجوع</button></div>
      </div> : <div className="row">
        <button className="btn primary grow" disabled={busy} onClick={() => confirmBrew()}>تم التحضير</button>
        <button className="btn grow" disabled={busy} onClick={cancel}>إلغاء</button>
        <button className="btn ghost" onClick={() => setHidden(true)}>لاحقًا</button>
      </div>}
    </div>}
  </>);
}

/** Personal tasting for a brew. One per person per brew; editing changes only my own. */
export function TastingSheet({ brew, onClose }: { brew: Brew; onClose: () => void }) {
  const d = useStore();
  const toast = useToast();
  const mine = d.tastings.find(t => t.brew_session_id === brew.id && t.user_id === d.uid);
  const other = d.tastings.find(t => t.brew_session_id === brew.id && t.user_id !== d.uid);
  const [verdict, setVerdict] = useState<'great' | 'ok' | 'needs_work' | null>(mine?.verdict ?? null);
  const [desc, setDesc] = useState<string[]>(mine?.descriptors ?? []);
  const stars = mine?.stars ?? null; // stars kept for older tastings; verdict + descriptors are enough
  const [note, setNote] = useState(mine?.note ?? '');
  const [busy, setBusy] = useState(false);
  const [fix, setFix] = useState<string | null>(null); // after saving a not-great verdict: what we can adjust for them
  const r = d.recipes.find(x => x.id === brew.recipe_id);

  const save = async () => {
    if (!verdict) return;
    setBusy(true);
    try {
      const row = { verdict, descriptors: desc, stars, note: note.trim() || null };
      const { error } = mine
        ? await supabase.from('tastings').update(row).eq('id', mine.id)
        : await supabase.from('tastings').insert({ household_id: brew.household_id, brew_session_id: brew.id, ...row });
      if (error) throw error;
      await d.reload(['tastings']); toast('تم حفظ تقييمك');
      const fb = verdict !== 'great' ? feedbackTweak(desc) : null;
      if (fb) setFix(fb.notes[0]); else onClose();
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };

  if (fix) return (
    <Sheet open onClose={onClose} title="نعدّلها لك؟"
      footer={<div className="row"><button className="btn ghost" onClick={onClose}>لاحقًا</button><button className="btn primary" onClick={() => { onClose(); go(`recipe/${brew.recipe_id}?improve=1`); }}><I.Tune size={18} />عدّلها لي</button></div>}>
      <div className="stack"><div className="muted small">{r?.title}</div><p style={{ margin: 0 }}>{fix}</p>
        <p className="muted small" style={{ margin: 0 }}>نفتح لك التعديل المقترح تشوفه قبل الحفظ. الوصفة الأصلية ما تتغير إلا إذا حفظته.</p></div>
    </Sheet>);

  return (
    <Sheet open onClose={onClose} title="كيف طلعت القهوة؟"
      footer={<div className="row"><button className="btn ghost" onClick={onClose}>لاحقًا</button><button className="btn primary" disabled={!verdict || busy} onClick={save}>{busy ? <span className="spinner" /> : mine ? 'تحديث تقييمي' : 'حفظ'}</button></div>}>
      <div className="stack">
        <div className="muted small">{r?.title}</div>
        <div className="pill-verdict">{(['great', 'ok', 'needs_work'] as const).map(v =>
          <button key={v} aria-pressed={verdict === v} onClick={() => { setVerdict(v); const keep = v === 'great' ? ['حلوة', 'متوازنة', 'واضحة', 'ثقيلة'] : DESCRIPTORS.filter(x => !['متوازنة', 'واضحة'].includes(x)); setDesc(ds => ds.filter(x => keep.includes(x))); }}>{v === 'great' ? <I.Star size={20} filled /> : v === 'ok' ? <I.Check size={20} /> : <I.Pencil size={20} />}{VERDICT_AR[v]}</button>)}
        </div>
        {verdict && <div>
          <div className="muted small" style={{ marginBottom: 6 }}>{verdict === 'great' ? 'وش عجبك؟ (اختياري)' : 'وش لاحظت؟ يساعدنا نعدّلها لك'}</div>
          <div className="chips" style={{ margin: 0 }}>{(verdict === 'great' ? ['حلوة', 'متوازنة', 'واضحة', 'ثقيلة'] : DESCRIPTORS.filter(x => !['متوازنة', 'واضحة'].includes(x))).map(x =>
            <button key={x} className="chip" aria-pressed={desc.includes(x)} onClick={() => setDesc(s => s.includes(x) ? s.filter(y => y !== x) : [...s, x])}>{x}</button>)}
          </div>
        </div>}
        <Field label="ملاحظة (اختياري)"><textarea style={{ minHeight: 70 }} value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></Field>
        {other && <div className="small muted row"><Avatar p={d.profileOf(other.user_id)} /> قيّمها {d.profileOf(other.user_id)?.display_name}: {VERDICT_AR[other.verdict]} — تقييمك مستقل.</div>}
      </div>
    </Sheet>
  );
}
