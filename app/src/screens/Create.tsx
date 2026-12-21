// «ابتكر لي وصفة»: the candidates the engine builds for the choices on the «حضّر» page. Nothing here computes a recipe —
// it only shows what createRecipes() returned and hands the chosen one back to the page.
// The choices on this page are a draft: the brew changes only when a candidate is picked.
import { arCount, POURS, HOT_W, ICED_W } from '../lib/ar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import * as I from '../ui/icons';
import { useStore } from '../lib/store';
import { cupMl } from '../domain/brew';
import { PATTERN_AR, SAFE } from '../domain/recipe';
import type { Goal } from '../domain/refEngine';
import { contrast, type Creation } from '../domain/create';
import { isOriginal, sourceOf, sourceWord } from '../domain/source';
import type { RecipeParams } from '../domain/recipe';
import { Stepper, TASTE_TILES } from './BrewBits';
import { ModeSwitch, Stars } from '../ui/kit';
import { VERDICT_AR } from '../lib/insights';

export type CreateDraft = { mode: 'hot' | 'iced'; doseG: number; goal: Goal; strength: -1 | 0 | 1; cupMl?: number; iceShare?: number };

const meanT = (c: Creation) => Math.round(c.params.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, c.params.brewWaterMl));
const facts = (c: Creation) => `طحنة ${c.params.grindSize} · ${meanT(c)}° · ${c.params.pours.length} ${c.params.pours.length === 1 ? 'صبة' : 'صبات'}`;

/** the pour profile as little bars (what each pour holds), so two candidates can be told apart at a glance */
export function PourBars({ pours, ghost }: { pours: number[]; ghost?: number[] }) {
  const mx = Math.max(1, ...pours, ...(ghost ?? []));
  return <div className="cr-bars" aria-hidden>{pours.map((v, j) => <div key={j}>
    <span>{ghost?.[j] != null && <u style={{ height: `${Math.round(ghost[j] / mx * 100)}%` }} />}<i style={{ height: `${Math.round(v / mx * 100)}%`, ['--j' as string]: j }} /></span><small className="num">{Math.round(v)}</small></div>)}</div>;
}

/** the short word on a card's corner: «الأنسب لك» on the best one; on another, its biggest difference from the best (none when nothing differs clearly) */
export type TagK = 'best' | 'sweet' | 'bitter' | 'body' | 'light' | 'clear' | 'acid';
export const TAG_AR: Record<TagK, string> = { best: 'الأنسب لك', sweet: 'حلاوة أعلى', bitter: 'مرارة أقل', body: 'قوام أعلى', light: 'أخف', clear: 'وضوح أعلى', acid: 'حموضة أقل' };
const meanP = (p: RecipeParams) => Math.round(p.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, p.pours.reduce((a, x) => a + x.volumeMl, 0)));
export function tagVs(p: RecipeParams, base: RecipeParams | undefined): TagK | null {
  if (!base || p.mode !== base.mode) return null;
  // the word follows the lab's own comparison (its first expected effect), so it never disagrees with the line under the name
  const h = contrast(p, base).hypothesis;
  const byHyp: [string, TagK][] = [['تحريك أقل', 'clear'], ['نبضات أكثر', 'sweet'], ['ترطيب أوفى', 'acid'], ['ترطيب أقصر', 'clear'], ['ملامسة أطول', 'body'], ['ملامسة أقصر', 'light'], ['طحن أخشن', 'bitter'], ['طحن أنعم', 'body']];
  const hit = byHyp.find(([k]) => h.startsWith(k));
  if (hit) return hit[1];
  const dT = meanP(p) - meanP(base), r = p.brewWaterMl / Math.max(1, p.doseG), rb = base.brewWaterMl / Math.max(1, base.doseG);
  if (dT >= 2) return 'sweet';
  if (dT <= -2) return 'bitter';
  if (rb / r - 1 >= .05) return 'body';
  if (r / rb - 1 >= .05) return 'light';
  return null;
}
const poursWord = (n: number) => arCount(n, POURS);

