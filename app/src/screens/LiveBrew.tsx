import { RName, Sheet, StarPick } from '../ui/kit';
import type { EndAsk } from './Direct';
import { canStayAwake } from '../lib/awake';
import { LiveCup, type CupNow } from './LiveCup';
import { StepsBar } from './wizard';
import { HOT_W, ICED_W } from '../lib/ar';
// Live brew screen. Plain numbers are readings from frames the machine sent; anything derived from the recipe plan carries a «تقديري» mark.
// Nothing estimated is ever shown as a reading.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as I from '../ui/icons';
import type { RecipeParams } from '../domain/recipe';
import { Flag } from '../ui/Origin';
import type { Session } from '../machine/session';
import { planOf, progressOf, plannedTimeAtWater } from '../machine/plan';

export function useTick(ms: number, on = true) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const h = setInterval(() => set(x => x + 1), ms); return () => clearInterval(h); }, [ms, on]);
}

const reducedMotion = () => false;   // motion stays on for everyone (owner's request)

/** eases a displayed number toward the latest reading (display only: the reading itself is never altered) */
export function useSmooth(target: number, tauMs = 260): number {
  const cur = useRef(target); const [, bump] = useState(0);
  useEffect(() => {
    if (reducedMotion()) { cur.current = target; bump(x => x + 1); return; }
    let raf = 0, prev = performance.now();
    const step = (now: number) => {
      const dt = now - prev; prev = now;
      const d = target - cur.current;
      if (Math.abs(d) < 0.02) { cur.current = target; bump(x => x + 1); return; }
      cur.current += d * (1 - Math.exp(-dt / tauMs));
      bump(x => x + 1); raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, tauMs]);
  return cur.current;
}

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];

/** Changing text never jumps: the old one slides up and fades while the new one comes in from below, both in the same spot
 *  (stacked in one grid cell, so nothing around them moves). `k` says when it is really a new thing (not every second's number). */
