import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, type Recipe } from '../lib/supabase';
import { prefFor, useStore } from '../lib/store';
import { launchRot, rankRecipesForCoffee, suggestCoffee } from '../lib/insights';
import { duplicateId } from '../lib/errors';
import { blankRecipe, canonical, hasErrors, nearlySame, SAFE, validate, type RecipeParams } from '../domain/recipe';
import { extractUrl, isXbloomShare, missingLabel, normalizeUrl, parseRecipe } from '../domain/parse';
import { looksLikeCoffee } from '../domain/coffeeParse';
import { cupMl, derive, steps, type BrewView } from '../domain/brew';
import { GOALS, KIND_AR, MATCH_AR, type Goal } from '../domain/refEngine';
import { importMissing, importParams, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
import { Sheet, back, copyText, go, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { IssueList, NumInput, RecipeEditor } from './RecipeEditor';
import { BrewSheet } from './Brew';
import { CoffeeForm, Thumb } from './Coffees';
import { OurRow, baseName, suggestFor, useTemplate } from './Recipes';

/** What was pasted: an xBloom share link (read from xBloom) or an assistant's reply. */
type Pasted = { kind: 'link' | 'reply'; params: RecipeParams; orig: RecipeParams; title: string; url?: string; warnings: string[]; missing: string[]; format?: string };
type Conflict = { id: string; title: string; kind: 'near' | 'params' | 'link' };

/** Short labels for the taste tiles (the engine keeps its own goal names). «متوازنة» is the default: no tile selected. */
const TASTE_TILES: [Goal, string][] = [['حلاوة أكثر', 'حلاوة'], ['فاكهية', 'فاكهية'], ['قوام أعلى', 'قوام'], ['حموضة أقل', 'أقل حموضة'], ['وضوح', 'وضوح']];
const r1 = (n: number) => Math.round(n * 10) / 10;

function Stepper({ value, unit, label, onChange, step }: { value: number; unit: string; label: string; onChange: (n: number) => void; step: number }) {
  return <div className="bp-step" role="group" aria-label={label}>
    <button type="button" className="bp-step-b" aria-label={`${label}: أكثر`} onClick={() => onChange(value + step)}><I.Plus size={18} /></button>
    <div className="bp-step-v"><NumInput label={label} value={value} onChange={n => Number.isFinite(n) && onChange(n)} /><small>{unit}</small></div>
    <button type="button" className="bp-step-b" aria-label={`${label}: أقل`} onClick={() => onChange(value - step)}><I.Minus size={18} /></button>
  </div>;
}

/** «حضّر»: coffee, amounts, hot/iced and one paste box — the recipe appears by itself (ours first, else suggested). Saving is part of pressing «حضّر». */
/** `saveOnly` (from «وصفاتنا ← + وصفة»): the same page, but the button creates the recipe instead of brewing it. */
export function BrewScreen({ coffeeId, initialMode, initialGoal, initialDose, initialBrew, initialStrength, saveOnly }: { coffeeId?: string; initialMode?: string; initialGoal?: string; initialDose?: number; initialBrew?: string; initialStrength?: number; saveOnly?: boolean }) {
  const d = useStore();
  const toast = useToast();
  const tpl = useTemplate();
  const { busy, run } = useAction();

  const [coffee, setCoffee] = useState<string>(() => coffeeId ?? (saveOnly ? '' : d.uid ? suggestCoffee(d, d.uid, d.prefs, launchRot)?.coffee.id : undefined) ?? d.coffees.find(c => !c.archived_at)?.id ?? '');
  const coffeeTouched = useRef(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const [brewMode, setBrewMode] = useState<'hot' | 'iced'>(() => initialBrew === 'iced' ? 'iced' : initialBrew === 'hot' ? 'hot' : d.prefs.mode);
  const [doseUser, setDoseUser] = useState<number | null>(initialDose && Number.isFinite(initialDose) ? initialDose : null);
  const [strength, setStrength] = useState<-1 | 0 | 1>(() => (initialStrength === 1 || initialStrength === -1 ? initialStrength : 0));
  const [goal, setGoal] = useState<Goal>(() => (GOALS as readonly string[]).includes(initialGoal ?? '') ? initialGoal as Goal : 'متوازنة');
  const [forceRef, setForceRef] = useState(initialMode === 'ref' || initialMode === 'manual');
  const [pickId, setPickId] = useState<string | null>(null);
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const [params, setParams] = useState<RecipeParams>(() => blankRecipe(d.prefs));
  const [paramsKey, setParamsKey] = useState('');
  const [pasted, setPasted] = useState<Pasted | null>(null);
  const [pasteTxt, setPasteTxt] = useState('');
  const [pasteErr, setPasteErr] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askNote, setAskNote] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [newCoffee, setNewCoffee] = useState<string | false>(false);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [near, setNear] = useState<{ id: string; title: string; retry: () => void } | null>(null);
  const [sheet, setSheet] = useState<{ id: string; view: BrewView | null } | null>(null);

  const coffees = d.coffees.filter(c => !c.archived_at);
  const coffeeObj = coffees.find(x => x.id === coffee);
  useEffect(() => { stripRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: coffeeTouched.current ? 'smooth' : 'auto' }); }, [coffee]);

  // saved recipes: this coffee's first (ranked for me), every other one reachable from «غيّرها»
  const ours = useMemo(() => !saveOnly && coffee && d.uid ? rankRecipesForCoffee(d, d.uid, coffee, brewMode).filter(x => x.recipe.current_version_id) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coffee, brewMode, d.recipes, d.brews, d.tastings, d.uid, saveOnly]);
  const others = useMemo(() => saveOnly ? [] : d.recipes.filter(x => !x.archived_at && x.kind === 'structured' && x.current_version_id && !ours.some(o => o.recipe.id === x.id))
    .sort((a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)), [d.recipes, ours, saveOnly]);
  useEffect(() => { setPickId(null); setNameEdit(null); if (coffeeTouched.current) setForceRef(false); }, [coffee]);

  const pickedRec: Recipe | undefined = pickId ? (ours.find(x => x.recipe.id === pickId)?.recipe ?? others.find(x => x.id === pickId)) : undefined;
  const kind: 'pasted' | 'ours' | 'ref' = pasted ? 'pasted' : saveOnly ? 'ref' : pickedRec ? 'ours' : forceRef ? 'ref' : ours.length ? 'ours' : 'ref';
  const oursRec = kind === 'ours' ? (pickedRec ?? ours[0]?.recipe) : undefined;
  const oursV = oursRec ? d.versions.find(v => v.id === oursRec.current_version_id) : undefined;

  // suggested recipe: computed locally from what the house saved (instant)
  const mineNow = prefFor(d.prefs, brewMode);
  const refDose = doseUser ?? mineNow.doseG;
  const refDoseOk = refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : d.prefs.doseG;
  const sug = useMemo(() => kind === 'ref' && coffeeObj ? suggestFor(d, coffeeObj.id, refDoseOk, goal, { mode: brewMode, strength }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, coffeeObj, d.recipes, d.versions, d.brews, d.tastings, d.coffees, d.uid, refDoseOk, goal, brewMode, strength]);
  const sugKey = sug ? `${coffeeObj?.id}|${sug.label}|${JSON.stringify(sug.params)}` : '';
  useEffect(() => { if (!sug) return; setParams(sug.params); setParamsKey(sugKey); setConflict(null); setNear(null); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sugKey]);

  // the recipe as it will be brewed this time (the saved one is never changed by the amounts above)
  const view: BrewView = { mode: brewMode, ...(doseUser != null ? { doseG: doseUser } : {}) };
  const P: RecipeParams | null = useMemo(() => {
    if (kind === 'ours') return oursV ? derive(oursV.params, view) : null;
    if (kind === 'pasted') return pasted && Number.isFinite(pasted.params.doseG) && Number.isFinite(pasted.params.brewWaterMl) ? derive(pasted.params, view) : pasted?.params ?? null;
    return sug ? (paramsKey === sugKey ? params : sug.params) : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, oursV, pasted, sug, params, paramsKey, sugKey, brewMode, doseUser]);

  const cupNow = P ? cupMl(P) : Math.round(refDose * mineNow.cupMl / Math.max(1, mineNow.doseG));
  const ratioNow = P && P.doseG > 0 ? cupMl(P) / P.doseG : mineNow.cupMl / Math.max(1, mineNow.doseG);
  const doseNow = P?.doseG ?? refDose;
  const setDose = (g: number) => setDoseUser(Math.max(SAFE.doseG.min, Math.min(SAFE.doseG.max, r1(g))));

  // name: a saved recipe keeps its own; a new one shows an editable name that is clearly marked as suggested until the user types
  const autoName = kind === 'ours' ? (oursRec?.title ?? '')
    : kind === 'pasted' ? (pasted?.title.trim() || `${baseName(coffeeObj?.name) || 'وصفة'} — ${pasted?.kind === 'link' ? 'من رابط' : 'من مساعد'}`)
    : `${baseName(coffeeObj?.name)} — ${goal === 'متوازنة' ? 'مقترح' : goal}`;
  const nameShown = nameEdit ?? autoName;
  const uniqueName = () => {
    const base = nameShown.trim();
    if (nameEdit !== null) return base;
    const taken = new Set(d.recipes.filter(r => !r.archived_at).map(r => r.title.trim()));
    if (!taken.has(base)) return base;
    let n = 2; while (taken.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  };

  const issues = P && kind !== 'ours' ? validate(kind === 'pasted' ? pasted!.params : P) : [];
  const stillMissing = (pasted?.missing ?? []).filter(m => {
    const mm = m.match(/^pours\.(\d+)\.(\w+)$/);
    const v = mm ? (pasted!.params.pours[Number(mm[1])] as unknown as Record<string, unknown>)?.[mm[2]] : (pasted!.params as unknown as Record<string, unknown>)[m];
    return v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
  });
  const canGo = kind === 'ours' ? !!oursV
    : kind === 'pasted' ? !!pasted && nameShown.trim() !== '' && !hasErrors(issues) && stillMissing.length === 0
    : !!sug && !!P && nameShown.trim() !== '' && !hasErrors(issues);

  // ───── paste: one box for an xBloom link or an assistant's reply ─────
  const acceptPaste = (p: Pasted) => {
    setPasted(p); setNameEdit(null); setDoseUser(null); setPickId(null); setConflict(null); setNear(null); setPasteTxt(''); setPasteErr(null);
    if (p.params.mode === 'hot' || p.params.mode === 'iced') setBrewMode(p.params.mode);
  };
  const processPaste = async (t: string) => {
    setPasteTxt(t); setPasteErr(null);
    const trimmed = t.trim(); if (!trimmed) return;
    const u = extractUrl(trimmed);
    const rest = u ? trimmed.replace(u, '').trim() : '';
    if (u && (rest.length < 3 || (isXbloomShare(u) && rest.length < 140 && !/[{}]/.test(rest)))) {
      if (!isXbloomShare(u)) { setPasteErr('هذا رابط عادي. هنا نقرأ روابط xBloom فقط، والروابط الثانية تحفظها من «وصفاتنا ← + وصفة».'); return; }
      setReading(true);
      try {
        const r = await xb<ImportResult>({ action: 'import', url: u });
        const p = { ...blankRecipe({ mode: 'hot' }), ...importParams(r) } as RecipeParams;
        acceptPaste({ kind: 'link', params: p, orig: p, title: r.title, url: u, warnings: r.warnings, missing: importMissing(r) });
      } catch (e) { setPasteErr(xbMessage(e)); }
      finally { setReading(false); }
      return;
    }
    if (looksLikeCoffee(trimmed)) { setPasteErr('هذي بيانات محصول مو وصفة. أضفها من «المحاصيل».'); return; }
    const r = parseRecipe(trimmed);
    if (!r.ok || r.format === 'unknown') { setPasteErr('ما قدرنا نقرأ الوصفة. اضغط «انسخ الطلب» وخذ رد من مساعدك.'); return; }
    const base = blankRecipe({ mode: r.params.mode ?? 'hot' });
    const merged = { ...base, ...r.params, grindSize: r.params.grindSize ?? NaN, grindRpm: r.params.grindRpm ?? NaN,
      pours: (r.params.pours ?? []).map(x => ({ volumeMl: x.volumeMl ?? NaN, temperatureC: x.temperatureC ?? NaN, flowMlS: x.flowMlS ?? NaN, pattern: x.pattern ?? ('' as never), pauseAfterS: x.pauseAfterS ?? NaN })) } as RecipeParams;
    if (!merged.pours.length) merged.pours = base.pours.map(x => ({ ...x, volumeMl: NaN, temperatureC: NaN }));
    acceptPaste({ kind: 'reply', params: merged, orig: merged, title: r.title ?? '', warnings: [], missing: r.missing, format: r.format });
  };
  const pasteFromClipboard = async () => {
    try { await processPaste(await navigator.clipboard.readText()); }
    catch { toast('اسمح بالوصول للحافظة أو الصق في الخانة.', 'err'); }
  };
  const copyAsk = async () => {
    await copyText(tpl(coffee || undefined, { goal, dose: refDoseOk, mode: brewMode, strength, note: askNote }));
    toast(`تم نسخ طلب وصفة ${brewMode === 'iced' ? 'باردة' : 'حارة'} — أرسله لمساعدك ثم الصق رده هنا`);
    setAskOpen(false);
  };

  // ───── pressing «حضّر» ─────
  const brewView: BrewView | null = kind === 'ref' ? null : view;
  const commit = (brewAfter: boolean, allowDup = false, sure = false) => run(async () => {
    if (!P || (kind !== 'ref' && kind !== 'pasted')) return;
    setConflict(null); setNear(null);
    const np = kind === 'pasted' ? pasted!.params : P;
    if (!sure && !allowDup) { // practically the same as a recipe we already have? say so once (exact copies are caught by the server)
      const hit = d.recipes.filter(r => !r.archived_at && r.kind === 'structured' && (!coffee || r.coffee_id === coffee)).find(r => {
        const v = d.versions.find(x => x.id === r.current_version_id); return v && nearlySame(v.params, np) && JSON.stringify(canonical(v.params)) !== JSON.stringify(canonical(np));
      });
      if (hit) { setNear({ id: hit.id, title: hit.title, retry: () => { void commit(brewAfter, false, true); } }); return; }
    }
    const title = uniqueName();
    const equipment = d.equipment.find(e => e.is_default) ?? null;
    const payload: Record<string, unknown> = kind === 'ref' && sug
      ? { title, source_type: sug.baseRecipeId ? 'fork' : 'manual', parent_recipe_id: sug.baseRecipeId, source_label: 'وصفة مقترحة', params: canonical(np), mode: np.mode, goal,
          explanation: [sug.label, ...sug.notes].join('\n'), equipment_snapshot: equipment, allow_duplicate: allowDup, change_summary: allowDup ? 'تجربة بنفس إعدادات وصفة موجودة' : null }
      : { title, source_type: pasted!.kind === 'link' ? 'xbloom_import' : pasted!.format === 'json' ? 'paste_json' : 'paste_text', params: canonical(np), mode: np.mode,
          ...(pasted!.kind === 'link' && pasted!.url ? { source_url: pasted!.url, source_url_norm: normalizeUrl(pasted!.url), source_label: 'xBloom' } : {}),
          equipment_snapshot: equipment, allow_duplicate: allowDup, change_summary: allowDup ? 'تجربة بنفس إعدادات وصفة موجودة' : null };
    const { data, error } = await supabase.rpc('create_recipe', { p: { coffee_id: coffee || null, tags: [], ...payload } });
    if (error) {
      const id = duplicateId(error);
      if (id) { // the very same recipe is already saved: use it instead of asking
        if (/duplicate_link/.test(error.message) || !allowDup) { toast('عندكم نفس الوصفة، استخدمناها'); setPasted(null); setPickId(id); if (brewAfter) setSheet({ id, view: brewView ?? view }); return; }
      }
      throw error;
    }
    await d.reload(['recipes', 'versions']);
    const id = data as string;
    toast(`حفظناها باسم «${title}»`);
    if (saveOnly) { go(`recipe/${id}`); return; }
    setPasted(null); setForceRef(false); setPickId(id); setNameEdit(null);
    if (brewAfter) setSheet({ id, view: kind === 'pasted' ? view : null });
    setDetailsOpen(false);
  });
  const onGo = () => {
    if (saveOnly) { void commit(false); return; }
    if (kind === 'ours' && oursRec) { setSheet({ id: oursRec.id, view }); return; }
    void commit(true);
  };

  const sheetRec = sheet ? d.recipes.find(r => r.id === sheet.id) : undefined;
  const sheetVer = sheetRec ? d.versions.find(v => v.id === sheetRec.current_version_id) : undefined;
  const sheetP = useMemo(() => sheetVer ? (sheet?.view ? derive(sheetVer.params, sheet.view) : sheetVer.params) : undefined, [sheetVer, sheet]);

  const iced = P?.mode === 'iced';
  const facts = P && Number.isFinite(P.grindSize) ? <>طحنة <b className="num">{P.grindSize}</b> · <b className="num">{Math.round(P.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, P.brewWaterMl))}</b>° · <b className="num">{P.pours.length}</b> {P.pours.length === 1 ? 'صبة' : 'صبات'}</> : <>اضغط لإكمال التفاصيل</>;
  const sourceLabel = kind === 'ours' ? 'من وصفاتنا' : kind === 'pasted' ? (pasted?.kind === 'link' ? 'من رابطك' : 'من مساعدك') : 'مقترحة لك';

  return (<>
    <div className="topbar">{saveOnly && <button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button>}<h1 className="grow">{saveOnly ? 'وصفة جديدة' : 'حضّر'}</h1>
      <div className={`bp-mode ${brewMode === 'iced' ? 'is-iced' : 'is-hot'}`} role="radiogroup" aria-label="حار أو بارد">
        <button type="button" role="radio" aria-checked={brewMode === 'hot'} onClick={() => { setBrewMode('hot'); }}>حار</button>
        <button type="button" role="radio" aria-checked={brewMode === 'iced'} onClick={() => { setBrewMode('iced'); }}>بارد</button>
      </div></div>

    <div className="bp-sec">
      <span className="bp-lbl">المحصول</span>
      <div className="coffee-strip bp-cofs" role="radiogroup" aria-label="المحصول" ref={stripRef}>
        {coffees.map(cf => <button key={cf.id} type="button" role="radio" aria-checked={coffee === cf.id} className="bp-cof" onClick={() => { coffeeTouched.current = true; setCoffee(cf.id); }}>
          <Thumb c={cf} size="xs" /><span dir="auto">{baseName(cf.name)}</span></button>)}
        {saveOnly && coffee && <button type="button" className="bp-cof add" onClick={() => { coffeeTouched.current = true; setCoffee(''); }}><I.Minus size={20} /><span>بدون محصول</span></button>}
        <button type="button" className="bp-cof add" onClick={() => setNewCoffee('')}><I.Plus size={20} /><span>{coffees.length ? 'جديد' : 'أضف محصولك'}</span></button>
      </div>
    </div>

    <div className="bp-sec">
      <div className="bp-amounts">
        <Stepper label="البن بالجرام" unit="غ" value={doseNow} step={1} onChange={setDose} />
        <Stepper label={iced ? 'الكوب بالملّي (ماء + ثلج)' : 'الكوب بالملّي'} unit="مل" value={cupNow} step={10} onChange={ml => setDose(ml / ratioNow)} />
      </div>
      {iced && P && <div className="bp-split">
        <div className="hotw"><b className="num">{P.brewWaterMl} مل</b><small>ماء حار، يصبه الجهاز</small></div>
        <div className="ice"><b className="num">{P.iceG} غ</b><small>ثلج، تحطه أنت بالكوب</small></div>
      </div>}
    </div>

    {kind === 'ref' && coffeeObj && <div className="bp-sec">
      <div className="bp-seg3" role="radiogroup" aria-label="القوة">
        {([[-1, 'أخف'], [0, 'عادية'], [1, 'أقوى']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={strength === v} onClick={() => setStrength(v)}>{l}</button>)}
      </div>
      <div className="bp-tastes" role="group" aria-label="المذاق">
        {TASTE_TILES.map(([g, l]) => <button key={g} type="button" aria-pressed={goal === g} onClick={() => setGoal(goal === g ? 'متوازنة' : g)}>{l}</button>)}
      </div>
    </div>}

    <div className="bp-sec">
      {pasted
        ? <div className="bp-pasted"><I.Check size={18} /><span className="grow">تم اللصق: {pasted.kind === 'link' ? 'وصفة من رابط xBloom' : 'وصفة من مساعدك'}</span>
            <button type="button" className="link-btn" onClick={() => { setPasted(null); setNameEdit(null); setDoseUser(null); }}>إزالة</button></div>
        : reading
          ? <div className="bp-reading"><span className="spinner" /><span>نقرأ الوصفة من xBloom…</span></div>
          : <div className={`bp-paste${askOpen ? ' open' : ''}${pasteErr ? ' err' : ''}`}>
              <div className="bp-paste-row">
                <textarea rows={1} dir="rtl" value={pasteTxt} aria-label="الصق رابط xBloom أو رد المساعد" placeholder="الصق رابط xBloom أو رد المساعد" onChange={e => void processPaste(e.target.value)} />
                <button type="button" className="bp-mini icon" aria-label="لصق من الحافظة" onClick={() => void pasteFromClipboard()}><I.Clipboard size={18} /></button>
                <button type="button" className="bp-mini" aria-expanded={askOpen} onClick={() => setAskOpen(o => !o)}>انسخ الطلب</button>
              </div>
              {askOpen && <div className="bp-ask">
                <input dir="auto" value={askNote} onChange={e => setAskNote(e.target.value)} maxLength={300} placeholder="ملاحظة للمساعد (اختياري)" aria-label="ملاحظة للمساعد" />
                <button type="button" className="bp-mini dark" onClick={() => void copyAsk()}><I.Copy size={16} />انسخ</button>
                <small className="muted">الطلب ياخذ معه المحصول والجرامات والمذاق والقوة، فالملاحظة للشيء الخاص بس.</small>
              </div>}
              {pasteErr && <div className="bp-err"><I.Alert size={16} /><span>{pasteErr}</span><button type="button" className="link-btn" onClick={() => { setPasteTxt(''); setPasteErr(null); }}>امسح</button></div>}
            </div>}
    </div>

    {!coffeeObj && kind === 'ref' && <div className="banner info small"><I.Info size={18} /><span>{saveOnly ? 'اختر محصولًا ونجهّز لك وصفة مقترحة، أو الصق رابط xBloom أو رد المساعد.' : coffees.length ? 'اختر المحصول فوق ونجهّز لك وصفته.' : 'أضف محصولك ونجهّز لك وصفته.'}</span></div>}

    {P && (kind !== 'ref' || sug) && <div className={`bp-card ${iced ? 'is-iced' : 'is-hot'}`}>
      <div className="bp-card-top"><span>{sourceLabel}</span>{!saveOnly && <button type="button" className="link-btn" onClick={() => setChangeOpen(true)}>غيّرها</button>}</div>
      {kind === 'ours'
        ? <b className="bp-title" dir="auto">{nameShown}</b>
        : <div className="bp-name"><label htmlFor="bp-name">اسم الوصفة</label>
            <div className="bp-name-in"><input id="bp-name" dir="auto" value={nameShown} maxLength={120} onChange={e => setNameEdit(e.target.value)} /><I.Pencil size={16} /></div>
            {nameEdit === null && <small>{kind === 'pasted' && pasted?.kind === 'link' ? 'الاسم من الرابط، اضغط لتغييره' : 'اسم مقترح، اضغط لتغييره'}</small>}</div>}
      <button type="button" className="bp-facts" onClick={() => setDetailsOpen(true)}><span>{facts}</span><I.Chevron size={16} /></button>
      {kind === 'ours' && oursRec && oursRec.mode !== P.mode && <small className="bp-note">الوصفة محفوظة {oursRec.mode === 'iced' ? 'باردة' : 'حارة'}، حوّلناها {P.mode === 'iced' ? 'لبارد' : 'لحار'} لهذا التحضير فقط.</small>}
    </div>}

    {pasted?.warnings.map(w => <div key={w} className="issue warning"><I.Info size={18} /><span>{WARN_AR(w)}</span></div>)}
    {kind === 'pasted' && stillMissing.length > 0 && <div className="issue error"><I.Alert size={18} /><span>ناقص في الرد: {stillMissing.map(missingLabel).join('، ')}. أكمله من «طحنة · حرارة · صبات» تحت، ما نخمّن.</span></div>}
    {kind !== 'ours' && P && hasErrors(issues) && <IssueList issues={issues.filter(x => x.severity === 'error')} />}
    {near && <div className="card stack">
      <div className="banner info" style={{ display: 'block' }}><b>تشبه وصفة عندكم: «{near.title}»</b>
        <div className="small" style={{ marginTop: 4 }}>نفس النسبة والطحنة والحرارة تقريبًا.</div>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          <button className="btn sm primary" onClick={() => { const id = near.id; setNear(null); setPasted(null); setPickId(id); setSheet({ id, view }); }}><I.Dripper size={16} />حضّر الموجودة</button>
          <button className="btn sm" disabled={busy} onClick={() => near.retry()}>احفظها كوصفة مختلفة</button>
        </div></div></div>}
    {conflict && <div className="card stack"><div className="banner info" style={{ display: 'block' }}><b>فيه وصفة مثلها: «{conflict.title}»</b>
      <div className="row" style={{ marginTop: 8 }}><button className="btn sm primary" onClick={() => { setPickId(conflict.id); setPasted(null); setSheet({ id: conflict.id, view }); }}>حضّر الموجودة</button></div></div></div>}

    <div className="sticky-cta"><button className="btn primary block big" disabled={busy || !canGo} onClick={onGo}>{busy ? <span className="spinner" /> : saveOnly ? <><I.Check size={22} />إنشاء وصفة</> : <><I.Dripper size={22} />حضّر</>}</button></div>
    <div style={{ height: 120 }} aria-hidden />

    <Sheet open={detailsOpen} onClose={() => setDetailsOpen(false)} title="تفاصيل التحضير" footer={<button className="btn primary block" onClick={() => setDetailsOpen(false)}>تم</button>}>
      {P && kind === 'ours' && oursRec && <div className="stack">
        <ol className="brew-steps small">{steps(P).map(s => <li key={s}>{s}</li>)}</ol>
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => { setDetailsOpen(false); go(`recipe/${oursRec.id}`); }}><I.Pencil size={16} />افتح الوصفة للتعديل</button>
      </div>}
      {P && kind !== 'ours' && <div className="stack">
        <RecipeEditor value={kind === 'pasted' ? pasted!.params : params} onChange={np => kind === 'pasted' ? setPasted(p => p ? { ...p, params: np } : p) : setParams(np)} />
        {kind === 'ref' && sug && sug.refs.length > 0 && <div className="stack" style={{ gap: 6 }}>
          {sug.refs.map(x => <button key={x.recipe.id} className="pick-row" onClick={() => { setDetailsOpen(false); go(`recipe/${x.recipe.id}`); }}>
            <span className="grow" style={{ minWidth: 0 }}><b className="small" dir="auto">{x.recipe.title}</b><span className="small muted">{KIND_AR[x.kind]} · {MATCH_AR[x.level]}</span></span><I.Chevron size={16} /></button>)}
        </div>}
        {kind === 'ref' && sug && sug.notes.length > 0 && <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.8 }}>{sug.notes.map(n => <li key={n}>{n}</li>)}</ul>}
        <div className="row between bp-sheet-links">
          <button type="button" className="link-btn" onClick={() => kind === 'pasted' ? setPasted(p => p ? { ...p, params: p.orig } : p) : (sug && setParams(sug.params))}>رجّع الأصل</button>
          {!saveOnly && <button type="button" className="link-btn" disabled={busy || !canGo} onClick={() => void commit(false)}>احفظها بدون تحضير</button>}
        </div>
      </div>}
    </Sheet>

    <Sheet open={changeOpen} onClose={() => setChangeOpen(false)} title="غيّر الوصفة">
      <div className="stack" role="radiogroup" aria-label="الوصفة" style={{ gap: 8 }}>
        {coffeeObj && <button type="button" role="radio" aria-checked={kind === 'ref'} className={`pick-row ${kind === 'ref' ? 'on' : ''}`} onClick={() => { setForceRef(true); setPickId(null); setPasted(null); setNameEdit(null); setChangeOpen(false); }}>
          <span className="dot" /><span className="grow"><b>مقترحة جديدة</b><span className="small muted">نبنيها لهذا المحصول من وصفاتكم وتقييماتكم</span></span></button>}
        {ours.map((x, i) => <OurRow key={x.recipe.id} r={x.recipe} on={kind === 'ours' && oursRec?.id === x.recipe.id} note={i === 0 ? `الأنسب لك — ${x.why}` : x.why}
          onPick={() => { setPickId(x.recipe.id); setForceRef(false); setPasted(null); setNameEdit(null); setChangeOpen(false); }} />)}
        {others.length > 0 && <details className="fold" open={!ours.length}>
          <summary><span>{ours.length ? 'وصفات محاصيل ثانية' : 'وصفاتكم'}</span><span className="grow" /><b className="num">{others.length}</b><I.Chevron size={16} /></summary>
          <div className="stack" style={{ gap: 8, paddingBottom: 6 }}>
            {others.map(x => <OurRow key={x.id} r={x} withCoffee on={kind === 'ours' && oursRec?.id === x.id}
              onPick={() => { setPickId(x.id); setForceRef(false); setPasted(null); setNameEdit(null); setChangeOpen(false); }} />)}
          </div>
        </details>}
      </div>
    </Sheet>

    {sheet && sheetRec && sheetVer && sheetP && <BrewSheet recipe={sheetRec} version={sheetVer} params={sheetP} onClose={() => setSheet(null)} />}
    <CoffeeForm open={newCoffee !== false} onClose={() => setNewCoffee(false)} initialPaste={newCoffee || undefined}
      onCreated={id => { coffeeTouched.current = true; setCoffee(id); toast('تمت إضافة المحصول واختياره'); }} />
  </>);
}
