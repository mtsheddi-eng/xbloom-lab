// «التحضير المباشر»: connect to the machine over Bluetooth, weigh the beans, (optionally) rinse, then ONE confirmation on the same page:
// «موافق» sends the recipe, starts it and moves to the live screen; it is logged ONCE when the machine itself says it is brewing / ready.
// The xBloom-cloud path in BrewSheet stays untouched and keeps working (it is only a quieter second button here).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as I from '../ui/icons';
import { useToast } from '../ui/kit';
import type { RecipeParams } from '../domain/recipe';
import { toMachine } from '../machine/map';
import { getSession, machine, useMachine } from '../machine/store';
import { sendBlock } from '../machine/status';
import { LiveBrew, useTick } from './LiveBrew';
import { chime, readySound, useAwake } from '../lib/awake';
import { ConnRow, RinsePanel, ScalePanel, useAutoConnect } from './MachineBits';
import { Cold, RinseArt, StartRing, openFromRing } from './PrepMotion';
import { useStore } from '../lib/store';
import { classifyState } from '../machine/status';
import { sanitizeRinse } from '../machine/rinse';

type Phase = 'idle' | 'sending' | 'armed' | 'live' | 'done';
export type ConfirmResult = { status: 'confirmed' | 'already_confirmed' | 'insufficient' | 'error'; deducted?: number };