function Swap({ k, children, className = '' }: { k: string; children: React.ReactNode; className?: string }) {
  const [outs, setOuts] = useState<{ k: string; node: React.ReactNode; id: number }[]>([]);
  const prev = useRef<{ k: string; node: React.ReactNode }>({ k, node: children });
  const first = useRef(k), seq = useRef(0), alive = useRef(true);
  useEffect(() => {
    const p = prev.current; if (p.k === k) return;
    const id = ++seq.current;
    setOuts(o => [...o.filter(x => x.k !== k), { k: p.k, node: p.node, id }]);
    window.setTimeout(() => { if (alive.current) setOuts(o => o.filter(x => x.id !== id)); }, 480);
  }, [k]);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { prev.current = { k, node: children }; });   // the last thing shown, kept for its way out
  return <div className={`sw ${className}`}>
    {outs.map(x => <div key={`o${x.id}`} className="sw-i out" aria-hidden>{x.node}</div>)}
    <div key={k} className={`sw-i${k !== first.current ? ' in' : ''}`}>{children}</div>
  </div>;
}
const mmss = (sec: number) => { const t = Math.max(0, Math.round(sec)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

const ORD = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];

export function LiveBrew({ P, title, label, flag, session, finished, extra, note, starting, onRetry, onStop, onClose, onDone, onRate, below, before, ask, onAsk, lost, onLink, onEnd, next }: {
  P: RecipeParams; title: string; label?: string; flag?: string; session: Session; finished: boolean; extra: string | null; note?: string | null; starting?: boolean;
  onRetry?: () => void; onStop?: () => void; onClose: () => void; onDone?: () => void;
  below?: React.ReactNode;
  next?: { label: string; go: () => void } | null;   // another cup waits: the end of this one leads to preparing it
  onRate?: (n: number, vs?: -1 | 0 | 1) => void;             // a star touched in the full circle
  ask?: EndAsk; onAsk?: (x: 'done' | 'no' | 'wait') => void;   // «خلص الكوب؟»: the machine did not say how it ended
  lost?: boolean; onLink?: () => void; onEnd?: () => void;     // the link did not come back: connect again, or say how it ended
  before?: { stars: number; words: string } | null;   // this cup is a change of one I rated: ask only whether it is better
}) {
  useTick(250, true);
  const [askStop, setAskStop] = useState(false);
    const pl = planOf(P);
  const run = session.run;
  const nowT = session.nowT();
  const brewing = run?.brewingT != null;
  const elapsed = brewing ? ((run!.readyT ?? nowT) - run!.brewingT!) / 1000 : 0;
  const water = session.water;
  // the newest readings only, from the end: a long session never makes the live screen heavier
  const W = session.weights; let i0 = W.length; while (i0 > 0 && W[i0 - 1]!.t >= nowT - 1500) i0--;
  const recent = W.slice(i0).filter(w => w.water != null);
  const rising = recent.length > 1 && last(recent)!.water! - recent[0]!.water! > 0.4 && !finished;
  const prog = brewing && water != null ? progressOf(P, water, elapsed, rising) : null;
  const coffee = session.coffee;
  const target = P.brewWaterMl;
  const sw = useSmooth(brewing && water != null ? water : 0);
  const sc = useSmooth(brewing && coffee != null ? coffee : 0);

  const from = run ? (run.brewingT ?? run.startT) : 0;

  // which part we are in, from the water itself (a short stall in the readings mid-pour is not a rest):
  // a pour has started once its own water began (≥1 ml); before that, after an earlier pour, it is the rest
  const segNow = prog ? pl.segs[prog.pourIndex] : undefined;
  const segStarted = !!segNow && water != null && water >= segNow.cumMl - segNow.ml + 1;
  // (the last drops of the earlier pour still count as that pour's end: the rest shows at once, never «الصبة 2 · 0 ml» first)
  const waiting = !!prog && !finished && prog.phase !== 'drawdown' && prog.pourIndex > 0 && !segStarted
    && (pl.segs[prog.pourIndex - 1] ? pl.segs[prog.pourIndex - 1]!.endS - pl.segs[prog.pourIndex - 1]!.startS - pl.segs[prog.pourIndex - 1]!.pourS > 0 : false);   // no rest planned: straight to the next pour
  // estimate: the REAL water reading mapped onto the plan's clock (so a slower or faster machine corrects it); inside a pause the pause counts down
  let sinceRise = 0;
  if (waiting && water != null) { for (let i = W.length - 1; i >= 0 && W[i]!.t >= from; i--) { const w = W[i]!.water; if (w != null && w <= water - 0.4) { sinceRise = (nowT - W[i]!.t) / 1000; break; } } }
  const gapS = waiting && prog ? (() => { const sg = pl.segs[prog.pourIndex - 1]; return sg ? Math.max(0, sg.endS - sg.startS - sg.pourS) : 0; })() : 0;
  const drawdown = !!prog && !finished && prog.phase === 'drawdown';
  const remainS = finished ? 0 : prog && water != null ? Math.max(0, Math.round(pl.totalS - plannedTimeAtWater(pl, water) - Math.min(gapS, sinceRise))) : Math.round(pl.totalS);
  const dur = run && run.brewingT != null && run.readyT != null ? Math.round((run.readyT - run.brewingT) / 1000) : null;

  const [leaving, setLeaving] = useState(false);
  const leave = (then?: () => void) => { if (leaving) return; setLeaving(true); window.setTimeout(() => (then ?? onDone)?.(), 320); };
  const iced = P.mode === 'iced';
  const grinding = !brewing && session.lastState === 0x22 && !!run?.startSent;
  const pourIdx = prog ? prog.pourIndex : -1;
  const nextIdx = !brewing ? 0 : waiting ? pourIdx : drawdown ? -1 : pourIdx + 1;
  const nx = nextIdx >= 0 && nextIdx < pl.segs.length ? pl.segs[nextIdx] : null, np = nx ? P.pours[nextIdx] : null;
  // the rest counts from when the water really stopped (not from the plan's clock: a slower pour would end the count too early)
  const inS = waiting ? Math.max(0, Math.round(gapS - sinceRise)) : 0;
  const head = !brewing ? (grinding ? 'القهوة تطحن الحين' : starting ? 'نبدأ التحضير' : 'بانتظار الجهاز')
    : drawdown ? 'الماء ينزل الحين' : waiting ? `استراحة بعد الصبة ${ORD[pourIdx - 1] ?? pourIdx}` : prog ? `الصبة ${pourIdx + 1} من ${prog.pourCount}` : 'نحضّر قهوتك';
  const now = useRef<CupNow>(null as never);
  now.current = { level: finished ? 1 : brewing && target > 0 ? sw / target : 0, pouring: rising && !waiting && !drawdown && !finished, done: finished, iced,
    big: brewing ? String(Math.round(sw)) : grinding ? 'يطحن' : 'لحظة', small: brewing ? `من \u2066${target} ml\u2069` : grinding ? 'الصب يبدأ بعد شوي' : starting ? 'نرسل الوصفة للجهاز' : 'ننتظر الجهاز' };
  const sub = !brewing ? null : drawdown ? 'آخر الماء ينزل من الفلتر' : waiting && nx && np ? (inS > 0 ? <>الصبة {nextIdx + 1} بعد <b className="num">{inS}</b> ث · <bdi dir="ltr">{Math.round(nx.ml)} ml</bdi> · {np.temperatureC}°</> : <>الصبة {nextIdx + 1} تبدأ</>) : <>المتبقي تقريبًا <b className="num"><bdi dir="ltr">{mmss(remainS)}</bdi></b></>;

  return createPortal(
    <div className={`lb lv lv2${finished ? ' fin' : ''}${iced ? ' ice' : ''}${leaving ? ' leaving' : ''}`} role="dialog" aria-label="التحضير المباشر">
      <div className="lv-st4"><StepsBar n={4} /></div>
      {(() => { const [a, ...b] = (label ?? title).split(' · '); return <div className="lv-id"><h1 dir="auto">{flag && <span className="lv-flag"><Flag code={flag} size={30} /></span>}{a}</h1><small>{b.length > 0 && <><RName t={b.join(' · ')} /> · </>}<em className={iced ? 'c' : 'h'}>{iced ? ICED_W : HOT_W}</em> · <bdi dir="ltr">{P.doseG} g · {target} ml</bdi></small></div>; })()}
      <LiveCup of={now}>
        {finished && onRate && <div className="lcv-q">{before
          ? <><b>أحسن من المرة اللي قبل؟</b><div className="lcv-c">{([['أحسن', 1], ['نفسها', 0], ['أقل', -1]] as const).map(([t, k]) => <button key={t} type="button" onClick={() => onRate(Math.max(1, Math.min(5, before.stars + k)), k)}>{t}</button>)}</div></>
          : <><b>كيف طلعت؟</b><StarPick size={31} className="lcv-s" onPick={onRate} /></>}</div>}
      </LiveCup>
      <div className="lv-ps" aria-hidden>{pl.segs.map((sg, k) => <i key={k} style={{ flexGrow: sg.ml, ['--p' as string]: finished ? 1 : Math.max(0, Math.min(1, ((brewing ? sw : 0) - (sg.cumMl - sg.ml)) / Math.max(1, sg.ml))) }} />)}</div>
      {finished
        ? <>
          <div className="lv-say"><h2>بالعافية عليك</h2><p>{before ? <>التعديل: {before.words}</> : next ? 'ذقها على راحتك، ونذكّرك تقيّم الكوبين بعد شوي' : 'ذقها على راحتك، ونذكّرك تقيّمها بعد شوي'}</p></div>
          <div className="lv-stats three">
            <div><small>الماء</small><b dir="ltr">{Math.round(run?.maxWater || sw)}<em>ml</em></b></div>
            <div><small>الوقت</small><b dir="ltr">{dur != null ? mmss(dur) : '—'}</b></div>
            <div><small>الكوب</small><b dir="ltr">{(run?.maxCoffee || sc).toFixed(1)}<em>g</em></b></div>
          </div>
          {below}
          {extra && <div className="lv-note">{extra}</div>}
          {onDone && (next ? <div className="lv-foot two"><button type="button" className="lv-done-b" onClick={() => leave(next.go)}>جهّز الكوب الثاني<small dir="auto">{next.label}</small></button><button type="button" className="lv-no" onClick={() => leave()}>خلاص، ما أبيه</button></div>
            : <div className="lv-foot"><button type="button" className="lv-done-b" onClick={() => leave()}>تم</button></div>)}
        </>
        : <>
          <div className="lv-say" aria-live="polite"><Swap k={head}><h2>{head}</h2></Swap><p>{sub}</p></div>
          {note && <div className="issue warning"><I.Alert size={18} /><span>{note}</span>{!starting && !brewing && onRetry && <button className="btn sm" onClick={onRetry}>جرّب مرة ثانية</button>}</div>}
          {lost && <div className="issue warning"><I.Alert size={18} /><span className="grow">انقطع الاتصال بالجهاز</span><button type="button" className="btn sm" onClick={onLink}>اتصل</button></div>}
          {brewing && <div className="lv-cw"><span>وزن الكوب</span><b dir="ltr">{coffee != null ? sc.toFixed(1) : '0.0'} g</b></div>}
          {!canStayAwake() && <small className="lv-note">المس الشاشة كل شوي عشان ما تطفي.</small>}
          <div className="lv-foot">{lost ? <button type="button" className="lv-stop" onClick={onEnd}>إنهاء</button> : (brewing || run?.startSent) && onStop
            ? <button type="button" className="lv-stop" onClick={() => setAskStop(true)}>إيقاف التحضير</button>
            : <button type="button" className="lv-stop quiet" onClick={onClose}>إغلاق</button>}</div>
        </>}
      <div className="over-lb">
        <Sheet open={askStop && !finished} onClose={() => setAskStop(false)} title="نوقف التحضير؟" footer={<div className="row" style={{ gap: 10 }}><button type="button" className="btn grow" autoFocus onClick={() => setAskStop(false)}>كمّل</button><button type="button" className="btn danger grow" onClick={() => { setAskStop(false); onStop?.(); }}>وقّفه</button></div>}>
          <p style={{ margin: 0 }}>الجهاز بيوقف، وما تقدر تكمّل هالكوب.</p>
        </Sheet>
        <Sheet open={!!ask && !finished} onClose={() => onAsk?.('wait')} title="خلص الكوب؟" footer={<div className="row" style={{ gap: 10 }}><button type="button" className="btn grow" onClick={() => onAsk?.('no')}>لا، ما كمل</button><button type="button" className="btn primary grow" onClick={() => onAsk?.('done')}>إيه، خلص</button></div>}>
          <p style={{ margin: 0 }}>{ask === 'idle' ? 'الجهاز وقف قبل ما يقول لنا إنه خلص.' : ask === 'lost' ? 'الاتصال مقطوع، فما ندري وين وصل.' : 'الجهاز ما عنده تحضير نوقفه.'} إذا خلص نحسبه في تجاربنا.</p>
        </Sheet>
      </div>
    </div>, document.body);
}
