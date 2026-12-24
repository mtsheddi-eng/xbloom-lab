// Small shared pieces of the direct connection: connection row, silent auto-reconnect, and the machine's scale. Nothing here sends a command
// except the connect/open handshake that the vendor app also does.
import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import { getSession, machine, useMachine } from '../machine/store';
import { LIFTED_G, restingZero, scaleView, type RestTrack } from '../machine/scale';
import { classifyState, sendBlock } from '../machine/status';
import { rinseRecipe, sanitizeRinse, type RinseCfg } from '../machine/rinse';
import { useToast } from '../ui/kit';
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
  const label = connected ? `متصل: ${m.name || 'XBLOOM'}` : m.status === 'connecting' ? 'جارٍ الاتصال…' : m.status === 'lost' ? 'انقطع الاتصال، نعيد المحاولة…' : m.remembered ? `غير متصل (${m.remembered.name})` : 'غير متصل بالجهاز';
  return (<>
    <div className="dx-row"><span className={`dx-dot ${dot}`} /><span className="grow small">{label}{connected && <> · <b>{plainStatus(getSession().lastState)}</b></>}</span>
      {!connected && m.remembered && m.status === 'off' && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => machine.forget()}>انسَ الجهاز</button>}
      {!connected && <button className="btn sm" disabled={m.status === 'connecting'} onClick={() => void machine.connect(false)}>{m.remembered ? 'أعد الاتصال' : 'اتصل'}</button>}
      {connected && !busy && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => void machine.disconnect()}>قطع</button>}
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
    <details className="fold dx-details">
      <summary><span>تفاصيل الجهاز</span><span className="grow" /><I.Chevron size={16} /></summary>
      <div className="small muted stack" style={{ gap: 4, paddingBottom: 6 }}>
        <span>الحالة: {st.ar}{st.hint ? ` — ${st.hint}` : ''}</span>
        {age != null && <span>آخر قراءة وزن قبل {age} ث.</span>}
        {notes.map(n => <span key={n}>{n}</span>)}
        <span className="num" dir="ltr" style={{ textAlign: 'start' }}>آخر الحالات: {s.states.slice(-8).map(x => `0x${x.state.toString(16)} ${x.name}`).join(' → ') || '—'}</span>
        <span>«صفر الميزان» يطرح الوزن الحالي داخل التطبيق فقط، ولا يرسل أمرًا للجهاز.</span>
      </div>
    </details>
  );
}

/**
 * The machine's own scale, drawn like a scale: a framed display with a big number, the target line, a progress bar and a clear «صفر الميزان».
 * «صفّر» only subtracts the current reading inside the app (no tare command is documented). `target` (g) makes it a bean-weighing aid.
 */
