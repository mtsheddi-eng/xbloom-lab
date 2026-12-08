import { useState } from 'react';
import { API_RANGES, SAFE, compute, PATTERN_AR, validate, type Pour, type PourPattern, type RecipeParams } from '../domain/recipe';
import { scale } from '../domain/brew';
import { Field, Seg } from '../ui/kit';
import * as I from '../ui/icons';

const num = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))));
const show = (n: number | undefined) => (n === undefined || Number.isNaN(n) ? '' : String(n));

export function NumInput({ value, onChange, label, step }: { value: number; onChange: (n: number) => void; label?: string; step?: number }) {
  const [txt, setTxt] = useState(show(value));
  const [last, setLast] = useState(value);
  if (value !== last && !(Number.isNaN(value) && Number.isNaN(last))) { setLast(value); setTxt(show(value)); }
  return <input aria-label={label} dir="ltr" inputMode="decimal" step={step} value={txt}
    onChange={e => { const t = e.target.value.replace(/[^\d.٠-٩]/g, ''); setTxt(t); const n = num(t); setLast(n); onChange(n); }} />;
}

/** Full recipe editor. Validation is live; nothing is sent anywhere from here. */
export function RecipeEditor({ value, onChange }: { value: RecipeParams; onChange: (p: RecipeParams) => void }) {
  const [lockRatio, setLockRatio] = useState(true);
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
      <Seg value={p.mode} onChange={m => set({ mode: m, ...(m === 'hot' ? { iceG: 0, postBrewWaterMl: 0 } : {}) })} options={[['hot', 'حار'], ['iced', 'بارد']]} label="نوع التحضير" />
      <div className="grid2">
        <Field label="البن (غ)"><NumInput value={p.doseG} onChange={changeDose} /></Field>
        <Field label="ماء التحضير (مل)"><NumInput value={p.brewWaterMl} onChange={n => set({ brewWaterMl: n })} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={lockRatio} onChange={e => setLockRatio(e.target.checked)} />
        ثبّت النسبة: تغيير البن يعيد حساب الماء والصبات</label>
      {p.mode === 'iced' && <div className="grid2">
        <Field label="ثلج تضيفه بنفسك (غ)"><NumInput value={p.iceG} onChange={n => set({ iceG: Number.isNaN(n) ? 0 : n })} /></Field>
        <Field label="ماء بعد التقطير (مل)"><NumInput value={p.postBrewWaterMl} onChange={n => set({ postBrewWaterMl: Number.isNaN(n) ? 0 : n })} /></Field>
      </div>}
      <div className="grid2">
        <Field label={`الطحنة (${API_RANGES.grindSize.min}–${API_RANGES.grindSize.max})`}><NumInput value={p.grindSize} onChange={n => set({ grindSize: Number.isFinite(n) ? Math.round(n) : n })} /></Field>
        <Field label={`سرعة المطحنة (${API_RANGES.grindRpm.min}–${API_RANGES.grindRpm.max})`}><NumInput value={p.grindRpm} onChange={n => set({ grindRpm: Number.isFinite(n) ? Math.round(n) : n })} /></Field>
      </div>
      <div className="grid3">
        <div className="stat"><b className="num">{c.pourTotalMl}</b><span>مجموع الصبات</span></div>
        <div className="stat"><b className="num">{c.ratio ? `1:${c.ratio}` : '—'}</b><span>النسبة</span></div>
        <div className="stat"><b className="num">~{Math.round(c.estTimeS / 60 * 10) / 10}</b><span>دقيقة تقريبًا</span></div>
      </div>
      {p.mode === 'iced' && <p className="muted small">المجموع المستهدف في الكوب ≈ <span className="num">{c.finalBeverageTargetMl}</span> (ماء التحضير + الثلج + الماء المضاف). الثلج لا يُرسل إلى صبات الجهاز.</p>}

      <div>
        <div className="row between"><b>الصبات</b>
          <button type="button" className="btn sm" disabled={p.pours.length >= 8} onClick={() => {
            const lastP = p.pours[p.pours.length - 1];
            onChange({ ...p, pours: [...p.pours, { volumeMl: NaN, temperatureC: lastP?.temperatureC ?? NaN, flowMlS: lastP?.flowMlS ?? 3, pattern: lastP?.pattern ?? 'spiral', pauseAfterS: 0 }] });
          }}><I.Plus size={16} />صبة</button></div>
        <div className="table-wrap">
          <table className="pours edit"><thead><tr><th>#</th><th>مل</th><th>°م</th><th>مل/ث</th><th>النمط</th><th>انتظار ث</th><th></th></tr></thead>
            <tbody>{p.pours.map((x, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td><NumInput label={`الصبة ${i + 1} الكمية`} value={x.volumeMl} onChange={n => setPour(i, { volumeMl: n })} /></td>
                <td><NumInput label={`الصبة ${i + 1} الحرارة`} value={x.temperatureC} onChange={n => setPour(i, { temperatureC: n })} /></td>
                <td><NumInput label={`الصبة ${i + 1} التدفق`} value={x.flowMlS} onChange={n => setPour(i, { flowMlS: n })} step={0.1} /></td>
                <td><select aria-label={`الصبة ${i + 1} النمط`} value={x.pattern} onChange={e => setPour(i, { pattern: e.target.value as PourPattern })}>
                  {!API_RANGES.patterns.includes(x.pattern) && <option value={x.pattern ?? ''}>—</option>}
                  {API_RANGES.patterns.map(pt => <option key={pt} value={pt}>{PATTERN_AR[pt]}</option>)}</select></td>
                <td><NumInput label={`الصبة ${i + 1} الانتظار`} value={x.pauseAfterS} onChange={n => setPour(i, { pauseAfterS: n })} /></td>
                <td>{p.pours.length > 1 && <button type="button" className="icon-btn" aria-label={`حذف الصبة ${i + 1}`} onClick={() => onChange({ ...p, pours: p.pours.filter((_, j) => j !== i) })}><I.Trash size={18} /></button>}</td>
              </tr>))}
            </tbody></table>
        </div>
        <p className="muted small">«انتظار» = الوقت بعد انتهاء الصبة قبل التالية (للصبة الأولى هو وقت ترطيب البن).</p>
      </div>
      <IssueList issues={issues} />
    </div>
  );
}

export function IssueList({ issues }: { issues: ReturnType<typeof validate> }) {
  if (!issues.length) return <div className="issue okay"><I.Check size={18} /><span>كل القيم ضمن الحدود ومجموع الصبات صحيح.</span></div>;
  return <div>{issues.map((i, k) => (
    <div key={k} className={`issue ${i.severity}`}>{i.severity === 'error' ? <I.Alert size={18} /> : <I.Info size={18} />}<span>{i.message}{i.suggestion && <span className="small" style={{ display: 'block' }}>اقتراح: {i.suggestion}</span>}</span></div>
  ))}</div>;
}
