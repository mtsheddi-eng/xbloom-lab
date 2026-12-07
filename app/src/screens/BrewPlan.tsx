import { useState } from 'react';
import { cupMl, derive, ICE, ICE_PRESETS, icedWarnings, iceShareOf, steps, type BrewView } from '../domain/brew';
import { SAFE, validate, type BrewMode, type RecipeParams } from '../domain/recipe';
import { IssueList, NumInput } from './RecipeEditor';
import * as I from '../ui/icons';
import { Tween } from '../ui/kit';

/** This brew's view of a saved recipe (mode + amount). Never saved; worked out from the original every time. */
export function useBrewView(orig: RecipeParams | null | undefined, startMode?: BrewMode, iceShare?: number) {
  const [view, setView] = useState<BrewView>(() => (startMode && orig && startMode !== orig.mode ? { mode: startMode, ...(startMode === 'iced' && iceShare ? { iceShare } : {}) } : {}));
  const P = orig ? derive(orig, view) : null;
  const changed = !!orig && !!P && P !== orig;
  return { view, setView, P, changed, reset: () => setView({}) };
}


/** Hot / iced, as two drawn cups. */
export function ModeSwitch({ value, onChange }: { value: BrewMode; onChange: (m: BrewMode) => void }) {
  return <div className="mode-switch" role="radiogroup" aria-label="حار أو بارد">
    <button type="button" role="radio" aria-checked={value === 'hot'} className="hot" onClick={() => onChange('hot')}><I.HotArt size={44} on={value === 'hot'} animate /><span>حار</span></button>
    <button type="button" role="radio" aria-checked={value === 'iced'} className="iced" onClick={() => onChange('iced')}><I.IcedArt size={44} on={value === 'iced'} /><span>بارد</span></button>
  </div>;
}

