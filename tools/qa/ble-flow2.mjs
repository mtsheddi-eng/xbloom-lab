// Visual smoke test of the built app with mocked Supabase responses (no real data, no network).
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2];
const OUT = process.argv[3];
const WIDTH = Number(process.argv[4] ?? 390);
const EMPTY = process.argv[5] === 'empty';
const REF = 'ltkbpczphmsshwdpavqw';
const A = '00000000-0000-0000-0000-0000000000a1', B = '00000000-0000-0000-0000-0000000000b2', H = '11111111-1111-1111-1111-111111111111';
const now = new Date().toISOString(), ago = d => new Date(Date.now() - d * 86400000).toISOString();
const P = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 62, grindRpm: 80,
  pours: [[54, 93, 40], [81, 92, 15], [81, 91, 15], [72, 89, 0]].map(([v, t, s]) => ({ volumeMl: v, temperatureC: t, flowMlS: 3, pattern: 'spiral', pauseAfterS: s })) };
const T = {
  households: { id: H, name: 'بيتنا', created_by: A, max_members: 2 },
  household_members: [{ household_id: H, user_id: A, role: 'owner', can_manage_integration: true }, { household_id: H, user_id: B, role: 'member', can_manage_integration: false }],
  profiles: [{ id: A, display_name: 'أبو فهد', avatar: '☕' }, { id: B, display_name: 'نورة', avatar: '🌸' }],
  equipment_profiles: [{ id: 'e1', household_id: H, name: 'الأدوات المنزلية', device: 'xbloom_studio', dripper: 'omni_dripper_2', filter: null, water: null, server: null, mug: null, is_default: true, revision: 1 }],
  coffees: [
    { id: 'c1', household_id: H, name: 'شلشلي ضحى', roaster: 'محمصة تجريبية', country: 'إثيوبيا', region: 'غوجي', farm: null, variety: 'هيرلوم', process: 'مغسولة', roast_level: 'فاتح', altitude: '2100', flavor_notes: ['ياسمين', 'خوخ'], field_sources: { country: 'user' }, source_url: null, photo_paths: [], archived_at: null, revision: 1, created_by: A, updated_by: null, created_at: ago(5), updated_at: ago(1) },
    { id: 'c3', household_id: H, name: 'Tarrazú Honey', roaster: 'Long Roaster Name Coffee Co.', country: 'Costa Rica', region: null, farm: null, variety: null, process: 'Honey', roast_level: null, altitude: null, flavor_notes: [], field_sources: {}, source_url: null, photo_paths: [], archived_at: null, revision: 1, created_by: A, updated_by: null, created_at: ago(3), updated_at: ago(3) },
    { id: 'c4', household_id: H, name: 'شلشلي (Chelchele) طبيعية', roaster: 'ضحى', country: null, region: null, farm: null, variety: null, process: null, roast_level: null, altitude: null, flavor_notes: [], field_sources: {}, source_url: null, photo_paths: [], archived_at: null, revision: 1, created_by: A, updated_by: null, created_at: ago(2), updated_at: ago(2) },
    { id: 'c2', household_id: H, name: 'كولومبيا هويلا', roaster: 'محمصة ثانية', country: 'كولومبيا', region: null, farm: null, variety: null, process: 'طبيعية', roast_level: null, altitude: null, flavor_notes: [], field_sources: {}, source_url: null, photo_paths: [], archived_at: null, revision: 1, created_by: B, updated_by: null, created_at: ago(9), updated_at: ago(9) },
  ],
  _extra: null,
  coffee_lots: [
    { id: 'l1', household_id: H, coffee_id: 'c1', roast_date: ago(12).slice(0, 10), bag_weight_g: 250, remaining_g: 196, archived_at: null, created_by: A, created_at: ago(5), updated_at: ago(1), updated_by: A },
    { id: 'l2', household_id: H, coffee_id: 'c2', roast_date: null, bag_weight_g: null, remaining_g: null, archived_at: null, created_by: B, created_at: ago(9), updated_at: ago(9), updated_by: null },
  ],
  recipes: [
    { id: 'r1', household_id: H, title: 'شلشلي — متوازنة', coffee_id: 'c1', kind: 'structured', source_type: 'paste_json', source_url: null, source_url_norm: null, source_label: null, mode: 'hot', tags: ['فاكهية', 'صباحية'], notes: null, parent_recipe_id: null, current_version_id: 'v2', archived_at: null, revision: 2, created_by: A, updated_by: A, created_at: ago(4), updated_at: ago(1) },
    { id: 'r3', household_id: H, title: 'كولومبيا مثلجة', coffee_id: 'c2', kind: 'structured', source_type: 'xbloom_share', source_url: null, source_url_norm: null, source_label: null, mode: 'iced', tags: [], notes: null, parent_recipe_id: null, current_version_id: 'v3', archived_at: null, revision: 1, created_by: B, updated_by: B, created_at: ago(2), updated_at: ago(2) },
    { id: 'r2', household_id: H, title: 'وصفة من Collective', coffee_id: null, kind: 'link_only', source_type: 'link', source_url: 'https://share-h5.xbloom.com/?id=MTIz', source_url_norm: 'share-h5.xbloom.com?id=MTIz', source_label: 'xBloom', mode: null, tags: [], notes: null, parent_recipe_id: null, current_version_id: null, archived_at: null, revision: 1, created_by: B, updated_by: null, created_at: ago(2), updated_at: ago(2) },
  ],
  recipe_versions: [
    { id: 'v1', recipe_id: 'r1', household_id: H, version_no: 1, params: { ...P, grindSize: 64 }, fingerprint: 'x', goal: null, explanation: null, change_summary: null, equipment_snapshot: null, created_by: A, created_at: ago(4) },
    { id: 'v2', recipe_id: 'r1', household_id: H, version_no: 2, params: P, fingerprint: 'y', goal: null, explanation: null, change_summary: 'الطحنة 64 ← 62', equipment_snapshot: null, created_by: A, created_at: ago(1) },
    { id: 'v3', recipe_id: 'r3', household_id: H, version_no: 1, params: { ...P, mode: 'iced', doseG: 20, brewWaterMl: 180, iceG: 120, grindSize: 56, pours: [{ volumeMl: 50, temperatureC: 93, flowMlS: 3, pattern: 'spiral', pauseAfterS: 35 }, { volumeMl: 130, temperatureC: 93, flowMlS: 3.5, pattern: 'circular', pauseAfterS: 0 }] }, fingerprint: 'z', goal: null, explanation: null, change_summary: null, equipment_snapshot: null, created_by: B, created_at: ago(2) },
  ],
  favorites: [{ user_id: A, recipe_id: 'r1', household_id: H }],
  brew_sessions: [
    { id: 'b1', household_id: H, recipe_id: 'r1', recipe_version_id: 'v2', lot_id: 'l1', dose_g: 18, status: 'brewed', confirmed_at: ago(1), confirmed_by: A, created_by: A, created_at: ago(1) },
    { id: 'b3', household_id: H, recipe_id: 'r1', recipe_version_id: 'v2', lot_id: 'l1', dose_g: 18, status: 'brewed', confirmed_at: ago(0.1), confirmed_by: B, created_by: B, created_at: ago(0.1) },
    { id: 'b4', household_id: H, recipe_id: 'r1', recipe_version_id: 'v2', lot_id: 'l1', dose_g: 18, status: 'brewed', confirmed_at: ago(3), confirmed_by: A, created_by: A, created_at: ago(3), equipment_snapshot: { brewed: { mode: 'hot', doseG: 18, derived: false, params: P } } },
    { id: 'b2', household_id: H, recipe_id: 'r1', recipe_version_id: 'v2', lot_id: 'l1', dose_g: 18, status: 'pending', confirmed_at: null, confirmed_by: null, created_by: B, created_at: now },
  ],
  tastings: [
    { id: 't1', household_id: H, brew_session_id: 'b1', user_id: A, verdict: 'great', descriptors: ['حلوة', 'واضحة'], stars: 5, note: null, created_at: ago(1), updated_at: ago(1) },
    { id: 't2', household_id: H, brew_session_id: 'b1', user_id: B, verdict: 'needs_work', descriptors: ['حامضة بزيادة'], stars: 3, note: 'أبيها أحلى', created_at: ago(0.9), updated_at: ago(0.9) },
  ],
  user_settings: { prefs: { doseG: 18, brewWaterMl: 288, ratio: 16, mode: 'hot', mugMl: 380, lastBrew: { c2: { base: { kind: 'ref' }, mode: 'iced', doseG: 20, cupMl: null, iceShare: 0.3, strength: 1, goal: 'فاكهية', resultId: 'none', at: '2026-12-01' } } } },
};

