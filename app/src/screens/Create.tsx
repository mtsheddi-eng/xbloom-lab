// «ابتكر لي وصفة»: the candidates the engine builds for the choices on the «حضّر» page. Nothing here computes a recipe —
// it only shows what createRecipes() returned (name, basis, why, key settings) and hands the chosen one back to the page.
import { useEffect, useState } from 'react';
import { Sheet } from '../ui/kit';
import * as I from '../ui/icons';
import { cupMl } from '../domain/brew';
import type { Creation } from '../domain/create';

const meanT = (c: Creation) => Math.round(c.params.pours.reduce((a, x) => a + x.temperatureC * x.volumeMl, 0) / Math.max(1, c.params.brewWaterMl));

export function CreateSheet({ open, onClose, items, onUse }: { open: boolean; onClose: () => void; items: Creation[]; onUse: (c: Creation) => void }) {
  const [i, setI] = useState(0);
  useEffect(() => { if (open) setI(0); }, [open]);
  const c = items[Math.min(i, items.length - 1)];
  const n = items.length;
  const p = c?.params;
  return <Sheet open={open} onClose={onClose} title="ابتكر لي وصفة"
    footer={c ? <button className="btn primary block big" onClick={() => onUse(c)}><I.Check size={20} />{c.existingRecipeId ? 'استخدم الوصفة المحفوظة' : 'استخدم هذه'}</button> : undefined}>
    {!c || !p ? <div className="banner info small"><I.Info size={18} /><span>اختر المحصول أولًا.</span></div> : <div className="stack cr">
      <div className="cr-nav">
        <button type="button" className="icon-btn" aria-label="السابقة" disabled={n < 2} onClick={() => setI((i + n - 1) % n)}><I.Chevron size={20} style={{ transform: 'scaleX(-1)' }} /></button>
        <div className="cr-dots" role="tablist" aria-label="البدائل">{items.map((x, k) => <button key={x.key} type="button" role="tab" aria-selected={k === i} aria-label={x.name} className={k === i ? 'on' : ''} onClick={() => setI(k)} />)}</div>
        <button type="button" className="icon-btn" aria-label="التالية" disabled={n < 2} onClick={() => setI((i + 1) % n)}><I.Chevron size={20} /></button>
      </div>
      <div className="cr-card">
        <div className="cr-top"><b dir="auto">{c.name}</b><span className="bp-badge">{c.existingRecipeId ? 'محفوظة' : 'مبتكرة'}</span></div>
        <div className="cr-basis">{c.basisAr}</div>
        {c.aim && <small className="muted">{c.aim}</small>}
        <div className="cr-grid">
          <span><b className="num">{p.doseG}</b><small>غ بن</small></span>
          <span><b className="num">{p.brewWaterMl}</b><small>مل حار</small></span>
          {p.mode === 'iced' ? <span><b className="num">{p.iceG}</b><small>غ ثلج</small></span> : <span><b className="num">{cupMl(p)}</b><small>مل كوب</small></span>}
          <span><b className="num">{p.grindSize}</b><small>طحنة</small></span>
          <span><b className="num">{meanT(c)}°</b><small>حرارة</small></span>
          <span><b className="num">{p.pours.length}</b><small>صبات · ترطيب {p.pours[0].volumeMl}</small></span>
        </div>
        <ul className="cr-why">{c.reasons.filter(r => r !== c.aim).slice(0, 3).map(r => <li key={r}>{r}</li>)}</ul>
        {!c.existingRecipeId && c.basisAr !== 'اقتراح تجريبي' && <small className="muted">اقتراح تجريبي، لم تُجرَّب عندكم بعد.</small>}
      </div>
      <details className="fold">
        <summary><span>كيف بُنيت</span><span className="grow" /><I.Chevron size={16} /></summary>
        <div className="stack small" style={{ gap: 8, paddingBottom: 6 }}>
          {c.fromSource.length > 0 && <div><b>كما نُشر:</b><ul className="cr-why">{c.fromSource.map(x => <li key={x}>{x}</li>)}</ul></div>}
          {c.derived.length > 0 && <div><b>حسبه المحرك:</b><ul className="cr-why">{c.derived.map(x => <li key={x}>{x}</li>)}</ul></div>}
          {c.sources.length > 0 && <div><b>المصادر:</b><ul className="cr-why">{c.sources.map(s => <li key={`${s.by}${s.title}`}>{s.by}{s.via ? ` ${s.via}` : ''}{s.title ? ` — «${s.title}»` : ''}{s.link ? <> · <a href={s.link} target="_blank" rel="noopener noreferrer">الرابط</a></> : null}</li>)}</ul></div>}
        </div>
      </details>
    </div>}
  </Sheet>;
}
