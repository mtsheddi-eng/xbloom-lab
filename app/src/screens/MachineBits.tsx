// Small shared pieces of the direct connection: connection row, silent auto-reconnect, and the machine's scale. Nothing here sends a command
// except the connect/open handshake that the vendor app also does.
import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import { getSession, machine, useMachine } from '../machine/store';
import { LIFTED_G, openZero, scaleView, stepZero, tareAt, type ZeroState } from '../machine/scale';
import { classifyState } from '../machine/status';
import type { RinseCfg } from '../machine/rinse';
import { clearRinse, startRinse, stopRinse, useRinse } from '../machine/rinseJob';
import { useTick } from './LiveBrew';
import { Pile, pieces } from '../ui/pile';

/** remembered device → try to reconnect without the picker, once */
export function useAutoConnect(enabled = true) {
  const m = useMachine();
  const tried = useRef(false);
  useEffect(() => { if (!enabled || tried.current || !m.supported || !m.remembered || m.status !== 'off') return; tried.current = true; void machine.connect(true); }, [enabled, m.supported, m.remembered, m.status]);
}

/** what a person needs to know about the machine, in plain words (the raw state code and hints live in «تفاصيل الجهاز») */
export function plainStatus(state: number | null): string {
  const c = classifyState(state);
  if (c.group === 'ready' || c.group === 'finished') return 'جاهز';
  if (c.group === 'armed') return 'استلم الوصفة';
  if (c.group === 'unknown') return state == null ? 'بانتظار الجهاز…' : 'مشغول';
  return c.ar;
}

export function ConnRow({ busy }: { busy: boolean }) {
  const m = useMachine();
  useTick(1000, m.status === 'connected');
  const connected = m.status === 'connected';
  const dot = connected ? 'on' : m.status === 'connecting' || m.status === 'lost' ? 'wait' : '';
  const label = connected ? `متصل: ${m.name || 'XBLOOM'}` : m.status === 'connecting' ? 'نتصل…' : m.status === 'lost' ? 'انقطع الاتصال، ونرجع نتصل…' : m.remembered ? `غير متصل (${m.remembered.name})` : 'غير متصل بالجهاز';
  return (<>
    <div className="dx-row"><span className={`dx-dot ${dot}`} /><span className="grow small">{label}{connected && <> · <b>{plainStatus(getSession().lastState)}</b></>}</span>
      {!connected && m.remembered && m.status === 'off' && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => machine.forget()}>انسَ الجهاز</button>}
      {!connected && <button className="btn sm" disabled={m.status === 'connecting'} onClick={() => void machine.connect(false)}>اتصل</button>}
      {connected && !busy && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => void machine.disconnect()}>افصل</button>}
    </div>
    {m.error && <div className="small" style={{ color: 'var(--danger)' }}>{m.error}</div>}
  </>);
}

/** the technical side, folded away: raw state, last reading age, what «صفّر» really does */
export function DeviceDetails({ notes = [] }: { notes?: string[] }) {
  useTick(1000, true);
  const s = getSession();
  const st = classifyState(s.lastState);
  const age = s.coffeeAt >= 0 ? Math.round((s.nowT() - s.coffeeAt) / 1000) : null;
  return (
      <div className="small muted stack" style={{ gap: 4, paddingBottom: 6 }}>
        <span>الحالة: {st.ar}{st.hint ? `. ${st.hint}` : ''}</span>
        {age != null && <span>آخر قراءة وزن قبل {age} ث.</span>}
        {notes.map(n => <span key={n}>{n}</span>)}
      </div>
  );
}

let lastEnd: { key?: string; raw: number } | null = null;
let lastZero: number | null = null;   // of the last scale that was open, for «إلغاء التصفير»

/**
 * The machine's own scale, drawn like a scale: a framed display with a big number, the target line, a progress bar and a clear «صفر الميزان».
 * Zeroing is done inside the app (machine/scale.ts stepZero): on opening, and with «صفّر». `target` (g) makes it a bean-weighing aid.
 */
