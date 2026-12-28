// Rating a cup: five stars, then one question that depends on them. Low: where is the taste (the compass) → what the next cup changes.
// High: what did you like → the name the recipe earns. Everything after the stars is optional.
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { supabase, type Brew } from '../lib/supabase';
import { useStore } from '../lib/store';
import { arError } from '../lib/errors';
import { rootId, IN_TAG } from '../lib/insights';
import { beats, labelOf } from '../lib/loop';
import { champion, cupDay, gap } from '../lib/champ';
import { Together } from '../ui/Together';
import { brewFinal } from '../lib/brewFinal';
import { readNote } from '../domain/noteWords';
import { canonical, diffSummary, sameParams, type RecipeParams } from '../domain/recipe';
import { isOriginal, ORIGINAL_NAME } from '../domain/source';
import { baseName, CENTRE, earnedName, HIGH_WORDS, LIKED, LOW_WORDS, nextWords, OCCASIONS, occasionsOf, ownTitle, spotAt, spotOf, starsOf, STAR_WORD, verdictOf, wordsAt, type Spot } from '../domain/taste';
import { Avatar, Sheet, StarPick, Stars, useToast } from '../ui/kit';
import { RName } from '../ui/kit';
import * as I from '../ui/icons';

const R = 92, CX = 160, CY = 118;
/** the taste map: sour ↔ bitter, light ↔ heavy, «مضبوطة» in the middle. One tap, snapped to nine places, so it is never a guess at degrees */
function Compass({ words, onPick }: { words: string[]; onPick: (w: string[]) => void }) {
  const s = spotOf(words), len = s && s.x && s.y ? Math.SQRT1_2 : 1;
  const at = s ? { x: CX + s.x * len * R * .68, y: CY - s.y * len * R * .68 } : null;
  const tap = (e: PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(), k = 320 / b.width; onPick(wordsAt(spotAt(((e.clientX - b.left) * k - CX) / R, (CY - (e.clientY - b.top) * k) / R))); };
  const side = (x: Spot['x'], y: Spot['y'], cls: string, l: string) => <button type="button" className={`cmp-l ${cls}`} aria-pressed={!!s && (x ? s.x === x : s.y === y)} onClick={() => onPick(wordsAt({ x, y }))}>{l}</button>;
  return <div className="cmp" role="group" aria-label="وش طعمها؟">
    <svg viewBox="0 0 320 236" onPointerUp={tap} aria-hidden>
      <defs><radialGradient id="cmpg"><stop offset="0" stopColor="#E6ECDF" /><stop offset=".45" stopColor="#F7F2E6" /><stop offset="1" stopColor="#F1E4D2" /></radialGradient></defs>
      <circle cx={CX} cy={CY} r={R} fill="url(#cmpg)" stroke="#E4D8C2" strokeWidth="1.5" />
      <path d={`M${CX} ${CY - R + 6}V${CY - 36}M${CX} ${CY + 36}V${CY + R - 6}M${CX - R + 6} ${CY}H${CX - 36}M${CX + 36} ${CY}H${CX + R - 6}`} stroke="#DCCDB3" strokeWidth="1.5" strokeDasharray="3 5" strokeLinecap="round" />
      <circle cx={CX} cy={CY} r="32" className={`cmp-c${s && !s.x && !s.y ? ' on' : ''}`} />
      {at && (s!.x || s!.y) ? <g className="cmp-d" style={{ transform: `translate(${at.x}px, ${at.y}px)` }}><circle r="21" opacity=".16" /><circle r="12" stroke="#fff" strokeWidth="3" /></g> : null}
    </svg>
    {side(0, 1, 't', 'ثقيلة')}{side(0, -1, 'b', 'خفيفة')}{side(1, 0, 'r', 'مُرّة')}{side(-1, 0, 'l', 'حامضة')}
    <button type="button" className="cmp-l c" aria-pressed={!!s && !s.x && !s.y} onClick={() => onPick([CENTRE])}>مضبوطة</button>
  </div>;
}

