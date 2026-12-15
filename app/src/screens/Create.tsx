// «ابتكر لي وصفة»: the candidates the engine builds for the choices on the «حضّر» page. Nothing here computes a recipe —
// it only shows what createRecipes() returned and hands the chosen one back to the page.
import { useEffect, useState } from 'react';
import { Sheet } from '../ui/kit';
import * as I from '../ui/icons';
import { cupMl } from '../domain/brew';
import { PATTERN_AR } from '../domain/recipe';
import type { Creation } from '../domain/create';

const meanT = (c: Creation) => Math.round(c.params.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, c.params.brewWaterMl));

export function CreateSheet({ open, onClose, items, onUse }: { open: boolean; onClose: () => void; items: Creation[]; onUse: (c: Creation) => void }) {
  const [i, setI] = useState(0);
  useEffect(() => { if (open) setI(0); }, [open]);
  const n = items.length;
  const c = items[Math.min(i, n - 1)];
  const p = c?.params;
  const lab = c && c.key === 'lab';
  // one or two lines: why this one (the lab's pick: its basis and first reason; an alternative: how it differs and what that is expected to do)
  const why = !c ? [] : lab ? [c.basisAr, ...c.reasons.filter(r => r !== c.basisAr && r !== c.aim).slice(0, 1)] : [...(c.contrast?.points.length ? [`الفرق: ${c.contrast.points.slice(0, 3).join('، ')}`] : []), ...(c.contrast?.hypothesis ? [c.contrast.hypothesis] : [])];
  return <Sheet open={open} onClose={onClose} title="ابتكر لي وصفة"
    footer={c ? <button className="btn primary block big" onClick={() => onUse(c)}><I.Check size={20} />{c.existingRecipeId ? 'استخدم الوصفة المحفوظة' : 'استخدم هذه الوصفة'}</button> : undefined}>
    {!c || !p ? <div className="banner info small"><I.Info size={18} /><span>اختر المحصول أولًا.</span></div> : <div className="stack cr">
      <div className="cr-head">
        <b dir="auto">{c.name}</b>
        {n > 1 && <div className="cr-nav">
          <button type="button" className="icon-btn" aria-label="السابقة" onClick={() => setI((i + n - 1) % n)}><I.Chevron size={18} style={{ transform: 'scaleX(-1)' }} /></button>
          <span className="num cr-count" aria-live="polite">{Math.min(i, n - 1) + 1} من {n}</span>
          <button type="button" className="icon-btn" aria-label="التالية" onClick={() => setI((i + 1) % n)}><I.Chevron size={18} /></button>
        </div>}
      </div>
      <div className="cr-grid">
        <span><b className="num">{p.doseG}</b><small>بن غ</small></span>
        <span><b className="num">{p.brewWaterMl}</b><small>ماء مل</small></span>
        {p.mode === 'iced' ? <span><b className="num">{p.iceG}</b><small>ثلج غ</small></span> : <span><b className="num">{cupMl(p)}</b><small>كوب مل</small></span>}
        <span><b className="num">{p.grindSize}</b><small>طحن</small></span>
        <span><b className="num">{meanT(c)}°</b><small>حرارة</small></span>
        <span><b className="num">{p.pours.length}</b><small>صبات</small></span>
      </div>
      <ul className="cr-why">{why.map(r => <li key={r}>{r}</li>)}</ul>
      <details className="fold">
        <summary><span>التفاصيل والمصادر</span><span className="grow" /><I.Chevron size={16} /></summary>
        <div className="stack small" style={{ gap: 8, paddingBottom: 6 }}>
          <div><b>الصبات:</b><ol className="cr-pours">{p.pours.map((x, k) => <li key={k} className="num">{x.volumeMl} مل · {x.temperatureC}° · {PATTERN_AR[x.pattern] ?? x.pattern}{x.pauseAfterS ? ` · انتظار ${x.pauseAfterS}ث` : ''}{x.vibrateBefore || x.vibrateAfter ? ' · اهتزاز' : ''}</li>)}</ol></div>
          {!lab && c.aim && <div>{c.aim}</div>}
          {c.fromSource.length > 0 && <div><b>كما نُشر:</b><ul className="cr-why">{c.fromSource.map(x => <li key={x}>{x}</li>)}</ul></div>}
          {c.derived.length > 0 && <div><b>حسبه المحرك:</b><ul className="cr-why">{c.derived.map(x => <li key={x}>{x}</li>)}</ul></div>}
          {c.sources.length > 0 && <div><b>المصادر:</b><ul className="cr-why">{c.sources.map(s => <li key={`${s.by}${s.title}`}>{s.by}{s.via ? ` ${s.via}` : ''}{s.title ? ` — «${s.title}»` : ''}{s.link ? <> · <a href={s.link} target="_blank" rel="noopener noreferrer">الرابط</a></> : null}</li>)}</ul></div>}
          {!c.existingRecipeId && <small className="muted">اقتراح تجريبي، لم يُجرَّب عندكم بعد.</small>}
        </div>
      </details>
    </div>}
  </Sheet>;
}
