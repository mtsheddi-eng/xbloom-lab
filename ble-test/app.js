import { Session } from './session.js';
import { WebBluetoothTransport } from './transport-web.js';
import { EXAMPLE, validate, toProtocol } from './recipe.js';
import { ratioByte } from './protocol.js';
import { STATE_AR } from './telemetry.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fmt = (v, u) => (v == null ? '—' : `${v} ${u}`);
$('recipe').value = JSON.stringify(EXAMPLE, null, 1);

if (!WebBluetoothTransport.supported()) $('support').innerHTML = '<div class="banner err">هذا المتصفح لا يدعم Web Bluetooth. افتح الصفحة في Bluefy (آيفون) أو Chrome (أندرويد/كمبيوتر).</div>';

const transport = new WebBluetoothTransport();
const S = new Session(transport);
let dirty = true;
S.subscribe(ev => { dirty = true; if (ev.kind === 'disconnected') setConn(false); if (ev.kind === 'complete') showDone(ev.run); });

function setConn(on) {
  $('conn').textContent = on ? `متصل: ${transport.name || 'XBLOOM'}` : 'غير متصل';
  $('bConn').disabled = on; $('bInfo').disabled = !on; $('bDisc').disabled = !on; $('bLoad').disabled = !on;
}
$('bConn').onclick = async () => {
  try { $('conn').textContent = 'جارٍ الاتصال…'; await transport.connect(); setConn(true); await S.open(); }
  catch (e) { setConn(false); $('conn').innerHTML = `<span style="color:var(--bad)">تعذر الاتصال: ${esc(e.message || e)}</span>`; }
};
$('bInfo').onclick = () => S.requestInfo().catch(e => ($('conn').textContent = String(e)));
$('bDisc').onclick = async () => { await transport.disconnect(); setConn(false); };

function parseRecipe() {
  try { return { r: JSON.parse($('recipe').value) }; } catch (e) { return { err: 'JSON غير صالح: ' + e.message }; }
}
function renderRecipeSummary() {
  const { r, err } = parseRecipe();
  if (err) { $('rsum').innerHTML = `<span style="color:var(--bad)">${esc(err)}</span>`; return false; }
  const errs = validate(r);
  const total = (r.pours ?? []).reduce((a, p) => a + (p.ml | 0), 0);
  let line = `مجموع الماء ${total} مل · نسبة 1:${(total / (r.dose_g || 1)).toFixed(2)}`;
  if (!errs.length) line += ` · بايت النسبة 0x${ratioByte(toProtocol(r)).toString(16)}`;
  $('rsum').innerHTML = esc(line) + (errs.length ? `<div style="color:var(--bad)">${errs.map(esc).join('<br>')}</div>` : '');
  return !errs.length;
}
$('recipe').oninput = () => { renderRecipeSummary(); armLoad(false); };
$('bEx').onclick = () => { $('recipe').value = JSON.stringify(EXAMPLE, null, 1); renderRecipeSummary(); armLoad(false); };
renderRecipeSummary();

let armed2 = false, armTimer = 0;
function armLoad(on) { armed2 = on; clearTimeout(armTimer); $('bLoad').textContent = on ? 'تأكيد: تحميل فقط، لا يبدأ التحضير' : 'حمّل الوصفة على الجهاز'; if (on) armTimer = setTimeout(() => armLoad(false), 6000); }
$('bLoad').onclick = async () => {
  if (!renderRecipeSummary()) return;
  if (!armed2) return armLoad(true);
  armLoad(false); $('bLoad').disabled = true; $('lres').innerHTML = '<div class="banner warn" id="lstep">جارٍ الإرسال…</div>';
  try {
    const res = await S.loadRecipe(parseRecipe().r, { log: s => { const el = $('lstep'); if (el) el.textContent = 'يرسل: ' + s; } });
    const acks = res.acks.map(a => '0x' + a.toString(16)).join(' ') || 'لا شيء';
    $('lres').innerHTML = res.armed
      ? `<div class="banner good"><b>الجهاز قبل الوصفة</b> (أرسل حالة «مُهيَّأ» بعد الصبات).<br>إشعارات الاستلام: ${esc(acks)}<br>لم يبدأ التحضير. أضف البن وأكّد وابدأ من الجهاز.</div>`
      : `<div class="banner err"><b>لم يتأكد القبول</b> (${esc(res.reason)}). آخر حالة: ${esc(S.lastState == null ? 'لا شيء' : '0x' + S.lastState.toString(16))}<br>إشعارات الاستلام: ${esc(acks)}</div>`;
  } catch (e) { $('lres').innerHTML = `<div class="banner err">${esc(e.message || e)}</div>`; }
  $('bLoad').disabled = !transport.connected;
};

