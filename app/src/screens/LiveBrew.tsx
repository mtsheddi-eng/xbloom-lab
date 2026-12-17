// Live brew screen. Plain numbers are readings from frames the machine sent; anything derived from the recipe plan carries a «تقديري» mark.
// Nothing estimated is ever shown as a reading.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as I from '../ui/icons';
import type { RecipeParams } from '../domain/recipe';
import type { Session } from '../machine/session';
import { planOf, plannedWaterAt, progressOf, plannedTimeAtWater } from '../machine/plan';

export const Real = () => <span className="lb-tag real">فعلي</span>;
export const Est = ({ t = 'تقديري' }: { t?: string }) => <span className="lb-tag est">{t}</span>;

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

/** keeps the screen on while a brew is being followed (not every browser allows it) */
export function useWakeLock(active: boolean): 'on' | 'off' | 'unsupported' {
  const [st, setSt] = useState<'on' | 'off' | 'unsupported'>('off');
  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const wl = (navigator as any).wakeLock; if (!active) { setSt('off'); return; }
    if (!wl?.request) { setSt('unsupported'); return; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let lock: any = null, dead = false;
    const get = async () => { try { lock = await wl.request('screen'); if (!dead) setSt('on'); lock.addEventListener?.('release', () => { if (!dead) setSt('off'); }); } catch { if (!dead) setSt('unsupported'); } };
    void get();
    const vis = () => { if (document.visibilityState === 'visible' && (!lock || lock.released)) void get(); };
    document.addEventListener('visibilitychange', vis);
    return () => { dead = true; document.removeEventListener('visibilitychange', vis); try { void lock?.release(); } catch { /* ok */ } };
  }, [active]);
  return st;
}

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];
const mmss = (sec: number) => { const t = Math.max(0, Math.round(sec)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const pourWord = (n: number) => n === 1 ? 'صبة واحدة' : n === 2 ? 'صبتان' : `${n} صبات`;

/** circular elapsed-time ring; a notch at the start of every pour */
function Ring({ frac, notches }: { frac: number; notches: number[] }) {
  const R = 74, C = 2 * Math.PI * R, sw = 14, cx = 88, cy = 88;
  const a = Math.max(0, Math.min(1, frac)) * 2 * Math.PI - Math.PI / 2;
  return (
    <svg width="176" height="176" viewBox="0 0 176 176" aria-hidden>
      <circle cx={cx} cy={cy} r={R + 12} fill="none" stroke="var(--sand)" strokeWidth="1.2" strokeDasharray="2 5" opacity=".9" />
      <circle cx={cx} cy={cy} r={R} fill="none" stroke="#EDE5D4" strokeWidth={sw} />
      <circle className="lb-ring-arc" cx={cx} cy={cy} r={R} fill="none" stroke="var(--primary)" strokeWidth={sw} strokeLinecap="round" strokeDasharray={`${(Math.max(0, Math.min(1, frac)) * C).toFixed(1)} ${C}`} transform={`rotate(-90 ${cx} ${cy})`} />
      {notches.map((f, k) => { const g = f * 2 * Math.PI - Math.PI / 2; return <line key={k} x1={cx + (R - 10) * Math.cos(g)} y1={cy + (R - 10) * Math.sin(g)} x2={cx + (R + 10) * Math.cos(g)} y2={cy + (R + 10) * Math.sin(g)} stroke="var(--surface)" strokeWidth="3.5" />; })}
      <circle cx={cx + R * Math.cos(a)} cy={cy + R * Math.sin(a)} r={sw / 2 + 2} fill="var(--surface)" stroke="var(--primary)" strokeWidth="3" />
    </svg>);
}

/** a V60 cone over a narrow-neck glass server; the coffee rises in the server while water is poured */
function Art({ cupFrac, pouring }: { cupFrac: number; pouring: boolean }) {
  const f = Math.max(0, Math.min(1, cupFrac)); const lvl = 46 * f, top = 160 - lvl;
  return (
    <svg className="lb-art" width="112" height="168" viewBox="0 0 120 172" aria-hidden>
      <defs>
        <clipPath id="lb-gl"><path d="M49 106C22 116 17 130 19 148Q20 160 36 160H84Q100 160 101 148C103 130 98 116 71 106Z" /></clipPath>
        <clipPath id="lb-cn"><path d="M24 16H96L69 79H51Z" /></clipPath>
      </defs>
      {pouring && <g className="lb-steam" fill="none" stroke="var(--text-2)" strokeWidth="2" strokeLinecap="round" opacity=".45"><path d="M46 3c-4 4 4 7 0 11" /><path d="M60 0c-4 4 4 7 0 11" /><path d="M74 3c-4 4 4 7 0 11" /></g>}
      <path d="M96 22h10a7 7 0 0 1 7 7v8a7 7 0 0 1-7 7h-14" fill="none" stroke="var(--bean)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M24 16H96L69 79H51Z" fill="#F7F1E5" stroke="var(--bean)" strokeWidth="2.5" strokeLinejoin="round" />
      <g clipPath="url(#lb-cn)"><path d="M28 38H92L70 79H50Z" fill="var(--bean)" opacity=".85" />{pouring && <path d="M28 38c10-5 22 3 32-1s22 3 32-1V44H28Z" fill="var(--cold)" opacity=".55" />}</g>
      <g stroke="var(--bean)" strokeWidth="1.2" opacity=".35"><path d="M40 20l8 56M54 20l5 56M68 20l-3 56M80 20l-10 56" /></g>
      <rect x="48" y="78" width="24" height="8" rx="3" fill="#F7F1E5" stroke="var(--bean)" strokeWidth="2.5" />
      <path d="M51 86v22h18V86" fill="rgba(255,253,248,.7)" stroke="var(--bean)" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M49 106C22 116 17 130 19 148Q20 160 36 160H84Q100 160 101 148C103 130 98 116 71 106Z" fill="rgba(255,253,248,.55)" stroke="var(--bean)" strokeWidth="2.5" strokeLinejoin="round" />
      <g clipPath="url(#lb-gl)"><rect x="10" y={top} width="110" height={lvl + 4} fill="var(--bean)" opacity=".9" /><path d={`M10 ${top}q12 -4 25 0t25 0t25 0t25 0`} fill="none" stroke="#7A5A42" strokeWidth="2" /></g>
      <g stroke="var(--bean)" strokeWidth="2" strokeLinecap="round" opacity=".5"><path d="M94 124h-6M94 136h-9M94 148h-6" /></g>
      {pouring && <><line className="lb-stream" x1="60" y1="86" x2="60" y2={Math.max(top, 110)} stroke="#6B4A32" strokeWidth="3" strokeLinecap="round" />
        <circle className="lb-drip d1" cx="60" cy="88" r="2.4" fill="#6B4A32" /></>}
    </svg>);
}

export function LiveBrew({ P, title, session, finished, extra, note, starting, onRetry, onStop, onClose, onDone }: {
  P: RecipeParams; title: string; session: Session; finished: boolean; extra: string | null; note?: string | null; starting?: boolean;
  onRetry?: () => void; onStop?: () => void; onClose: () => void; onDone?: () => void;
}) {
  useTick(250, true);
  const [askStop, setAskStop] = useState(false);
  const lock = useWakeLock(!finished);
  const pl = planOf(P);
  const run = session.run;
  const nowT = session.nowT();
  const brewing = run?.brewingT != null;
  const elapsed = brewing ? ((run!.readyT ?? nowT) - run!.brewingT!) / 1000 : 0;
  const water = session.water;
  const recent = session.weights.filter(w => w.water != null && w.t >= nowT - 1500);
  const rising = recent.length > 1 && last(recent)!.water! - recent[0]!.water! > 0.4 && !finished;
  const prog = brewing && water != null ? progressOf(P, water, elapsed, rising) : null;
  const coffee = session.coffee;
  const target = P.brewWaterMl;
  const sw = useSmooth(brewing && water != null ? water : 0);
  const sc = useSmooth(brewing && coffee != null ? coffee : 0);

  // curve: the real water reading + the recipe plan as a dashed line
  const from = run ? (run.brewingT ?? run.startT) : 0;
  const pts = session.weights.filter(w => w.t >= from);
  const spanS = Math.max(pl.totalS + 15, ((last(pts)?.t ?? from) - from) / 1000 + 5);
  const maxY = Math.max(target, ...pts.map(p => p.water ?? 0), 10);
  const W = 320, H = 96, L = 26, R = 6, T = 8, B = 16;
  const X = (x: number) => L + (x / spanS) * (W - L - R), Y = (g: number) => H - B - (g / maxY) * (H - T - B);
  const step = Math.max(1, Math.floor(pts.length / 200));
  const wpts = pts.filter(p => p.water != null).filter((_, i) => i % step === 0).map(p => [X((p.t - from) / 1000), Y(p.water!)] as const);
  const waterLine = wpts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const planLine = Array.from({ length: 41 }, (_, i) => { const x = (i / 40) * spanS; return `${X(x).toFixed(1)},${Y(plannedWaterAt(pl, x)).toFixed(1)}`; }).join(' ');
  const tip = last(wpts);

  const curPour = prog && !finished ? prog.pourIndex : -1;
  const waiting = !!prog && !finished && prog.phase === 'waiting';
  // estimate: the REAL water reading mapped onto the plan's clock (so a slower or faster machine corrects it); inside a pause the pause counts down
  let sinceRise = 0;
  if (waiting && water != null) { for (let i = pts.length - 1; i >= 0; i--) { const w = pts[i]!.water; if (w != null && w <= water - 0.4) { sinceRise = (nowT - pts[i]!.t) / 1000; break; } } }
  const gapS = waiting && prog ? (() => { const sg = pl.segs[prog.pourIndex - 1]; return sg ? Math.max(0, sg.endS - sg.startS - sg.pourS) : 0; })() : 0;
  const drawdown = !!prog && !finished && prog.phase === 'drawdown';
  const remainS = finished ? 0 : prog && water != null ? Math.max(0, Math.round(pl.totalS - plannedTimeAtWater(pl, water) - Math.min(gapS, sinceRise))) : Math.round(pl.totalS);
  const frac = finished ? 1 : brewing ? Math.min(drawdown ? .97 : 1, elapsed / Math.max(1, elapsed + remainS)) : 0;
  const notches = pl.segs.slice(1).map(sg => sg.startS / Math.max(1, pl.totalS)).filter(f => f > 0 && f < 1);
  let sub: string | null = null;
  if (prog && !finished) {
    if (prog.phase === 'drawdown') sub = 'انتهى الصب، ينزل الماء';
    else if (waiting) { const nxt = pl.segs[prog.pourIndex]; const inS = nxt ? Math.max(0, Math.round(nxt.startS - elapsed)) : 0; sub = `الصبة ${prog.pourIndex + 1} ${inS > 0 ? `بعد ${inS} ث` : 'بعد قليل'} · باقي ${pourWord(prog.pourCount - prog.pourIndex)}`; }
    else { const left = prog.pourCount - (prog.pourIndex + 1); sub = `الصبة ${prog.pourIndex + 1} من ${prog.pourCount}${left > 0 ? ` · باقي ${pourWord(left)}` : ' · الأخيرة'}`; }
  }
  const dur = run && run.brewingT != null && run.readyT != null ? Math.round((run.readyT - run.brewingT) / 1000) : null;

  const [leaving, setLeaving] = useState(false);
  const leave = () => { if (leaving) return; setLeaving(true); window.setTimeout(() => onDone?.(), reducedMotion() ? 0 : 260); };
  const warm = !finished && brewing;

  return createPortal(
    <div className={`lb${finished ? ' fin' : ''}${warm ? ' warm' : ''}${leaving ? ' leaving' : ''}`} role="dialog" aria-label="التحضير المباشر">
      <div className="lb-top"><b className="grow ellipsis" dir="auto">{title}</b></div>

      {finished
        ? <div className="lb-done">
          <div className="lb-done-ring">
            <svg viewBox="0 0 220 220" aria-hidden>
              <circle cx="110" cy="110" r="98" fill="none" stroke="var(--sand)" strokeWidth="10" />
              <circle className="arc" cx="110" cy="110" r="98" fill="none" stroke="var(--primary)" strokeWidth="10" strokeLinecap="round" strokeDasharray="616" transform="rotate(-90 110 110)" />
            </svg>
            <div className="lb-done-cup"><Art cupFrac={1} pouring={false} /></div>
          </div>
          <b className="lb-done-t">انتهى التحضير</b>
          <span className="lb-done-s">بالعافية والهنا</span>
          <div className="lb-sum">
            <div><small>الماء</small><b className="num">{Math.round(run?.maxWater ?? sw)}<em> ml</em></b></div>
            <div><small>الوقت</small><b className="num">{dur != null ? mmss(dur) : '—'}</b></div>
            <div><small>وزن الكوب</small><b className="num">{(run?.maxCoffee ?? sc).toFixed(1)}<em> g</em></b></div>
          </div>
          {extra && <small className="lb-note center">{extra}</small>}
          <small className="lb-note center">نذكّرك بتقييم القهوة بعد 18 دقيقة.</small>
          {onDone && <div className="lb-fin-go"><button type="button" className="lb-okb" aria-label="تم" onClick={leave}><svg viewBox="0 0 32 32" aria-hidden><path d="M8 16.5l5.5 5.5L24 10.5" /></svg></button><small>اضغط للخروج</small></div>}
        </div>
        : <div className="lb-stage"><div className="lb-stage-row">{(rising || starting) && <i className="lb-live" />}<b key={waiting ? 'w' : 'p'} className="lb-stage-t">{waiting ? 'انتظار الصبة التالية' : 'جاري التحضير'}</b></div>
          {sub ? <span className="lb-sub">{sub}</span> : !brewing ? <span className="lb-sub">{session.lastState === 0x22 && run?.startSent ? 'القهوة قاعدة تطحن' : starting ? 'نبدأ التحضير على الجهاز…' : 'بانتظار بدء الجهاز'}</span> : null}</div>}
      {note && !finished && <div className="issue warning"><I.Alert size={18} /><span>{note}</span>{!starting && !brewing && onRetry && <button className="btn sm" onClick={onRetry}>حاول مرة ثانية</button>}</div>}

      {!finished && <>
        <div className="lb-hero2">
          <div className="lb-ringw"><Ring frac={frac} notches={notches} />
            <div className="lb-ring-in">{drawdown ? <b className="lb-tbig lb-tdd">ينزل الماء</b> : <><span className="small muted">المتبقي <i className="lb-est">تقديري</i></span><b className="lb-tbig num">{mmss(remainS)}</b></>}<span className="small muted num">المنقضي {mmss(elapsed)}</span></div></div>
          <Art cupFrac={target > 0 ? sc / (target * 0.9) : 0} pouring={rising} />
        </div>
        <div className="lb-gauges">
          <div className="g blue"><small>ماء مصبوب · ml</small><b className="num">{Math.round(sw)}<em> / <bdi dir="ltr">{target}</bdi></em></b></div>
          <div className="g brown"><small>وزن الكوب · g</small><b className="num">{coffee != null && brewing ? sc.toFixed(1) : '—'}</b></div>
        </div>
        <div className="lb-bar" role="img" aria-label="تقدم الصبات">
          {pl.segs.map((sg, k) => {
            const lo = sg.cumMl - sg.ml, f = Math.max(0, Math.min(1, (sw - lo) / sg.ml)), isDone = f >= 0.995, isCur = k === curPour && !isDone;
            return <div key={sg.i} className={isDone ? 'done' : isCur ? (rising ? 'on pouring' : 'on') : ''} style={{ flex: sg.ml }}>
              <small className="num">{isDone ? <>{k + 1} <I.Check size={12} /></> : k + 1}</small>
              <span><i style={{ width: `${f * 100}%` }} /></span>
              <small className="lb-ml num">{isCur ? <b>{Math.round(Math.max(0, sw - lo))} / {Math.round(sg.ml)}</b> : <>{Math.round(sg.ml)} <i>ml</i></>}</small>
            </div>;
          })}
        </div>
        <div className="lb-curve">
          <b className="lb-ct">منحنى الصب</b>
          <svg className="lb-chart" style={{ direction: 'ltr' }} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="منحنى الصب">
            {[0, target].map(g => <g key={g}><line x1={L} x2={W - R} y1={Y(g)} y2={Y(g)} stroke="var(--sand)" /><text x={L - 4} y={Y(g) + 3} fontSize="9" textAnchor="end" fill="var(--text-2)">{g}</text></g>)}
            <polyline points={planLine} fill="none" stroke="var(--text-2)" strokeWidth="1.2" strokeDasharray="4 3" opacity=".55" />
            <polyline points={waterLine} fill="none" stroke="var(--cold)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
            {tip && rising && <circle className="lb-ping" cx={tip[0]} cy={tip[1]} r="3.2" fill="var(--cold)" />}
            {tip && <circle cx={tip[0]} cy={tip[1]} r="3.2" fill="var(--cold)" />}
          </svg>
          <div className="lb-legend"><span><i style={{ background: 'var(--cold)' }} />الصب الفعلي</span><span><i className="dash" />المخطط</span><span className="grow" /><em>{mmss(spanS)}</em></div>
        </div>
      </>}

      {lock === 'unsupported' && !finished && <small className="lb-note">قد تنطفئ الشاشة، المسها أثناء التحضير.</small>}

      {finished
        ? null
        : (brewing || run?.startSent) && onStop ? <div className="lb-foot"><button type="button" className="lb-stop" onClick={() => setAskStop(true)}>إيقاف التحضير</button></div>
        : <div className="lb-foot"><button type="button" className="lb-stop" onClick={onClose}>إغلاق</button></div>}
      {askStop && !finished && <>
        <div className="lb-ov" onClick={() => setAskStop(false)} />
        <div className="lb-sh" role="alertdialog" aria-label="إيقاف التحضير">
          <i className="lb-gr" aria-hidden />
          <h3>إيقاف التحضير؟</h3>
          <p>سيتوقف الجهاز ولا يمكن استئناف هذا التحضير من التطبيق.</p>
          <button type="button" className="btn primary big block" autoFocus onClick={() => setAskStop(false)}>متابعة التحضير</button>
          <button type="button" className="btn danger-o block" onClick={() => { setAskStop(false); onStop?.(); }}>إيقاف نهائي</button>
        </div>
      </>}
    </div>, document.body);
}
