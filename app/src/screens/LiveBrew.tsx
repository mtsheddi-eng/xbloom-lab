// Live brew screen. Plain numbers are readings from frames the machine sent; anything derived from the recipe plan carries a «تقديري» mark.
// Nothing estimated is ever shown as a reading.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as I from '../ui/icons';
import type { RecipeParams } from '../domain/recipe';
import type { Session } from '../machine/session';
import { STATE_AR } from '../machine/telemetry';
import { planOf, plannedWaterAt, progressOf } from '../machine/plan';

export const Real = () => <span className="lb-tag real">فعلي</span>;
export const Est = ({ t = 'تقديري' }: { t?: string }) => <span className="lb-tag est">{t}</span>;

export function useTick(ms: number, on = true) {
  const [, set] = useState(0);
  useEffect(() => { if (!on) return; const h = setInterval(() => set(x => x + 1), ms); return () => clearInterval(h); }, [ms, on]);
}

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function stageOf(session: Session): { text: string; real: boolean } {
  const n = last(session.states)?.name;
  if (!n) return { text: 'بانتظار حالة الجهاز…', real: false };
  return { text: STATE_AR[n] ?? n, real: true };
}

/** before the brew: what to prepare, and the ONE explicit confirmation that starts it (or start on the machine itself) */
function Prep({ P, starting, onStart }: { P: RecipeParams; starting: boolean; onStart: () => void }) {
  const [ask, setAsk] = useState(false);
  const iced = P.mode === 'iced' && P.iceG > 0;
  return (
    <div className="lb-prep">
      <b>قبل البدء</b>
      <small className="lb-note num">{P.brewWaterMl} مل ماء · {P.pours.length} صبات</small>
      <ul>
        <li>فرّغ ماء الترطيب من الكوب إن رطّبت.</li>
        <li>البن <b className="num">{P.doseG}</b> غ والكوب في مكانهما.</li>
        {iced && <li>الثلج <b className="num">{P.iceG}</b> غ في الكوب.</li>}
      </ul>
      {starting ? <div className="issue okay"><span className="spinner" /><span>نرسل أمر البدء…</span></div>
        : !ask ? <button className="btn primary big block" onClick={() => setAsk(true)}>ابدأ التحضير</button>
        : <div className="lb-ask"><span>سيطحن الجهاز ويصب ماءً ساخنًا فور التأكيد.</span>
          <button className="btn primary big block" onClick={() => { setAsk(false); onStart(); }}>أؤكد، ابدأ الآن</button>
          <button className="link-btn" onClick={() => setAsk(false)}>رجوع</button></div>}
    </div>
  );
}

