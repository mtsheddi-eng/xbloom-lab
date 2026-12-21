import { arCount, RECIPES, POURS, HOT_W, ICED_W } from '../lib/ar';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase, type Brew, type Profile, type Recipe, type Tasting, type Version } from '../lib/supabase';
import { prefFor, useStore } from '../lib/store';
import { activeLot, brewsForRecipe, daysSince, ratingsByUser, sharedTaste, relTime, VERDICT_AR, VERDICT_SCORE } from '../lib/insights';
import { arError, duplicateId } from '../lib/errors';
import { blankRecipe, canonical, compute, diffSummary, hasErrors, PATTERN_AR, sameParams, validate, type RecipeParams } from '../domain/recipe';
import { isXbloomShare, requestTemplate } from '../domain/parse';
import { recipeToJson, recipeToText } from '../domain/format';
import { Avatar, Stars, ModeWord, Empty, Field, Seg, Sheet, back, copyText, go, shareOrCopy, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { RecipeEditor } from './RecipeEditor';
import { TastingSheet } from './Brew';
import { cupMl, derive, iceShareOf } from '../domain/brew';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { coffeeHaystack, haystack, matches } from '../domain/search';
import { activeConnection, importParams, mappingFor, WARN_AR, xb, xbMessage, type ImportResult } from '../lib/xbloom';
import { learnFrom } from '../domain/tune';
import { brewFinal } from '../lib/brewFinal';
import { applyTweak, feedbackTweak, GOALS, labIceShare, rankReferences, suggest, withCup, type Goal, type RefCoffee, type RefRecipe, type RefTasting } from '../domain/refEngine';
import { createRecipes, type Creation } from '../domain/create';
import { shelf } from '../domain/knowledge';
import { isOriginal, ORIGINAL_TAG, shownTags, sourceOf, sourceWord, SRC_KEYS, SRC_LABEL, type SrcKey } from '../domain/source';

const SOURCE_AR: Record<string, string> = { manual: 'إدخال يدوي', paste_json: 'مساعد', paste_text: 'مساعد', link: 'رابط', ai: 'المختبر الذكي', xbloom_import: 'xBloom', fork: 'نسخة مطوّرة' };
export const TAG_SUGGESTIONS = ['متوازنة', 'حلوة', 'فاكهية', 'قوام', 'صباحية', 'للضيوف', 'تجربة'];

export function useVersion(r?: Recipe): Version | undefined {
  const { versions } = useStore();
  return r?.current_version_id ? versions.find(v => v.id === r.current_version_id) : undefined;
}

/** What the engine reads: the house's recipes + the published shelf (kept separate: shelf ids start with «k:»), my tastings (a tasting teaches only the recipe as written). */
function refData(d: ReturnType<typeof useStore>, coffeeId: string, want: 'hot' | 'iced') {
  const target = d.coffees.find(c => c.id === coffeeId); if (!target) return null;
  const vById = new Map(d.versions.map(v => [v.id, v]));
  const S = shelf();
  const recipes: RefRecipe[] = [...d.recipes.filter(r => !r.archived_at && r.kind === 'structured').map(r => ({
    id: r.id, title: r.title, coffee_id: r.coffee_id, source_type: r.source_type, source_label: r.source_label, source_url: r.source_url,
    created_by: r.created_by, params: r.current_version_id ? vById.get(r.current_version_id)?.params ?? null : null, ...(isOriginal(r) ? { kind: 'roaster' as const } : {}) })), ...S.recipes];
  const modeOf = new Map(d.recipes.map(r => [r.id, r.mode]));
  const brewRecipe = new Map(d.brews.filter(b => { const m = (b.equipment_snapshot as { brewed?: { mode?: string } } | null)?.brewed?.mode; return !m || m === modeOf.get(b.recipe_id); }).map(b => [b.id, b.recipe_id]));
  const tastings: RefTasting[] = d.tastings.flatMap(t => { const rid = brewRecipe.get(t.brew_session_id); return rid ? [{ recipe_id: rid, user_id: t.user_id, verdict: t.verdict, descriptors: t.descriptors, created_at: t.created_at }] : []; });
  // what I keep saying about THIS coffee in THIS mode (never other coffees), newest first
  const since = d.prefs.learnReset?.[coffeeId] ?? '';   // «تصفير»: tastings before this are not learned from
  const mineHere = tastings.filter(t => t.user_id === d.uid && t.created_at > since && recipes.find(r => r.id === t.recipe_id && r.coffee_id === coffeeId && (r.params?.mode ?? 'hot') === want))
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
    const lot = c ? activeLot(d, c.id) : undefined;
    const eq = d.equipment.find(e => e.is_default);
    return requestTemplate({
      coffee: c ? { ...c, roastAgeDays: daysSince(lot?.roast_date) } : undefined,
      doseG: base.doseG, brewWaterMl: base.brewWaterMl, iceG: base.iceG, mode, iceShare: mode === 'iced' && o.iceShare != null ? iceShareOf(base) : undefined, goal: o.goal, strength: o.strength, note: o.note,
      filter: eq?.filter, water: eq?.water,
      reference: s && s.basis !== 'general' ? { label: s.label, params: s.params } : undefined,
    });
  };
}
/** A plain one-pour recipe at the user's own amounts, only used to work out water/ice for a request without a coffee. */
const blankLike = (dose: number, water: number): RecipeParams => ({ schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: dose, brewWaterMl: water, iceG: 0, postBrewWaterMl: 0, grindSize: 60, grindRpm: 80,
  pours: [{ volumeMl: Math.round(dose * 2.5), temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 35 }, { volumeMl: water - Math.round(dose * 2.5), temperatureC: 93, flowMlS: 3.2, pattern: 'spiral', pauseAfterS: 0 }] });