/** Personal tasting for a brew. One per person per brew; editing changes only my own. */
export function TastingSheet({ brew, onClose, initialStars, first, params, answered }: { brew: Brew; onClose: () => void; initialStars?: number;
  answered?: { id: string; vs: -1 | 0 | 1 };   // already compared with that cup, in the circle of the live screen
  first?: () => Promise<void>; params?: RecipeParams }) {   // first: a cup that is only recorded once it is rated (tried before the app), with the settings it was made with
  const d = useStore();
  const toast = useToast();
  const mine = d.tastings.find(t => t.brew_session_id === brew.id && t.user_id === d.uid);
  const other = d.tastings.find(t => t.brew_session_id === brew.id && t.user_id !== d.uid);
  const [n, setN] = useState(initialStars ?? (mine ? starsOf(mine) : 0));
  const [desc, setDesc] = useState<string[]>(() => { const w = mine?.descriptors ?? [], keep = (initialStars ?? (mine ? starsOf(mine) : 0)) >= LIKED ? HIGH_WORDS : [...LOW_WORDS, 'جفاف']; return w.filter(x => keep.includes(x)); });
  const [note, setNote] = useState(mine?.note ?? '');
  const [busy, setBusy] = useState(false), made = useRef(false);
  const [typed, setTyped] = useState<string | null>(null);   // «غيّر الاسم»: what was typed instead of the earned name
  const [apart, setApart] = useState(false);                  // «خلّها وصفة ثانية»
  const r = d.recipes.find(x => x.id === brew.recipe_id), c = r ? d.coffees.find(x => x.id === r.coffee_id) : undefined;
  const P = useMemo(() => brewFinal(d, brew.id)?.params ?? params, [d.recipes, d.versions, d.brews, brew.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  // the cup of this coffee nobody beat until now: is this one better?
  const champ = useMemo(() => c && P && d.uid && !answered && !first ? champion(d, d.uid, c.id, P.mode, brew) : null, [d.tastings, d.brews, P]);   // eslint-disable-line react-hooks/exhaustive-deps
  const rival = champ && P && !sameParams(champ.params, P) ? champ : null, diff = rival && P ? gap(P, rival.params) : null;
  const [vs, setVs] = useState<-1 | 0 | 1 | null>(() => mine?.vs ?? null);
  const [occ, setOcc] = useState<string[]>(() => occasionsOf(r?.tags ?? []));
  const high = n >= LIKED;
  const beat = r && d.uid && n ? beats(d, d.uid, r, n) : null, better = beat && !apart ? beat : null;
  const joins = high && !better && !!r && r.in_library === false && rootId(r) === r.id;
  const auto = useMemo(() => {
    if (!r || !P) return '';
    if (isOriginal(r)) return ORIGINAL_NAME;
    const sib = d.recipes.filter(x => x.id !== r.id && x.coffee_id === r.coffee_id && x.mode === r.mode && !x.archived_at && x.in_library !== false);
    return earnedName(desc, n, P, sib.map(x => ({ title: x.title, params: d.versions.find(v => v.id === x.current_version_id)?.params })));
  }, [r, c, P, desc, n, d.recipes, d.versions]);
  const name = typed?.trim() || auto;
  const next = n && !high ? nextWords(desc) : null;
  // words in the note that say something not chosen yet: one tap makes them count
  const said = n ? readNote(note).filter(x => (high ? HIGH_WORDS : LOW_WORDS).includes(x) && !desc.includes(x)).slice(0, 3) : [];

  const pick = (i: number) => { if ((i >= LIKED) !== high) setDesc([]); setN(i); };
  const flip = (list: string[], x: string) => list.includes(x) ? list.filter(y => y !== x) : [...list, x];

  const save = async () => {
    if (!n) return;
    setBusy(true);
    try {
      if (first && !made.current) { await first(); made.current = true; }
      const row = { verdict: verdictOf(n), stars: n, descriptors: desc, note: note.trim() || null,
        ...(answered ? { vs_brew_id: answered.id, vs: answered.vs } : rival ? { vs_brew_id: vs == null ? null : rival.brew.id, vs } : {}) };
      const { error } = mine
        ? await supabase.from('tastings').update(row).eq('id', mine.id)
        : await supabase.from('tastings').insert({ household_id: brew.household_id, brew_session_id: brew.id, ...row });
      if (error) throw error;
      await d.reload(['tastings']);
      if (better && r && P) {
        // the better cup takes the name: the recipe gets these settings as a new version (the old ones stay inside it), and this trial lives in it
        const p = better.recipe, v = d.versions.find(x => x.id === p.current_version_id), np = canonical(P);
        if (!v || !sameParams(v.params, np)) {
          const { error: e } = await supabase.rpc('add_recipe_version', { p_recipe_id: p.id, p_params: np, p_change_summary: v ? diffSummary(v.params, np) : 'تحسّنت بعد التقييم', p_expected_revision: p.revision });
          if (e) throw e;
        }
        const { error: e2 } = await supabase.from('recipes').update({ tags: [...r.tags, `${IN_TAG}${p.id}`] }).eq('id', r.id); if (e2) throw e2;
        await d.reload(['recipes', 'versions']);
        toast(`«${ownTitle(p.title, c?.name)}» تحسّنت`, 'ok', { label: 'شوفها', to: `recipe/${p.id}` });
      } else if (joins && r) {
        const tags = [...r.tags.filter(t => !occasionsOf([t]).length), ...occ];
        const { error: e } = await supabase.from('recipes').update({ in_library: true, title: name.slice(0, 120), tags }).eq('id', r.id); if (e) throw e;
        await d.reload(['recipes']);
        toast(`حفظناها في وصفاتنا باسم «${name}»`, 'ok', { label: 'شوفها', to: `recipe/${r.id}` });
      } else toast(rival && vs === 1 ? 'انحفظ، وصار هذا الكوب الفايز' : 'انحفظ تقييمك');
      onClose();
    } catch (e) { toast(/conflict/.test((e as Error).message ?? '') ? 'تقييمك انحفظ، بس الوصفة تعدّلت من جهاز ثاني. اضغط «تمام» مرة ثانية.' : arError(e), 'err'); await d.reload(['recipes']).catch(() => undefined); }
    finally { setBusy(false); }
  };

  return <Sheet open onClose={onClose} title="كيف طلعت القهوة؟" footer={<div className="rt-foot">
    <button className="btn primary rt-go" disabled={!n || busy} onClick={() => void save()}>{busy ? <span className="spinner" /> : 'تمام'}</button></div>}>
    <div className="stack rt-body">
      {r && <div className="muted small rt-sub"><bdi>{c ? baseName(c.name) : ownTitle(r.title)}</bdi>{c && <> · <bdi><RName t={labelOf(d, r, c)} /></bdi></>}</div>}
      <StarPick n={n} size={44} className="rt-stars" onPick={pick} />
      <div className="rt-word" aria-live="polite">{n ? STAR_WORD[n] : 'اضغط على نجمة'}</div>
      {n > 0 && rival && <div className="rt-vs">
        <div className="rt-q">أحلى من {cupDay(rival.brew.created_at)}؟{diff && <small> الفرق: {diff}</small>}</div>
        <div className="rt-vs-b" role="group">{([['أحلى', 1], ['زيه', 0], ['أقل', -1]] as const).map(([t, k]) => <button key={t} type="button" className="chip" aria-pressed={vs === k} onClick={() => setVs(x => x === k ? null : k)}>{t}</button>)}</div>
      </div>}
      {n > 0 && !high && <div>
        <div className="rt-q">وش طعمها؟ <small>ضغطة وحدة</small></div>
        <Compass words={desc} onPick={setDesc} />
        {next && <div className="rt-next" aria-live="polite"><b>المرة الجاية:</b> {next}</div>}
      </div>}
      {high && <div>
        <div className="rt-q">وش عجبك؟</div>
        <div className="chips rt-ch">{HIGH_WORDS.map(x => <button key={x} type="button" className="chip" aria-pressed={desc.includes(x)} onClick={() => setDesc(s => flip(s, x))}>{x}</button>)}</div>
      </div>}
      {better && <div className="rt-up">
        <b>«{ownTitle(better.recipe.title, c?.name)}» تحسّنت</b>
        <span className="rt-up-s"><Stars n={better.before} size={16} /><I.Chevron size={16} /><Stars n={n} size={16} /></span>
        <small>نفس الاسم بالتعديل الجديد، والنسخة الأولى محفوظة داخلها</small>
        <button type="button" onClick={() => setApart(true)}>خلّها وصفة ثانية</button>
      </div>}
      {joins && <>
        <div>
          <div className="rt-q">تنحفظ في وصفاتنا باسم</div>
          {typed === null
            ? <div className="rt-name"><b dir="auto"><RName t={name} /></b>{!isOriginal(r!) && <button type="button" onClick={() => setTyped('')}>غيّر الاسم</button>}</div>
            : <input className="input" dir="auto" autoFocus maxLength={60} aria-label="اسم الوصفة" placeholder={auto} value={typed} onChange={e => setTyped(e.target.value)} />}
        </div>
        <div>
          <div className="rt-q">تناسب وقت معين؟ <small>اختياري</small></div>
          <div className="chips rt-ch">{OCCASIONS.map(x => <button key={x} type="button" className="chip" aria-pressed={occ.includes(x)} onClick={() => setOcc(s => flip(s, x))}>{x}</button>)}</div>
        </div></>}
      {n > 0 && <label className="rt-say">
        <span className="rt-say-h"><b>رأيك</b><small>اختياري، يطلع في تجاربنا</small></span>
        <textarea className="rt-note" dir="auto" rows={1} value={note} maxLength={1000} placeholder={high ? 'كلمتين تكفي' : 'وش ودك يتغيّر؟'} onChange={e => setNote(e.target.value)} />
      </label>}
      {n > 0 && !first && <Together id={brew.id} />}
      {said.length > 0 && <div className="rt-said" aria-live="polite"><span>قصدك؟</span>{said.map(x => <button key={x} type="button" onClick={() => setDesc(s => [...s.filter(y => y !== CENTRE), x])}><I.Plus size={14} />{x}</button>)}</div>}
      {other && <div className="small muted row"><Avatar p={d.profileOf(other.user_id)} />{d.profileOf(other.user_id)?.display_name}<Stars n={starsOf(other)} size={13} /></div>}
    </div>
  </Sheet>;
}
