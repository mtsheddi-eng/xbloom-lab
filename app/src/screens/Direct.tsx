// «التحضير المباشر»: connect to the machine over Bluetooth, weigh the beans, (optionally) rinse, then ONE confirmation on the same page:
// «موافق» sends the recipe, starts it and moves to the live screen; it is logged ONCE when the machine itself says it is brewing / ready.
// The xBloom-cloud path in BrewSheet stays untouched and keeps working (it is only a quieter second button here).
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as I from '../ui/icons';
import { useToast } from '../ui/kit';
import type { RecipeParams } from '../domain/recipe';
import { toMachine } from '../machine/map';
import { getSession, machine, useMachine } from '../machine/store';
import { sendBlock } from '../machine/status';
import { LiveBrew, useTick } from './LiveBrew';
import { ConnRow, RinsePanel, ScalePanel, useAutoConnect } from './MachineBits';
import { useStore } from '../lib/store';
import { classifyState } from '../machine/status';
import { sanitizeRinse } from '../machine/rinse';

type Phase = 'idle' | 'sending' | 'armed' | 'live' | 'done';
export type ConfirmResult = { status: 'confirmed' | 'already_confirmed' | 'insufficient' | 'error'; deducted?: number };

export function DirectBrew({ P, title, invalid, log, confirm, discard, onDone, alt, fold, dock, onBusy }: {
  P: RecipeParams; title: string; invalid: boolean;
  log: () => Promise<boolean>;                 // inserts the brew (idempotent: one id per sheet)
  confirm: () => Promise<ConfirmResult>;       // confirm_brew (idempotent)
  discard: () => Promise<void>;                // cancels the logged brew when the person stops it (a stopped brew is not an experiment)
  onDone: () => void;                          // «تم» on the finished screen
  fold?: ReactNode;                            // «تفاصيل التحضير», kept above the pinned start area
  alt?: ReactNode;                             // the quieter second button (xBloom cloud)
  onBusy?: (busy: boolean) => void;            // true while anything is being sent / brewed (the wizard's back button is off then)
  dock?: boolean;                              // the start area is the wizard's fixed bottom dock (page mode) instead of a sticky strip in the sheet
}) {
  const m = useMachine();
  const d = useStore();
  const rinseCfg = sanitizeRinse(d.prefs.rinse);
  const [rinsing, setRinsing] = useState(false);
  const [rinsed, setRinsed] = useState(false);
  // prep, in order: beans → ice (iced only) → rinse. Each weight is confirmed on its own (or skipped); the rinse is offered by default
  type W = 'beans' | 'ice' | 'rinse';
  const [wt, setWt] = useState<{ beans?: number | 'skip'; ice?: number | 'skip' }>({});
  const [rinseSkip, setRinseSkip] = useState(false);
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('idle');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ask, setAsk] = useState(false);
  const [show, setShow] = useState(false);
  const [extra, setExtra] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const logged = useRef(false), confirmed = useRef(false), started = useRef(false), stopped = useRef(false);
  const check = toMachine(P);
  useTick(500, m.status === 'connected' && phase === 'idle');

  useAutoConnect();
  useEffect(() => { onBusy?.(phase !== 'idle' || rinsing); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [phase, rinsing]);

  // follow the machine once a recipe is armed
  useEffect(() => {
    if (phase !== 'armed' && phase !== 'live') return;
    const s = getSession();
    return s.subscribe(ev => {
      if (ev.kind === 'state' && ev.e.stateName === 'brewing' && s.run?.brewingT != null && !logged.current) {
        logged.current = true; setPhase('live');
        void log().then(ok => { if (!ok) logged.current = false; });
      }
      if (ev.kind === 'state' && ev.e.stateName === 'idle' && phase === 'armed' && !s.run?.brewingT && !s.run?.forced) { setPhase('idle'); setShow(false); machine.setBusyBrew(false); setMsg({ ok: false, text: 'أُلغي التحضير على الجهاز قبل أن يبدأ. لم نسجّل شيئًا.' }); }
      if (ev.kind === 'state' && ev.e.stateName === 'idle' && stopped.current && !confirmed.current) {   // only after the person pressed «إيقاف»
        confirmed.current = true; setPhase('idle'); setShow(false); machine.setBusyBrew(false);
        if (logged.current) void discard();   // it had started: the logged brew is cancelled, so it is never auto-confirmed and no coffee is deducted
        setMsg({ ok: false, text: 'أُوقف التحضير قبل اكتماله، فلم نحسبه تجربة.' });
      }
      if (ev.kind === 'complete' && !confirmed.current) {
        confirmed.current = true; setPhase('done'); machine.setBusyBrew(false);
        try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported */ }
        void (async () => {
          if (!logged.current) { logged.current = true; await log(); }   // brewing frame was missed (link dropped): the brew still really happened
          const c = await confirm();
          setExtra(c.status === 'confirmed' ? null
            : c.status === 'already_confirmed' ? null
            : c.status === 'insufficient' ? 'المخزون أقل من الجرعة، أكّدها من بطاقة «حضّرت؟».'
            : 'تعذّر تثبيت التجربة الآن، ستجدها في «حضّرت؟».');
        })();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  /** loads the recipe into the machine; true = the machine confirmed it holds it (armed) */
  const send = async (): Promise<boolean> => {
    if (!check.ok || !check.recipe || phase !== 'idle') return false;
    if (started.current) return false; started.current = true;
    setMsg(null); setPhase('sending'); machine.setBusyBrew(true);
    const s = getSession();
    try {
      const st = await s.knownState();
      const why = sendBlock(st);
      if (why) { setPhase('idle'); machine.setBusyBrew(false); setMsg({ ok: false, text: why }); return false; }
      const res = await s.loadRecipe(check.recipe, {});
      if (res.armed || res.reason === 'loaded_unconfirmed') { if (!res.armed) s.forceArm(); setPhase('armed'); setShow(true); setMsg(null); setNote(null); return true; }
      setPhase('idle'); machine.setBusyBrew(false);
      setMsg({ ok: false, text: res.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان وأعد المحاولة.' : res.reason === 'no_beans' ? 'الجهاز يطلب البن.' : `ما أكّد الجهاز استلام الوصفة. ${classifyState(res.state).hint ?? ''} إن استمر فحضّرها من تطبيق xBloom.` });
      return false;
    } catch (e) { setPhase('idle'); machine.setBusyBrew(false); setMsg({ ok: false, text: 'انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 100) }); toast('تعذّر الإرسال للجهاز', 'err'); return false; }
    finally { started.current = false; }
  };

  /** starts the brew on the machine. `fresh`: called right after the recipe was armed (the state flag has not re-rendered yet) */
  const startNow = async (fresh = false) => {
    if (starting || (!fresh && phase !== 'armed')) return;
    setStarting(true); setNote(null);
    try {
      const r = await getSession().startBrew();
      if (!r.started) setNote(r.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان ثم اضغط حاول مرة ثانية.' : r.reason === 'no_beans' ? 'الجهاز يطلب البن. ضعه ثم اضغط حاول مرة ثانية.'
        : r.reason === 'not_armed' ? 'الجهاز لم يعد في حالة استلام الوصفة. أغلق هذه الشاشة وأعد المحاولة.' : 'وصلت الوصفة للجهاز ولم يبدأ بعد. إن لم يبدأ خلال لحظات فاضغط المثلث على الجهاز.');
    } catch (e) { setNote('انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 80)); toast('تعذّر إرسال أمر البدء', 'err'); }
    finally { setStarting(false); }
  };
  /** «موافق»: send + start in one go (this answer is the explicit confirmation) */
  const begin = async () => { setAsk(false); if (await send()) await startNow(true); };
  const stopNow = async () => {
    try { stopped.current = true; const ok = await getSession().cancelBrew(); if (!ok) { stopped.current = false; setNote('لا يوجد تحضير جارٍ لإيقافه.'); } else setNote('أُرسل أمر الإيقاف. ننتظر الجهاز…'); }
    catch { stopped.current = false; setNote('تعذّر إرسال أمر الإيقاف. أوقفه من الجهاز نفسه.'); }
  };

  const needIce = P.mode === 'iced' && P.iceG > 0;
  const order: W[] = needIce ? ['beans', 'ice', 'rinse'] : ['beans', 'rinse'];
  const isDone = (k: W) => k === 'rinse' ? rinsed || rinseSkip : wt[k] !== undefined;
  const active: W | null = order.find(k => !isDone(k)) ?? null;
  // the step that just closed keeps its scale mounted for the collapse animation (it can no longer confirm anything)
  const [linger, setLinger] = useState<W | null>(null), prevActive = useRef<W | null>(active);
  useEffect(() => {
    const was = prevActive.current; prevActive.current = active;
    if (was && was !== active && was !== 'rinse') { setLinger(was); const t = setTimeout(() => setLinger(x => (x === was ? null : x)), 650); return () => clearTimeout(t); }
  }, [active]);

  if (!m.supported) return <div className="dx"><div className="dx-row small muted"><I.Machine size={16} /><span>الاتصال المباشر بالجهاز يعمل داخل متصفح يدعم البلوتوث فقط. الخيار الآخر أدناه يعمل دائمًا.</span></div></div>;

  const connected = m.status === 'connected';
  const busy = phase !== 'idle';
  const allDone = active === null;
  const redo = (k: W) => { if (k === 'rinse') { setRinsed(false); setRinseSkip(false); } else setWt(x => { const n = { ...x }; delete n[k]; return n; }); };
  const NAMES: Record<W, string> = { beans: 'حط البن في الميزان', ice: 'حط الثلج في الميزان', rinse: 'ترطيب الفلتر' };
  const ORD = ['الأولى', 'الثانية', 'الثالثة'];
  const actions = connected && check.ok ? (
    <div className={`dx-actions${dock ? ' wz' : ' pin'}`}>
      {phase === 'idle' && (ask
        ? <div className="dx-ask">
          <b>سيبدأ التحضير الآن</b>
          <div className="row" style={{ gap: 10 }}>
            <button className="btn primary big grow" onClick={() => void begin()}>موافق</button>
            <button className="btn big grow" onClick={() => setAsk(false)}>غير موافق</button>
          </div>
        </div>
        : <button className={`pg-go${allDone ? ' ready' : ''}`} disabled={invalid || rinsing} onClick={() => { setMsg(null); setAsk(true); }}>
          <b>ابدأ التحضير</b><span className="pg-go-c" aria-hidden />
        </button>)}
      {phase === 'sending' && <div className="issue okay"><span className="spinner" /><span>نجهّز الجهاز…</span></div>}
      {(phase === 'armed' || phase === 'live') && <button className="btn primary big block" onClick={() => setShow(true)}>افتح شاشة التحضير</button>}
      {phase === 'done' && <button className="btn primary big block" onClick={() => setShow(true)}>عرض ملخص التحضير</button>}
      {!ask && alt}
    </div>) : null;

  return (<>
    <div className="dx flat">
      {!connected && <ConnRow busy={busy} />}
      {connected && (check.ok
        ? <>
          {(phase === 'idle' || phase === 'sending') && <>
            <ol className="st-list">
              {order.map((k, i) => { const done = isDone(k), act = active === k, sk = k === 'rinse' ? rinseSkip : wt[k] === 'skip'; const val = k === 'rinse' ? null : wt[k];
                const ice = k === 'ice', weigh = k !== 'rinse', open = weigh ? (act && phase === 'idle') : act, mountScale = weigh && (act || linger === k);
                const sum = sk ? (k === 'rinse' ? 'تخطّيت الترطيب' : 'لم يُوزن') : k === 'rinse' ? 'تم الترطيب · أفرغ الماء من الكوب' : typeof val === 'number' ? <>{ice ? 'الثلج' : 'البن'} <bdi dir="ltr" className="num">{val.toFixed(1)} g</bdi></> : '';
                return <li key={k} className={`st${done ? ' done' : act ? ' act' : ' todo'}${sk ? ' skip' : ''}${ice ? ' ice' : ''}`}>
                  <span className="st-c" aria-hidden><b>{i + 1}</b><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg></span>
                  {i < order.length - 1 && <span className="st-ln" aria-hidden />}
                  <div className="st-b">
                    <small className="st-k">الخطوة {ORD[i]}</small>
                    <div className="st-t">
                      <b>{NAMES[k]}</b><span className="st-s">{sum}</span>
                      {done && <button type="button" className="link-btn st-re" onClick={() => redo(k)}>{sk ? (k === 'rinse' ? 'رطّب' : 'زن') : 'إعادة'}</button>}
                      {act && weigh && <button type="button" className="link-btn st-re" onClick={() => setWt(x => ({ ...x, [k]: 'skip' }))}>تخطّي</button>}
                    </div>
                    {weigh && <div className={`pp-x${open ? ' on' : ''}`} aria-hidden={!open}><div>
                      {mountScale && <ScalePanel box live={act} target={ice ? P.iceG : P.doseG} tone={ice ? 'ice' : undefined} resetKey={k}
                        onConfirm={n => { if (act) setWt(x => ({ ...x, [k]: n })); }} />}
                    </div></div>}
                    {k === 'rinse' && <div className={`pp-x${act ? ' on' : ''}`} aria-hidden={!act}><div>
                      {rinsing
                        ? <RinsePanel cfg={rinseCfg} onFinished={() => { setRinsing(false); setRinsed(true); }} onCancel={() => setRinsing(false)} />
                        : <div className="st-rn">
                          <p>الفلتر في القمع والكوب فارغ</p>
                          <div className="st-two">
                            <button type="button" className="st-b1" onClick={() => setRinseSkip(true)}>تخطّي</button>
                            <button type="button" className="st-b2" onClick={() => { setMsg(null); setRinsing(true); }}><I.Drop size={18} />رطّب الفلتر</button>
                          </div>
                        </div>}
                    </div></div>}
                  </div>
                </li>; })}
            </ol>
            {fold}
          </>}
          {actions && (dock ? createPortal(<div className="wz-dock">{actions}</div>, document.body) : actions)}
        </>
        : <div className="issue warning"><I.Info size={18} /><span>لا يمكن الإرسال المباشر لهذه الوصفة: {check.blockers.join('؛ ')}. استخدم تطبيق xBloom.</span></div>)}
      {connected && !check.ok && alt}
      {msg && <div className={`issue ${msg.ok ? 'okay' : 'warning'}`}><I.Alert size={18} /><span>{msg.text}</span></div>}
    </div>
    {show && phase !== 'idle' && <LiveBrew P={P} title={title} session={getSession()} finished={phase === 'done'} extra={extra} note={note} starting={starting} onRetry={() => void startNow()} onStop={() => void stopNow()} onClose={() => setShow(false)} onDone={phase === 'done' ? () => { setShow(false); onDone(); } : undefined} />}
  </>);
}
