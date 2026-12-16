// Small shared pieces of the direct connection: connection row, silent auto-reconnect, and the machine's scale. Nothing here sends a command
// except the connect/open handshake that the vendor app also does.
import { useEffect, useRef, useState } from 'react';
import { getSession, machine, useMachine } from '../machine/store';
import { scaleView } from '../machine/scale';
import { Real, useTick } from './LiveBrew';

/** remembered device → try to reconnect without the picker, once */
export function useAutoConnect() {
  const m = useMachine();
  const tried = useRef(false);
  useEffect(() => { if (tried.current || !m.supported || !m.remembered || m.status !== 'off') return; tried.current = true; void machine.connect(true); }, [m.supported, m.remembered, m.status]);
}

export function ConnRow({ busy }: { busy: boolean }) {
  const m = useMachine();
  const connected = m.status === 'connected';
  const dot = connected ? 'on' : m.status === 'connecting' || m.status === 'lost' ? 'wait' : '';
  const label = connected ? `متصل: ${m.name || 'XBLOOM'}` : m.status === 'connecting' ? 'جارٍ الاتصال…' : m.status === 'lost' ? 'انقطع الاتصال، نعيد المحاولة…' : m.remembered ? `غير متصل (${m.remembered.name})` : 'غير متصل بالجهاز';
  return (<>
    <div className="dx-row"><span className={`dx-dot ${dot}`} /><span className="grow small">{label}</span>
      {!connected && m.remembered && m.status === 'off' && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => machine.forget()}>انسَ الجهاز</button>}
      {!connected && <button className="btn sm" disabled={m.status === 'connecting'} onClick={() => void machine.connect(false)}>{m.remembered ? 'أعد الاتصال' : 'اتصل'}</button>}
      {connected && !busy && <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => void machine.disconnect()}>قطع</button>}
    </div>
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