/** The coffee's name without the bracketed latin part, to spot it at the start of a recipe title. */
export const baseName = (n?: string | null) => (n ?? '').replace(/\s*\(.*?\)\s*/g, ' ').trim();

/** Each person's verdict as a labelled pill (green great, gold ok, red needs work, grey not tried), so both are readable without opening the recipe. */
export function TasteDots({ by }: { by: Record<string, Tasting> }) {
  const d = useStore();
  const people = [d.me, d.partner].filter(Boolean) as Profile[];
  if (!people.length) return null;
  return <div className="taste-row">
    {people.map(p => { const t = by[p.id]; const who = p.id === d.uid ? 'أنت' : p.display_name;
      return <span key={p.id} className={`tp ${t ? t.verdict : 'none'}`} aria-label={`${who}: ${t ? VERDICT_AR[t.verdict] : 'ما جرّب'}`}>
        <Avatar p={p} /><span className="who-n">{who}</span><b>{t ? VERDICT_AR[t.verdict] : 'ما جرّب'}</b></span>; })}
  </div>;
}

/** One saved recipe to brew: title, grams and total ml, and why it's here. */
export function OurRow({ r, on, note, withCoffee, onPick }: { r: Recipe; on: boolean; note?: string; withCoffee?: boolean; onPick: () => void }) {
  const d = useStore();
  const pv = d.versions.find(v => v.id === r.current_version_id)?.params;
  const cf = withCoffee ? d.coffees.find(c => c.id === r.coffee_id) : undefined;
  return <button role="radio" aria-checked={on} className={`pick-row ${on ? 'on' : ''}`} onClick={onPick}>
    <span className="dot" /><span className="grow" style={{ minWidth: 0 }}><b className="ellipsis" dir="auto">{r.title}{isOriginal(r) && <span className="rk-orig" style={{ marginInlineStart: 6 }}><I.Seal size={12} />الأصلية</span>}</b>
      {cf && <span className="small muted ellipsis" dir="auto">{cf.name}{cf.roaster ? ` · ${cf.roaster}` : ''}</span>}
      {pv && <span className="small"><bdi dir="ltr"><span className="num">{pv.doseG}</span> g</bdi> · <bdi dir="ltr"><span className="num">{cupMl(pv)}</span> ml</bdi> · <ModeWord m={pv.mode} />{(() => { const w = sourceWord(sourceOf(r, id => d.recipes.find(x => x.id === id))); return w ? <span className="rk-src"> · {w}</span> : null; })()}</span>}
      {note && <span className="small muted">{note}</span>}</span>
  </button>;
}

function cardNames(title: string, coffeeName?: string) {
  const cut = title.split(/\s+[—–-]\s+/), cn = coffeeName ? baseName(coffeeName) : '', rn = (cut.length > 1 ? cut[cut.length - 1] : title).trim();
  return { big: rn && rn !== cn ? rn : title, cn };
}
/** Which day group an experiment falls in (the list is grouped so many brews of one recipe still read clearly). */
function dayGroup(iso: string): string {
  const t = new Date(iso), now = new Date(); const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dd = Math.round((day(now) - day(t)) / 86400000);
  return dd <= 0 ? 'اليوم' : dd === 1 ? 'أمس' : dd < 7 ? 'هذا الأسبوع' : dd < 31 ? 'هذا الشهر' : 'أقدم';
}
/** One real brew in «التجارب»: same card as the recipes, plus who made it, when, and what each of you thought. */
function ExpCard({ b }: { b: Brew }) {
  const d = useStore();
  const f = brewFinal(d, b.id); const r = f?.recipe ?? d.recipes.find(x => x.id === b.recipe_id);
  if (!r) return null;
  const coffee = d.coffees.find(c => c.id === r.coffee_id), { big, cn } = cardNames(r.title, coffee?.name), o = coffee ? originOf(coffee) : null;
  const P = f?.params, iced = (P?.mode ?? r.mode) === 'iced';
  const who = d.profileOf(b.created_by);
  const tastes = d.tastings.filter(t => t.brew_session_id === b.id);
  const people = ([d.me, d.partner].filter(Boolean) as Profile[]);
  const rated = people.filter(pp => tastes.some(t => t.user_id === pp.id));
  const waiting = people.filter(pp => !tastes.some(t => t.user_id === pp.id));
  const open = () => go(`exp/${b.id}`);
  return (
    <div className="lc xc" role="link" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter') open(); }}>
      <div className="lc-1">{o ? <span className="lc-f"><Flag code={o.code} size={30} /></span> : <span className="lc-f none" />}
        <span className="lc-n"><span className="lc-t"><b dir="auto">{big}</b>{isOriginal(r) && <span className="rk-orig"><I.Seal size={13} />الأصلية</span>}</span><small dir="auto">{coffee ? cn || coffee.name : 'بدون محصول'}{P ? <> · طحنة <span className="num">{P.grindSize}</span></> : null}</small></span>
        <span className="lc-lf"><span className="lc-so">{who ? `${who.display_name} · ` : ''}{relTime(b.confirmed_at ?? b.created_at)}</span></span></div>
      <div className="lc-2 lc-2s"><span className="lc-am"><em className={iced ? 'c' : 'h'}>{iced ? ICED_W : HOT_W}</em>
        {P && <> · <bdi dir="ltr">{P.doseG} g</bdi> · <bdi dir="ltr">{cupMl(P)} ml</bdi></>}</span>
        <span className="lc-rt">{b.status === 'pending' ? <span className="muted">ما تأكد التحضير</span>
          : <>{rated.map(pp => { const t = tastes.find(x => x.user_id === pp.id)!; return <span key={pp.id} className="lc-rr"><Avatar p={pp} /><Stars verdict={t.verdict} size={12} /></span>; })}
            {waiting.length > 0 && <span className="muted">{waiting.length > 1 ? 'بانتظار رأيكم' : `بانتظار رأي ${waiting[0]!.display_name}`}</span>}</>}</span></div>
    </div>
  );
}

