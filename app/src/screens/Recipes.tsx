import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase, type Brew, type Profile, type Recipe, type Tasting, type Version } from '../lib/supabase';
import { prefFor, useStore } from '../lib/store';
import { activeLot, brewsForRecipe, daysSince, isSuccess, ratingsByUser, sharedTaste, rankRecipesForCoffee, suggestCoffee, relTime, VERDICT_AR, VERDICT_SCORE } from '../lib/insights';
import { arError, duplicateId } from '../lib/errors';
import { blankRecipe, canonical, compute, diffSummary, hasErrors, nearlySame, PATTERN_AR, SAFE, validate, type RecipeParams } from '../domain/recipe';
import { extractUrl, isXbloomShare, missingLabel, normalizeUrl, parseRecipe, requestTemplate, type ParseResult } from '../domain/parse';
import { looksLikeCoffee } from '../domain/coffeeParse';
import { recipeToJson, recipeToText } from '../domain/format';
import { Avatar, Empty, Field, Seg, Sheet, back, copyText, go, shareOrCopy, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { IssueList, NumInput, RecipeEditor } from './RecipeEditor';
import { BrewSheet, TastingSheet } from './Brew';
import { BrewPlan, CupAmount, ModeSwitch, useBrewView } from './BrewPlan';
import { cupMl, cupRatio, derive } from '../domain/brew';
import { OriginLine } from '../ui/Origin';
import { CoffeeForm, Thumb } from './Coffees';
import { coffeeHaystack, haystack, matches } from '../domain/search';
import { activeConnection, importMissing, importParams, mappingFor, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
import { applyTweak, feedbackTweak, GOALS, KIND_AR, MATCH_AR, SOURCE_CHOICES, suggest, type Goal, type RefRecipe, type RefTasting, type SmartTweak } from '../domain/refEngine';
import { lab, labMessage, useLabEnabled } from '../lib/lab';

const SOURCE_AR: Record<string, string> = { manual: 'إدخال يدوي', paste_json: 'من مساعد', paste_text: 'من مساعد', link: 'رابط', ai: 'المختبر الذكي', xbloom_import: 'من xBloom', fork: 'نسخة مطوّرة' };
export const TAG_SUGGESTIONS = ['متوازنة', 'حلوة', 'فاكهية', 'قوام', 'صباحية', 'للضيوف', 'تجربة'];

export function useVersion(r?: Recipe): Version | undefined {
  const { versions } = useStore();
  return r?.current_version_id ? versions.find(v => v.id === r.current_version_id) : undefined;
}

/** Reference-based suggestion from what the house saved (local, instant). */
export function suggestFor(d: ReturnType<typeof useStore>, coffeeId: string, doseG: number, goal: Goal, opts: { mode?: 'hot' | 'iced'; strength?: -1 | 0 | 1 } = {}) {
  const target = d.coffees.find(c => c.id === coffeeId); if (!target) return null;
  const vById = new Map(d.versions.map(v => [v.id, v]));
  const recipes: RefRecipe[] = d.recipes.filter(r => !r.archived_at && r.kind === 'structured').map(r => ({
    id: r.id, title: r.title, coffee_id: r.coffee_id, source_type: r.source_type, source_label: r.source_label, source_url: r.source_url,
    created_by: r.created_by, params: r.current_version_id ? vById.get(r.current_version_id)?.params ?? null : null }));
  // a tasting only teaches us about the recipe as written: a hot recipe brewed iced (or the reverse) is left out
  const modeOf = new Map(d.recipes.map(r => [r.id, r.mode]));
  const brewRecipe = new Map(d.brews.filter(b => { const m = (b.equipment_snapshot as { brewed?: { mode?: string } } | null)?.brewed?.mode; return !m || m === modeOf.get(b.recipe_id); }).map(b => [b.id, b.recipe_id]));
  const tastings: RefTasting[] = d.tastings.flatMap(t => { const rid = brewRecipe.get(t.brew_session_id); return rid ? [{ recipe_id: rid, user_id: t.user_id, verdict: t.verdict, descriptors: t.descriptors, created_at: t.created_at }] : []; });
  return suggest({ target, coffees: d.coffees, recipes, tastings, uid: d.uid ?? '', doseG, goal, iceShare: prefFor(d.prefs, 'iced').iceShare, ...opts });
}

/** Template context: selected coffee + my defaults + household tools. */
/** Short taste labels for the chips (the engine keeps its own goal names). */
const TASTE_AR: Record<string, string> = { 'حلاوة أكثر': 'أحلى' };

export function useTemplate() {
  const d = useStore();
  return (coffeeId?: string, o: { goal?: string; dose?: number; mode?: 'hot' | 'iced'; strength?: -1 | 0 | 1; note?: string } = {}) => {
    const c = d.coffees.find(x => x.id === coffeeId);
    const g = ((GOALS as readonly string[]).includes(o.goal ?? '') ? o.goal : 'متوازنة') as Goal;
    const mode = o.mode ?? d.prefs.mode;
    const mine = prefFor(d.prefs, mode);
    const dose = o.dose ?? mine.doseG;
    // amounts come from the same engine as «وصفة مقترحة» (with the coffee) or from my own defaults (without)
    const s = c ? suggestFor(d, c.id, dose, g, { mode, strength: o.strength }) : null;
    const base = s?.params ?? derive(blankLike(mine.doseG, mine.cupMl), { mode, doseG: dose, iceShare: mine.iceShare });
    const lot = c ? activeLot(d, c.id) : undefined;
    const eq = d.equipment.find(e => e.is_default);
    return requestTemplate({
      coffee: c ? { ...c, roastAgeDays: daysSince(lot?.roast_date) } : undefined,
      doseG: base.doseG, brewWaterMl: base.brewWaterMl, iceG: base.iceG, mode, goal: o.goal, strength: o.strength, note: o.note,
      filter: eq?.filter, water: eq?.water,
      reference: s && s.basis !== 'general' ? { label: s.label, params: s.params } : undefined,
    });
  };
}
/** A plain one-pour recipe at the user's own amounts, only used to work out water/ice for a request without a coffee. */
const blankLike = (dose: number, water: number): RecipeParams => ({ schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: dose, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: 60, grindRpm: 80,
  pours: [{ volumeMl: Math.round(dose * 2.5), temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 35 }, { volumeMl: water - Math.round(dose * 2.5), temperatureC: 93, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 0 }] });

/** The coffee's name without the bracketed latin part, to spot it at the start of a recipe title. */
const baseName = (n?: string | null) => (n ?? '').replace(/\s*\(.*?\)\s*/g, ' ').trim();

/** Who tried it, as small avatars with a coloured dot (green great, gold ok, red needs work). Untried people are left out. */
export function TasteDots({ by }: { by: Record<string, Tasting> }) {
  const d = useStore();
  const people = ([d.me, d.partner].filter(Boolean) as Profile[]).filter(p => by[p.id]);
  if (!people.length) return null;
  const both = people.length > 1 && people.every(p => isSuccess(by[p.id]));
  return <span className="taste-dots" aria-label={people.map(p => `${p.id === d.uid ? 'أنت' : p.display_name}: ${VERDICT_AR[by[p.id].verdict]}`).join('، ')}>
    {people.map(p => <span key={p.id} className={`td ${by[p.id].verdict}`} title={`${p.display_name}: ${VERDICT_AR[by[p.id].verdict]}`}><Avatar p={p} /><i /></span>)}
    {both && <span className="both"><I.Check size={13} />الاثنين</span>}
  </span>;
}

/** One saved recipe to brew: title, amounts (hot water and ice for iced), and why it's here. */
function OurRow({ r, on, note, withCoffee, onPick }: { r: Recipe; on: boolean; note?: string; withCoffee?: boolean; onPick: () => void }) {
  const d = useStore();
  const pv = d.versions.find(v => v.id === r.current_version_id)?.params;
  const cf = withCoffee ? d.coffees.find(c => c.id === r.coffee_id) : undefined;
  return <button role="radio" aria-checked={on} className={`pick-row ${on ? 'on' : ''}`} onClick={onPick}>
    <span className="dot" /><span className="grow" style={{ minWidth: 0 }}><b className="ellipsis" dir="auto">{r.title}</b>
      {cf && <span className="small muted ellipsis" dir="auto">{cf.name}{cf.roaster ? ` · ${cf.roaster}` : ''}</span>}
      {pv && <span className="small">{pv.mode === 'iced'
        ? <><span className="num">{pv.doseG}</span> غ · <span style={{ color: 'var(--hot)' }}><span className="num">{pv.brewWaterMl}</span> مل حار</span> + <span style={{ color: 'var(--cold)' }}><span className="num">{pv.iceG}</span> غ ثلج</span> · <span className="num">1:{cupRatio(pv)}</span></>
        : <><span className="num">{pv.doseG}</span> غ · <span className="num">{pv.brewWaterMl}</span> مل · <span className="num">1:{cupRatio(pv)}</span> · حار</>}</span>}
      {note && <span className="small muted">{note}</span>}</span>
  </button>;
}

export function RecipeCard({ r, hint }: { r: Recipe; hint?: string }) {
  const d = useStore();
  const v = useVersion(r);
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const by = ratingsByUser(d, r.id);
  const fav = d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
  const p = v?.params;
  const showName = coffee && !r.title.startsWith(baseName(coffee.name)); // no coffee name twice
  return (
    <div className="rcard" role="link" tabIndex={0} onClick={() => go(`recipe/${r.id}`)} onKeyDown={e => { if (e.key === 'Enter') go(`recipe/${r.id}`); }}>
      <div className={`ic ${r.kind === 'link_only' ? 'link' : r.mode === 'iced' ? 'iced' : 'hot'}`} role="img" aria-label={r.kind === 'link_only' ? 'رابط' : r.mode === 'iced' ? 'بارد' : 'حار'}>
        {r.kind === 'link_only' ? <I.LinkI size={20} /> : r.mode === 'iced' ? <I.IcedArt size={30} on /> : <I.HotArt size={30} on />}</div>
      <div className="body">
        <div className="title-row"><span className="title ellipsis">{r.title}</span>{fav && <I.Star size={14} filled className="fav-star" aria-label="مفضلة" />}</div>
        <div className="meta">{coffee ? <><OriginLine c={coffee} size={13} /><span className="ellipsis" dir="auto">{[showName ? coffee.name : null, coffee.roaster].filter(Boolean).join(' · ') || coffee.name}</span></> : 'بدون محصول'}</div>
        <div className="line">
          {p ? <span className="nums"><span className="num">{p.doseG}</span> غ · {p.mode === 'iced' ? <>إجمالي <span className="num">{cupMl(p)}</span> مل</> : <><span className="num">{p.brewWaterMl}</span> مل</>} · <span className="num">1:{cupRatio(p)}</span></span>
            : r.kind === 'link_only' ? <span className="warnc">رابط فقط</span> : null}
          <TasteDots by={by} />
        </div>
        {p?.mode === 'iced' && <div className="iced-line"><span className="hotc"><I.Flame size={13} /><span className="num">{p.brewWaterMl}</span> مل ماء حار</span><span className="icec"><I.Snow size={13} /><span className="num">{p.iceG}</span> غ ثلج</span></div>}
        {hint && <div className="small muted" style={{ marginTop: 2 }}>{hint}</div>}
      </div>
      {v && <button type="button" className="quick-brew" aria-label={`حضّر ${r.title}`} onClick={e => { e.stopPropagation(); go(`recipe/${r.id}?brew=1`); }}><I.Dripper size={20} /></button>}
    </div>
  );
}

type Taste = 'all' | 'fav' | 'both' | 'me' | 'partner' | 'fix' | 'untried';

export function RecipesScreen() {
  const d = useStore();
  const [q, setQ] = useState('');
  const [taste, setTaste] = useState<Taste>('all');
  const [mode, setMode] = useState<'all' | 'hot' | 'iced'>('all');
  const [archived, setArchived] = useState(false);
  const archivedCount = d.recipes.filter(r => r.archived_at).length;
  const partnerName = d.partner?.display_name;

  const list = useMemo(() => {
    const ql = q.trim();
    const lastUsed = (r: Recipe) => brewsForRecipe(d, r.id)[0]?.created_at ?? '';
    const myScore = (r: Recipe) => { const t = d.uid ? ratingsByUser(d, r.id)[d.uid] : undefined; return t ? VERDICT_SCORE[t.verdict] : 0; };
    return d.recipes.filter(r => archived ? !!r.archived_at : !r.archived_at)
      .filter(r => {
        if (taste === 'all' || !d.uid) return true;
        if (taste === 'fav') return d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
        const s = sharedTaste(d, r.id, d.uid, d.partner?.id);
        return taste === 'both' ? s === 'both' : taste === 'me' ? (s === 'both' || s === 'me') : taste === 'partner' ? (s === 'both' || s === 'partner') : s === taste;
      })
      .filter(r => mode === 'all' || r.mode === mode)
      .filter(r => {
        if (!ql) return true;
        const c = d.coffees.find(x => x.id === r.coffee_id);
        return matches(ql, haystack([r.title, r.source_label, r.notes, r.tags, d.profileOf(r.created_by)?.display_name, c ? coffeeHaystack(c).words : []]));
      })
      // one natural order (no sort menu): what works for me first, then what we used lately, then the newest
      .sort((a, b) => (myScore(b) - myScore(a)) || lastUsed(b).localeCompare(lastUsed(a)) || b.created_at.localeCompare(a.created_at));
  }, [d, q, taste, mode, archived]);
  const filtered = taste !== 'all' || mode !== 'all' || !!q;

  return (<>
    <div className="topbar">
      <h1>{archived ? 'الوصفات المؤرشفة' : 'وصفاتنا'}</h1>
      <div className="row">
        {(archivedCount > 0 || archived) && <button className="icon-btn" aria-pressed={archived} aria-label={archived ? 'الوصفات الحالية' : 'المؤرشفة'} onClick={() => setArchived(a => !a)}><I.Archive /></button>}
        {!archived && <button className="btn primary sm" onClick={() => go('recipes/new')}><I.Plus size={18} />وصفة</button>}
      </div>
    </div>
    {d.recipes.length > 0 && <>
      <div className="search"><I.Search size={18} /><input className="input" type="search" placeholder="ابحث بالوصفة أو المحصول أو المحمصة" value={q} onChange={e => setQ(e.target.value)} /></div>
      <div className="chips scroll hscroll filters" role="group" aria-label="الفلاتر">
        <button className="chip hot" aria-pressed={mode === 'hot'} onClick={() => setMode(mode === 'hot' ? 'all' : 'hot')}><I.Flame size={15} />حار</button>
        <button className="chip iced" aria-pressed={mode === 'iced'} onClick={() => setMode(mode === 'iced' ? 'all' : 'iced')}><I.Snow size={15} />بارد</button>
        <span className="sep" aria-hidden />
        {([['fav', 'المفضلة'], ['me', 'تعجبني'], ...(d.partner ? [['both', 'تعجبنا الاثنين'], ['partner', `تعجب ${partnerName ?? 'الطرف الآخر'}`]] : []), ['fix', 'تحتاج تعديل'], ['untried', 'ما جربناها']] as [Taste, string][]).map(([k, l]) =>
          <button key={k} className={`chip ${k === 'fav' ? 'fav' : ''}`} aria-pressed={taste === k} onClick={() => setTaste(taste === k ? 'all' : k)}>
            {k === 'fav' && <I.Star size={15} filled={taste === 'fav'} />}{l}</button>)}
      </div>
      {filtered && <div className="row between small muted" style={{ margin: '-2px 2px 8px' }}><span><span className="num">{list.length}</span> وصفة</span>
        <button className="link-btn" style={{ minHeight: 0, padding: 0, fontSize: 13 }} onClick={() => { setQ(''); setTaste('all'); setMode('all'); }}>مسح الفلاتر</button></div>}
    </>}
    {list.length === 0
      ? (d.recipes.length === 0
        ? <Empty icon={<I.RecipeCard size={28} />} title="مكتبة الوصفات فاضية" text="الصق وصفة من مساعدك، أو احفظ رابط، أو اكتبها بنفسك."><button className="btn primary" onClick={() => go('recipes/new')}><I.Plus size={18} />أضف أول وصفة</button></Empty>
        : archived ? <Empty icon={<I.Archive size={28} />} title="ما فيه وصفات مؤرشفة" />
        : <Empty icon={<I.Search size={28} />} title="لا توجد نتائج" text="جرّب تغيير الفلاتر." />)
      : list.map(r => <RecipeCard key={r.id} r={r} />)}
  </>);
}

// ───────────────────────── add recipe ─────────────────────────
type AddMode = 'ours' | 'ref' | 'link' | 'paste' | 'manual';

/** One screen for every way to get a recipe — and brew it. `saveOnly` (from «وصفاتنا ← + وصفة») saves instead of brewing. */
export function AddRecipeScreen({ coffeeId, initialMode, initialGoal, initialDose, initialBrew, initialStrength, saveOnly }: { coffeeId?: string; initialMode?: string; initialGoal?: string; initialDose?: number; initialBrew?: string; initialStrength?: number; saveOnly?: boolean }) {
  const d = useStore();
  const toast = useToast();
  const tpl = useTemplate();
  const { busy, run } = useAction();
  const oursFor = (cid: string) => cid && d.uid ? rankRecipesForCoffee(d, d.uid, cid, d.prefs.mode).filter(x => x.recipe.current_version_id) : [];
  // the brew tab opens on today's suggested coffee (fresh, in stock, liked), else the first one
  const [startCoffee] = useState(() => coffeeId ?? (saveOnly ? '' : (d.uid ? suggestCoffee(d, d.uid, d.prefs)?.coffee.id : undefined) ?? d.coffees.find(c => !c.archived_at)?.id ?? ''));
  const [mode, setMode] = useState<AddMode>(() => {
    if ((['ours', 'paste', 'link', 'manual', 'ref'] as string[]).includes(initialMode ?? '')) return initialMode as AddMode;
    return !saveOnly && startCoffee && oursFor(startCoffee).length ? 'ours' : 'ref';
  });
  const [pick, setPick] = useState<string | null>(null);
  const [brewing, setBrewing] = useState(false);
  const coffeeTouched = useRef(false);
  const [goal, setGoal] = useState<Goal>(() => (GOALS as readonly string[]).includes(initialGoal ?? '') ? initialGoal as Goal : 'متوازنة');
  const [autoTitle, setAutoTitle] = useState('');
  const labOn = useLabEnabled();
  const [askNote, setAskNote] = useState('');
  const [pickOpen, setPickOpen] = useState(false);
  const [brewMode, setBrewMode] = useState<'hot' | 'iced'>(() => initialBrew === 'iced' ? 'iced' : initialBrew === 'hot' ? 'hot' : d.prefs.mode);
  const [strength, setStrength] = useState<-1 | 0 | 1>(() => (initialStrength === 1 || initialStrength === -1 ? initialStrength : 0));
  const [smart, setSmart] = useState<{ tweak: SmartTweak; reason: string } | null>(null);
  const [smartNote, setSmartNote] = useState('');
  const [smartBusy, setSmartBusy] = useState(false);
  const [smartErr, setSmartErr] = useState<string | null>(null);
  const [refDose, setRefDose] = useState<number>(() => initialDose && Number.isFinite(initialDose) ? initialDose : prefFor(d.prefs, initialBrew === 'iced' || initialBrew === 'hot' ? initialBrew : d.prefs.mode).doseG);
  const doseTouched = useRef(!!initialDose);
  const [title, setTitle] = useState('');
  const [coffee, setCoffee] = useState(startCoffee);
  const [newCoffee, setNewCoffee] = useState<string | false>(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [params, setParams] = useState<RecipeParams>(() => blankRecipe(d.prefs));
  const [dupe, setDupe] = useState<{ id: string; kind: 'link' | 'params' } | null>(null);
  const [near, setNear] = useState<{ id: string; title: string; retry: () => void } | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [imported, setImported] = useState<{ url: string; warnings: string[] } | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importErr, setImportErr] = useState<string | null>(null);
  const coffees = d.coffees.filter(c => !c.archived_at);

  // a pasted xBloom share link imports its real settings straight away (once per link) — no extra tap
  const triedUrl = useRef('');
  useEffect(() => {
    const u = url.trim();
    if (mode !== 'link' || imported || importBusy || !isXbloomShare(u) || triedUrl.current === u) return;
    const t = setTimeout(() => { triedUrl.current = u; void importFromXbloom(); }, 450);
    return () => clearTimeout(t);
  }, [url, mode, imported, importBusy]); // eslint-disable-line react-hooks/exhaustive-deps
  const importFromXbloom = async () => {
    setImportBusy(true); setImportErr(null);
    try {
      const r = await xb<ImportResult>({ action: 'import', url: url.trim() });
      const p = { ...blankRecipe({ mode: 'hot' }), ...importParams(r) };
      setParams(p);
      if (!title.trim()) setTitle(r.title);
      setImported({ url: url.trim(), warnings: r.warnings });
      const missing = importMissing(r);
      setParsed({ ok: true, format: 'json', params: p, missing, notes: [] });
      setEditOpen(missing.length > 0); // gaps → open the form right away so they can be filled
    } catch (e) { setImportErr(xbMessage(e)); setImported(null); }
    finally { setImportBusy(false); }
  };

  const create = (p: Record<string, unknown>, brewAfter = false, sure = false) => run(async () => {
    setDupe(null); setNear(null);
    // practically the same as a recipe we already have? say so once (exact copies are caught by the server)
    if (!sure && !p.allow_duplicate && p.params) {
      const np = p.params as RecipeParams;
      const hit = d.recipes.filter(r => !r.archived_at && r.kind === 'structured' && (!coffee || r.coffee_id === coffee)).find(r => {
        const v = d.versions.find(x => x.id === r.current_version_id); return v && nearlySame(v.params, np) && JSON.stringify(canonical(v.params)) !== JSON.stringify(canonical(np)); // exact copies: server message
      });
      if (hit) { setNear({ id: hit.id, title: hit.title, retry: () => create(p, brewAfter, true) }); return; }
    }
    const allTags = [...tags, ...tagInput.split(/[،,]/).map(s => s.trim()).filter(Boolean)].slice(0, 8);
    const { data, error } = await supabase.rpc('create_recipe', { p: { coffee_id: coffee || null, tags: [...new Set(allTags)], ...p } });
    if (error) { const id = duplicateId(error); if (id) { setDupe({ id, kind: /duplicate_link/.test(error.message) ? 'link' : 'params' }); return; } throw error; }
    await d.reload(['recipes', 'versions']);
    toast('تم حفظ الوصفة');
    go(brewAfter ? `recipe/${data}?brew=1` : `recipe/${data}`);
  });

  const doParse = (t: string) => {
    setText(t); setHint(null); setDupe(null);
    const trimmed = t.trim();
    if (!trimmed) { setParsed(null); return; }
    // what did the user paste? a bare link → link card; coffee-bag data → coffee form; otherwise a recipe
    const u = extractUrl(trimmed);
    if (u && trimmed.replace(u, '').trim().length < 3) { setMode('link'); setUrl(u); setText(''); setParsed(null); setHint('هذا رابط — حوّلناه لحفظ الرابط.'); return; }
    if (looksLikeCoffee(trimmed)) { setParsed(null); setHint('coffee'); return; }
    const r = parseRecipe(trimmed);
    setParsed(r);
    if (r.ok && r.format !== 'unknown') {
      if (r.title && !title) setTitle(r.title);
      const base = blankRecipe({ mode: r.params.mode ?? 'hot' });
      const merged = { ...base, ...r.params, grindSize: r.params.grindSize ?? NaN, grindRpm: r.params.grindRpm ?? NaN,
        pours: (r.params.pours ?? []).map(x => ({ volumeMl: x.volumeMl ?? NaN, temperatureC: x.temperatureC ?? NaN, flowMlS: x.flowMlS ?? NaN, pattern: x.pattern ?? ('' as never), pauseAfterS: x.pauseAfterS ?? NaN })) } as RecipeParams;
      if (!merged.pours.length) merged.pours = base.pours.map(x => ({ ...x, volumeMl: NaN, temperatureC: NaN }));
      setParams(merged);
      setEditOpen(r.missing.length > 0);
    }
  };
  const pasteFromClipboard = async () => {
    try { doParse(await navigator.clipboard.readText()); }
    catch { toast('اسمح بالوصول للحافظة أو الصق يدويًا في الخانة.', 'err'); }
  };

  const issues = validate(params);
  const missing = parsed?.missing ?? [];
  const stillMissing = missing.filter(m => {
    const mm = m.match(/^pours\.(\d+)\.(\w+)$/);
    const v = mm ? (params.pours[Number(mm[1])] as unknown as Record<string, unknown>)?.[mm[2]] : (params as unknown as Record<string, unknown>)[m];
    return v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
  });
  const c = compute(params);
  const coffeeObj = coffees.find(x => x.id === coffee);
  const ours = useMemo(() => saveOnly ? [] : oursFor(coffee),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coffee, d.recipes, d.brews, d.tastings, d.uid, saveOnly]);
  // every other saved recipe, so any of them can be brewed straight from here
  const others = useMemo(() => saveOnly ? [] : d.recipes.filter(x => !x.archived_at && x.kind === 'structured' && x.current_version_id && !ours.some(o => o.recipe.id === x.id))
    .sort((a, b) => (b.updated_at ?? b.created_at).localeCompare(a.updated_at ?? a.created_at)), [d.recipes, ours, saveOnly]);
  const pickedOurs = mode === 'ours' ? (ours.find(x => x.recipe.id === pick)?.recipe ?? others.find(x => x.id === pick) ?? ours[0]?.recipe ?? others[0]) : undefined;
  const pickedV = pickedOurs ? d.versions.find(v => v.id === pickedOurs.current_version_id) : undefined;
  useEffect(() => { if (mode === 'ours' && !ours.length && !others.length) setMode('ref'); else if (mode === 'ref' && ours.length && !saveOnly && !initialMode && coffeeTouched.current) setMode('ours'); setPick(null); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coffee]);

  // reference-based suggestion: computed locally from what the house saved — instant, no network, no AI
  const sug = useMemo(() => (mode === 'ref' || mode === 'paste') && coffeeObj
    ? suggestFor(d, coffeeObj.id, refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : d.prefs.doseG, goal, { mode: brewMode, strength }) : null,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [mode, coffeeObj, d.recipes, d.versions, d.brews, d.tastings, d.coffees, d.uid, d.prefs.doseG, refDose, goal, brewMode, strength]);
  // re-apply only when the suggestion itself changes, so unrelated live updates never wipe manual edits
  const sugKey = sug ? `${mode}|${coffeeObj?.id}|${sug.label}|${JSON.stringify(sug.params)}|${JSON.stringify(smart)}` : '';
  useEffect(() => { setSmart(null); setSmartErr(null); }, [coffeeObj?.id, goal]);
  const runSmart = async () => {
    if (!sug || !coffeeObj) return;
    setSmartBusy(true); setSmartErr(null);
    try {
      const ids = new Map(sug.refs.map(x => [x.recipe.id, x.recipe.title]));
      const brewRecipe = new Map(d.brews.map(b => [b.id, b.recipe_id]));
      const feedback = d.tastings.flatMap(t => { const rid = brewRecipe.get(t.brew_session_id); const title = rid && ids.get(rid);
        return title ? [{ recipe: title, by: t.user_id === d.uid ? 'me' : 'partner', verdict: t.verdict, descriptors: t.descriptors, note: t.note }] : []; }).slice(-12);
      const c = coffeeObj;
      const r = await lab<{ tweak: SmartTweak; reason: string }>({ action: 'refine', goal, doseG: sug.params.doseG, params: sug.params, basis: sug.label, note: smartNote.trim() || undefined, feedback,
        coffee: { name: c.name, roaster: c.roaster, country: c.country, region: c.region, variety: c.variety, process: c.process, roast_level: c.roast_level, altitude: c.altitude, flavor_notes: c.flavor_notes } });
      setSmart({ tweak: r.tweak, reason: r.reason });
    } catch (e) { setSmartErr(labMessage(e)); } finally { setSmartBusy(false); }
  };
  useEffect(() => {
    if (!sug || !coffeeObj || mode !== 'ref') return; // in «مساعد» the suggestion only sizes the request; it never replaces a pasted reply
    setParams(smart ? applyTweak(sug.params, smart.tweak) : sug.params); setParsed(null); setEditOpen(false); setDupe(null);
    const t = `${coffeeObj.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()} — ${goal === 'متوازنة' ? 'مقترح' : goal}`;
    if (!title.trim() || title === autoTitle) { setTitle(t); setAutoTitle(t); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugKey]);
  const est = sug; // amounts line under the dose (same engine the request uses)
  const mineNow = prefFor(d.prefs, brewMode);
  const pasteEst = mode === 'paste' && !coffeeObj ? derive(blankLike(mineNow.doseG, mineNow.cupMl), { mode: brewMode, doseG: refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : mineNow.doseG, iceShare: mineNow.iceShare }) : null;
  const estP = est?.params ?? pasteEst;
  const ratioNow = estP && estP.doseG > 0 ? cupMl(estP) / estP.doseG : mineNow.cupMl / mineNow.doseG;
  const setDoseUser = (g: number) => { doseTouched.current = true; setRefDose(Math.max(SAFE.doseG.min, Math.min(SAFE.doseG.max, Math.round(g * 10) / 10))); };
  const strengthAr = strength === 1 ? 'أقوى' : strength === -1 ? 'أخف' : 'قوة عادية';
  const amountControls = <>
    <ModeSwitch value={brewMode} onChange={m => { setBrewMode(m); if (!doseTouched.current) setRefDose(prefFor(d.prefs, m).doseG); }} />
    <CupAmount dose={refDose} cup={Math.round(refDose * ratioNow)} iced={brewMode === 'iced'} onDose={setDoseUser} onCup={ml => setDoseUser(ml / ratioNow)} />
    {estP?.mode === 'iced' && <div className="split">
      <div className="part hotw"><I.Flame size={16} /><span><b className="num">{estP.brewWaterMl}</b> مل</span><small>ماء حار — يصبه الجهاز</small></div>
      <div className="part ice"><I.Snow size={16} /><span><b className="num">{estP.iceG}</b> غ</span><small>ثلج — في السيرفر</small></div>
    </div>}
  </>;
  const tasteFold = <details className="fold">
    <summary><span>المذاق والقوة</span><span className="grow" /><b>{TASTE_AR[goal] ?? goal} · {strengthAr}</b><I.Chevron size={16} /></summary>
    <div className="stack" style={{ gap: 12, paddingTop: 10 }}>
      <div className="chips" style={{ margin: 0 }} role="group" aria-label="المذاق">
        {GOALS.map(g => <button key={g} type="button" className="chip" aria-pressed={goal === g} onClick={() => setGoal(goal === g && g !== 'متوازنة' ? 'متوازنة' : g)}>{TASTE_AR[g] ?? g}</button>)}
      </div>
      <div className="row between">
        <span className="muted small">القوة</span>
        <div className="strength-seg" role="radiogroup" aria-label="القوة">
          {([[-1, 'أخف'], [0, 'عادية'], [1, 'أقوى']] as const).map(([v, l]) =>
            <button key={v} type="button" role="radio" aria-checked={strength === v} onClick={() => setStrength(v)}>{l}</button>)}
        </div>
      </div>
    </div>
  </details>;
  const controls = <>{amountControls}{tasteFold}</>;
  const ready = mode === 'manual' || (mode === 'paste' && !!parsed?.ok) || (mode === 'link' && !!imported) || (mode === 'ref' && !!sug);
  const previewing = mode === 'paste' || (mode === 'link' && !!imported) || mode === 'ref';

  const saveStructured = (allowDuplicate = false, brewAfter = false) => mode === 'ref' && sug ? create({
    title, source_type: sug.baseRecipeId ? 'fork' : 'manual', parent_recipe_id: sug.baseRecipeId, source_label: 'وصفة مقترحة',
    params: canonical(params), mode: params.mode, goal, explanation: [smart ? `${sug.label} + تعديل ذكي` : sug.label, ...sug.notes, ...(smart?.reason ? [`تعديل ذكي: ${smart.reason}`] : [])].join('\n'),
    equipment_snapshot: d.equipment.find(e => e.is_default) ?? null, allow_duplicate: allowDuplicate,
    change_summary: allowDuplicate ? 'تجربة بنفس إعدادات وصفة موجودة' : null,
  }, brewAfter) : create({
    title, source_type: imported && mode === 'link' ? 'xbloom_import' : mode === 'manual' ? 'manual' : parsed?.format === 'json' ? 'paste_json' : 'paste_text', params: canonical(params), mode: params.mode,
    ...(imported && mode === 'link' ? { source_url: imported.url, source_url_norm: normalizeUrl(imported.url), source_label: label || 'xBloom' } : {}),
    equipment_snapshot: d.equipment.find(e => e.is_default) ?? null, allow_duplicate: allowDuplicate,
    change_summary: allowDuplicate ? 'تجربة بنفس إعدادات وصفة موجودة' : null,
  }, brewAfter);

  return (<>
    <div className="topbar">{saveOnly && <button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button>}<h1 className="grow">{saveOnly ? 'وصفة جديدة' : 'حضّر'}</h1></div>


    <div className="card stack">
      <button type="button" className="coffee-pick" onClick={() => setPickOpen(true)} aria-label="اختيار المحصول">
        {coffeeObj ? <><Thumb c={coffeeObj} size="xs" /><span className="grow"><OriginLine c={coffeeObj} size={14} /><b className="ellipsis" dir="auto">{coffeeObj.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()}</b><small className="ellipsis" dir="auto">{coffeeObj.roaster || 'محمصة غير محددة'}</small></span></>
          : <span className="grow muted">{coffees.length ? 'اختر المحصول' : 'أضف محصولك الأول'}</span>}
        <span className="change">{coffeeObj ? 'تغيير' : 'اختيار'}</span>
      </button>
      <Sheet open={pickOpen} onClose={() => setPickOpen(false)} title="المحصول">
        <div className="stack" style={{ gap: 6 }} role="radiogroup" aria-label="المحصول">
          {coffees.map(cf => <button key={cf.id} type="button" role="radio" aria-checked={coffee === cf.id} className={`pick-row ${coffee === cf.id ? 'on' : ''}`}
            onClick={() => { coffeeTouched.current = true; setCoffee(cf.id); setPickOpen(false); }}>
            <Thumb c={cf} size="xs" /><span className="grow" style={{ minWidth: 0 }}><OriginLine c={cf} size={14} /><b className="ellipsis" dir="auto">{cf.name}</b><span className="small muted ellipsis" dir="auto">{cf.roaster || 'محمصة غير محددة'}</span></span>
          </button>)}
          {saveOnly && coffee && <button type="button" className="link-btn" onClick={() => { setCoffee(''); setPickOpen(false); }}>بدون محصول</button>}
          <button type="button" className="btn block" onClick={() => { setPickOpen(false); setNewCoffee(''); }}><I.Plus size={18} />محصول جديد</button>
        </div>
      </Sheet>
      <div className="src-seg"><Seg value={mode === 'ours' || mode === 'ref' ? mode : 'add'} onChange={v => setMode((v === 'add' ? 'link' : v) as AddMode)} label="مصدر الوصفة"
        options={[...((ours.length || others.length) && !saveOnly ? [['ours', 'وصفاتنا']] : []), ['ref', 'مقترحة'], ['add', 'رابط أو مساعد']] as [string, string][]} /></div>
      {(mode === 'link' || mode === 'paste' || mode === 'manual') && <div className="sub-seg" role="group" aria-label="نوع الإضافة">
        <button type="button" aria-pressed={mode === 'link'} onClick={() => setMode('link')}><I.LinkI size={15} />رابط</button>
        <button type="button" aria-pressed={mode === 'paste' || mode === 'manual'} onClick={() => setMode('paste')}><I.Chat size={15} />رد مساعد</button>
      </div>}

      {mode === 'ours' && <div className="stack" style={{ gap: 8 }} role="radiogroup" aria-label="وصفاتنا">
        {coffeeObj && !ours.length && <div className="small muted">ما عندكم وصفة لهذا المحصول بعد — اختر من وصفاتكم الثانية، أو جرّب «مقترحة».</div>}
        {ours.map((x, i) => <OurRow key={x.recipe.id} r={x.recipe} on={(pick ?? ours[0]?.recipe.id) === x.recipe.id} note={i === 0 ? `الأنسب لك — ${x.why}` : x.why} onPick={() => setPick(x.recipe.id)} />)}
        {others.length > 0 && <details className="fold" open={!ours.length}>
          <summary><span>{ours.length ? 'وصفات محاصيل ثانية' : 'وصفاتكم'}</span><span className="grow" /><b className="num">{others.length}</b><I.Chevron size={16} /></summary>
          <div className="stack" style={{ gap: 8, paddingBottom: 6 }}>
            {others.map(x => <OurRow key={x.id} r={x} withCoffee on={pick === x.id || (!ours.length && !pick && others[0]?.id === x.id)} onPick={() => setPick(x.id)} />)}
          </div>
        </details>}
      </div>}

      {mode === 'paste' && <>
        <div className="steps">
          <div className="step"><div className="grow stack" style={{ gap: 10 }}><b>اختر وش تبي، وانسخ الطلب لمساعدك</b>
            {controls}
            <div className="field" style={{ margin: 0 }}><input dir="auto" value={askNote} onChange={e => setAskNote(e.target.value)} maxLength={300} placeholder="ملاحظة للمساعد (اختياري)" /></div>
            <div className="small muted">{coffeeObj ? `فيه بيانات «${coffeeObj.name}» والجهاز والقمع والقيود والصيغة اللي يفهمها التطبيق.` : 'اختر محصول فوق عشان نضيف بياناته للطلب.'}</div>
            <button className="btn primary sm" style={{ alignSelf: 'flex-start' }} onClick={async () => { await copyText(tpl(coffee || undefined, { goal, dose: refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : undefined, mode: brewMode, strength, note: askNote })); toast(`تم نسخ طلب وصفة ${brewMode === 'iced' ? 'باردة' : 'حارة'} — أرسله لمساعدك ثم الصق رده هنا`); }}><I.Copy size={16} />نسخ الطلب</button></div></div>
          <div className="step"><div className="grow"><b>الصق الرد</b>
            <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={pasteFromClipboard}><I.Clipboard size={16} />لصق من الحافظة</button></div></div></div>
        </div>
        <Field label="رد المساعد (أو وصفة مكتوبة)">
          <textarea dir="auto" value={text} onChange={e => doParse(e.target.value)} placeholder="الصق الرد كامل هنا — نتعرف على الوصفة تلقائيًا" />
        </Field>
        {hint === 'coffee' && <div className="issue warning"><I.Info size={18} /><span>هذي بيانات محصول مو وصفة. <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => setNewCoffee(text)}>أضفها كمحصول</button></span></div>}
        {parsed && !parsed.ok && <div className="issue error"><I.Alert size={18} /><span>ما قدرت أقرأ الوصفة. انسخ الطلب من فوق وأرسله لمساعدك، ثم الصق رده كامل.</span></div>}
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('manual')}><I.Pencil size={16} />أو اكتب الإعدادات بنفسك</button>
      </>}
      {mode === 'manual' && <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('paste')}><I.Clipboard size={16} />رجوع للصق من المساعد</button>}

      {mode === 'link' && <>
        {hint && hint !== 'coffee' && <div className="issue okay"><I.Check size={18} /><span>{hint}</span></div>}
        <Field label="الرابط">
          <div className="row">
            <input dir="ltr" inputMode="url" className="grow" value={url} onChange={e => { setUrl(e.target.value); setDupe(null); setImported(null); setImportErr(null); }} placeholder="https://share-h5.xbloom.com/?id=…" style={{ flex: 1 }} />
            <button type="button" className="icon-btn soft" aria-label="لصق من الحافظة" onClick={async () => { try { const u = extractUrl(await navigator.clipboard.readText()); if (u) setUrl(u); else toast('ما لقيت رابط في الحافظة', 'err'); } catch { toast('الصق الرابط يدويًا.', 'err'); } }}><I.Clipboard /></button>
          </div>
        </Field>
        <Field label="اسم مختصر *"><input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} placeholder="مثلًا: وصفة إثيوبيا من Collective" /></Field>
        <Field label="مصدر الوصفة (اختياري)">
          <div className="chips" style={{ margin: '0 0 8px' }}>{SOURCE_CHOICES.map(x => <button key={x} type="button" className="chip" aria-pressed={label === x} onClick={() => setLabel(l => l === x ? '' : x)}>{x}</button>)}</div>
          <input value={label} onChange={e => setLabel(e.target.value)} placeholder="أو اكتب: اسم المحمصة، الخبير…" />
        </Field>
        {isXbloomShare(url) && !imported && <button className="btn primary block" disabled={importBusy} onClick={importFromXbloom}>{importBusy ? <span className="spinner" /> : <><I.Clipboard size={18} />استيراد الإعدادات من xBloom</>}</button>}
        {importErr && <div className="issue error"><I.Alert size={18} /><span>{importErr} تقدر تحفظه كرابط فقط.</span></div>}
        {imported && <div className="issue okay"><I.Check size={18} /><span>استوردنا الإعدادات الفعلية من xBloom. راجعها تحت ثم احفظ.</span></div>}
        {imported?.warnings.map(w => <div key={w} className="issue warning"><I.Info size={18} /><span>{WARN_AR(w)}</span></div>)}
        {!imported && <div className="banner info small"><I.Info size={18} /><span>{isXbloomShare(url) ? 'نقرأ إعدادات الوصفة من xBloom مباشرة (ما يحتاج ربط حساب). إذا تعذر، تقدر تحفظه كبطاقة «رابط فقط».' : 'يُحفظ الرابط كبطاقة تقدر تفتحها وتصنّفها وتشاركها.'} ما نخترع إعدادات ما انقرأت.</span></div>}
      </>}

      {mode === 'ref' && <div className="stack">
        {!coffeeObj ? <div className="banner info small"><I.Info size={18} /><span>{coffees.length ? 'اختر المحصول فوق، ونجهّز لك وصفته من وصفات المحمصة ووصفاتكم وتقييماتكم.' : 'أضف محصولك، ونجهّز لك وصفته.'}</span></div> : <>
          {amountControls}
          {sug && <div className="result">
            <div className="result-line"><span>طحنة <b className="num">{params.grindSize}</b></span><span><b className="num">{Math.round(params.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, params.brewWaterMl))}</b>°</span><span><b className="num">{params.pours.length}</b> صبات</span><span>نسبة <b className="num">1:{cupRatio(params)}</b></span></div>
            <div className={`basis ${sug.basis === 'general' ? 'gen' : ''}`}>{sug.basis === 'general' ? <I.Info size={14} /> : <I.Check size={14} />}<span>{sug.label}</span></div>
            {smart && <div className="basis"><I.Sparkle size={14} /><span className="grow">تعديل ذكي: {smart.reason || 'أبقاها كما هي'}</span><button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => setSmart(null)}>تراجع</button></div>}
          </div>}
          {tasteFold}
          {sug && <details className="fold">
            <summary><span>التفاصيل</span><span className="grow" /><small className="muted">الاسم، المراجع، الصبات</small><I.Chevron size={16} /></summary>
            <div className="stack" style={{ gap: 12, paddingTop: 10 }}>
              <Field label="اسم الوصفة"><input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></Field>
              {sug.refs.length > 0 && <div className="stack" style={{ gap: 6 }}>
                {sug.refs.map(x => <button key={x.recipe.id} className="pick-row" onClick={() => go(`recipe/${x.recipe.id}`)}>
                  <span className="grow" style={{ minWidth: 0 }}><b className="small" dir="auto">{x.recipe.title}</b><span className="small muted">{KIND_AR[x.kind]} · {MATCH_AR[x.level]}</span></span><I.Chevron size={16} />
                </button>)}
              </div>}
              {sug.notes.length > 0 && <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.8 }}>{sug.notes.map(n => <li key={n}>{n}</li>)}</ul>}
              {labOn && !smart && <div className="row" style={{ gap: 8 }}>
                <input className="input grow" dir="auto" value={smartNote} onChange={e => setSmartNote(e.target.value)} maxLength={300} placeholder="ملاحظة للتحسين الذكي (اختياري)" style={{ flex: 1 }} />
                <button className="btn" disabled={smartBusy} onClick={runSmart}>{smartBusy ? <span className="spinner" /> : <><I.Sparkle size={18} />تحسين</>}</button>
              </div>}
              {smartErr && <div className="issue error"><I.Alert size={18} /><span>{smartErr}</span></div>}
              <RecipeEditor value={params} onChange={setParams} />
            </div>
          </details>}
          {sug && hasErrors(issues) && <IssueList issues={issues.filter(x => x.severity === 'error')} />}
          {sug && <button className="link-btn" style={{ alignSelf: 'center' }} disabled={busy || !title.trim() || hasErrors(issues)} onClick={() => saveStructured(false, false)}>احفظها بدون تحضير</button>}
        </>}
      </div>}
    </div>

    {ready && mode !== 'ref' && <div className="card stack">
      <div className="row between"><h3 style={{ margin: 0 }}>{previewing ? 'معاينة الوصفة' : 'الإعدادات'}</h3>{previewing && !hasErrors(issues) && stillMissing.length === 0 && <span className="tag ok"><I.Check size={14} />سليمة</span>}</div>
      <Field label="اسم الوصفة *"><input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></Field>
      {previewing && <>
        <div className={params.mode === 'iced' ? 'grid4' : 'grid3'}>
          <div className="stat"><b className="num">{Number.isFinite(params.doseG) ? params.doseG : '—'}</b><span>غ بن</span></div>
          <div className={`stat ${params.mode === 'iced' ? 'hotw' : ''}`}><b className="num">{Number.isFinite(params.brewWaterMl) ? params.brewWaterMl : '—'}</b><span>{params.mode === 'iced' ? 'مل ماء حار' : 'مل ماء'}</span></div>
          {params.mode === 'iced' && <div className="stat ice"><b className="num">{params.iceG || '—'}</b><span>غ ثلج</span></div>}
          <div className="stat"><b className="num">{params.doseG > 0 && Number.isFinite(params.brewWaterMl) ? `1:${Math.round(cupMl(params) / params.doseG * 10) / 10}` : '—'}</b><span>{params.mode === 'iced' ? 'قوة الكوب' : 'النسبة'}</span></div>
        </div>
        {<div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <div className={`mode-seg ${params.mode === 'iced' ? 'is-iced' : 'is-hot'}`} style={{ flex: 1 }}><Seg value={params.mode} label="حار أو بارد"
            onChange={m => setParams(p => ({ ...p, mode: m, iceG: m === 'iced' ? (p.iceG || Math.max(0, Math.round(p.doseG * 16 - p.brewWaterMl)) || 0) : 0 }))} options={[['hot', 'حار'], ['iced', 'بارد']]} /></div>
          {params.mode === 'iced' && <label className="ice-input"><I.Snow size={16} /><NumInput label="الثلج بالجرام" value={params.iceG} onChange={n => setParams(p => ({ ...p, iceG: Number.isFinite(n) ? Math.max(0, n) : 0 }))} /><span>غ ثلج</span></label>}
        </div>}
        <div className="row wrap small muted" style={{ gap: 12 }}>
          <span>{params.mode === 'iced' ? 'بارد' : 'حار'}</span>
          <span>الطحنة <span className="num">{Number.isFinite(params.grindSize) ? params.grindSize : '—'}</span></span>
          <span>{params.pours.length} صبات</span>
          <span>~<span className="num">{Math.round(c.estTimeS / 6) / 10}</span> د</span>
        </div>
        {stillMissing.length > 0 && <div className="issue error"><I.Alert size={18} /><span>ناقص في الرد: {stillMissing.map(missingLabel).join('، ')}. أكمله تحت — ما نخمّن.</span></div>}
        {!editOpen ? <><IssueList issues={issues} />
          <button className="link-btn" onClick={() => setEditOpen(true)}><I.Pencil size={16} />عرض وتعديل التفاصيل</button></>
          : <RecipeEditor value={params} onChange={setParams} />}
      </>}
      {mode === 'manual' && <RecipeEditor value={params} onChange={setParams} />}
    </div>}

    {mode === 'ours' && pickedOurs && <div className="sticky-cta">
      <button className="btn primary block big" onClick={() => setBrewing(true)}><I.Dripper size={22} />حضّر</button>
    </div>}
    {mode === 'ours' && pickedOurs && <div style={{ height: 88 }} aria-hidden />}
    {brewing && pickedOurs && pickedV && <BrewSheet recipe={pickedOurs} version={pickedV} onClose={() => setBrewing(false)} />}

    {mode === 'ref' && sug && <div className="sticky-cta"><button className="btn primary block big" disabled={busy || !title.trim() || hasErrors(issues)} onClick={() => saveStructured(false, !saveOnly)}>{busy ? <span className="spinner" /> : saveOnly ? 'حفظ الوصفة' : <><I.Dripper size={22} />حضّر</>}</button></div>}
    {mode === 'ref' && sug && <div style={{ height: 88 }} aria-hidden />}
    {mode === 'ref' && (near || dupe) && <div className="card stack">
      {near && <div className="banner info" style={{ display: 'block' }}>
        <b>تشبه وصفة عندكم: «{near.title}»</b>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          {!saveOnly && <button className="btn sm primary" onClick={() => go(`recipe/${near.id}?brew=1`)}><I.Dripper size={16} />حضّر الموجودة</button>}
          <button className="btn sm" disabled={busy} onClick={() => near.retry()}>احفظها كوصفة مختلفة</button>
        </div></div>}
      {dupe?.kind === 'params' && <div className="banner info" style={{ display: 'block' }}><b>فيه وصفة بنفس الإعدادات بالضبط.</b>
        <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={() => go(`recipe/${dupe.id}`)}>افتح الموجودة</button>
          <button className="btn sm primary" disabled={busy} onClick={() => saveStructured(true, !saveOnly)}>احفظها كتجربة جديدة</button></div></div>}
    </div>}
    {mode !== 'ours' && mode !== 'ref' && (ready || mode === 'link') && <div className="card stack">
      {saveOnly && <div>
        <div className="muted small" style={{ marginBottom: 6 }}>وسوم (اختياري)</div>
        <div className="chips" style={{ margin: 0 }}>{[...new Set([...TAG_SUGGESTIONS, ...tags])].map(t =>
          <button key={t} className="chip" aria-pressed={tags.includes(t)} onClick={() => setTags(s => s.includes(t) ? s.filter(x => x !== t) : [...s, t])}>{t}</button>)}</div>
        <input className="input" style={{ marginTop: 8 }} value={tagInput} onChange={e => setTagInput(e.target.value)} placeholder="وسم آخر…" />
      </div>}
      {dupe?.kind === 'link' && <div className="banner err" style={{ alignItems: 'center' }}><span className="grow">هذا الرابط محفوظ من قبل.</span><button className="btn sm" onClick={() => go(`recipe/${dupe.id}`)}>افتحه</button></div>}
      {near && <div className="banner info" style={{ display: 'block' }}>
        <b>تشبه وصفة عندكم: «{near.title}»</b>
        <div className="small" style={{ marginTop: 4 }}>نفس النسبة والطحنة والحرارة تقريبًا.</div>
        <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
          {!saveOnly && <button className="btn sm primary" onClick={() => go(`recipe/${near.id}?brew=1`)}><I.Dripper size={16} />حضّر الموجودة</button>}
          <button className="btn sm" onClick={() => go(`recipe/${near.id}`)}>افتحها</button>
          <button className="btn sm" disabled={busy} onClick={() => near.retry()}>احفظها كوصفة مختلفة</button>
        </div>
      </div>}
      {dupe?.kind === 'params' && <div className="banner info" style={{ display: 'block' }}>
        <b>فيه وصفة بنفس الإعدادات بالضبط.</b>
        <div className="row" style={{ marginTop: 8 }}>
          <button className="btn sm" onClick={() => go(`recipe/${dupe.id}`)}>افتح الموجودة</button>
          <button className="btn sm primary" disabled={busy} onClick={() => saveStructured(true, !saveOnly)}>احفظها كتجربة جديدة</button>
        </div>
      </div>}
      {mode === 'link' && !imported
        ? <button className="btn primary block big" disabled={busy || !title.trim() || !normalizeUrl(url)} onClick={() =>
            create({ title, source_type: 'link', source_url: url.trim(), source_url_norm: normalizeUrl(url), source_label: label || (isXbloomShare(url) ? 'xBloom' : '') })}>{busy ? <span className="spinner" /> : 'حفظ الرابط'}</button>
        : <>
          <button className="btn primary block big" disabled={busy || !title.trim() || hasErrors(issues) || stillMissing.length > 0} onClick={() => saveStructured(false, !saveOnly)}>{busy ? <span className="spinner" /> : saveOnly ? 'حفظ الوصفة' : <><I.Dripper size={22} />حضّر</>}</button>
          {!saveOnly && <button className="link-btn" style={{ alignSelf: 'center' }} disabled={busy || !title.trim() || hasErrors(issues) || stillMissing.length > 0} onClick={() => saveStructured(false, false)}>احفظ فقط</button>}
        </>}
      {ready && (hasErrors(issues) || stillMissing.length > 0) && <p className="muted small center" style={{ margin: 0 }}>صحّح الملاحظات أعلاه قبل الحفظ.</p>}
      {ready && !title.trim() && !hasErrors(issues) && <p className="muted small center" style={{ margin: 0 }}>اكتب اسم الوصفة.</p>}
    </div>}

    <CoffeeForm open={newCoffee !== false} onClose={() => setNewCoffee(false)} initialPaste={newCoffee || undefined}
      onCreated={id => { setCoffee(id); if (hint === 'coffee') { setText(''); setHint(null); } toast('تمت إضافة المحصول واختياره'); }} />
  </>);
}

