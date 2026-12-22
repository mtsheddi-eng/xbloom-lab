import { HOT_W, ICED_W } from '../lib/ar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { WayStage, type Way } from './WayStage';
import type { WayK } from './WayIcons';
import { supabase, type Recipe } from '../lib/supabase';
import { prefFor, useStore, type BrewMemo } from '../lib/store';
import { coffeesByRecentUse, launchRot, rankRecipesForCoffee, ratingsByUser, relTime, suggestCoffee } from '../lib/insights';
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
import { ModeSwitch, RName, Sheet, Stars, back, copyText, go, useAction, useToast } from '../ui/kit';
import { matches, coffeeHaystack } from '../domain/search';
import * as I from '../ui/icons';
import { IssueList, RecipeEditor } from './RecipeEditor';
import { BrewSheet } from './Brew';
import { CoffeeForm, Thumb } from './Coffees';
import { labelOf, nextCup } from '../lib/loop';
import { promiseOf, starsOf } from '../domain/taste';
import { baseName, createFor, labIceFor, suggestFor, useTemplate } from './Recipes';
import { ORIGINAL_NAME, ORIGINAL_TAG, sourceOf, sourceWord, SRC_KEYS, SRC_LABEL, type SrcKey } from '../domain/source';
import { CreatePanel, LabQuick, RCard, WayRow, tagVs, type CreateDraft } from './Create';
import { CoffeeFlow, Cta, Dock, WzHead, centerIn } from './wizard';
import { Stepper, STRENGTH_WORD, TASTE_TILES } from './BrewBits';
import type { Creation } from '../domain/create';

/** What was pasted: an xBloom share link (read from xBloom) or an assistant's reply. */
type Pasted = { kind: 'link' | 'reply' | 'brew' | 'created'; created?: Creation; params: RecipeParams; orig: RecipeParams; title: string; url?: string; warnings: string[]; missing: string[]; format?: string;
  parentId?: string; partial?: boolean; tweak?: string;   // tweak: what my last rating asked to change
  iceUnknown?: boolean; iceFrom?: 'name' | 'description' | 'reply' };   // iced source that never said its ice: we don't invent it, you choose it   // 'brew': an earlier brew's final settings («أعدها»); partial = rebuilt from what an older brew recorded
type Start = { coffee: string; mode: 'hot' | 'iced'; pickId?: string; pasted?: Pasted } | null;