function showDone(run) {
  const dur = run.brewingT != null ? Math.round((run.readyT - run.brewingT) / 1000) : null;
  $('done').innerHTML = `<div class="banner good"><b>اكتمل التحضير</b> (إشارة «جاهز» من الجهاز)<br>المدة من بدء الصب: ${dur ?? '—'} ث · أعلى وزن ماء مقروء: ${run.maxWater} غ · أعلى وزن قهوة: ${run.maxCoffee} غ</div>`;
}

// ---- rendering (throttled) ----
function draw() {
  const c = $('cv'), g = c.getContext('2d'), W = c.width, H = c.height, pad = { l: 46, r: 12, t: 12, b: 26 };
  g.clearRect(0, 0, W, H);
  const from = S.run ? S.run.startT : Math.max(0, (S.weights.at(-1)?.t ?? 0) - 180000);
  const pts = S.weights.filter(p => p.t >= from);
  const to = Math.max(30000, (pts.at(-1)?.t ?? from) - from);
  const maxY = Math.max(50, ...pts.map(p => Math.max(p.water ?? 0, p.coffee ?? 0)));
  const X = t => pad.l + (t - from) / to * (W - pad.l - pad.r), Y = v => H - pad.b - v / maxY * (H - pad.t - pad.b);
  g.direction = 'ltr'; g.textAlign = 'left'; g.strokeStyle = '#e6dfd3'; g.fillStyle = '#7a6f63'; g.font = '20px sans-serif'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const v = maxY * i / 4, y = Y(v); g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke(); g.fillText(Math.round(v), 4, y + 6); }
  for (const s of S.states) if (s.t >= from) { g.strokeStyle = '#b9ad9b'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(X(s.t), pad.t); g.lineTo(X(s.t), H - pad.b); g.stroke(); g.setLineDash([]); }
  const line = (key, col) => { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); let st = false; for (const p of pts) if (p[key] != null) { const x = X(p.t), y = Y(p[key]); if (st) g.lineTo(x, y); else { g.moveTo(x, y); st = true; } } g.stroke(); };
  line('water', '#2f6fa8'); line('coffee', '#7a4a21');
  g.fillStyle = '#7a6f63'; g.fillText(`${Math.round(to / 1000)} ث`, W - 70, H - 4);
}
function render() {
  $('vState').textContent = S.lastState == null ? '—' : `${STATE_AR[S.states.at(-1)?.name] ?? ''} (0x${S.lastState.toString(16)})`;
  $('vWater').textContent = fmt(S.water, 'غ'); $('vCoffee').textContent = fmt(S.coffee, 'غ');
  $('vInfo').textContent = S.info?.text?.find(s => /V\d/i.test(s)) ?? (S.info ? 'وصل إطار معلومات' : '—');
  $('infoRaw').innerHTML = S.info ? `نصوص من إطار المعلومات: ${esc(S.info.text.join(' | ') || '—')}<pre>${esc(S.info.hex)}</pre>` : '';
  $('stages').innerHTML = S.states.length ? S.states.slice(-40).map(s => `<li>${esc(STATE_AR[s.name] ?? s.name)} <small>(0x${s.state.toString(16)}) — ${(s.t / 1000).toFixed(1)} ث</small></li>`).join('') : '<li class="mute">لا شيء بعد</li>';
  $('frames').innerHTML = '<tr><th>النوع</th><th>العدد</th><th>CRC خاطئ</th><th>آخر عيّنة</th></tr>' + Object.entries(S.counts).map(([t, c]) => `<tr><td>0x${(+t).toString(16)}</td><td>${c.n}</td><td>${c.crcBad}</td><td class="h">${c.lastHex}</td></tr>`).join('');
  draw();
}
setInterval(() => { if (dirty) { dirty = false; render(); } }, 250);

// ---- export ----
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
const bundle = () => ({ exportedAt: new Date().toISOString(), device: transport.name, info: S.info, run: S.run, states: S.states, counts: S.counts, weights: S.weights, frames: S.frames, note: 'weights/frames are raw device data; no estimates' });
const csv = () => 't_s,water_g,coffee_g\n' + S.weights.map(w => `${(w.t / 1000).toFixed(2)},${w.water ?? ''},${w.coffee ?? ''}`).join('\n');
async function copy(text, label) {
  try { await navigator.clipboard.writeText(text); $('exmsg').textContent = `نُسخ ${label} (${text.length} حرفًا)`; }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); try { document.execCommand('copy'); $('exmsg').textContent = `نُسخ ${label}`; } catch { $('exmsg').textContent = 'تعذر النسخ'; } ta.remove(); }
}
$('bCopy').onclick = () => copy(JSON.stringify(bundle()), 'البيانات');
$('bCsv').onclick = () => copy(csv(), 'الأوزان');
$('bDl').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(bundle())], { type: 'application/json' })); a.download = `xbloom-${stamp()}.json`; document.body.append(a); a.click(); a.remove(); };