const MANY = process.argv[5] === 'many';
if (MANY) {
  const base = T.coffees;
  T.coffees = Array.from({ length: 36 }, (_, i) => ({ ...base[i % base.length], id: `cm${i}`, name: i % 3 === 0 ? `محصول طويل الاسم جدًا رقم ${i} (Very Long Lot Name Natural Anaerobic)` : `${base[i % base.length].name} ${i}`, created_at: ago(i), updated_at: ago(i) }));
  const r0 = T.recipes[0];
  T.recipes = Array.from({ length: 80 }, (_, i) => ({ ...r0, id: `rm${i}`, title: i % 4 === 0 ? `وصفة بعنوان طويل جدًا للتجربة رقم ${i} — متوازنة وحلوة` : `وصفة ${i}`, coffee_id: `cm${i % 36}`, current_version_id: 'v2', tags: i % 5 ? ['فاكهية'] : [], created_at: ago(i / 3), updated_at: ago(i / 3) }));
  T.recipe_versions = T.recipe_versions.map(v => ({ ...v }));
}
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': mime[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(4173 + WIDTH % 100 + (EMPTY ? 7 : 0));
const PORT = 4173 + WIDTH % 100 + (EMPTY ? 7 : 0);

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, deviceScaleFactor: 2, locale: 'ar', serviceWorkers: 'block', reducedMotion: process.env.MOTION ? 'no-preference' : 'reduce' });
if (!process.env.MOTION) await ctx.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}'; document.head.appendChild(st); }); });;
const errors = [];
const exp = Math.floor(Date.now() / 1000) + 3600;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: A, exp, role: 'authenticated', aud: 'authenticated', email: 'a@test.local' })}.sig`;
await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify({ access_token: jwt, refresh_token: 'r', expires_at: exp, expires_in: 3600, token_type: 'bearer', user: { id: A, email: 'a@test.local', aud: 'authenticated', role: 'authenticated' } })]);
await ctx.route(/supabase\.co/, async route => {
  const url = new URL(route.request().url());
  const m = url.pathname.match(/\/rest\/v1\/(\w+)/);
  if (url.pathname.endsWith('/functions/v1/lab') && !EMPTY) {
    const body = JSON.parse(route.request().postData() || '{}');
    if (body.action === 'status') return route.fulfill({ json: { ok: true, enabled: true } });
    if (body.action === 'read_bag') return route.fulfill({ json: { ok: true, fields: { name: 'غوجي أوراكا', roaster: 'محمصة الاختبار', country: 'إثيوبيا', process: 'طبيعية', flavor_notes: ['توت', 'ياسمين'] } } });
    if (body.action === 'refine') return route.fulfill({ json: { ok: true, tweak: { grind: -2, temp: 1, ratio: 0, bloomPause: 0 }, reason: 'طحن أنعم قليلًا وحرارة أعلى لإبراز الحلاوة' } });
  }
  if (url.pathname.includes('/auth/v1/user')) return route.fulfill({ json: { id: A, email: 'a@test.local', aud: 'authenticated', role: 'authenticated' } });
  if (m) {
    let t = T[m[1]];
    if (EMPTY && !['households','household_members','profiles','equipment_profiles','user_settings'].includes(m[1])) t = [];
    const single = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
    return route.fulfill({ json: single ? (Array.isArray(t) ? t[0] : t) ?? null : (Array.isArray(t) ? t : t ? [t] : []) });
  }
  return route.fulfill({ status: 404, body: '' });
});
await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error' && !/WebSocket|fonts|ERR_FAILED|404/.test(m.text())) errors.push(m.text()); });

const W = `${WIDTH}${EMPTY ? '_empty' : MANY ? '_many' : ''}`;
const overflowCheck = async (name) => {
  const bad = await page.evaluate(() => {
    const vw = window.innerWidth, out = [];
    if (document.documentElement.scrollWidth > vw + 1) out.push('page-x-overflow');
    for (const el of document.querySelectorAll('button, input, select, textarea, .tag, .chip, h1, h2, b')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > vw + 1 || r.left < -1) && !el.closest('.hscroll, .table-wrap, .coffee-strip')) out.push((el.textContent || el.tagName).trim().slice(0, 30));
    }
    return out.slice(0, 5);
  });
  if (bad.length) errors.push(`${W} ${name}: ${bad.join(' | ')}`);
};
const go = async (route, name, after) => {
  await page.goto(`http://localhost:${PORT}/#/${route}`);
  await page.reload();
  await page.waitForTimeout(600);
  if (after) { await after(); await page.waitForTimeout(350); }
  await overflowCheck(name);
  await page.screenshot({ path: `${OUT}/${W}_${name}.png`, fullPage: !after });
};