export function ScalePanel({ target, onNet, label = 'ميزان البن', tone, resetKey, onConfirm, autoMs = 2000, box, live = true, fill }: {
  target?: number; onNet?: (net: number) => void; label?: string; tone?: 'ice'; resetKey?: string; onConfirm?: (net: number) => void; autoMs?: number;
  box?: boolean;   // the prep page's calm version: one number, the target under it, two small buttons (colour follows beans / ice)
  fill?: { current: number };   // how full it is (0–1), for whatever around it follows the weight
  live?: boolean;  // false while the step is closing: nothing may auto-confirm any more
}) {
  useTick(150, true);
  const s = getSession();
  const [z, setZ] = useState<ZeroState>(() => openZero(lastZero, lastEnd && lastEnd.key !== resetKey ? lastEnd.raw : null)), born = useRef(s.nowT());
  const fresh = s.coffeeAt >= born.current, v0 = scaleView(fresh ? s.coffee : null, s.coffeeAt, s.nowT(), z.zero ?? 0, target ?? null);
  // not zeroed yet, or the cup is in the hand: no number
  const waiting = z.zero == null;
  const v = waiting || (v0.net != null && v0.net < LIFTED_G) ? { ...v0, state: 'none' as const, net: null, diff: null, status: null } : v0;
  const stale = v.state === 'stale';
  useEffect(() => { if (v.net != null && !stale) onNet?.(v.net); });
  // a new thing to weigh (beans → ice): the cup was swapped, so the app-side zero starts over
  const stable = useRef<{ v: number; t: number } | null>(null), fired = useRef(false);
  const key0 = useRef(resetKey);
  useEffect(() => { fired.current = false; if (key0.current === resetKey) return; key0.current = resetKey; setZ(o => openZero(o.zero ?? o.prev, lastEnd?.raw ?? null)); born.current = s.nowT(); stable.current = null; fired.current = false; }, [resetKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (z.zero != null) lastZero = z.zero; }, [z.zero]);
  useEffect(() => { if (z.zero != null && v0.raw != null) lastEnd = { key: resetKey, raw: v0.raw }; });
  useEffect(() => { const n = stepZero(z, v0.raw, v0.state === 'live', Date.now()); if (n !== z) { if (n.zero !== z.zero) stable.current = null; setZ(n); } });
  const tare = () => { if (v0.raw != null) setZ(tareAt(z, v0.raw)); stable.current = null; };
  const undo = z.zero != null && z.prev != null && Math.abs(z.prev - z.zero) > 0.5 && v0.raw != null && v0.raw - z.prev >= 0;
  const hasT = target != null && target > 0;
  // on target and still for a moment → confirmed by itself (the button is always there too)
  useEffect(() => {
    if (!onConfirm || !hasT || fired.current || !live) return;
    if (v.state !== 'live' || v.status !== 'ok' || v.net == null) { stable.current = null; return; }
    if (!stable.current || Math.abs(stable.current.v - v.net) > 0.25) { stable.current = { v: v.net, t: Date.now() }; return; }
    if (Date.now() - stable.current.t >= autoMs) { fired.current = true; onConfirm(v.net); }
  });
  const frac = hasT && v.net != null ? Math.max(0, Math.min(1, v.net / target!)) : 0;
  const line = !hasT || v.diff == null ? null : v.status === 'ok' ? (onConfirm ? 'وصلت للوزن المطلوب · نعتمده لحاله' : 'وصلت للوزن المطلوب') : v.status === 'under' ? `ينقص \u200E${Math.abs(v.diff).toFixed(1)} g` : `زاد \u200E${v.diff.toFixed(1)} g`;
  // the beans / the ice in the dial
  const cv = useRef<HTMLCanvasElement>(null), pile = useRef<Pile | null>(null), kind = tone === 'ice' ? 'ice' as const : 'beans' as const;
  useEffect(() => { if (!cv.current) return; const p = new Pile(cv.current, kind); pile.current = p; return () => { p.stop(); pile.current = null; }; }, [kind]);
  useEffect(() => { const n = pieces(v.net, target, kind); pile.current?.set(n); if (fill) fill.current = n && target ? Math.min(1, v.net! / target) : 0; });
  const LEDS = 24, lit = Math.round(frac * LEDS);
  const canOk = !!onConfirm && v.state === 'live' && v.net != null && v.net > 0;
  if (box) {
    // the prep page's dial: a ring that fills clockwise from the top up to the target, the number in the middle, one hint under it
    const st = v.net != null && hasT && v.net > target! * 1.5 ? 'over' : v.status === 'ok' || v.status === 'over' || v.status === 'high' ? v.status : '';
    const R = 80, C = 2 * Math.PI * R, fill = hasT && v.net != null ? Math.max(0, Math.min(1, v.net / target!)) : 0;
    const hint = waiting && v0.state === 'live' ? <>نصفّر الميزان…</> : v.state === 'none' ? <>حط الكوب على المنصة</> : !hasT ? null
      : v.status === 'ok' ? <><I.Check size={16} />وصل الوزن{onConfirm ? ' · نعتمده لحاله' : ''}</>
      : v.net != null && v.net > target! * 1.5 ? <>وزن الكوب؟ اضغط صفّر</>
      : v.status === 'over' || v.status === 'high' ? <>زاد <bdi dir="ltr">{Math.abs(v.diff ?? 0).toFixed(1)} g</bdi></>
      : v.diff != null ? <>باقي <bdi dir="ltr">{Math.abs(v.diff).toFixed(1)} g</bdi></> : null;
    return (
      <div className={`sd ${tone === 'ice' ? 'i' : 'b'} ${st}${stale ? ' stale' : ''}${live ? '' : ' gone'}`}>
        <div className="sd-ring">
          <canvas ref={cv} className="sd-pile" aria-hidden />
          <svg viewBox="0 0 184 184" aria-hidden>
            {Array.from({ length: 60 }, (_, i) => <line key={i} x1="92" y1="2" x2="92" y2={i % 5 ? 6 : 9} className={i % 5 ? '' : 'm'} transform={`rotate(${i * 6} 92 92)`} />)}
            <circle className="sd-trk" cx="92" cy="92" r={R} />
            <circle className="sd-arc" cx="92" cy="92" r={R} transform="rotate(-90 92 92)" style={{ strokeDasharray: `${(C * fill).toFixed(1)} ${C.toFixed(1)}`, strokeLinecap: fill > 0 && fill < 1 ? 'round' : 'butt' }} />
            <circle className="sd-tg" cx="92" cy="12" r="4.5" />
          </svg>
          <div className="sd-c">
            {/* the same places from the first moment (number, target, hint, both buttons): only the number changes */}
            <div className={`sd-v num${v.state === 'none' ? ' off' : ''}`} dir="ltr">{v.state === 'none' ? '0.0' : v.net?.toFixed(1)}<em>g</em></div>{hasT && <div className="sd-t"><span>الهدف</span> <bdi dir="ltr">{target} g</bdi></div>}
          </div>
        </div>
        {hint && <span className="sd-hint" aria-live="polite">{hint}</span>}
        <div className="sd-ctl">
          {<button type="button" className="sd-z" disabled={v.state === 'none'} onClick={tare}><s>0</s>صفّر</button>}
          {onConfirm && <button type="button" className="sd-ok" disabled={!canOk || !live} onClick={() => { fired.current = true; onConfirm(v.net!); }}>اعتمد</button>}
        </div>
        {undo && <button className="link-btn sd-u" onClick={() => { setZ({ ...openZero(), zero: z.prev }); stable.current = null; }}>إلغاء التصفير</button>}
      </div>
    );
  }
  return (
    <div className={`scale pro${tone === 'ice' ? ' ice' : ''}`}>
      <div className="scale-top"><b key={label} className="scale-ttl">{label}</b>{hasT && <span className="muted small">الهدف <bdi dir="ltr"><b className="num">{target}</b> g</bdi></span>}</div>
      {v.state === 'none'
        ? <div className="lcd none"><span>{waiting && v0.state === 'live' ? 'نصفّر الميزان…' : 'حط الكوب على منصة الجهاز وانتظر شوي.'}</span></div>
        : <div className={`lcd ${v.status ?? ''} ${stale ? 'stale' : ''}`}>
          <div className="lcd-num num">{v.net?.toFixed(1)}<em>g</em></div>
          {line && <div className="lcd-line">{v.status === 'ok' && <I.Check size={16} />}{line}</div>}
          {hasT && <div className="leds">{Array.from({ length: LEDS }, (_, i) => <i key={i} className={`${i < lit ? 'on' : ''} ${i === LEDS - 1 ? 't' : ''}`} />)}</div>}
        </div>}
      {v.state !== 'none' && <button className="tare" onClick={tare}><b>0</b><em>صفّر</em></button>}
      {onConfirm && <button type="button" className="sc-ok" disabled={!canOk} onClick={() => { fired.current = true; onConfirm(v.net!); }}><I.Check size={20} />اعتمد {canOk ? <span className="num">{v.net!.toFixed(1)}</span> : ''} g</button>}
      {undo && <button className="link-btn" style={{ minHeight: 0, padding: 0, alignSelf: 'center' }} onClick={() => { setZ({ ...openZero(), zero: z.prev }); stable.current = null; }}>إلغاء التصفير</button>}
    </div>
  );
}


