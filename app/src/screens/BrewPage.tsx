import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, type Recipe } from '../lib/supabase';
import { prefFor, useStore } from '../lib/store';
import { launchRot, rankRecipesForCoffee, suggestCoffee } from '../lib/insights';
import { duplicateId } from '../lib/errors';
import { blankRecipe, canonical, hasErrors, nearlySame, SAFE, validate, type RecipeParams } from '../domain/recipe';
import { extractUrl, isXbloomShare, missingLabel, normalizeUrl, parseRecipe } from '../domain/parse';
import { looksLikeCoffee } from '../domain/coffeeParse';
import { cupMl, derive, icedWarnings, iceShareOf, steps, type BrewView } from '../domain/brew';
import { GOALS, KIND_AR, MATCH_AR, withCup, type Goal } from '../domain/refEngine';
import { originOf } from '../domain/origin';
import { Flag } from '../ui/Origin';
import { importMissing, importParams, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
import { Sheet, back, copyText, go, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { IssueList, RecipeEditor } from './RecipeEditor';
import { BrewSheet } from './Brew';
import { CoffeeForm, Thumb } from './Coffees';
import { OurRow, baseName, suggestFor, useTemplate } from './Recipes';

/** What was pasted: an xBloom share link (read from xBloom) or an assistant's reply. */
type Pasted = { kind: 'link' | 'reply'; params: RecipeParams; orig: RecipeParams; title: string; url?: string; warnings: string[]; missing: string[]; format?: string };
type Conflict = { id: string; title: string; kind: 'near' | 'params' | 'link' };

/** Short labels for the taste tiles (the engine keeps its own goal names). «متوازنة» is the default: no tile selected. */
const TASTE_TILES: [Goal, string][] = [['حلاوة أكثر', 'حلاوة'], ['فاكهية', 'فاكهية'], ['قوام أعلى', 'قوام'], ['حموضة أقل', 'أقل حموضة'], ['وضوح', 'وضوح']];
const r1 = (n: number) => Math.round(n * 10) / 10;

const showN = (n: number) => (Number.isFinite(n) ? String(n) : '');
/** A number box that never fights the keyboard: it keeps what is typed, applies it while it is a valid amount, and settles on blur. */
function AmountInput({ value, lo, hi, label, onChange }: { value: number; lo: number; hi: number; label: string; onChange: (n: number) => void }) {
  const [txt, setTxt] = useState(showN(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(showN(value)); }, [value, focus]);
  const clampN = (n: number) => Math.max(lo, Math.min(hi, n));
  return <input aria-label={label} dir="ltr" inputMode="decimal" value={txt} onFocus={() => setFocus(true)}
    onChange={e => { const t = e.target.value.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[^\d.]/g, ''); setTxt(t); const n = Number(t); if (t !== '' && Number.isFinite(n) && n >= lo && n <= hi) onChange(n); }}
    onBlur={() => { setFocus(false); const n = Number(txt); if (txt !== '' && Number.isFinite(n)) onChange(clampN(n)); }} />;
}
function Stepper({ value, unit, label, onChange, step, lo, hi }: { value: number; unit: string; label: string; onChange: (n: number) => void; step: number; lo: number; hi: number }) {
  const go1 = (n: number) => onChange(Math.max(lo, Math.min(hi, n)));
  return <div className="bp-step" role="group" aria-label={label}>
    <button type="button" className="bp-step-b" aria-label={`${label}: أكثر`} onClick={() => go1(value + step)}><I.Plus size={18} /></button>
    <div className="bp-step-v"><AmountInput label={label} value={value} lo={lo} hi={hi} onChange={onChange} /><small>{unit}</small></div>
    <button type="button" className="bp-step-b" aria-label={`${label}: أقل`} onClick={() => go1(value - step)}><I.Minus size={18} /></button>
  </div>;
}
const SHARES = [0.2, 0.3, 0.4, 0.5, 0.6] as const;
const STRENGTH_WORD = { '-1': 'خفيفة', '1': 'قوية' } as const;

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
  const [cupUser, setCupUser] = useState<number | null>(null);        // whole cup typed by the user: grams stay, the ratio changes
  const [iceShareUser, setIceShareUser] = useState<number | null>(null);
  const [strength, setStrength] = useState<-1 | 0 | 1>(() => (initialStrength === 1 || initialStrength === -1 ? initialStrength : 0));
  const [goal, setGoal] = useState<Goal>(() => (GOALS as readonly string[]).includes(initialGoal ?? '') ? initialGoal as Goal : 'متوازنة');
  const [forceRef, setForceRef] = useState(initialMode === 'ref' || initialMode === 'manual');
  const [pickId, setPickId] = useState<string | null>(null);
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const [tuneFrom, setTuneFrom] = useState<{ id: string; title: string; params: RecipeParams } | null>(null); // customise this saved recipe
  const [libUser, setLibUser] = useState<boolean | null>(null);   // «أضفها لوصفاتنا»: null = default (pasted yes, suggested no)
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
  const [sheet, setSheet] = useState<{ id: string; view: BrewView | null; cup: number | null } | null>(null);

  const coffees = d.coffees.filter(c => !c.archived_at);
  const coffeeObj = coffees.find(x => x.id === coffee);
  useEffect(() => { stripRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: coffeeTouched.current ? 'smooth' : 'auto' }); }, [coffee]);

  // saved recipes: this coffee's first (ranked for me), every other one reachable from «غيّرها»
  const ours = useMemo(() => !saveOnly && coffee && d.uid ? rankRecipesForCoffee(d, d.uid, coffee, brewMode).filter(x => x.recipe.current_version_id) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coffee, brewMode, d.recipes, d.brews, d.tastings, d.uid, saveOnly]);
  const others = useMemo(() => saveOnly ? [] : d.recipes.filter(x => !x.archived_at && x.in_library !== false && x.kind === 'structured' && x.current_version_id && !ours.some(o => o.recipe.id === x.id))
    .sort((a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)), [d.recipes, ours, saveOnly]);
  useEffect(() => { setPickId(null); setNameEdit(null); setTuneFrom(null); if (coffeeTouched.current) { setForceRef(false); setStrength(0); setGoal('متوازنة'); setCupUser(null); } }, [coffee]);

  const pickedRec: Recipe | undefined = pickId ? d.recipes.find(x => x.id === pickId) : undefined;
  const kind: 'pasted' | 'ours' | 'ref' = pasted ? 'pasted' : saveOnly ? 'ref' : pickedRec ? 'ours' : forceRef ? 'ref' : ours.length ? 'ours' : 'ref';
  const oursRec = kind === 'ours' ? (pickedRec ?? ours[0]?.recipe) : undefined;
  const oursV = oursRec ? d.versions.find(v => v.id === oursRec.current_version_id) : undefined;

  // suggested recipe: computed locally from what the house saved (instant)
  const mineNow = prefFor(d.prefs, brewMode);
  const refDose = doseUser ?? mineNow.doseG;
  const refDoseOk = refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : d.prefs.doseG;
  const sug = useMemo(() => kind === 'ref' && coffeeObj ? suggestFor(d, coffeeObj.id, refDoseOk, goal, { mode: brewMode, strength: cupUser != null ? 0 : strength, ...(iceShareUser != null ? { iceShare: iceShareUser } : {}), ...(tuneFrom ? { base: tuneFrom } : {}) }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, coffeeObj, d.recipes, d.versions, d.brews, d.tastings, d.coffees, d.uid, d.prefs, refDoseOk, goal, brewMode, strength, cupUser, iceShareUser, tuneFrom]);
  const sugKey = sug ? `${coffeeObj?.id}|${sug.label}|${JSON.stringify(sug.params)}` : '';
  useEffect(() => { if (!sug) return; setParams(sug.params); setParamsKey(sugKey); setConflict(null); setNear(null); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sugKey]);

  // the recipe as it will be brewed this time (the saved one is never changed by the amounts above)
  const origIced = kind === 'ours' ? oursV?.params.mode === 'iced' : kind === 'pasted' ? pasted?.params.mode === 'iced' : false;
  // an iced split is passed only when it was chosen here (or the original is hot, which needs one); a saved iced recipe keeps its own
  const viewShare = brewMode === 'iced' ? (iceShareUser ?? (origIced ? undefined : mineNow.iceShare)) : undefined;
  const view: BrewView = { mode: brewMode, ...(doseUser != null ? { doseG: doseUser } : {}), ...(viewShare != null ? { iceShare: viewShare } : {}) };
  const P: RecipeParams | null = useMemo(() => {
    let p: RecipeParams | null;
    if (kind === 'ours') p = oursV ? derive(oursV.params, view) : null;
    else if (kind === 'pasted') p = pasted && Number.isFinite(pasted.params.doseG) && Number.isFinite(pasted.params.brewWaterMl) ? derive(pasted.params, view) : pasted?.params ?? null;
    else p = sug ? (paramsKey === sugKey ? params : sug.params) : null;
    return p && cupUser != null && Number.isFinite(p.doseG) ? withCup(p, cupUser) : p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, oursV, pasted, sug, params, paramsKey, sugKey, brewMode, doseUser, cupUser, iceShareUser]);

  const cupNow = P ? cupMl(P) : Math.round(refDose * mineNow.cupMl / Math.max(1, mineNow.doseG));
  const doseNow = P?.doseG ?? refDose;
  const setDose = (g: number) => { setCupUser(null); setDoseUser(Math.max(SAFE.doseG.min, Math.min(SAFE.doseG.max, r1(g)))); };
  const setCup = (ml: number) => { setCupUser(Math.round(ml)); if (kind === 'ref') setStrength(0); };
  // from a saved recipe: customise THAT recipe (it stays as saved; the result is a new one)
  const toRef = () => { if (kind !== 'ref') { if (kind === 'ours' && oursRec && oursV) setTuneFrom({ id: oursRec.id, title: oursRec.title, params: oursV.params }); setForceRef(true); setPickId(null); setNameEdit(null); } };
  // back to medium + balanced on a customised saved recipe → the saved recipe itself, exactly as saved
  const backToSaved = (s: number, g: Goal) => { if (!tuneFrom || s !== 0 || g !== 'متوازنة') return false; setPickId(tuneFrom.id); setForceRef(false); setTuneFrom(null); setNameEdit(null); return true; };
  const pickStrength = (v: -1 | 0 | 1) => { if (kind !== 'ref' && v === 0) return; setCupUser(null); setStrength(v); if (!backToSaved(v, goal)) toRef(); };
  const pickTaste = (g: Goal) => { const next = kind === 'ref' && goal === g ? 'متوازنة' : g; if (kind !== 'ref' && next === 'متوازنة') return; setGoal(next); if (!backToSaved(strength, next)) toRef(); };
  const tasteWord = TASTE_TILES.find(([g]) => g === goal)?.[1];

  // name: a saved recipe keeps its own; a new one shows an editable name that is clearly marked as suggested until the user types
  const autoName = kind === 'ours' ? (oursRec?.title ?? '')
    : kind === 'pasted' ? (pasted?.title.trim() || `${baseName(coffeeObj?.name) || 'وصفة'} — ${pasted?.kind === 'link' ? 'من رابط' : 'من مساعد'}`)
    : `${baseName(coffeeObj?.name)} — ${[strength !== 0 && cupUser == null ? STRENGTH_WORD[String(strength) as '1'] : '', goal !== 'متوازنة' ? tasteWord : ''].filter(Boolean).join(' و') || 'مقترح'}`;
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
  const inLib = saveOnly || (libUser ?? kind === 'pasted');
  const canGo = kind === 'ours' ? !!oursV
    : kind === 'pasted' ? !!pasted && nameShown.trim() !== '' && !hasErrors(issues) && stillMissing.length === 0
    : !!sug && !!P && nameShown.trim() !== '' && !hasErrors(issues);

  // ───── paste: one box for an xBloom link or an assistant's reply ─────
  const acceptPaste = (p: Pasted) => {
    setPasted(p); setNameEdit(null); setLibUser(null); setDoseUser(null); setPickId(null); setConflict(null); setNear(null); setPasteTxt(''); setPasteErr(null);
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
    await copyText(tpl(coffee || undefined, { goal, dose: doseUser ?? refDoseOk, mode: brewMode, strength: cupUser != null ? 0 : strength, note: askNote, ...(brewMode === 'iced' ? { iceShare: iceShareUser ?? mineNow.iceShare } : {}), ...(cupUser != null ? { cupMl: cupUser } : {}) }));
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
    payload.in_library = inLib;
    const { data, error } = await supabase.rpc('create_recipe', { p: { coffee_id: coffee || null, tags: [], ...payload } });
    if (error) {
      const id = duplicateId(error);
      if (id) { // the very same recipe is already saved: use it instead of asking
        if (/duplicate_link/.test(error.message) || !allowDup) { if (inLib && d.recipes.find(r => r.id === id)?.in_library === false) { await supabase.from('recipes').update({ in_library: true }).eq('id', id); await d.reload(['recipes']); } toast('عندكم نفس الوصفة، استخدمناها'); setPasted(null); setPickId(id); if (brewAfter) setSheet({ id, view: brewView ?? view, cup: kind === 'ref' ? null : cupUser }); return; }
      }
      throw error;
    }
    await d.reload(['recipes', 'versions']);
    const id = data as string;
    toast(inLib ? `حفظناها في وصفاتنا باسم «${title}»` : 'سجّلناها في سجل التحضير');
    if (saveOnly) { go(`recipe/${id}`); return; }
    setPasted(null); setForceRef(false); setTuneFrom(null); setStrength(0); setGoal('متوازنة'); setPickId(id); setNameEdit(null);
    if (brewAfter) setSheet({ id, view: kind === 'pasted' ? view : null, cup: kind === 'pasted' ? cupUser : null });
    setDetailsOpen(false);
  });
  const onGo = () => {
    if (saveOnly) { void commit(false); return; }
    if (kind === 'ours' && oursRec) { setSheet({ id: oursRec.id, view, cup: cupUser }); return; }
    void commit(true);
  };

  const sheetRec = sheet ? d.recipes.find(r => r.id === sheet.id) : undefined;
  const sheetVer = sheetRec ? d.versions.find(v => v.id === sheetRec.current_version_id) : undefined;
  const sheetP = useMemo(() => { if (!sheetVer) return undefined; const p = sheet?.view ? derive(sheetVer.params, sheet.view) : sheetVer.params; return sheet?.cup != null ? withCup(p, sheet.cup) : p; }, [sheetVer, sheet]);

  const iced = P?.mode === 'iced';
  const facts = P && Number.isFinite(P.grindSize) ? <>طحنة <b className="num">{P.grindSize}</b> · <b className="num">{Math.round(P.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, P.brewWaterMl))}</b>° · <b className="num">{P.pours.length}</b> {P.pours.length === 1 ? 'صبة' : 'صبات'}</> : <>اضغط لإكمال التفاصيل</>;
  const sourceLabel = kind === 'ours' ? 'من وصفاتنا' : kind === 'pasted' ? (pasted?.kind === 'link' ? 'من رابطك' : 'من مساعدك') : 'مقترحة لك';

  const cupLo = Math.max(10, Math.round(doseNow * 5)), cupHi = Math.round(doseNow * 25);
  const share = P ? iceShareOf(P) : 0;
  const warns = P && iced ? icedWarnings(P) : [];
  const shown = kind === 'ref';   // taste / strength tiles show their choice only while the suggested recipe is the one on screen

  return (<>
    <div className="topbar">{saveOnly && <button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button>}<h1 className="grow">{saveOnly ? 'وصفة جديدة' : 'حضّر'}</h1></div>

    {P && (kind !== 'ref' || sug) && <div className={`bp-card ${iced ? 'is-iced' : 'is-hot'}`}>
      <div className="bp-card-top"><span className="bp-tag">{sourceLabel}</span>{!saveOnly && <button type="button" className="link-btn" onClick={() => setChangeOpen(true)}>غيّرها</button>}</div>
      {kind === 'ours'
        ? <b className="bp-title" dir="auto">{nameShown}</b>
        : <div className="bp-name"><label htmlFor="bp-name">اسم الوصفة</label>
            <div className="bp-name-in"><input id="bp-name" dir="auto" value={nameShown} maxLength={120} onChange={e => setNameEdit(e.target.value)} /><I.Pencil size={16} /></div>
            {nameEdit === null && <small>{kind === 'pasted' && pasted?.kind === 'link' ? 'الاسم من الرابط، اضغط لتغييره' : 'اسم مقترح، اضغط لتغييره'}</small>}</div>}
      {kind !== 'ours' && !saveOnly && <label className="bp-lib"><input type="checkbox" checked={inLib} onChange={e => setLibUser(e.target.checked)} /><span>أضفها لوصفاتنا</span><small>{inLib ? '' : 'تنحفظ في سجل التحضير، وتنضاف لو قيّمتها ممتازة'}</small></label>}
      {kind === 'ours' && oursRec && oursRec.mode !== P.mode && <small className="bp-note">الوصفة محفوظة {oursRec.mode === 'iced' ? 'باردة' : 'حارة'}، حوّلناها {P.mode === 'iced' ? 'لبارد' : 'لحار'} لهذا التحضير فقط.</small>}
    </div>}

    <div className="bp-sec">
      <span className="bp-lbl">المحصول</span>
      <div className="coffee-strip bp-cofs" role="radiogroup" aria-label="المحصول" ref={stripRef}>
        {coffees.map(cf => { const o = originOf(cf); return <button key={cf.id} type="button" role="radio" aria-checked={coffee === cf.id} className="bp-cof" onClick={() => { coffeeTouched.current = true; setCoffee(cf.id); }}>
          <Thumb c={cf} size="xs" /><span dir="auto">{baseName(cf.name)}</span>
          <small className="bp-cof-o">{o ? <><Flag code={o.code} size={14} /><em>{o.ar}</em></> : cf.country?.trim() ? <em>{cf.country.trim()}</em> : null}</small></button>; })}
        {saveOnly && coffee && <button type="button" className="bp-cof add" onClick={() => { coffeeTouched.current = true; setCoffee(''); }}><I.Minus size={20} /><span>بدون محصول</span></button>}
        <button type="button" className="bp-cof add" onClick={() => setNewCoffee('')}><I.Plus size={20} /><span>{coffees.length ? 'جديد' : 'أضف محصولك'}</span></button>
      </div>
    </div>

    <div className="bp-sec">
      <div className={`bp-mode wide ${brewMode === 'iced' ? 'is-iced' : 'is-hot'}`} role="radiogroup" aria-label="حار أو بارد">
        <button type="button" role="radio" aria-checked={brewMode === 'hot'} onClick={() => setBrewMode('hot')}>حار</button>
        <button type="button" role="radio" aria-checked={brewMode === 'iced'} onClick={() => setBrewMode('iced')}>بارد</button>
      </div>
      <div className="bp-amounts">
        <Stepper label="البن بالجرام" unit="غ" value={doseNow} step={1} lo={SAFE.doseG.min} hi={SAFE.doseG.max} onChange={setDose} />
        <Stepper label={iced ? 'الكوب بالملّي (ماء + ثلج)' : 'الماء بالملّي'} unit="مل" value={cupNow} step={10} lo={cupLo} hi={cupHi} onChange={setCup} />
      </div>
      {iced && P && <>
        <div className="bp-split">
          <div className="hotw"><b className="num">{P.brewWaterMl} مل</b><small>ماء حار، يصبه الجهاز</small></div>
          <div className="ice"><b className="num">{P.iceG} غ</b><small>ثلج، تحطه أنت بالكوب</small></div>
        </div>
        <div className="bp-chips" role="radiogroup" aria-label="توزيع الماء الحار والثلج">
          {SHARES.map(v => <button key={v} type="button" role="radio" aria-checked={Math.abs(share - v) < 0.03} onClick={() => setIceShareUser(v)}><span className="num">{Math.round((1 - v) * 100)}/{Math.round(v * 100)}</span></button>)}
        </div>
        {warns.map(w => <small key={w} className="bp-note">{w}</small>)}
      </>}
    </div>

    {coffeeObj && kind !== 'pasted' && <div className="bp-sec">
      <div className="bp-seg3" role="radiogroup" aria-label="القوة">
        {([[-1, 'خفيفة'], [0, 'متوسطة'], [1, 'قوية']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={shown ? (cupUser == null && strength === v) : v === 0} onClick={() => pickStrength(v)}>{l}</button>)}
      </div>
      <div className="bp-tastes" role="group" aria-label="المذاق">
        {TASTE_TILES.map(([g, l]) => <button key={g} type="button" aria-pressed={shown && goal === g} onClick={() => pickTaste(g)}>{l}</button>)}
      </div>
      {kind === 'ours' && <small className="bp-hint">اختر قوة أو مذاق وننتقل لوصفة مقترحة جديدة</small>}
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
                <small className="muted">الطلب ياخذ معه المحصول والجرامات والماء {brewMode === 'iced' ? 'وتوزيع الثلج ' : ''}والمذاق والقوة، فالملاحظة للشيء الخاص بس.</small>
              </div>}
              {pasteErr && <div className="bp-err"><I.Alert size={16} /><span>{pasteErr}</span><button type="button" className="link-btn" onClick={() => { setPasteTxt(''); setPasteErr(null); }}>امسح</button></div>}
            </div>}
    </div>

    {!coffeeObj && kind === 'ref' && <div className="banner info small"><I.Info size={18} /><span>{saveOnly ? 'اختر محصولًا ونجهّز لك وصفة مقترحة، أو الصق رابط xBloom أو رد المساعد.' : coffees.length ? 'اختر المحصول فوق ونجهّز لك وصفته.' : 'أضف محصولك ونجهّز لك وصفته.'}</span></div>}

    {P && (kind !== 'ref' || sug) && <div className="bp-sec"><button type="button" className="bp-facts solo" onClick={() => setDetailsOpen(true)}><span>{facts}</span><I.Chevron size={16} /></button></div>}

    {pasted?.warnings.map(w => <div key={w} className="issue warning"><I.Info size={18} /><span>{WARN_AR(w)}</span></div>)}
    {kind === 'pasted' && stillMissing.length > 0 && <div className="issue error"><I.Alert size={18} /><span>ناقص في الرد: {stillMissing.map(missingLabel).join('، ')}. أكمله من «طحنة · حرارة · صبات» تحت، ما نخمّن.</span></div>}
    {kind !== 'ours' && P && hasErrors(issues) && <IssueList issues={issues.filter(x => x.severity === 'error')} />}
    {near && <div className="card stack">
      <div className="banner info" style={{ display: 'block' }}><b>تشبه وصفة عندكم: «{near.title}»</b>
        <div className="small" style={{ marginTop: 4 }}>نفس النسبة والطحنة والحرارة تقريبًا.</div>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          <button className="btn sm primary" onClick={() => { const id = near.id; setNear(null); setPasted(null); setPickId(id); setSheet({ id, view, cup: cupUser }); }}><I.Dripper size={16} />حضّر الموجودة</button>
          <button className="btn sm" disabled={busy} onClick={() => near.retry()}>احفظها كوصفة مختلفة</button>
        </div></div></div>}
    {conflict && <div className="card stack"><div className="banner info" style={{ display: 'block' }}><b>فيه وصفة مثلها: «{conflict.title}»</b>
      <div className="row" style={{ marginTop: 8 }}><button className="btn sm primary" onClick={() => { setPickId(conflict.id); setPasted(null); setSheet({ id: conflict.id, view, cup: cupUser }); }}>حضّر الموجودة</button></div></div></div>}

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
        {kind === 'ref' && sug && coffee && sug.noteBasis?.some(x => x.basis === 'تقييماتك') && <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void d.savePrefs({ learnReset: { ...(d.prefs.learnReset ?? {}), [coffee]: new Date().toISOString() } }).then(() => toast('صفّرنا ما تعلّمناه من تقييماتك لهذا المحصول'))}>تصفير التعلّم من تقييماتي لهذا المحصول</button>}
        {kind === 'ref' && sug && sug.notes.length > 0 && <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.8 }}>{sug.notes.map(n => { const b = sug.noteBasis?.find(x => x.text === n)?.basis; return <li key={n}>{n}{b && b !== 'خبرة' && <span className="bp-basis">{b === 'تقييماتك' ? 'من تقييماتك' : b === 'تجريبي' ? 'تجريبي' : 'بداية قابلة للضبط'}</span>}</li>; })}</ul>}
        <div className="row between bp-sheet-links">
          <button type="button" className="link-btn" onClick={() => kind === 'pasted' ? setPasted(p => p ? { ...p, params: p.orig } : p) : (sug && setParams(sug.params))}>رجّع الأصل</button>
          {!saveOnly && <button type="button" className="link-btn" disabled={busy || !canGo} onClick={() => void commit(false)}>احفظها بدون تحضير</button>}
        </div>
      </div>}
    </Sheet>

    <Sheet open={changeOpen} onClose={() => setChangeOpen(false)} title="غيّر الوصفة">
      <div className="stack" role="radiogroup" aria-label="الوصفة" style={{ gap: 8 }}>
        {coffeeObj && <button type="button" role="radio" aria-checked={kind === 'ref'} className={`pick-row ${kind === 'ref' ? 'on' : ''}`} onClick={() => { setForceRef(true); setTuneFrom(null); setPickId(null); setPasted(null); setNameEdit(null); setChangeOpen(false); }}>
          <span className="dot" /><span className="grow"><b>مقترحة جديدة</b><span className="small muted">نبنيها لهذا المحصول من وصفاتكم وتقييماتكم</span></span></button>}
        {ours.map((x, i) => <OurRow key={x.recipe.id} r={x.recipe} on={kind === 'ours' && oursRec?.id === x.recipe.id} note={i === 0 ? `الأنسب لك — ${x.why}` : x.why}
          onPick={() => { setPickId(x.recipe.id); setForceRef(false); setTuneFrom(null); setPasted(null); setNameEdit(null); setChangeOpen(false); }} />)}
        {others.length > 0 && <details className="fold" open={!ours.length}>
          <summary><span>{ours.length ? 'وصفات محاصيل ثانية' : 'وصفاتكم'}</span><span className="grow" /><b className="num">{others.length}</b><I.Chevron size={16} /></summary>
          <div className="stack" style={{ gap: 8, paddingBottom: 6 }}>
            {others.map(x => <OurRow key={x.id} r={x} withCoffee on={kind === 'ours' && oursRec?.id === x.id}
              onPick={() => { setPickId(x.id); setForceRef(false); setTuneFrom(null); setPasted(null); setNameEdit(null); setChangeOpen(false); }} />)}
          </div>
        </details>}
      </div>
    </Sheet>

    {sheet && sheetRec && sheetVer && sheetP && <BrewSheet recipe={sheetRec} version={sheetVer} params={sheetP} onClose={() => setSheet(null)} />}
    <CoffeeForm open={newCoffee !== false} onClose={() => setNewCoffee(false)} initialPaste={newCoffee || undefined}
      onCreated={id => { coffeeTouched.current = true; setCoffee(id); toast('تمت إضافة المحصول واختياره'); }} />
  </>);
}
