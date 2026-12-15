// «التحضير المباشر»: connect to the machine over Bluetooth, load the chosen recipe, follow the brew live, and log it ONCE when the
// machine itself says it is ready. The official-app path in BrewSheet stays untouched and keeps working.
import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import { useToast } from '../ui/kit';
import type { RecipeParams } from '../domain/recipe';
import { toMachine } from '../machine/map';
import { getSession, machine, useMachine } from '../machine/store';
import { STATE_AR } from '../machine/telemetry';
import { LiveBrew, useTick } from './LiveBrew';

type Phase = 'idle' | 'sending' | 'armed' | 'live' | 'done';
export type ConfirmResult = { status: 'confirmed' | 'already_confirmed' | 'insufficient' | 'error'; deducted?: number };

export function DirectBrew({ P, title, invalid, log, confirm, onRate }: {
  P: RecipeParams; title: string; invalid: boolean;
  log: () => Promise<boolean>;                 // inserts the brew (idempotent: one id per sheet)
  confirm: () => Promise<ConfirmResult>;       // confirm_brew (idempotent)
  onRate: () => void;
}) {
  const m = useMachine();
  const toast = useToast();
  const [phase, setPhase] = useState<Phase>('idle');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [step, setStep] = useState('');
  const [show, setShow] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const logged = useRef(false), confirmed = useRef(false), started = useRef(false);
  const check = toMachine(P);
  useTick(500, m.status === 'connected' && phase === 'idle');

  // remembered device → try to reconnect without the picker, once
  const tried = useRef(false);
  useEffect(() => { if (tried.current || !m.supported || !m.remembered || m.status !== 'off') return; tried.current = true; void machine.connect(true); }, [m.supported, m.remembered, m.status]);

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
      if (st !== 0x01 && st !== 0x1f) {
        setPhase('idle'); machine.setBusyBrew(false);
        setMsg({ ok: false, text: st == null ? 'لا نعرف حالة الجهاز بعد. انتظر لحظات وحاول.' : `الجهاز ليس جاهزًا الآن (${STATE_AR[s.states[s.states.length - 1]?.name ?? ''] ?? '0x' + st.toString(16)}). ارفع الكوب أو انتظر ثم حاول.` });
        return;
      }
      const res = await s.loadRecipe(check.recipe, { log: setStep });
      if (res.armed) { setPhase('armed'); setShow(true); setMsg(null); }
      else {
        setPhase('idle'); machine.setBusyBrew(false);
        setMsg({ ok: false, text: res.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان وأعد المحاولة.' : res.reason === 'no_beans' ? 'الجهاز يطلب البن.' : 'ما أكّد الجهاز استلام الوصفة. حضّرها من تطبيق xBloom الرسمي.' });
      }
    } catch (e) { setPhase('idle'); machine.setBusyBrew(false); setMsg({ ok: false, text: 'انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 100) }); toast('تعذّر الإرسال للجهاز', 'err'); }
    finally { started.current = false; }
  };

  if (!m.supported) return <div className="dx"><div className="dx-row small muted"><I.Machine size={16} /><span>الاتصال المباشر بالجهاز يعمل داخل Bluefy فقط. الخيار الآخر أدناه يعمل دائمًا.</span></div></div>;

  const connected = m.status === 'connected';
  const dot = connected ? 'on' : m.status === 'connecting' || m.status === 'lost' ? 'wait' : '';
  const label = connected ? `متصل: ${m.name || 'XBLOOM'}` : m.status === 'connecting' ? 'جارٍ الاتصال…' : m.status === 'lost' ? 'انقطع الاتصال، نعيد المحاولة…' : m.remembered ? `غير متصل (${m.remembered.name})` : 'غير متصل بالجهاز';
  const busy = phase !== 'idle';
  return (<>
    <div className="dx">
      <div className="dx-row"><span className={`dx-dot ${dot}`} /><span className="grow small">{label}</span>
        {!connected && m.remembered && m.status === 'off' && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => machine.forget()}>انسَ الجهاز</button>}
        {!connected && <button className="btn sm" disabled={m.status === 'connecting'} onClick={() => void machine.connect(false)}>{m.remembered ? 'أعد الاتصال' : 'اتصل'}</button>}
        {connected && !busy && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => void machine.disconnect()}>قطع</button>}
      </div>
      {m.error && <div className="small" style={{ color: 'var(--danger)' }}>{m.error}</div>}
      {connected && (check.ok
        ? <>
          {check.notes.map(n => <div key={n} className="small muted">{n}</div>)}
          {phase === 'idle' && <button className="btn primary block" disabled={invalid} onClick={() => void send()}><I.Machine size={18} />أرسل الوصفة إلى الجهاز</button>}
          {phase === 'sending' && <div className="issue okay"><span className="spinner" /><span>نرسل إلى الجهاز{step ? ` (${step})` : ''}…</span></div>}
          {(phase === 'armed' || phase === 'live') && <button className="btn block" onClick={() => setShow(true)}>افتح شاشة التحضير</button>}
          {phase === 'done' && <button className="btn block" onClick={() => setShow(true)}>عرض ملخص التحضير</button>}
          <span className="small muted">الإرسال يجهّز الجهاز فقط. أنت تضيف البن وتبدأ التحضير من الجهاز نفسه.</span>
        </>
        : <div className="issue warning"><I.Info size={18} /><span>لا يمكن الإرسال المباشر لهذه الوصفة: {check.blockers.join('؛ ')}. استخدم تطبيق xBloom الرسمي.</span></div>)}
      {msg && <div className={`issue ${msg.ok ? 'okay' : 'warning'}`}><I.Alert size={18} /><span>{msg.text}</span></div>}
    </div>
    {show && phase !== 'idle' && <LiveBrew P={P} title={title} session={getSession()} finished={phase === 'done'} summary={summary} onClose={() => setShow(false)} onRate={phase === 'done' ? () => { setShow(false); onRate(); } : undefined} />}
  </>);
}
