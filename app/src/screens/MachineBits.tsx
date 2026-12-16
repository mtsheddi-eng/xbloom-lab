// Small shared pieces of the direct connection: connection row, silent auto-reconnect, and the machine's scale. Nothing here sends a command
// except the connect/open handshake that the vendor app also does.
import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import { getSession, machine, useMachine } from '../machine/store';
import { scaleView } from '../machine/scale';import { classifyState, sendBlock } from '../machine/status';
import { rinseRecipe, sanitizeRinse, type RinseCfg } from '../machine/rinse';
import { useToast } from '../ui/kit';
import { Real, useTick } from './LiveBrew';

/** remembered device → try to reconnect without the picker, once */
export function useAutoConnect() {
  const m = useMachine();
  const tried = useRef(false);
  useEffect(() => { if (tried.current || !m.supported || !m.remembered || m.status !== 'off') return; tried.current = true; void machine.connect(true); }, [m.supported, m.remembered, m.status]);
}

export function ConnRow({ busy }: { busy: boolean }) {
  const m = useMachine();
  useTick(1000, m.status === 'connected');
  const connected = m.status === 'connected';
  const dot = connected ? 'on' : m.status === 'connecting' || m.status === 'lost' ? 'wait' : '';
  const label = connected ? `متصل: ${m.name || 'XBLOOM'}` : m.status === 'connecting' ? 'جارٍ الاتصال…' : m.status === 'lost' ? 'انقطع الاتصال، نعيد المحاولة…' : m.remembered ? `غير متصل (${m.remembered.name})` : 'غير متصل بالجهاز';
  return (<>
    <div className="dx-row"><span className={`dx-dot ${dot}`} /><span className="grow small">{label}</span>
      {!connected && m.remembered && m.status === 'off' && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => machine.forget()}>انسَ الجهاز</button>}
      {!connected && <button className="btn sm" disabled={m.status === 'connecting'} onClick={() => void machine.connect(false)}>{m.remembered ? 'أعد الاتصال' : 'اتصل'}</button>}
      {connected && !busy && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => void machine.disconnect()}>قطع</button>}
    </div>
    {connected && <div className="dx-row small"><span className="muted">حالة الجهاز:</span><b>{classifyState(getSession().lastState).ar}</b></div>}
    {m.error && <div className="small" style={{ color: 'var(--danger)' }}>{m.error}</div>}
  </>);
}

/**
 * The machine's own scale. The number is the machine's reading (tag «فعلي»); «صفّر» only subtracts the current reading inside the app,
 * it does not command the machine (no tare command is documented). `target` (g) turns it into a bean-weighing aid.
 */
export function ScalePanel({ target }: { target?: number }) {
  useTick(400, true);
  const s = getSession();
  const [zero, setZero] = useState(0);
  const v = scaleView(s.coffee, s.coffeeAt, s.nowT(), zero, target ?? null);
  const stale = v.state === 'stale';
  return (
    <div className="dx-scale">
      <div className="dx-row"><span className="grow small">ميزان الجهاز {v.state !== 'none' && !stale && <Real />}</span>
        {v.state !== 'none' && <button className="btn sm" onClick={() => setZero(v.raw ?? 0)}>صفّر</button>}
        {zero !== 0 && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => setZero(0)}>إلغاء التصفير</button>}
      </div>
      {v.state === 'none'
        ? <div className="small muted">لا تصل قراءة وزن من الجهاز الآن. ضع الكوب أو الوعاء على منصة الجهاز وانتظر لحظات.</div>
        : <>
          <div className={`dx-w ${v.status ?? ''} ${stale ? 'stale' : ''}`}><b className="num">{v.net?.toFixed(1)}</b><em> غ</em></div>
          {target != null && target > 0 && v.diff != null && <div className="small">الهدف <b className="num">{target}</b> غ · {v.status === 'ok' ? 'مطابق' : v.status === 'under' ? `ينقص ${Math.abs(v.diff).toFixed(1)} غ` : `زاد ${v.diff.toFixed(1)} غ`}</div>}
          {stale && <div className="small muted">توقفت القراءات ({Math.round((s.nowT() - s.coffeeAt) / 1000)} ث). الرقم أعلاه آخر قراءة.</div>}
          {zero !== 0 && <div className="small muted">التصفير داخل التطبيق فقط (الجهاز لم يُصفَّر).</div>}
        </>}
    </div>
  );
}


