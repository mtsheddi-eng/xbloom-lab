// «أدوات الجهاز» (Settings): everything that needs only the Bluetooth link and no coffee recipe — connection, state, scale, filter rinse
// (with the person's own rinse settings), system version, and a diagnostic report. Nothing here is a coffee experiment.
import { useState } from 'react';
import * as I from '../ui/icons';
import { Field, Seg, copyText, useToast } from '../ui/kit';
import { useStore } from '../lib/store';
import { getSession, useMachine } from '../machine/store';
import { classifyState } from '../machine/status';
import { deviceReport } from '../machine/report';
import { RINSE_LIMITS, sanitizeRinse, type RinseCfg } from '../machine/rinse';
import { startRinse, useRinse } from '../machine/rinseJob';
import { useTick } from './LiveBrew';
import { awakeReport } from '../lib/awake';
import { ConnRow, DeviceDetails, RinsePanel, ScalePanel, rinseLine } from './MachineBits';

const firmware = (t?: string[]) => t?.find(x => /^V\d/.test(x)) ?? null;

function RinseSettings() {
  const d = useStore(); const toast = useToast();
  const cfg = sanitizeRinse(d.prefs.rinse);
  const [ml, setMl] = useState(String(cfg.ml)), [tc, setTc] = useState(String(cfg.tempC));
  const save = async (p: Partial<RinseCfg>) => { const next = sanitizeRinse({ ...cfg, ...p }); setMl(String(next.ml)); setTc(String(next.tempC)); try { await d.savePrefs({ rinse: next }); } catch { toast('تعذّر حفظ إعدادات الترطيب', 'err'); } };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <small className="muted">لك وحدك.</small>
      <Field label={`الماء (ml) — ${RINSE_LIMITS.mlMin} إلى ${RINSE_LIMITS.mlMax}`}><input inputMode="numeric" value={ml} onChange={e => setMl(e.target.value)} onBlur={() => void save({ ml: Number(ml) })} /></Field>
      <Field label={`الحرارة (°) — ${RINSE_LIMITS.tMin} إلى ${RINSE_LIMITS.tMax}`}><input inputMode="numeric" value={tc} onChange={e => setTc(e.target.value)} onBlur={() => void save({ tempC: Number(tc) })} /></Field>
      <Seg label="نمط الصب" value={cfg.pattern} onChange={v => void save({ pattern: v })} options={[['spiral', 'حلزوني'], ['ring', 'دائري'], ['center', 'مركزي']]} />
      <span className="muted small">الافتراضي مثل وصفتك «ترطيب»: &lrm;54 ml، 90°، بلا طحن، صبة واحدة. نمط الصب افتراضه حلزوني (غيّره إن كان مختلفًا في وصفتك).</span>
    </div>
  );
}

export function MachineTools() {
  const m = useMachine(); const toast = useToast(); const d = useStore();
  useTick(500, m.status === 'connected');
  const [target, setTarget] = useState('');
  const rinsing = useRinse().phase !== 'none';
  if (!m.supported) return <p className="muted small" style={{ margin: 0 }}>هذا المتصفح ما يدعم البلوتوث. في الآيفون افتح التطبيق من Portal أو Bluefy، وفي الأندرويد من كروم.</p>;
  const s = getSession(), connected = m.status === 'connected';
  const st = classifyState(s.lastState);
  const brewing = !!s.run && !s.run.done;
  const t = Number(target.replace(',', '.'));
  const cfg = sanitizeRinse(d.prefs.rinse);
  const fw = firmware(s.info?.text);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <ConnRow busy={brewing} />
      {connected && <>
        {st.hint && (st.group === 'unknown' || st.group === 'finished' || st.group === 'blocked') && <div className="issue warning"><I.Info size={18} /><span>{st.hint}</span></div>}
        <ScalePanel target={t > 0 ? t : undefined} />
        <Field label="الوزن المستهدف للبن (g)"><input inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} placeholder="مثلًا 15" /></Field>
        {rinsing
          ? <RinsePanel onFinished={() => undefined} onCancel={() => undefined} />
          : <button className="btn block" disabled={brewing} onClick={() => void startRinse(cfg)}>رطّب الفلتر الآن <span className="muted small">({rinseLine(cfg)})</span></button>}
      </>}
      <details className="more"><summary><I.Chevron size={18} />إعدادات ترطيب الفلتر</summary><div style={{ marginTop: 8 }}><RinseSettings /></div></details>
      {connected && <details className="more"><summary><I.Chevron size={18} />معلومات الجهاز والتشخيص</summary><div className="stack" style={{ marginTop: 8 }}>
        <div className="dx-row small"><span className="muted">إصدار النظام:</span><b className="num">{fw ?? (s.info ? s.info.text.join(' | ') : '—')}</b></div>
        <DeviceDetails />
        <button className="btn block" onClick={async () => { await copyText(deviceReport(s, { name: m.name, ua: navigator.userAgent, app: awakeReport() })); toast('نُسخ تقرير الجهاز'); }}><I.Copy size={16} />انسخ تقرير الجهاز</button>
      </div></details>}
      <p className="muted small" style={{ margin: 0 }}>الميزان: التصفير هنا داخل التطبيق فقط، ولا يصفّر ميزان الجهاز. لا نعرف أمرًا موثّقًا لتفعيل «وضع الميزان» في الجهاز نفسه.</p>
    </div>
  );
}
