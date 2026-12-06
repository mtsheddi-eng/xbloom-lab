import { useState } from 'react';
import { brewRatio, cupMl, cupRatio, derive, ICE, ICE_PRESETS, icedWarnings, iceShareOf, steps, yieldMl, type BrewView } from '../domain/brew';
import { SAFE, validate, type BrewMode, type RecipeParams } from '../domain/recipe';
import { Seg } from '../ui/kit';
import { IssueList, NumInput } from './RecipeEditor';
import * as I from '../ui/icons';

/** This brew's view of a saved recipe (mode + amount). Never saved; worked out from the original every time. */
export function useBrewView(orig: RecipeParams | null | undefined, startMode?: BrewMode, iceShare?: number) {
  const [view, setView] = useState<BrewView>(() => (startMode && orig && startMode !== orig.mode ? { mode: startMode, ...(startMode === 'iced' && iceShare ? { iceShare } : {}) } : {}));
  const P = orig ? derive(orig, view) : null;
  const changed = !!orig && !!P && P !== orig;
  return { view, setView, P, changed, reset: () => setView({}) };
}


/**
 * Mode switch + amount steppers + what to do, for one brew. The saved recipe is never touched.
 * Hot: grams ↔ water. Iced: grams ↔ whole cup (hot water + ice); the split shows how much the machine pours and how much ice goes in the server.
 */
export function BrewPlan({ orig, P, view, setView, changed, reset, showSteps = false }: { orig: RecipeParams; P: RecipeParams; view: BrewView; setView: (v: BrewView) => void; changed: boolean; reset: () => void; showSteps?: boolean }) {
  const iced = P.mode === 'iced';
  const cup = cupMl(P);
  const k = cup / P.doseG; // strength stays fixed
  const set = (a: { dose?: number; cup?: number }) => {
    const base = { mode: view.mode, iceShare: view.iceShare };
    if (a.dose != null && Number.isFinite(a.dose)) setView({ ...base, doseG: Math.max(SAFE.doseG.min, Math.min(SAFE.doseG.max, Math.round(a.dose * 10) / 10)) });
    else if (a.cup != null && Number.isFinite(a.cup)) setView({ ...base, cupMl: Math.max(Math.round(SAFE.doseG.min * k), Math.min(Math.round(SAFE.doseG.max * k), a.cup)) });
  };
  const keepAmount = { doseG: view.doseG, cupMl: view.cupMl };
  const issues = changed ? validate(P).filter(x => x.severity === 'error' || x.field === 'doseG') : [];
  const share = Math.round(iceShareOf(P) * 20) / 20;
  const preset = ICE_PRESETS.find(x => Math.abs(x - share) < 0.01);
  const [custom, setCustom] = useState(false);
  const setShare = (v: number) => setView({ ...keepAmount, mode: view.mode, iceShare: Math.max(ICE.min, Math.min(ICE.max, Math.round(v * 20) / 20)) });
  const warns = icedWarnings(P);
  return (
    <div className="amount">
      <div className={`mode-seg ${iced ? 'is-iced' : 'is-hot'}`}>
        <Seg value={P.mode} onChange={m => setView({ ...keepAmount, mode: m === orig.mode ? undefined : m })}
          options={[['hot', 'حار'], ['iced', 'بارد']]} label="طريقة التحضير" />
      </div>
      <div className="amount-row"><span className="lbl">البن</span>
        <button className="icon-btn soft" aria-label="بن أقل" onClick={() => set({ dose: Math.round(P.doseG) - 1 })}><I.Minus /></button>
        <div className="val"><NumInput label="البن بالجرام" value={P.doseG} onChange={n => set({ dose: n })} /><span>غ</span></div>
        <button className="icon-btn soft" aria-label="بن أكثر" onClick={() => set({ dose: Math.round(P.doseG) + 1 })}><I.Plus /></button></div>
      <div className="amount-row"><span className="lbl">{iced ? <>الإجمالي<small>ماء + ثلج</small></> : 'الماء'}</span>
        <button className="icon-btn soft" aria-label={iced ? 'إجمالي أقل' : 'ماء أقل'} onClick={() => set({ cup: Math.round(cup / 10) * 10 - 10 })}><I.Minus /></button>
        <div className="val"><NumInput label={iced ? 'إجمالي الماء والثلج' : 'الماء بالملّي'} value={cup} onChange={n => set({ cup: n })} /><span>مل</span></div>
        <button className="icon-btn soft" aria-label={iced ? 'إجمالي أكثر' : 'ماء أكثر'} onClick={() => set({ cup: Math.round(cup / 10) * 10 + 10 })}><I.Plus /></button></div>

      {iced && <>
        <div className="split">
          <div className="part hotw"><I.Flame size={16} /><span><b className="num">{P.brewWaterMl}</b> مل</span><small>ماء حار — يصبه الجهاز</small></div>
          <div className="part ice"><I.Snow size={16} /><span><b className="num">{P.iceG}</b> غ</span><small>ثلج — في السيرفر قبل التشغيل</small></div>
        </div>
        {P.postBrewWaterMl > 0 && <div className="small muted">+ <span className="num">{P.postBrewWaterMl}</span> مل ماء تضيفه بعد التحضير</div>}
        <div className="split-opts" role="group" aria-label="توزيع الماء والثلج">
          {ICE_PRESETS.map(v => <button key={v} type="button" className="chip sm" aria-pressed={!custom && preset === v} onClick={() => { setCustom(false); setShare(v); }}>
            <span className="num">{Math.round((1 - v) * 100)}/{Math.round(v * 100)}</span></button>)}
          <button type="button" className="chip sm" aria-pressed={custom || preset === undefined} onClick={() => setCustom(true)}>مخصص</button>
        </div>
        {(custom || preset === undefined) && <div className="row between small"><span className="muted">الثلج <b className="num">{Math.round(share * 100)}٪</b> من الإجمالي</span>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="icon-btn soft sm" aria-label="ثلج أقل" disabled={share <= ICE.min + 1e-6} onClick={() => setShare(share - ICE.step)}><I.Minus size={18} /></button>
            <button type="button" className="icon-btn soft sm" aria-label="ثلج أكثر" disabled={share >= ICE.max - 1e-6} onClick={() => setShare(share + ICE.step)}><I.Plus size={18} /></button></div></div>}
        {warns.map(w => <div key={w} className="issue warning small"><I.Alert size={16} /><span>{w}</span></div>)}
      </>}

      <div className="facts small">
        <span>نسبة التحضير <b className="num">1:{cupRatio(P)}</b></span>
        {iced && <span>الماء الحار وحده <b className="num">1:{brewRatio(P)}</b></span>}
        <span>طحنة <b className="num">{P.grindSize}</b></span>
        <span>في الكوب ≈ <b className="num">{yieldMl(P)}</b> مل</span>
      </div>
      {showSteps && <ol className="brew-steps small">{steps(P).map(s => <li key={s}>{s}</li>)}</ol>}

      {P.mode !== orig.mode && <div className="small muted">{orig.mode === 'hot' ? 'الأصل حار: نفس القوة، جزء من الماء صار ثلج، ترطيب البن كما هو، وطحن أنعم.' : 'الأصل بارد: نفس القوة، الثلج صار ماء، ترطيب البن كما هو، وطحن أخشن.'}</div>}
      {changed && <div className="row between small"><span style={{ color: 'var(--primary)' }}>لهذا التحضير فقط — الوصفة المحفوظة ما تتغير.</span>
        <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={reset}><I.Undo size={14} />الأصل</button></div>}
      {issues.length > 0 && <IssueList issues={issues} />}
    </div>
  );
}