export function ScalePanel({ target, onNet, label = 'ميزان البن', tone, resetKey, onConfirm, autoMs = 2000, box, live = true, fill }: {
  target?: number; onNet?: (net: number) => void; label?: string; tone?: 'ice'; resetKey?: string; onConfirm?: (net: number) => void; autoMs?: number;
  box?: boolean;   // the prep page's calm version: one number, the target under it, two small buttons (colour follows beans / ice)
  fill?: { current: number };   // how full it is (0–1), for whatever around it follows the weight
  live?: boolean;  // false while the step is closing: nothing may auto-confirm any more
}) {
  useTick(150, true);
  const s = getSession();
  const [zero, setZero] = useState(0);
  const v0 = scaleView(s.coffee, s.coffeeAt, s.nowT(), zero, target ?? null);
  // far below zero = the vessel the machine zeroed with is gone: «no cup» for a moment, then the empty platform becomes the zero (restingZero), so any cup reads at once
  const v = v0.net != null && v0.net < LIFTED_G ? { ...v0, state: 'none' as const, net: null, diff: null, status: null } : v0;
  const stale = v.state === 'stale';
  useEffect(() => { if (v.net != null && !stale) onNet?.(v.net); });
  // a new thing to weigh (beans → ice): the cup was swapped, so the app-side zero starts over
  const stable = useRef<{ v: number; t: number } | null>(null), fired = useRef(false);
  useEffect(() => { setZero(0); stable.current = null; fired.current = false; }, [resetKey]);
  const rest = useRef<RestTrack | null>(null);
  useEffect(() => { const z = restingZero(v0.raw, v0.state === 'live', zero, rest.current, Date.now()); rest.current = z.track; if (z.zero != null) { setZero(z.zero); stable.current = null; } });
  const hasT = target != null && target > 0;
  // on target and still for a moment → confirmed by itself (the button is always there too)
  useEffect(() => {
    if (!onConfirm || !hasT || fired.current || !live) return;
    if (v.state !== 'live' || v.status !== 'ok' || v.net == null) { stable.current = null; return; }
    if (!stable.current || Math.abs(stable.current.v - v.net) > 0.25) { stable.current = { v: v.net, t: Date.now() }; return; }
    if (Date.now() - stable.current.t >= autoMs) { fired.current = true; onConfirm(v.net); }
  });
  const frac = hasT && v.net != null ? Math.max(0, Math.min(1, v.net / target!)) : 0;
  const line = !hasT || v.diff == null ? null : v.status === 'ok' ? (onConfirm ? 'وصلت للوزن المطلوب · يُعتمد تلقائيًا' : 'وصلت للوزن المطلوب') : v.status === 'under' ? `ينقص \u200E${Math.abs(v.diff).toFixed(1)} g` : `زاد \u200E${v.diff.toFixed(1)} g`;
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
    const hint = v.state === 'none' ? <>ضع الكوب على المنصة</> : !hasT ? null
      : v.status === 'ok' ? <><I.Check size={16} />وصل الوزن{onConfirm ? ' · يعتمد تلقائيًا' : ''}</>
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
          {<button type="button" className="sd-z" disabled={v.state === 'none'} onClick={() => { setZero(v.raw ?? 0); stable.current = null; }}><s>0</s>صفّر</button>}
          {onConfirm && <button type="button" className="sd-ok" disabled={!canOk || !live} onClick={() => { fired.current = true; onConfirm(v.net!); }}>اعتمد</button>}
        </div>
        {zero !== 0 && <button className="link-btn sd-u" onClick={() => setZero(0)}>إلغاء التصفير</button>}
      </div>
    );
  }
  return (
    <div className={`scale pro${tone === 'ice' ? ' ice' : ''}`}>
      <div className="scale-top"><b key={label} className="scale-ttl">{label}</b>{hasT && <span className="muted small">الهدف <bdi dir="ltr"><b className="num">{target}</b> g</bdi></span>}</div>
      {v.state === 'none'
        ? <div className="lcd none"><span>ضع الكوب أو الوعاء على منصة الجهاز وانتظر لحظات.</span></div>
        : <div className={`lcd ${v.status ?? ''} ${stale ? 'stale' : ''}`}>
          <div className="lcd-num num">{v.net?.toFixed(1)}<em>g</em></div>
          {line && <div className="lcd-line">{v.status === 'ok' && <I.Check size={16} />}{line}</div>}
          {hasT && <div className="leds">{Array.from({ length: LEDS }, (_, i) => <i key={i} className={`${i < lit ? 'on' : ''} ${i === LEDS - 1 ? 't' : ''}`} />)}</div>}
        </div>}
      {v.state !== 'none' && <button className="tare" onClick={() => { setZero(v.raw ?? 0); stable.current = null; }}><b>0</b><em>صفر الميزان</em></button>}
      {onConfirm && <button type="button" className="sc-ok" disabled={!canOk} onClick={() => { fired.current = true; onConfirm(v.net!); }}><I.Check size={20} />اعتمد {canOk ? <span className="num">{v.net!.toFixed(1)}</span> : ''} g</button>}
      {zero !== 0 && <button className="link-btn" style={{ minHeight: 0, padding: 0, alignSelf: 'center' }} onClick={() => setZero(0)}>إلغاء التصفير</button>}
    </div>
  );
}

/** the whole connection status in one calm pill (the device name and raw state live in Settings → أدوات الجهاز) */
export function ConnChip() {
  const m = useMachine();
  if (m.status !== 'connected') return null;
  return <span className="conn-chip"><i />الجهاز متصل</span>;
}


const PATTERN_AR = { spiral: 'حلزوني', ring: 'دائري', center: 'مركزي' } as const;
export const rinseLine = (c: RinseCfg) => `\u200E${c.ml} ml · ${c.tempC}° · ${PATTERN_AR[c.pattern]} · بلا طحن`;

/**
 * «ترطيب الفلتر»: the service recipe (water only, grinder off) through the normal load path. The tap that opens this panel is the confirmation (load + start at once).
 * It is never logged as a brew, never touches stock/ratings/learning. When it finishes: reminder to empty the rinse water and add the beans.
 */
