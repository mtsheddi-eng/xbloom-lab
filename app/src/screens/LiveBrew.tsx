// Live brew screen. Every number is tagged: «فعلي» = read from a frame the machine sent; «تقديري/محسوب» = derived from the recipe plan.
// Nothing estimated is ever shown as a reading.
import { useEffect, useState } from 'react';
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
      <ul>
        <li>إن رطّبت الفلتر فافرّغ ماء الترطيب من الكوب.</li>
        <li>البن (<b className="num">{P.doseG}</b> غ) في مكانه، والكوب في مكانه.</li>
        {iced && <li>ضع الثلج (<b className="num">{P.iceG}</b> غ) في الكوب.</li>}
      </ul>
      {starting ? <div className="issue okay"><span className="spinner" /><span>نرسل أمر البدء…</span></div>
        : !ask ? <button className="btn primary big block" onClick={() => setAsk(true)}>ابدأ التحضير</button>
        : <div className="lb-ask"><span>سيطحن الجهاز ويصب ماءً ساخنًا فور التأكيد. هذا التأكيد بديل عن التأكيد على الجهاز.</span>
          <button className="btn primary big block" onClick={() => { setAsk(false); onStart(); }}>أؤكد، ابدأ الآن</button>
          <button className="link-btn" onClick={() => setAsk(false)}>رجوع</button></div>}
      <small className="lb-note">أو ابدأ من الجهاز نفسه كما كان.</small>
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

  // curve (REAL samples only) + the plan as a dashed line
  const from = run ? (run.brewingT ?? run.startT) : 0;
  const pts = session.weights.filter(w => w.t >= from);
  const spanS = Math.max(pl.totalS + 20, ((last(pts)?.t ?? from) - from) / 1000 + 5);
  const maxY = Math.max(target, ...pts.map(p => Math.max(p.water ?? 0, p.coffee ?? 0)), 10) * 1.05;
  const W = 320, H = 150, L = 30, R = 6, T = 6, B = 18;
  const X = (s: number) => L + (s / spanS) * (W - L - R), Y = (g: number) => H - B - (g / maxY) * (H - T - B);
  const step = Math.max(1, Math.floor(pts.length / 300));
  const line = (key: 'water' | 'coffee') => pts.filter(p => p[key] != null).filter((_, i) => i % step === 0).map(p => `${X((p.t - from) / 1000).toFixed(1)},${Y(p[key]!).toFixed(1)}`).join(' ');
  const planLine = Array.from({ length: 41 }, (_, i) => { const s = (i / 40) * spanS; return `${X(s).toFixed(1)},${Y(plannedWaterAt(pl, s)).toFixed(1)}`; }).join(' ');
  const marks = session.states.filter(s => s.t >= from).map(s => X((s.t - from) / 1000));
  const fillPct = coffee != null && target > 0 ? Math.min(1, coffee / target) : 0;

  return createPortal(
    <div className="lb" role="dialog" aria-label="التحضير المباشر">
      <div className="lb-top"><b className="grow ellipsis" dir="auto">{title}</b><button className="icon-btn" aria-label="إخفاء الشاشة" onClick={onClose}><I.Close size={20} /></button></div>

      <div className={`lb-stage ${finished ? 'done' : ''}`}>
        <span>{finished ? 'اكتمل التحضير' : stage.text}</span>{stage.real && <Real />}
        {prog && !finished && <small className="lb-sub">{prog.phase === 'drawdown' ? 'انتهى الصب، ينزل الماء' : <>الصبة <b className="num">{prog.pourIndex + 1}</b> من <b className="num">{prog.pourCount}</b> · {prog.phase === 'pouring' ? 'يصب' : 'انتظار'} <Est t="من الوزن" /></>}</small>}
      </div>
      {note && <div className="issue warning"><I.Alert size={18} /><span>{note}</span></div>}
      {!brewing && !finished && !run?.startSent && onStart && <Prep P={P} starting={!!starting} onStart={onStart} />}

      <div className="lb-art" aria-hidden>
        <svg viewBox="0 0 120 150" width="120" height="150">
          <path d="M30 18h60l-14 40H44z" fill="var(--sand-2)" stroke="var(--bean)" strokeWidth="2" strokeLinejoin="round" />
          {rising && <line className="lb-stream" x1="60" y1="2" x2="60" y2="52" stroke="var(--cold)" strokeWidth="3" strokeLinecap="round" />}
          <rect x="38" y="84" width="44" height="52" rx="6" fill="#fff" stroke="var(--bean)" strokeWidth="2" />
          <rect x="40" y={134 - 48 * fillPct} width="40" height={48 * fillPct} rx="3" fill="var(--bean)" opacity=".85" />
          {rising && <><circle className="lb-drip d1" cx="60" cy="62" r="2.2" fill="var(--cold)" /><circle className="lb-drip d2" cx="60" cy="62" r="2.2" fill="var(--cold)" /></>}
        </svg>
      </div>

      <div className="lb-grid">
        <div><small>ماء مصبوب <Real /></small><b className="num">{water != null && brewing ? water.toFixed(1) : '—'}<em> غ</em></b></div>
        <div><small>المتبقي <Est t="محسوب" /></small><b className="num">{prog ? prog.remainingMl.toFixed(0) : '—'}<em> مل</em></b></div>
        <div><small>الميزان (الكوب) <Real /></small><b className="num">{coffee != null && brewing ? coffee.toFixed(1) : '—'}<em> غ</em></b></div>
        <div><small>الوقت المنقضي <Real /></small><b className="num">{elapsed != null ? mmss(elapsed) : '—'}</b></div>
        <div><small>المتبقي <Est /></small><b className="num">{prog && !finished ? mmss(prog.remainingS) : finished ? '0:00' : '—'}</b></div>
        <div><small>الهدف</small><b className="num">{target}<em> مل</em></b></div>
      </div>

      <div className="lb-bar" aria-label="تقدم الصبات">
        {pl.segs.map(s => { const lo = s.cumMl - s.ml, f = water == null ? 0 : Math.max(0, Math.min(1, (water - lo) / s.ml)); return <span key={s.i} style={{ flex: s.ml }}><i style={{ width: `${f * 100}%` }} /></span>; })}
      </div>
      <small className="lb-note">أجزاء الشريط = صبات الوصفة، وتعبئتها من قراءة الماء الفعلية. أي رقم موسوم «تقديري» أو «محسوب» مشتق من الوصفة وليس قراءة من الجهاز.</small>

      <svg className="lb-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="منحنى الاستخلاص">
        {[0, 0.5, 1].map(f => <g key={f}><line x1={L} x2={W - R} y1={Y(maxY * f / 1.05)} y2={Y(maxY * f / 1.05)} stroke="var(--sand)" /><text x={L - 3} y={Y(maxY * f / 1.05) + 3} fontSize="8" textAnchor="end" fill="var(--text-2)">{Math.round(maxY * f / 1.05)}</text></g>)}
        {marks.map((x, i) => <line key={i} x1={x} x2={x} y1={T} y2={H - B} stroke="var(--sand)" strokeDasharray="2 3" />)}
        <polyline points={planLine} fill="none" stroke="var(--text-2)" strokeWidth="1.2" strokeDasharray="4 3" opacity=".7" />
        <polyline points={line('water')} fill="none" stroke="var(--cold)" strokeWidth="2" />
        <polyline points={line('coffee')} fill="none" stroke="var(--bean)" strokeWidth="2" />
        <text x={W - R} y={H - 4} fontSize="8" textAnchor="end" fill="var(--text-2)">{Math.round(spanS)} ث</text>
      </svg>
      <div className="lb-legend"><span><i style={{ background: 'var(--cold)' }} />ماء <Real /></span><span><i style={{ background: 'var(--bean)' }} />كوب <Real /></span><span><i className="dash" />المخطط <Est /></span></div>

      {(brewing || run?.startSent) && !finished && onStop && (askStop
        ? <div className="lb-ask"><span>إيقاف التحضير الآن؟ لا يمكن استئنافه.</span><button className="btn block" onClick={() => { setAskStop(false); onStop(); }}>نعم، أوقف</button><button className="link-btn" onClick={() => setAskStop(false)}>متابعة</button></div>
        : <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => setAskStop(true)}>إيقاف التحضير</button>)}
      {finished && <div className="lb-done"><I.Check size={20} /><span>{summary ?? 'اكتمل التحضير (إشارة «جاهز» من الجهاز).'}</span></div>}
      {finished && onRate && <button className="btn primary big block" onClick={onRate}>قيّم التحضير</button>}
      <small className="lb-note">{lock === 'on' ? 'الشاشة لن تنطفئ أثناء المتابعة.' : lock === 'unsupported' ? 'هذا المتصفح لا يمنع انطفاء الشاشة: أطل مهلة القفل التلقائي أو المس الشاشة أثناء التحضير.' : ''}</small>
    </div>, document.body);
}
