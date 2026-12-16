// «التحضير المباشر»: connect to the machine over Bluetooth, load the chosen recipe, follow the brew live, and log it ONCE when the
// machine itself says it is ready. One path: connect → (weigh beans) → send → start (explicit confirmation) → live → complete → log/stock/rating.
// The official-app path in BrewSheet stays untouched and keeps working.
import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import { useToast } from '../ui/kit';
import type { RecipeParams } from '../domain/recipe';
import { toMachine } from '../machine/map';
import { getSession, machine, useMachine } from '../machine/store';
import { sendBlock } from '../machine/status';
import { LiveBrew, useTick } from './LiveBrew';
import { ConnRow, RinsePanel, ScalePanel, rinseLine, useAutoConnect } from './MachineBits';
import { useStore } from '../lib/store';
import { classifyState } from '../machine/status';
import { sanitizeRinse } from '../machine/rinse';

type Phase = 'idle' | 'sending' | 'armed' | 'live' | 'done';
export type ConfirmResult = { status: 'confirmed' | 'already_confirmed' | 'insufficient' | 'error'; deducted?: number };

export function DirectBrew({ P, title, invalid, log, confirm, discard, onRate }: {
  P: RecipeParams; title: string; invalid: boolean;
  log: () => Promise<boolean>;                 // inserts the brew (idempotent: one id per sheet)
  confirm: () => Promise<ConfirmResult>;       // confirm_brew (idempotent)
  discard: () => Promise<void>;                // cancels the logged brew when the person stops it (a stopped brew is not an experiment)
  onRate: () => void;
}) {
  const m = useMachine();
  const d = useStore();
  const rinseCfg = sanitizeRinse(d.prefs.rinse);
  const [rinsing, setRinsing] = useState(false);
  const [rinsed, setRinsed] = useState(false);
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('idle');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [step, setStep] = useState('');
  const [show, setShow] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const logged = useRef(false), confirmed = useRef(false), started = useRef(false), stopped = useRef(false);
  const check = toMachine(P);
  useTick(500, m.status === 'connected' && phase === 'idle');

  useAutoConnect();

  // follow the machine once a recipe is armed
  useEffect(() => {
    if (phase !== 'armed' && phase !== 'live') return;
    const s = getSession();
    return s.subscribe(ev => {
      if (ev.kind === 'state' && ev.e.stateName === 'brewing' && s.run?.brewingT != null && !logged.current) {
        logged.current = true; setPhase('live');
        void log().then(ok => { if (!ok) logged.current = false; });
      }
      if (ev.kind === 'state' && ev.e.stateName === 'idle' && phase === 'armed' && !s.run?.brewingT) { setPhase('idle'); setShow(false); machine.setBusyBrew(false); setMsg({ ok: false, text: 'أُلغي التحضير على الجهاز قبل أن يبدأ. لم نسجّل شيئًا.' }); }
      if (ev.kind === 'state' && ev.e.stateName === 'idle' && stopped.current && !confirmed.current) {   // only after the person pressed «إيقاف»
        confirmed.current = true; setPhase('idle'); setShow(false); machine.setBusyBrew(false);
        if (logged.current) void discard();   // it had started: the logged brew is cancelled, so it is never auto-confirmed and no coffee is deducted
        setMsg({ ok: false, text: 'أُوقف التحضير قبل اكتماله، فلم نحسبه تجربة ولم نخصم من المخزون.' });
      }
      if (ev.kind === 'complete' && !confirmed.current) {
        confirmed.current = true; setPhase('done'); machine.setBusyBrew(false);
        try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported */ }
        const r = ev.run, dur = r.brewingT != null && r.readyT != null ? Math.round((r.readyT - r.brewingT) / 1000) : null;
        const base = `اكتمل (إشارة «جاهز» من الجهاز): ${dur ?? '—'} ث · ماء ${r.maxWater} غ · كوب ${r.maxCoffee} غ.`;
        void (async () => {
          if (!logged.current) { logged.current = true; await log(); }   // brewing frame was missed (link dropped): the brew still really happened
          const c = await confirm();
          setSummary(base + (c.status === 'confirmed' ? ` سجّلنا التجربة وخصمنا ${c.deducted ?? 0} غ.` : c.status === 'already_confirmed' ? ' التجربة مسجّلة مسبقًا.' : c.status === 'insufficient' ? ' المخزون أقل من الجرعة، أكّدها من بطاقة «حضّرت؟».' : ' تعذّر تثبيت التجربة الآن، ستجدها في «حضّرت؟».'));
        })();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const send = async () => {
    if (!check.ok || !check.recipe || phase !== 'idle') return;
    if (started.current) return; started.current = true;
    setMsg(null); setPhase('sending'); machine.setBusyBrew(true);
    const s = getSession();
    try {
      const st = await s.knownState();
      const why = sendBlock(st);
      if (why) { setPhase('idle'); machine.setBusyBrew(false); setMsg({ ok: false, text: why }); return; }
      const res = await s.loadRecipe(check.recipe, { log: setStep });
      if (res.armed) { setPhase('armed'); setShow(true); setMsg(null); setNote(null); }
      else {
        setPhase('idle'); machine.setBusyBrew(false);
        setMsg({ ok: false, text: res.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان وأعد المحاولة.' : res.reason === 'no_beans' ? 'الجهاز يطلب البن.' : `ما أكّد الجهاز استلام الوصفة. ${classifyState(res.state).hint ?? ''} إن استمر فحضّرها من تطبيق xBloom الرسمي.` });
      }
    } catch (e) { setPhase('idle'); machine.setBusyBrew(false); setMsg({ ok: false, text: 'انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 100) }); toast('تعذّر الإرسال للجهاز', 'err'); }
    finally { started.current = false; }
  };

  /** called only from the confirmation button on the live screen */
  const startNow = async () => {
    if (starting || phase !== 'armed') return;
    setStarting(true); setNote(null);
    try {
      const r = await getSession().startBrew();
      if (!r.started) setNote(r.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان ثم اضغط ابدأ من جديد.' : r.reason === 'no_beans' ? 'الجهاز يطلب البن. ضعه ثم اضغط ابدأ من جديد.'
        : r.reason === 'not_armed' ? 'الجهاز لم يعد في حالة استلام الوصفة. أغلق هذه الشاشة وأعد إرسال الوصفة.' : 'أُرسل أمر البدء ولم يؤكد الجهاز بعد. إن لم يبدأ خلال لحظات فابدأ من الجهاز نفسه.');
    } catch (e) { setNote('انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 80)); toast('تعذّر إرسال أمر البدء', 'err'); }
    finally { setStarting(false); }
  };
  const stopNow = async () => {
    try { stopped.current = true; const ok = await getSession().cancelBrew(); if (!ok) { stopped.current = false; setNote('لا يوجد تحضير جارٍ لإيقافه.'); } else setNote('أُرسل أمر الإيقاف. ننتظر الجهاز…'); }
    catch { stopped.current = false; setNote('تعذّر إرسال أمر الإيقاف. أوقفه من الجهاز نفسه.'); }
  };

  if (!m.supported) return <div className="dx"><div className="dx-row small muted"><I.Machine size={16} /><span>الاتصال المباشر بالجهاز يعمل داخل Bluefy فقط. الخيار الآخر أدناه يعمل دائمًا.</span></div></div>;

  const connected = m.status === 'connected';
  const busy = phase !== 'idle';
  return (<>
    <div className="dx">
      <ConnRow busy={busy} />
      {connected && (check.ok
        ? <>
          {check.notes.map(n => <div key={n} className="small muted">{n}</div>)}
          {phase === 'idle' && <ScalePanel target={P.doseG} />}
          {phase === 'idle' && (rinsing
            ? <RinsePanel cfg={rinseCfg} onFinished={() => { setRinsing(false); setRinsed(true); }} onCancel={() => setRinsing(false)} />
            : <div className="dx-row"><span className="grow small">{rinsed ? 'تم ترطيب الفلتر. فرّغ الماء وأضف البن.' : <>ترطيب الفلتر (اختياري) <span className="muted">· {rinseLine(rinseCfg)}</span></>}</span>
              <button className="btn sm" onClick={() => { setMsg(null); setRinsing(true); }}>{rinsed ? 'رطّب مرة أخرى' : 'رطّب'}</button></div>)}
          {phase === 'idle' && !rinsing && <button className="btn primary block" disabled={invalid} onClick={() => void send()}><I.Machine size={18} />أرسل الوصفة إلى الجهاز</button>}
          {phase === 'sending' && <div className="issue okay"><span className="spinner" /><span>نرسل إلى الجهاز{step ? ` (${step})` : ''}…</span></div>}
          {(phase === 'armed' || phase === 'live') && <button className="btn block" onClick={() => setShow(true)}>افتح شاشة التحضير</button>}
          {phase === 'done' && <button className="btn block" onClick={() => setShow(true)}>عرض ملخص التحضير</button>}
          {phase === 'idle' && <span className="small muted">الإرسال يجهّز الجهاز فقط. تبدأ بعده من هنا بتأكيد صريح، أو من الجهاز نفسه.</span>}
        </>
        : <div className="issue warning"><I.Info size={18} /><span>لا يمكن الإرسال المباشر لهذه الوصفة: {check.blockers.join('؛ ')}. استخدم تطبيق xBloom الرسمي.</span></div>)}
      {msg && <div className={`issue ${msg.ok ? 'okay' : 'warning'}`}><I.Alert size={18} /><span>{msg.text}</span></div>}
    </div>
    {show && phase !== 'idle' && <LiveBrew P={P} title={title} session={getSession()} finished={phase === 'done'} summary={summary} note={note} starting={starting} onStart={() => void startNow()} onStop={() => void stopNow()} onClose={() => setShow(false)} onRate={phase === 'done' ? () => { setShow(false); onRate(); } : undefined} />}
  </>);
}
