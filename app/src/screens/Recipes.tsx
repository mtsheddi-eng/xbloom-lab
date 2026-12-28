import { copyRecipeTo } from '../lib/ready';
import { arCount, RATINGS, RECIPES, TRIALS, POURS, HOT_W, ICED_W } from '../lib/ar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, type Brew, type Coffee, type Profile, type Recipe, type Tasting, type Version } from '../lib/supabase';
import type { Data } from '../lib/store';
import { prefFor, useStore } from '../lib/store';
import { brewsForRecipe, ratingsByUser, isPinned, rankRecipesForCoffee, rootId, sharedTaste, relTime } from '../lib/insights';
import { arError, duplicateId } from '../lib/errors';
import { blankRecipe, canonical, compute, diffSummary, hasErrors, PATTERN_AR, sameParams, validate, type RecipeParams } from '../domain/recipe';
import { isXbloomShare, requestTemplate } from '../domain/parse';
import { recipeToJson, recipeToText } from '../domain/format';
import { Avatar, RName, Stars, Empty, Field, Seg, Sheet, back, copyText, go, shareOrCopy, useAction, useToast , ItemBar, MenuSheet, useAsk, usePageState, Gone } from '../ui/kit';
import * as I from '../ui/icons';
import { RecipeEditor } from './RecipeEditor';
import { TastingSheet } from './Rate';
import { BagFrame } from './Coffees';
import { labelOf } from '../lib/loop';
import { baseName, differs, earnedName, isAutoTitle, LIKED, OCCASIONS, occasionsOf, ownTitle, starsOf, type Occasion } from '../domain/taste';
import { greetingAt } from '../domain/dayPart';
import { cityOf } from '../domain/cities';
import { derive, iceShareOf } from '../domain/brew';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { coffeeHaystack, haystack, matches } from '../domain/search';
import { activeConnection, importParams, mappingFor, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
import { learnFrom } from '../domain/tune';
import { brewFinal } from '../lib/brewFinal';
import { applyTweak, feedbackTweak, GOALS, labIceShare, rankReferences, suggest, withCup, type Goal, type RefCoffee, type RefRecipe, type RefTasting } from '../domain/refEngine';
import { wonRecipe } from '../lib/champ';
import { createRecipes, type Creation } from '../domain/create';
import { shelf } from '../domain/knowledge';
import { isOriginal, ORIGINAL_NAME, ORIGINAL_TAG, shownTags, sourceOf, sourceWord, SRC_KEYS, SRC_LABEL, type SrcKey } from '../domain/source';

export const TAG_SUGGESTIONS = [...OCCASIONS, 'فاكهية', 'قوام'];

export function useVersion(r?: Recipe): Version | undefined {
  const { versions } = useStore();
  return r?.current_version_id ? versions.find(v => v.id === r.current_version_id) : undefined;
}

/** What the engine reads: the house's recipes + the published shelf (kept separate: shelf ids start with «k:»), my tastings (a tasting teaches only the recipe as written). */
function refData(d: ReturnType<typeof useStore>, coffeeId: string, want: 'hot' | 'iced') {
  const target = d.coffees.find(c => c.id === coffeeId); if (!target) return null;
  const vById = new Map(d.versions.map(v => [v.id, v]));
  const S = shelf(), made = new Set(d.brews.filter(b => b.status === 'brewed').map(b => b.recipe_id));   // a suggestion nobody brewed is not our experience
  const recipes: RefRecipe[] = [...d.recipes.filter(r => !r.archived_at && r.kind === 'structured' && (r.in_library !== false || made.has(r.id))).map(r => ({
    id: r.id, title: r.title, coffee_id: r.coffee_id, source_type: r.source_type, source_label: r.source_label, source_url: r.source_url,
    created_by: r.created_by, params: r.current_version_id ? vById.get(r.current_version_id)?.params ?? null : null, ...(isOriginal(r) ? { kind: 'roaster' as const } : {}) })), ...S.recipes];
  const won = d.uid ? wonRecipe(d, d.uid, coffeeId, want) : null; for (const r of recipes) if (r.id === won) r.won = true;   // the cup I called better: the next one is built on it
  const modeOf = new Map(d.recipes.map(r => [r.id, r.mode]));
  const rootOf = new Map(d.recipes.map(r => [r.id, rootId(r)]));
  const brewRecipe = new Map(d.brews.filter(b => { const m = (b.equipment_snapshot as { brewed?: { mode?: string } } | null)?.brewed?.mode; return !m || m === modeOf.get(b.recipe_id); }).map(b => [b.id, rootOf.get(b.recipe_id) ?? b.recipe_id]));
  const tastings: RefTasting[] = d.tastings.flatMap(t => { const rid = brewRecipe.get(t.brew_session_id); return rid ? [{ recipe_id: rid, user_id: t.user_id, verdict: t.verdict, descriptors: t.descriptors, created_at: t.created_at }] : []; });
  // what I keep saying about THIS coffee in THIS mode (never other coffees), newest first. A cup I loved asks for no change: «ثقيلة» there is praise
  const since = d.prefs.learnReset?.[coffeeId] ?? '';   // «تصفير»: tastings before this are not learned from
  const mineHere = tastings.filter(t => t.user_id === d.uid && t.verdict !== 'great' && t.created_at > since && recipes.find(r => r.id === t.recipe_id && r.coffee_id === coffeeId && (r.params?.mode ?? 'hot') === want))
    .sort((a, b) => b.created_at.localeCompare(a.created_at)).map(t => t.descriptors);
  return { target, coffees: [...d.coffees, ...S.coffees] as RefCoffee[], recipes, tastings, learned: learnFrom(mineHere) };
}

/** Reference-based suggestion from what the house saved and the published shelf (local, instant). */
export function suggestFor(d: ReturnType<typeof useStore>, coffeeId: string, doseG: number, goal: Goal, opts: { mode?: 'hot' | 'iced'; strength?: -1 | 0 | 1; iceShare?: number; base?: { id: string; title: string; params: RecipeParams } } = {}) {
  const r = refData(d, coffeeId, opts.mode ?? d.prefs.mode); if (!r) return null;
  return suggest({ ...r, uid: d.uid ?? '', doseG, goal, ...opts });   // iceShare only when the person set it: otherwise «اختيار المختبر» decides
}

/** «اختيار المختبر» for the water/ice split of this coffee (from the iced references actually published). */
export function labIceFor(d: ReturnType<typeof useStore>, coffeeId: string | undefined) {
  const r = coffeeId ? refData(d, coffeeId, 'iced') : null;
  return labIceShare(r ? rankReferences(r.target, r.coffees, r.recipes, r.tastings, d.uid ?? '', 'iced') : []);
}

/** «ابتكر لي وصفة»: one to three candidates from the same engine. `cupMl` only when the person set the cup (it then never moves). */
export function createFor(d: ReturnType<typeof useStore>, coffeeId: string, o: { doseG: number; mode: 'hot' | 'iced'; goal: Goal; strength: -1 | 0 | 1; cupMl?: number; iceShare?: number }): Creation[] {
  const r = refData(d, coffeeId, o.mode); if (!r) return [];
  return createRecipes({ ...r, uid: d.uid ?? '', doseG: o.doseG, mode: o.mode, goal: o.goal, strength: o.strength, ...(o.mode === 'iced' && o.iceShare != null ? { iceShare: o.iceShare } : {}), ...(o.cupMl != null ? { cupMl: o.cupMl } : {}) });
}

/** Template context: selected coffee + my defaults + household tools. */
export function useTemplate() {
  const d = useStore();
  return (coffeeId?: string, o: { goal?: string; dose?: number; mode?: 'hot' | 'iced'; strength?: -1 | 0 | 1; note?: string; iceShare?: number; cupMl?: number } = {}) => {
    const c = d.coffees.find(x => x.id === coffeeId);
    const g = ((GOALS as readonly string[]).includes(o.goal ?? '') ? o.goal : 'متوازنة') as Goal;
    const mode = o.mode ?? d.prefs.mode;
    const mine = prefFor(d.prefs, mode);
    const dose = o.dose ?? mine.doseG;
    // amounts come from the same engine as «وصفة مقترحة» (with the coffee) or from my own defaults (without)
    const share = o.iceShare ?? mine.iceShare;
    const s = c ? suggestFor(d, c.id, dose, g, { mode, strength: o.strength, ...(o.iceShare != null ? { iceShare: o.iceShare } : {}) }) : null;
    const base0 = s?.params ?? derive(blankLike(mine.doseG, mine.cupMl), { mode, doseG: dose, iceShare: share });
    const base = o.cupMl ? withCup(base0, o.cupMl) : base0;
    const eq = d.equipment.find(e => e.is_default);
    return requestTemplate({
      coffee: c ? { ...c } : undefined,
      doseG: base.doseG, brewWaterMl: base.brewWaterMl, iceG: base.iceG, mode, iceShare: mode === 'iced' && o.iceShare != null ? iceShareOf(base) : undefined, goal: o.goal, strength: o.strength, note: o.note,
      filter: eq?.filter, water: eq?.water,
      reference: s && s.basis !== 'general' ? { label: s.label, params: s.params } : undefined,
    });
  };
}
/** A plain one-pour recipe at the user's own amounts, only used to work out water/ice for a request without a coffee. */
const blankLike = (dose: number, water: number): RecipeParams => ({ schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: dose, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: 60, grindRpm: 80,
  pours: [{ volumeMl: Math.round(dose * 2.5), temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 35 }, { volumeMl: water - Math.round(dose * 2.5), temperatureC: 93, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 0 }] });

export { baseName };

/** Which day group an experiment falls in (the list is grouped so many brews of one recipe still read clearly). */
function dayGroup(iso: string): string {
  const t = new Date(iso), now = new Date(); const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dd = Math.round((day(now) - day(t)) / 86400000);
  return dd <= 0 ? 'اليوم' : dd === 1 ? 'أمس' : dd < 7 ? 'هذا الأسبوع' : dd < 31 ? 'هذا الشهر' : 'أقدم';
}
/** One real brew in «التجارب»: the bag, the coffee, what it was, and what each of you thought. */
function ExpCard({ b }: { b: Brew }) {
  const d = useStore();
  const f = brewFinal(d, b.id); const r = f?.recipe ?? d.recipes.find(x => x.id === b.recipe_id);
  if (!r) return null;
  const c = d.coffees.find(x => x.id === r.coffee_id), iced = (f?.params.mode ?? r.mode) === 'iced';
  const tastes = d.tastings.filter(t => t.brew_session_id === b.id), note = tastes.find(t => t.note?.trim())?.note?.trim();
  return <button type="button" className="gc xc2" onClick={() => go(`exp/${b.id}`)}>
    <span className="gc-m">{c && <BagFrame c={c} w={54} h={68} />}
      <span className="gc-x"><span className="gc-h"><b dir="auto">{c ? baseName(c.name) : r.title}</b><small>{relTime(b.confirmed_at ?? b.created_at)}</small></span>
        <span className="gc-s">{c && <bdi><RName t={labelOf(d, r, c)} /></bdi>}<em className={iced ? 'c' : 'h'}>{iced ? ICED_W : HOT_W}</em>{d.profileOf(b.created_by) && <small>حضّرها {d.profileOf(b.created_by)!.display_name}</small>}</span>
        {b.status === 'pending' ? <small className="gc-q">ما تأكدت بعد</small> : <Rates by={Object.fromEntries(tastes.map(t => [t.user_id, t]))} none="ما تقيّمت بعد" />}
        {note && <small className="gc-q" dir="auto">{note}</small>}</span></span>
  </button>;
}
/** who gave it how many stars (each of us apart, never averaged) */
function Rates({ by, none }: { by: Record<string, Tasting>; none: string }) {
  const d = useStore();
  const ps = ([d.me, ...d.others].filter(Boolean) as Profile[]).filter(p => by[p.id]);
  return ps.length ? <span className="gc-r">{ps.map(p => <span key={p.id}><Avatar p={p} /><Stars n={starsOf(by[p.id])} size={13} /></span>)}</span> : <small className="gc-q">{none}</small>;
}
const OCC_IC = { 'الصباح': <I.Sun size={13} />, 'المساء': <I.Moon size={12} />, 'الضيوف': <I.Users size={13} /> } as Record<Occasion, JSX.Element>;
function RecLine({ r, c }: { r: Recipe; c?: Coffee }) {
  const d = useStore();
  const iced = r.mode === 'iced', occ = occasionsOf(r.tags);
  return <span className="gc-s">{c ? <bdi className="gc-n"><RName t={labelOf(d, r, c)} /></bdi> : null}{r.mode ? <em className={iced ? 'c' : 'h'}>{iced ? ICED_W : HOT_W}</em> : <em className="lnk">رابط فقط</em>}
    {occ.map(o => <i key={o} className="gc-o" aria-label={o}>{OCC_IC[o]}{occ.length === 1 && o}</i>)}</span>;
}
/** «وصفاتنا»: one card per coffee. Mine on top, its other recipes folded under it, so thirty recipes read as a handful of coffees */
export function CoffeeGroup({ c, rs, plain }: { c?: Coffee; rs: Recipe[]; plain?: boolean }) {
  const d = useStore();
  const [open, setOpen] = useState(false);
  const [top, ...rest] = rs, shown = open || rest.length <= 1 || plain ? rest : [];
  return <div className={`gc${plain ? ' plain' : ''}`}>
    {!plain && <button type="button" className="gc-m" onClick={() => go(`recipe/${top.id}`)}>{c && <BagFrame c={c} w={62} h={78} />}
      <span className="gc-x"><span className="gc-h"><b dir="auto">{c ? baseName(c.name) : top.title}</b>{isPinned(d, d.uid, top.id) && <I.Pin size={15} aria-label="معتمدتك" />}</span>
        {c?.roaster?.trim() && <small><bdi>{c.roaster.trim()}</bdi></small>}
        <RecLine r={top} c={c} /><Rates by={ratingsByUser(d, top.id)} none="ما جربتوها بعد" /></span></button>}
    {(plain ? rs : shown).map(r => <button key={r.id} type="button" className="gc-l" onClick={() => go(`recipe/${r.id}`)}><RecLine r={r} c={c} /><Rates by={ratingsByUser(d, r.id)} none="ما جربتوها بعد" /></button>)}
    {!plain && rest.length > 1 && <button type="button" className="gc-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'إخفاء' : `${arCount(rest.length, RECIPES)} ${rest.length > 10 ? 'ثانية' : 'غيرها'}`}<I.Chevron size={14} /></button>}
  </div>;
}

type Taste = 'all' | 'orig' | 'both' | 'me' | 'partner' | 'fix' | 'untried';

export function RecipesScreen({ exp }: { exp?: boolean }) {
  const d = useStore();
  const [q, setQ] = usePageState('q', '');
  const [taste, setTaste] = usePageState<Taste>('taste', 'all');
  const [mode, setMode] = usePageState<'all' | 'hot' | 'iced'>('mode', 'all');
  const [archived, setArchived] = usePageState('arch', false);
  const [fm, setFm] = useState(false);
  const fmRef = useRef<HTMLSpanElement>(null);
  const [tab, setTab] = usePageState<'lib' | 'exp'>('tab', exp ? 'exp' : 'lib');   // «وصفاتنا» | «التجارب» (every brew from «حضّر» lands in التجارب first)
  const archivedCount = d.recipes.filter(r => r.archived_at).length;
  const oldCoffees = d.coffees.some(c => c.archived_at);
  const partnerName = d.partner?.display_name;
  const tasteOpts = ([...(d.recipes.some(x => !x.archived_at && isOriginal(x)) ? [['orig', 'الأصليات']] : []), ['me', 'تعجبني'], ...(d.others.length === 1 && d.partner ? [['both', 'تعجبنا الاثنين'], ['partner', `تعجب ${partnerName ?? 'شريكك'}`]] : []), ['fix', 'تحتاج تعديل'], ['untried', 'ما جربناها']] as [Taste, string][]);
  useEffect(() => {
    if (!fm) return;
    const away = (e: Event) => { if (fmRef.current && !fmRef.current.contains(e.target as Node)) setFm(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFm(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [fm]);

  // the time of day only orders the list (morning recipes first in the morning); nothing is hidden by it
  const nowOcc: Occasion = greetingAt(new Date(), cityOf(d.prefs.city)).word === 'صباح الخير' ? 'الصباح' : 'المساء';
  const [occ, setOcc] = usePageState<Occasion | null>('occ', null);
  const occs = OCCASIONS.filter(o => d.recipes.some(r => !r.archived_at && r.in_library !== false && occasionsOf(r.tags).includes(o)));
  const list = useMemo(() => {
    const ql = q.trim();
    const lastUsed = (r: Recipe) => brewsForRecipe(d, r.id)[0]?.created_at ?? '';
    const myScore = (r: Recipe) => { const t = d.uid ? ratingsByUser(d, r.id)[d.uid] : undefined; return (t ? starsOf(t) : 0) + (occasionsOf(r.tags).includes(nowOcc) ? 10 : 0); };
    return d.recipes.filter(r => archived ? !!r.archived_at : !r.archived_at && r.in_library !== false)
      .filter(r => {
        if (taste === 'all' || !d.uid) return true;
        if (taste === 'orig') return isOriginal(r);
        const s = sharedTaste(d, r.id, d.uid, d.partner?.id);
        return taste === 'both' ? s === 'both' : taste === 'me' ? (s === 'both' || s === 'me') : taste === 'partner' ? (s === 'both' || s === 'partner') : s === taste;
      })
      .filter(r => mode === 'all' || r.mode === mode)
      .filter(r => !occ || occasionsOf(r.tags).includes(occ))
      .filter(r => {
        if (!ql) return true;
        const c = d.coffees.find(x => x.id === r.coffee_id);
        return matches(ql, haystack([r.title, isOriginal(r) ? ORIGINAL_NAME : '', r.source_label, r.notes, r.tags, d.profileOf(r.created_by)?.display_name, c ? coffeeHaystack(c).words : []]));
      })
      // one natural order (no sort menu): what works for me first, then what we used lately, then the newest
      .sort((a, b) => (myScore(b) - myScore(a)) || lastUsed(b).localeCompare(lastUsed(a)) || b.created_at.localeCompare(a.created_at));
  }, [d, q, taste, mode, occ, nowOcc, archived, tab]);
  const filtered = taste !== 'all' || mode !== 'all' || !!occ || !!q;
  // one card per coffee, in the order of its first recipe; inside it, my order for that coffee
  const groups = useMemo(() => {
    const m = new Map<string, Recipe[]>(); for (const r of list) { const k = r.coffee_id ?? r.id; m.set(k, [...(m.get(k) ?? []), r]); }
    return [...m].map(([k, rs]) => { const o = d.uid && rs.length > 1 ? rankRecipesForCoffee(d, d.uid, k).map(x => x.recipe.id) : []; const at = (r: Recipe) => { const i = o.indexOf(r.id); return i < 0 ? 999 : i; };
      return { k, c: d.coffees.find(c => c.id === k), rs: [...rs].sort((a, b) => at(a) - at(b)) }; });
  }, [list, d]);
  // «التجارب»: every real brew (its own date, person, rating), newest first; many brews can share one recipe
  const [shown, setShown] = usePageState('n', 60);   // older cups come with a tap, so a long year of coffee opens as fast as the first week
  const log = useMemo(() => {
    if (tab !== 'exp') return [];
    const ql = q.trim();
    return d.brews.filter(b => b.status !== 'cancelled').map(b => ({ b, r: d.recipes.find(x => x.id === b.recipe_id) }))
      .filter(({ r }) => !!r && (!ql || matches(ql, haystack([r.title, d.coffees.find(c => c.id === r.coffee_id)?.name]))))
      .sort((a, z) => z.b.created_at.localeCompare(a.b.created_at));
  }, [tab, d.brews, d.recipes, d.coffees, q]);

  return (<>
    <div className="topbar">
      {/* a tab's own page has no arrow; the archive and «الكل» of the home page lead back to where they were opened */}
      {(archived || exp) && <button className="icon-btn" aria-label="رجوع" onClick={() => { if (archived) setArchived(false); else back('home'); }}><I.Back /></button>}
      <h1 className="grow">{archived ? 'الوصفات المؤرشفة' : 'قهوتنا'}</h1>
      <div className="row">
        {(archivedCount > 0 || archived) && <button className="icon-btn" aria-pressed={archived} aria-label={archived ? 'الوصفات الحالية' : 'المؤرشفة'} onClick={() => setArchived(a => !a)}><I.Archive /></button>}
        {!archived && <button className="btn soft sm hd-add" onClick={() => go('recipes/new')}><I.Plus size={18} />وصفة</button>}
      </div>
    </div>
    {!archived && <div className="rc-tabs"><Seg value={tab} onChange={setTab} label="وصفاتنا أو تجاربنا" options={[['lib', 'وصفاتنا'], ['exp', 'تجاربنا']]} /></div>}
    {d.recipes.length > 0 && <>
      <div className="search"><I.Search size={18} /><input className="input" type="search" placeholder="ابحث بالوصفة أو المحصول أو المحمصة" value={q} onChange={e => setQ(e.target.value)} /></div>
      {tab === 'lib' && <div className="chips filters fm-row" role="group" aria-label="الفلاتر">
        <button className="chip hot" aria-pressed={mode === 'hot'} onClick={() => setMode(mode === 'hot' ? 'all' : 'hot')}><I.Flame size={15} />{HOT_W}</button>
        <button className="chip iced" aria-pressed={mode === 'iced'} onClick={() => setMode(mode === 'iced' ? 'all' : 'iced')}><I.Snow size={15} />{ICED_W}</button>
        {occs.map(o => <button key={o} className="chip" aria-pressed={occ === o} onClick={() => setOcc(occ === o ? null : o)}>{OCC_IC[o]}{o}</button>)}
        <span className="sep" aria-hidden />
        <span className="fm-wrap" ref={fmRef}>
          <button type="button" className={`chip fbtn${taste !== 'all' ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={fm} onClick={() => setFm(v => !v)}>
            {taste === 'all' ? <><I.Tune size={16} />تصفية<I.Chevron size={14} className="fm-chev" /></>
              : <>{tasteOpts.find(o => o[0] === taste)?.[1]}<span className="fm-x" role="button" aria-label="إلغاء التصفية" onClick={e => { e.stopPropagation(); setTaste('all'); setFm(false); }}><I.Close size={14} /></span></>}
          </button>
          {fm && <div className="fmenu" role="menu" aria-label="تصفية الوصفات">
            {tasteOpts.map(([k, l]) => <button key={k} type="button" role="menuitemradio" aria-checked={taste === k} className="fm-it" onClick={() => { setTaste(taste === k ? 'all' : k); setFm(false); }}>
              {k === 'orig' ? <I.Seal size={18} /> : <span className="fm-dot" />}<span>{l}</span>{taste === k && <I.Check size={16} className="fm-ck" />}</button>)}
            {oldCoffees && <button type="button" role="menuitem" className="fm-it fm-ar" onClick={() => go('coffees?arch=1')}><span className="fm-dot" /><span>المحاصيل المؤرشفة</span></button>}
          </div>}
        </span>
      </div>}
      {tab === 'lib' && filtered && <div className="row between small muted" style={{ margin: '-2px 2px 8px' }}><span>{arCount(list.length, RECIPES)}</span>
        <button className="link-btn" style={{ minHeight: 0, padding: 0, fontSize: 13 }} onClick={() => { setQ(''); setTaste('all'); setMode('all'); setOcc(null); }}>مسح الفلاتر</button></div>}
    </>}
    {tab === 'exp' && !archived
      ? (log.length === 0
        ? <Empty icon={<I.Dripper size={28} />} title={q ? 'ما لقينا شي' : 'ما فيه تجارب بعد'} text={q ? undefined : 'كل تحضير يتسجّل هنا بتاريخه وتقييمه، واللي تعطيها 4 نجوم أو أكثر تنتقل لوصفاتنا.'} />
        : <div className="xl">{log.slice(0, shown).map(({ b }, k) => { const g = dayGroup(b.confirmed_at ?? b.created_at); const head = k === 0 || dayGroup(log[k - 1].b.confirmed_at ?? log[k - 1].b.created_at) !== g;
            return <div key={b.id}>{head && <h3 className="xl-h">{g}</h3>}<ExpCard b={b} /></div>;
          })}{log.length > shown && <button type="button" className="btn soft block" onClick={() => setShown(n => n + 60)}>عرض الأقدم</button>}</div>)
      : list.length === 0
      ? (d.recipes.length === 0
        ? <Empty icon={<I.Book size={28} />} title="مكتبة الوصفات فاضية" text="الصق وصفة من مساعدك، أو رابط xBloom، أو اكتبها بنفسك."><button className="btn primary" onClick={() => go('recipes/new')}><I.Plus size={18} />أضف أول وصفة</button>{oldCoffees && <button className="link-btn" onClick={() => go('coffees?arch=1')}>المحاصيل المؤرشفة</button>}</Empty>
        : archived ? <Empty icon={<I.Archive size={28} />} title="ما فيه وصفات مؤرشفة" />
        : <Empty icon={<I.Search size={28} />} title="ما لقينا شي" text="جرّب تغيير الفلاتر." />)
      : groups.map(g => <CoffeeGroup key={g.k} c={g.c} rs={g.rs} />)}
  </>);
}

// ───────────────────────── add recipe ─────────────────────────
// ───────────────────────── one experiment (a real brew) ─────────────────────────
/** What one brew was really made with, its ratings and notes — laid out like the recipe page. «أعدها» brews it again
 *  through «حضّر» (a new, separate brew); saving keeps these final settings, never the recipe's current ones. */
/** the name a kept cup gets when nobody typed one, the same wherever it is saved from: its own name, else what it earned in its rating */
function keptName(d: Pick<Data, 'recipes' | 'versions' | 'coffees'> & { uid: string | null }, r: Recipe, p: RecipeParams | undefined, ts: Tasting[]): string {
  const cn = d.coffees.find(c => c.id === r.coffee_id)?.name;
  if (!isAutoTitle(r.title, cn)) return ownTitle(r.title, cn);
  const t = ts.find(x => x.user_id === d.uid) ?? ts[0];
  if (!t || !p || starsOf(t) < LIKED) return 'تجربة محفوظة';
  const sib = d.recipes.filter(x => x.id !== r.id && x.coffee_id === r.coffee_id && x.mode === r.mode && !x.archived_at && x.in_library !== false);
  return earnedName(t.descriptors, starsOf(t), p, sib.map(x => ({ title: x.title, params: d.versions.find(v => v.id === x.current_version_id)?.params })));
}

export function ExperimentDetail({ id }: { id: string }) {
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const [keepName, setKeepName] = useState<string | null>(null);
  const [rate, setRate] = useState<Brew | null>(null);
  const [menu, setMenu] = useState(false), [ask, askSheet] = useAsk();
  const b = d.brews.find(x => x.id === id);
  const f = b ? brewFinal(d, b.id) : null;
  if (!b || !f) return <Gone title="ما لقينا التجربة" to="recipes?tab=exp" />;
  const r = f.recipe, P = f.params;
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const tastes = d.tastings.filter(t => t.brew_session_id === b.id);
  const plainName = keptName(d, r, P, tastes);
  const inLib = d.recipes.find(x => !x.archived_at && x.in_library !== false && x.coffee_id === r.coffee_id && (() => { const xv = d.versions.find(y => y.id === x.current_version_id); return !!xv && sameParams(xv.params, P); })());
  /** only the person who made the experiment can delete it; it is a soft cancel (the row stays, hidden everywhere), and its rating goes with it */
  const canDelBrew = b.created_by === d.uid && b.status !== 'cancelled';
  const delBrew = () => run(async () => {
    const { error } = b.status === 'pending' ? await supabase.rpc('cancel_brew', { p_session_id: b.id }) : await supabase.rpc('reverse_brew', { p_session_id: b.id, p_note: 'حذف التجربة' });
    if (error) throw error;
    await d.reload(['brews', 'tastings']); back('recipes');
  }, 'انحذفت التجربة');
  const keep = () => run(async () => {
    const title = keepName?.trim() || plainName;
    if (f.asRecipe && r.in_library === false) { const { error } = await supabase.from('recipes').update({ in_library: true, title }).eq('id', r.id); if (error) throw error; }
    else {
      const { error } = await supabase.rpc('create_recipe', { p: { household_id: r.household_id, title, coffee_id: r.coffee_id, tags: [], source_type: 'fork', parent_recipe_id: r.id, source_label: 'من تجربة', params: canonical(P), mode: P.mode,
        equipment_snapshot: d.equipment.find(e => e.is_default) ?? null, in_library: true, change_summary: 'محفوظة من تجربة بإعداداتها النهائية' } });
      if (error) { const twin = duplicateId(error); if (!twin) throw error; const { error: e2 } = await supabase.from('recipes').update({ in_library: true, title }).eq('id', twin); if (e2) throw e2; }
    }
    await d.reload(['recipes', 'versions']); setKeepName(null); toast(`حفظناها في وصفاتنا باسم «${title}»`);
  });
  return (<>
    {/* what can be edited here is my own opinion of the cup */}
    <ItemBar onBack={() => back('recipes')} onEdit={b.status === 'brewed' ? () => setRate(b) : undefined} editLabel={tastes.some(t => t.user_id === d.uid) ? 'تعديل تقييمي' : 'تقييم التجربة'} onMore={canDelBrew ? () => setMenu(true) : undefined} />
    {/* header: the same as the recipe page — flag, the coffee small (opens it), the recipe's own name big */}
    <div className="rhead">
      {(() => { const big = coffee ? labelOf(d, r, coffee) : r.title, cn = coffee ? baseName(coffee.name) : '', oo = coffee ? originOf(coffee) : null;
        return <div className="ph mh rk-hd rd-hd"><div className="ph-t">
          {oo && <span className="ph-flag"><Flag code={oo.code} size={48} /></span>}
          <div className="ph-n grow">{coffee ? <button type="button" className="rd-cof" onClick={() => go(`coffee/${coffee.id}`)}>{cn}{coffee.roaster ? ` · ${coffee.roaster}` : ''}<I.Chevron size={13} /></button> : <small>بدون محصول</small>}
            <h2 dir="auto"><RName t={big} /></h2></div></div></div>; })()}
      <div className="xd-when">حضّرها {d.profileOf(b.created_by)?.display_name ?? '—'} · {relTime(b.confirmed_at ?? b.created_at)}{b.status === 'pending' ? ' · ما تأكدت بعد' : ''}</div>
    </div>
    <div className="card stack">
      <div className="rd-sum"><span className={`mode-tag ${P.mode}`}>{P.mode === 'iced' ? <I.Snow size={14} /> : <I.Flame size={14} />}{P.mode === 'iced' ? ICED_W : HOT_W}</span>
        <span><bdi dir="ltr"><b className="num">{P.doseG}</b> g</bdi> بن · <bdi dir="ltr"><b className="num">{P.brewWaterMl}</b> ml</bdi>{P.mode === 'iced' ? <> + <bdi dir="ltr"><b className="num">{P.iceG}</b> g</bdi> ثلج</> : null} · طحنة <b className="num">{P.grindSize}</b></span></div>
      {f.partial && <small className="bp-note">تجربة قديمة ما سجّلت كل إعداداتها: الكميات والطحنة مسجّلة، والصبات من الوصفة وقتها.</small>}
      {inLib ? <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => go(`recipe/${inLib.id}`)}><I.Book size={16} />من وصفتنا <RName t={labelOf(d, inLib, coffee)} /></button>
        : <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="link-btn" disabled={busy} onClick={() => setKeepName('')}><I.Plus size={16} />احفظها في وصفاتنا</button>
          {r.in_library !== false && <button className="link-btn muted-link" onClick={() => go(`recipe/${r.id}`)}>معدّلة من <RName t={labelOf(d, r, coffee)} /></button>}</div>}
    </div>
    <div className="card people xp">
      {([d.me, ...d.others].filter(Boolean) as Profile[]).map(pp => { const t = tastes.find(x => x.user_id === pp.id); return (
        <div key={pp.id} className="person">
          <Avatar p={pp} lg />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}><b>{pp.display_name}</b>
              {t ? <Stars n={starsOf(t)} size={15} /> : <span className="verdict none">ما قيّم بعد</span>}
              <span className="grow" />{pp.id === d.uid && !t && b.status !== 'cancelled' && <button className="btn soft sm" onClick={() => setRate(b)}>قيّمها</button>}</div>
            {t && t.descriptors.length > 0 && <div className="small muted" style={{ marginTop: 4 }}>{t.descriptors.join(' · ')}</div>}
            {t?.note && <blockquote className="xq" dir="auto">{t.note}</blockquote>}
          </div>
        </div>); })}
    </div>
    <details className="card more">
      <summary><I.Chevron size={18} />التفاصيل<span className="grow" /><span className="small muted" style={{ fontWeight: 400 }}>{arCount(P.pours.length, POURS)} · تقريبًا <span className="num">{Math.max(1, Math.round(compute(P).estTimeS / 60))}</span> د</span></summary>
      <dl className="kv"><dt>الطحنة</dt><dd className="num">{P.grindSize}</dd><dt>سرعة المطحنة</dt><dd><span className="num">{P.grindRpm}</span> دورة/د</dd></dl>
      <div className="table-wrap fade-x"><table className="pours" style={{ marginTop: 8 }}><thead><tr><th>#</th><th>ml</th><th>°م</th><th>ml/s</th><th>النمط</th><th>انتظار</th></tr></thead>
        <tbody>{P.pours.map((x, i) => <tr key={i}><td>{i === 0 && P.pours.length > 1 ? 'ترطيب البن' : i + 1}</td><td className="num">{x.volumeMl}</td><td className="num">{x.temperatureC}</td><td className="num">{x.flowMlS}</td><td>{PATTERN_AR[x.pattern] ?? x.pattern}</td><td className="num">{x.pauseAfterS} ث</td></tr>)}</tbody></table></div>
    </details>
    <div className="sticky-cta"><button className="btn primary block big" onClick={() => go(`brew?rebrew=${b.id}&go=1`)}><I.Undo size={22} />عيدها</button></div>
    <div style={{ height: 88 }} aria-hidden />
    <MenuSheet open={menu} onClose={() => setMenu(false)} items={[{ icon: <I.Trash />, label: 'حذف التجربة', danger: true, disabled: busy, onClick: async () => { if (await ask({ title: 'حذف التجربة؟', text: 'تنحذف هي وتقييمها.', yes: 'احذفها' })) void delBrew(); } }]} />
    {askSheet}
    <Sheet open={keepName !== null} onClose={() => setKeepName(null)} title="احفظها في وصفاتنا"
      footer={<button className="btn primary block" disabled={busy} onClick={() => void keep()}>حفظ</button>}>
      <Field label="اسم الوصفة"><input className="input" dir="auto" autoFocus maxLength={120} placeholder="اكتب اسم الوصفة" value={keepName ?? ''} onChange={e => setKeepName(e.target.value)} /></Field>
      <small className="muted">نحفظها مثل ما حضّرتها. وإذا ما كتبت اسم، نسميها «{plainName}».</small>
    </Sheet>
    {rate && <TastingSheet brew={rate} onClose={() => setRate(null)} />}
  </>);
}

// ───────────────────────── recipe detail ─────────────────────────
export function RecipeDetail({ id, improve }: { id: string; improve?: boolean }) {
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const r = d.recipes.find(x => x.id === id);
  const v = useVersion(r);
  const [editing, setEditingRaw] = useState<RecipeParams | null>(null);
  const [editRev, setEditRev] = useState(0); // revision the editor was opened on (A04)
  const [improveDone, setImproveDone] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ask, askSheet] = useAsk();
  // everything editable about a recipe lives in one sheet: name, amounts and pours, where it came from, tags
  const [editOpen, setEditOpen] = useState(false), [moreOpen, setMoreOpen] = useState(false);
  const [name, setName] = useState(''), [tagEdit, setTagEdit] = useState<string[]>([]);
  const [keepName, setKeepName] = useState<string | null>(null);   // saving an experiment to the library
  const cupsOf = (rid: string) => Object.values(ratingsByUser(d, rid)).filter(Boolean) as Tasting[];
  const keepInLibrary = () => run(async () => {
    // the same recipe already in the library? open it instead of adding a copy
    const mine = v ? JSON.stringify(canonical(v.params)) : '';
    const twin = d.recipes.find(x => x.id !== r!.id && x.coffee_id === r!.coffee_id && !x.archived_at && x.in_library !== false && mine && (() => { const xv = d.versions.find(y => y.id === x.current_version_id); return !!xv && JSON.stringify(canonical(xv.params)) === mine; })());
    if (twin) { setKeepName(null); toast(`موجودة في وصفاتنا باسم «${twin.title}»`); go(`recipe/${twin.id}`); return; }
    const title = keepName?.trim() || keptName(d, r!, v?.params, cupsOf(r!.id));
    const { error } = await supabase.from('recipes').update({ in_library: true, title }).eq('id', r!.id); if (error) throw error;
    await d.reload(['recipes']); setKeepName(null); toast(`حفظناها في وصفاتنا باسم «${title}»`);
  });
  const [viewVersion, setViewVersion] = useState<Version | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [rateBrew, setRateBrew] = useState<Brew | null>(null);
  const [srcPick, setSrcPick] = useState<SrcKey | null>(null);
  const [origPick, setOrigPick] = useState(false);
  if (!r) return <Gone title="ما لقينا الوصفة" to="recipes" />;
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const parent = r.parent_recipe_id ? d.recipes.find(x => x.id === r.parent_recipe_id) : undefined;
  const versions = d.versions.filter(x => x.recipe_id === r.id).sort((a, b) => b.version_no - a.version_no);
  const by = ratingsByUser(d, r.id);
  const myLast = d.uid ? by[d.uid] : undefined;
  const orig = isOriginal(r);
  const src = sourceOf(r, id => d.recipes.find(x => x.id === id));
  const setEditing = (p: RecipeParams | null, more = false) => {
    setEditRev(r.revision); setEditingRaw(p); setName(orig ? '' : r.title); setTagEdit(shownTags(r.tags)); setSrcPick(src.derived ? null : src.key); setOrigPick(orig); setMoreOpen(more); setEditOpen(true);
  };
  if (improve && !improveDone && v && myLast) { setImproveDone(true); const fb = feedbackTweak(myLast.descriptors); if (fb) setEditing(applyTweak(v.params, fb.tweak)); }
  const notMine = !!d.uid && r.created_by !== d.uid;
  const P = v?.params;   // the recipe as saved; brewing (amounts, hot/iced, tuning) happens on «حضّر»
  const myCopyTitle = orig ? `نسخة ${d.me?.display_name ?? 'ثانية'}` : `${r.title.replace(/ — نسخة .+$/, '')} — نسخة ${d.me?.display_name ?? 'ثانية'}`.slice(0, 120);
  const fav = isPinned(d, d.uid, r.id);
  const brews = brewsForRecipe(d, r.id);
  const xconn = activeConnection(d, d.uid);
  const xmap = mappingFor(d, v?.id, xconn?.id);
  const canDelete = r.created_by === d.uid || d.isOwner;
  const deleteWarning = () => {
    const ids = new Set(d.brews.filter(b => b.recipe_id === r.id).map(b => b.id));
    const ts = d.tastings.filter(t => ids.has(t.brew_session_id));
    const others = [...new Set(ts.filter(t => t.user_id !== d.uid).map(t => d.profileOf(t.user_id)?.display_name).filter(Boolean))];
    const lines = ['إذا انحذفت ما ترجع.'];
    if (ids.size) lines.push(`وتنحذف معها ${arCount(ids.size, TRIALS)}${ts.length ? ` و${arCount(ts.length, RATINGS)}` : ''}${others.length ? ` (منها تقييمات ${others.join('، ')})` : ''}.`);
    if (xmap) lines.push('نسختها في تطبيق xBloom تبقى، احذفها من هناك إذا تبي.');
    return lines.join('\n');
  };
  const importSettings = async () => {
    setImportBusy(true);
    try {
      const res = await xb<ImportResult>({ action: 'import', url: r!.source_url });
      const said = res.warnings.map(WARN_AR).filter(Boolean); if (said.length) toast(said.join(' '), 'info');
      setEditing({ ...blankRecipe(d.prefs), ...importParams(res) });
    } catch (e) { toast(xbMessage(e), 'err'); } finally { setImportBusy(false); }
  };

  /** Tried it before (e.g. from an xBloom link)? The cup is recorded together with its rating, never before it. */
  const ratePast = () => {
    if (!v || !d.uid) return;
    const now = new Date().toISOString();
    setRateBrew({ id: crypto.randomUUID(), household_id: r.household_id, recipe_id: r.id, recipe_version_id: v.id, lot_id: null, dose_g: v.params.doseG, status: 'brewed', confirmed_at: now, confirmed_by: d.uid, created_by: d.uid, created_at: now,
      equipment_snapshot: { ...(d.equipment.find(e => e.is_default) ?? {}), brewed: { mode: v.params.mode, doseG: v.params.doseG, brewWaterMl: v.params.brewWaterMl, iceG: v.params.iceG, grindSize: v.params.grindSize, derived: false } } } as Brew);
  };
  const recordPast = async () => {
    const b = rateBrew!;
    const { error } = await supabase.from('brew_sessions').insert({ id: b.id, household_id: b.household_id, recipe_id: b.recipe_id, recipe_version_id: b.recipe_version_id, dose_g: b.dose_g, equipment_snapshot: b.equipment_snapshot });
    if (error && error.code !== '23505') throw error;
    const { error: ce } = await supabase.rpc('confirm_brew', { p_session_id: b.id, p_allow_shortfall: true }); if (ce) throw ce;
    await d.reload(['brews']);
  };
  /** «معتمدتي»: one per coffee, hot and iced apart. Pinning one lets go of the other */
  const togglePin = () => run(async () => {
    const same = d.recipes.filter(x => x.coffee_id === r.coffee_id && x.mode === r.mode && isPinned(d, d.uid, x.id)).map(x => x.id);
    if (same.length) { const { error } = await supabase.from('favorites').delete().eq('user_id', d.uid!).in('recipe_id', same); if (error) throw error; }
    if (!fav) { const { error } = await supabase.from('favorites').insert({ user_id: d.uid, recipe_id: r.id, household_id: r.household_id }); if (error) throw error; }
    await d.reload(['favorites']);
  }, fav ? 'رجعت المعتمدة لأعلى تقييم' : 'صارت معتمدتك لهالقهوة');
  // only what really changed is written; the amounts make a new version, the rest is the recipe's own card
  const settingsChanged = !!editing && (!v || !sameParams(v.params, editing));
  const metaPatch = () => {
    const tags = [...tagEdit.slice(0, 8), ...r.tags.filter(t => t.startsWith('·') && t !== ORIGINAL_TAG), ...(origPick ? [ORIGINAL_TAG] : [])], t = origPick ? ORIGINAL_NAME : name.trim().slice(0, 120);
    return { ...(t && t !== r.title ? { title: t } : {}), ...(srcPick && (src.derived || srcPick !== src.key) ? { source_label: SRC_LABEL[srcPick] } : {}), ...(tags.join('|') !== r.tags.join('|') && [...tags].sort().join('|') !== [...r.tags].sort().join('|') ? { tags } : {}) };
  };
  const editError = (e: unknown) => /conflict/.test((e as Error).message) ? `${d.partner?.display_name ?? 'شريكك'} عدّل الوصفة قبلك. راجع الجديد واحفظ مرة ثانية.` : arError(e);
  const saveHere = () => run(async () => {
    const patch = metaPatch(), withSettings = settingsChanged && !!editing;
    if (withSettings) {
      const summary = v ? diffSummary(v.params, editing) : (r.source_url && isXbloomShare(r.source_url) ? 'استيراد الإعدادات من xBloom' : 'إضافة الإعدادات');
      const { error } = await supabase.rpc('add_recipe_version', { p_recipe_id: r.id, p_params: canonical(editing), p_change_summary: summary, p_expected_revision: editRev });
      if (error) throw error;
    }
    if (Object.keys(patch).length) {
      const q = supabase.from('recipes').update(patch).eq('id', r.id);
      const { data, error } = await (withSettings ? q : q.eq('revision', editRev)).select('id');
      if (error) throw error; if (!data?.length) { await d.reload(['recipes']); throw new Error('conflict'); }
    }
    setEditOpen(false); await d.reload(['recipes', 'versions']);
  }, 'انحفظ', editError);
  const fork = (p: RecipeParams, t: string, tags = r.tags) => run(async () => {
    const { data, error } = await supabase.rpc('create_recipe', { p: { household_id: r.household_id, title: t, coffee_id: r.coffee_id, tags: tags.filter(x => x !== ORIGINAL_TAG), source_type: 'fork', parent_recipe_id: r.id, params: canonical(p), mode: p.mode, allow_duplicate: true,
      change_summary: v ? diffSummary(v.params, p) : null, equipment_snapshot: v?.equipment_snapshot ?? null } });
    if (error) throw error;
    setEditOpen(false);
    await d.reload(['recipes', 'versions']); go(`recipe/${data}`);
  }, 'سوّينا نسخة جديدة');
  /** an untried change of the original is called by what it changes, until a cup earns it a name */
  const copyName = orig && editing && v ? differs(editing, v.params)[0]?.[1] ?? 'المعدّلة' : myCopyTitle;
  /** a copy takes the name typed in the sheet, or a sensible one when it was not touched; the recipe itself stays exactly as it was */
  const saveCopy = () => { if (editing) void fork(editing, name.trim() && name.trim() !== r.title ? name.trim().slice(0, 120) : copyName, [...tagEdit, ...r.tags.filter(x => x.startsWith('·'))]); };
  const share = async () => {
    const text = v ? `${recipeToText(v.params, r.title)}${r.source_url ? `\nالمصدر: ${r.source_url}` : ''}` : r.title;
    const res = await shareOrCopy({ title: r.title, text, url: r.kind === 'link_only' ? r.source_url ?? undefined : undefined });
    if (res === 'copied') toast('نسخناها');
  };
  return (<>
    <ItemBar onBack={() => back('recipes')} onEdit={() => setEditing(v?.params ?? null)} editLabel="تعديل الوصفة" onMore={() => setMenuOpen(true)}>
      {r.coffee_id && v && r.in_library !== false && <button className="icon-btn" aria-label={fav ? 'شيلها من المعتمدة' : 'خلّها معتمدتي'} aria-pressed={fav} onClick={() => void togglePin()} style={{ color: fav ? 'var(--gold)' : undefined }}><I.Pin filled={fav} /></button>}</ItemBar>

    {r.in_library === false && !r.archived_at && <div className="banner info small" style={{ marginBottom: 10 }}><I.Info size={18} /><span className="grow">هذي تجربة، ما حفظتها في «وصفاتنا».</span>
      <button className="btn sm primary" onClick={() => setKeepName('')}>احفظها في وصفاتنا</button></div>}
    <Sheet open={keepName !== null} onClose={() => setKeepName(null)} title="احفظها في وصفاتنا"
      footer={<button className="btn primary block" disabled={busy} onClick={() => void keepInLibrary()}>حفظ</button>}>
      <Field label="اسم الوصفة"><input className="input" dir="auto" autoFocus maxLength={120} placeholder="اكتب اسم الوصفة" value={keepName ?? ''} onChange={e => setKeepName(e.target.value)} /></Field>
      <small className="muted">إذا ما كتبت اسم، نسميها «{keptName(d, r, v?.params, cupsOf(r.id))}».</small>
    </Sheet>
    {/* header: as on «حضّر» — flag, the coffee small (opens it), the recipe's own name big */}
    <div className="rhead">
      {(() => { const cn = coffee ? baseName(coffee.name) : '', oo = coffee ? originOf(coffee) : null;
        return <div className="ph mh rk-hd rd-hd"><div className="ph-t">
          {oo && <span className="ph-flag"><Flag code={oo.code} size={48} /></span>}
          <div className="ph-n grow">{coffee ? <button type="button" className="rd-cof" onClick={() => go(`coffee/${coffee.id}`)}>{cn}{coffee.roaster ? ` · ${coffee.roaster}` : ''}<I.Chevron size={13} /></button> : <small>بدون محصول</small>}
            <h2 dir="auto"><RName t={coffee ? labelOf(d, r, coffee) : r.title} /></h2></div></div></div>; })()}
      <button type="button" className="rsrc" onClick={() => setEditing(v?.params ?? null, true)}>
        <span className="k">المصدر</span><b>{src.key === 'self' ? 'بنفسي' : sourceWord(src).replace(/^من /, '')}</b>
        {r.source_url && <a href={r.source_url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>الرابط</a>}<I.Chevron size={15} className="go" /></button>
    </div>

    <div className="card stack">
      {v && P && <div className="rd-sum"><span className={`mode-tag ${P.mode}`}>{P.mode === 'iced' ? <I.Snow size={14} /> : <I.Flame size={14} />}{P.mode === 'iced' ? ICED_W : HOT_W}</span>
        <span><bdi dir="ltr"><b className="num">{P.doseG}</b> g</bdi> بن · <bdi dir="ltr"><b className="num">{P.brewWaterMl}</b> ml</bdi>{P.mode === 'iced' ? <> + <bdi dir="ltr"><b className="num">{P.iceG}</b> g</bdi> ثلج</> : null} · طحنة <b className="num">{P.grindSize}</b></span></div>}
      {!v && <>
        {r.kind === 'link_only' && <div className="banner info small"><I.LinkI size={16} /><span>رابط فقط — الإعدادات ما انقرأت بعد.</span></div>}
        {r.source_url && isXbloomShare(r.source_url) && <button className="btn primary block" disabled={importBusy} onClick={importSettings}>{importBusy ? <span className="spinner" /> : <><I.Clipboard size={18} />استيراد الإعدادات من xBloom</>}</button>}
        {r.source_url && <a className="btn ghost block" href={r.source_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={16} />فتح الرابط</a>}
        <button className={`btn block ${r.source_url && isXbloomShare(r.source_url) ? '' : 'primary'}`} onClick={() => setEditing(blankRecipe(d.prefs))}><I.Pencil size={18} />أضف الإعدادات يدويًا</button></>}
    </div>

    {/* the two of us and this recipe: each name once */}
    <div className="card people">
      {([d.me, ...d.others].filter(Boolean) as Profile[]).map(pp => { const t = by[pp.id]; return (
        <div key={pp.id} className="person">
          <Avatar p={pp} lg />
          <div className="grow">
            <div className="row" style={{ gap: 8 }}><b>{pp.id === d.uid ? 'أنت' : pp.display_name}</b>
              {t ? <Stars n={starsOf(t)} size={15} /> : <span className="verdict none">{pp.id === d.uid ? 'ما جرّبتها' : 'ما جرّبها بعد'}</span>}</div>
            {t && (t.descriptors.length > 0 || t.note) && <div className="small muted">{[t.descriptors.join('، '), t.note].filter(Boolean).join(' · ')}</div>}
          </div>
          {pp.id === d.uid && v && !t && <button className="btn sm" disabled={busy} onClick={ratePast}>جرّبتها؟ قيّمها</button>}
        </div>); })}
      {v && myLast && (() => {
        const fb = feedbackTweak(myLast.descriptors);
        return fb ? <button className="improve" onClick={() => setEditing(applyTweak(v.params, fb.tweak))}><I.Tune size={16} /><span className="grow">حسّنها على تقييمك ({fb.notes[0].replace(/^قلت إنها /, '').replace(': ', '، ')})</span><I.Chevron size={15} /></button> : null;
      })()}
      <div className="small muted people-foot">{r.created_by === d.uid ? 'أضفتها أنت' : `أضافها ${d.profileOf(r.created_by)?.display_name ?? '—'}`}{brews.length > 0 ? ` · انحضّرت ${arCount(brews.length, { one: 'مرة وحدة', two: 'مرتين', few: 'مرات', many: 'مرة' })}، آخرها ${relTime(brews[0].created_at)}` : ''}</div>
    </div>

    {/* everything technical, closed by default */}
    {v && P && <details className="card more">
      <summary><I.Chevron size={18} />التفاصيل<span className="grow" /><span className="small muted" style={{ fontWeight: 400 }}>{arCount(P.pours.length, POURS)} · تقريبًا <span className="num">{Math.max(1, Math.round(compute(P).estTimeS / 60))}</span> د</span></summary>
      <dl className="kv"><dt>الطحنة</dt><dd className="num">{P.grindSize}</dd><dt>سرعة المطحنة</dt><dd><span className="num">{P.grindRpm}</span> دورة/د</dd>
        <dt>الإصدار</dt><dd>{v.version_no}{xmap ? ` · ${xmap.verified ? 'في xBloom' : 'في xBloom، راجعها هناك'}` : ''}</dd>
        {parent && <><dt>مطوّرة من</dt><dd><button type="button" className="link-btn" onClick={() => go(`recipe/${parent.id}`)}>{parent.title}</button></dd></>}</dl>
      <div className="table-wrap fade-x"><table className="pours" style={{ marginTop: 8 }}><thead><tr><th>#</th><th>ml</th><th>°م</th><th>ml/s</th><th>النمط</th><th>انتظار</th></tr></thead>
        <tbody>{P.pours.map((x, i) => <tr key={i}><td>{i === 0 && P.pours.length > 1 ? 'ترطيب البن' : i + 1}</td><td className="num">{x.volumeMl}</td><td className="num">{x.temperatureC}</td><td className="num">{x.flowMlS}</td><td>{PATTERN_AR[x.pattern]}{x.vibrateBefore || x.vibrateAfter ? <span className="muted"> · اهتزاز{x.vibrateBefore && !x.vibrateAfter ? ' قبل' : !x.vibrateBefore ? ' بعد' : ''}</span> : null}</td><td><span className="num">{x.pauseAfterS}</span> ث</td></tr>)}</tbody></table></div>
      {v.explanation && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{v.explanation}</p>}
      {versions.length > 1 && <div style={{ marginTop: 8 }}><div className="small muted" style={{ marginBottom: 4 }}>الإصدارات</div>{versions.map(x => (
        <button key={x.id} className="list-item" style={{ boxShadow: 'none', marginBottom: 0, borderRadius: 0, padding: '10px 2px', borderBottom: 'var(--line)' }} onClick={() => setViewVersion(x)}>
          <span className="tag">{x.version_no}</span>
          <span className="grow small">{x.change_summary || 'الإصدار الأول'}<br /><span className="who"><Avatar p={d.profileOf(x.created_by)} />{relTime(x.created_at)}</span></span>
          {x.id === r.current_version_id && <span className="tag ok">الحالي</span>}
        </button>))}</div>}
    </details>}

    {v && P && <div className="sticky-cta"><button className="btn primary block big" onClick={() => go(`brew?recipe=${r.id}`)}><I.Dripper size={22} />حضّر</button></div>}
    {v && <div style={{ height: 88 }} aria-hidden />}

    {rateBrew && <TastingSheet brew={rateBrew} first={recordPast} params={v?.params} onClose={() => setRateBrew(null)} />}
    <Sheet open={editOpen} dirty={editOpen && (settingsChanged || (!!name.trim() && name.trim() !== r.title && !orig) || Object.keys(metaPatch()).length > 0)} onClose={() => setEditOpen(false)} title="تعديل الوصفة"
      footer={(() => {
        const bad = busy || (!origPick && !orig && !name.trim()) || (orig && !origPick && !settingsChanged && !name.trim()) || (!!editing && hasErrors(validate(editing))), copyFirst = settingsChanged && !!v && (origPick || notMine);
        return <div className="stack">
          {v && editing && settingsChanged && <div className="small"><b>ما تغيّر:</b> {diffSummary(v.params, editing)}</div>}
          {copyFirst ? <>
            <button className="btn primary block big" disabled={bad} onClick={saveCopy}><I.Check size={20} />{origPick ? 'احفظها كنسخة' : 'احفظها كنسخة باسمي'}</button>
            {!origPick && <button className="link-btn" style={{ alignSelf: 'center' }} disabled={bad} onClick={() => void saveHere()}>عدّلها لنا الاثنين بدل النسخة</button>}
          </> : <>
            <button className="btn primary block big" disabled={bad || (!settingsChanged && !Object.keys(metaPatch()).length)} onClick={() => void saveHere()}>{busy ? <span className="spinner" /> : <><I.Check size={20} />حفظ الوصفة</>}</button>
            {settingsChanged && !!v && <button className="link-btn" style={{ alignSelf: 'center' }} disabled={bad} onClick={saveCopy}>احفظها كنسخة منفصلة</button>}</>}
        </div>; })()}>
      <div className="stack">
        {origPick && !settingsChanged ? <div className="nm-o"><RName t={ORIGINAL_NAME} /></div>
          : <Field label={origPick ? 'اسم النسخة' : 'اسم الوصفة *'}><input dir="auto" maxLength={120} value={name} placeholder={origPick ? copyName : undefined} onChange={e => setName(e.target.value)} /></Field>}
        {r.coffee_id && <label className="src-orig"><span><b>الوصفة الأصلية لهالمحصول</b><small>من المحمصة نفسها. التعديل عليها ينسخها والأصلية تبقى كما هي</small></span>
          <input type="checkbox" className="switch" checked={origPick} onChange={e => setOrigPick(e.target.checked)} /></label>}
        {editing ? <RecipeEditor value={editing} onChange={setEditingRaw} /> : <button type="button" className="btn block" onClick={() => setEditingRaw(blankRecipe(d.prefs))}><I.Plus size={18} />أضف الإعدادات</button>}
        <details className="more" open={moreOpen} onToggle={e => setMoreOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary><I.Chevron size={18} />المصدر والوسوم</summary>
          <div className="stack" style={{ marginTop: 6 }}>
            <div className="src-opts">{SRC_KEYS.map(k => <button key={k} type="button" aria-pressed={srcPick === k} onClick={() => setSrcPick(k)}>{SRC_LABEL[k]}</button>)}</div>
            <TagPicker value={tagEdit} onChange={setTagEdit} />
          </div>
        </details>
      </div>
    </Sheet>

    <MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} note={canDelete ? undefined : 'الحذف لصاحب الوصفة أو منشئ المجموعة.'} items={[
      !!v && { icon: <I.Branch />, label: 'نسخة باسمي', disabled: busy, onClick: () => void fork(v.params, myCopyTitle) },
      !!v && { icon: <I.Copy />, label: 'نسخها لمساعد ذكي', onClick: async () => { await copyText(recipeToJson(v.params, r.title)); toast('نسخناها. الصقها لمساعدك لو تبي يعدّل عليها'); } },
      { icon: <I.Share />, label: 'مشاركة', onClick: () => void share() },
      ...(v ? d.households.filter(h => h.id !== d.household?.id).map(h => ({ icon: <I.Users />, label: `انسخها لـ«${h.name}»`, disabled: busy, onClick: () => void run(async () => { await copyRecipeTo(r.id, d.coffees.find(x => x.id === r.coffee_id), h.id); }, `انسخت لـ«${h.name}»`) })) : []),
      r.archived_at ? { icon: <I.Undo />, label: 'استعادة الوصفة', onClick: () => void run(async () => { const { error } = await supabase.from('recipes').update({ archived_at: null }).eq('id', r.id); if (error) throw error; await d.reload(['recipes']); }, 'رجعت الوصفة') }
        : { icon: <I.Archive />, label: 'أرشفة الوصفة', danger: true, onClick: async () => { if (!(await ask({ title: 'أرشفة الوصفة؟', text: 'تختفي من وصفاتنا، وتبقى تقييماتها محفوظة. تقدر ترجعها من المؤرشفة.', yes: 'أرشفها' }))) return;
          void run(async () => { const { error } = await supabase.from('recipes').update({ archived_at: new Date().toISOString() }).eq('id', r.id); if (error) throw error; await d.reload(['recipes']); back('recipes'); }, 'انتقلت للمؤرشفة'); } },
      canDelete && { icon: <I.Trash />, label: 'حذف الوصفة نهائيًا', danger: true, disabled: busy, onClick: async () => { if (!(await ask({ title: 'حذف الوصفة نهائيًا؟', text: deleteWarning(), yes: 'احذفها' }))) return;
        void run(async () => { const { error } = await supabase.rpc('delete_recipe', { p_recipe_id: r.id }); if (error) throw error; await d.reload(['recipes', 'versions', 'favorites', 'xbloomMappings']); back('recipes'); }, 'انحذفت الوصفة'); } },
    ]} />
    {askSheet}

    <Sheet open={!!viewVersion} onClose={() => setViewVersion(null)} title={`الإصدار ${viewVersion?.version_no ?? ''}`}
      footer={viewVersion && viewVersion.id !== r.current_version_id && <button className="btn block" onClick={() => { const p = viewVersion.params; setViewVersion(null); setEditing(p); }}>ارجع لهالإعدادات</button>}>
      {viewVersion && <pre className="code fade-x" dir="rtl" style={{ direction: 'rtl', textAlign: 'right', fontSize: 14 }}>{recipeToText(viewVersion.params)}</pre>}
    </Sheet>

  </>);
}

export function TagPicker({ value, onChange }: { value: string[]; onChange: (t: string[]) => void }) {
  const d = useStore();
  const [extra, setExtra] = useState('');
  const pool = [...new Set([...TAG_SUGGESTIONS, ...d.recipes.flatMap(r => shownTags(r.tags)), ...value])];
  return <div className="stack">
    <div className="chips" style={{ margin: 0 }}>{pool.map(t => <button key={t} className="chip" aria-pressed={value.includes(t)} onClick={() => onChange(value.includes(t) ? value.filter(x => x !== t) : [...value, t])}>{t}</button>)}</div>
    <div className="row"><input className="input grow" style={{ flex: 1 }} value={extra} onChange={e => setExtra(e.target.value)} placeholder="وسم جديد…" />
      <button className="btn" disabled={!extra.trim()} onClick={() => { onChange([...new Set([...value, extra.trim()])]); setExtra(''); }}>إضافة</button></div>
  </div>;
}