export function RecipeCard({ r, hint, onOpen }: { r: Recipe; hint?: string; onOpen?: () => void }) {
  const d = useStore();
  const v = useVersion(r);
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const by = ratingsByUser(d, r.id);
  const fav = d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
  const p = v?.params;
  const iced = r.mode === 'iced';
  const open = onOpen ?? (() => go(`recipe/${r.id}`));
  // the same card as on «حضّر» and in the journal: the recipe's own name big, the coffee small under it
  const { big, cn } = cardNames(r.title, coffee?.name), o = coffee ? originOf(coffee) : null;
  const sw = sourceWord(sourceOf(r, id => d.recipes.find(x => x.id === id)));
  const people = ([d.me, d.partner].filter(Boolean) as Profile[]).filter(pp => by[pp.id]);
  return (
    <div className="lc" role="link" tabIndex={0} onClick={() => open()} onKeyDown={e => { if (e.key === 'Enter') open(); }}>
      <div className="lc-1">{o ? <span className="lc-f"><Flag code={o.code} size={30} /></span> : <span className="lc-f none" />}
        <span className="lc-n"><span className="lc-t"><b dir="auto">{big}</b>{isOriginal(r) && <span className="rk-orig"><I.Seal size={13} />الأصلية</span>}</span><small dir="auto">{coffee ? [cn !== big ? cn : null, coffee.roaster].filter(Boolean).join(' · ') || cn : 'بدون محصول'}</small></span>
        {(sw || fav) && <span className="lc-lf">{sw && <span className="lc-so">{sw}</span>}{fav && <I.Star size={15} filled className="fav-star" aria-label="مفضلة" />}</span>}</div>
      <div className="lc-2 lc-2s"><span className="lc-am">{r.kind === 'link_only' && !p ? <em className="lnk">رابط فقط</em> : <em className={iced ? 'c' : 'h'}>{iced ? ICED_W : HOT_W}</em>}
        {p && <> · <bdi dir="ltr">{p.doseG} g</bdi> · <bdi dir="ltr">{cupMl(p)} ml</bdi></>}</span>
        <span className="lc-rt">{people.length ? people.map(pp => <span key={pp.id} className="lc-rr"><Avatar p={pp} /><Stars verdict={by[pp.id]!.verdict} size={12} /></span>) : <span className="muted">ما جربتوها بعد</span>}</span></div>
      {hint && <div className="small muted" style={{ marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

type Taste = 'all' | 'fav' | 'orig' | 'both' | 'me' | 'partner' | 'fix' | 'untried';

export function RecipesScreen() {
  const d = useStore();
  const [q, setQ] = useState('');
  const [taste, setTaste] = useState<Taste>('all');
  const [mode, setMode] = useState<'all' | 'hot' | 'iced'>('all');
  const [archived, setArchived] = useState(false);
  const [fm, setFm] = useState(false);
  const fmRef = useRef<HTMLSpanElement>(null);
  const [tab, setTab] = useState<'lib' | 'exp'>('lib');   // «وصفاتنا» | «التجارب» (every brew from «حضّر» lands in التجارب first)
  const archivedCount = d.recipes.filter(r => r.archived_at).length;
  const partnerName = d.partner?.display_name;
  const tasteOpts = ([['fav', 'المفضلة'], ...(d.recipes.some(x => !x.archived_at && isOriginal(x)) ? [['orig', 'الأصليات']] : []), ['me', 'تعجبني'], ...(d.partner ? [['both', 'تعجبنا الاثنين'], ['partner', `تعجب ${partnerName ?? 'الطرف الآخر'}`]] : []), ['fix', 'تحتاج تعديل'], ['untried', 'ما جربناها']] as [Taste, string][]);
  useEffect(() => {
    if (!fm) return;
    const away = (e: Event) => { if (fmRef.current && !fmRef.current.contains(e.target as Node)) setFm(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFm(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [fm]);

  const list = useMemo(() => {
    const ql = q.trim();
    const lastUsed = (r: Recipe) => brewsForRecipe(d, r.id)[0]?.created_at ?? '';
    const myScore = (r: Recipe) => { const t = d.uid ? ratingsByUser(d, r.id)[d.uid] : undefined; return t ? VERDICT_SCORE[t.verdict] : 0; };
    return d.recipes.filter(r => archived ? !!r.archived_at : !r.archived_at && r.in_library !== false)
      .filter(r => {
        if (taste === 'all' || !d.uid) return true;
        if (taste === 'fav') return d.favorites.some(f => f.recipe_id === r.id && f.user_id === d.uid);
        if (taste === 'orig') return isOriginal(r);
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
  }, [d, q, taste, mode, archived, tab]);
  const filtered = taste !== 'all' || mode !== 'all' || !!q;
  // «التجارب»: every real brew (its own date, person, rating), newest first; many brews can share one recipe
  const log = useMemo(() => {
    if (tab !== 'exp') return [];
    const ql = q.trim();
    return d.brews.filter(b => b.status !== 'cancelled').map(b => ({ b, r: d.recipes.find(x => x.id === b.recipe_id) }))
      .filter(({ r }) => !!r && (!ql || matches(ql, haystack([r.title, d.coffees.find(c => c.id === r.coffee_id)?.name]))))
      .sort((a, z) => z.b.created_at.localeCompare(a.b.created_at)).slice(0, 200);
  }, [tab, d.brews, d.recipes, d.coffees, q]);

  return (<>
    <div className="topbar">
      <h1>{archived ? 'الوصفات المؤرشفة' : 'وصفاتنا'}</h1>
      <div className="row">
        {(archivedCount > 0 || archived) && <button className="icon-btn" aria-pressed={archived} aria-label={archived ? 'الوصفات الحالية' : 'المؤرشفة'} onClick={() => setArchived(a => !a)}><I.Archive /></button>}
        {!archived && <button className="btn soft sm hd-add" onClick={() => go('recipes/new')}><I.Plus size={18} />وصفة</button>}
      </div>
    </div>
    {!archived && <div className="rc-tabs"><Seg value={tab} onChange={setTab} label="وصفاتنا أو التجارب" options={[['lib', 'وصفاتنا'], ['exp', 'التجارب']]} /></div>}
    {d.recipes.length > 0 && <>
      <div className="search"><I.Search size={18} /><input className="input" type="search" placeholder="ابحث بالوصفة أو المحصول أو المحمصة" value={q} onChange={e => setQ(e.target.value)} /></div>
      {tab === 'lib' && <div className="chips filters fm-row" role="group" aria-label="الفلاتر">
        <button className="chip hot" aria-pressed={mode === 'hot'} onClick={() => setMode(mode === 'hot' ? 'all' : 'hot')}><I.Flame size={15} />{HOT_W}</button>
        <button className="chip iced" aria-pressed={mode === 'iced'} onClick={() => setMode(mode === 'iced' ? 'all' : 'iced')}><I.Snow size={15} />{ICED_W}</button>
        <span className="sep" aria-hidden />
        <span className="fm-wrap" ref={fmRef}>
          <button type="button" className={`chip fbtn${taste !== 'all' ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={fm} onClick={() => setFm(v => !v)}>
            {taste === 'all' ? <><I.Tune size={16} />تصفية<I.Chevron size={14} className="fm-chev" /></>
              : <>{tasteOpts.find(o => o[0] === taste)?.[1]}<span className="fm-x" role="button" aria-label="إلغاء التصفية" onClick={e => { e.stopPropagation(); setTaste('all'); setFm(false); }}><I.Close size={14} /></span></>}
          </button>
          {fm && <div className="fmenu" role="menu" aria-label="تصفية الوصفات">
            {tasteOpts.map(([k, l]) => <button key={k} type="button" role="menuitemradio" aria-checked={taste === k} className="fm-it" onClick={() => { setTaste(taste === k ? 'all' : k); setFm(false); }}>
              {k === 'fav' ? <I.Star size={18} /> : k === 'orig' ? <I.Seal size={18} /> : <span className="fm-dot" />}<span>{l}</span>{taste === k && <I.Check size={16} className="fm-ck" />}</button>)}
          </div>}
        </span>
      </div>}
      {tab === 'lib' && filtered && <div className="row between small muted" style={{ margin: '-2px 2px 8px' }}><span>{arCount(list.length, RECIPES)}</span>
        <button className="link-btn" style={{ minHeight: 0, padding: 0, fontSize: 13 }} onClick={() => { setQ(''); setTaste('all'); setMode('all'); }}>مسح الفلاتر</button></div>}
    </>}
    {tab === 'exp' && !archived
      ? (log.length === 0
        ? <Empty icon={<I.Dripper size={28} />} title={q ? 'لا توجد نتائج' : 'ما فيه تجارب بعد'} text={q ? undefined : 'كل تحضير يتسجّل هنا بتاريخه وتقييمه. الوصفة الواحدة تجمع تجاربها، والممتازة تنتقل لوصفاتنا لحالها.'} />
        : <div className="xl">{log.map(({ b }, k) => { const g = dayGroup(b.confirmed_at ?? b.created_at); const head = k === 0 || dayGroup(log[k - 1].b.confirmed_at ?? log[k - 1].b.created_at) !== g;
            return <div key={b.id}>{head && <h3 className="xl-h">{g}</h3>}<ExpCard b={b} /></div>;
          })}</div>)
      : list.length === 0
      ? (d.recipes.length === 0
        ? <Empty icon={<I.Book size={28} />} title="مكتبة الوصفات فاضية" text="الصق وصفة من مساعدك، أو احفظ رابط، أو اكتبها بنفسك."><button className="btn primary" onClick={() => go('recipes/new')}><I.Plus size={18} />أضف أول وصفة</button></Empty>
        : archived ? <Empty icon={<I.Archive size={28} />} title="ما فيه وصفات مؤرشفة" />
        : <Empty icon={<I.Search size={28} />} title="لا توجد نتائج" text="جرّب تغيير الفلاتر." />)
      : list.map(r => <RecipeCard key={r.id} r={r} />)}
  </>);
}

// ───────────────────────── add recipe ─────────────────────────
// ───────────────────────── one experiment (a real brew) ─────────────────────────
/** What one brew was really made with, its ratings and notes — laid out like the recipe page. «أعدها» brews it again
 *  through «حضّر» (a new, separate brew); saving keeps these final settings, never the recipe's current ones. */
export function ExperimentDetail({ id }: { id: string }) {
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const [keepName, setKeepName] = useState<string | null>(null);
  const [rate, setRate] = useState<Brew | null>(null);
  const [delAsk, setDelAsk] = useState(false);
  const b = d.brews.find(x => x.id === id);
  const f = b ? brewFinal(d, b.id) : null;
  if (!b || !f) return <Empty icon={<I.Search size={28} />} title="التجربة غير موجودة"><button className="btn" onClick={() => back('recipes')}>رجوع</button></Empty>;
  const r = f.recipe, P = f.params;
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const tastes = d.tastings.filter(t => t.brew_session_id === b.id);
  const inLib = d.recipes.find(x => !x.archived_at && x.in_library !== false && (() => { const xv = d.versions.find(y => y.id === x.current_version_id); return !!xv && sameParams(xv.params, P); })());
  /** only the person who made the experiment can delete it; it is a soft cancel (the row stays, hidden everywhere), and its rating goes with it */
  const canDelBrew = b.created_by === d.uid && b.status !== 'cancelled';
  const delBrew = () => run(async () => {
    const { error } = b.status === 'pending' ? await supabase.rpc('cancel_brew', { p_session_id: b.id }) : await supabase.rpc('reverse_brew', { p_session_id: b.id, p_note: 'حذف التجربة' });
    if (error) throw error;
    await d.reload(['brews', 'tastings', 'lots']); setDelAsk(false); back('recipes');
  }, 'تم حذف التجربة');
  const keep = () => run(async () => {
    const title = keepName?.trim() || r.title;
    if (f.asRecipe && r.in_library === false) { const { error } = await supabase.from('recipes').update({ in_library: true, title }).eq('id', r.id); if (error) throw error; }
    else {
      const { error } = await supabase.rpc('create_recipe', { p: { title, coffee_id: r.coffee_id, tags: [], source_type: 'fork', parent_recipe_id: r.id, source_label: 'من تجربة', params: canonical(P), mode: P.mode,
        equipment_snapshot: d.equipment.find(e => e.is_default) ?? null, in_library: true, change_summary: 'محفوظة من تجربة بإعداداتها النهائية' } });
      if (error) { const twin = duplicateId(error); if (!twin) throw error; const { error: e2 } = await supabase.from('recipes').update({ in_library: true, title }).eq('id', twin); if (e2) throw e2; }
    }
    await d.reload(['recipes', 'versions']); setKeepName(null); toast(`حفظناها في وصفاتنا باسم «${title}»`);
  });
  return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button><span className="grow" /></div>
    {/* header: the same as the recipe page — flag, the coffee small (opens it), the recipe's own name big */}
    <div className="rhead">
      {(() => { const { big, cn } = cardNames(r.title, coffee?.name), oo = coffee ? originOf(coffee) : null;
        return <div className="ph mh rk-hd rd-hd"><div className="ph-t">
          {oo && <span className="ph-flag"><Flag code={oo.code} size={48} /></span>}
          <div className="ph-n grow">{coffee ? <button type="button" className="rd-cof" onClick={() => go(`coffee/${coffee.id}`)}>{cn}{coffee.roaster ? ` · ${coffee.roaster}` : ''}<I.Chevron size={13} /></button> : <small>بدون محصول</small>}
            <h2 dir="auto">{big}{isOriginal(r) && <span className="rk-orig h2s"><I.Seal size={13} />الأصلية</span>}</h2></div></div></div>; })()}
      <div className="xd-when">حضّرها {d.profileOf(b.created_by)?.display_name ?? '—'} · {relTime(b.confirmed_at ?? b.created_at)}{b.status === 'pending' ? ' · ما تأكد التحضير' : ''}</div>
    </div>
    <div className="card stack">
      <div className="rd-sum"><span className={`mode-tag ${P.mode}`}>{P.mode === 'iced' ? <I.Snow size={14} /> : <I.Flame size={14} />}{P.mode === 'iced' ? ICED_W : HOT_W}</span>
        <span><bdi dir="ltr"><b className="num">{P.doseG}</b> g</bdi> بن · <bdi dir="ltr"><b className="num">{P.brewWaterMl}</b> ml</bdi>{P.mode === 'iced' ? <> + <bdi dir="ltr"><b className="num">{P.iceG}</b> g</bdi> ثلج</> : null} · طحنة <b className="num">{P.grindSize}</b></span></div>
      {f.partial && <small className="bp-note">تجربة قديمة ما سجّلت كل إعداداتها: الكميات والطحنة مسجّلة، والصبات من الوصفة وقتها.</small>}
      {inLib ? <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => go(`recipe/${inLib.id}`)}><I.Book size={16} />من وصفتنا «{inLib.title}»</button>
        : <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="link-btn" disabled={busy} onClick={() => setKeepName('')}><I.Plus size={16} />احفظها في وصفاتنا</button>
          {r.in_library !== false && <button className="link-btn muted-link" onClick={() => go(`recipe/${r.id}`)}>معدّلة من «{r.title}»</button>}</div>}
    </div>
    <div className="card people xp">
      {([d.me, d.partner].filter(Boolean) as Profile[]).map(pp => { const t = tastes.find(x => x.user_id === pp.id); return (
        <div key={pp.id} className="person">
          <Avatar p={pp} lg />
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}><b>{pp.display_name}</b>
              {t ? <Stars verdict={t.verdict} size={15} /> : <span className="verdict none">{b.status === 'cancelled' ? 'لم يقيّم' : 'بانتظار التقييم'}</span>}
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
    {canDelBrew && <div className="center" style={{ marginTop: 6 }}><button className="link-btn" style={{ color: 'var(--danger)' }} onClick={() => setDelAsk(true)}><I.Trash size={16} />حذف التجربة</button></div>}
    <div className="sticky-cta"><button className="btn primary block big" onClick={() => go(`brew?rebrew=${b.id}&go=1`)}><I.Undo size={22} />أعدها</button></div>
    <div style={{ height: 88 }} aria-hidden />
    <Sheet open={delAsk} onClose={() => setDelAsk(false)} title="حذف التجربة؟"
      footer={<div className="row"><button className="btn ghost" onClick={() => setDelAsk(false)}>رجوع</button><button className="btn danger" disabled={busy} onClick={() => void delBrew()}>{busy ? <span className="spinner" /> : 'احذف'}</button></div>}>
      <p style={{ margin: 0 }}>تُحذف التجربة، ويختفي تقييمها معها.</p>
    </Sheet>
    <Sheet open={keepName !== null} onClose={() => setKeepName(null)} title="احفظها في وصفاتنا"
      footer={<button className="btn primary block" disabled={busy} onClick={() => void keep()}>حفظ</button>}>
      <Field label="اسم الوصفة"><input className="input" dir="auto" autoFocus maxLength={120} placeholder="اكتب اسم الوصفة" value={keepName ?? ''} onChange={e => setKeepName(e.target.value)} /></Field>
      <small className="muted">نحفظها بإعدادات هذه التجربة كما حُضّرت. إذا تركت الاسم فارغًا نسمّيها «{r.title}».</small>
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
  const [tagRev, setTagRev] = useState(0);
  const [improveDone, setImproveDone] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tagEdit, setTagEdit] = useState<string[] | null>(null);
  const [rename, setRename] = useState<string | null>(null);
  const [keepName, setKeepName] = useState<string | null>(null);   // saving an experiment to the library
  const keepInLibrary = () => run(async () => {
    // the same recipe already in the library? open it instead of adding a copy
    const mine = v ? JSON.stringify(canonical(v.params)) : '';
    const twin = d.recipes.find(x => x.id !== r!.id && !x.archived_at && x.in_library !== false && mine && (() => { const xv = d.versions.find(y => y.id === x.current_version_id); return !!xv && JSON.stringify(canonical(xv.params)) === mine; })());
    if (twin) { setKeepName(null); toast(`موجودة في وصفاتنا باسم «${twin.title}»`); go(`recipe/${twin.id}`); return; }
    const title = keepName?.trim() || r!.title;
    const { error } = await supabase.from('recipes').update({ in_library: true, title }).eq('id', r!.id); if (error) throw error;
    await d.reload(['recipes']); setKeepName(null); toast(`حفظناها في وصفاتنا باسم «${title}»`);
  });
  const [viewVersion, setViewVersion] = useState<Version | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [rateBrew, setRateBrew] = useState<Brew | null>(null);
  const [srcOpen, setSrcOpen] = useState(false);
  const [srcPick, setSrcPick] = useState<SrcKey | null>(null);
  const [origPick, setOrigPick] = useState(false);
  const setEditing = (p: RecipeParams | null) => { if (p && !editing && r) setEditRev(r.revision); setEditingRaw(p); };
  if (!r) return <Empty icon={<I.Search size={28} />} title="الوصفة غير موجودة"><button className="btn" onClick={() => go('recipes')}>رجوع</button></Empty>;
  const coffee = d.coffees.find(c => c.id === r.coffee_id);
  const parent = r.parent_recipe_id ? d.recipes.find(x => x.id === r.parent_recipe_id) : undefined;
  const versions = d.versions.filter(x => x.recipe_id === r.id).sort((a, b) => b.version_no - a.version_no);
  const by = ratingsByUser(d, r.id);
  const myLast = d.uid ? by[d.uid] : undefined;
  if (improve && !improveDone && v && myLast) { setImproveDone(true); const fb = feedbackTweak(myLast.descriptors); if (fb) { setEditRev(r.revision); setEditingRaw(applyTweak(v.params, fb.tweak)); } }
  const notMine = !!d.uid && r.created_by !== d.uid;
  const orig = isOriginal(r);
  const src = sourceOf(r, id => d.recipes.find(x => x.id === id));
  const P = v?.params;   // the recipe as saved; brewing (amounts, hot/iced, tuning) happens on «حضّر»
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
    const { data, error } = await supabase.rpc('create_recipe', { p: { title: t, coffee_id: r.coffee_id, tags: r.tags.filter(x => x !== ORIGINAL_TAG), source_type: 'fork', parent_recipe_id: r.id, params: canonical(p), mode: p.mode, allow_duplicate: true,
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
<span className="grow" />
      <button className="icon-btn" aria-label={fav ? 'إزالة من المفضلة' : 'إضافة للمفضلة'} aria-pressed={fav} onClick={toggleFav} style={{ color: fav ? 'var(--gold)' : undefined }}><I.Star filled={fav} /></button>
      <button className="icon-btn" aria-label="خيارات أخرى" onClick={() => setMenuOpen(true)}><I.More /></button></div>

    {r.in_library === false && !r.archived_at && <div className="banner info small" style={{ marginBottom: 10 }}><I.Info size={18} /><span className="grow">تجربة في سجل التجارب، ما هي في «وصفاتنا».</span>
      <button className="btn sm primary" onClick={() => setKeepName('')}>احفظها في وصفاتنا</button></div>}
    <Sheet open={keepName !== null} onClose={() => setKeepName(null)} title="احفظها في وصفاتنا"
      footer={<button className="btn primary block" disabled={busy} onClick={() => void keepInLibrary()}>حفظ</button>}>
      <Field label="اسم الوصفة"><input className="input" dir="auto" autoFocus maxLength={120} placeholder="اكتب اسم الوصفة" value={keepName ?? ''} onChange={e => setKeepName(e.target.value)} /></Field>
      <small className="muted">إذا تركته فارغًا نحفظها باسم «{r.title}».</small>
    </Sheet>
    {/* header: as on «حضّر» — flag, the coffee small (opens it), the recipe's own name big */}
    <div className="rhead">
      {(() => { const cut = r.title.split(/\s+[—–-]\s+/), cn = coffee ? baseName(coffee.name) : '', rn = (cut.length > 1 ? cut[cut.length - 1] : r.title).trim(), oo = coffee ? originOf(coffee) : null;
        return <div className="ph mh rk-hd rd-hd"><div className="ph-t">
          {oo && <span className="ph-flag"><Flag code={oo.code} size={48} /></span>}
          <div className="ph-n grow">{coffee ? <button type="button" className="rd-cof" onClick={() => go(`coffee/${coffee.id}`)}>{cn}{coffee.roaster ? ` · ${coffee.roaster}` : ''}<I.Chevron size={13} /></button> : <small>بدون محصول</small>}
            <h2 dir="auto">{rn && rn !== cn ? rn : r.title}{orig && <span className="rk-orig h2s"><I.Seal size={13} />الأصلية</span>}</h2></div></div></div>; })()}
      <button type="button" className="rsrc" onClick={() => { setSrcPick(src.derived ? null : src.key); setOrigPick(orig); setSrcOpen(true); }}>
        {orig && <span className="rk-orig"><I.Seal size={13} />الأصلية</span>}<span className="k">المصدر</span><b>{src.key === 'self' ? 'بنفسي' : sourceWord(src).replace(/^من /, '')}</b>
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
      {([d.me, d.partner].filter(Boolean) as Profile[]).map(pp => { const t = by[pp.id]; return (
        <div key={pp.id} className="person">
          <Avatar p={pp} lg />
          <div className="grow">
            <div className="row" style={{ gap: 8 }}><b>{pp.id === d.uid ? 'أنت' : pp.display_name}</b>
              {t ? <Stars verdict={t.verdict} size={15} /> : <span className="verdict none">لم تُجرّب</span>}</div>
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
      <summary><I.Chevron size={18} />التفاصيل<span className="grow" /><span className="small muted" style={{ fontWeight: 400 }}>{arCount(P.pours.length, POURS)} · تقريبًا <span className="num">{Math.max(1, Math.round(compute(P).estTimeS / 60))}</span> د</span></summary>
      <dl className="kv"><dt>الطحنة</dt><dd className="num">{P.grindSize}</dd><dt>سرعة المطحنة</dt><dd><span className="num">{P.grindRpm}</span> دورة/د</dd>
        <dt>المصدر</dt><dd>{r.source_label === 'مقترح من المراجع' || r.source_label === 'وصفة مقترحة' ? 'وصفة مقترحة' : SOURCE_AR[r.source_type] ?? r.source_type}{r.source_url ? <> · <a href={r.source_url} target="_blank" rel="noopener noreferrer">الرابط</a></> : null}</dd>
        <dt>الإصدار</dt><dd>{v.version_no}{xmap ? ` · ${xmap.verified ? 'في xBloom' : 'في xBloom (دون تحقق كامل)'}` : ''}</dd>
        {parent && <><dt>مطوّرة من</dt><dd><a href={`#/recipe/${parent.id}`}>{parent.title}</a></dd></>}</dl>
      <div className="table-wrap fade-x"><table className="pours" style={{ marginTop: 8 }}><thead><tr><th>#</th><th>ml</th><th>°م</th><th>ml/s</th><th>النمط</th><th>انتظار</th></tr></thead>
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

    {v && P && <div className="sticky-cta"><button className="btn primary block big" onClick={() => go(`brew?recipe=${r.id}`)}><I.Dripper size={22} />حضّر</button></div>}
    {v && <div style={{ height: 88 }} aria-hidden />}

    {rateBrew && <TastingSheet brew={rateBrew} onClose={() => setRateBrew(null)} />}
    <Sheet open={!!editing} onClose={() => setEditingRaw(null)} title={v ? 'تعديل الوصفة' : 'إضافة الإعدادات'}
      footer={editing && <div className="stack">
        {v && <div className="small"><b>ما تغيّر:</b> {diffSummary(v.params, editing)}</div>}
        <div className="row">
          {notMine
            ? <>
              {!orig && <button className="btn" disabled={busy || hasErrors(validate(editing))} onClick={() => saveVersion(editing)}>إصدار جديد للكل</button>}
              <button className="btn primary" disabled={busy || hasErrors(validate(editing))} onClick={() => fork(editing, myCopyTitle)}>نسخة باسمي</button>
            </>
            : orig ? <button className="btn primary block" disabled={busy || hasErrors(validate(editing))} onClick={() => fork(editing, `معدّلة من ${r.title}`.slice(0, 120))}>حفظ كنسخة · الأصلية تبقى كما هي</button>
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
        {action(<I.Pencil size={20} />, 'تعديل اسم الوصفة', () => { setMenuOpen(false); setRename(r.title); })}
        {action(<I.Tag size={20} />, shownTags(r.tags).length ? `الوسوم · ${shownTags(r.tags).map(t => '#' + t).join(' ')}` : 'الوسوم', () => { setMenuOpen(false); setTagRev(r.revision); setTagEdit(shownTags(r.tags)); })}
        {action(<I.Share size={20} />, 'مشاركة', () => { setMenuOpen(false); void share(); })}
      </div>
    <div className="center stack" style={{ marginTop: 14 }}>
      {!r.archived_at
        ? <button className="link-btn arch" onClick={() => confirm('أرشفة الوصفة؟ تبقى تقييماتها محفوظة.') && run(async () => { const { error } = await supabase.from('recipes').update({ archived_at: new Date().toISOString() }).eq('id', r.id); if (error) throw error; await d.reload(['recipes']); go('recipes'); }, 'تمت الأرشفة')}><I.Archive size={16} />أرشفة الوصفة</button>
        : <button className="link-btn" onClick={() => run(async () => { const { error } = await supabase.from('recipes').update({ archived_at: null }).eq('id', r.id); if (error) throw error; await d.reload(['recipes']); }, 'تمت الاستعادة')}><I.Undo size={16} />استعادة</button>}
      {canDelete
        ? <button className="link-btn" style={{ color: 'var(--danger)' }} disabled={busy} onClick={() => confirm(deleteWarning()) && run(async () => {
            const { error } = await supabase.rpc('delete_recipe', { p_recipe_id: r.id }); if (error) throw error;
            await d.reload(['recipes', 'versions', 'favorites', 'xbloomMappings']); go('recipes');
          }, 'حُذفت الوصفة')}><I.Trash size={16} />حذف الوصفة نهائيًا</button>
        : <p className="small muted" style={{ margin: 0 }}>الحذف لصاحب الوصفة أو منشئ المنزل.</p>}
    </div>

    </Sheet>

    <Sheet open={rename !== null} onClose={() => setRename(null)} title="اسم الوصفة"
      footer={<button className="btn primary block big" disabled={busy || !rename?.trim() || rename.trim() === r.title} onClick={() => run(async () => {
        const { error } = await supabase.from('recipes').update({ title: (rename ?? '').trim().slice(0, 120) }).eq('id', r.id);
        if (error) throw error; setRename(null); await d.reload(['recipes']);
      }, 'تم تغيير الاسم')}>حفظ الاسم</button>}>
      <Field label="الاسم"><input dir="auto" autoFocus maxLength={120} value={rename ?? ''} onChange={e => setRename(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') (e.currentTarget.closest('.sheet')?.querySelector('.sheet-foot .btn') as HTMLButtonElement | null)?.click(); }} /></Field>
    </Sheet>

    <Sheet open={srcOpen} onClose={() => setSrcOpen(false)} title="من وين جات الوصفة؟"
      footer={<button className="btn primary block" disabled={busy} onClick={() => run(async () => {
        const tags = [...r.tags.filter(t => t !== ORIGINAL_TAG), ...(origPick ? [ORIGINAL_TAG] : [])];
        const { error } = await supabase.from('recipes').update({ source_label: srcPick ? SRC_LABEL[srcPick] : r.source_label, tags }).eq('id', r.id);
        if (error) throw error; setSrcOpen(false); await d.reload(['recipes']);
      }, 'تم الحفظ')}>حفظ</button>}>
      <div className="src-opts">{SRC_KEYS.map(k => <button key={k} type="button" aria-pressed={srcPick === k} onClick={() => setSrcPick(k)}>{SRC_LABEL[k]}</button>)}</div>
      <label className="src-orig"><span><b>الوصفة الأصلية لهالمحصول</b><small>من المحمصة نفسها. التعديل عليها ينسخها والأصلية تبقى كما هي</small></span>
        <input type="checkbox" className="switch" checked={origPick} onChange={e => setOrigPick(e.target.checked)} /></label>
    </Sheet>
    <Sheet open={tagEdit !== null} onClose={() => setTagEdit(null)} title="الوسوم"
      footer={<button className="btn primary block big" disabled={busy} onClick={() => run(async () => {
        const { data, error } = await supabase.from('recipes').update({ tags: [...(tagEdit ?? []).slice(0, 8), ...r.tags.filter(t => t.startsWith('·'))] }).eq('id', r.id).eq('revision', tagRev).select('id');
        if (error) throw error; if (!data?.length) throw new Error('conflict');
        setTagEdit(null); await d.reload(['recipes']);
      }, 'تم الحفظ')}>حفظ</button>}>
      <TagPicker value={tagEdit ?? []} onChange={setTagEdit} />
    </Sheet>

    <Sheet open={!!viewVersion} onClose={() => setViewVersion(null)} title={`الإصدار ${viewVersion?.version_no ?? ''}`}
      footer={viewVersion && viewVersion.id !== r.current_version_id && <button className="btn block" onClick={() => { const p = viewVersion.params; setViewVersion(null); setEditing(p); }}>استخدمه كأساس لإصدار جديد</button>}>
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