/** one recipe card, the same on «وصفاتنا» and «ابتكر لي»: name (+ ✓ when chosen) and hot/cold, a small word on the corner, why, and the numbers with ⓘ */
function RateWhy({ why, kind }: { why: string; kind: string }) {
  const hit = (Object.entries(VERDICT_AR) as ['great' | 'ok' | 'needs_work', string][]).find(([, w]) => kind === 'rate' && why.endsWith(w));
  if (!hit) return <span dir="auto">{why}</span>;
  return <><span dir="auto">{why.slice(0, why.length - hit[1].length).trim()}</span><Stars verdict={hit[0]} /></>;
}
export function RCard({ name, p, sel, tag, why, whyKind = 'plain', src, orig, onPick, onInfo, infoOpen, i = 0, children }: {
  name: string; p: RecipeParams; sel: boolean; tag?: TagK | null; why?: string; whyKind?: 'rate' | 'plain' | 'muted'; src?: string; orig?: boolean;
  onPick: () => void; onInfo: () => void; infoOpen?: boolean; i?: number; children?: ReactNode;
}) {
  const ice = p.mode === 'iced';
  return <div role="radio" aria-checked={sel} tabIndex={0} className={`rk${sel ? ' sel' : ''}`} style={{ ['--i' as string]: i }} onClick={onPick}
    onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(); } }}>
    <div className="rk-1"><b dir="auto">{name}</b>{sel && <span className="rk-ck" aria-hidden><I.Check size={13} strokeWidth={3.2} /></span>}
      {orig && <span className="rk-orig"><I.Seal size={13} />الأصلية</span>}<span className="grow" />
      {src ? <span className="lc-so">{src}</span> : null}
      {tag && <i className={`rk-tag t-${tag}`}>{tag === 'best' && <I.Star size={11} filled />}{TAG_AR[tag]}</i>}</div>
    {why && <div className={`rk-why ${whyKind}`}><RateWhy why={why} kind={whyKind} /></div>}
    <div className="rk-n"><span><em className={`rk-m ${ice ? 'c' : 'h'}`}>{ice ? ICED_W : HOT_W}</em> · <bdi dir="ltr">{p.doseG} g</bdi> · <bdi dir="ltr">{p.brewWaterMl} ml</bdi>{ice ? <> · ثلج <bdi dir="ltr">{p.iceG} g</bdi></> : null} · {poursWord(p.pours.length)}</span>
      <button type="button" className={`rk-i${infoOpen ? ' on' : ''}`} aria-label="تفاصيل الوصفة" aria-expanded={infoOpen} onClick={e => { e.stopPropagation(); onInfo(); }}><I.Info size={19} /></button></div>
    {children}
  </div>;
}

