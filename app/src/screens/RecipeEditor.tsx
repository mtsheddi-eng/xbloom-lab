import { useState } from 'react';
import { API_RANGES, SAFE, compute, PATTERN_AR, validate, type Pour, type PourPattern, type RecipeParams } from '../domain/recipe';
import { scale } from '../domain/brew';
import { Field, ModeSwitch, Seg } from '../ui/kit';
import { Stepper } from './BrewBits';
import * as I from '../ui/icons';

/** what an Arabic keyboard types: ١٨٫٥ (and 18,5) is 18.5 */
export const digits = (s: string) => s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0)).replace(/[٫,،]/g, '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1');
const num = (s: string) => (s.trim() === '' || s === '.' ? NaN : Number(s));
const show = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? '' : String(n));

export function NumInput({ value, onChange, label, step }: { value: number; onChange: (n: number) => void; label?: string; step?: number }) {
  const [txt, setTxt] = useState(show(value));
  const [last, setLast] = useState(value);
  if (value !== last && !(Number.isNaN(value) && Number.isNaN(last))) { setLast(value); setTxt(show(value)); }
  return <input aria-label={label} dir="ltr" inputMode="decimal" step={step} value={txt}
    onChange={e => { const t = digits(e.target.value); setTxt(t); const n = num(t); setLast(n); onChange(n); }} />;
}