export function LiveBrew({ P, title, session, finished, summary, note, starting, onStart, onStop, onClose, onRate }: {
  P: RecipeParams; title: string; session: Session; finished: boolean; summary: string | null; note?: string | null; starting?: boolean;
  onStart?: () => void; onStop?: () => void; onClose: () => void; onRate?: () => void;
}) {
  useTick(250, true);
  const [askStop, setAskStop] = useState(false);
  const lock = useWakeLock(!finished);
  const pl = planOf(P);
  const run = session.run;
  const nowT = session.nowT();
  const stage = stageOf(session);
  const brewing = run?.brewingT != null;
  const elapsed = brewing ? ((run!.readyT ?? nowT) - run!.brewingT!) / 1000 : null;
  const water = session.water;
  const recent = session.weights.filter(w => w.water != null && w.t >= nowT - 1500);
  const rising = recent.length > 1 && last(recent)!.water! - recent[0]!.water! > 0.4 && !finished;
  const prog = brewing && water != null ? progressOf(P, water, elapsed ?? 0, rising) : null;
  const coffee = session.coffee;
  const target = P.brewWaterMl;
  const sw = useSmooth(brewing && water != null ? water : 0);
  const sc = useSmooth(brewing && coffee != null ? coffee : 0);

  // curve: the real water reading + the recipe plan as a dashed line
  const from = run ? (run.brewingT ?? run.startT) : 0;
  const pts = session.weights.filter(w => w.t >= from);
  const spanS = Math.max(pl.totalS + 15, ((last(pts)?.t ?? from) - from) / 1000 + 5);
  const maxY = Math.max(target, ...pts.map(p => p.water ?? 0), 10);
  const W = 320, H = 84, L = 26, R = 6, T = 8, B = 16;
  const X = (s: number) => L + (s / spanS) * (W - L - R), Y = (g: number) => H - B - (g / maxY) * (H - T - B);
  const step = Math.max(1, Math.floor(pts.length / 200));
  const wpts = pts.filter(p => p.water != null).filter((_, i) => i % step === 0).map(p => [X((p.t - from) / 1000), Y(p.water!)] as const);
  const waterLine = wpts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const planLine = Array.from({ length: 41 }, (_, i) => { const s = (i / 40) * spanS; return `${X(s).toFixed(1)},${Y(plannedWaterAt(pl, s)).toFixed(1)}`; }).join(' ');
  const tip = last(wpts);
  const fillPct = target > 0 ? Math.max(0, Math.min(1, sc / target)) : 0;
  const pre = !brewing && !finished && !run?.startSent && !!onStart;
  const curPour = prog && !finished ? prog.pourIndex : -1;
  const sub = prog && !finished ? (prog.phase === 'drawdown' ? 'انتهى الصب، ينزل الماء' : `الصبة ${prog.pourIndex + 1} من ${prog.pourCount}${prog.phase === 'waiting' ? ' · انتظار' : ''}`) : null;

  return createPortal(
    <div className="lb" role="dialog" aria-label="التحضير المباشر">
      <div className="lb-top"><b className="grow ellipsis" dir="auto">{title}</b><button className="icon-btn" aria-label="إخفاء الشاشة" onClick={onClose}><I.Close size={20} /></button></div>

      {finished
        ? <div className="lb-stage done">اكتمل التحضير</div>
        : <div className="lb-stage"><div className="lb-stage-row">{rising && <i className="lb-live" />}<b>{stage.text}</b></div>{sub && <span className="lb-sub">{sub}</span>}</div>}
      {note && <div className="issue warning"><I.Alert size={18} /><span>{note}</span></div>}
      {pre && <Prep P={P} starting={!!starting} onStart={onStart!} />}

      {!pre && <>
        <div className="lb-hero">
          <div className="lb-hero-main">
            <small>ماء مصبوب</small>
            <div className="lb-big num">{Math.round(sw)}<em> مل</em></div>
            <small className="num">من {target} مل · <span className="lb-clock">{elapsed != null ? mmss(elapsed) : '0:00'}</span></small>
          </div>
          <svg className="lb-art" viewBox="0 0 120 150" aria-hidden>
            <path d="M28 16h64l-15 44H43z" fill="var(--sand-2)" stroke="var(--bean)" strokeWidth="2.5" strokeLinejoin="round" />
            {rising && <line className="lb-stream" x1="60" y1="2" x2="60" y2="56" stroke="var(--cold)" strokeWidth="3" strokeLinecap="round" />}
            <rect x="36" y="84" width="48" height="56" rx="8" fill="var(--surface)" stroke="var(--bean)" strokeWidth="2.5" />
            <rect x="39" y={137 - 50 * fillPct} width="42" height={50 * fillPct} rx="4" fill="var(--bean)" opacity=".88" />
            {rising && <><circle className="lb-drip d1" cx="60" cy="64" r="2.4" fill="var(--cold)" /><circle className="lb-drip d2" cx="60" cy="64" r="2.4" fill="var(--cold)" /></>}
          </svg>
        </div>

        <div className="lb-stats">
          <div><small>وزن الكوب</small><b className="num">{coffee != null && brewing ? sc.toFixed(1) : '—'}<em> غ</em></b></div>
          <div><small>المتبقي <i className="lb-est">تقديري</i></small><b className="num">{prog && !finished ? mmss(prog.remainingS) : finished ? '0:00' : '—'}</b></div>
        </div>

        <div className="lb-bar" role="img" aria-label="تقدم الصبات">
          {pl.segs.map((s, k) => { const lo = s.cumMl - s.ml, f = Math.max(0, Math.min(1, (sw - lo) / s.ml)); return <div key={s.i} className={k === curPour ? (rising ? 'on pouring' : 'on') : ''} style={{ flex: s.ml }}><span><i style={{ width: `${f * 100}%` }} /></span><small className="num">{k + 1}</small></div>; })}
        </div>

        <svg className="lb-chart" style={{ direction: 'ltr' }} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="منحنى الصب">
          {[0, target].map(g => <g key={g}><line x1={L} x2={W - R} y1={Y(g)} y2={Y(g)} stroke="var(--sand)" /><text x={L - 4} y={Y(g) + 3} fontSize="9" textAnchor="end" fill="var(--text-2)">{g}</text></g>)}
          <polyline points={planLine} fill="none" stroke="var(--text-2)" strokeWidth="1.2" strokeDasharray="4 3" opacity=".55" />
          <polyline points={waterLine} fill="none" stroke="var(--cold)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          {tip && rising && <circle className="lb-ping" cx={tip[0]} cy={tip[1]} r="3.2" fill="var(--cold)" />}
          {tip && <circle cx={tip[0]} cy={tip[1]} r="3.2" fill="var(--cold)" />}
          <text x={W - R} y={H - 3} fontSize="9" textAnchor="end" fill="var(--text-2)">{Math.round(spanS)} ث</text>
        </svg>
        <div className="lb-legend"><span><i style={{ background: 'var(--cold)' }} />الصب الفعلي</span><span><i className="dash" />المخطط</span></div>
      </>}

      {finished && summary && <div className="lb-done"><I.Check size={20} /><span>{summary}</span></div>}
      {lock === 'unsupported' && !finished && <small className="lb-note">قد تنطفئ الشاشة، المسها أثناء التحضير.</small>}

      {(finished && onRate) || ((brewing || run?.startSent) && !finished && onStop) ? <div className="lb-foot">
        {finished && onRate && <button className="btn primary big block" onClick={onRate}>قيّم التحضير</button>}
        {(brewing || run?.startSent) && !finished && onStop && (askStop
          ? <div className="lb-ask"><span>إيقاف التحضير الآن؟ لا يمكن استئنافه.</span><button className="btn danger block" onClick={() => { setAskStop(false); onStop(); }}>نعم، أوقف</button><button className="link-btn" onClick={() => setAskStop(false)}>متابعة</button></div>
          : <button className="btn block" onClick={() => setAskStop(true)}>إيقاف التحضير</button>)}
      </div> : null}
    </div>, document.body);
}