const PATTERN_AR = { spiral: 'حلزوني', ring: 'دائري', center: 'مركزي' } as const;
export const rinseLine = (c: RinseCfg) => `${c.ml} مل · ${c.tempC}° · ${PATTERN_AR[c.pattern]} · بلا طحن`;

/**
 * «ترطيب الفلتر»: the service recipe (water only, grinder off) through the normal load path. One explicit confirmation covers load + start.
 * It is never logged as a brew, never touches stock/ratings/learning. When it finishes: reminder to empty the rinse water and add the beans.
 */
export function RinsePanel({ cfg, onFinished, onCancel }: { cfg: RinseCfg; onFinished: () => void; onCancel: () => void }) {
  useTick(400, true);
  const toast = useToast();
  const [ph, setPh] = useState<'ask' | 'sending' | 'running' | 'done' | 'stopped'>('ask');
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
      if (why) { setPh('ask'); machine.setBusyBrew(false); setMsg(why); return; }
      const res = await s.loadRecipe(rinseRecipe(c), { kind: 'rinse' });
      if (!res.armed) {
        setPh('ask'); machine.setBusyBrew(false);
        setMsg(res.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان.' : 'لم يقبل الجهاز وصفة الترطيب. لم نشغّل شيئًا. ' + (classifyState(res.state).hint ?? ''));
        return;
      }
      const r = await s.startBrew();     // the confirmation the person just gave covers this start
      if (r.started || r.reason === 'unconfirmed') setPh('running');
      else { setPh('ask'); machine.setBusyBrew(false); setMsg(r.reason === 'no_water' ? 'الجهاز يقول: لا ماء. عبّئ الخزان.' : r.reason === 'no_beans' ? 'الجهاز طلب بنًا رغم أن الترطيب بلا طحن. لم نشغّل شيئًا.' : 'لم يبدأ الترطيب. لم نشغّل شيئًا.'); }
      if (r.reason === 'unconfirmed') setMsg('أُرسل أمر البدء ولم يؤكد الجهاز بعد. إن لم يبدأ خلال لحظات فلا نعيد الإرسال.');
    } catch (e) { setPh('ask'); machine.setBusyBrew(false); setMsg('انقطع الإرسال: ' + String((e as Error).message ?? e).slice(0, 80)); toast('تعذّر ترطيب الفلتر', 'err'); }
    finally { busy.current = false; }
  };
  const stop = async () => { try { if (!(await s.cancelBrew())) setMsg('لا يوجد ترطيب جارٍ لإيقافه.'); else setMsg('أُرسل أمر الإيقاف. ننتظر الجهاز…'); } catch { setMsg('تعذّر إرسال أمر الإيقاف. أوقفه من الجهاز نفسه.'); } };
  const poured = s.run?.kind === 'rinse' && s.run.brewingT != null ? s.water : null;

  return (
    <div className="dx-scale">
      <b className="small">ترطيب الفلتر</b>
      {ph === 'ask' && <>
        <div className="small">سيصب الجهاز {rinseLine(c)}. تأكد أن الفلتر في القمع والكوب فارغ.</div>
        <div className="small muted">وصفة خدمية: لا تُسجَّل تجربة ولا تؤثر على المخزون أو التقييمات.</div>
        <div className="small">سيصب ماءً ساخنًا فور التأكيد. هذا التأكيد بديل عن التأكيد على الجهاز.</div>
        <button className="btn primary block" onClick={() => void go()}>أؤكد، رطّب الآن</button>
        <button className="link-btn" onClick={onCancel}>تخطَّ الترطيب</button>
      </>}
      {ph === 'sending' && <div className="issue okay"><span className="spinner" /><span>نرسل وصفة الترطيب ونبدأ…</span></div>}
      {ph === 'running' && <>
        <div className="small">{classifyState(s.lastState).ar} {poured != null && <>· مصبوب <b className="num">{poured.toFixed(1)}</b> من {c.ml} مل <Real /></>}</div>
        <button className="link-btn" style={{ alignSelf: 'flex-start' }} onClick={() => void stop()}>إيقاف الترطيب</button>
      </>}
      {ph === 'done' && <>
        <div className="issue okay"><I.Check size={18} /><span>اكتمل الترطيب. فرّغ ماء الترطيب من الكوب وأضف البن، ثم تابع.</span></div>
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
