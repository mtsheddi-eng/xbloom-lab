import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, type Recipe } from '../lib/supabase';
import { prefFor, useStore, type BrewMemo } from '../lib/store';
import { coffeesByRecentUse, launchRot, rankRecipesForCoffee, suggestCoffee } from '../lib/insights';
import { duplicateId } from '../lib/errors';
import { blankRecipe, canonical, hasErrors, nearlySame, SAFE, validate, type RecipeParams } from '../domain/recipe';
import { extractUrl, isXbloomShare, missingLabel, normalizeUrl, parseRecipe } from '../domain/parse';
import { looksLikeCoffee } from '../domain/coffeeParse';
import { cupMl, derive, icedWarnings, iceShareOf, withIceShare, type BrewView } from '../domain/brew';
import { GOALS, KIND_AR, MATCH_AR, profileOf, withCup, type Goal } from '../domain/refEngine';
import { tune } from '../domain/tune';
import { brewFinal } from '../lib/brewFinal';
import { applyOverrides, editsFrom, hasOverrides, type Overrides } from '../domain/overrides';
import { originOf } from '../domain/origin';
import { Flag } from '../ui/Origin';
import { importIce, importMissing, importParams, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
import { Sheet, back, copyText, go, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { IssueList, RecipeEditor } from './RecipeEditor';
import { BrewSheet } from './Brew';
import { CoffeeForm, Thumb } from './Coffees';
import { OurRow, baseName, createFor, labIceFor, suggestFor, useTemplate } from './Recipes';
import { CreateSheet } from './Create';
import { Stepper, STRENGTH_WORD, TASTE_TILES } from './BrewBits';
import type { Creation } from '../domain/create';

/** What was pasted: an xBloom share link (read from xBloom) or an assistant's reply. */
type Pasted = { kind: 'link' | 'reply' | 'brew' | 'created'; created?: Creation; params: RecipeParams; orig: RecipeParams; title: string; url?: string; warnings: string[]; missing: string[]; format?: string;
  parentId?: string; partial?: boolean;
  iceUnknown?: boolean; iceFrom?: 'name' | 'description' | 'reply' };   // iced source that never said its ice: we don't invent it, you choose it   // 'brew': an earlier brew's final settings («أعدها»); partial = rebuilt from what an older brew recorded
type Start = { coffee: string; mode: 'hot' | 'iced'; pickId?: string; pasted?: Pasted } | null;

/** Where an explicit entry starts: a saved recipe as written, or an earlier brew with the settings it was brewed with. */
function startOf(d: ReturnType<typeof useStore>, recipeId?: string, rebrewId?: string): Start {
  if (rebrewId) {
    const f = brewFinal(d, rebrewId); if (!f) return null;
    const coffee = f.recipe.coffee_id ?? '';
    // brewed exactly as the recipe is now → just that recipe (keeps its xBloom link)
    if (f.asRecipe) return { coffee, mode: f.params.mode, pickId: f.recipe.id };
    return { coffee, mode: f.params.mode, pasted: { kind: 'brew', title: f.recipe.title, parentId: f.recipe.id, warnings: [], missing: [], params: f.params, orig: f.params, ...(f.partial ? { partial: true } : {}) } };
  }
  if (recipeId) {
    const r = d.recipes.find(x => x.id === recipeId), v = r ? d.versions.find(x => x.id === r.current_version_id) : undefined;
    return r && v ? { coffee: r.coffee_id ?? '', mode: v.params.mode, pickId: r.id } : null;
  }
  return null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

const SHARES = [0.2, 0.3, 0.4, 0.5, 0.6] as const;

/** «حضّر»: coffee, amounts, hot/iced, strength + taste, then one small line for the recipe in use. Every brew is logged as an experiment
 *  (named by itself); a «ممتازة» rating or «احفظها في وصفاتنا» moves it to the library. Last choices per person per coffee come back. */
/** `saveOnly` (from «وصفاتنا ← + وصفة»): the same page, but the button creates the recipe (with a name) in the library instead of brewing it. */
export function BrewScreen({ coffeeId, initialMode, initialGoal, initialDose, initialBrew, initialStrength, saveOnly, recipeId, rebrewId, autoConfirm }: { coffeeId?: string; initialMode?: string; initialGoal?: string; initialDose?: number; initialBrew?: string; initialStrength?: number; saveOnly?: boolean; recipeId?: string; rebrewId?: string; autoConfirm?: boolean }) {
  const d = useStore();
  const toast = useToast();
  const tpl = useTemplate();
  const { busy, run } = useAction();
  // an explicit recipe / earlier brew wins over memory and suggestions, and nothing earlier is applied to it
  const start0 = useRef<Start | undefined>(undefined);
  if (start0.current === undefined) start0.current = recipeId || rebrewId ? startOf(d, recipeId, rebrewId) : null;
  const S = start0.current;

  const [coffee, setCoffee] = useState<string>(() => coffeeId ?? S?.coffee ?? (saveOnly ? '' : d.uid ? suggestCoffee(d, d.uid, d.prefs, launchRot)?.coffee.id : undefined) ?? d.coffees.find(c => !c.archived_at)?.id ?? '');
  const coffeeTouched = useRef(false);
  const stripRef = useRef<HTMLDivElement>(null);
  // what the user chose on this visit wins over memory (e.g. «بارد» stays when switching coffee)
  const ALL = ['mode', 'dose', 'cup', 'share', 'strength', 'goal'];
  const touched = useRef(new Set<string>(S ? ALL : [
    ...(initialBrew === 'iced' || initialBrew === 'hot' ? ['mode'] : []), ...(initialDose ? ['dose'] : []),
    ...(initialStrength === 1 || initialStrength === -1 ? ['strength'] : []), ...((GOALS as readonly string[]).includes(initialGoal ?? '') ? ['goal'] : []),
  ]));
  const baseTouched = useRef(!!initialMode || !!S);
  const interacted = useRef(!!S);   // any tap on this visit: late-arriving memory must not override it   // a recipe picked / pasted / asked for in the link: memory does not replace it (per coffee)
  const [brewMode, setBrewMode] = useState<'hot' | 'iced'>(() => S ? S.mode : initialBrew === 'iced' ? 'iced' : initialBrew === 'hot' ? 'hot' : d.prefs.mode);
  const [doseUser, setDoseUser] = useState<number | null>(initialDose && Number.isFinite(initialDose) ? initialDose : null);
  const [cupUser, setCupUser] = useState<number | null>(null);        // whole cup typed by the user: grams stay, the ratio changes
  const [iceShareUser, setIceShareUser] = useState<number | null>(null);
  const [iceLab, setIceLab] = useState(false);   // «اختيار المختبر» picked on an imported iced recipe (its own split is then replaced by the lab's)
  const [strength, setStrength] = useState<-1 | 0 | 1>(() => (initialStrength === 1 || initialStrength === -1 ? initialStrength : 0));
  const [goal, setGoal] = useState<Goal>(() => (GOALS as readonly string[]).includes(initialGoal ?? '') ? initialGoal as Goal : 'متوازنة');
  const [forceRef, setForceRef] = useState(initialMode === 'ref' || initialMode === 'manual');
  const [pickId, setPickId] = useState<string | null>(S?.pickId ?? null);
  const [nameEdit, setNameEdit] = useState('');
  const [iceFill, setIceFill] = useState<number | null>(null);        // ice chosen for a pasted iced recipe that never said its ice (grams, at its own dose)
  const [ov, setOv] = useState<Overrides | null>(null);              // my hand edits for this brew (grind, pours…), kept across amount / strength changes
  const [draft, setDraft] = useState<RecipeParams | null>(null);      // the editor while a value is half-typed
  const [pasted, setPasted] = useState<Pasted | null>(S?.pasted ?? null);
  const [pasteTxt, setPasteTxt] = useState('');
  const [pasteErr, setPasteErr] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [askNote, setAskNote] = useState('');
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [newCoffee, setNewCoffee] = useState<string | false>(false);
  const [near, setNear] = useState<{ id: string; title: string; retry: () => void } | null>(null);
  const [sheet, setSheet] = useState<{ id: string; params: RecipeParams } | null>(null);   // brewed exactly as shown

  // the strip lists every coffee, latest use first. The order is fixed when the page opens, so it never moves under the finger
  const live = useMemo(() => coffeesByRecentUse(d), [d.brews, d.recipes, d.coffees]);   // eslint-disable-line react-hooks/exhaustive-deps
  const order = useRef<string[] | null>(null);
  if (order.current === null && d.loaded && live.length) order.current = live.map(c => c.id);
  const ordKey = order.current?.join(',') ?? '';
  const coffees = useMemo(() => { const o = order.current; if (!o) return live; const by = new Map(live.map(c => [c.id, c])); return [...live.filter(c => !o.includes(c.id)), ...o.flatMap(id => by.get(id) ?? [])]; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, ordKey]);
  const coffeeObj = coffees.find(x => x.id === coffee);
  const [autoPick, setAutoPick] = useState(false);   // the page chose the recipe by itself (I did not)
  const [importOpen, setImportOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const recRef = useRef<HTMLDivElement>(null);
  const recipePicked = useRef(false);
  /** a recipe card: its mode and the recipe itself; everything below follows it at once */
  const pickRecipe = (r: Recipe) => {
    const v = d.versions.find(x => x.id === r.current_version_id); if (!v || !r.coffee_id) return;
    recipePicked.current = true; touched.current = new Set(ALL); baseTouched.current = true; interacted.current = true; coffeeTouched.current = false;
    setAutoPick(false);
    setCoffee(r.coffee_id); setBrewMode(v.params.mode); setPickId(r.id); setPasted(null); setForceRef(false); setOv(null); setDraft(null); setIceFill(null); setNameEdit('');
    setDoseUser(null); setCupUser(null); setIceShareUser(null); setIceLab(false); setStrength(0); setGoal('متوازنة');
  };
  useEffect(() => { stripRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: coffeeTouched.current ? 'smooth' : 'auto' }); }, [coffee, ordKey]);
  useEffect(() => { recRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }, [pickId, coffee]);

  // saved recipes: this coffee's first (ranked for me), every other one reachable from «غيّرها»
  const ours = useMemo(() => !saveOnly && coffee && d.uid ? rankRecipesForCoffee(d, d.uid, coffee, brewMode).filter(x => x.recipe.current_version_id) : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coffee, brewMode, d.recipes, d.brews, d.tastings, d.uid, saveOnly]);
  const others = useMemo(() => saveOnly ? [] : d.recipes.filter(x => !x.archived_at && x.in_library !== false && x.kind === 'structured' && x.current_version_id && !ours.some(o => o.recipe.id === x.id))
    .sort((a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)), [d.recipes, ours, saveOnly]);

  // ───── memory: my last brew of this coffee (base recipe + choices, never the result, so nothing is applied twice) ─────
  const memoRun = useRef<string | null>(null);
  useEffect(() => {
    // runs on coffee change, and once more when my settings arrive — unless I already started choosing
    if (memoRun.current === coffee && (interacted.current || !d.prefsLoaded)) return;
    memoRun.current = coffee;
    const first = !coffeeTouched.current;
    if (!first) { baseTouched.current = false; setPickId(null); setPasted(null); setForceRef(false); setAutoPick(false); }
    const m: BrewMemo | undefined = !saveOnly && coffee ? d.prefs.lastBrew?.[coffee] : undefined;
    // I said the last one needs work: keep all my choices, but let the smart pick (and what it learned from my rating) choose the recipe again
    let keepBase = !!m;
    if (m && d.uid && m.base.kind !== 'ref') {
      const bs = new Set(d.brews.filter(b => b.recipe_id === m.resultId).map(b => b.id));
      const t = d.tastings.filter(x => x.user_id === d.uid && bs.has(x.brew_session_id)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
      if (t?.verdict === 'needs_work') keepBase = false;
    }
    setOv(m && keepBase && !baseTouched.current ? (m.overrides as Overrides) ?? null : null); setDraft(null);
    setIceFill(m && keepBase && !baseTouched.current ? m.iceFill ?? null : null);
    const T = touched.current;
    if (!T.has('mode') && m) setBrewMode(m.mode);
    if (!T.has('dose')) setDoseUser(m?.doseG ?? null);
    if (!T.has('cup')) setCupUser(m?.cupMl ?? null);
    if (!T.has('share')) setIceShareUser(m?.iceShare ?? null);
    if (!T.has('strength')) setStrength(m?.strength ?? 0);
    if (!T.has('goal')) setGoal((m?.goal as Goal) ?? 'متوازنة');
    if (m && keepBase && !baseTouched.current) {
      setAutoPick(false);
      if (m.base.kind === 'ours') { const id = m.base.id; if (d.recipes.some(r => r.id === id && !r.archived_at)) setPickId(id); }
      else if (m.base.kind === 'ref') setForceRef(true);
      else setPasted(m.base.p as Pasted);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coffee, d.prefsLoaded]);

  // the recipe the page chose by itself is pinned: later ranking changes (a new rating, hot ↔ iced) never swap it under my edits
  useEffect(() => { if (!pickId && !pasted && !forceRef && !saveOnly && ours[0]) { setPickId(ours[0].recipe.id); setAutoPick(true); } }, [pickId, pasted, forceRef, saveOnly, ours]);
  const pickedRec: Recipe | undefined = pickId ? d.recipes.find(x => x.id === pickId) : undefined;
  const kind: 'pasted' | 'ours' | 'ref' = pasted ? 'pasted' : saveOnly ? 'ref' : pickedRec ? 'ours' : forceRef ? 'ref' : ours.length ? 'ours' : 'ref';
  const oursRec = kind === 'ours' ? (pickedRec ?? ours[0]?.recipe) : undefined;
  const oursV = oursRec ? d.versions.find(v => v.id === oursRec.current_version_id) : undefined;
  const tuned = (strength !== 0 && cupUser == null) || goal !== 'متوازنة';

  // suggested recipe: computed locally from what the house saved (instant); strength + taste are part of it
  const mineNow = prefFor(d.prefs, brewMode);
  const refDose = doseUser ?? mineNow.doseG;
  const refDoseOk = refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : d.prefs.doseG;
  const sug = useMemo(() => kind === 'ref' && coffeeObj ? suggestFor(d, coffeeObj.id, refDoseOk, goal, { mode: brewMode, strength: cupUser != null ? 0 : strength, ...(iceShareUser != null ? { iceShare: iceShareUser } : {}) }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, coffeeObj, d.recipes, d.versions, d.brews, d.tastings, d.coffees, d.uid, d.prefs, refDoseOk, goal, brewMode, strength, cupUser, iceShareUser]);
  const sugKey = sug ? `${coffeeObj?.id}|${sug.label}|${JSON.stringify(sug.params)}` : '';
  useEffect(() => { if (!sug) return; setNear(null); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sugKey]);

  // the recipe as it will be brewed this time. A chosen (saved or pasted) recipe stays the base: strength / taste tune IT, from scratch each time.
  // a pasted iced recipe without its ice is completed (hot water and pours stay), never re-split
  const iceOpen = kind === 'pasted' && !!pasted?.iceUnknown && pasted.params.mode === 'iced';
  const pastedParams = pasted ? (iceOpen ? { ...pasted.params, iceG: iceFill ?? 0 } : pasted.params) : null;
  const origIced = kind === 'ours' ? oursV?.params.mode === 'iced' : kind === 'pasted' ? pasted?.params.mode === 'iced' : false;
  const labIce = useMemo(() => labIceFor(d, coffeeObj?.id), [d.recipes, d.versions, d.tastings, d.coffees, d.uid, coffeeObj?.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const viewShare = brewMode === 'iced' ? (iceShareUser ?? (origIced ? undefined : labIce.share)) : undefined;
  const view: BrewView = { mode: brewMode, ...(doseUser != null ? { doseG: doseUser } : {}), ...(viewShare != null ? { iceShare: viewShare } : {}) };
  const prof = useMemo(() => coffeeObj ? profileOf(coffeeObj as never) : { roast: null, process: null, flavors: new Set<string>() }, [coffeeObj]);
  const pastedOk = !!pasted && Number.isFinite(pasted.params.doseG) && Number.isFinite(pasted.params.brewWaterMl) && pasted.params.pours.every(x => Number.isFinite(x.volumeMl));
  const Q: RecipeParams | null = useMemo(() => {
    let p: RecipeParams | null;
    const chosen = (b: RecipeParams) => { const v = derive(b, view); return tuned ? tune(v, { coffee: prof, strength: cupUser != null ? 0 : strength, goal }).params : v; };
    if (kind === 'ours') p = oursV ? chosen(oursV.params) : null;
    else if (kind === 'pasted') p = pastedParams ? (pastedOk ? chosen(pastedParams) : pastedParams) : null;
    else { p = sug ? sug.params : null;
    }
    if (p && cupUser != null && Number.isFinite(p.doseG)) p = withCup(p, cupUser);
    // the split I chose is used exactly (presets are round numbers; a typed one is kept as typed)
    if (p && p.mode === 'iced' && iceShareUser != null && Math.abs(iceShareOf(p) - iceShareUser) > 0.002) p = withIceShare(p, iceShareUser, true);
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, oursV, pasted, pastedParams, pastedOk, sug, brewMode, doseUser, cupUser, iceShareUser, strength, goal, prof]);
  // my hand edits go on last, so a change of water / strength / taste keeps them (only the pour split may fall back if it no longer fits)
  const applied = useMemo(() => Q && (kind !== 'pasted' || pastedOk) ? applyOverrides(Q, ov) : { params: Q, dropped: false, grindHint: null }, [Q, ov, kind, pastedOk]);
  const P = applied.params;
  const edited = hasOverrides(ov);
  // «my edits» = anything I changed on top of the recipe (hot ↔ iced alone is not an edit: the base stays and is converted)
  const customized = doseUser != null || cupUser != null || iceShareUser != null || iceLab || strength !== 0 || goal !== 'متوازنة' || edited;
  const autoNow = autoPick && !customized && kind === 'ours';
  // hot ↔ iced: a recipe the page chose by itself follows the mode (the best saved one for it); one I chose or edited stays the base and is converted
  const prevMode = useRef(brewMode);
  useEffect(() => {
    if (prevMode.current === brewMode) return; prevMode.current = brewMode;
    if (autoPick && !customized && !pasted && !forceRef && !saveOnly) { const t = ours.find(x => x.recipe.mode === brewMode); if (t) setPickId(t.recipe.id); }   // the best saved recipe made for this mode, if there is one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brewMode]);
  // did my hand edits cancel what the chosen taste would change? (strength only moves the water, which edits never block)
  const tasteBlocked = useMemo(() => {
    if (!edited || goal === 'متوازنة' || !Q) return null;
    const plain = kind === 'ref' ? (coffeeObj ? suggestFor(d, coffeeObj.id, refDoseOk, 'متوازنة', { mode: brewMode, strength: cupUser != null ? 0 : strength, ...(iceShareUser != null ? { iceShare: iceShareUser } : {}) })?.params : null)
      : (() => { const b = kind === 'ours' ? oursV?.params : pastedParams; if (!b) return null; const v = derive(b, view); return strength !== 0 && cupUser == null ? tune(v, { coffee: prof, strength }).params : v; })();
    if (!plain) return null;
    const grindMoved = plain.grindSize !== Q.grindSize, poursMoved = JSON.stringify(plain.pours.map(x => [x.temperatureC, x.flowMlS, x.pattern, x.pauseAfterS, x.volumeMl])) !== JSON.stringify(Q.pours.map(x => [x.temperatureC, x.flowMlS, x.pattern, x.pauseAfterS, x.volumeMl]));
    const lostG = grindMoved && ov?.grind != null, lostP = poursMoved && !!ov?.pours && !applied.dropped;
    if (!lostG && !lostP) return null;
    return { all: (!grindMoved || lostG) && (!poursMoved || lostP), what: [lostG && 'الطحن', lostP && 'الصبات'].filter(Boolean).join(' و') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edited, goal, Q, ov, applied.dropped]);

  const cupNow = P ? cupMl(P) : Math.round(refDose * mineNow.cupMl / Math.max(1, mineNow.doseG));
  const doseNow = P?.doseG ?? refDose;
  const touch = (k: string) => { interacted.current = true; touched.current.add(k); };
  const setDose = (g: number) => { touch('dose'); setCupUser(null); setDoseUser(Math.max(SAFE.doseG.min, Math.min(SAFE.doseG.max, r1(g)))); };
  const setCup = (ml: number) => { touch('cup'); touch('strength'); setCupUser(Math.round(ml)); setStrength(0); };
  const pickStrength = (v: -1 | 0 | 1) => { touch('strength'); touch('cup'); setCupUser(null); setStrength(v); };
  const pickTaste = (g: Goal) => { touch('goal'); setGoal(goal === g ? 'متوازنة' : g); };
  const pickBase = (f: () => void) => { interacted.current = true; baseTouched.current = true; setAutoPick(false); setOv(null); setDraft(null); setIceFill(null); setPasted(null); setNameEdit(''); f(); setChangeOpen(false); };
  const tasteWord = TASTE_TILES.find(([g]) => g === goal)?.[1];
  const tuneWords = [strength !== 0 && cupUser == null ? STRENGTH_WORD[String(strength) as '1'] : '', goal !== 'متوازنة' ? tasteWord : ''].filter(Boolean).join(' و');

  /** «ارجع للأصل»: everything that belongs to the recipe goes back together (mode, amounts, split, strength, taste, hand edits) */
  const resetAll = () => {
    const bm = kind === 'ours' ? oursV?.params.mode : kind === 'pasted' ? pasted?.params.mode : undefined;
    setOv(null); setDraft(null); setDoseUser(null); setCupUser(null); setIceShareUser(null); setIceLab(false); setIceFill(null); setStrength(0); setGoal('متوازنة');
    if (bm) setBrewMode(bm);
    if (kind === 'pasted') setPasted(x => x ? { ...x, params: x.orig } : x);
  };

  // name: given by itself (an experiment); typed only when creating a recipe from «وصفاتنا ← + وصفة»
  const autoName = (() => {
    const cf = baseName(coffeeObj?.name) || 'وصفة';
    const base = kind === 'ours' ? (oursRec?.title ?? cf) : kind === 'pasted' ? (pasted?.title.trim() || `${cf} — ${pasted?.kind === 'link' ? 'من رابط' : 'من مساعد'}`) : `${cf} — ${tuneWords || 'مقترحة'}`;
    const t = kind !== 'ref' && tuneWords ? `${base} — ${tuneWords}` : base;
    return P?.mode === 'iced' && !/بارد/.test(t) ? `${t} · بارد` : t;
  })();
  const uniqueName = () => {
    const typed = nameEdit.trim(); if (typed) return typed;
    const taken = new Set(d.recipes.filter(r => !r.archived_at).map(r => r.title.trim()));
    if (!taken.has(autoName)) return autoName;
    let n = 2; while (taken.has(`${autoName} ${n}`)) n++;
    return `${autoName} ${n}`;
  };

  const issues = P ? validate(P) : [];
  // two kinds of checks: technical ones (machine limits, sums, what is sent) stop the brew — they are the validator's errors;
  // brew-quality ones (unusual ratios, little hot water, tiny pours) are only short notes, so an unusual recipe can still be tried
  const quality = !P || !Number.isFinite(P.doseG) || P.doseG <= 0 ? [] : P.mode === 'iced' ? icedWarnings(P) : [
    ...(P.brewWaterMl / P.doseG < 8 ? [`الماء ${P.brewWaterMl} مل قليل على ${P.doseG} غ بن (أقل من 1:8)، الكوب بيطلع مركّز جدًا.`] : []),
    ...(P.pours.some(x => Number.isFinite(x.volumeMl) && x.volumeMl < SAFE.minPourMl) ? [`فيه صبة أقل من ${SAFE.minPourMl} مل، وهذا غير معتاد.`] : []),
  ];
  const stillMissing = (pasted?.missing ?? []).filter(m => {
    const mm = m.match(/^pours\.(\d+)\.(\w+)$/);
    const v = mm ? (pasted!.params.pours[Number(mm[1])] as unknown as Record<string, unknown>)?.[mm[2]] : (pasted!.params as unknown as Record<string, unknown>)[m];
    return v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
  });
  const iceNeeded = iceOpen && brewMode === 'iced' && iceFill == null;
  const canGo = !iceNeeded && (kind === 'ours' ? !!oursV && !hasErrors(issues)
    : kind === 'pasted' ? !!pasted && !hasErrors(issues) && stillMissing.length === 0
    : !!sug && !!P && !hasErrors(issues));

  // ───── paste: one box for an xBloom link or an assistant's reply — taken exactly as it is (no earlier amounts or tuning) ─────
  const acceptPaste = (p: Pasted) => {
    interacted.current = true; baseTouched.current = true; setAutoPick(false); setImportOpen(false); setOv(null); setDraft(null); setIceFill(null);
    setPasted(p); setNameEdit(''); setDoseUser(null); setCupUser(null); setIceShareUser(null); setStrength(0); setGoal('متوازنة'); setPickId(null); setNear(null); setPasteTxt(''); setPasteErr(null);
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
        const ice = p.mode === 'iced' ? importIce(r) : null;
        acceptPaste({ kind: 'link', params: p, orig: p, title: r.title, url: u, warnings: r.warnings.filter(w => !w.startsWith('ice_suggested')), missing: importMissing(r),
          ...(ice ? (ice.known ? { iceFrom: ice.from } : { iceUnknown: true }) : {}) });
      } catch (e) { setPasteErr(xbMessage(e)); }
      finally { setReading(false); }
      return;
    }
    if (looksLikeCoffee(trimmed)) { setPasteErr('هذي بيانات محصول مو وصفة. أضفها من «المحاصيل».'); return; }
    const r = parseRecipe(trimmed);
    if (!r.ok || r.format === 'unknown') { setPasteErr('ما قدرنا نقرأ الوصفة. اضغط «انسخ الطلب» وخذ رد من مساعدك.'); return; }
    const base = blankRecipe({ mode: r.params.mode ?? 'hot' });
    const merged = { ...base, ...r.params, grindSize: r.params.grindSize ?? NaN, grindRpm: r.params.grindRpm ?? NaN,
      pours: (r.params.pours ?? []).map(x => ({ ...x, volumeMl: x.volumeMl ?? NaN, temperatureC: x.temperatureC ?? NaN, flowMlS: x.flowMlS ?? NaN, pattern: x.pattern ?? ('' as never), pauseAfterS: x.pauseAfterS ?? NaN })) } as RecipeParams;
    if (!merged.pours.length) merged.pours = base.pours.map(x => ({ ...x, volumeMl: NaN, temperatureC: NaN }));
    const iceKnown = merged.mode !== 'iced' || (merged.iceG ?? 0) > 0;
    acceptPaste({ kind: 'reply', params: merged, orig: merged, title: r.title ?? '', warnings: [], missing: r.missing, format: r.format, ...(merged.mode === 'iced' ? (iceKnown ? { iceFrom: 'reply' as const } : { iceUnknown: true }) : {}) });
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

  // ───── «ابتكر لي وصفة»: candidates for exactly what is chosen above (amounts I set stay as set; strength and taste are applied once, inside) ─────
  const openCreate = () => { if (coffeeObj) setCreateOpen(true); };
  const createInit = { mode: brewMode, doseG: refDoseOk, goal, strength: (cupUser != null ? 0 : strength) as -1 | 0 | 1, ...(cupUser != null ? { cupMl: cupUser } : {}), ...(iceShareUser != null ? { iceShare: iceShareUser } : {}) };
  const useCreated = (c: Creation) => {
    setCreateOpen(false);
    if (c.existingRecipeId && d.recipes.some(r => r.id === c.existingRecipeId && !r.archived_at)) { const id = c.existingRecipeId; pickBase(() => { setPickId(id); setForceRef(false); }); return; }
    const cf = baseName(coffeeObj?.name) || 'وصفة';
    const title = `${cf} — ${c.key === 'lab' ? 'مبتكرة' : c.name}${c.params.mode === 'iced' ? ' · بارد' : ''}`;
    // the candidate already holds the chosen amounts, strength and taste: nothing of them is applied again on top
    acceptPaste({ kind: 'created', created: c, params: c.params, orig: c.params, title, warnings: [], missing: [] });
  };

  // ───── the details editor: amounts go to the steppers above, everything else becomes a hand edit kept on top ─────
  const onEdit = (np: RecipeParams) => {
    if (kind === 'pasted' && !pastedOk) { setPasted(p => p ? { ...p, params: np } : p); return; }   // still filling in what the reply left out
    const complete = [np.doseG, np.brewWaterMl, np.iceG, np.grindSize, np.grindRpm].every(Number.isFinite) && np.pours.every(x => [x.volumeMl, x.temperatureC, x.flowMlS, x.pauseAfterS].every(Number.isFinite) && !!x.pattern);
    if (!complete || !P) { setDraft(np); return; }
    setDraft(null);
    const e = editsFrom(P, np, ov);
    if (e.amount?.mode) { touch('mode'); setBrewMode(e.amount.mode); return; }
    if (e.amount?.dose != null) { setDose(e.amount.dose); return; }
    setOv(e.overrides);
    if (e.amount?.cup != null) { touch('cup'); touch('strength'); setCupUser(Math.round(e.amount.cup)); setStrength(0); }
    if (e.amount?.share != null) { touch('share'); setIceShareUser(e.amount.share); }
  };

  // ───── pressing «حضّر»: log what is on screen as an experiment (or reuse the very same one), then brew it ─────
  const remember = (resultId: string) => {
    if (saveOnly || !coffee) return;
    const base: BrewMemo['base'] = kind === 'ours' && oursRec ? { kind: 'ours', id: oursRec.id } : kind === 'pasted' && pasted ? { kind: 'pasted', p: pasted } : { kind: 'ref' };
    const memo: BrewMemo = { base, mode: brewMode, doseG: doseUser, cupMl: cupUser, iceShare: iceShareUser, strength, goal, resultId, at: new Date().toISOString(), ...(edited ? { overrides: ov } : {}), ...(iceOpen && iceFill != null ? { iceFill } : {}) };
    void d.savePrefs({ lastBrew: { ...(d.prefs.lastBrew ?? {}), [coffee]: memo } }).catch(() => undefined);
  };
  const commit = (allowDup = false, sure = false) => run(async () => {
    if (!P) return;
    setNear(null);
    const np = canonical(P);
    if (saveOnly && !sure && !allowDup) { // creating in the library: practically the same as one we already have? say so once
      const hit = d.recipes.filter(r => !r.archived_at && r.in_library !== false && r.kind === 'structured' && (!coffee || r.coffee_id === coffee)).find(r => {
        const v = d.versions.find(x => x.id === r.current_version_id); return v && nearlySame(v.params, np) && JSON.stringify(canonical(v.params)) !== JSON.stringify(np);
      });
      if (hit) { setNear({ id: hit.id, title: hit.title, retry: () => { void commit(false, true); } }); return; }
    }
    const title = uniqueName();
    const equipment = d.equipment.find(e => e.is_default) ?? null;
    const src = kind === 'ref' && sug
      ? { source_type: sug.baseRecipeId && !sug.baseRecipeId.startsWith('k:') ? 'fork' : 'manual', parent_recipe_id: sug.baseRecipeId && !sug.baseRecipeId.startsWith('k:') ? sug.baseRecipeId : null, source_label: 'وصفة مقترحة', explanation: [sug.label, ...sug.notes].join('\n') }
      : kind === 'ours' && oursRec
        ? { source_type: 'fork', parent_recipe_id: oursRec.id, source_label: 'معدّلة', explanation: `معدّلة من «${oursRec.title}»: ${[tuneWords, edited ? 'تعديل يدوي' : ''].filter(Boolean).join(' + ')}` }
        : pasted!.kind === 'created' && pasted!.created ? { source_type: 'manual', parent_recipe_id: null, source_label: 'مبتكرة', explanation: [pasted!.created.basisAr, ...pasted!.created.reasons, ...pasted!.created.derived].join('\n') }
        : pasted!.kind === 'brew' ? { source_type: 'fork', parent_recipe_id: pasted!.parentId, source_label: 'إعادة تجربة', explanation: `إعادة تجربة من «${pasted!.title}»` }
        : { source_type: pasted!.kind === 'link' ? 'xbloom_import' : pasted!.format === 'json' ? 'paste_json' : 'paste_text',
            // in the library (from «+ وصفة») a link is kept once; an experiment only remembers where it came from
            ...(pasted!.kind === 'link' && pasted!.url ? { source_url: pasted!.url, source_label: 'xBloom', ...(saveOnly ? { source_url_norm: normalizeUrl(pasted!.url) } : {}) } : {}) };
    const payload = { coffee_id: coffee || null, tags: [], title, params: np, mode: np.mode, goal, equipment_snapshot: equipment, in_library: !!saveOnly,
      allow_duplicate: allowDup, change_summary: allowDup ? 'تجربة بنفس إعدادات وصفة موجودة' : null, ...src };
    const { data, error } = await supabase.rpc('create_recipe', { p: payload });
    let id = data as string | null;
    if (error) {
      id = duplicateId(error);
      if (!id) throw error;
      if (saveOnly) { if (d.recipes.find(r => r.id === id)?.in_library === false) { await supabase.from('recipes').update({ in_library: true, title }).eq('id', id); await d.reload(['recipes']); } toast('عندكم نفس الوصفة، فتحناها'); go(`recipe/${id}`); return; }
    } else await d.reload(['recipes', 'versions']);
    if (saveOnly) { toast(`حفظناها في وصفاتنا باسم «${title}»`); go(`recipe/${id}`); return; }
    setSheet({ id: id!, params: np });   // saved exactly as shown, so nothing is re-derived
  });
  const onGo = () => {
    if (saveOnly) { void commit(); return; }
    if (kind === 'ours' && oursRec && !tuned && !edited) { setSheet({ id: oursRec.id, params: P! }); return; }
    void commit();
  };

  // «أعدها» (a complete earlier brew) opens straight to confirm — once, and never for a rebuilt older brew
  const autoDone = useRef(!autoConfirm);
  useEffect(() => {
    if (autoDone.current || !P || busy || sheet) return;
    if (pasted?.partial || !canGo) { autoDone.current = true; return; }
    if (kind === 'ref') return;   // the brew's recipe isn't on screen yet
    autoDone.current = true; onGo();
  });
  // data that was not there yet when the page opened (first load without cache)
  const lateStart = useRef(!S && !!(recipeId || rebrewId));
  useEffect(() => {
    if (!lateStart.current) return;
    const st = startOf(d, recipeId, rebrewId); if (!st) return;
    lateStart.current = false; touched.current = new Set(ALL); baseTouched.current = true; interacted.current = true;
    setCoffee(st.coffee); setBrewMode(st.mode); setPickId(st.pickId ?? null); setPasted(st.pasted ?? null); setForceRef(false); setOv(null);
    setDoseUser(null); setCupUser(null); setIceShareUser(null); setStrength(0); setGoal('متوازنة');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.recipes, d.versions, d.brews]);

  const sheetRec = sheet ? d.recipes.find(r => r.id === sheet.id) : undefined;
  const sheetVer = sheetRec ? d.versions.find(v => v.id === sheetRec.current_version_id) : undefined;
  const sheetP = sheet?.params;

  const iced = P?.mode === 'iced';
  const facts = P && Number.isFinite(P.grindSize) ? <>طحنة <b className="num">{P.grindSize}</b> · <b className="num">{Math.round(P.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, P.brewWaterMl))}</b>° · <b className="num">{P.pours.length}</b> {P.pours.length === 1 ? 'صبة' : 'صبات'}</> : <>اضغط لإكمال التفاصيل</>;
  const lineTitle = kind === 'ours' ? (oursRec?.title ?? '') : kind === 'pasted' ? (pasted?.title.trim() || (pasted?.kind === 'link' ? 'وصفة من رابطك' : 'وصفة من مساعدك')) : 'وصفة مقترحة لمحصولك';
  const pastedTag = pasted?.kind === 'created' ? 'مبتكرة' : pasted?.kind === 'brew' ? (pasted.partial ? 'أُعيدت من البيانات المتوفرة' : 'من تجربة سابقة') : pasted?.kind === 'link' ? 'من رابطك' : 'من مساعدك';

  const cupLo = Math.max(10, Math.round(doseNow * 5)), cupHi = Math.round(doseNow * 25);
  const share = P ? iceShareOf(P) : 0;
  const warns = P && iced && !iceNeeded ? icedWarnings(P) : [];
  // two different operations: completing a pasted recipe's missing ice (hot water stays), or re-splitting a complete one (cup stays)
  const pickLab = () => {
    touch('share');
    if (iceOpen && pasted) { const hot = pasted.params.brewWaterMl; setIceLab(true); setIceFill(Math.round(hot * labIce.share / (1 - labIce.share))); return; }
    if (origIced) { setIceLab(true); setIceShareUser(labIce.share); return; }
    setIceLab(false); setIceShareUser(null);   // a new recipe: the lab's choice IS the default
  };
  const pickShare = (v: number) => {
    touch('share'); setIceLab(false);
    if (iceOpen && pasted) { const hot = pasted.params.brewWaterMl; setIceFill(Math.round(hot * v / (1 - v))); return; }
    setIceShareUser(v);
  };
  const setIce = (g: number) => {
    if (!P) return; touch('share'); setIceLab(false);
    if (iceOpen && pasted) { setIceFill(Math.max(0, Math.round(g * pasted.params.doseG / Math.max(1, P.doseG)))); return; }
    const cup = P.brewWaterMl + P.iceG; if (cup > 0) setIceShareUser(Math.min(0.9, g / cup));
  };
  const labOn = iceLab || (!origIced && iceShareUser == null && !iceOpen) || (iceOpen && iceLab && iceFill != null);
  const iceLabel = iceNeeded ? 'الثلج غير منشور في المصدر: اختر «اختيار المختبر» أو حدّده'
    : kind === 'pasted' && !iceLab && iceShareUser == null && pasted?.iceFrom === 'name' ? 'ثلج · من اسم الوصفة'
    : kind === 'pasted' && !iceLab && iceShareUser == null && pasted?.iceFrom === 'description' ? 'ثلج · من وصف الوصفة'
    : 'ثلج';
  const shortTitle = (t: string) => {   // «شلشلي — متوازنة» under «وصفات شلشلي ضحى» reads «متوازنة»; a name that does not start with the coffee's is shown as written
    const m = t.match(/^(.+?)\s[—–-]\s(.+)$/), cn = baseName(coffeeObj?.name), a = m?.[1].trim() ?? '';
    return m && a.length > 1 && cn && (a === cn || cn.startsWith(a) || a.startsWith(cn)) ? m[2].trim() : t;
  };
  const baseMode = kind === 'ours' ? oursV?.params.mode : kind === 'pasted' ? pasted?.params.mode : undefined;
  const modeChanged = !!baseMode && !!P && baseMode !== P.mode;
  const modified = !saveOnly && (customized || modeChanged);
  const capTxt = saveOnly ? null : kind === 'ours' && oursRec ? (modeChanged && P ? `الأساس: ${shortTitle(oursRec.title)} · حُوّلت ${P.mode === 'iced' ? 'للبارد' : 'للحار'}` : `${autoNow ? 'اختيار المختبر · ' : ''}محفوظة`)
    : kind === 'pasted' && pasted && (pasted.kind === 'brew' || pasted.kind === 'created') ? `${pastedTag}${tuned ? ' · معدّلة' : ''}` : null;
  const otherModeRec = kind === 'ours' && modeChanged && P ? ours.find(x => x.recipe.mode === P.mode)?.recipe : undefined;
  const goSummary = P && Number.isFinite(P.doseG) && Number.isFinite(P.brewWaterMl) ? (iced ? (iceNeeded ? '' : `${P.doseG} غ بن · ${P.brewWaterMl} مل ماء · ${P.iceG} غ ثلج`) : `${P.doseG} غ بن · ${P.brewWaterMl} مل ماء`) : '';

  return (<>
    {saveOnly
      ? <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button><h1 className="grow">وصفة جديدة</h1></div>
      : <div className="topbar bp-head"><I.Dripper size={30} className="bp-head-art" /><h1>حضّر</h1></div>}

    <div className="bp-sec bp-first">
      <div className="coffee-strip bp-cofs" role="radiogroup" aria-label="المحصول" ref={stripRef}>
        {coffees.map(cf => { const o = originOf(cf); return <button key={cf.id} type="button" role="radio" aria-checked={coffee === cf.id} className="bp-cof" onClick={() => { if (recipePicked.current) { recipePicked.current = false; touched.current = new Set(); } coffeeTouched.current = true; setCoffee(cf.id); }}>
          <Thumb c={cf} size="xs" /><span dir="auto">{baseName(cf.name)}</span>
          <small className="bp-cof-o">{o ? <><Flag code={o.code} size={14} /><em>{o.ar}</em></> : cf.country?.trim() ? <em>{cf.country.trim()}</em> : null}</small></button>; })}
        {saveOnly && coffee && <button type="button" className="bp-cof add" onClick={() => { coffeeTouched.current = true; setCoffee(''); }}><I.Minus size={20} /><span>بدون محصول</span></button>}
        <button type="button" className="bp-cof add" onClick={() => setNewCoffee('')}><I.Plus size={20} /><span>{coffees.length ? 'جديد' : 'أضف محصولك'}</span></button>
      </div>
    </div>

    {!saveOnly && coffeeObj && (ours.length > 0 || others.length > 0 || (kind === 'ref' && !!sug)) && <div className="bp-sec bp-recs">
      <div className="bp-rh"><b>{ours.length ? `وصفات ${baseName(coffeeObj.name)}` : 'اقتراح المختبر لهذا المحصول'}</b>
        {(ours.length > 0 || others.length > 0) && <button type="button" className="link-btn" onClick={() => setChangeOpen(true)}>وصفات أخرى ›</button>}</div>
      {ours.length > 0 && <div className="bp-rs" role="radiogroup" aria-label="الوصفة" ref={recRef}>
        {ours.map(({ recipe: r }) => { const v = d.versions.find(x => x.id === r.current_version_id); if (!v) return null;
          const ice = v.params.mode === 'iced', sel = kind === 'ours' && oursRec?.id === r.id;
          return <div key={r.id} role="radio" aria-checked={sel} tabIndex={0} className={`bp-rc ${ice ? 'c' : 'h'}`} onClick={() => pickRecipe(r)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickRecipe(r); } }}>
            <div className="bp-rc-1"><em className={ice ? 'c' : 'h'}>{ice ? 'بارد' : 'حار'}</em>
              <button type="button" className="bp-rc-i" aria-label="تفاصيل الوصفة" onClick={e => { e.stopPropagation(); go(`recipe/${r.id}`); }}><I.Info size={18} /></button></div>
            <span className="bp-rc-n" dir="auto" title={r.title}>{shortTitle(r.title)}</span>
            <div className="bp-rc-3"><span>{v.params.doseG} غ · {cupMl(v.params)} مل</span>{sel && <i className="bp-rc-ck"><I.Check size={13} /></i>}</div>
          </div>; })}
      </div>}
      {kind === 'ref' && sug && P && <div className="bp-lab" role="radio" aria-checked="true">
        <span className="ic"><I.Flask size={20} /></span>
        <span className="t"><b dir="auto">{lineTitle}</b><small>{P.mode === 'iced' ? 'بارد' : 'حار'} · {P.doseG} غ · {cupMl(P)} مل · من المختبر</small></span>
        <i className="bp-rc-ck"><I.Check size={14} /></i></div>}
      {capTxt && <div className="bp-cap">{capTxt}</div>}
      {otherModeRec && P && <div className="bp-hint">عندك وصفة {P.mode === 'iced' ? 'باردة' : 'حارة'} محفوظة: {shortTitle(otherModeRec.title)}<button type="button" className="link-btn" onClick={() => pickRecipe(otherModeRec)}>استخدمها</button></div>}
    </div>}

    {!coffeeObj && kind === 'ref' && <div className="banner info small bp-sec"><I.Info size={18} /><span>{saveOnly ? 'اختر محصولًا ونجهّز لك وصفة مقترحة، أو الصق رابط xBloom أو رد المساعد.' : coffees.length ? 'اختر المحصول فوق ونجهّز لك وصفته.' : 'أضف محصولك ونجهّز لك وصفته.'}</span></div>}

    <div className="bp-sec bp-two">
      {!saveOnly && coffeeObj && <button type="button" className="bp-create" onClick={openCreate}><I.Flask size={18} />ابتكر لي وصفة</button>}
      <button type="button" className="bp-import" onClick={() => setImportOpen(true)}><I.Clipboard size={18} />استيراد وصفة</button>
    </div>
    {pasted && pasted.kind !== 'brew' && pasted.kind !== 'created' && <div className="bp-sec"><div className="bp-pasted"><I.Check size={18} /><span className="grow">تم اللصق: {pasted.kind === 'link' ? 'وصفة من رابط xBloom' : 'وصفة من مساعدك'}</span>
      <button type="button" className="link-btn" onClick={() => { baseTouched.current = true; setPasted(null); setDoseUser(null); }}>إزالة</button></div></div>}

    <div className="bp-sech"><b>اضبط وصفتك</b></div>
    {modified && <div className="bp-sub">معدّلة لهذا التحضير فقط<button type="button" className="link-btn" onClick={resetAll}>ارجع للأصل</button></div>}
    <div className="bp-sec">
      <div className={`bp-mode wide ${brewMode === 'iced' ? 'is-iced' : 'is-hot'}`} role="radiogroup" aria-label="حار أو بارد">
        <button type="button" className="m-hot" role="radio" aria-checked={brewMode === 'hot'} onClick={() => { touch('mode'); setBrewMode('hot'); }}>حار</button>
        <button type="button" className="m-cold" role="radio" aria-checked={brewMode === 'iced'} onClick={() => { touch('mode'); setBrewMode('iced'); }}>بارد</button>
      </div>
      <div className="bp-amounts">
        <Stepper label="البن بالجرام" unit="غ" value={doseNow} step={1} lo={SAFE.doseG.min} hi={SAFE.doseG.max} onChange={setDose} />
        <Stepper label={iced && !iceNeeded ? 'الكوب بالملّي (ماء + ثلج)' : iced ? 'الماء الحار بالملّي' : 'الماء بالملّي'} unit="مل" value={cupNow} step={5} lo={cupLo} hi={cupHi} onChange={setCup} />
      </div>
      {iced && P && <>
        <div className="bp-split">
          <div className="hotw"><b className="num">{P.brewWaterMl} مل</b><small>ماء حار، يصبه الجهاز</small></div>
          <div className={`ice${iceNeeded ? ' open' : ''}`}>
            {iceNeeded ? <b className="num">— غ</b> : <Stepper compact label="الثلج بالجرام" unit="غ" value={P.iceG} step={1} lo={0} hi={600} onChange={setIce} />}
            <small>{iceLabel}</small></div>
        </div>
        <small className="bp-lbl">التوزيع (ماء حار / ثلج)</small>
        <div className="bp-chips" role="radiogroup" aria-label="توزيع الماء الحار والثلج">
          {origIced && !iceOpen && <button type="button" role="radio" aria-checked={iceShareUser == null && !iceLab} onClick={() => { touch('share'); setIceLab(false); setIceShareUser(null); }}>الأصل</button>}
          <button type="button" role="radio" aria-checked={labOn} onClick={pickLab}>اختيار المختبر</button>
          {SHARES.map(v => <button key={v} type="button" role="radio" aria-checked={!labOn && (iceOpen ? iceFill != null && Math.abs(share - v) < 0.01 : (iceShareUser != null || !origIced) && Math.abs(share - v) < 0.01)} onClick={() => pickShare(v)}><span className="num">{Math.round((1 - v) * 100)}/{Math.round(v * 100)}</span></button>)}
        </div>
        {warns.map(w => <small key={w} className="bp-note">{w}</small>)}
      </>}
    </div>

    {(coffeeObj || kind !== 'ref') && <div className="bp-sec">
      <div className="bp-seg3" role="radiogroup" aria-label="القوة">
        {([[-1, 'خفيفة'], [0, 'متوسطة'], [1, 'قوية']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={cupUser == null && strength === v} onClick={() => pickStrength(v)}>{l}</button>)}
      </div>
      <div className="bp-tastes" role="group" aria-label="المذاق">
        {TASTE_TILES.map(([g, l]) => <button key={g} type="button" aria-pressed={goal === g} onClick={() => pickTaste(g)}>{l}</button>)}
      </div>
      {goal === 'متوازنة' && <small className="bp-note bp-bal">المذاق: متوازن</small>}
    </div>}

    {P && (kind !== 'ref' || sug) && <div className="bp-card bp-det">
      {saveOnly && <div className="bp-name-in"><input id="bp-name" dir="auto" value={nameEdit} maxLength={120} placeholder="اكتب اسم الوصفة" aria-label="اسم الوصفة" onChange={e => setNameEdit(e.target.value)} /><I.Pencil size={16} /></div>}
      <button type="button" className="bp-facts" onClick={() => setDetailsOpen(true)}><span className="bp-facts-t"><b>الصبات والطحنة</b><small>{facts}</small></span><I.Chevron size={16} /></button>
      {pasted?.partial && kind === 'pasted' && <small className="bp-note">هذه التجربة قديمة وما سجّلت كل إعداداتها، فأعدناها من الكميات والطحنة المسجّلة. قد تختلف صباتها عن الأصل.</small>}
    </div>}

    {pasted?.warnings.map(w => <div key={w} className="issue warning"><I.Info size={18} /><span>{WARN_AR(w)}</span></div>)}
    {kind === 'pasted' && stillMissing.length > 0 && <div className="issue error"><I.Alert size={18} /><span>ناقص في الرد: {stillMissing.map(missingLabel).join('، ')}. أكمله من «الصبات والطحنة» فوق، ما نخمّن.</span></div>}
    {!iced && quality.map(w => <small key={w} className="bp-note">{w}</small>)}
    {P && hasErrors(issues) && <IssueList issues={issues.filter(x => x.severity === 'error')} />}
    {near && <div className="card stack">
      <div className="banner info" style={{ display: 'block' }}><b>تشبه وصفة عندكم: «{near.title}»</b>
        <div className="small" style={{ marginTop: 4 }}>نفس النسبة والطحنة والحرارة تقريبًا.</div>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          <button className="btn sm primary" onClick={() => { const id = near.id; setNear(null); go(`recipe/${id}`); }}>افتح الموجودة</button>
          <button className="btn sm" disabled={busy} onClick={() => near.retry()}>احفظها كوصفة مختلفة</button>
        </div></div></div>}

    <div className="sticky-cta bp-cta"><button className="btn primary block big bp-go" disabled={busy || !canGo} onClick={onGo}>{busy ? <span className="spinner" /> : saveOnly ? <><I.Check size={22} />إنشاء وصفة</> : <><I.Dripper size={22} /><span className="bp-go-t"><b>حضّر</b>{goSummary && <small>{goSummary}</small>}</span></>}</button></div>
    <div className="bp-cta-space" aria-hidden />

    <Sheet open={importOpen} onClose={() => setImportOpen(false)} title="استيراد وصفة">
      <div className="stack">
        {reading
          ? <div className="bp-reading"><span className="spinner" /><span>نقرأ الوصفة من xBloom…</span></div>
          : <div className={`bp-paste big${pasteErr ? ' err' : ''}`}>
              <div className="bp-paste-row">
                <textarea rows={3} dir="rtl" value={pasteTxt} aria-label="الصق رابط xBloom أو رد المساعد" placeholder="الصق رابط xBloom أو رد المساعد" onChange={e => void processPaste(e.target.value)} />
                <button type="button" className="bp-mini icon" aria-label="لصق من الحافظة" onClick={() => void pasteFromClipboard()}><I.Clipboard size={18} /></button>
              </div>
              {pasteErr && <div className="bp-err"><I.Alert size={16} /><span>{pasteErr}</span><button type="button" className="link-btn" onClick={() => { setPasteTxt(''); setPasteErr(null); }}>امسح</button></div>}
            </div>}
        <div className="bp-ai">
          <button type="button" className="bp-ai-t" aria-expanded={askOpen} onClick={() => setAskOpen(o => !o)}>اطلب وصفة من مساعد ذكي<I.Chevron size={16} style={{ transform: askOpen ? 'rotate(-90deg)' : 'rotate(90deg)' }} /></button>
          {askOpen && <div className="bp-ask">
            <input dir="auto" value={askNote} onChange={e => setAskNote(e.target.value)} maxLength={300} placeholder="ملاحظة للمساعد (اختياري)" aria-label="ملاحظة للمساعد" />
            <button type="button" className="bp-mini dark" onClick={() => void copyAsk()}><I.Copy size={16} />انسخ الطلب</button>
            <small className="muted">انسخ الطلب وأرسله لأي مساعد ذكي، ثم الصق رده في الحقل فوق. الطلب ياخذ معه المحصول والجرامات والماء {brewMode === 'iced' ? 'وتوزيع الثلج ' : ''}والمذاق والقوة، فالملاحظة للشيء الخاص بس.</small>
          </div>}
        </div>
      </div>
    </Sheet>

    <Sheet open={detailsOpen} onClose={() => { setDetailsOpen(false); setDraft(null); }} title="تفاصيل التحضير" footer={<button className="btn primary block" onClick={() => { setDetailsOpen(false); setDraft(null); }}>تم</button>}>
      {P && <div className="stack">
        <small className="muted">التعديل هنا لهذا التحضير فقط، والوصفة الأصلية ما تتغيّر. ينسجّل في التجارب وتقدر تحفظه بعدين.</small>
        {applied.dropped && <small className="bp-note">توزيع صباتك ما يناسب الكمية الجديدة، فرجعناه للمحسوب وأبقينا باقي تعديلاتك.</small>}
        {tasteBlocked && <small className="bp-note">{tasteBlocked.all ? `«${tasteWord}» ما أثّر: ${tasteBlocked.what} من تعديلك اليدوي.` : `«${tasteWord}» أثّر جزئيًا: ${tasteBlocked.what} بقيت على تعديلك اليدوي.`}</small>}
        {applied.grindHint != null && <small className="bp-note">أبقينا طحنتك {P.grindSize} كما اخترتها. {P.mode === 'iced' ? 'للبارد' : 'للحار'} نقترح عادةً {applied.grindHint}. <button type="button" className="link-btn bp-inline" onClick={() => setOv(o => ({ ...(o ?? {}), grind: { v: applied.grindHint!, mode: P.mode, share: iceShareOf(P) } }))}>تطبيق</button></small>}
        <RecipeEditor value={draft ?? (kind === 'pasted' && !pastedOk ? pasted!.params : P)} onChange={onEdit} />
        {kind === 'ref' && sug && sug.refs.length > 0 && <div className="stack" style={{ gap: 6 }}>
          {sug.refs.map(x => <button key={x.recipe.id} className="pick-row" onClick={() => { if (x.recipe.shelf) { window.open(x.recipe.shelf.link, '_blank', 'noopener,noreferrer'); return; } setDetailsOpen(false); go(`recipe/${x.recipe.id}`); }}>
            <span className="grow" style={{ minWidth: 0 }}><b className="small" dir="auto">{x.recipe.title}</b><span className="small muted">{KIND_AR[x.kind]} · {MATCH_AR[x.level]}</span></span><I.Chevron size={16} /></button>)}
        </div>}
        {kind === 'ref' && sug && coffee && sug.noteBasis?.some(x => x.basis === 'تقييماتك') && <button type="button" className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void d.savePrefs({ learnReset: { ...(d.prefs.learnReset ?? {}), [coffee]: new Date().toISOString() } }).then(() => toast('صفّرنا ما تعلّمناه من تقييماتك لهذا المحصول'))}>تصفير التعلّم من تقييماتي لهذا المحصول</button>}
        {kind === 'ref' && sug && sug.notes.length > 0 && <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.8 }}>{sug.notes.map(n => { const b = sug.noteBasis?.find(x => x.text === n)?.basis; return <li key={n}>{n}{b && b !== 'خبرة' && <span className="bp-basis">{b === 'تقييماتك' ? 'من تقييماتك' : b === 'تجريبي' ? 'تجريبي' : 'بداية قابلة للضبط'}</span>}</li>; })}</ul>}
        <div className="row between bp-sheet-links">
          <button type="button" className="link-btn" onClick={() => { setOv(null); setDraft(null); if (kind === 'pasted') setPasted(p => p ? { ...p, params: p.orig } : p); }}>رجّع الأصل</button>
        </div>
      </div>}
    </Sheet>

    <CreateSheet open={createOpen} onClose={() => setCreateOpen(false)} init={createInit} make={o => coffeeObj ? createFor(d, coffeeObj.id, o) : []} onUse={useCreated} />

    <Sheet open={changeOpen} onClose={() => setChangeOpen(false)} title="غيّر الوصفة">
      <div className="stack" role="radiogroup" aria-label="الوصفة" style={{ gap: 8 }}>
        {coffeeObj && <button type="button" role="radio" aria-checked={kind === 'ref'} className={`pick-row ${kind === 'ref' ? 'on' : ''}`} onClick={() => pickBase(() => { setForceRef(true); setPickId(null); })}>
          <span className="dot" /><span className="grow"><b>مقترحة جديدة</b><span className="small muted">نبنيها لهذا المحصول من وصفاتكم وتقييماتكم</span></span></button>}
        {ours.map((x, i) => <OurRow key={x.recipe.id} r={x.recipe} on={kind === 'ours' && oursRec?.id === x.recipe.id} note={i === 0 ? `الأنسب لك — ${x.why}` : x.why}
          onPick={() => pickBase(() => { setPickId(x.recipe.id); setForceRef(false); })} />)}
        {others.length > 0 && <details className="fold" open={!ours.length}>
          <summary><span>{ours.length ? 'وصفات محاصيل ثانية' : 'وصفاتكم'}</span><span className="grow" /><b className="num">{others.length}</b><I.Chevron size={16} /></summary>
          <div className="stack" style={{ gap: 8, paddingBottom: 6 }}>
            {others.map(x => <OurRow key={x.id} r={x} withCoffee on={kind === 'ours' && oursRec?.id === x.id}
              onPick={() => pickBase(() => { setPickId(x.id); setForceRef(false); })} />)}
          </div>
        </details>}
      </div>
    </Sheet>

    {sheet && sheetRec && sheetVer && sheetP && <BrewSheet inPage={() => setChangeOpen(true)} recipe={sheetRec} version={sheetVer} params={sheetP} onBrewed={() => remember(sheet!.id)} onClose={() => setSheet(null)} />}
    <CoffeeForm open={newCoffee !== false} onClose={() => setNewCoffee(false)} initialPaste={newCoffee || undefined}
      onCreated={id => { coffeeTouched.current = true; setCoffee(id); toast('تمت إضافة المحصول واختياره'); }} />
  </>);
}