/** «ابتكر لي»: what I want in the cup on top (hot/cold, taste, amounts behind «تعديل»); the lab's suggestions follow every change at once, the best one already chosen */
export function CreatePanel({ init, make, onUse, picked, onDraft, autoPick = true }: { init: CreateDraft; make: (o: CreateDraft) => Creation[]; onUse: (c: Creation) => void; picked?: string | null; onDraft?: (d: CreateDraft) => void; autoPick?: boolean }) {
  const d = useStore();
  const [draft, setDraft] = useState<CreateDraft>(init);
  const [more, setMore] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  useEffect(() => { onDraft?.(draft); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [draft]);
  const items = useMemo(() => make(draft), /* eslint-disable-next-line react-hooks/exhaustive-deps */ [draft]);
  const top = items[0];
  // the best suggestion is chosen by itself, so «التالي» works at once; tapping another changes it
  // only when the suggestions change (or the panel opens) — never when the choice is cleared on the way to the next page,
  // or the first card would get the ✓ (and become the brew) right after you chose another one
  useEffect(() => { if (autoPick && !picked && top) onUse(top); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [items]);
  const iced = draft.mode === 'iced';
  const cupNow = draft.cupMl ?? (top ? (iced ? cupMl(top.params) : top.params.brewWaterMl) : Math.round(draft.doseG * 16));
  const set = (p: Partial<CreateDraft>) => setDraft(x => ({ ...x, ...p }));

  const titleOf = (c: Creation) => {
    if (c.key === 'lab') { const r = c.existingRecipeId ? d.recipes.find(x => x.id === c.existingRecipeId) : undefined; const m = r?.title.match(/^(.+?)\s[—–-]\s(.+)$/); return r ? (m ? m[2].trim() : r.title) : 'مقترحة من المختبر'; }
    return c.name;
  };
  // the one line under the name: the lab's basis for its pick; for another, what its method is expected to do
  const whyOf = (c: Creation) => { if (c.key === 'lab') return c.basisAr; const h = (c.contrast?.hypothesis ?? '').split('. فرضية')[0].split('، ')[0]; return h.includes(': ') ? h.split(': ').slice(1).join(': ') : h; };
  const STR = { '-1': 'خفيفة', '0': 'متوسطة', '1': 'قوية' } as const;

  return <div className="stack cr">
    <div className="rk-box">
      <small className="rk-lb">وش تبي في الكوب؟</small>
      <ModeSwitch size="l" value={iced ? 'iced' : 'hot'} onChange={m => set({ mode: m })} />
      <div className="rk-chips fade-x" role="radiogroup" aria-label="المذاق">
        {([['متوازنة', 'متوازنة'], ...TASTE_TILES] as [Goal, string][]).map(([g, l]) => <button key={g} type="button" role="radio" aria-checked={draft.goal === g} onClick={() => set({ goal: g })}>{l}</button>)}
      </div>
      <button type="button" className={`rk-qty${edit ? ' open' : ''}`} aria-expanded={edit} onClick={() => setEdit(x => !x)}>
        <span>الكمية</span><b><bdi dir="ltr">{draft.doseG} g</bdi> بن · <bdi dir="ltr">{cupNow} ml</bdi> {iced ? 'كوب' : 'ماء'}{draft.cupMl == null && draft.strength !== 0 ? ` · ${STR[String(draft.strength) as '-1' | '1']}` : ''}</b><em>{edit ? 'تم' : 'تعديل'}<I.Chevron size={14} /></em></button>
      {edit && <div className="rk-edit">
        <div className="bp-amounts">
          <Stepper label="البن بالجرام" unit="g" value={draft.doseG} step={1} lo={SAFE.doseG.min} hi={SAFE.doseG.max} onChange={n => set({ doseG: n, cupMl: undefined })} />
          <Stepper label={iced ? 'الكوب بالملّي (ماء + ثلج)' : 'الماء بالملّي'} unit="ml" value={cupNow} step={5} lo={Math.max(10, Math.round(draft.doseG * 5))} hi={Math.round(draft.doseG * 25)} onChange={n => set({ cupMl: Math.round(n), strength: 0 })} />
        </div>
        <div className="bp-seg3" role="radiogroup" aria-label="القوة">
          {([[-1, 'خفيفة'], [0, 'متوسطة'], [1, 'قوية']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={draft.cupMl == null && draft.strength === v} onClick={() => set({ strength: v, cupMl: undefined })}>{l}</button>)}
        </div>
      </div>}
    </div>

    {!items.length ? <div className="banner info small"><I.Info size={18} /><span>اختر المحصول أولًا.</span></div> : <>
      <small className="rk-sec"><I.Flask size={16} />اقتراح المختبر</small>
      <div className="rk-list" role="radiogroup" aria-label="الوصفة" key={`${draft.mode}|${draft.doseG}|${draft.cupMl ?? ''}|${draft.strength}|${draft.goal}`}>
        {items.map((c, ci) => { const p = c.params; const id = `${c.key}`; const lab = c.key === 'lab'; const sel = picked === id;
          const ex = c.existingRecipeId ? d.recipes.find(x => x.id === c.existingRecipeId) : undefined;
          return <RCard key={id} i={ci} name={titleOf(c)} p={p} sel={sel} tag={ci === 0 ? 'best' : tagVs(p, top?.params)} why={whyOf(c) || undefined}
            src={ex ? sourceWord(sourceOf(ex, rid => d.recipes.find(x => x.id === rid))) : undefined} orig={ex ? isOriginal(ex) : undefined}
            onPick={() => onUse(c)} onInfo={() => setMore(m => m === id ? null : id)} infoOpen={more === id}>
            {more === id && <div className="stack small cr-detail" onClick={e => e.stopPropagation()}>
              <div className="cr-c3">{facts(c)}</div>
              {lab && c.reasons.filter(r => r !== c.basisAr && r !== c.aim).length > 0 && <ul className="cr-why">{c.reasons.filter(r => r !== c.basisAr && r !== c.aim).slice(0, 2).map(r => <li key={r}>{r}</li>)}</ul>}
              {!lab && c.contrast?.points.length ? <div>الفرق: {c.contrast.points.slice(0, 3).join('، ')}</div> : null}
              <div><b>الصبات:</b><ol className="cr-pours">{p.pours.map((x, k) => <li key={k}><bdi dir="ltr" className="num">{x.volumeMl} ml · {x.temperatureC}°</bdi> · {PATTERN_AR[x.pattern] ?? x.pattern}{x.pauseAfterS ? <> · انتظار <bdi dir="ltr">{x.pauseAfterS}</bdi>ث</> : ''}{x.vibrateBefore || x.vibrateAfter ? ' · اهتزاز' : ''}</li>)}</ol></div>
              {c.fromSource.length > 0 && <div><b>كما نُشر:</b><ul className="cr-why">{c.fromSource.map(x => <li key={x}>{x}</li>)}</ul></div>}
              {c.derived.length > 0 && <div><b>حسبه المحرك:</b><ul className="cr-why">{c.derived.map(x => <li key={x}>{x}</li>)}</ul></div>}
              {c.sources.length > 0 && <div><b>المصادر:</b><ul className="cr-why">{c.sources.map(s => <li key={`${s.by}${s.title}`}>{s.by}{s.via ? ` ${s.via}` : ''}{s.title ? ` — «${s.title}»` : ''}{s.link ? <> · <a href={s.link} target="_blank" rel="noopener noreferrer">الرابط</a></> : null}</li>)}</ul></div>}
              {!c.existingRecipeId && <small className="muted">اقتراح تجريبي، لم يُجرَّب عندكم بعد.</small>}
            </div>}
          </RCard>; })}
      </div>
    </>}
  </div>;
}