/** Full recipe editor. Validation is live; nothing is sent anywhere from here. */
export function RecipeEditor({ value, onChange }: { value: RecipeParams; onChange: (p: RecipeParams) => void }) {
  const [lockRatio, setLockRatio] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const p = value;
  const c = compute(p);
  const issues = validate(p);
  const set = (patch: Partial<RecipeParams>) => onChange({ ...p, ...patch });
  const setPour = (i: number, patch: Partial<Pour>) => onChange({ ...p, pours: p.pours.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  const changeDose = (n: number) => {
    if (lockRatio && Number.isFinite(n) && n >= SAFE.doseG.min && n <= SAFE.doseG.max && p.doseG > 0 && p.pours.every(x => Number.isFinite(x.volumeMl))) onChange(scale(p, n));
    else set({ doseG: n });
  };

  return (
    <div className="stack">
      <ModeSwitch value={p.mode === 'iced' ? 'iced' : 'hot'} onChange={m => set({ mode: m, ...(m === 'hot' ? { iceG: 0, postBrewWaterMl: 0 } : {}) })} label="نوع التحضير" />
      <div className="grid2">
        <Field label="البن (g)"><NumInput value={p.doseG} onChange={changeDose} /></Field>
        <Field label="ماء التحضير (ml)"><NumInput value={p.brewWaterMl} onChange={n => set({ brewWaterMl: n })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={lockRatio} onChange={e => setLockRatio(e.target.checked)} />
        ثبّت النسبة: تغيير البن يعيد حساب الماء والصبات</label>
      {p.mode === 'iced' && <div className="grid2">
        <Field label="ثلج تضيفه بنفسك (g)"><NumInput value={p.iceG} onChange={n => set({ iceG: Number.isNaN(n) ? 0 : n })} /></Field>
        <Field label="ماء بعد التقطير (ml)"><NumInput value={p.postBrewWaterMl} onChange={n => set({ postBrewWaterMl: Number.isNaN(n) ? 0 : n })} /></Field>
      </div>}
      <Field label={`الطحنة (${API_RANGES.grindSize.min}–${API_RANGES.grindSize.max})`}><NumInput value={p.grindSize} onChange={n => set({ grindSize: Number.isFinite(n) ? Math.round(n) : n })} /></Field>
      {p.grindSize > 80 && <small className="bp-note">الجهاز يطحن لين 80. فوقها ما يقبلها وقت التحضير.</small>}
      <div className="grid3">
        <div className="stat"><b className="num">{c.pourTotalMl}</b><span>مجموع الصبات</span></div>
        <div className="stat"><b className="num">{c.ratio ? `1:${c.ratio}` : '—'}</b><span>النسبة</span></div>
        <div className="stat"><b className="num">~{Math.round(c.estTimeS / 60 * 10) / 10}</b><span>دقيقة</span></div>
      </div>
      {p.mode === 'iced' && <p className="muted small">الكوب كامل: <bdi dir="ltr" className="num">{c.finalBeverageTargetMl} ml</bdi> (ماء + ثلج).</p>}

      <div className="pe">
        <div className="pe-h"><b>الصبات</b><small className="muted">اضغط الصبة لتعديلها</small></div>
        <div className="pe-list">{p.pours.map((x, i) => {
          const isOpen = open === i;
          return <div key={i} className={`pe-row${isOpen ? ' open' : ''}`}>
            <button type="button" className="pe-sum" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : i)}>
              <span className="pe-n num">{i + 1}</span>
              <span className="pe-main"><bdi dir="ltr"><b className="num">{show(x.volumeMl) || '—'}</b> ml</bdi>
                <small><bdi dir="ltr" className="num">{show(x.temperatureC) || '—'}°</bdi> · {PATTERN_AR[x.pattern] ?? '—'}</small></span>
              <span className="pe-wait">{x.pauseAfterS > 0 ? <>{'انتظار'} <b className="num">{x.pauseAfterS}</b> ث</> : i === p.pours.length - 1 ? 'الأخيرة' : 'بدون انتظار'}</span>
              <I.Chevron size={16} className="pe-chev" />
            </button>
            {isOpen && <div className="pe-body">
              <div className="pe-grid">
                <div><small>الكمية</small><Stepper label={`الصبة ${i + 1} الكمية`} unit="ml" step={5} lo={0} hi={500} value={Number.isFinite(x.volumeMl) ? x.volumeMl : 0} onChange={n => setPour(i, { volumeMl: n })} /></div>
                <div><small>الحرارة</small><Stepper label={`الصبة ${i + 1} الحرارة`} unit="°" step={1} lo={API_RANGES.temperatureC.min} hi={API_RANGES.temperatureC.max} value={Number.isFinite(x.temperatureC) ? x.temperatureC : 93} onChange={n => setPour(i, { temperatureC: n })} /></div>
                <div><small>{'الانتظار بعدها'}</small><Stepper label={`الصبة ${i + 1} الانتظار`} unit="ث" step={5} lo={API_RANGES.pauseAfterS.min} hi={API_RANGES.pauseAfterS.max} value={Number.isFinite(x.pauseAfterS) ? x.pauseAfterS : 0} onChange={n => setPour(i, { pauseAfterS: n })} /></div>
                <div><small>التدفق</small><Stepper label={`الصبة ${i + 1} التدفق`} unit="ml/s" step={0.1} lo={API_RANGES.flowMlS.min} hi={API_RANGES.flowMlS.max} value={Number.isFinite(x.flowMlS) ? x.flowMlS : 3} onChange={n => setPour(i, { flowMlS: n })} /></div>
              </div>
              <Seg value={API_RANGES.patterns.includes(x.pattern) ? x.pattern : ('spiral' as PourPattern)} onChange={pt => setPour(i, { pattern: pt })} label={`الصبة ${i + 1} النمط`}
                options={(['spiral', 'circular', 'centered'] as PourPattern[]).map(pt => [pt, PATTERN_AR[pt]] as [PourPattern, string])} />
              {p.pours.length > 1 && <button type="button" className="link-btn pe-del" onClick={() => { onChange({ ...p, pours: p.pours.filter((_, j) => j !== i) }); setOpen(null); }}><I.Trash size={16} />احذف الصبة</button>}
            </div>}
          </div>; })}</div>
        <button type="button" className="btn soft block" disabled={p.pours.length >= SAFE.maxPours} onClick={() => {
          const lastP = p.pours[p.pours.length - 1];
          const left = Math.round((p.brewWaterMl || 0) - p.pours.reduce((s, y) => s + (Number.isFinite(y.volumeMl) ? y.volumeMl : 0), 0));
          onChange({ ...p, pours: [...p.pours, { volumeMl: left >= 10 ? left : 50, temperatureC: lastP?.temperatureC ?? 93, flowMlS: lastP?.flowMlS ?? 3, pattern: lastP?.pattern ?? 'spiral', pauseAfterS: 0 }] });
          setOpen(p.pours.length);
        }}><I.Plus size={16} />أضف صبة</button>
      </div>
      <details className="pe-adv"><summary><I.Chevron size={16} />متقدم</summary>
        <Field label={`سرعة المطحنة (${API_RANGES.grindRpm.min}–${API_RANGES.grindRpm.max})`}><NumInput value={p.grindRpm} onChange={n => set({ grindRpm: Number.isFinite(n) ? Math.round(n) : n })} /></Field>
      </details>
      <IssueList issues={issues} />
    </div>
  );
}

export function IssueList({ issues }: { issues: ReturnType<typeof validate> }) {
  if (!issues.length) return <div className="issue okay"><I.Check size={18} /><span>الوصفة مضبوطة.</span></div>;
  return <div>{issues.map((i, k) => (
    <div key={k} className={`issue ${i.severity}`}>{i.severity === 'error' ? <I.Alert size={18} /> : <I.Info size={18} />}<span>{i.message}{i.suggestion && <span className="small" style={{ display: 'block' }}>اقتراح: {i.suggestion}</span>}</span></div>
  ))}</div>;
}
