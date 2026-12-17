// «ابتكر لي وصفة»: the candidates the engine builds for the choices on the «حضّر» page. Nothing here computes a recipe —
// it only shows what createRecipes() returned and hands the chosen one back to the page.
// The choices inside this sheet are a draft: the page changes only when a candidate is picked, and closing the sheet changes nothing.
import { useEffect, useMemo, useState } from 'react';
import { Sheet } from '../ui/kit';
import * as I from '../ui/icons';
import { useStore } from '../lib/store';
import { cupMl, iceShareOf } from '../domain/brew';
import { PATTERN_AR, SAFE } from '../domain/recipe';
import type { Goal } from '../domain/refEngine';
import type { Creation } from '../domain/create';
import { Stepper, STRENGTH_WORD, TASTE_TILES } from './BrewBits';

export type CreateDraft = { mode: 'hot' | 'iced'; doseG: number; goal: Goal; strength: -1 | 0 | 1; cupMl?: number; iceShare?: number };

const meanT = (c: Creation) => Math.round(c.params.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, c.params.brewWaterMl));
const facts = (c: Creation) => `طحنة ${c.params.grindSize} · ${meanT(c)}° · ${c.params.pours.length} ${c.params.pours.length === 1 ? 'صبة' : 'صبات'}`;

export function CreateSheet({ open, onClose, init, make, onUse }: { open: boolean; onClose: () => void; init: CreateDraft; make: (o: CreateDraft) => Creation[]; onUse: (c: Creation) => void }) {
  const d = useStore();
  const [draft, setDraft] = useState<CreateDraft>(init);
  const [edit, setEdit] = useState(false);
  const [more, setMore] = useState<string | null>(null);
  useEffect(() => { if (open) { setDraft(init); setEdit(false); setMore(null); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open]);
  // the candidates follow the draft at once, each built for exactly these amounts, strength and taste
  const items = useMemo(() => open ? make(draft) : [], /* eslint-disable-next-line react-hooks/exhaustive-deps */ [open, draft]);
  const top = items[0];
  const iced = draft.mode === 'iced';
  const cupNow = draft.cupMl ?? (top ? (iced ? cupMl(top.params) : top.params.brewWaterMl) : Math.round(draft.doseG * 16));
  const sum = [iced ? 'بارد' : 'حار', `${draft.doseG} غ`, `${cupNow} مل`,
    draft.strength !== 0 && draft.cupMl == null ? STRENGTH_WORD[String(draft.strength) as '1'] : '',
    draft.goal !== 'متوازنة' ? TASTE_TILES.find(([g]) => g === draft.goal)?.[1] ?? '' : '',
    iced && top ? `ثلج ${Math.round(iceShareOf(top.params) * 100)}٪` : ''].filter(Boolean).join(' · ');
  const set = (p: Partial<CreateDraft>) => setDraft(x => ({ ...x, ...p }));

  const titleOf = (c: Creation) => {
    if (c.key === 'lab') { const r = c.existingRecipeId ? d.recipes.find(x => x.id === c.existingRecipeId) : undefined; const m = r?.title.match(/^(.+?)\s[—–-]\s(.+)$/); return r ? (m ? m[2].trim() : r.title) : 'مقترحة من المختبر'; }
    return c.name;
  };
  // why this one: the lab's pick — its basis and first reason; an alternative — how its method differs and what that is expected to do
  const whyOf = (c: Creation) => c.key === 'lab' ? [c.basisAr, ...c.reasons.filter(r => r !== c.basisAr && r !== c.aim).slice(0, 1)]
    : [...(c.contrast?.points.length ? [`الفرق: ${c.contrast.points.slice(0, 3).join('، ')}`] : []), ...(c.contrast?.hypothesis ? [c.contrast.hypothesis] : [])];

  return <Sheet open={open} onClose={onClose} title="ابتكر لي وصفة">
    <div className="stack cr">
      <div className="cr-sum">
        <button type="button" className="cr-sum-b" aria-expanded={edit} onClick={() => setEdit(e => !e)}><span>{sum}</span><b>{edit ? 'إخفاء' : 'تعديل'}</b><I.Chevron size={16} style={{ transform: edit ? 'rotate(-90deg)' : 'rotate(90deg)' }} /></button>
        {edit && <div className="cr-edit">
          <div className={`bp-mode wide ${iced ? 'is-iced' : 'is-hot'}`} role="radiogroup" aria-label="حار أو بارد">
            <button type="button" className="m-hot" role="radio" aria-checked={!iced} onClick={() => set({ mode: 'hot' })}>حار</button>
            <button type="button" className="m-cold" role="radio" aria-checked={iced} onClick={() => set({ mode: 'iced' })}>بارد</button>
          </div>
          <div className="bp-amounts">
            <Stepper label="البن بالجرام" unit="غ" value={draft.doseG} step={1} lo={SAFE.doseG.min} hi={SAFE.doseG.max} onChange={n => set({ doseG: n, cupMl: undefined })} />
            <Stepper label={iced ? 'الكوب بالملّي (ماء + ثلج)' : 'الماء بالملّي'} unit="مل" value={cupNow} step={5} lo={Math.max(10, Math.round(draft.doseG * 5))} hi={Math.round(draft.doseG * 25)} onChange={n => set({ cupMl: Math.round(n), strength: 0 })} />
          </div>
          <div className="bp-seg3" role="radiogroup" aria-label="القوة">
            {([[-1, 'خفيفة'], [0, 'متوسطة'], [1, 'قوية']] as const).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={draft.cupMl == null && draft.strength === v} onClick={() => set({ strength: v, cupMl: undefined })}>{l}</button>)}
          </div>
          <div className="bp-tastes" role="group" aria-label="المذاق">
            {TASTE_TILES.map(([g, l]) => <button key={g} type="button" aria-pressed={draft.goal === g} onClick={() => set({ goal: draft.goal === g ? 'متوازنة' : g })}>{l}</button>)}
          </div>
        </div>}
      </div>

      {!items.length ? <div className="banner info small"><I.Info size={18} /><span>اختر المحصول أولًا.</span></div> : <>
        <small className="bp-lbl">{items.length} {items.length === 1 ? 'وصفة مناسبة' : 'وصفات مناسبة'}</small>
        <div className="cr-list">
          {items.map(c => { const p = c.params; const id = `${c.key}`; const lab = c.key === 'lab'; const why = whyOf(c);
            return <div key={id} role="button" tabIndex={0} className={`cr-card${lab ? ' best' : ''}`} onClick={() => onUse(c)}
              onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onUse(c); } }}>
              <div className="cr-c1"><b dir="auto">{titleOf(c)}</b>
                <span className="cr-tags">{lab && <i>الأنسب</i>}<i className="g">{c.existingRecipeId ? 'محفوظة' : 'مبتكرة'}</i></span></div>
              <div className="cr-c2">{p.mode === 'iced' ? 'بارد' : 'حار'} · {p.doseG} غ · {cupMl(p)} مل{p.mode === 'iced' ? ` · ثلج ${p.iceG} غ` : ''}</div>
              <div className="cr-c3">{facts(c)}</div>
              {why.length > 0 && <ul className="cr-why">{why.map(r => <li key={r}>{r}</li>)}</ul>}
              <button type="button" className="cr-more" aria-expanded={more === id} onClick={e => { e.stopPropagation(); setMore(m => m === id ? null : id); }}>التفاصيل والمصادر</button>
              {more === id && <div className="stack small cr-detail" onClick={e => e.stopPropagation()}>
                <div><b>الصبات:</b><ol className="cr-pours">{p.pours.map((x, k) => <li key={k} className="num">{x.volumeMl} مل · {x.temperatureC}° · {PATTERN_AR[x.pattern] ?? x.pattern}{x.pauseAfterS ? ` · انتظار ${x.pauseAfterS}ث` : ''}{x.vibrateBefore || x.vibrateAfter ? ' · اهتزاز' : ''}</li>)}</ol></div>
                {!lab && c.aim && <div>{c.aim}</div>}
                {c.fromSource.length > 0 && <div><b>كما نُشر:</b><ul className="cr-why">{c.fromSource.map(x => <li key={x}>{x}</li>)}</ul></div>}
                {c.derived.length > 0 && <div><b>حسبه المحرك:</b><ul className="cr-why">{c.derived.map(x => <li key={x}>{x}</li>)}</ul></div>}
                {c.sources.length > 0 && <div><b>المصادر:</b><ul className="cr-why">{c.sources.map(s => <li key={`${s.by}${s.title}`}>{s.by}{s.via ? ` ${s.via}` : ''}{s.title ? ` — «${s.title}»` : ''}{s.link ? <> · <a href={s.link} target="_blank" rel="noopener noreferrer">الرابط</a></> : null}</li>)}</ul></div>}
                {!c.existingRecipeId && <small className="muted">اقتراح تجريبي، لم يُجرَّب عندكم بعد.</small>}
              </div>}
            </div>; })}
        </div>
      </>}
    </div>
  </Sheet>;
}
