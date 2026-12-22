import { arCount, RECIPES } from '../lib/ar';
import { useState } from 'react';
import { useStore } from '../lib/store';
import { relTime } from '../lib/insights';
import { activeConnection, fieldAr, xb, xbMessage, type XConnection, type XTest } from '../lib/xbloom';
import { Field, Seg, Sheet, useToast , useAsk } from '../ui/kit';
import * as I from '../ui/icons';

/** Settings card: connect / check / test / disconnect the xBloom account. */
export function XbloomCard() {
  const d = useStore();
  const toast = useToast();
  const conn = activeConnection(d, d.uid);
  const household = d.xbloomConnections.find(c => c.scope === 'household');
  const personal = d.xbloomConnections.find(c => c.scope === 'personal' && c.owner_user_id === d.uid);
  const [connectOpen, setConnectOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, askSheet] = useAsk();
  const [check, setCheck] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { toast(xbMessage(e), 'err'); } finally { setBusy(null); await d.reload(['xbloomConnections', 'xbloomMappings', 'xbloomJobs']); }
  };
  const doCheck = () => run('check', async () => {
    const r = await xb<{ connected: boolean; checked?: boolean; recipes?: number; expired?: boolean; reachable?: boolean }>({ action: 'status', check: true });
    if (r.expired) setCheck('انتهت جلسة xBloom — أعد الربط.');
    else if (r.checked) setCheck(`الاتصال يعمل — قرأنا ${arCount(r.recipes ?? 0, RECIPES)} من حسابك (${relTime(new Date().toISOString())}).`);
    else setCheck('تعذر الوصول لخوادم xBloom الآن.');
  });
  const disconnect = async (scope: 'household' | 'personal') => {
    if (!(await ask({ title: 'فصل حساب xBloom؟', text: 'وصفاتكم هنا تبقى كما هي، ووصفاتك في xBloom ما تنحذف.', yes: 'افصله' }))) return;
    run('disc', async () => { await xb({ action: 'disconnect', scope }); toast('تم فصل الحساب'); setCheck(null); });
  };

  const statusTag = (c?: XConnection) => !c ? <span className="tag">غير مربوط</span>
    : c.status === 'connected' ? <span className="tag ok"><I.Check size={13} />متصل</span>
    : c.status === 'expired' ? <span className="tag warn">انتهت الجلسة</span> : <span className="tag">مفصول</span>;

  return (<>{askSheet}
    <div className="row between"><b>حساب xBloom</b>{statusTag(conn)}</div>
    {conn && conn.status !== 'disconnected' ? <>
      <dl className="kv small">
        <dt>الحساب</dt><dd className="ltr" style={{ textAlign: 'right' }}>{conn.account_hint ?? '—'}</dd>
        <dt>النوع</dt><dd>{conn.scope === 'household' ? 'حساب المنزل — مشترك بينكم' : 'حسابك الخاص'}</dd>
        <dt>ربطه</dt><dd>{d.profileOf(conn.connected_by)?.display_name ?? '—'}{conn.connected_at ? ` · ${relTime(conn.connected_at)}` : ''}</dd>
        {conn.last_checked_at && <><dt>آخر فحص</dt><dd>{relTime(conn.last_checked_at)}</dd></>}
      </dl>
      {conn.status === 'expired' && <div className="issue warning"><I.Alert size={18} /><span>انتهت جلسة xBloom. أعد الربط بنفس الحساب — وصفاتكم المرتبطة تبقى.</span></div>}
      {check && <div className={`issue ${/يعمل/.test(check) ? 'okay' : 'warning'}`}>{/يعمل/.test(check) ? <I.Check size={18} /> : <I.Info size={18} />}<span>{check}</span></div>}
      <div className="grid2">
        {conn.status === 'connected'
          ? <button className="btn" disabled={!!busy} onClick={doCheck}>{busy === 'check' ? <span className="spinner" /> : <><I.Undo size={18} />فحص الاتصال</>}</button>
          : <button className="btn primary" onClick={() => setConnectOpen(true)}>إعادة الربط</button>}
        <button className="btn" disabled={!!busy || conn.status !== 'connected'} onClick={() => setTestOpen(true)}><I.Flask size={18} />اختبار كامل</button>
      </div>
      <div className="row between">
        <button className="link-btn" onClick={() => setConnectOpen(true)}>{conn.scope === 'household' ? 'اربط حسابك الخاص' : 'ربط حساب ثاني'}</button>
        {(conn.scope === 'personal' || d.isOwner) && <button className="link-btn" style={{ color: 'var(--danger)' }} disabled={!!busy} onClick={() => disconnect(conn.scope)}>فصل الحساب</button>}
      </div>
    </> : <>
      <p className="muted small" style={{ margin: 0 }}>اربط حساب xBloom عشان ترسل وصفاتكم لتطبيق xBloom الرسمي بكل إعداداتها، وتستورد وصفات من روابطه. ما يحتاج ذكاء اصطناعي.</p>
      <button className="btn primary block" onClick={() => setConnectOpen(true)}><I.Machine size={18} />ربط حساب xBloom</button>
    </>}
    {conn?.scope === 'household' && conn.status === 'connected' && !(personal?.status === 'connected') && d.members.length > 1 && <p className="muted small" style={{ margin: 0 }}>هذا حساب {d.profileOf(conn.connected_by)?.display_name ?? 'المنزل'}، وإرسالك يروح له. تبي وصفاتك تروح لحسابك أنت؟ اضغط «اربط حسابك الخاص» — حسابه يبقى مربوط له.</p>}
    {personal && household && personal.status === 'connected' && <p className="muted small" style={{ margin: 0 }}>ترسل من حسابك الخاص؛ {d.partner?.display_name ?? 'الطرف الآخر'} يرسل من حساب المنزل.</p>}
    <ConnectSheet open={connectOpen} onClose={() => setConnectOpen(false)} />
    {testOpen && <TestSheet conn={conn!} onClose={() => setTestOpen(false)} />}
  </>);
}

function ConnectSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const d = useStore();
  const toast = useToast();
  const canHousehold = d.isOwner || d.members.some(m => m.user_id === d.uid && m.can_manage_integration);
  const hh = d.xbloomConnections.find(c => c.scope === 'household' && c.status !== 'disconnected');
  // an existing household account must never be replaced by accident → default to «حسابي الخاص»
  const [scope, setScope] = useState<'household' | 'personal'>(canHousehold && !hh ? 'household' : 'personal');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && password.length > 0;

  const connect = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await xb<{ recipes: number }>({ action: 'connect', email: email.trim(), password, scope });
      setPassword(''); // never kept in memory longer than needed
      await d.reload(['xbloomConnections', 'xbloomMappings', 'xbloomJobs']);
      toast(`تم الربط والتحقق — قرأنا ${arCount(r.recipes ?? 0, RECIPES)} من حسابك`);
      onClose();
    } catch (e) { setErr(xbMessage(e)); setPassword(''); } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onClose={() => { setPassword(''); onClose(); }} title="ربط حساب xBloom"
      footer={<button className="btn primary block big" disabled={!valid || busy} onClick={connect}>{busy ? <span className="spinner" /> : 'ربط والتحقق'}</button>}>
      <form className="stack" onSubmit={e => { e.preventDefault(); if (valid && !busy) connect(); }}>
        {d.members.length > 1 && <Seg value={scope} onChange={setScope} options={canHousehold ? [['household', 'حساب المنزل (مشترك)'], ['personal', 'حسابي الخاص']] : [['personal', 'حسابي الخاص']]} label="نوع الربط" />}
        <p className="muted small" style={{ margin: 0 }}>
          {scope === 'household' ? (hh ? `تنبيه: هذا يستبدل حساب المنزل الحالي (${hh.account_hint ?? ''}) للطرفين.` : 'حساب واحد للبيت: الوصفات اللي يرسلها أي واحد منكم تروح لنفس حساب xBloom، وكل إرسال ينحفظ باسم صاحبه هنا.') : 'وصفاتك تروح لحسابك أنت في xBloom. حساب المنزل يبقى كما هو للطرف الثاني، والمكتبة تبقى مشتركة.'}
        </p>
        <Field label="بريد حساب xBloom"><input type="email" inputMode="email" autoComplete="username" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="كلمة مرور xBloom"><input type="password" autoComplete="current-password" dir="ltr" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        {err && <div className="issue error"><I.Alert size={18} /><span>{err}</span></div>}
        <div className="banner info small"><I.Info size={18} /><span>كلمة المرور تُرسل لخادم التطبيق مرة واحدة لتسجيل الدخول في xBloom، وما تنحفظ أبدًا. نحفظ فقط جلسة مشفرة نقدر نلغيها بفصل الحساب. الربط غير رسمي وما يشغّل الجهاز.</span></div>
      </form>
    </Sheet>
  );
}