export type PrepDone = { beans?: number | 'skip'; ice?: number | 'skip' };
export function DirectBrew({ P, title, label, flag, invalid, log, confirm, discard, onDone, alt, fold, dock, onBusy, onWeights, onRate, before }: {
  P: RecipeParams; title: string; label?: string; flag?: string; invalid: boolean;
  log: () => Promise<boolean>;                 // inserts the brew (idempotent: one id per sheet)
  confirm: () => Promise<ConfirmResult>;       // confirm_brew (idempotent)
  discard: () => Promise<void>;                // cancels the logged brew when the person stops it (a stopped brew is not an experiment)
  onDone: () => void;                          // «تم» on the finished screen
  fold?: ReactNode;                            // «تفاصيل التحضير», kept above the pinned start area
  alt?: ReactNode;                             // the quieter second button (xBloom cloud)
  onBusy?: (busy: boolean) => void;            // true while anything is being sent / brewed (the wizard's back button is off then)
  onWeights?: (w: PrepDone, redo: (k: 'beans' | 'ice') => void) => void;   // the page header shows what was weighed (a tap there weighs again)
  onRate?: (n: number) => void;                // a star touched in the full circle at the end
  before?: { stars: number; words: string } | null;   // the cup this one changes (my stars on it, what was changed)
  dock?: boolean;                              // the start area is the wizard's fixed bottom dock (page mode) instead of a sticky strip in the sheet
}) {
  const m = useMachine();
  const d = useStore();
  const rinseCfg = sanitizeRinse(d.prefs.rinse);
  const [rinsing, setRinsing] = useState(false);
  const [rinsed, setRinsed] = useState(false);
  // prep, in order: beans → rinse → ice (iced only: the rinse empties the cup, so the ice goes in after it). Each weight is confirmed on its own (or skipped); the rinse is offered by default
  type W = 'beans' | 'ice' | 'rinse';
  const [wt, setWt] = useState<{ beans?: number | 'skip'; ice?: number | 'skip' }>({});
  const [rinseSkip, setRinseSkip] = useState(false);
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('idle');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cold = useRef(0), from = useRef<DOMRect | null>(null);   // how much ice is in; the circle the live screen opens from
  const readyAt = useRef(0);   // when the last step was done: a tap in the first 0.6 s is ignored (a weight confirms by itself; a finger already on the screen must not start the brew)
  const [show, setShow] = useState(false);
  const [extra, setExtra] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const logged = useRef(false), confirmed = useRef(false), started = useRef(false), stopped = useRef(false);
  const soundOn = useRef(true); soundOn.current = d.prefs.doneSound !== false;
  const check = toMachine(P);
  useTick(500, m.status === 'connected' && phase === 'idle');

  useAutoConnect();
  // the steps stay under the live screen until its circle has covered them: no empty page and no button flashing in between
  const [hid, setHid] = useState(false), covered = !show || hid;
  useEffect(() => { if (!show) { setHid(false); return; } const t = setTimeout(() => setHid(true), 700); return () => clearTimeout(t); }, [show]);
  useLayoutEffect(() => { if (show && from.current) { openFromRing(from.current); from.current = null; } }, [show]);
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
        if (soundOn.current) void chime();
        void (async () => {
          if (!logged.current) { logged.current = true; await log(); }   // brewing frame was missed (link dropped): the brew still really happened
          const c = await confirm();
          setExtra(c.status === 'confirmed' ? null
            : c.status === 'already_confirmed' ? null
            : c.status === 'insufficient' ? 'تعذّر تثبيت التجربة الآن، ستجدها في «حضّرت؟».'
            : 'تعذّر تثبيت التجربة الآن، ستجدها في «حضّرت؟».');
        })();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // from weighing until the cup is ready the screen stays on; the first tap here also gives the page the right to make its sound later
  useAwake(m.status === 'connected' && phase !== 'done');
  useEffect(() => { window.addEventListener('pointerup', readySound); return () => window.removeEventListener('pointerup', readySound); }, []);

  // the machine's own «ready» can wait until the cup is lifted: end the brew from what it sent (all water out, cup steady)
  useEffect(() => {
    if (phase !== 'live') return;
    const id = window.setInterval(() => { getSession().settle(P.brewWaterMl); }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, P.brewWaterMl]);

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
  /** «ابدأ التحضير»: send + start in one go (the tap on the ready button is the explicit confirmation) */
  const begin = async () => { if (invalid) return; if (await send()) await startNow(true); };
  const stopNow = async () => {
    try { stopped.current = true; const ok = await getSession().cancelBrew(); if (!ok) { stopped.current = false; setNote('لا يوجد تحضير جارٍ لإيقافه.'); } else setNote('أُرسل أمر الإيقاف. ننتظر الجهاز…'); }
    catch { stopped.current = false; setNote('تعذّر إرسال أمر الإيقاف. أوقفه من الجهاز نفسه.'); }
  };

  const needIce = P.mode === 'iced' && P.iceG > 0;
  const order: W[] = needIce ? ['beans', 'rinse', 'ice'] : ['beans', 'rinse'];
  const isDone = (k: W) => k === 'rinse' ? rinsed || rinseSkip : wt[k] !== undefined;
  const active: W | null = order.find(k => !isDone(k)) ?? null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { readyAt.current = active === null ? Date.now() : 0; }, [active]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { onWeights?.(wt, k => setWt(x => { const n = { ...x }; delete n[k]; return n; })); }, [wt.beans, wt.ice]);

  // the start itself is the circle in the last card; the dock only holds the way back to the live screen
  const wantDock = phase !== 'idle' && phase !== 'sending';
  const [dockOn, setDockOn] = useState(wantDock);
  useEffect(() => { if (wantDock) { setDockOn(true); return; } const id = window.setTimeout(() => setDockOn(false), 240); return () => window.clearTimeout(id); }, [wantDock]);

  if (!m.supported) return <div className="dx"><div className="dx-row small muted"><I.Machine size={16} /><span>الاتصال المباشر بالجهاز يعمل داخل متصفح يدعم البلوتوث فقط. الخيار الآخر أدناه يعمل دائمًا.</span></div></div>;

  const connected = m.status === 'connected';
  const busy = phase !== 'idle';
  const allDone = active === null;
  const redo = (k: W) => { if (k === 'rinse') { setRinsed(false); setRinseSkip(false); } else setWt(x => { const n = { ...x }; delete n[k]; return n; }); };
  const STEP_T: Record<W, string> = { beans: 'حط البن في الميزان', ice: 'حط الثلج في الميزان', rinse: 'ترطيب الفلتر' };
  const SHORT: Record<W, string> = { beans: 'البن', ice: 'الثلج', rinse: 'ترطيب الفلتر' };
  const nextK = active ? order[order.indexOf(active) + 1] : undefined;
  const actions = connected && check.ok && dockOn ? (
    <div className={`dx-actions${dock ? ' wz' : ' pin'}`}>
      {covered && (phase === 'armed' || phase === 'live') && <button className="btn primary big block" onClick={() => setShow(true)}>افتح شاشة التحضير</button>}
      {covered && phase === 'done' && <button className="btn primary big block" onClick={() => setShow(true)}>عرض ملخص التحضير</button>}
      {alt}
    </div>) : null;

  return (<>
    <div className="dx flat">
      {!connected && <ConnRow busy={busy} />}
      {connected && (check.ok
        ? <>
          {(phase === 'idle' || phase === 'sending' || !covered) && <>
            <div className="dk">
              {active ? <div key={active} className={`dk-card ${active}`}>
                {active === 'ice' && <Cold of={cold} />}
                <div className="dk-top">
                  <span className="dk-ic" aria-hidden>{active === 'beans' ? <I.Bean size={26} /> : active === 'ice' ? <I.Ice size={26} /> : <I.Drop size={26} />}</span>
                  <div className="dk-h"><small>الخطوة {order.indexOf(active) + 1} من {order.length}</small><b>{STEP_T[active]}</b></div>
                  {!(active === 'rinse' && rinsing) && <button type="button" className="dk-skip" onClick={() => active === 'rinse' ? setRinseSkip(true) : setWt(x => ({ ...x, [active]: 'skip' }))}>تخطّي</button>}
                </div>
                <div className="dk-body">
                  {active !== 'rinse' && <ScalePanel box live={phase === 'idle'} target={active === 'ice' ? P.iceG : P.doseG} tone={active === 'ice' ? 'ice' : undefined} resetKey={active} fill={active === 'ice' ? cold : undefined}
                    onConfirm={n => setWt(x => ({ ...x, [active]: n }))} />}
                  {active === 'rinse' && <>
                    <RinseArt on={rinsing} ml={rinseCfg.ml} />
                    <div className="dk-rz">{rinsing
                      ? <RinsePanel plain cfg={rinseCfg} onFinished={() => { setRinsing(false); setRinsed(true); }} onCancel={() => setRinsing(false)} />
                      : <>
                        <p className="dk-p">تأكد إن الفلتر في القمع والكوب فارغ</p>
                        <button type="button" className="dk-go" onClick={() => { setMsg(null); setRinsing(true); }}><I.Drop size={19} />رطّب الفلتر</button>
                      </>}</div>
                  </>}
                </div>
              </div>
              : <div key="ready" className="dk-card ready">
                <div className="dk-top">
                  <span className="dk-ic" aria-hidden><I.Check size={28} /></span>
                  <div className="dk-h"><b>خلصت الخطوات</b></div>
                </div>
                <div className="dk-body">
                  <StartRing iced={needIce} sending={phase === 'sending'} onStart={r => { from.current = r; setMsg(null); void begin(); }} />
                  <p className="dk-p st-n" role="status">{phase === 'sending' ? 'نجهّز الجهاز…' : msg && !msg.ok ? <span className="bad">{msg.text}</span> : rinsed ? 'أفرغ ماء الترطيب من الكوب ورجّعه مكانه' : 'كل شي جاهز'}</p>
                  <div className="dk-list">{order.map(k => { const sk = k === 'rinse' ? rinseSkip : wt[k] === 'skip'; const val = k === 'rinse' ? null : wt[k];
                    return <div key={k}>
                      <span className={sk ? 'sk' : ''}><i aria-hidden>{sk ? <I.Minus size={13} /> : <I.Check size={13} />}</i>{SHORT[k]}</span>
                      <span><em>{sk ? (k === 'rinse' ? 'تخطّيته' : 'لم يُوزن') : typeof val === 'number' ? <bdi dir="ltr">{val.toFixed(1)} g</bdi> : 'تم'}</em>
                        <button type="button" className="dk-re" disabled={busy} onClick={() => redo(k)}>إعادة</button></span>
                    </div>; })}</div>
                </div>
              </div>}
              {nextK && <div className="dk-tuck" aria-hidden><span><i>{order.indexOf(nextK) + 1}</i><b>{SHORT[nextK]}</b></span><span>التالي</span></div>}
            </div>
            {allDone && phase === 'idle' && alt}
            {fold}
          </>}
          {actions && (dock ? createPortal(<div className={`wz-dock${wantDock ? '' : ' leave'}`} aria-hidden={!wantDock}>{actions}</div>, document.body) : actions)}
        </>
        : <div className="issue warning"><I.Info size={18} /><span>لا يمكن الإرسال المباشر لهذه الوصفة: {check.blockers.join('؛ ')}. استخدم تطبيق xBloom.</span></div>)}
      {connected && !check.ok && alt}
      {msg && !(allDone && phase === 'idle' && connected && check.ok) && <div className={`issue ${msg.ok ? 'okay' : 'warning'}`}><I.Alert size={18} /><span>{msg.text}</span></div>}
    </div>
    {show && phase !== 'idle' && <LiveBrew P={P} title={title} label={label} flag={flag} session={getSession()} finished={phase === 'done'} extra={extra} note={note} starting={starting} onRetry={() => void startNow()} onStop={() => void stopNow()} onClose={() => setShow(false)} onRate={phase === 'done' ? onRate : undefined} before={before} onDone={phase === 'done' ? () => { setShow(false); onDone(); } : undefined} />}
  </>);
}