// ───────── direct-brew flow with a MOCK Bluetooth device (UI/logic check only — NOT evidence of a real connection) ─────────
await ctx.addInitScript(() => {
  const crc = d => { let c = 0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1; } return c & 0xffff; };
  const n = (t, pl) => { const a = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...pl]; a[5] = a.length + 2; const c = crc(a); return new Uint8Array([...a, c & 255, c >> 8]); };
  const f = x => [...new Uint8Array(new Float32Array([x]).buffer)];
  let ch; window.__w = []; window.__wl = 0;
  const status = { addEventListener(_, fn) { ch = fn; }, removeEventListener() {}, startNotifications: async () => {}, stopNotifications: async () => {} };
  const push = u => ch && ch({ target: { value: new DataView(u.buffer) } });
  window.__push = push;
  window.__sim = async () => { push(n(0x57, [0x1e])); push(n(0x57, [0x22])); await new Promise(r => setTimeout(r, 200)); push(n(0x57, [0x3b])); for (let i = 1; i <= 24; i++) { push(n(0x4b, f(i * 10000))); push(n(0x15, f(i * 9))); await new Promise(r => setTimeout(r, 60)); } push(n(0x57, [0x24])); };
  const cmd = { writeValueWithoutResponse: async b => { window.__w.push(b[3]); if (b[3] === 0x41 || b[3] === 0x44) setTimeout(() => push(n(0x57, [0x1f])), 30); if (b[3] === 0x42) setTimeout(() => push(n(0x57, [0x22])), 30); if ((b[3] === 0x56 || b[3] === 0xa4) && !window.__quiet) setTimeout(() => push(n(0x57, [0x01])), 30); } };
  const dev = { id: 'dev1', name: 'XBLOOM-TEST', addEventListener() {}, removeEventListener() {}, gatt: { connected: true, connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async u => (u.includes('ffe1') ? cmd : status) }) }), disconnect() {} } };
  navigator.bluetooth = { requestDevice: async () => dev, getDevices: async () => [dev] };
  navigator.wakeLock = { request: async () => { window.__wl++; return { released: false, addEventListener() {}, release() {} }; } };
  window.__reqs = []; const of = window.fetch; window.fetch = (u, o) => { window.__reqs.push(String(u?.url ?? u) + ' ' + (o?.method ?? '')); return of(u, o); };
});
await page.goto(`http://localhost:${PORT}/#/brew?recipe=r1`); await page.reload(); await page.waitForTimeout(900);
await page.click('.sticky-cta button'); await page.waitForSelector('.sheet'); await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/${W}_dx1.png` });
const hasDx = await page.locator('.dx').count();
if (!hasDx) errors.push('direct panel missing');
await page.click('.dx button:has-text("اتصل"), .dx button:has-text("أعد الاتصال")'); await page.waitForTimeout(1500);
const label = await page.locator('.dx-row .small').first().innerText(); if (!/متصل/.test(label)) errors.push('not connected: ' + label);
await page.screenshot({ path: `${OUT}/${W}_dx2.png` });
// 1) stuck «اكتمل» (0x41): refusal with guidance, nothing written
await page.evaluate(() => { window.__quiet = true; });
await page.waitForTimeout(600);
await page.evaluate(async () => { const crc = d => { let c = 0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1; } return c & 0xffff; }; const a = [0x58, 2, 7, 0x57, 0, 0, 0, 0, 0, 0xc1, 0x7a]; a[5] = a.length + 2; const c = crc(a); window.__push(new Uint8Array([...a, c & 255, c >> 8])); });
await page.waitForTimeout(300);
const w0 = (await page.evaluate(() => window.__w)).length;
await page.click('.dx button:has-text("أرسل الوصفة")'); await page.waitForTimeout(600);
const stuck = await page.locator('.dx .issue').innerText().catch(() => ''); console.log('stuck-msg:', stuck.slice(0, 90));
if (!/غير معروفة/.test(stuck)) errors.push('no guidance for an unknown state');
if ((await page.evaluate(() => window.__w)).length !== w0) errors.push('wrote something while the state was unknown');
await page.screenshot({ path: `${OUT}/${W}_dx2b.png` });
await page.evaluate(() => { window.__quiet = false; });
// 2) back to idle: the scale shows the machine's real reading, «صفّر» is app-side
await page.evaluate(async () => { const crc = d => { let c = 0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1; } return c & 0xffff; }; const mk = (t, pl) => { const a = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...pl]; a[5] = a.length + 2; const c = crc(a); return new Uint8Array([...a, c & 255, c >> 8]); }; window.__push(mk(0x57, [0x01])); window.__push(mk(0x15, [...new Uint8Array(new Float32Array([17.6]).buffer)])); });
await page.waitForTimeout(700);
const sc = await page.locator('.dx-scale').innerText(); console.log('scale:', sc.replace(/\n/g, ' | '));
if (!/17\.6/.test(sc) || !/ينقص 0\.4|مطابق|زاد/.test(sc)) errors.push('scale did not show the real reading vs target');
await page.screenshot({ path: `${OUT}/${W}_dx2c.png` });
await page.click('.dx-scale button:has-text("صفّر")'); await page.waitForTimeout(500);
if (!/0\.0/.test(await page.locator('.dx-w').innerText())) errors.push('zero did not apply');
// 2b) filter rinse: same load path with the grinder OFF (0x44), explicit confirmation, never a brew record
await page.click('.dx button:has-text("رطّب")'); await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/${W}_rinse1.png` });
let wr = await page.evaluate(() => window.__w); if (wr.includes(0x44) || wr.includes(0x42)) errors.push('rinse started before the confirmation');
await page.click('.dx button:has-text("أؤكد، رطّب الآن")'); await page.waitForFunction(() => window.__w.includes(0x42), null, { timeout: 20000 }).catch(() => errors.push('rinse start never sent')); await page.waitForTimeout(300);
wr = await page.evaluate(() => window.__w); console.log('rinse writes', wr.slice(-6).map(x => x.toString(16)).join(' '));
if (!wr.includes(0x44) || wr.includes(0x41)) errors.push('rinse must load with 0x44 (grinder off) and never 0x41');
if (!wr.includes(0x42)) errors.push('rinse start (commit) not sent after the confirmation');
await page.evaluate(async () => { const crc = d => { let c = 0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1; } return c & 0xffff; }; const mk = (t, pl) => { const a = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...pl]; a[5] = a.length + 2; const c = crc(a); return new Uint8Array([...a, c & 255, c >> 8]); }; window.__push(mk(0x57, [0x3b])); for (let i = 1; i <= 6; i++) window.__push(mk(0x4b, [...new Uint8Array(new Float32Array([i * 9000]).buffer)])); });
await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/${W}_rinse2.png` });
await page.evaluate(async () => { const crc = d => { let c = 0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1; } return c & 0xffff; }; const mk = (t, pl) => { const a = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...pl]; a[5] = a.length + 2; const c = crc(a); return new Uint8Array([...a, c & 255, c >> 8]); }; window.__push(mk(0x57, [0x24])); });
await page.waitForTimeout(500);
if (!(await page.locator('.dx:has-text("اكتمل الترطيب")').count())) errors.push('rinse completion not shown');
await page.screenshot({ path: `${OUT}/${W}_rinse3.png` });
await page.click('.dx button:has-text("تم")'); await page.waitForTimeout(300);
const rq = await page.evaluate(() => window.__reqs); if (rq.some(r => /brew_sessions .*POST|rpc\/confirm_brew/.test(r))) errors.push('a rinse was logged/confirmed as a brew!');
await page.evaluate(async () => { const crc = d => { let c = 0; for (const x of d) { c ^= x; for (let i = 0; i < 8; i++) c = c & 1 ? (c >>> 1) ^ 0x8408 : c >>> 1; } return c & 0xffff; }; const mk = (t, pl) => { const a = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...pl]; a[5] = a.length + 2; const c = crc(a); return new Uint8Array([...a, c & 255, c >> 8]); }; window.__push(mk(0x57, [0x41])); });
await page.waitForTimeout(300);
// 3) send (even from the «اكتمل» state: a load is attempted) → live screen with the prep block; the first press only asks, nothing is written
await page.click('.dx button:has-text("أرسل الوصفة")'); await page.waitForSelector('.lb', { timeout: 9000 }).catch(() => errors.push('live screen did not open after armed'));
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/${W}_dx3.png` });
await page.click('.lb-prep button:has-text("ابدأ التحضير")'); await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/${W}_dx3b.png` });
let writes = await page.evaluate(() => window.__w); console.log('writes before confirm', writes.map(x => x.toString(16)).join(' '));
if (writes.filter(x => x === 0x42).length !== 1 || writes.includes(0x46) || writes.includes(0x47)) errors.push('main brew start written BEFORE the explicit confirmation (only the rinse commit may be present)');
await page.click('.lb-ask button:has-text("أؤكد")'); await page.waitForTimeout(900);
writes = await page.evaluate(() => window.__w); console.log('writes after confirm', writes.map(x => x.toString(16)).join(' '));
if (writes.filter(x => x === 0x42).length !== 2) errors.push('commit not sent after confirmation'); if (writes.includes(0x46) || writes.includes(0x47)) errors.push('unexpected 0x46/0x47');
await page.evaluate(() => window.__sim()); await page.waitForTimeout(900);
await page.screenshot({ path: `${OUT}/${W}_dx4.png` });
const txt = await page.locator('.lb').innerText(); if (!/اكتمل التحضير/.test(txt)) errors.push('no completion banner');
const reqs = await page.evaluate(() => window.__reqs);
const ins = reqs.filter(r => /brew_sessions .*POST/.test(r)).length, conf = reqs.filter(r => /rpc\/confirm_brew/.test(r)).length;
console.log('brew inserts', ins, 'confirm calls', conf, 'wakeLock', await page.evaluate(() => window.__wl));
if (ins !== 1) errors.push(`brew logged ${ins} times`); if (conf !== 1) errors.push(`confirm called ${conf} times`);
// a second completion signal must not log/confirm again
await page.evaluate(() => window.__push(new Uint8Array([])));
await page.goto(`http://localhost:${PORT}/#/settings`); await page.reload(); await page.waitForTimeout(900);
await page.click('summary:has-text("أدوات الجهاز")'); await page.waitForTimeout(700);
const tools = await page.locator('details[open] .dx-row, details[open] .dx-scale').first().innerText().catch(() => ''); console.log('tools:', tools.slice(0, 60));
await page.locator('summary:has-text("أدوات الجهاز")').scrollIntoViewIfNeeded();
await page.screenshot({ path: `${OUT}/${W}_tools.png` });
if (!(await page.locator('button:has-text("انسخ تقرير الجهاز")').count())) errors.push('tools: no report button when connected');
console.log('errors', JSON.stringify(errors));
await browser.close(); srv.close();