function TestSheet({ conn, onClose }: { conn: XConnection; onClose: () => void }) {
  const d = useStore();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [ask, askSheet] = useAsk();
  const [report, setReport] = useState<XTest | null>(conn.last_test);
  const start = async () => {
    setBusy(true);
    try { setReport(await xb<XTest>({ action: 'test' })); } catch (e) { toast(xbMessage(e), 'err'); }
    finally { setBusy(false); d.reload(['xbloomConnections']); }
  };
  const del = async () => {
    if (!(await ask({ title: 'حذف وصفة الاختبار؟', text: 'تنحذف من حسابك في xBloom.', yes: 'احذفها' }))) return;
    setBusy(true);
    try { await xb({ action: 'delete_test' }); toast('حُذفت وصفة الاختبار من xBloom'); setReport(r => r ? { ...r, deleted: true } : r); }
    catch (e) { toast(xbMessage(e), 'err'); } finally { setBusy(false); d.reload(['xbloomConnections']); }
  };
  const s = report?.steps;
  const step = (ok: boolean | undefined, label: string, extra?: string) =>
    <div className="row" style={{ alignItems: 'flex-start' }}><span style={{ color: ok ? 'var(--ok)' : ok === false ? 'var(--danger)' : 'var(--text-2)' }}>{ok ? <I.Check size={20} /> : ok === false ? <I.Close size={20} /> : <I.Clock size={20} />}</span><span className="grow">{label}{extra && <span className="small muted" style={{ display: 'block' }}>{extra}</span>}</span></div>;

  return (
    <Sheet open onClose={onClose} title="اختبار الربط"
      footer={<button className="btn primary block big" disabled={busy} onClick={start}>{busy ? <span className="spinner" /> : report ? 'إعادة الاختبار' : 'ابدأ الاختبار'}</button>}>
      <div className="stack">
        <p className="muted small" style={{ margin: 0 }}>ننشئ وصفة اختبار باسم «xBloom Lab اختبار» (&lrm;18 g / 288 ml، 4 صبات) في حسابك، نقرأها من xBloom ونقارن كل قيمة، ونتأكد إن رابطها يفتح الوصفة. ما يشتغل الجهاز.</p>
        {report && <>
          <div className={`issue ${report.ok ? 'okay' : 'warning'}`}>{report.ok ? <I.Check size={18} /> : <I.Alert size={18} />}<span>{report.ok ? 'نجح الاختبار: الإرسال والقراءة والرابط كلها مطابقة.' : 'الاختبار ما اكتمل بالكامل — التفاصيل تحت.'} <span className="muted">({relTime(report.at)})</span></span></div>
          {step(s?.list?.ok, 'قراءة وصفاتك', s?.list ? arCount(s.list.count, RECIPES) : undefined)}
          {step(s?.create?.ok, 'إنشاء وصفة الاختبار', s?.create?.reason)}
          {step(s?.readback?.allMatch, 'مطابقة كل الإعدادات بعد الإرسال', s?.readback ? `${s.readback.rows.filter(r => r.ok).length} من ${s.readback.rows.length} حقل مطابق` : undefined)}
          {step(s?.share?.ok, 'رابط الوصفة يعمل', s?.share ? (s.share.official ? 'رابط مشاركة رسمي من xBloom' : 'رابط مشاركة مبني من رقم الوصفة') : undefined)}
          {s?.readback?.rows && s.readback.rows.length > 0 && <details className="more"><summary><I.Chevron size={18} />جدول التوافق</summary>
            <div className="table-wrap fade-x"><table className="pours"><thead><tr><th>الحقل</th><th>أرسلنا</th><th>في xBloom</th><th></th></tr></thead>
              <tbody>{s.readback.rows.map(r => <tr key={r.field}><td style={{ textAlign: 'right' }}>{fieldAr(r.field)}</td><td className="num">{String(r.sent)}</td><td className="num">{String(r.stored ?? '—')}</td><td style={{ color: r.ok ? 'var(--ok)' : 'var(--danger)' }}>{r.ok ? <I.Check size={16} /> : <I.Close size={16} />}</td></tr>)}</tbody></table></div>
          </details>}
          {s?.share?.url && <a className="btn block" href={s.share.url} target="_blank" rel="noopener noreferrer"><I.LinkI size={18} />افتح وصفة الاختبار في xBloom</a>}
          <p className="muted small" style={{ margin: 0 }}>تأكد بنفسك إنها ظهرت في «وصفاتي» داخل تطبيق xBloom على جوالك.</p>
          {report.tableId && !report.deleted && <button className="link-btn" style={{ color: 'var(--danger)' }} disabled={busy} onClick={del}><I.Trash size={16} />حذف وصفة الاختبار من xBloom</button>}
          {report.deleted && <span className="small muted">حُذفت وصفة الاختبار.</span>}
        </>}
        {askSheet}
      </div>
    </Sheet>
  );
}
