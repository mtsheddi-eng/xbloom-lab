// «تقرير الجهاز»: a plain-text record of what the machine REALLY sent (states with their raw frames, frame types, firmware), for diagnosing
// states we do not know yet (CHECK, filter rinse). Read-only; nothing is estimated.
import type { Session } from './session';
import { classifyState } from './status';

const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${(ms / 1000 % 60).toFixed(1).padStart(4, '0')}`;
const hx = (n: number) => '0x' + n.toString(16).padStart(2, '0');

export function deviceReport(s: Session, extra: { name?: string; ua?: string; app?: string } = {}): string {
  const L: string[] = ['xBloom Lab — تقرير الجهاز', `الجهاز: ${extra.name || '—'}`, `المتصفح: ${extra.ua ?? '—'}`];
  if (extra.app) L.push(extra.app);
  if (s.info) L.push(`معلومات الجهاز: ${s.info.text.join(' | ') || '—'}`);
  const cur = classifyState(s.lastState);
  L.push(`الحالة الآن: ${cur.ar}`, '', 'تسلسل الحالات (الأحدث آخرًا، حتى 60):');
  for (const st of s.states.slice(-60)) L.push(`${mmss(st.t)}  ${hx(st.state)}  ${st.name}  ${st.hex}`);
  if (!s.states.length) L.push('(لا حالات بعد)');
  L.push('', 'أنواع الإطارات المستلمة (النوع: العدد، أخطاء CRC، آخر إطار):');
  for (const [type, c] of Object.entries(s.counts).sort((a, b) => Number(a[0]) - Number(b[0]))) L.push(`${hx(Number(type))}: ${c.n}, crc=${c.crcBad}, ${c.lastHex}`);
  const w = s.weights.filter(x => x.coffee != null);
  if (w.length) { const v = w.map(x => x.coffee!); L.push('', `وزن الكوب: ${w.length} قراءة، من ${Math.min(...v)} إلى \u200E${Math.max(...v)} g، آخر قراءة \u200E${v[v.length - 1]} g`); }
  else L.push('', 'وزن الكوب: لم تصل أي قراءة');
  return L.join('\n');
}