export function RinsePanel({ cfg, onFinished, onCancel, plain }: { plain?: boolean;   // the prep page draws the water itself: words only here
  cfg: RinseCfg; onFinished: () => void; onCancel: () => void }) {
  useTick(400, true);
  const toast = useToast();
  const [ph, setPh] = useState<'fail' | 'sending' | 'running' | 'done' | 'stopped'>('sending');   // opened by the person's own tap on «رطّب الفلتر»: it starts at once, no second question
  const [msg, setMsg] = useState<string | null>(null);
  const busy = useRef(false);
  const c = sanitizeRinse(cfg);
  const s = getSession();

  useEffect(() => {
    if (ph !== 'running') return;
    return s.subscribe(ev => {
      if (ev.kind === 'complete' && ev.run.kind === 'rinse') { setPh('done'); machine.setBusyBrew(false); try { navigator.vibrate?.(150); } catch { /* not supported */ } }
      if (ev.kind === 'state' && ev.e.stateName === 'idle' && s.run?.kind === 'rinse' && !s.run.done) { setPh('stopped'); machine.setBusyBrew(false); }
    });
  }, [ph, s]);
  useEffect(() => () => { if (!s.run || s.run.kind !== 'rinse' || s.run.done) machine.setBusyBrew(false); }, [s]);

  const go = async () => {
    if (busy.current) return; busy.current = true; setMsg(null); setPh('sending'); machine.setBusyBrew(true);
    try {
      const why = sendBlock(await s.knownState());
      if (why) { setPh('fail'); machine.setBusyBrew(false); setMsg(why); return; }
      const res = await s.loadRecipe(rinseRecipe(c), { kind: 'rinse' });
      // right after a cup the machine (0x41 / 0x24) takes the recipe without ever answering «armed»: start anyway, exactly as a brew does
      if (!res.armed && res.reason === 'loaded_unconfirmed') s.forceArm('rinse');
      else if (!res.armed) {
        setPh('fail'); machine.setBusyBrew(false);
        setMsg(res.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان.' : 'الجهاز ما استقبل الترطيب، وما اشتغل شيء. ارفع الكوب ورجّعه وحاول مرة ثانية.');
        return;
      }
      const r = await s.startBrew();     // the confirmation the person just gave covers this start
      if (r.started || r.reason === 'unconfirmed') setPh('running');
      else { setPh('fail'); machine.setBusyBrew(false); setMsg(r.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان.' : r.reason === 'no_beans' ? 'الجهاز طلب بنًا رغم أن الترطيب بلا طحن. لم نشغّل شيئًا.' : 'لم يبدأ الترطيب. لم نشغّل شيئًا.'); }
      if (r.reason === 'unconfirmed') setMsg('أُرسل أمر البدء ولم يؤكد الجهاز بعد. إن لم يبدأ خلال لحظات فلا نعيد الإرسال.');
    } catch (e) { setPh('fail'); machine.setBusyBrew(false); setMsg('انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 80)); toast('تعذّر ترطيب الفلتر', 'err'); }
    finally { busy.current = false; }
  };
  const auto = useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (auto.current) return; auto.current = true; void go(); }, []);   // once per opening; a failure shows «حاول مرة ثانية», it never loops
  const stop = async () => { try { if (!(await s.cancelBrew())) setMsg('لا يوجد ترطيب جارٍ لإيقافه.'); else setMsg('أُرسل أمر الإيقاف. ننتظر الجهاز…'); } catch { setMsg('تعذّر إرسال أمر الإيقاف. أوقفه من الجهاز نفسه.'); } };
  const poured = s.run?.kind === 'rinse' && s.run.brewingT != null ? s.water : null;

  return (
    <div className={`dx-scale${plain ? ' plain' : ''}`}>
      <b>ترطيب الفلتر</b>
      {ph === 'fail' && <>
        <div className="small">{rinseLine(c)}. الفلتر في القمع والكوب فارغ.</div>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn primary grow" onClick={() => void go()}>حاول مرة ثانية</button>
          <button className="btn grow" onClick={onCancel}>رجوع</button>
        </div>
      </>}
      {ph === 'sending' && <div className="issue okay"><span className="spinner" /><span>{plain ? 'نجهّز الجهاز…' : 'نرسل وصفة الترطيب ونبدأ…'}</span></div>}
      {ph === 'running' && <>
        <div className="small">{plain ? 'الماء ينزل على الفلتر' : classifyState(s.lastState).ar} {poured != null && <>· {plain ? '' : 'مصبوب '} <b className="num">{poured.toFixed(1)}</b> من <bdi dir="ltr">{c.ml} ml</bdi></>}</div>
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void stop()}>إيقاف الترطيب</button>
      </>}
      {ph === 'done' && <>
        <div className="issue okay"><I.Check size={18} /><span>تم الترطيب — أفرغ الماء من الكوب</span></div>
        <button className="btn primary block" onClick={onFinished}>تم</button>
      </>}
      {ph === 'stopped' && <>
        <div className="issue warning"><I.Alert size={18} /><span>توقف الترطيب قبل اكتماله. فرّغ الكوب إن نزل فيه ماء.</span></div>
        <button className="btn block" onClick={onFinished}>متابعة</button>
      </>}
      {msg && <div className="small" style={{ color: 'var(--danger)' }}>{msg}</div>}
    </div>
  );
}