/** Where an explicit entry starts: a saved recipe as written, or an earlier brew with the settings it was brewed with. */
function startOf(d: ReturnType<typeof useStore>, recipeId?: string, rebrewId?: string, next?: boolean): Start {
  if (rebrewId) {
    const f = brewFinal(d, rebrewId); if (!f) return null;
    const coffee = f.recipe.coffee_id ?? '';
    // my last cup with the change I asked for: a trial made from its recipe
    const nx = next && d.uid && coffee ? nextCup(d, d.uid, coffee, f.params.mode) : null;
    if (nx && nx.brewId === rebrewId) return { coffee, mode: nx.params.mode, pasted: { kind: 'brew', title: f.recipe.title, parentId: f.recipe.id, warnings: [], missing: [], params: nx.params, orig: nx.params, tweak: nx.words } };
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
/** one line of «حضّرها مرة ثانية»: flag, coffee · recipe, hot/cold, dose, when, my stars; the round button opens the prep page straight away */
function RecentRow({ r, brewId, at, onOpen }: { r: Recipe; brewId: string; at: string; onOpen: () => void }) {
  const d = useStore();
  const c = d.coffees.find(x => x.id === r.coffee_id);
  const o = c ? originOf(c) : null;
  const iced = r.mode === 'iced';
  const name = c ? <>{baseName(c.name)} · <RName t={labelOf(d, r, c)} /></> : r.title;
  const t = d.tastings.find(x => x.brew_session_id === brewId && x.user_id === d.uid) ?? (d.uid ? ratingsByUser(d, r.id)[d.uid] : undefined);
  return <button type="button" className="rr" onClick={onOpen}>
    {o ? <span className="rr-f"><Flag code={o.code} size={34} /></span> : <span className="rr-f none" />}
    <span className="rr-g"><span className="rr-t"><b dir="auto">{name}</b><span className="grow" /><span className="lc-so">{relTime(at)}</span></span>
      <small><span className={`ph-mode ${iced ? 'cold' : 'hot'}`}>{iced ? ICED_W : HOT_W}</span>
        {t && <Stars n={starsOf(t)} size={12} />}</small></span>
    <span className="rr-go" aria-hidden><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 1 0 2.3-5.6" /><path d="M4 4v4h4" /></svg></span>
  </button>;
}

export function BrewScreen({ coffeeId, initialMode, initialGoal, initialDose, initialBrew, initialStrength, saveOnly, recipeId, rebrewId, next, autoConfirm, initialWay }: { coffeeId?: string; initialMode?: string; initialGoal?: string; initialDose?: number; initialBrew?: string; initialStrength?: number; saveOnly?: boolean; recipeId?: string; rebrewId?: string; next?: boolean; autoConfirm?: boolean; initialWay?: 'lab' }) {
  const d = useStore();
  const toast = useToast();
  const tpl = useTemplate();
  const { busy, run } = useAction();
  // an explicit recipe / earlier brew wins over memory and suggestions, and nothing earlier is applied to it
  const start0 = useRef<Start | undefined>(undefined);
  if (start0.current === undefined) start0.current = recipeId || rebrewId ? startOf(d, recipeId, rebrewId, next) : null;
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
  const [srcPick, setSrcPick] = useState<SrcKey | null>(null), [origPick, setOrigPick] = useState(false);   // «+ وصفة»: where it came from, and whether it is the roaster's original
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

  // ───── the wizard: المحصول ← الطريقة (its four cards hold the recipe too) ← التجهيز ← التحضير. `saveOnly` («+ وصفة») keeps the single page ─────
  type Step = 'cof' | 'method' | 'recipes' | 'lab' | 'own';   // the last three: the full page of a way («الكل» / «المزيد» in its card)
  // the device connects only on the prep step (the scale), not when «حضّر» opens — the machine beeps at each connection
  const first: Step = S ? 'own' : initialMode === 'ref' || initialMode === 'manual' ? 'own' : initialMode === 'ours' ? 'recipes' : coffeeId ? 'method' : 'cof';
  const [stack, setStack] = useState<Step[]>(first === 'cof' ? ['cof'] : ['cof', first]);
  const dir = useRef<'f' | 'b' | 'n'>('n');   // 'n': the page just opened (no slide); then forward / back between steps
  const step = stack[stack.length - 1];
  const walked = useRef(false);   // the person went back to «اختر المحصول» themselves («تغيير»): from then on «رجوع» walks the wizard
  const push = (x: Step) => { dir.current = 'f'; setStack(a => [...a, x]); window.scrollTo(0, 0); };
  const pop = () => { dir.current = 'b'; setStack(a => a.length > 1 ? a.slice(0, -1) : a); window.scrollTo(0, 0); };
  const openPre = (v: { id: string; params: RecipeParams }) => { dir.current = 'f'; setSheet(v); window.scrollTo(0, 0); };
  const closePre = () => { dir.current = 'b'; setSheet(null); setPrepBusy(false); };
  const [prepBusy, setPrepBusy] = useState(false);
  const [pickKind, setPickKind] = useState<'ours' | 'created' | null>(null);
  const [picking, setPicking] = useState<string | null>(null);   // the card just chosen (✓ on it, the others dim) before the page moves on
  const [recFilter, setRecFilter] = useState<'all' | 'hot' | 'iced'>('all');
  const [way, setWay] = useState<WayK | null>(initialWay ?? null);   // the open card of «الطريقة» (null: all four closed); «قهوة اليوم» without a recipe of that way opens on the lab
  const [warm, setWarm] = useState(false);   // the closed cards get their content a moment after the page is in, so opening one costs nothing
  useEffect(() => { const t = window.setTimeout(() => setWarm(true), 350); return () => window.clearTimeout(t); }, []);
  const [going, setGoing] = useState<string | null>(null);   // the recipe being started from its card
  const wayFor = useRef(coffee);
  useEffect(() => { if (wayFor.current !== coffee) { wayFor.current = coffee; setWay(null); } }, [coffee]);   // another coffee starts again from its natural way
  const [coffeeQ, setCoffeeQ] = useState('');
  const [, setGoTick] = useState(0);
  const wantGo = useRef<{ kind: 'ours'; id: string } | { kind: 'created' } | null>(null);
  const [booting, setBooting] = useState(!!(autoConfirm || S || recipeId || rebrewId));   // an explicit recipe / earlier brew goes straight to the prep page once it is ready
  const [visitEdit, setVisitEdit] = useState(false);              // I changed something on this visit
  const [fromMemo, setFromMemo] = useState(false);                // the amounts came back from my last brew of this coffee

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
  const openedAt = useRef(Date.now());
  useEffect(() => { centerIn(stripRef.current, stripRef.current?.querySelector<HTMLElement>('[aria-checked="true"]'), coffeeTouched.current && Date.now() - openedAt.current > 1200); }, [coffee, ordKey]);
  useEffect(() => { centerIn(recRef.current, recRef.current?.querySelector<HTMLElement>('[aria-checked="true"]'), Date.now() - openedAt.current > 1200); }, [pickId, coffee]);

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
    setFromMemo(!!m && keepBase && !visitEdit);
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
  const touch = (k: string) => { interacted.current = true; touched.current.add(k); setVisitEdit(true); setFromMemo(false); };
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
    setOv(null); setDraft(null); setDoseUser(null); setCupUser(null); setIceShareUser(null); setIceLab(false); setIceFill(null); setStrength(0); setGoal('متوازنة'); setVisitEdit(false); setFromMemo(false);
    if (bm) setBrewMode(bm);
    if (kind === 'pasted') setPasted(x => x ? { ...x, params: x.orig } : x);
  };

  // name: given by itself (an experiment); typed only when creating a recipe from «وصفاتنا ← + وصفة»
  const autoName = (() => {
    const cf = baseName(coffeeObj?.name) || 'وصفة';
    const base = !saveOnly && (kind === 'ours' || pasted?.kind === 'brew') ? `${cf} — معدّلة` : kind === 'ours' ? (oursRec?.title ?? cf) : kind === 'pasted' ? (pasted?.title.trim() || `${cf} — ${pasted?.kind === 'link' ? 'من رابط' : 'من مساعد'}`) : `${cf} — ${tuneWords || 'مقترحة'}`;
    const t = kind !== 'ref' && tuneWords ? `${base} — ${tuneWords}` : base;
    return P?.mode === 'iced' && !/بارد/.test(t) ? `${t} · بارد` : t;
  })();
  const uniqueName = () => {
    if (saveOnly && origPick && coffee) return ORIGINAL_NAME;   // the seal is its name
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
    ...(P.brewWaterMl / P.doseG < 8 ? [`الماء \u200E${P.brewWaterMl} ml قليل على \u200E${P.doseG} g بن (أقل من 1:8)، الكوب بيطلع مركّز جدًا.`] : []),
    ...(P.pours.some(x => Number.isFinite(x.volumeMl) && x.volumeMl < SAFE.minPourMl) ? [`فيه صبة أقل من \u200E${SAFE.minPourMl} ml، وهذا غير معتاد.`] : []),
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
    interacted.current = true; baseTouched.current = true; setAutoPick(false); setOv(null); setDraft(null); setIceFill(null);
    setPasted(p); setNameEdit(''); setDoseUser(null); setCupUser(null); setIceShareUser(null); setStrength(0); setGoal('متوازنة'); setPickId(null); setNear(null); setPasteErr(null); setVisitEdit(false); setFromMemo(false);
    if (saveOnly) { setImportOpen(false); setPasteTxt(''); }
    if (p.params.mode === 'hot' || p.params.mode === 'iced') setBrewMode(p.params.mode);
  };
  const processPaste = async (t: string) => {
    setPasteTxt(t); setPasteErr(null);
    const trimmed = t.trim(); if (!trimmed) { if (!saveOnly && pasted && (pasted.kind === 'link' || pasted.kind === 'reply')) setPasted(null); return; }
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
  const labDraft = useRef<CreateDraft | null>(null);   // what I set on the «ابتكر لي» page stays when I come back to it
  const createInit = { mode: brewMode, doseG: refDoseOk, goal, strength: (cupUser != null ? 0 : strength) as -1 | 0 | 1, ...(cupUser != null ? { cupMl: cupUser } : {}), ...(iceShareUser != null ? { iceShare: iceShareUser } : {}) };
  const useCreated = (c: Creation) => {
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
    setOv(e.overrides); setVisitEdit(true); setFromMemo(false);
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
        : pasted!.kind === 'brew' ? { source_type: 'fork', parent_recipe_id: pasted!.parentId, source_label: pasted!.tweak ? 'معدّلة' : 'إعادة تجربة', explanation: pasted!.tweak ? `حسب تقييمك لآخر كوب: ${pasted!.tweak}` : `إعادة تجربة من «${pasted!.title}»` }
        : { source_type: pasted!.kind === 'link' ? 'xbloom_import' : pasted!.format === 'json' ? 'paste_json' : 'paste_text',
            // in the library (from «+ وصفة») a link is kept once; an experiment only remembers where it came from
            ...(pasted!.kind === 'link' && pasted!.url ? { source_url: pasted!.url, source_label: 'xBloom', ...(saveOnly ? { source_url_norm: normalizeUrl(pasted!.url) } : {}) } : {}) };
    const payload = { coffee_id: coffee || null, tags: saveOnly && origPick && coffee ? [ORIGINAL_TAG] : [], title, params: np, mode: np.mode, goal, equipment_snapshot: equipment, in_library: !!saveOnly,
      allow_duplicate: allowDup, change_summary: allowDup ? 'تجربة بنفس إعدادات وصفة موجودة' : null, ...src, ...(saveOnly && srcPick ? { source_label: SRC_LABEL[srcPick] } : {}) };
    const { data, error } = await supabase.rpc('create_recipe', { p: payload });
    let id = data as string | null;
    if (error) {
      id = duplicateId(error);
      if (!id) throw error;
      if (saveOnly) { if (d.recipes.find(r => r.id === id)?.in_library === false) { await supabase.from('recipes').update({ in_library: true, title }).eq('id', id); await d.reload(['recipes']); } toast('عندكم نفس الوصفة، فتحناها'); go(`recipe/${id}`); return; }
    } else await d.reload(['recipes', 'versions']);
    if (saveOnly) { toast(`حفظناها في وصفاتنا باسم «${title}»`); go(`recipe/${id}`); return; }
    openPre({ id: id!, params: np });   // saved exactly as shown, so nothing is re-derived
  });
  const onGo = () => {
    if (saveOnly) { void commit(); return; }
    if (kind === 'ours' && oursRec && !tuned && !edited) { openPre({ id: oursRec.id, params: P! }); return; }
    void commit();
  };

  // an explicit recipe / «أعدها» (a complete earlier brew) opens straight to the prep page — once, and never for a rebuilt older brew
  const autoDone = useRef(!(autoConfirm || S || recipeId || rebrewId));
  useEffect(() => {
    if (autoDone.current) { if (booting) setBooting(false); return; }
    if (d.loaded && !d.fromCache && !S && !startOf(d, recipeId, rebrewId, next)) { autoDone.current = true; setBooting(false); return; }
    if (!P || busy || sheet) return;
    if (pasted?.partial || !canGo) { autoDone.current = true; setBooting(false); return; }
    if (kind === 'ref') return;   // the brew's recipe isn't on screen yet
    autoDone.current = true; setBooting(false); onGo();
  });
  // data that was not there yet when the page opened (first load without cache)
  const lateStart = useRef(!S && !!(recipeId || rebrewId));
  useEffect(() => {
    if (!lateStart.current) return;
    const st = startOf(d, recipeId, rebrewId, next); if (!st) return;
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
  const baseMode = kind === 'ours' ? oursV?.params.mode : kind === 'pasted' ? pasted?.params.mode : undefined;
  const modeChanged = !!baseMode && !!P && baseMode !== P.mode;
  const modified = !saveOnly && (customized || modeChanged);
  const goSummary = P && Number.isFinite(P.doseG) && Number.isFinite(P.brewWaterMl) ? (iced ? (iceNeeded ? '' : `\u200E${P.doseG} g بن · \u200E${P.brewWaterMl} ml ماء · \u200E${P.iceG} g ثلج`) : `\u200E${P.doseG} g بن · \u200E${P.brewWaterMl} ml ماء`) : '';

  // ───── pieces of the pages ─────
  const recentBrews = useMemo(() => {
    if (!d.uid) return [];
    const seen = new Set<string>(), out: { id: string; recipe: Recipe; at: string }[] = [];
    for (const b of [...d.brews].filter(x => x.created_by === d.uid && x.status !== 'cancelled').sort((x, y) => y.created_at.localeCompare(x.created_at))) {
      const r = d.recipes.find(x => x.id === b.recipe_id); const cf = r?.coffee_id ? d.coffees.find(c => c.id === r.coffee_id && !c.archived_at) : undefined;
      if (!r || !cf) continue;
      const key = `${cf.id}|${r.mode}|${r.title}`; if (seen.has(key)) continue; seen.add(key);
      out.push({ id: b.id, recipe: r, at: b.created_at });
      if (out.length >= 2) break;
    }
    return out;
  }, [d.brews, d.recipes, d.coffees, d.uid]);
  const chooseCoffee = (id: string) => { labDraft.current = null; if (recipePicked.current) { recipePicked.current = false; touched.current = new Set(); } coffeeTouched.current = true; setCoffee(id); };
  const shownCoffees = coffeeQ.trim() ? coffees.filter(c => matches(coffeeQ, coffeeHaystack(c))) : coffees;
  const nameOf = baseName(coffeeObj?.name);
  const whoRow = coffeeObj && <div className="wz-who"><Thumb c={coffeeObj} size="xs" /><span className="grow" dir="auto"><b>{nameOf}</b>{coffeeObj.roaster ? <small> · {coffeeObj.roaster}</small> : null}</span>
    <button type="button" className="link-btn" onClick={() => { walked.current = true; dir.current = 'b'; setWay(null); setStack(['cof']); }}>تغيير</button></div>;

  /** the coffee as the page's title (flag, a small gold word saying what this page does, the name, «تغيير») — as on «كيف تحضّر» */
  const coffeeHead = (eyebrow: string, full = false) => { const o = coffeeObj ? originOf(coffeeObj) : null; return coffeeObj && <div className="ph mh rk-hd">
    <div className="ph-t">
      {o && <span className="ph-flag"><Flag code={o.code} size={48} /></span>}
      <div className="ph-n grow"><small>{eyebrow}</small><h2 dir="auto">{nameOf}</h2>
        {full && (coffeeObj.roaster || o) && <em className="mh-s">{o?.ar}{o && coffeeObj.roaster?.trim() ? ' · ' : ''}{coffeeObj.roaster?.trim() && <bdi className="rs" dir="auto">{coffeeObj.roaster.trim()}</bdi>}</em>}</div>
      <button type="button" className="mh-ch" onClick={() => { walked.current = true; dir.current = 'b'; setWay(null); setStack(['cof']); }}>تغيير</button>
    </div></div>; };

  /** a card was chosen: a ✓ circle on it; the page moves on only when «التالي» is pressed */
  const choose = (r: Recipe) => { wantGo.current = null; setPicking(r.id); setPickKind('ours'); setChangeOpen(false); pickRecipe(r); };
  const pickedCr = useRef<Creation | null>(null);
  const chooseCreated = (c: Creation) => { wantGo.current = null; pickedCr.current = c; setPicking(c.key); setPickKind('created'); useCreated(c); };
  /** one tap on a recipe inside «الطريقة» → the prep page */
  const startOurs = (r: Recipe) => { if (busy) return; setGoing(r.id); choose(r); wantGo.current = { kind: 'ours', id: r.id }; setGoTick(t => t + 1); };
  const startCreated = (c: Creation) => { if (busy) return; setGoing(c.key); chooseCreated(c); const id = c.existingRecipeId; wantGo.current = id && d.recipes.some(r => r.id === id && !r.archived_at) ? { kind: 'ours', id } : { kind: 'created' }; setGoTick(t => t + 1); };
  /** a card opens; «بجهزها بنفسي» starts from the suggested recipe, and keeps what I already set there */
  const openWay = (k: WayK | null) => { if (busy) return; wantGo.current = null; setPicking(null); if (k === 'own' && !(forceRef && !pasted && !pickId)) pickBase(() => { setForceRef(true); setPickId(null); }); if (k === 'imp' && !(pasted?.kind === 'link' || pasted?.kind === 'reply')) { setPasteTxt(''); setPasteErr(null); } setWay(k); };
  const goNext = () => {
    if (!picking || !pickKind) return;
    // a candidate that is really one of our saved recipes continues as that recipe (it is not a pasted one)
    const sid = pickKind === 'created' ? pickedCr.current?.existingRecipeId : undefined;
    const saved = sid && d.recipes.some(r => r.id === sid && !r.archived_at) ? sid : null;
    wantGo.current = saved ? { kind: 'ours', id: saved } : pickKind === 'ours' ? { kind: 'ours', id: picking } : { kind: 'created' };
    setGoTick(t => t + 1);
  };
  useEffect(() => {
    const w = wantGo.current; if (!w || busy) return;
    if (w.kind === 'ours') {
      if (kind !== 'ours' || oursRec?.id !== w.id || !P) return;
      wantGo.current = null; setPicking(null);
      if (!canGo) { toast('هذه الوصفة فيها قيم خارج حدود الجهاز. افتح تفاصيلها وعدّلها.', 'err'); return; }
      onGo();
    } else {
      if (kind !== 'pasted' || pasted?.kind !== 'created' || !P) return;
      wantGo.current = null; setPicking(null);
      if (canGo) onGo(); else if (hasErrors(issues)) toast('هذه الوصفة فيها قيم خارج حدود الجهاز. جرّب وصفة ثانية.', 'err');
    }
  });

  const modeWord = (m: string) => m === 'iced' ? ICED_W : HOT_W;
  const recipeCards = (() => {
    const list = ours.filter(x => recFilter === 'all' || x.recipe.mode === (recFilter === 'iced' ? 'iced' : 'hot'));
    if (!list.length) return <div className="wz-empty">{ours.length ? 'ما فيه وصفات بهذا النوع. جرّب «الكل».' : 'ما عندكم وصفات لهذا المحصول بعد. ابتكر وصفة أو استورد وصفة.'}</div>;
    const base = d.versions.find(x => x.id === list[0]?.recipe.current_version_id)?.params;
    const partner = d.partner?.display_name ?? 'الطرف الآخر';
    return <div className="rk-list" role="radiogroup" aria-label="الوصفة">{list.map(({ recipe: r, why, stars, pinned }, i) => { const v = d.versions.find(x => x.id === r.current_version_id); if (!v) return null;
      const w = stars ? (why === 'other' ? `${partner} قيّمتها` : pinned ? 'معتمدتك، تقييمك' : 'تقييمك') : pinned ? 'معتمدتك' : 'ما جربتوها بعد';
      return <RCard key={r.id} i={i} name={labelOf(d, r, coffeeObj)} p={v.params} sel={picking === r.id} tag={i === 0 ? (list.length > 1 ? 'best' : null) : tagVs(v.params, base)} stars={stars}
        why={w} whyKind={stars ? 'rate' : 'muted'} src={sourceWord(sourceOf(r, id => d.recipes.find(x => x.id === id)))} onPick={() => choose(r)} onInfo={() => go(`recipe/${r.id}`)} />; })}</div>;
  })();

  const askUi = (
      <div className="bp-ai">
        <button type="button" className="bp-ai-t" aria-expanded={askOpen} onClick={() => setAskOpen(o => !o)}>اطلب وصفة من مساعد ذكي<I.Chevron size={16} style={{ transform: askOpen ? 'rotate(-90deg)' : 'rotate(90deg)' }} /></button>
        {askOpen && <div className="bp-ask">
          <input dir="auto" value={askNote} onChange={e => setAskNote(e.target.value)} maxLength={300} placeholder="ملاحظة للمساعد" aria-label="ملاحظة للمساعد" />
          <button type="button" className="bp-mini dark" onClick={() => void copyAsk()}><I.Copy size={16} />انسخ الطلب</button>
          <small className="muted">انسخ الطلب وأرسله لأي مساعد ذكي، ثم الصق رده في الحقل فوق. الطلب ياخذ معه المحصول والجرامات والماء {brewMode === 'iced' ? 'وتوزيع الثلج ' : ''}والمذاق والقوة، فالملاحظة للشيء الخاص بس.</small>
        </div>}
      </div>);

  /** the import box: a real, editable text box; the clipboard button only helps filling it. What was understood shows before anything is saved */
  const importUi = (
    <div className="stack">
      {reading
        ? <div className="bp-reading"><span className="spinner" /><span>نقرأ الوصفة من xBloom…</span></div>
        : <div className={`bp-paste big${pasteErr ? ' err' : ''}`}>
            <div className="bp-paste-row">
              <textarea rows={3} dir="rtl" value={pasteTxt} aria-label="الصق هنا" placeholder="الصق هنا" onChange={e => void processPaste(e.target.value)} />
              <button type="button" className="bp-mini icon" aria-label="لصق من الحافظة" onClick={() => void pasteFromClipboard()}><I.Clipboard size={18} /></button>
            </div>
            {pasteErr && <div className="bp-err"><I.Alert size={16} /><span>{pasteErr}</span><button type="button" className="link-btn" onClick={() => { setPasteTxt(''); setPasteErr(null); }}>امسح</button></div>}
          </div>}
      {!saveOnly && !reading && pasted && (pasted.kind === 'link' || pasted.kind === 'reply') && <div className="wz-got" key={pasted.title + pasted.params.doseG}>
        <div className="wz-got-h"><span className="ok"><I.Check size={18} strokeWidth={2.6} /></span><span className="grow"><b dir="auto">{pasted.title.trim() || (pasted.kind === 'link' ? 'وصفة من رابطك' : 'وصفة من مساعدك')}</b><small>فهمنا الوصفة · {modeWord(pasted.params.mode)}</small></span></div>
        <div className="pp-sum-s"><div><b className="num">{Number.isFinite(pasted.params.doseG) ? pasted.params.doseG : '—'}</b><small>g بن</small></div><div><b className="num">{Number.isFinite(pasted.params.brewWaterMl) ? pasted.params.brewWaterMl : '—'}</b><small>ml ماء</small></div><div><b className="num">{pasted.params.pours.length}</b><small>صبات</small></div></div>
        {stillMissing.length > 0 && <small className="bp-note">ناقص في الرد: {stillMissing.map(missingLabel).join('، ')}. تكمله في الخطوة التالية، ما نخمّن.</small>}
        {pasted.warnings.map(w => <small key={w} className="bp-note">{WARN_AR(w)}</small>)}
      </div>}
      {askUi}
    </div>);

  /** «اصنع وصفتك بنفسك»: amounts, hot / iced (with the cold split), strength + taste, and the details of pours and grind */
  const ownUi = (<>
    <div className="bp-sec rk-box">
      <small className="rk-lb">الكوب</small>
      <ModeSwitch size="l" value={brewMode === 'iced' ? 'iced' : 'hot'} onChange={m => { touch('mode'); setBrewMode(m); }} />
      <div className="bp-amounts">
        <Stepper label="البن بالجرام" unit="g" value={doseNow} step={1} lo={SAFE.doseG.min} hi={SAFE.doseG.max} onChange={setDose} />
        <Stepper label={iced && !iceNeeded ? 'الكوب بالملّي (ماء + ثلج)' : iced ? 'الماء الحار بالملّي' : 'الماء بالملّي'} unit="ml" value={cupNow} step={5} lo={cupLo} hi={cupHi} onChange={setCup} />
      </div>
      {iced && P && <>
        <div className="bp-split">
          <div className="hotw"><b className="num"><bdi dir="ltr">{P.brewWaterMl} ml</bdi></b><small>ماء حار</small></div>
          <div className={`ice${iceNeeded ? ' open' : ''}`}>
            {iceNeeded ? <b className="num">— g</b> : <Stepper compact label="الثلج بالجرام" unit="g" value={P.iceG} step={1} lo={0} hi={600} onChange={setIce} />}
            <small>{iceNeeded ? iceLabel : 'ثلج'}</small></div>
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

    {(coffeeObj || kind !== 'ref') && <div className="bp-sec rk-box">
      <small className="rk-lb">وش تبي في الكوب؟</small>
      <div className="rk-chips fade-x" role="radiogroup" aria-label="المذاق">
        {([['متوازنة', 'متوازنة'], ...TASTE_TILES] as [Goal, string][]).map(([g, l]) => <button key={g} type="button" role="radio" aria-checked={goal === g} onClick={() => { if (goal !== g) pickTaste(g); }}>{l}</button>)}
      </div>
      <div className="bp-seg3" role="radiogroup" aria-label="القوة">
        {([[-1, 'خفيفة'], [0, 'متوسطة'], [1, 'قوية']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={cupUser == null && strength === v} onClick={() => pickStrength(v)}>{l}</button>)}
      </div>
    </div>}

    {P && (kind !== 'ref' || sug) && <div className="bp-card bp-det">
      {saveOnly && origPick && !!coffee ? <div className="nm-o"><RName t={ORIGINAL_NAME} /></div> : saveOnly && <div className="bp-name-in"><input id="bp-name" dir="auto" value={nameEdit} maxLength={120} placeholder="اكتب اسم الوصفة" aria-label="اسم الوصفة" onChange={e => setNameEdit(e.target.value)} /><I.Pencil size={16} /></div>}
      <button type="button" className="bp-facts" onClick={() => setDetailsOpen(true)}><span className="bp-facts-t"><b>الصبات والطحنة</b><small>{facts}</small></span><I.Chevron size={16} /></button>
      {pasted?.partial && kind === 'pasted' && <small className="bp-note">هذه التجربة قديمة وما سجّلت كل إعداداتها، فأعدناها من الكميات والطحنة المسجّلة. قد تختلف صباتها عن الأصل.</small>}
    </div>}

    <div className={`bp-reset${modified ? ' on' : ''}`}><button type="button" tabIndex={modified ? 0 : -1} aria-hidden={!modified} onClick={resetAll}><I.Undo size={16} />{!visitEdit && fromMemo ? 'ارجع للمقترحة' : 'ارجع للأصل'}</button></div>

    {pasted && pasted.kind !== 'brew' && pasted.kind !== 'created' && <div className="bp-sec"><div className="bp-pasted"><I.Check size={18} /><span className="grow">{pasted.kind === 'link' ? 'وصفة من رابط xBloom' : 'وصفة من مساعدك'}</span>
      <button type="button" className="link-btn" onClick={() => { baseTouched.current = true; setPasted(null); setDoseUser(null); }}>إزالة</button></div></div>}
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
  </>);

  /** the four cards of «الطريقة» and what each holds. The everyday choices are here; «الكل» / «المزيد» opens the way's full page */
  const ways = (): Way[] => {
    const show = (k: WayK) => warm || way === k, partner = d.partner?.display_name ?? 'الطرف الآخر', top = ours.slice(0, 3), got = pasted && (pasted.kind === 'link' || pasted.kind === 'reply') ? pasted : null;
    return [
      { k: 'ours', title: 'وصفاتنا', sub: 'اختر من وصفاتك الجاهزة', off: !ours.length && !others.length, onOff: () => toast('ما عندكم وصفات بعد', 'info'), more: ours.length > 3 || (ours.length === 3 && others.length > 0) ? { label: 'الكل', onClick: () => push('recipes') } : undefined,
        body: show('ours') && <>
          {top.map(({ recipe: r, why, stars, pinned }) => { const v = d.versions.find(x => x.id === r.current_version_id); return v && <WayRow key={r.id} name={labelOf(d, r, coffeeObj)} p={v.params} stars={stars} busy={busy && going === r.id}
            note={pinned ? 'معتمدتك' : stars ? (why === 'other' ? `تقييم ${partner}` : 'تقييمك') : 'ما جربتوها بعد'} onPick={() => startOurs(r)} />; })}
          {!top.length && <p className="wy-p">ما عندكم وصفات لهذا المحصول بعد</p>}
          {top.length < 3 && others.length > 0 && <button type="button" className="wy-rw dash" onClick={() => setChangeOpen(true)}><b>وصفات محاصيل أخرى</b><small className="num">{others.length}</small><I.Chevron size={17} /></button>}
        </> },
      { k: 'lab', title: 'معمل الابتكار', sub: 'التطبيق يبتكر لك وصفة', off: !coffeeObj, onOff: () => toast('اختر المحصول أولًا', 'info'), more: { label: 'المزيد', onClick: () => push('lab') },
        body: coffeeObj && show('lab') && <LabQuick key={coffeeObj.id} init={labDraft.current ?? createInit} onDraft={x => { labDraft.current = x; }} make={o => createFor(d, coffeeObj.id, o)} onPick={startCreated} busy={busy} /> },
      { k: 'own', title: 'بجهزها بنفسي', sub: 'كل الخيارات على ذوقك', more: { label: 'المزيد', onClick: () => push('own') },
        body: show('own') && <>
          <ModeSwitch size="l" value={brewMode === 'iced' ? 'iced' : 'hot'} onChange={m => { touch('mode'); setBrewMode(m); }} />
          <div className="bp-amounts">
            <Stepper label="البن بالجرام" unit="g" value={doseNow} step={1} lo={SAFE.doseG.min} hi={SAFE.doseG.max} onChange={setDose} />
            <Stepper label={iced ? 'الكوب بالملّي (ماء + ثلج)' : 'الماء بالملّي'} unit="ml" value={cupNow} step={5} lo={cupLo} hi={cupHi} onChange={setCup} />
          </div>
          {iced && P && !iceNeeded && <p className="wy-p ice"><bdi dir="ltr">{P.brewWaterMl} ml</bdi> ماء حار · <bdi dir="ltr">{P.iceG} g</bdi> ثلج</p>}
          <button type="button" className="wy-rw" onClick={() => setDetailsOpen(true)}><b>الصبات والطحنة</b><small>{facts}</small><I.Chevron size={17} /></button>
          {way === 'own' && P && hasErrors(issues) && <IssueList issues={issues.filter(x => x.severity === 'error')} />}
          <Cta label="التالي" sub={goSummary || undefined} busy={busy} disabled={!canGo} onClick={onGo} />
        </> },
      { k: 'imp', title: 'وصفة خارجية', sub: 'ألصق رابطها هنا',
        body: show('imp') && <>
          <div className={`wy-ln${pasteTxt.trim() ? ' has' : ''}${pasteErr ? ' err' : ''}`}>
            <textarea rows={1} value={pasteTxt} dir={/^\s*(https?:|www\.|share)/i.test(pasteTxt) ? 'ltr' : 'rtl'} aria-label="الصق رابط الوصفة" placeholder="الصق الرابط هنا" autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={e => void processPaste(e.target.value)} />
            {pasteTxt.trim() ? <button type="button" aria-label="امسح" onClick={() => void processPaste('')}><I.Close size={18} /></button> : <button type="button" aria-label="لصق من الحافظة" onClick={() => void pasteFromClipboard()}><I.Clipboard size={19} /></button>}
          </div>
          {reading ? <div className="wy-rd" role="status"><span className="spinner" />نقرأ الوصفة…</div> : pasteErr ? <p className="wy-er" role="alert">{pasteErr}</p> : got ? <>
            <div className="wo still wy-in"><span className="wo-1"><b dir="auto">{got.title.trim() || (got.kind === 'link' ? 'وصفة من رابطك' : 'وصفة من مساعدك')}</b><small>{got.kind === 'link' ? 'من الرابط' : 'من مساعدك'}</small></span>
              <span className="wo-2"><em className={got.params.mode === 'iced' ? 'c' : 'h'}>{modeWord(got.params.mode)}</em>{P && <span><bdi dir="ltr">{Number.isFinite(P.doseG) ? P.doseG : '—'} g</bdi> · <bdi dir="ltr">{Number.isFinite(P.brewWaterMl) ? P.brewWaterMl : '—'} ml</bdi>{P.mode === 'iced' && !iceNeeded ? <> · ثلج <bdi dir="ltr">{P.iceG} g</bdi></> : null}</span>}</span></div>
            {got.warnings.map(w => <p key={w} className="wy-p">{WARN_AR(w)}</p>)}
            {iceNeeded && <button type="button" className="wy-rw" onClick={pickLab}><b>الثلج ناقص في الوصفة</b><small>كمّله من المختبر</small><I.Snow size={18} /></button>}
            {!iceNeeded && stillMissing.length > 0 && <p className="wy-p">ناقص: {stillMissing.map(missingLabel).join('، ')}</p>}
            {canGo ? <Cta label="التالي" busy={busy} onClick={onGo} /> : !iceNeeded ? <Cta label="أكمل الناقص" onClick={() => setDetailsOpen(true)} /> : null}
          </> : null}
          {!pasteTxt.trim() && askUi}
        </> },
    ];
  };

  const sheets = (<>
    <Sheet open={importOpen} onClose={() => setImportOpen(false)} title="استيراد وصفة">{importUi}</Sheet>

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

    <Sheet open={changeOpen} onClose={() => setChangeOpen(false)} title="وصفات محاصيل أخرى">
      <div className="stack" role="radiogroup" aria-label="الوصفة" style={{ gap: 8 }}>
        {others.map(x => { const cf = d.coffees.find(k => k.id === x.coffee_id), t = d.uid ? ratingsByUser(d, x.id)[d.uid] : undefined; return <button key={x.id} type="button" className="pick-row oth" onClick={() => { if (step === 'method') { setChangeOpen(false); startOurs(x); } else choose(x); }}>{cf && <Thumb c={cf} size="xs" />}<span className="grow" style={{ minWidth: 0 }}><b className="ellipsis" dir="auto">{cf ? baseName(cf.name) : x.title}</b><span className="small muted">{cf ? <><RName t={labelOf(d, x, cf)} /> · </> : ''}{x.mode === 'iced' ? ICED_W : HOT_W}</span></span>{t && <Stars n={starsOf(t)} size={13} />}</button>; })}
        {!others.length && <div className="wz-empty">ما فيه وصفات ثانية.</div>}
      </div>
    </Sheet>

    <CoffeeForm open={newCoffee !== false} onClose={() => setNewCoffee(false)} initialPaste={newCoffee || undefined}
      onCreated={id => { coffeeTouched.current = true; setCoffee(id); toast('تمت إضافة المحصول واختياره'); }} />
  </>);

  // ───── «+ وصفة» (saveOnly): the old single page ─────
  if (saveOnly) return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button><h1 className="grow">وصفة جديدة</h1></div>
    <div className="bp-sec bp-first">
      <div className="coffee-strip bp-cofs fade-x" role="radiogroup" aria-label="المحصول" ref={stripRef}>
        {coffees.map(cf => { const o = originOf(cf); return <button key={cf.id} type="button" role="radio" aria-checked={coffee === cf.id} className="bp-cof" onClick={() => chooseCoffee(cf.id)}>
          <Thumb c={cf} size="xs" /><span dir="auto">{baseName(cf.name)}</span>
          <small className="bp-cof-o">{o ? <><Flag code={o.code} size={14} /><em>{o.ar}</em></> : cf.country?.trim() ? <em>{cf.country.trim()}</em> : null}</small></button>; })}
        {coffee && <button type="button" className="bp-cof add" onClick={() => { coffeeTouched.current = true; setCoffee(''); }}><I.Minus size={20} /><span>بدون محصول</span></button>}
        <button type="button" className="bp-cof add" onClick={() => setNewCoffee('')}><I.Plus size={20} /><span>{coffees.length ? 'جديد' : 'أضف محصولك'}</span></button>
      </div>
    </div>
    {!coffeeObj && kind === 'ref' && <div className="banner info small bp-sec"><I.Info size={18} /><span>اختر محصولًا ونجهّز لك وصفة مقترحة، أو الصق رابط xBloom أو رد المساعد.</span></div>}
    <div className="bp-sec bp-two"><button type="button" className="bp-import" onClick={() => setImportOpen(true)}><I.Clipboard size={18} />استيراد وصفة</button></div>
    {ownUi}
    {saveOnly && <div className="bp-card bp-src">
        <small>من وين الوصفة؟</small>
        <div className="src-opts">{SRC_KEYS.map(k => <button key={k} type="button" aria-pressed={(srcPick ?? (pasted?.kind === 'link' ? 'xbloom' : null)) === k} onClick={() => setSrcPick(srcPick === k ? null : k)}>{SRC_LABEL[k]}</button>)}</div>
        {coffeeObj && <label className="src-orig"><span><b>الوصفة الأصلية لهالمحصول</b><small>من المحمصة نفسها. التعديل عليها ينسخها والأصلية تبقى كما هي</small></span>
          <input type="checkbox" className="switch" checked={origPick} onChange={e => setOrigPick(e.target.checked)} /></label>}
      </div>}
    <div className="sticky-cta bp-cta"><button className="btn primary block big bp-go" disabled={busy || !canGo} onClick={onGo}>{busy ? <span className="spinner" /> : <><I.Check size={22} />إنشاء وصفة</>}</button></div>
    <div className="bp-cta-space" aria-hidden />
    {sheets}
  </>);

  // ───── the wizard ─────
  const inPre = !!sheet && !!sheetRec && !!sheetVer && !!sheetP;
  const title = inPre ? 'التجهيز' : step === 'cof' ? 'اختر المحصول' : step === 'method' ? 'كيف تحضّر؟' : step === 'recipes' ? `وصفات ${nameOf || 'المحصول'}` : step === 'lab' ? 'معمل الابتكار' : 'بجهزها بنفسي';
  const n = inPre ? 3 : step === 'cof' ? 1 : 2;
  // a shortcut that opened the wizard part-way (a recipe / «حضّرها» from home or a coffee, «ابتكر لي» from home) goes back to where it came from,
  // never through wizard steps the person did not walk through
  const enteredPre = !!(recipeId || rebrewId), enteredAt = first;
  const onBack = () => {
    if (inPre) { if (enteredPre && !walked.current) { back('home'); return; } closePre(); return; }
    if (enteredAt !== 'cof' && !walked.current && stack.length <= 2 && step === enteredAt) { back('home'); return; }
    if (stack.length > 1) { setPicking(null); wantGo.current = null; pop(); return; }
    go('home');
  };
  const pageKey = inPre ? 'pre' : step;

  if (booting) return <div className="wz-boot"><span className="spinner" /><span>نجهّز التحضير…</span></div>;

  return (<>
    <WzHead title={title} n={n} bare={!inPre && (step !== 'own' || !!coffeeObj)} onBack={onBack} backOff={prepBusy} action={!inPre && step === 'cof' && coffees.length > 0 ? <button type="button" className="btn soft sm hd-add" onClick={() => setNewCoffee('')}><I.Plus size={16} />محصول</button> : undefined} />
    <div className="wz-pg" key={pageKey} data-dir={dir.current} data-step={inPre ? undefined : step}>
      {inPre && <BrewSheet page recipe={sheetRec!} version={sheetVer!} params={sheetP!} onBrewed={() => remember(sheet!.id)} onClose={() => { setSheet(null); setPrepBusy(false); }} onBusy={setPrepBusy} />}

      {!inPre && step === 'cof' && (coffees.length === 0
        ? <div className="wz-empty big"><I.BeanBag size={40} /><b>أضف محصولك الأول</b><span>نجهّز لك وصفته بعدها.</span><button type="button" className="btn primary" onClick={() => setNewCoffee('')}><I.Plus size={18} />أضف محصولًا</button></div>
        : <>
          {coffees.length > 8 && <div className="wz-search"><I.Search size={18} /><input value={coffeeQ} onChange={e => { const q = e.target.value; setCoffeeQ(q); const hit = q.trim() ? coffees.filter(c => matches(q, coffeeHaystack(c))) : coffees; if (hit.length && !hit.some(c => c.id === coffee)) chooseCoffee(hit[0].id); }} placeholder="ابحث عن محصول" aria-label="ابحث عن محصول" dir="auto" /></div>}
          {shownCoffees.length ? <CoffeeFlow coffees={shownCoffees} value={coffee} onChange={chooseCoffee} onOpen={coffeeObj ? () => push('method') : undefined} /> : <div className="wz-empty">ما لقينا محصولًا بهذا الاسم.</div>}
          {recentBrews.length > 0 && <div className="wz-rec">
            <small>حضّرها مرة ثانية</small>
            <div className="rr-list">{recentBrews.map(x => <RecentRow key={x.id} r={x.recipe} brewId={x.id} at={x.at} onOpen={() => go(`brew?rebrew=${x.id}&go=1`)} />)}</div>
          </div>}
          <div className="wz-pad" aria-hidden />
        </>)}

      {!inPre && step === 'method' && <>
        {coffeeHead('كيف ودك تحضّر', true)}
        <WayStage ways={ways()} open={way} onOpen={openWay} />
        <div className="wz-pad" aria-hidden />
      </>}

      {!inPre && step === 'recipes' && <>
        {coffeeHead('وصفاتنا')}
        {ours.length > 3 && ours.some(x => x.recipe.mode === 'iced') && ours.some(x => x.recipe.mode !== 'iced') && <div className={`wz-seg wz-mode is-${recFilter}`} role="radiogroup" aria-label="النوع" style={{ ['--n' as string]: 3, ['--k' as string]: recFilter === 'all' ? 0 : recFilter === 'hot' ? 1 : 2 }}>
          <i aria-hidden />{([['all', 'الكل'], ['hot', HOT_W], ['iced', ICED_W]] as const).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={recFilter === k} className={k === 'hot' ? 'h' : k === 'iced' ? 'c' : ''} onClick={() => setRecFilter(k)}>{k === 'hot' ? <I.Flame size={16} /> : k === 'iced' ? <I.Snow size={16} /> : null}{l}</button>)}</div>}
        {recipeCards}
        {others.length > 0 && <button type="button" className="wz-more" onClick={() => setChangeOpen(true)}>وصفات محاصيل أخرى<b className="num">{others.length}</b><I.Chevron size={16} /></button>}
        <div className="wz-pad" aria-hidden />
      </>}

      {!inPre && step === 'lab' && coffeeObj && <>
        {coffeeHead('معمل الابتكار')}
        <CreatePanel init={labDraft.current ?? createInit} onDraft={x => { labDraft.current = x; setPicking(null); setPickKind(null); }} make={o => createFor(d, coffeeObj.id, o)} onUse={chooseCreated} picked={picking} autoPick={false} />
        <div className="wz-pad" aria-hidden />
      </>}

      {!inPre && step === 'own' && <>
        {coffeeObj ? coffeeHead('بجهزها بنفسي') : whoRow}
        {ownUi}
        <div className="wz-pad" aria-hidden />
      </>}
    </div>

    {!inPre && (step === 'recipes' || step === 'lab') && picking && <Dock><Cta label="التالي" disabled={!picking} onClick={goNext} sub={picking ? (() => { const id = step === 'lab' ? pickedCr.current?.existingRecipeId : picking, r = id ? d.recipes.find(x => x.id === id) : undefined; return r && r.in_library !== false ? labelOf(d, r, coffeeObj) : pickedCr.current ? promiseOf(pickedCr.current) : undefined; })() : undefined} /></Dock>}
    {!inPre && step === 'own' && <Dock><Cta label="التالي" sub={goSummary || undefined} busy={busy} disabled={!canGo} onClick={onGo} /></Dock>}
    {sheets}
  </>);
}
