import { RName } from '../ui/kit';
import { HOT_W, ICED_W } from '../lib/ar';
// Live brew screen. Plain numbers are readings from frames the machine sent; anything derived from the recipe plan carries a «تقديري» mark.
// Nothing estimated is ever shown as a reading.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as I from '../ui/icons';
import { PATTERN_AR, type RecipeParams } from '../domain/recipe';
import { Flag } from '../ui/Origin';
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

/** one ring split into the pours (each part as long as its water), filling clockwise with the water actually poured */
function PourRing({ segs, poured, color, track, next = -1 }: { segs: { ml: number; cumMl: number }[]; poured: number; color: string; track: string; next?: number }) {
  const R = 104, c = 118, tot = Math.max(1, segs.reduce((a, s) => a + s.ml, 0)), gap = segs.length > 1 ? .03 : 0;
  const pt = (f: number) => [c + R * Math.sin(f * 2 * Math.PI), c - R * Math.cos(f * 2 * Math.PI)] as const;
  const arc = (a0: number, a1: number) => { if (a1 - a0 >= .999) return `M ${c} ${c - R} A ${R} ${R} 0 1 1 ${c - .01} ${c - R}`; const [x0, y0] = pt(a0), [x1, y1] = pt(a1); return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${R} ${R} 0 ${a1 - a0 > .5 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; };
  return <svg className="lv-ring" viewBox="0 0 236 236" aria-hidden>
    {segs.map((sg, k) => { const lo = sg.cumMl - sg.ml, a0 = lo / tot + gap / 2, a1 = sg.cumMl / tot - gap / 2, f = Math.max(0, Math.min(1, (poured - lo) / sg.ml));
      // the next pour's empty part breathes during the rest; a pour that just filled gives one soft glow
      return <g key={k} className={`lv-sg${k === next ? ' nx' : ''}${f >= .999 ? ' full' : ''}`}><path className="tr" d={arc(a0, a1)} fill="none" stroke={track} strokeWidth="16" />
        {f > 0 && <path className="fl" d={arc(a0, a0 + Math.max(.004, (a1 - a0) * f))} fill="none" stroke={color} strokeWidth="16" />}</g>; })}
  </svg>;
}

export function LiveBrew({ P, title, label, flag, session, finished, extra, note, starting, onRetry, onStop, onClose, onDone }: {
  P: RecipeParams; title: string; label?: string; flag?: string; session: Session; finished: boolean; extra: string | null; note?: string | null; starting?: boolean;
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
  const W = 320, H = 70, L = 26, R = 6, T = 8, B = 16;
  const X = (x: number) => L + (x / spanS) * (W - L - R), Y = (g: number) => H - B - (g / maxY) * (H - T - B);
  const step = Math.max(1, Math.floor(pts.length / 200));
  const wpts = pts.filter(p => p.water != null).filter((_, i) => i % step === 0).map(p => [X((p.t - from) / 1000), Y(p.water!)] as const);
  const waterLine = wpts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const planLine = Array.from({ length: 41 }, (_, i) => { const x = (i / 40) * spanS; return `${X(x).toFixed(1)},${Y(plannedWaterAt(pl, x)).toFixed(1)}`; }).join(' ');
  const tip = last(wpts);

  // which part we are in, from the water itself (a short stall in the readings mid-pour is not a rest):
  // a pour has started once its own water began (≥1 ml); before that, after an earlier pour, it is the rest
  const segNow = prog ? pl.segs[prog.pourIndex] : undefined;
  const segStarted = !!segNow && water != null && water >= segNow.cumMl - segNow.ml + 1;
  // (the last drops of the earlier pour still count as that pour's end: the rest shows at once, never «الصبة 2 · 0 ml» first)
  const waiting = !!prog && !finished && prog.phase !== 'drawdown' && prog.pourIndex > 0 && !segStarted
    && (pl.segs[prog.pourIndex - 1] ? pl.segs[prog.pourIndex - 1]!.endS - pl.segs[prog.pourIndex - 1]!.startS - pl.segs[prog.pourIndex - 1]!.pourS > 0 : false);   // no rest planned: straight to the next pour
  // estimate: the REAL water reading mapped onto the plan's clock (so a slower or faster machine corrects it); inside a pause the pause counts down
  let sinceRise = 0;
  if (waiting && water != null) { for (let i = pts.length - 1; i >= 0; i--) { const w = pts[i]!.water; if (w != null && w <= water - 0.4) { sinceRise = (nowT - pts[i]!.t) / 1000; break; } } }
  const gapS = waiting && prog ? (() => { const sg = pl.segs[prog.pourIndex - 1]; return sg ? Math.max(0, sg.endS - sg.startS - sg.pourS) : 0; })() : 0;
  const drawdown = !!prog && !finished && prog.phase === 'drawdown';
  const remainS = finished ? 0 : prog && water != null ? Math.max(0, Math.round(pl.totalS - plannedTimeAtWater(pl, water) - Math.min(gapS, sinceRise))) : Math.round(pl.totalS);
  const dur = run && run.brewingT != null && run.readyT != null ? Math.round((run.readyT - run.brewingT) / 1000) : null;

  const [leaving, setLeaving] = useState(false);
  const leave = () => { if (leaving) return; setLeaving(true); window.setTimeout(() => onDone?.(), 320); };
  const iced = P.mode === 'iced';
  const color = iced ? '#4F82AE' : '#B4802F', track = iced ? '#E3EDF6' : '#EFE6D6';
  const grinding = !brewing && session.lastState === 0x22 && !!run?.startSent;
  const pourIdx = prog ? prog.pourIndex : -1;
  const nextIdx = !brewing ? 0 : waiting ? pourIdx : drawdown ? -1 : pourIdx + 1;
  const nx = nextIdx >= 0 && nextIdx < pl.segs.length ? pl.segs[nextIdx] : null, np = nx ? P.pours[nextIdx] : null;
  // the rest counts from when the water really stopped (not from the plan's clock: a slower pour would end the count too early)
  const inS = waiting ? Math.max(0, Math.round(gapS - sinceRise)) : 0;
  const head = !brewing ? (grinding ? 'القهوة تطحن الحين' : starting ? 'نبدأ التحضير' : 'بانتظار الجهاز')
    : drawdown ? 'الماء ينزل الحين' : waiting ? `استراحة بعد الصبة ${ORD[pourIdx - 1] ?? pourIdx}` : prog ? `الصبة ${pourIdx + 1} من ${prog.pourCount}` : 'جاري التحضير';
  const lastPour = nx && nextIdx === pl.segs.length - 1;
  const segLo = prog && pourIdx >= 0 && pl.segs[pourIdx] ? pl.segs[pourIdx]!.cumMl - pl.segs[pourIdx]!.ml : 0;

  return createPortal(
    <div className={`lb lv${finished ? ' fin' : ''}${iced ? ' ice' : ''}${leaving ? ' leaving' : ''}`} role="dialog" aria-label="التحضير المباشر">
      <div className="lv-hd">{flag && <span className="lv-flag"><Flag code={flag} size={30} /></span>}<span className="grow lv-nm"><b className="ellipsis" dir="auto">{(() => { const [a, ...b] = (label ?? title).split(' · '); return b.length ? <>{a} · <RName t={b.join(' · ')} /></> : a; })()}</b></span><span className={`ph-mode ${iced ? 'cold' : 'hot'}`}>{iced ? ICED_W : HOT_W}</span></div>

      {finished
        ? <div className="lv-done">
          <span className="lv-ok" aria-hidden><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
          <h1>بالعافية عليك</h1>
          <p>خلص التحضير{dur != null && <> في <bdi dir="ltr">{mmss(dur)}</bdi></>}</p>
          <div className="lv-stats three">
            <div><small>الماء</small><b dir="ltr">{Math.round(run?.maxWater ?? sw)}<em>ml</em></b></div>
            <div><small>الوقت</small><b dir="ltr">{dur != null ? mmss(dur) : '—'}</b></div>
            <div><small>الكوب</small><b dir="ltr">{(run?.maxCoffee ?? sc).toFixed(1)}<em>g</em></b></div>
          </div>
          {extra && <div className="lv-note">{extra}</div>}
          <div className="lv-remind"><I.Star size={18} filled />نذكّرك تقيّمها بعد 18 دقيقة، لما تذوقها.</div>
          {onDone && <div className="lv-foot"><button type="button" className="lv-done-b" onClick={leave}>تم</button></div>}
        </div>
        : <>
          <div className="lv-ttl"><small><i className={rising || starting || grinding ? 'on' : ''} />جاري التحضير</small><Swap k={head} className="lv-h1"><h1>{head}</h1></Swap></div>
          {note && <div className="issue warning"><I.Alert size={18} /><span>{note}</span>{!starting && !brewing && onRetry && <button className="btn sm" onClick={onRetry}>حاول مرة ثانية</button>}</div>}
          <div className="lv-ringw">
            <PourRing segs={pl.segs} poured={brewing ? sw : 0} color={color} track={track} next={waiting ? pourIdx : -1} />
            <Swap k={!brewing ? (grinding ? 'g' : 'w') : drawdown ? 'd' : waiting ? `r${pourIdx}` : `p${pourIdx}`} className="lv-in">
              {!brewing ? (grinding
                  ? <><I.Bean size={36} /><b className="lv-st">الجهاز يطحن</b><small>الصب يبدأ بعد شوي</small></>
                  : <><span className="spinner" /><small style={{ marginTop: 10 }}>{starting ? 'نرسل الوصفة للجهاز…' : 'ننتظر الجهاز يبدأ'}</small></>)
                : drawdown ? <><small>آخر الصبات خلصت</small><b className="lv-big txt">ينزل الماء</b></>
                : waiting ? (inS > 0 ? <><small>استراحة</small><b className="lv-big tint" dir="ltr">{mmss(inS)}</b><span className="lv-pill">قبل الصبة {pourIdx + 1}</span></> : <><small>خلصت الاستراحة</small><b className="lv-big txt">الصبة {pourIdx + 1} تبدأ</b></>)
                : <><small>المتبقي تقريبًا</small><b className="lv-big" dir="ltr">{mmss(remainS)}</b>{prog && pl.segs[pourIdx] && <span className="lv-pill">الصبة {pourIdx + 1} · <bdi dir="ltr">{Math.round(Math.max(0, sw - segLo))} / {Math.round(pl.segs[pourIdx]!.ml)} ml</bdi></span>}</>}
            </Swap>
          </div>
          <div className="lv-stats">
            <div><small>ماء مصبوب</small><b dir="ltr">{Math.round(sw)}<em>/ {target} ml</em></b></div>
            <div><small>وزن الكوب</small><b dir="ltr">{coffee != null && brewing ? sc.toFixed(1) : '0.0'}<em>g</em></b></div>
          </div>
          {nx && np && <Swap k={`n${nextIdx}`} className="lv-nxw"><div className="lv-next"><span className="n">{nextIdx + 1}</span><span>الصبة {nextIdx + 1}{lastPour && pl.segs.length > 1 ? ' والأخيرة' : ''}: <b><bdi dir="ltr">{Math.round(nx.ml)} ml</bdi></b> · {np.temperatureC}° · {PATTERN_AR[np.pattern] ?? np.pattern}{waiting && inS > 0 ? <> · بعد <bdi dir="ltr">{inS}</bdi> ث</> : ''}</span></div></Swap>}
          <div className="lv-curve">
            <div className="h"><b>منحنى الصب</b><span><span><i style={{ background: color }} />الفعلي</span><span><i className="dash" />المخطط</span></span></div>
            <svg className="lb-chart" style={{ direction: 'ltr' }} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="منحنى الصب">
              {[0, target].map(g => <g key={g}><line x1={L} x2={W - R} y1={Y(g)} y2={Y(g)} stroke="var(--sand)" /><text x={L - 4} y={Y(g) + 3} fontSize="9" textAnchor="end" fill="var(--text-2)">{g}</text></g>)}
              <polyline points={planLine} fill="none" stroke="var(--text-2)" strokeWidth="1.2" strokeDasharray="4 3" opacity=".55" />
              <polyline points={waterLine} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
              {tip && <circle cx={tip[0]} cy={tip[1]} r="3.2" fill={color} />}
            </svg>
          </div>
          {lock === 'unsupported' && <small className="lv-note">قد تنطفئ الشاشة، المسها أثناء التحضير.</small>}
          <div className="lv-foot">{(brewing || run?.startSent) && onStop
            ? <button type="button" className="lv-stop" onClick={() => setAskStop(true)}>إيقاف التحضير</button>
            : <button type="button" className="lv-stop quiet" onClick={onClose}>إغلاق</button>}</div>
        </>}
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
