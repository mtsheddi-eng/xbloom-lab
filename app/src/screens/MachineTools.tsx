// «أدوات الجهاز» (Settings): everything that needs only the Bluetooth link and no recipe — connection, the machine's state in words,
// its scale, and a diagnostic report. Nothing here starts a brew or changes the machine.
import { useState } from 'react';
import * as I from '../ui/icons';
import { Field, copyText, useToast } from '../ui/kit';
import { getSession, useMachine } from '../machine/store';
import { classifyState } from '../machine/status';
import { deviceReport } from '../machine/report';
import { useTick } from './LiveBrew';
import { ConnRow, ScalePanel, useAutoConnect } from './MachineBits';

export function MachineTools() {
  const m = useMachine(); const toast = useToast();
  useAutoConnect(); useTick(500, m.status === 'connected');
  const [target, setTarget] = useState('');
  if (!m.supported) return <p className="muted small" style={{ margin: 0 }}>الاتصال المباشر بالجهاز يعمل داخل متصفح يدعم البلوتوث (Bluefy أو Portal). افتح التطبيق هناك.</p>;
  const s = getSession(), connected = m.status === 'connected';
  const st = classifyState(s.lastState);
  const brewing = !!s.run && !s.run.done;
  const t = Number(target.replace(',', '.'));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <ConnRow busy={brewing} />
      {connected && <>
        <div className="dx-row"><span className="small muted">حالة الجهاز:</span><b className="small">{st.ar}</b></div>
        {st.hint && (st.group === 'unknown' || st.group === 'finished' || st.group === 'blocked') && <div className="issue warning"><I.Info size={18} /><span>{st.hint}</span></div>}
        <ScalePanel target={t > 0 ? t : undefined} />
        <Field label="الوزن المستهدف للبن (غ) — اختياري"><input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="مثلًا 15" /></Field>
        <button className="btn block" onClick={async () => { await copyText(deviceReport(s, { name: m.name, ua: navigator.userAgent })); toast('نُسخ تقرير الجهاز'); }}><I.Copy size={16} />انسخ تقرير الجهاز</button>
      </>}
      <p className="muted small" style={{ margin: 0 }}>ترطيب الفلتر وتسخين القمع غير متاحين من التطبيق بعد: أمرهما غير موثّق عندنا ولن نخمّنه. إن احتجتهما الآن فاستخدم تطبيق xBloom الرسمي (افصل اتصالنا أولًا لأن الجهاز يقبل اتصالًا واحدًا)، ثم أعد تشغيل الجهاز إن بقيت حالته «اكتمل».</p>
    </div>
  );
}