type Unit = 'ml' | 'g';
const readUnit = (): Unit => { try { return localStorage.getItem('xbl-unit') === 'g' ? 'g' : 'ml'; } catch { return 'ml'; } };
/** One amount: the cup in ml (hot water, or hot water + ice) or the coffee in grams — the other is worked out and shown under it. */
export function CupAmount({ dose, cup, iced, onDose, onCup }: { dose: number; cup: number; iced: boolean; onDose: (g: number) => void; onCup: (ml: number) => void }) {
  const [unit, setUnitRaw] = useState<Unit>(readUnit);
  const setUnit = (u: Unit) => { setUnitRaw(u); try { localStorage.setItem('xbl-unit', u); } catch { /* private mode */ } };
  const ml = unit === 'ml';
  const label = ml ? (iced ? 'إجمالي الماء والثلج' : 'الماء بالملّي') : 'البن بالجرام';
  const step = (d: number) => ml ? onCup(Math.round(cup / 10) * 10 + d * 10) : onDose(Math.round(dose) + d);
  return <div className="cup-amount">
    <div className="row between"><span className="lbl">{ml ? (iced ? 'الكوب (ماء + ثلج)' : 'الكوب') : 'البن'}</span>
      <div className="unit-seg" role="group" aria-label="الوحدة"><button type="button" aria-pressed={ml} onClick={() => setUnit('ml')}>مل</button><button type="button" aria-pressed={!ml} onClick={() => setUnit('g')}>غ</button></div></div>
    <div className="big-step">
      <button type="button" className="icon-btn soft" aria-label="أقل" onClick={() => step(-1)}><I.Minus /></button>
      <div className="val"><NumInput label={label} value={ml ? cup : dose} onChange={n => Number.isFinite(n) && (ml ? onCup(n) : onDose(n))} /><span>{ml ? 'مل' : 'غ'}</span></div>
      <button type="button" className="icon-btn soft" aria-label="أكثر" onClick={() => step(1)}><I.Plus /></button>
    </div>
    <div className="sub small muted">{ml ? <>البن <b className="num">{dose}</b> غ</> : <>{iced ? 'الكوب' : 'الماء'} <b className="num">{cup}</b> مل</>} · بنفس النسبة</div>
  </div>;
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
  const share = iceShareOf(P); // exact — what is shown is what is sent
  const preset = ICE_PRESETS.find(x => Math.abs(x - share) < 0.005);
  const [custom, setCustom] = useState(false);
  const setShare = (v: number) => setView({ ...keepAmount, mode: view.mode, iceShare: Math.max(ICE.min, Math.min(ICE.max, Math.round(v * 20) / 20)) });
  const stepShare = (dir: 1 | -1) => setShare(Math.round(share * 20) / 20 + dir * ICE.step);
  const warns = icedWarnings(P);
  return (
    <div className="amount">
      <ModeSwitch value={P.mode} onChange={m => setView({ ...keepAmount, mode: m === orig.mode ? undefined : m })} />
      <CupAmount dose={P.doseG} cup={cup} iced={iced} onDose={g => set({ dose: g })} onCup={ml => set({ cup: ml })} />

      {iced && <>
        <div className="split">
          <div className="part hotw"><I.Flame size={16} /><span><b className="num"><Tween v={P.brewWaterMl} fromZero /></b> مل</span><small>ماء حار — يصبه الجهاز</small></div>
          <div className="part ice"><I.Snow size={16} /><span><b className="num"><Tween v={P.iceG} fromZero /></b> غ</span><small>ثلج — في السيرفر قبل التشغيل</small></div>
        </div>
        {P.postBrewWaterMl > 0 && <div className="small muted">+ <span className="num">{P.postBrewWaterMl}</span> مل ماء تضيفه بعد التحضير</div>}
        <details className="fold">
          <summary><span>التوزيع</span><span className="grow" /><b className="num">{100 - Math.round(share * 100)}/{Math.round(share * 100)}</b><I.Chevron size={16} /></summary>
          <div className="stack" style={{ gap: 8, paddingBottom: 6 }}>
            <div className="split-opts" role="group" aria-label="توزيع الماء والثلج">
              {ICE_PRESETS.map(v => <button key={v} type="button" className="chip sm" aria-pressed={!custom && preset === v} onClick={() => { setCustom(false); setShare(v); }}>
                <span className="num">{Math.round((1 - v) * 100)}/{Math.round(v * 100)}</span></button>)}
              <button type="button" className="chip sm" aria-pressed={custom || preset === undefined} onClick={() => setCustom(true)}>مخصص</button>
            </div>
            {(custom || preset === undefined) && <div className="row between small"><span className="muted">الثلج <b className="num">{Math.round(share * 100)}٪</b> من الإجمالي</span>
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className="icon-btn soft sm" aria-label="ثلج أقل" disabled={share <= ICE.min + 1e-6} onClick={() => stepShare(-1)}><I.Minus size={18} /></button>
                <button type="button" className="icon-btn soft sm" aria-label="ثلج أكثر" disabled={share >= ICE.max - 1e-6} onClick={() => stepShare(1)}><I.Plus size={18} /></button></div></div>}
          </div>
        </details>
        {warns.map(w => <div key={w} className="issue warning small"><I.Alert size={16} /><span>{w}</span></div>)}
      </>}

      {showSteps
        ? <details className="fold">
          <summary><span>تفاصيل التحضير</span><span className="grow" /><span className="muted small">طحنة <b className="num">{P.grindSize}</b></span><I.Chevron size={16} /></summary>
          <ol className="brew-steps small" style={{ paddingBottom: 6 }}>{steps(P).map(s => <li key={s}>{s}</li>)}</ol>
        </details>
        : <div className="facts small"><span>طحنة <b className="num">{P.grindSize}</b></span></div>}

      {P.mode !== orig.mode && <div className="small muted">{orig.mode === 'hot' ? 'الأصل حار: نفس القوة، جزء من الماء صار ثلج، ترطيب البن كما هو، وطحن أنعم.' : 'الأصل بارد: نفس القوة، الثلج صار ماء، ترطيب البن كما هو، وطحن أخشن.'}</div>}
      {changed && <div className="row between small"><span style={{ color: 'var(--primary)' }}>لهذا التحضير فقط — الوصفة المحفوظة ما تتغير.</span>
        <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={reset}><I.Undo size={14} />الأصل</button></div>}
      {issues.length > 0 && <IssueList issues={issues} />}
    </div>
  );
}
