import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase, type Recipe, type Version } from '../lib/supabase';
import { useStore } from '../lib/store';
import { activeLot, brewsForRecipe, daysSince, isSuccess, ratingsByUser, sharedTaste, rankRecipesForCoffee, suggestCoffee, relTime, VERDICT_AR, VERDICT_SCORE } from '../lib/insights';
import { arError, duplicateId } from '../lib/errors';
import { blankRecipe, canonical, compute, diffSummary, hasErrors, nearlySame, PATTERN_AR, scaleToDose, SAFE, validate, type RecipeParams } from '../domain/recipe';
import { extractUrl, isXbloomShare, missingLabel, normalizeUrl, parseRecipe, requestTemplate, type ParseResult } from '../domain/parse';
import { looksLikeCoffee } from '../domain/coffeeParse';
import { recipeToJson, recipeToText } from '../domain/format';
import { Avatar, Empty, Field, Seg, Sheet, Who, back, copyText, go, shareOrCopy, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { IssueList, NumInput, RecipeEditor } from './RecipeEditor';
import { BrewSheet } from './Brew';
import { OriginLine } from '../ui/Origin';
import { CoffeeForm, Thumb } from './Coffees';
import { coffeeHaystack, haystack, matches } from '../domain/search';
import { activeConnection, mappingFor, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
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
  const brewRecipe = new Map(d.brews.map(b => [b.id, b.recipe_id]));
  const tastings: RefTasting[] = d.tastings.flatMap(t => { const rid = brewRecipe.get(t.brew_session_id); return rid ? [{ recipe_id: rid, user_id: t.user_id, verdict: t.verdict, descriptors: t.descriptors, created_at: t.created_at }] : []; });
  return suggest({ target, coffees: d.coffees, recipes, tastings, uid: d.uid ?? '', doseG, goal, ...opts });
}

/** Template context: selected coffee + my defaults + household tools. */
export function useTemplate() {
  const d = useStore();
  return (coffeeId?: string, goal?: string, dose?: number) => {
    const c = d.coffees.find(x => x.id === coffeeId);
    const g = ((GOALS as readonly string[]).includes(goal ?? '') ? goal : 'متوازنة') as Goal;
    const s = c ? suggestFor(d, c.id, dose ?? d.prefs.doseG, g) : null;
    const lot = c ? activeLot(d, c.id) : undefined;
    const eq = d.equipment.find(e => e.is_default);
    return requestTemplate({
      coffee: c ? { ...c, roastAgeDays: daysSince(lot?.roast_date) } : undefined,
      doseG: s?.params.doseG ?? dose ?? d.prefs.doseG, brewWaterMl: s?.params.brewWaterMl ?? (dose ? Math.round(dose * d.prefs.brewWaterMl / d.prefs.doseG) : d.prefs.brewWaterMl),
      mode: d.prefs.mode, goal, filter: eq?.filter, water: eq?.water,
      reference: s && s.basis !== 'general' ? { label: s.label, params: s.params } : undefined,
    });
  };
}

export function RecipeCard({ r, hint }: { r: Recipe; hint?: string }) {
  const d = useStore();
  const v = useVersion(r);
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const by = ratingsByUser(d, r.id);
  const fav = d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
  const c = v ? compute(v.params) : null;
  const Icon = r.kind === 'link_only' ? I.LinkI : r.mode === 'iced' ? I.Ice : I.Cup;
  return (
    <button className="rcard" onClick={() => go(`recipe/${r.id}`)}>
      <div className="top">
        <div className={`ic ${r.kind === 'link_only' ? 'link' : ''}`}><Icon size={22} /></div>
        <div className="grow">
          <div className="row between"><span className="title ellipsis">{r.title}</span>{fav && <I.Star size={16} filled className="fav-star" aria-label="مفضلة" />}</div>
          <div className="meta row" style={{ gap: 6, minWidth: 0 }}>{coffee ? <><OriginLine c={coffee} size={14} /><span className="ellipsis" dir="auto">{[coffee.name, coffee.roaster].filter(Boolean).join(' · ')}</span></> : 'بدون محصول'}</div>
          {v && c ? <div className="specs">
            <span className="spec"><span className="num">{v.params.doseG}</span> غ</span>
            <span className="spec"><span className="num">{v.params.brewWaterMl}</span> مل</span>
            <span className="spec num">1:{c.ratio}</span>
            <span className={`spec ${v.params.mode === 'iced' ? 'iced' : 'hot'}`}>{v.params.mode === 'iced' ? <><I.Snow size={12} /> بارد</> : <><I.Flame size={12} /> حار</>}</span>
          </div> : r.kind === 'link_only' && <div className="specs"><span className="tag warn">رابط فقط — الإعدادات غير مستوردة</span></div>}
        </div>
      </div>
      <div className="foot">
        <Who p={d.profileOf(r.created_by)} />
        <span className="grow" />
        {Object.entries(by).map(([u, t]) => <span key={u} className="rating"><Avatar p={d.profileOf(u)} /><i className={`dot ${t.verdict}`} />{VERDICT_AR[t.verdict]}</span>)}
        {Object.keys(by).length === 0 && r.kind === 'structured' && <span className="rating">لم تُجرّب</span>}
      </div>
      {d.uid && d.partner && Object.keys(by).length > 0 && (() => {
        const s = sharedTaste(d, r.id, d.uid, d.partner?.id);
        const pn = d.partner?.display_name ?? 'الطرف الآخر';
        const txt = { both: 'تعجبكم الاثنين', me: by[d.partner!.id] ? `تعجبك، و${pn} تبيها بشكل ثاني` : `تعجبك — ما جربها ${pn}`, partner: by[d.uid] ? `تعجب ${pn}، وأنت تبيها بشكل ثاني` : `تعجب ${pn} — ما جربتها`, fix: 'تحتاج تعديل', mixed: 'مقبولة', untried: '' }[s];
        return txt ? <div className={`shared ${s}`}>{s === 'both' && <I.Check size={14} />}{txt}</div> : null;
      })()}
      {(hint || r.tags.length > 0) && <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
        {r.tags.slice(0, 4).map(t => <span key={t} className="tag">{t}</span>)}
        {hint && <span className="small muted">{hint}</span>}
      </div>}
    </button>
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
      <div className="chips scroll hscroll" role="radiogroup" aria-label="عرض">
        {([['all', 'الكل'], ['fav', 'المفضلة'], ['me', 'تعجبني'], ...(d.partner ? [['both', 'تعجبنا الاثنين'], ['partner', `تعجب ${partnerName ?? 'الطرف الآخر'}`]] : []), ['fix', 'تحتاج تعديل'], ['untried', 'ما جربناها']] as [Taste, string][]).map(([k, l]) =>
          <button key={k} className={`chip ${k === 'fav' ? 'fav' : ''}`} role="radio" aria-checked={taste === k} aria-pressed={taste === k} onClick={() => setTaste(k)}>
            {k === 'fav' && <I.Star size={16} filled={taste === 'fav'} />}{l}</button>)}
      </div>
      <div className="row between" style={{ margin: '10px 0 12px', gap: 10 }}>
        <div className="temp-seg" role="radiogroup" aria-label="حار أو بارد">
          <button role="radio" aria-checked={mode === 'all'} aria-pressed={mode === 'all'} onClick={() => setMode('all')}>الكل</button>
          <button className="hot" role="radio" aria-checked={mode === 'hot'} aria-pressed={mode === 'hot'} onClick={() => setMode('hot')}><I.Flame size={16} />حار</button>
          <button className="iced" role="radio" aria-checked={mode === 'iced'} aria-pressed={mode === 'iced'} onClick={() => setMode('iced')}><I.Snow size={16} />بارد</button>
        </div>
        <span className="muted small" style={{ textAlign: 'end' }}>{list.length} وصفة{filtered && <><br /><button className="link-btn" style={{ minHeight: 0, padding: 0, fontSize: 13 }} onClick={() => { setQ(''); setTaste('all'); setMode('all'); }}>مسح الفلاتر</button></>}</span>
      </div>
    </>}
    {list.length === 0
      ? (d.recipes.length === 0
        ? <Empty icon={<I.Book size={28} />} title="مكتبة الوصفات فاضية" text="الصق وصفة من مساعدك، أو احفظ رابط، أو اكتبها بنفسك."><button className="btn primary" onClick={() => go('recipes/new')}><I.Plus size={18} />أضف أول وصفة</button></Empty>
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
  const oursFor = (cid: string) => cid && d.uid ? rankRecipesForCoffee(d, d.uid, cid).filter(x => x.recipe.current_version_id) : [];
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
  const [brewMode, setBrewMode] = useState<'hot' | 'iced'>(() => initialBrew === 'iced' ? 'iced' : initialBrew === 'hot' ? 'hot' : d.prefs.mode);
  const [strength, setStrength] = useState<-1 | 0 | 1>(() => (initialStrength === 1 || initialStrength === -1 ? initialStrength : 0));
  const [smart, setSmart] = useState<{ tweak: SmartTweak; reason: string } | null>(null);
  const [smartNote, setSmartNote] = useState('');
  const [smartBusy, setSmartBusy] = useState(false);
  const [smartErr, setSmartErr] = useState<string | null>(null);
  const [refDose, setRefDose] = useState<number>(() => initialDose && Number.isFinite(initialDose) ? initialDose : d.prefs.doseG);
  const [title, setTitle] = useState('');
  const [coffee, setCoffee] = useState(startCoffee);
  const [bagFiles, setBagFiles] = useState<File[] | null>(null);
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

  const importFromXbloom = async () => {
    setImportBusy(true); setImportErr(null);
    try {
      const r = await xb<ImportResult>({ action: 'import', url: url.trim() });
      const base = blankRecipe({ mode: 'hot' });
      setParams({ ...base, ...r.params, pours: r.params.pours.map(x => ({ ...x, pattern: (['spiral', 'circular', 'centered'].includes(x.pattern) ? x.pattern : '') as never })) });
      if (!title.trim()) setTitle(r.title);
      setImported({ url: url.trim(), warnings: r.warnings });
      setParsed({ ok: true, format: 'json', params: r.params, missing: [], notes: [] });
      setEditOpen(false);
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
  const pickedOurs = mode === 'ours' ? (ours.find(x => x.recipe.id === pick) ?? ours[0])?.recipe : undefined;
  const pickedV = pickedOurs ? d.versions.find(v => v.id === pickedOurs.current_version_id) : undefined;
  useEffect(() => { if (mode === 'ours' && !ours.length) setMode('ref'); else if (mode === 'ref' && ours.length && !saveOnly && !initialMode && coffeeTouched.current) setMode('ours'); setPick(null); },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coffee]);

  // reference-based suggestion: computed locally from what the house saved — instant, no network, no AI
  const sug = useMemo(() => mode === 'ref' && coffeeObj
    ? suggestFor(d, coffeeObj.id, refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max ? refDose : d.prefs.doseG, goal, { mode: brewMode, strength }) : null,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [mode, coffeeObj, d.recipes, d.versions, d.brews, d.tastings, d.coffees, d.uid, d.prefs.doseG, refDose, goal, brewMode, strength]);
  // re-apply only when the suggestion itself changes, so unrelated live updates never wipe manual edits
  const sugKey = sug ? `${coffeeObj?.id}|${sug.label}|${JSON.stringify(sug.params)}|${JSON.stringify(smart)}` : '';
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
    if (!sug || !coffeeObj) return;
    setParams(smart ? applyTweak(sug.params, smart.tweak) : sug.params); setParsed(null); setEditOpen(false); setDupe(null);
    const t = `${coffeeObj.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()} — ${goal === 'متوازنة' ? 'مقترح' : goal}`;
    if (!title.trim() || title === autoTitle) { setTitle(t); setAutoTitle(t); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugKey]);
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

    <label className="snap-bag">
      <span className="ico"><I.Camera size={24} /></span>
      <span className="grow"><b>صوّر كيس البن</b><small>{labOn ? 'نقرأ بياناته ونقترح لك وصفة مباشرة' : 'نضيفه لمحاصيلكم ونقترح له وصفة'}</small></span>
      <I.Chevron size={18} />
      <input type="file" accept="image/*" onChange={e => { const f = [...(e.target.files ?? [])].filter(x => x.type.startsWith('image/')); e.target.value = ''; if (f.length) setBagFiles(f); }} />
    </label>

    <div className="card stack">
      <div className="hscroll lab-coffees" role="radiogroup" aria-label="المحصول">
        {coffees.map(cf => <button key={cf.id} role="radio" aria-checked={coffee === cf.id} className="lab-coffee" onClick={() => { coffeeTouched.current = true; setCoffee(x => saveOnly && x === cf.id ? '' : cf.id); }}>
          <Thumb c={cf} size="xs" />
          <OriginLine c={cf} size={14} />
          <span className="cname" dir="auto">{cf.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()}</span>
          <span className="croaster ellipsis" dir="auto">{cf.roaster || 'محمصة غير محددة'}</span>
        </button>)}
        <button className="lab-coffee add" onClick={() => setNewCoffee('')}><span className="plus"><I.Plus size={22} /></span><span>محصول جديد</span></button>
      </div>

      <div className="src-seg"><Seg value={mode === 'manual' ? 'paste' : mode} onChange={v => setMode(v as AddMode)} label="مصدر الوصفة"
        options={[...(ours.length && !saveOnly ? [['ours', 'وصفاتنا']] : []), ['ref', 'وصفة مقترحة'], ['link', 'رابط'], ['paste', 'مساعد']] as [string, string][]} /></div>

      {mode === 'ours' && <div className="stack" style={{ gap: 8 }}>
        {ours.map((x, i) => {
          const on = (pick ?? ours[0]?.recipe.id) === x.recipe.id;
          return <button key={x.recipe.id} role="radio" aria-checked={on} className={`pick-row ${on ? 'on' : ''}`} onClick={() => setPick(x.recipe.id)}>
            <span className="dot" /><span className="grow" style={{ minWidth: 0 }}><b className="ellipsis" dir="auto">{x.recipe.title}</b>
              {(() => { const pv = d.versions.find(v => v.id === x.recipe.current_version_id)?.params; return pv ? <span className="small"><span className="num">{pv.doseG}</span> غ · <span className="num">{pv.brewWaterMl}</span> مل · <span className="num">1:{Math.round(pv.brewWaterMl / pv.doseG * 10) / 10}</span> · {pv.mode === 'iced' ? 'بارد' : 'حار'}</span> : null; })()}
              <span className="small muted">{i === 0 ? `الأنسب لك — ${x.why}` : x.why}</span></span>
          </button>;
        })}
      </div>}

      {mode === 'paste' && <>
        <div className="steps">
          <div className="step"><div className="grow"><b>انسخ الطلب وأرسله لمساعدك</b><div className="small muted">{coffeeObj ? `فيه بيانات «${coffeeObj.name}» وإعداداتك (${d.prefs.doseG} غ / ${d.prefs.brewWaterMl} مل).` : `فيه إعداداتك (${d.prefs.doseG} غ / ${d.prefs.brewWaterMl} مل). اختر محصول فوق عشان نضيف بياناته.`}</div>
            <button className="btn sm" style={{ marginTop: 8 }} onClick={async () => { await copyText(tpl(coffee || undefined)); toast('تم نسخ الطلب — أرسله لمساعدك ثم الصق رده هنا'); }}><I.Copy size={16} />نسخ الطلب</button></div></div>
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
        {!coffeeObj ? <div className="banner info small"><I.Info size={18} /><span>{coffees.length ? 'اختر المحصول فوق، ونجهّز لك وصفة من وصفات المحمصة ووصفاتكم وتقييماتكم.' : 'أضف محصولك من «محصول جديد» فوق، ونجهّز لك وصفته.'}</span></div> : <>
          <Field label="كمية البن (غ)">
            <div className="row">
              <button type="button" className="icon-btn soft" aria-label="أقل" onClick={() => setRefDose(x => Math.max(SAFE.doseG.min, Math.round((Number.isFinite(x) ? x : d.prefs.doseG) - 1)))}><I.Minus /></button>
              <div className="grow" style={{ flex: 1 }}><NumInput label="كمية البن" value={refDose} onChange={setRefDose} /></div>
              <button type="button" className="icon-btn soft" aria-label="أكثر" onClick={() => setRefDose(x => Math.min(SAFE.doseG.max, Math.round((Number.isFinite(x) ? x : d.prefs.doseG) + 1)))}><I.Plus /></button>
            </div>
            {sug && <div className="small muted" style={{ marginTop: 6 }}>الماء <b className="num">{sug.params.brewWaterMl}</b> مل · النسبة 1:{Math.round(sug.params.brewWaterMl / sug.params.doseG * 10) / 10}{!(refDose >= SAFE.doseG.min && refDose <= SAFE.doseG.max) && ` — اكتب كمية بين ${SAFE.doseG.min} و${SAFE.doseG.max}`}</div>}
          </Field>
          <div className="grid2">
            <Seg value={brewMode} onChange={setBrewMode} options={[['hot', 'حار'], ['iced', 'بارد']]} />
            <Seg value={String(strength)} onChange={(v: string) => setStrength(Number(v) as -1 | 0 | 1)} options={[['-1', 'أخف'], ['0', 'عادي'], ['1', 'أقوى']]} />
          </div>
          <div>
            <div className="muted small" style={{ marginBottom: 6 }}>الهدف</div>
            <div className="chips" style={{ margin: 0 }}>{GOALS.map(g => <button key={g} className="chip" aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}</div>
          </div>
          {sug && <>
            <div className={`issue ${sug.basis === 'general' ? 'warning' : 'okay'}`}>{sug.basis === 'general' ? <I.Info size={18} /> : <I.Check size={18} />}<span>{sug.label}</span></div>
            {sug.refs.length > 0 && <div className="stack" style={{ gap: 6 }}>
              {sug.refs.map(x => <button key={x.recipe.id} className="row between card flat" style={{ textAlign: 'start', padding: '10px 12px' }} onClick={() => go(`recipe/${x.recipe.id}`)}>
                <span className="grow" style={{ minWidth: 0 }}><b className="small" dir="auto">{x.recipe.title}</b><div className="small muted">{KIND_AR[x.kind]} · {MATCH_AR[x.level]}</div></span><I.Chevron size={16} />
              </button>)}
            </div>}
            {sug.notes.length > 0 && <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.8 }}>{sug.notes.map(n => <li key={n}>{n}</li>)}</ul>}
            {labOn && <div className="smart stack" style={{ gap: 8 }}>
              {smart
                ? <div className="issue okay"><I.Sparkle size={18} /><span className="grow">تعديل ذكي: {smart.reason || 'أبقاها كما هي'}</span><button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => setSmart(null)}>تراجع</button></div>
                : <>
                  <div className="field" style={{ margin: 0 }}><input dir="auto" value={smartNote} onChange={e => setSmartNote(e.target.value)} maxLength={300} placeholder="ملاحظة (اختياري): حسيتها مسطحة…" /></div>
                  <button className="btn block" disabled={smartBusy} onClick={runSmart}>{smartBusy ? <span className="spinner" /> : <><I.Sparkle size={18} />تحسين ذكي</>}</button>
                </>}
              {smartErr && <div className="issue error"><I.Alert size={18} /><span>{smartErr}</span></div>}
            </div>}
            {sug.basis !== 'reference' && <p className="small muted" style={{ margin: 0 }}>عندك وصفة المحمصة أو رابط xBloom؟ احفظه من «رابط» ويصير الأساس للاقتراح.</p>}
          </>}
        </>}
      </div>}
    </div>

    {ready && <div className="card stack">
      <div className="row between"><h3 style={{ margin: 0 }}>{previewing ? 'معاينة الوصفة' : 'الإعدادات'}</h3>{previewing && !hasErrors(issues) && stillMissing.length === 0 && <span className="tag ok"><I.Check size={14} />سليمة</span>}</div>
      <Field label="اسم الوصفة *"><input value={title} onChange={e => setTitle(e.target.value)} maxLength={120} /></Field>
      {previewing && <>
        <div className="grid3">
          <div className="stat"><b className="num">{Number.isFinite(params.doseG) ? params.doseG : '—'}</b><span>غ بن</span></div>
          <div className="stat"><b className="num">{Number.isFinite(params.brewWaterMl) ? params.brewWaterMl : '—'}</b><span>مل ماء</span></div>
          <div className="stat"><b className="num">{c.ratio ? `1:${c.ratio}` : '—'}</b><span>النسبة</span></div>
        </div>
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

    {mode === 'ours' && ours.length > 0 && <div className="sticky-cta">
      <button className="btn primary block big" onClick={() => setBrewing(true)}><I.Cup size={22} />حضّر</button>
    </div>}
    {mode === 'ours' && ours.length > 0 && <div style={{ height: 76 }} aria-hidden />}
    {brewing && pickedOurs && pickedV && <BrewSheet recipe={pickedOurs} version={pickedV} onClose={() => setBrewing(false)} />}

    {mode !== 'ours' && (ready || mode === 'link') && <div className="card stack">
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
          {!saveOnly && <button className="btn sm primary" onClick={() => go(`recipe/${near.id}?brew=1`)}><I.Cup size={16} />حضّر الموجودة</button>}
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
          <button className="btn primary block big" disabled={busy || !title.trim() || hasErrors(issues) || stillMissing.length > 0} onClick={() => saveStructured(false, !saveOnly)}>{busy ? <span className="spinner" /> : saveOnly ? 'حفظ الوصفة' : <><I.Cup size={22} />حضّر</>}</button>
          {!saveOnly && <button className="link-btn" style={{ alignSelf: 'center' }} disabled={busy || !title.trim() || hasErrors(issues) || stillMissing.length > 0} onClick={() => saveStructured(false, false)}>احفظ فقط</button>}
        </>}
      {ready && (hasErrors(issues) || stillMissing.length > 0) && <p className="muted small center" style={{ margin: 0 }}>صحّح الملاحظات أعلاه قبل الحفظ.</p>}
      {ready && !title.trim() && !hasErrors(issues) && <p className="muted small center" style={{ margin: 0 }}>اكتب اسم الوصفة.</p>}
    </div>}

    <CoffeeForm open={!!bagFiles} onClose={() => setBagFiles(null)} initialPhotos={bagFiles ?? undefined} saveLabel={saveOnly ? 'حفظ المحصول' : 'احفظ واقترح وصفة'}
      onCreated={id => { coffeeTouched.current = false; setCoffee(id); if (!saveOnly) setMode('ref'); }} />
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
  const [dose, setDose] = useState<number | null>(null);   // amount for this brew only (recipe stays as saved)
  const [water, setWater] = useState<number | null>(null);
  const [tagEdit, setTagEdit] = useState<string[] | null>(null);
  const [viewVersion, setViewVersion] = useState<Version | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const setEditing = (p: RecipeParams | null) => { if (p && !editing && r) setEditRev(r.revision); setEditingRaw(p); };
  if (!r) return <Empty icon={<I.Search size={28} />} title="الوصفة غير موجودة"><button className="btn" onClick={() => go('recipes')}>رجوع</button></Empty>;
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const parent = r.parent_recipe_id ? d.recipes.find(x => x.id === r.parent_recipe_id) : undefined;
  const versions = d.versions.filter(x => x.recipe_id === r.id).sort((a, b) => b.version_no - a.version_no);
  if (autoBrew && !autoDone && v && !brewing) { setAutoDone(true); setBrewing(true); }
  const by = ratingsByUser(d, r.id);
  const myLast = d.uid ? by[d.uid] : undefined;
  const notMine = !!d.uid && r.created_by !== d.uid;
  // amount for this brew: grams ↔ water move together at the recipe's ratio; everything else scales with them
  const ratio = v ? v.params.brewWaterMl / v.params.doseG : 16;
  const targetDose = dose ?? (water != null ? Math.round((water / ratio) * 10) / 10 : null);
  const P: RecipeParams | null = v ? (targetDose != null && targetDose > 0 && targetDose !== v.params.doseG ? scaleToDose(v.params, targetDose) : v.params) : null;
  const changed = !!v && !!P && P !== v.params;
  const amountIssues = changed && P ? validate(P).filter(x => x.severity === 'error' || x.field === 'doseG') : [];
  const setAmount = (a: { dose?: number; water?: number }) => {
    if (a.dose != null) { setDose(Math.max(SAFE.doseG.min, Math.min(SAFE.doseG.max, Math.round(a.dose * 10) / 10))); setWater(null); }
    else if (a.water != null) { const w = Math.max(Math.round(SAFE.doseG.min * ratio), Math.min(Math.round(SAFE.doseG.max * ratio), a.water)); setWater(w); setDose(null); }
  };
  const myCopyTitle = `${r.title.replace(/ — نسخة .+$/, '')} — نسخة ${d.me?.display_name ?? 'ثانية'}`.slice(0, 120);
  const fav = d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
  const brews = brewsForRecipe(d, r.id);
  const c = v ? compute(v.params) : null;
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
      setEditing({ ...blankRecipe(d.prefs), ...res.params, pours: res.params.pours.map(x => ({ ...x, pattern: (['spiral', 'circular', 'centered'].includes(x.pattern) ? x.pattern : '') as never })) });
    } catch (e) { toast(xbMessage(e), 'err'); } finally { setImportBusy(false); }
  };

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

    <div className="card stack">
      <div className="row wrap" style={{ gap: 6 }}>
        {r.mode && <span className={`spec ${r.mode === 'iced' ? 'iced' : 'hot'}`}>{r.mode === 'iced' ? <><I.Snow size={12} /> بارد</> : <><I.Flame size={12} /> حار</>}</span>}
        <span className="tag">{r.source_label === 'مقترح من المراجع' || r.source_label === 'وصفة مقترحة' ? 'وصفة مقترحة' : SOURCE_AR[r.source_type] ?? r.source_type}</span>
        {r.kind === 'link_only' && <span className="tag warn">رابط فقط — الإعدادات غير مستوردة</span>}
        {v && <span className="tag">الإصدار {v.version_no}</span>}
        {xmap && <span className={`tag ${xmap.verified ? 'ok' : 'warn'}`}><I.LinkI size={12} />{xmap.verified ? 'في xBloom' : 'في xBloom (دون تحقق كامل)'}</span>}
      </div>
      {coffee ? <button className="list-item" style={{ boxShadow: 'none', background: 'var(--bg)', marginBottom: 0, padding: 8 }} onClick={() => go(`coffee/${coffee.id}`)}>
        <OriginLine c={coffee} size={16} /><span className="grow" dir="auto" style={{ minWidth: 0, lineHeight: 1.4 }}>{coffee.name}{coffee.roaster ? <span className="muted"> — {coffee.roaster}</span> : null}</span><I.Chevron size={16} className="go" /></button>
        : <span className="muted small">بدون محصول</span>}
      <div className="row wrap" style={{ gap: 6 }}>
        {r.tags.map(t => <span key={t} className="tag">{t}</span>)}
        <button className="chip sm" onClick={() => { setTagRev(r.revision); setTagEdit(r.tags); }}><I.Plus size={14} />{r.tags.length ? 'وسوم' : 'وسم'}</button>
      </div>
      <Who p={d.profileOf(r.created_by)} prefix="أضافها " />
      {parent && <span className="small muted">مطوّرة من <a href={`#/recipe/${parent.id}`}>{parent.title}</a></span>}
      {r.source_url && <a className="btn ghost sm" href={r.source_url} target="_blank" rel="noopener noreferrer"><I.LinkI size={16} />فتح الرابط الأصلي{r.source_label ? ` (${r.source_label})` : ''}</a>}

      {v && c && P && <div className="amount">
        <div className="amount-row"><span className="lbl">البن</span>
          <button className="icon-btn soft" aria-label="بن أقل" onClick={() => setAmount({ dose: Math.max(SAFE.doseG.min, Math.round(P.doseG) - 1) })}><I.Minus /></button>
          <div className="val"><NumInput label="البن بالجرام" value={P.doseG} onChange={n => Number.isFinite(n) && setAmount({ dose: n })} /><span>غ</span></div>
          <button className="icon-btn soft" aria-label="بن أكثر" onClick={() => setAmount({ dose: Math.min(SAFE.doseG.max, Math.round(P.doseG) + 1) })}><I.Plus /></button></div>
        <div className="amount-row"><span className="lbl">الماء</span>
          <button className="icon-btn soft" aria-label="ماء أقل" onClick={() => setAmount({ water: Math.round(P.brewWaterMl / 10) * 10 - 10 })}><I.Minus /></button>
          <div className="val"><NumInput label="الماء بالملّي" value={P.brewWaterMl} onChange={n => Number.isFinite(n) && setAmount({ water: n })} /><span>مل</span></div>
          <button className="icon-btn soft" aria-label="ماء أكثر" onClick={() => setAmount({ water: Math.round(P.brewWaterMl / 10) * 10 + 10 })}><I.Plus /></button></div>
        <div className="row between small muted"><span>النسبة ثابتة <span className="num">1:{c.ratio}</span></span>
          {changed && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => { setDose(null); setWater(null); }}><I.Undo size={14} />الأصل</button>}</div>
        {changed && <div className="small" style={{ color: 'var(--primary)' }}>لهذا التحضير فقط — الوصفة المحفوظة ما تتغير.</div>}
        {amountIssues.length > 0 && <IssueList issues={amountIssues} />}
      </div>}
      {P && P.mode === 'iced' && <div className="banner info small"><I.Ice size={18} /><span>أضف بنفسك: ثلج <span className="num">{P.iceG}</span> غ{P.postBrewWaterMl ? <> + ماء <span className="num">{P.postBrewWaterMl}</span> مل</> : null}.</span></div>}

      {v
        ? null
        : <>{r.source_url && isXbloomShare(r.source_url) && <button className="btn primary block" disabled={importBusy} onClick={importSettings}>{importBusy ? <span className="spinner" /> : <><I.Clipboard size={18} />استيراد الإعدادات من xBloom</>}</button>}
          <button className={`btn block ${r.source_url && isXbloomShare(r.source_url) ? '' : 'primary'}`} onClick={() => setEditing(blankRecipe(d.prefs))}><I.Pencil size={18} />أضف الإعدادات يدويًا</button></>}

      {v && <details className="more"><summary><I.Chevron size={18} />الطحنة والصبات<span className="grow" /><span className="small muted" style={{ fontWeight: 400 }}>طحنة <span className="num">{v.params.grindSize}</span> · {v.params.pours.length} صبات</span></summary>
        <dl className="kv"><dt>الطحنة</dt><dd className="num">{v.params.grindSize}</dd><dt>سرعة المطحنة</dt><dd><span className="num">{v.params.grindRpm}</span> دورة/د</dd><dt>الزمن</dt><dd>~<span className="num">{Math.round((c?.estTimeS ?? 0) / 6) / 10}</span> د تقريبًا</dd></dl>
        <div className="table-wrap"><table className="pours" style={{ marginTop: 8 }}><thead><tr><th>#</th><th>مل</th><th>°م</th><th>مل/ث</th><th>النمط</th><th>انتظار</th></tr></thead>
          <tbody>{v.params.pours.map((x, i) => <tr key={i}><td>{i + 1}</td><td className="num">{x.volumeMl}</td><td className="num">{x.temperatureC}</td><td className="num">{x.flowMlS}</td><td>{PATTERN_AR[x.pattern]}</td><td><span className="num">{x.pauseAfterS}</span> ث</td></tr>)}</tbody></table></div>
        {v.explanation && <p className="small muted" style={{ whiteSpace: 'pre-line' }}>{v.explanation}</p>}
      </details>}
      {v && <button className="btn block" onClick={() => setEditing(v.params)}><I.Pencil size={18} />تعديل الوصفة</button>}
    </div>

    <div className="section-t">التقييمات</div>
    <div className="card">
      {Object.keys(by).length === 0 ? <span className="muted small">ما أحد قيّمها بعد{brews.length ? '' : '، وما انحضّرت'}.</span> :
        Object.entries(by).map(([u, t]) => (
          <div key={u} className="row" style={{ marginBottom: 10, alignItems: 'flex-start' }}>
            <span className="avatar lg" aria-hidden>{(d.profileOf(u)?.display_name ?? '؟')[0]}</span>
            <div className="grow">
              <div className="row"><b>{d.profileOf(u)?.display_name}</b><span className={`tag ${isSuccess(t) ? 'ok' : t.verdict === 'needs_work' ? 'warn' : ''}`}>{VERDICT_AR[t.verdict]}</span>
                {t.stars && <span className="row" style={{ gap: 0, color: 'var(--accent)' }}>{Array.from({ length: t.stars }, (_, i) => <I.Star key={i} size={13} filled />)}</span>}</div>
              {(t.descriptors.length > 0 || t.note) && <div className="small muted">{t.descriptors.join('، ')}{t.note ? ` — ${t.note}` : ''}</div>}
            </div>
          </div>))}
      {brews.length > 0 && <div className="small muted">حُضّرت {brews.length} مرة · آخرها {relTime(brews[0].created_at)}</div>}
    </div>

    {v && myLast && (() => {
      const fb = feedbackTweak(myLast.descriptors);
      if (!fb && myLast.verdict !== 'needs_work') return null;
      return <div className="card stack" style={{ marginTop: 10, gap: 8 }}>
        <div className="row"><I.Flask size={20} style={{ color: 'var(--primary)' }} /><b className="grow">حسّنها حسب تقييمك</b></div>
        {fb ? <>
          <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.8 }}>{fb.notes.map(n => <li key={n}>{n}</li>)}</ul>
          <button className="btn primary block" onClick={() => setEditing(applyTweak(v.params, fb.tweak))}><I.Pencil size={18} />جرّب التعديل</button>
          <p className="small muted" style={{ margin: 0 }}>{notMine ? 'تنحفظ كنسخة باسمك، ووصفة صاحبها تبقى مثل ما هي.' : 'يفتح لك التعديل للمراجعة، ويُحفظ كإصدار جديد؛ الإصدارات السابقة تبقى.'}</p>
        </> : <p className="small muted" style={{ margin: 0 }}>قيّمتها «تحتاج تعديل». حدّد في التقييم وش ما عجبك (حامضة، مرّة، خفيفة…) ونقترح التعديل.</p>}
      </div>;
    })()}

    {versions.length > 1 && <details className="card more" style={{ marginTop: 14 }}>
      <summary><I.Chevron size={18} />الإصدارات ({versions.length})</summary>
      <div style={{ paddingBlock: 4 }}>{versions.map(x => (
        <button key={x.id} className="list-item" style={{ boxShadow: 'none', marginBottom: 0, borderRadius: 0, padding: '10px 2px', borderBottom: 'var(--line)' }} onClick={() => setViewVersion(x)}>
          <span className="tag">{x.version_no}</span>
          <span className="grow small">{x.change_summary || 'الإصدار الأول'}<br /><span className="who"><Avatar p={d.profileOf(x.created_by)} />{relTime(x.created_at)}</span></span>
          {x.id === r.current_version_id && <span className="tag ok">الحالي</span>}
        </button>))}
      </div>
    </details>}

    {v && P && <div className="sticky-cta"><button className="btn primary block big" disabled={amountIssues.some(x => x.severity === 'error')} onClick={() => setBrewing(true)}><I.Cup size={22} />حضّر{changed ? <span style={{ fontWeight: 500 }}> · <span className="num">{P.doseG}</span> غ · <span className="num">{P.brewWaterMl}</span> مل</span> : null}</button></div>}
    {v && <div style={{ height: 76 }} aria-hidden />}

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