// ───────────────────────── recipe detail ─────────────────────────
export function RecipeDetail({ id, autoBrew }: { id: string; autoBrew?: boolean }) {
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const r = d.recipes.find(x => x.id === id);
  const v = useVersion(r);
  const [editing, setEditingRaw] = useState<RecipeParams | null>(null);
  const [editRev, setEditRev] = useState(0); // revision the editor was opened on (A04)
  const [tagRev, setTagRev] = useState(0);
  const [brewing, setBrewing] = useState(false);
  const [autoDone, setAutoDone] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // quick brew (from a card or home) starts on my own hot/iced; opening the page shows the recipe as written
  const plan = useBrewView(v?.params, autoBrew ? d.prefs.mode : undefined, prefFor(d.prefs, 'iced').iceShare);   // mode + amount for this brew only (recipe stays as saved)
  const [tagEdit, setTagEdit] = useState<string[] | null>(null);
  const [viewVersion, setViewVersion] = useState<Version | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [rateBrew, setRateBrew] = useState<Brew | null>(null);
  const setEditing = (p: RecipeParams | null) => { if (p && !editing && r) setEditRev(r.revision); setEditingRaw(p); };
  if (!r) return <Empty icon={<I.Search size={28} />} title="الوصفة غير موجودة"><button className="btn" onClick={() => go('recipes')}>رجوع</button></Empty>;
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const parent = r.parent_recipe_id ? d.recipes.find(x => x.id === r.parent_recipe_id) : undefined;
  const versions = d.versions.filter(x => x.recipe_id === r.id).sort((a, b) => b.version_no - a.version_no);
  if (autoBrew && !autoDone && v && !brewing) { setAutoDone(true); setBrewing(true); }
  const by = ratingsByUser(d, r.id);
  const myLast = d.uid ? by[d.uid] : undefined;
  const notMine = !!d.uid && r.created_by !== d.uid;
  const { P, changed } = plan;
  const amountIssues = changed && P ? validate(P).filter(x => x.severity === 'error') : [];
  const myCopyTitle = `${r.title.replace(/ — نسخة .+$/, '')} — نسخة ${d.me?.display_name ?? 'ثانية'}`.slice(0, 120);
  const fav = d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
  const brews = brewsForRecipe(d, r.id);
  const xconn = activeConnection(d, d.uid);
  const xmap = mappingFor(d, v?.id, xconn?.id);
  const canDelete = r.created_by === d.uid || d.isOwner;
  const deleteWarning = () => {
    const ids = new Set(d.brews.filter(b => b.recipe_id === r.id).map(b => b.id));
    const ts = d.tastings.filter(t => ids.has(t.brew_session_id));
    const others = [...new Set(ts.filter(t => t.user_id !== d.uid).map(t => d.profileOf(t.user_id)?.display_name).filter(Boolean))];
    const lines = [`حذف «${r.title}» نهائيًا؟ ما تقدر ترجعها.`];
    if (ids.size) lines.push(`بينحذف معها ${ids.size} تحضير و${ts.length} تقييم${others.length ? ` (منها تقييمات ${others.join('، ')})` : ''}.`);
    if (ids.size) lines.push('البن اللي انخصم من المخزون يبقى مخصوم.');
    if (xmap) lines.push('نسختها في تطبيق xBloom تبقى — احذفها من هناك إذا تبي.');
    return lines.join('\n');
  };
  const importSettings = async () => {
    setImportBusy(true);
    try {
      const res = await xb<ImportResult>({ action: 'import', url: r!.source_url });
      res.warnings.forEach(w => toast(WARN_AR(w)));
      setEditing({ ...blankRecipe(d.prefs), ...importParams(res) });
    } catch (e) { toast(xbMessage(e), 'err'); } finally { setImportBusy(false); }
  };

  /** Tried it before (e.g. from an xBloom link)? Log that past brew — no stock taken — and rate it straight away. */
  const ratePast = () => run(async () => {
    if (!v) return false;
    const eq = d.equipment.find(e => e.is_default) ?? null;
    const { data, error } = await supabase.from('brew_sessions').insert({ household_id: r.household_id, recipe_id: r.id, recipe_version_id: v.id, lot_id: null, dose_g: v.params.doseG,
      equipment_snapshot: { ...(eq ?? {}), brewed: { mode: v.params.mode, doseG: v.params.doseG, brewWaterMl: v.params.brewWaterMl, iceG: v.params.iceG, grindSize: v.params.grindSize, derived: false, past: true } } }).select('*').single();
    if (error) throw error;
    const { error: ce } = await supabase.rpc('confirm_brew', { p_session_id: data.id, p_allow_shortfall: true });
    if (ce) throw ce;
    await d.reload(['brews']);
    setRateBrew({ ...(data as Brew), status: 'brewed' });
    return false;
  });
  const toggleFav = () => run(async () => {
    const { error } = fav ? await supabase.from('favorites').delete().eq('recipe_id', r.id).eq('user_id', d.uid!)
      : await supabase.from('favorites').insert({ user_id: d.uid, recipe_id: r.id, household_id: r.household_id });
    if (error) throw error; await d.reload(['favorites']);
  });
  const saveVersion = (p: RecipeParams) => run(async () => {
    const summary = v ? diffSummary(v.params, p) : (r.source_url && isXbloomShare(r.source_url) ? 'استيراد الإعدادات من xBloom' : 'إضافة الإعدادات');
    const { error } = await supabase.rpc('add_recipe_version', { p_recipe_id: r.id, p_params: canonical(p), p_change_summary: summary, p_expected_revision: editRev });
    if (error) throw error;
    setEditingRaw(null); await d.reload(['recipes', 'versions']);
  }, 'تم حفظ إصدار جديد', e => /conflict/.test((e as Error).message) ? 'عدّل الطرف الآخر الوصفة قبلك. حدّثنا البيانات؛ راجعها وأعد الحفظ.' : arError(e));
  const fork = (p: RecipeParams, t: string) => run(async () => {
    const { data, error } = await supabase.rpc('create_recipe', { p: { title: t, coffee_id: r.coffee_id, tags: r.tags, source_type: 'fork', parent_recipe_id: r.id, params: canonical(p), mode: p.mode, allow_duplicate: true,
      change_summary: v ? diffSummary(v.params, p) : null, equipment_snapshot: v?.equipment_snapshot ?? null } });
    if (error) throw error;
    setEditingRaw(null);
    await d.reload(['recipes', 'versions']); go(`recipe/${data}`);
  }, 'تم إنشاء نسخة جديدة');
  const share = async () => {
    const text = v ? `${recipeToText(v.params, r.title)}${r.source_url ? `\nالمصدر: ${r.source_url}` : ''}` : r.title;
    const res = await shareOrCopy({ title: r.title, text, url: r.kind === 'link_only' ? r.source_url ?? undefined : undefined });
    if (res === 'copied') toast('تم النسخ');
  };
  const action = (icon: ReactNode, label: string, onClick: () => void, disabled = false) =>
    <button className="list-item" style={{ boxShadow: 'none', marginBottom: 0, borderRadius: 0, padding: '12px 4px', borderBottom: 'var(--line)' }} onClick={onClick} disabled={disabled}>
      <span style={{ color: 'var(--primary)' }}>{icon}</span><span className="grow">{label}</span><I.Chevron size={16} className="go" /></button>;

  return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button>
      <h1 className="grow title2" dir="auto">{r.title}</h1>
      <button className="icon-btn" aria-label={fav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'} aria-pressed={fav} onClick={toggleFav} style={{ color: fav ? 'var(--gold)' : undefined }}><I.Star filled={fav} /></button>
      <button className="icon-btn" aria-label="مشاركة" onClick={share}><I.Share /></button>
      <button className="icon-btn" aria-label="خيارات أخرى" onClick={() => setMenuOpen(true)}><I.More /></button></div>

    {/* header: coffee + tags only */}
    <div className="rhead">
      {coffee ? <button className="rcoffee" onClick={() => go(`coffee/${coffee.id}`)}>
        <OriginLine c={coffee} size={15} /><span className="ellipsis" dir="auto">{coffee.name}{coffee.roaster ? <span className="muted"> · {coffee.roaster}</span> : null}</span><I.Chevron size={15} className="go" /></button>
        : <span className="muted small">بدون محصول</span>}
      <div className="rtags">
        {r.tags.map(t => <span key={t}>#{t}</span>)}
        <button type="button" onClick={() => { setTagRev(r.revision); setTagEdit(r.tags); }} aria-label="الوسوم"><I.Plus size={13} />{r.tags.length ? '' : 'وسم'}</button>
      </div>
    </div>

    <div className="card stack">
      {v && P && <BrewPlan orig={v.params} {...plan} P={P} />}
      {v && P && P.mode !== v.params.mode && !amountIssues.length && <button className="link-btn" style={{ alignSelf: 'flex-start' }} disabled={busy}
        onClick={() => fork(P, `${r.title.replace(/ — (بارد|حار)$/, '')} — ${P.mode === 'iced' ? 'بارد' : 'حار'}`.slice(0, 120))}>
        <I.Branch size={16} />احفظها كوصفة {P.mode === 'iced' ? 'باردة' : 'حارة'} مستقلة</button>}
      {!v && <>
        {r.kind === 'link_only' && <div className="banner info small"><I.LinkI size={16} /><span>رابط فقط — الإعدادات ما انقرأت بعد.</span></div>}
        {r.source_url && isXbloomShare(r.source_url) && <button className="btn primary block" disabled={importBusy} onClick={importSettings}>{importBusy ? <span className="spinner" /> : <><I.Clipboard size={18} />استيراد الإعدادات من xBloom</>}</button>}
        {r.source_url && <a className="btn ghost block" href={r.source_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={16} />فتح الرابط</a>}
        <button className={`btn block ${r.source_url && isXbloomShare(r.source_url) ? '' : 'primary'}`} onClick={() => setEditing(blankRecipe(d.prefs))}><I.Pencil size={18} />أضف الإعدادات يدويًا</button></>}
    </div>

    {/* the two of us and this recipe: each name once */}
    <div className="card people">
      {([d.me, d.partner].filter(Boolean) as Profile[]).map(pp => { const t = by[pp.id]; return (
        <div key={pp.id} className="person">
          <Avatar p={pp} lg />
          <div className="grow">
            <div className="row" style={{ gap: 8 }}><b>{pp.id === d.uid ? 'أنت' : pp.display_name}</b>
              <span className={`verdict ${t ? t.verdict : 'none'}`}>{t ? VERDICT_AR[t.verdict] : 'لم تُجرّب'}</span></div>
            {t && (t.descriptors.length > 0 || t.note) && <div className="small muted">{t.descriptors.join('، ')}{t.note ? ` — ${t.note}` : ''}</div>}
          </div>
          {pp.id === d.uid && v && !t && <button className="btn sm" disabled={busy} onClick={ratePast}>جرّبتها؟ قيّمها</button>}
        </div>); })}
      {v && myLast && (() => {
        const fb = feedbackTweak(myLast.descriptors);
        return fb ? <button className="improve" onClick={() => setEditing(applyTweak(v.params, fb.tweak))}><I.Tune size={16} /><span className="grow">حسّنها حسب تقييمك: {fb.notes[0]}</span><I.Chevron size={15} /></button> : null;
      })()}
      <div className="small muted people-foot">{r.created_by === d.uid ? 'أضفتها أنت' : `أضافها ${d.profileOf(r.created_by)?.display_name ?? '—'}`}{brews.length > 0 ? ` · حُضّرت ${brews.length} ${brews.length === 1 ? 'مرة' : 'مرات'}، آخرها ${relTime(brews[0].created_at)}` : ''}</div>
    </div>

    {/* everything technical, closed by default */}
    {v && P && <details className="card more">
      <summary><I.Chevron size={18} />التفاصيل<span className="grow" /><span className="small muted" style={{ fontWeight: 400 }}>{P.pours.length} صبات · ~<span className="num">{Math.round((compute(P).estTimeS) / 6) / 10}</span> د</span></summary>
      <dl className="kv"><dt>الطحنة</dt><dd className="num">{P.grindSize}</dd><dt>سرعة المطحنة</dt><dd><span className="num">{P.grindRpm}</span> دورة/د</dd>
        <dt>المصدر</dt><dd>{r.source_label === 'مقترح من المراجع' || r.source_label === 'وصفة مقترحة' ? 'وصفة مقترحة' : SOURCE_AR[r.source_type] ?? r.source_type}{r.source_url ? <> · <a href={r.source_url} target="_blank" rel="noopener noreferrer">الرابط</a></> : null}</dd>
        <dt>الإصدار</dt><dd>{v.version_no}{xmap ? ` · ${xmap.verified ? 'في xBloom' : 'في xBloom (دون تحقق كامل)'}` : ''}</dd>
        {parent && <><dt>مطوّرة من</dt><dd><a href={`#/recipe/${parent.id}`}>{parent.title}</a></dd></>}</dl>
      {changed && <p className="small muted" style={{ margin: '4px 0 0' }}>هذي قيم التحضير الحالي. الأصل: {v.params.doseG} غ · {v.params.brewWaterMl} مل{v.params.iceG ? ` + ${v.params.iceG} غ ثلج` : ''} · طحنة {v.params.grindSize}.</p>}
      <div className="table-wrap"><table className="pours" style={{ marginTop: 8 }}><thead><tr><th>#</th><th>مل</th><th>°م</th><th>مل/ث</th><th>النمط</th><th>انتظار</th></tr></thead>
        <tbody>{P.pours.map((x, i) => <tr key={i}><td>{i === 0 && P.pours.length > 1 ? 'ترطيب البن' : i + 1}</td><td className="num">{x.volumeMl}</td><td className="num">{x.temperatureC}</td><td className="num">{x.flowMlS}</td><td>{PATTERN_AR[x.pattern]}{x.vibrateBefore || x.vibrateAfter ? <span className="muted"> · رجّ{x.vibrateBefore && !x.vibrateAfter ? ' قبل' : !x.vibrateBefore ? ' بعد' : ''}</span> : null}</td><td><span className="num">{x.pauseAfterS}</span> ث</td></tr>)}</tbody></table></div>
      {v.explanation && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{v.explanation}</p>}
      {versions.length > 1 && <div style={{ marginTop: 8 }}><div className="small muted" style={{ marginBottom: 4 }}>الإصدارات</div>{versions.map(x => (
        <button key={x.id} className="list-item" style={{ boxShadow: 'none', marginBottom: 0, borderRadius: 0, padding: '10px 2px', borderBottom: 'var(--line)' }} onClick={() => setViewVersion(x)}>
          <span className="tag">{x.version_no}</span>
          <span className="grow small">{x.change_summary || 'الإصدار الأول'}<br /><span className="who"><Avatar p={d.profileOf(x.created_by)} />{relTime(x.created_at)}</span></span>
          {x.id === r.current_version_id && <span className="tag ok">الحالي</span>}
        </button>))}</div>}
      <button className="btn block" style={{ marginTop: 10 }} onClick={() => setEditing(v.params)}><I.Pencil size={18} />تعديل الوصفة</button>
    </details>}

    {v && P && <div className="sticky-cta"><button className="btn primary block big" disabled={amountIssues.some(x => x.severity === 'error')} onClick={() => setBrewing(true)}><I.Dripper size={22} />حضّر{changed ? <span style={{ fontWeight: 500 }}>{P.mode !== v.params.mode ? (P.mode === 'iced' ? ' بارد' : ' حار') : ''} · <span className="num">{P.doseG}</span> غ</span> : null}</button></div>}
    {v && <div style={{ height: 88 }} aria-hidden />}

    {rateBrew && <TastingSheet brew={rateBrew} onClose={() => setRateBrew(null)} />}
    <Sheet open={!!editing} onClose={() => setEditingRaw(null)} title={v ? 'تعديل الوصفة' : 'إضافة الإعدادات'}
      footer={editing && <div className="stack">
        {v && <div className="small"><b>ما تغيّر:</b> {diffSummary(v.params, editing)}</div>}
        <div className="row">
          {notMine
            ? <>
              <button className="btn" disabled={busy || hasErrors(validate(editing))} onClick={() => saveVersion(editing)}>إصدار جديد للكل</button>
              <button className="btn primary" disabled={busy || hasErrors(validate(editing))} onClick={() => fork(editing, myCopyTitle)}>نسخة باسمي</button>
            </>
            : <>
              {v && <button className="btn" disabled={busy || hasErrors(validate(editing))} onClick={() => fork(editing, myCopyTitle)}>كنسخة منفصلة</button>}
              <button className="btn primary" disabled={busy || hasErrors(validate(editing))} onClick={() => saveVersion(editing)}>حفظ إصدار جديد</button>
            </>}
        </div>
      </div>}>
      {editing && <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>الحفظ يصنع إصدارًا جديدًا؛ الإصدار السابق وتقييماته تبقى كما هي.</p>
        <RecipeEditor value={editing} onChange={setEditingRaw} />
      </div>}
    </Sheet>

    <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="خيارات">
      <div className="card" style={{ paddingBlock: 4, boxShadow: 'none' }}>
        {v && action(<I.Branch size={20} />, 'نسخة باسمي', () => { setMenuOpen(false); fork(v.params, myCopyTitle); }, busy)}
        {v && action(<I.Copy size={20} />, 'نسخها لمساعد ذكي', async () => { setMenuOpen(false); await copyText(recipeToJson(v.params, r.title)); toast('تم النسخ — الصقها لمساعدك لو تبي يعدّل عليها'); })}
        {action(<I.Tag size={20} />, 'الوسوم', () => { setMenuOpen(false); setTagRev(r.revision); setTagEdit(r.tags); })}
      </div>
    <div className="center stack" style={{ marginTop: 14 }}>
      {!r.archived_at
        ? <button className="link-btn" style={{ color: 'var(--text-2)' }} onClick={() => confirm('أرشفة الوصفة؟ تبقى تقييماتها محفوظة.') && run(async () => { const { error } = await supabase.from('recipes').update({ archived_at: new Date().toISOString() }).eq('id', r.id); if (error) throw error; await d.reload(['recipes']); go('recipes'); }, 'تمت الأرشفة')}><I.Archive size={16} />أرشفة الوصفة</button>
        : <button className="link-btn" onClick={() => run(async () => { const { error } = await supabase.from('recipes').update({ archived_at: null }).eq('id', r.id); if (error) throw error; await d.reload(['recipes']); }, 'تمت الاستعادة')}><I.Undo size={16} />استعادة</button>}
      {canDelete
        ? <button className="link-btn" style={{ color: 'var(--danger)' }} disabled={busy} onClick={() => confirm(deleteWarning()) && run(async () => {
            const { error } = await supabase.rpc('delete_recipe', { p_recipe_id: r.id }); if (error) throw error;
            await d.reload(['recipes', 'versions', 'favorites', 'xbloomMappings']); go('recipes');
          }, 'حُذفت الوصفة')}><I.Trash size={16} />حذف الوصفة نهائيًا</button>
        : <p className="small muted" style={{ margin: 0 }}>الحذف لصاحب الوصفة أو منشئ المنزل.</p>}
    </div>

    </Sheet>

    <Sheet open={tagEdit !== null} onClose={() => setTagEdit(null)} title="الوسوم"
      footer={<button className="btn primary block big" disabled={busy} onClick={() => run(async () => {
        const { data, error } = await supabase.from('recipes').update({ tags: (tagEdit ?? []).slice(0, 8) }).eq('id', r.id).eq('revision', tagRev).select('id');
        if (error) throw error; if (!data?.length) throw new Error('conflict');
        setTagEdit(null); await d.reload(['recipes']);
      }, 'تم الحفظ')}>حفظ</button>}>
      <TagPicker value={tagEdit ?? []} onChange={setTagEdit} />
    </Sheet>

    <Sheet open={!!viewVersion} onClose={() => setViewVersion(null)} title={`الإصدار ${viewVersion?.version_no ?? ''}`}
      footer={viewVersion && viewVersion.id !== r.current_version_id && <button className="btn block" onClick={() => { const p = viewVersion.params; setViewVersion(null); setEditing(p); }}>استخدمه كأساس لإصدار جديد</button>}>
      {viewVersion && <pre className="code" dir="rtl" style={{ direction: 'rtl', textAlign: 'right', fontSize: 14 }}>{recipeToText(viewVersion.params)}</pre>}
    </Sheet>

    {brewing && v && <BrewSheet recipe={r} version={v} params={changed && P ? P : undefined} onClose={() => setBrewing(false)} />}
  </>);
}

export function TagPicker({ value, onChange }: { value: string[]; onChange: (t: string[]) => void }) {
  const d = useStore();
  const [extra, setExtra] = useState('');
  const pool = [...new Set([...TAG_SUGGESTIONS, ...d.recipes.flatMap(r => r.tags), ...value])];
  return <div className="stack">
    <div className="chips" style={{ margin: 0 }}>{pool.map(t => <button key={t} className="chip" aria-pressed={value.includes(t)} onClick={() => onChange(value.includes(t) ? value.filter(x => x !== t) : [...value, t])}>{t}</button>)}</div>
    <div className="row"><input className="input grow" style={{ flex: 1 }} value={extra} onChange={e => setExtra(e.target.value)} placeholder="وسم جديد…" />
      <button className="btn" disabled={!extra.trim()} onClick={() => { onChange([...new Set([...value, extra.trim()])]); setExtra(''); }}>إضافة</button></div>
  </div>;
}