const PATTERN_AR = { spiral: 'حلزوني', ring: 'دائري', center: 'مركزي' } as const;
export const rinseLine = (c: RinseCfg) => `\u200E${c.ml} ml · ${c.tempC}° · ${PATTERN_AR[c.pattern]} · بدون طحن`;

/**
 * «ترطيب الفلتر» as the person sees it. The rinse itself is machine/rinseJob.ts: it starts from the tap, this panel only shows it.
 * It is never logged as a brew and never touches ratings or learning.
 */
export function RinsePanel({ onFinished, onCancel, plain }: { plain?: boolean;   // the prep page draws the water itself: words only here
  onFinished: () => void; onCancel: () => void }) {
  useTick(400, true);
  const j = useRinse(), m = useMachine(), s = getSession(), c = j.cfg, ph = j.phase;
  const poured = s.run?.kind === 'rinse' && s.run.brewingT != null && s.waterAt >= s.run.brewingT ? s.water : null;
  const link = <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void stopRinse()}>{ph === 'running' ? 'إيقاف الترطيب' : 'إلغاء'}</button>;
  return (
    <div className={`dx-scale${plain ? ' plain' : ''}`}>
      {!plain && <b>ترطيب الفلتر</b>}
      {ph === 'fail' && <>
        {j.msg && <div className="small bad" role="alert">{j.msg}</div>}
        <div className="row" style={{ gap: 10 }}>
          <button className="btn primary grow" disabled={m.status !== 'connected'} onClick={() => void startRinse(c)}>جرّب مرة ثانية</button>
          <button className="btn grow" onClick={() => { clearRinse(); onCancel(); }}>رجوع</button>
        </div>
      </>}
      {ph === 'sending' && <><div className="issue okay"><span className="spinner" /><span>{j.msg ?? 'نجهّز الجهاز…'}</span></div>{!j.msg && link}</>}
      {ph === 'wait' && <><div className="issue okay"><span className="spinner" /><span>{j.msg ?? 'ننتظر الجهاز يبدأ…'}</span></div>{!j.msg && link}</>}
      {ph === 'running' && <>
        <div className="small">الماء ينزل على الفلتر {poured != null && <>· <b className="num">{poured.toFixed(1)}</b> من <bdi dir="ltr">{c.ml} ml</bdi></>}</div>
        {(j.msg || m.status !== 'connected') && <div className="small bad" role="status">{j.msg ?? 'انقطع الاتصال، ونرجع نتصل…'}</div>}
        {link}
      </>}
      {ph === 'done' && <>
        <div className="issue okay"><I.Check size={18} /><span>ترطّب الفلتر. كبّ الماء اللي في الكوب</span></div>
        <button className="btn primary block" onClick={() => { clearRinse(); onFinished(); }}>تم</button>
      </>}
      {ph === 'stopped' && <>
        <div className="issue warning"><I.Alert size={18} /><span>{j.msg ?? 'وقف الترطيب قبل ما يخلص. إذا نزل ماء في الكوب كبّه.'}</span></div>
        <button className="btn block" onClick={() => { clearRinse(); onFinished(); }}>كمّل</button>
      </>}
    </div>
  );
}
