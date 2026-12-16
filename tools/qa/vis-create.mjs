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

if (process.env.MOTION) {
  const ty = sel => page.evaluate(s => { const el = document.querySelector(s); if (!el) return null; const m = new DOMMatrix(getComputedStyle(el).transform); return m.m42; }, sel);
  const must = (c, msg) => { if (!c) errors.push(`${W} MOTION ${msg}`); };
  // sheet: slides in, slides out, drag to dismiss
  await go('brew', 'm_brew');
  const openSheet = async () => { await page.locator('.cs-item.add').click(); await page.waitForSelector('.sheet'); };
  await openSheet(); await page.waitForTimeout(50);
  const t1 = await ty('.sheet'); await page.waitForTimeout(600); const t2 = await ty('.sheet');
  must(t1 > 40, `sheet not sliding in (ty@50ms=${t1})`); must(t2 === 0, `sheet not settled (${t2})`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(70);
  must(await page.locator('.sheet-bg.closing').count() === 1, 'no closing state'); const t3 = await ty('.sheet'); must(t3 > 5, `sheet not sliding out (ty=${t3})`);
  await page.waitForTimeout(450); must(await page.locator('.sheet').count() === 0, 'sheet not removed after exit');
  await openSheet(); await page.waitForTimeout(500);
  let hb = await page.locator('.sheet-head .grab').boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + 4); await page.mouse.down(); await page.mouse.move(hb.x + hb.width / 2, hb.y + 50, { steps: 4 }); await page.waitForTimeout(60);
  must((await ty('.sheet')) > 30, 'sheet does not follow the finger'); await page.mouse.up(); await page.waitForTimeout(450);
  must(await page.locator('.sheet').count() === 1, 'small drag closed the sheet');
  must(Math.abs(await ty('.sheet')) < 1, 'sheet did not spring back');
  hb = await page.locator('.sheet-head .grab').boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + 4); await page.mouse.down(); await page.mouse.move(hb.x + hb.width / 2, hb.y + 260, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(600);
  must(await page.locator('.sheet').count() === 0, 'long drag did not dismiss');
  // sliding segmented indicator follows the selected tab (RTL)
  await page.waitForTimeout(200);
  const indOk = async () => page.evaluate(() => { const s = document.querySelector('.seg.has-ind'); const i = s.querySelector('.seg-ind').getBoundingClientRect(), b = s.querySelector('[aria-pressed="true"]').getBoundingClientRect(); return Math.abs((i.left + i.width / 2) - (b.left + b.width / 2)) < 2 && Math.abs(i.width - b.width) < 2; });
  must(await indOk(), 'indicator misaligned at start');
  const x0 = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.seg-ind')).transform).m41);
  await page.locator('.seg.has-ind button').nth(1).click(); await page.waitForTimeout(70);
  const xm = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.seg-ind')).transform).m41);
  await page.waitForTimeout(500); const x1 = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.seg-ind')).transform).m41);
  must(x0 !== x1 && xm !== x1 && xm !== x0, `indicator not gliding (${x0} ${xm} ${x1})`); must(await indOk(), 'indicator misaligned after click');
  // bottom bar: indicator sits under the active tab and glides when it changes
  const navOk = async () => page.evaluate(() => { const i = document.querySelector('.nav-ind')?.getBoundingClientRect(), p = document.querySelector('.nav button[aria-current="page"] .pill')?.getBoundingClientRect(); return !!i && !!p && Math.abs((i.left + i.width / 2) - (p.left + p.width / 2)) < 2 && Math.abs(i.top - p.top) < 2; });
  must(await navOk(), 'nav indicator not under active tab');
  const n0 = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.nav-ind')).transform).m41);
  await page.locator('.nav button', { hasText: 'محاصيلنا' }).click(); await page.waitForTimeout(80);
  const nm = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.nav-ind')).transform).m41);
  await page.waitForTimeout(700); const n1 = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector('.nav-ind')).transform).m41);
  must(n0 !== n1 && nm !== n0 && nm !== n1, `nav indicator not gliding (${n0} ${nm} ${n1})`); must(await navOk(), 'nav indicator misaligned after switch');
  // screens build up block by block; folds reveal
  await page.goto(`http://localhost:${PORT}/#/home`); await page.reload(); await page.waitForTimeout(900);
  const casc = await page.evaluate(() => [...document.querySelector('.page').children].slice(0, 4).map(e => getComputedStyle(e).animationDelay).join());
  must(/0s,0\.06s,0\.12s/.test(casc), `page cascade missing (${casc})`);
  // page fade on navigation
  await page.goto(`http://localhost:${PORT}/#/home`); await page.reload(); await page.waitForTimeout(600);
  await page.locator('.nav a, .nav button', { hasText: 'وصفاتنا' }).first().click(); await page.waitForTimeout(40);
  const op = await page.evaluate(() => Number(getComputedStyle(document.querySelector('.page')).opacity)); must(op < 1, `page not fading in (${op})`);
  await page.waitForTimeout(500);
  const cardAnim = await page.evaluate(() => getComputedStyle(document.querySelector('.rcard')).animationName); must(cardAnim === 'rise', `card entrance missing (${cardAnim})`);
  // success toast: check draws itself
  const toastAnim = await page.evaluate(() => { const d = document.createElement('div'); d.className = 'toast'; d.innerHTML = '<svg><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>'; document.body.appendChild(d); const r = [getComputedStyle(d).animationName, getComputedStyle(d.querySelector('path')).animationName]; d.remove(); return r; });
  must(toastAnim[0] === 'toast-in' && toastAnim[1] === 'draw', `toast animation missing ${toastAnim}`);
  // the phone's reduced-motion setting must NOT switch our animations off
  const rm = await browser.newContext({ viewport: { width: WIDTH, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const rp = await rm.newPage(); await rp.route(/supabase\.co/, r => r.fulfill({ status: 404, body: '' })); await rp.goto(`http://localhost:${PORT}/#/home`); await rp.waitForTimeout(500);
  must(await rp.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), 'test setup: reduced motion not emulated');
  must(await rp.evaluate(() => { const e = document.createElement('div'); e.className = 'sheet'; document.body.appendChild(e); const n = getComputedStyle(e).animationName; e.remove(); return n; }) === 'sheet-in', 'animations are switched off under reduced motion');
  console.log(W, 'MOTION', JSON.stringify(errors)); await browser.close(); srv.close(); process.exit(errors.length ? 1 : 0);
}
if (MANY) { for (const [r, n] of [['home', 'home'], ['coffees', 'coffees'], ['recipes', 'recipes'], ['brew', 'brew'], ['coffee/cm0', 'coffee']]) await go(r, n); console.log(W, JSON.stringify(errors)); await browser.close(); srv.close(); process.exit(0); }
await go('home', 'home');
if (!EMPTY) { await page.locator('.hscroll').evaluate(el => el.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300); await page.locator('.hscroll').screenshot({ path: `${OUT}/${W}_tiles.png` }); }
if (!EMPTY) await page.locator('.hero').screenshot({ path: `${OUT}/${W}_hero.png` });
await go('coffees', 'coffees');
await go('recipes', 'recipes');
if ((await page.locator('.rc-tabs button').count()) !== 2) errors.push(`${W} recipes: «وصفاتنا | التجارب» tabs missing`);
if (!EMPTY) { await page.locator('.rc-tabs button', { hasText: 'التجارب' }).click(); await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}/${W}_experiments.png` }); await page.locator('.rc-tabs button', { hasText: 'وصفاتنا' }).click(); await page.waitForTimeout(150); }
await go('brew', 'brew');
if (!EMPTY) await go('brew', 'brew_snap', async () => { await page.locator('.nav .tab input').setInputFiles(`${OUT}/${W}_brew.png`); await page.waitForSelector('text=احفظ واقترح وصفة'); await page.waitForTimeout(900); });
await go('settings', 'settings');
await go('settings', 'settings_open', async () => { await page.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; })); await page.waitForTimeout(200); });
await go('recipes/new', 'add_recipe');
await go('coffees', 'coffee_add', async () => { await page.click('.topbar .btn.primary, .empty .btn.primary'); });
await go('coffees', 'coffee_add_manual', async () => { await page.click('.topbar .btn.primary, .empty .btn.primary'); await page.click('text=يدويًا'); });
await go('coffees', 'coffee_add_paste', async () => {
  await page.click('.topbar .btn.primary, .empty .btn.primary'); await page.click('text=لصق البيانات');
  await page.fill('.sheet textarea', 'المحصول: شلشلي\nالمحمصة: تجربة\nالبلد: إثيوبيا\nالإيحاءات: خوخ، ياسمين\nتاريخ التحميص: 2026-11-28\nوزن العبوة: 250');
  if (!(await page.locator('text=قرأت').count())) errors.push(`${W} coffee paste not parsed`);
  const v = await page.locator('.sheet input[type=date]').inputValue(); if (v !== '2026-11-28') errors.push(`${W} roast date not filled: ${v}`);
});
if (!EMPTY) {
  await go('coffee/c1', 'coffee');
  await go('recipe/r1', 'recipe', async () => { await page.click('summary'); });
  await go('recipe/r1', 'edit_sheet', async () => { await page.locator('details.more > summary', { hasText: 'التفاصيل' }).click(); await page.click('button:has-text("تعديل الوصفة")'); });
  await go('home', 'tasting_sheet', async () => { await page.locator('.list-card .row-item').first().click(); });
  // footer of sheets must be visible without scrolling
  await page.goto(`http://localhost:${PORT}/#/recipe/r1`); await page.reload(); await page.waitForTimeout(500);
  await page.locator('details.more > summary', { hasText: 'التفاصيل' }).click(); await page.click('button:has-text("تعديل الوصفة")'); await page.waitForTimeout(300);
  const fb = await page.locator('.sheet-foot').boundingBox();
  if (!fb || fb.y + fb.height > 845) errors.push(`${W} sheet footer off-screen`);
}
// forgiving search (coffees + recipes)
if (!EMPTY) {
  const searchCount = async (route, q) => { await page.goto(`http://localhost:${PORT}/#/${route}`); await page.reload(); await page.waitForTimeout(400);
    await page.fill('input[type=search]', q); await page.waitForTimeout(150); return page.locator(route === 'coffees' ? '.coffee-row' : '.rcard').count(); };
  for (const [route, q, want] of [['coffees', 'اثيوبيا', 1], ['coffees', 'ETHIOPIA', 1], ['coffees', 'برازيل', 0], ['coffees', 'كولمبيا', 1], ['coffees', 'tarrazu', 1], ['recipes', 'اثيوبيا', 1], ['recipes', 'فاكهيه', 1]]) {
    const n = await searchCount(route, q); if (n !== want) errors.push(`${W} search ${route} «${q}» → ${n}, want ${want}`);
  }
}
// the single brew screen
if (!EMPTY) {
  // coffee with a saved recipe → it is picked by itself (no strength/taste rows), «حضّر» opens the brew sheet
  await go('brew?coffee=c1', 'brew_ours');
  if (!/من وصفاتنا/.test(await page.locator('.bp-line-t small').innerText().catch(() => ''))) errors.push(`${W} brew: our recipe not preselected in the recipe line`);
  if ((await page.locator('.bp-tastes button').count()) !== 5) errors.push(`${W} brew: 5 taste tiles should show on a saved recipe`);
  if (await page.locator('.bp-name input, .bp-lib').count()) errors.push(`${W} brew: no name field / «أضفها» in the brew journey`);
  { const t = await page.locator('.bp-tastes').boundingBox(), l = await page.locator('.bp-line').boundingBox(), p = await page.locator('.bp-paste').boundingBox();
    if (!t || !l || !p || !(t.y < l.y && l.y < p.y)) errors.push(`${W} brew: order should be tastes → recipe line → paste`); }
  if ((await page.locator('.bp-cof[aria-checked=true]').count()) !== 1) errors.push(`${W} brew: exactly one coffee ring`);
  if ((await page.locator('.bp-tastes button[aria-pressed=true]').count()) !== 0) errors.push(`${W} brew: no taste should look selected on a saved recipe`);
  if (!(await page.locator('.bp-cof small.bp-cof-o').count())) errors.push(`${W} brew: coffee cards lack the origin line`);
  { const y2 = await page.locator('.bp-cofs').boundingBox(), y3 = await page.locator('.bp-mode').boundingBox(); if (!y2 || !y3 || y2.y > y3.y) errors.push(`${W} brew: page should start with the coffee strip`); }
  // typing a 3-digit cup must not be reset while typing; grams stay, ratio changes
  { const g0 = await page.locator('input[aria-label="البن بالجرام"]').inputValue(); const cup = page.locator('input[aria-label="الماء بالملّي"]');
    await cup.click(); await cup.fill(''); await cup.pressSequentially('300'); const typed = await cup.inputValue(); if (typed !== '300') errors.push(`${W} brew: cup typing reset (${typed})`);
    await cup.blur(); await page.waitForTimeout(250);
    const g1 = await page.locator('input[aria-label="البن بالجرام"]').inputValue(); if (g1 !== g0) errors.push(`${W} brew: changing ml changed grams (${g0}→${g1})`);
    if ((await cup.inputValue()) !== '300') errors.push(`${W} brew: cup 300 not applied`); }
  // the recipe the page picked by itself stays when switching hot ↔ iced (no silent swap under my edits)
  await go('brew?coffee=c1', 'brew_pin');
  { const t0 = await page.locator('.bp-line-t b').innerText(); await page.locator('.bp-mode button', { hasText: 'بارد' }).click(); await page.waitForTimeout(250);
    if ((await page.locator('.bp-line-t b').innerText()) !== t0) errors.push(`${W} pin: recipe changed when switching to iced`); }
  // strength on a saved recipe tunes THAT recipe; back to medium gives it back exactly
  await go('brew?coffee=c1', 'brew_ours2');
  { const title0 = await page.locator('.bp-line-t b').innerText(), facts0 = await page.locator('.bp-facts').innerText(), cup0 = await page.locator('input[aria-label="الماء بالملّي"]').inputValue();
    await page.locator('.bp-seg3 button', { hasText: 'قوية' }).click(); await page.waitForTimeout(250);
    if ((await page.locator('.bp-line-t b').innerText()) !== title0 || !/معدّلة من وصفاتنا/.test(await page.locator('.bp-line-t small').innerText())) errors.push(`${W} brew: strength should tune the chosen recipe, not replace it`);
    if ((await page.locator('input[aria-label="الماء بالملّي"]').inputValue()) === cup0) errors.push(`${W} brew: «قوية» did not change the water`);
    await page.locator('.bp-seg3 button', { hasText: 'متوسطة' }).click(); await page.waitForTimeout(250);
    if ((await page.locator('.bp-facts').innerText()) !== facts0 || (await page.locator('input[aria-label="الماء بالملّي"]').inputValue()) !== cup0 || !/^من وصفاتنا/.test(await page.locator('.bp-line-t small').innerText())) errors.push(`${W} brew: back to medium should give the saved recipe exactly`); }
  if (!(await page.locator('.bp-cof[aria-checked=true]').count())) errors.push(`${W} brew: no coffee selected`);
  await page.click('.sticky-cta button:has-text("حضّر")'); await page.waitForTimeout(400);
  if (!(await page.locator('.sheet').count())) errors.push(`${W} brew ours: sheet not opened`);
  if (!(await page.locator('text=غيّر الوصفة').count())) errors.push(`${W} brew sheet: no «غيّر الوصفة»`);
  // hand edit on a saved recipe, right here: grind typed in the details, then more water → grind stays, recipe stays as saved, brew logs an experiment
  await go('brew?coffee=c1', 'brew_handedit');
  { await page.locator('.bp-facts').click(); await page.waitForTimeout(300);
    const g = page.locator('.sheet label.field:has-text("الطحنة") input'); await g.fill('70'); await page.waitForTimeout(150);
    await page.locator('.sheet .btn.primary', { hasText: 'تم' }).click(); await page.waitForTimeout(250);
    await page.locator('.bp-step-b[aria-label="الماء بالملّي: أكثر"]').click(); await page.waitForTimeout(250);
    if (!/طحنة 70/.test(await page.locator('.bp-facts').innerText())) errors.push(`${W} hand edit: grind lost after a water change (${await page.locator('.bp-facts').innerText()})`);
    if (!/تعديل يدوي/.test(await page.locator('.bp-line-t small').innerText())) errors.push(`${W} hand edit: line should say it is hand-edited`);
    const reqP = page.waitForRequest(r => r.url().includes('/rpc/create_recipe'), { timeout: 4000 }).catch(() => null);
    await page.click('.sticky-cta button'); const rq = await reqP;
    const p = rq ? JSON.parse(rq.postData() || '{}').p : null;
    if (!p || p.params.grindSize !== 70 || p.in_library !== false || p.parent_recipe_id !== 'r1') errors.push(`${W} hand edit: should log an experiment from r1 with grind 70 (${p && JSON.stringify({ g: p.params.grindSize, lib: p.in_library, parent: p.parent_recipe_id })})`);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
  { await page.locator('.bp-mode button', { hasText: 'بارد' }).click(); await page.waitForTimeout(250);
    if (!/طحنة 70/.test(await page.locator('.bp-facts').innerText())) errors.push(`${W} hand edit: typed grind should stay when switching to iced`);
    await page.locator('.bp-tastes button', { hasText: 'قوام' }).click(); await page.waitForTimeout(250);
    await page.locator('.bp-facts').click(); await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${W}_handedit_sheet.png` });
    const notes = await page.locator('.sheet .bp-note').allInnerTexts();
    if (!notes.some(n => /نقترح عادةً/.test(n))) errors.push(`${W} hand edit: iced grind suggestion missing`);
    if (!notes.some(n => /«قوام» أثّر جزئيًا: الطحن/.test(n))) errors.push(`${W} hand edit: partial taste note missing (${notes.join(' | ')})`);
    { const hint = (notes.find(n => /نقترح عادةً/.test(n)) ?? '').match(/عادةً (\d+)/)?.[1];
      await page.locator('.sheet .bp-inline', { hasText: 'تطبيق' }).click(); await page.waitForTimeout(200);
      await page.keyboard.press('Escape'); await page.waitForTimeout(150);
      if (!hint || !new RegExp(`طحنة ${hint}`).test(await page.locator('.bp-facts').innerText())) errors.push(`${W} hand edit: «تطبيق» did not apply the suggested grind ${hint}`); } }
  // unusual amounts: iced with very little hot water
  await go('brew?coffee=c3', 'brew_block', async () => {
    await page.locator('.bp-mode button', { hasText: 'بارد' }).click(); await page.locator('.bp-chips button').nth(4).click();
    const cup = page.locator('input[aria-label="الكوب بالملّي (ماء + ثلج)"]'); await cup.fill('200'); await cup.blur(); await page.waitForTimeout(250); });
  await page.screenshot({ path: `${OUT}/${W}_quality.png`, fullPage: true });
  // brew-quality issues are notes only: the brew stays possible
  if ((await page.locator('.sticky-cta button').isDisabled()) || !(await page.locator('.bp-note', { hasText: 'قليل' }).count())) errors.push(`${W} quality: little hot water should warn, not stop the brew`);
  // memory: my last brew of c2 comes back (iced, 20 g, 70/30, strong + fruity) — but what I chose now wins
  await go('brew?coffee=c2', 'brew_memory');
  { const st = { iced: await page.locator('.bp-mode button[aria-checked=true]', { hasText: 'بارد' }).count(), dose: await page.locator('input[aria-label="البن بالجرام"]').inputValue(),
      strong: await page.locator('.bp-seg3 button[aria-checked=true]', { hasText: 'قوية' }).count(), fruit: await page.locator('.bp-tastes button[aria-pressed=true]', { hasText: 'فاكهية' }).count(),
      share: await page.locator('.bp-chips button[aria-checked=true]').innerText().catch(() => '') };
    if (!st.iced || st.dose !== '20' || !st.strong || !st.fruit || st.share !== '70/30') errors.push(`${W} memory not restored: ${JSON.stringify(st)}`); }
  await go('brew?coffee=c1', 'brew_memory2', async () => { await page.locator('.bp-mode button', { hasText: 'بارد' }).click(); await page.locator('.bp-cof').nth(1).click(); await page.waitForTimeout(300); });
  if (!(await page.locator('.bp-mode button[aria-checked=true]', { hasText: 'بارد' }).count())) errors.push(`${W} memory: my «بارد» should stay when switching coffee`);
  // coffee without recipes → suggested recipe: strength + one row of taste tiles, visible name, no «general rule» text
  await go('brew?coffee=c3&goal=' + encodeURIComponent('قوام أعلى'), 'ref_general');
  if (!(await page.locator('.bp-seg3').count()) || (await page.locator('.bp-tastes button').count()) !== 5) errors.push(`${W} brew: strength / 5 taste tiles missing`);
  if (!(await page.locator('.bp-tastes button[aria-pressed=true]', { hasText: 'قوام' }).count())) errors.push(`${W} ref: goal from link not applied`);
  if (await page.locator('text=قاعدة عامة').count()) errors.push(`${W} ref: «general rule» text should be gone`);
  if ((await page.locator('.bp-line-t b').innerText()) !== 'وصفة مقترحة لمحصولك') errors.push(`${W} ref: line should just say it is suggested`);
  await page.locator('input[aria-label="البن بالجرام"]').fill('21'); await page.locator('input[aria-label="البن بالجرام"]').blur(); await page.waitForTimeout(250);
  { const st = await page.locator('input[aria-label="البن بالجرام"]').inputValue(); if (st?.trim() !== '21') errors.push(`${W} ref: dose 21 not applied (${st})`); }
  if (await page.locator('.sticky-cta button').isDisabled()) errors.push(`${W} ref 21 g cannot be brewed`);
  await page.locator('input[aria-label="البن بالجرام"]').fill('40'); await page.locator('input[aria-label="البن بالجرام"]').blur(); await page.waitForTimeout(250);
  { const st = await page.locator('input[aria-label="البن بالجرام"]').inputValue(); if (Number(st) > 31) errors.push(`${W} ref: 40 g not capped at machine max (${st})`); }
  await page.locator('.bp-mode button', { hasText: 'بارد' }).click(); await page.waitForTimeout(250);
  if (!(await page.locator('.bp-split .ice').count())) errors.push(`${W} iced: ice / hot water split missing`);
  { const hot0 = await page.locator('.bp-split .hotw b').innerText(); await page.locator('.bp-chips button').nth(5).click(); await page.waitForTimeout(250);
    const hot1 = await page.locator('.bp-split .hotw b').innerText(); if (hot0 === hot1) errors.push(`${W} iced: split chip did not change hot water (${hot0})`);
    if ((await page.locator('.bp-chips button[aria-checked=true]').count()) !== 1) errors.push(`${W} iced: exactly one split chip should be selected`); }
  await overflowCheck('brew_ref_iced');
  await page.screenshot({ path: `${OUT}/${W}_ref_iced.png`, fullPage: true });
  // what is shown is what is saved (and so sent): strong + fruity, iced
  { await page.locator('.bp-seg3 button', { hasText: 'قوية' }).click(); await page.locator('.bp-tastes button', { hasText: 'فاكهية' }).click(); await page.waitForTimeout(250);
    const shown = { dose: Number(await page.locator('input[aria-label="البن بالجرام"]').inputValue()), hot: parseInt(await page.locator('.bp-split .hotw b').innerText()), ice: Number(await page.locator('input[aria-label="الثلج بالجرام"]').inputValue()) };
    const reqP = page.waitForRequest(r => r.url().includes('/rpc/create_recipe'), { timeout: 4000 }).catch(() => null);
    await page.click('.sticky-cta button'); const rq = await reqP;
    const sent = rq ? JSON.parse(rq.postData() || '{}').p?.params : null;
    if (!sent) errors.push(`${W} ref iced: create_recipe not called`);
    else { if (sent.doseG !== shown.dose || sent.brewWaterMl !== shown.hot || sent.iceG !== shown.ice) errors.push(`${W} ref iced: shown ${JSON.stringify(shown)} ≠ saved ${sent.doseG}/${sent.brewWaterMl}/${sent.iceG}`);
      if (sent.pours.reduce((s, x) => s + x.volumeMl, 0) !== sent.brewWaterMl) errors.push(`${W} ref iced: pours ≠ hot water`);
      if (JSON.parse(rq.postData()).p.in_library !== false) errors.push(`${W} ref iced: suggested recipe should go to the brew log only`); }
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); }
  await page.locator('.bp-facts').click(); await page.waitForTimeout(300);
  if (!(await page.locator('.sheet').count())) errors.push(`${W} brew: details sheet not opened`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  // «غيّرها»: new suggestion or any saved recipe
  await go('brew?coffee=c1', 'brew_change', async () => { await page.locator('.bp-card .link-btn', { hasText: 'غيّرها' }).click(); await page.waitForTimeout(350); });
  { const n = await page.locator('.sheet .pick-row[role=radio]').count(); if (n < 2) errors.push(`${W} brew: «غيّرها» should offer suggested + saved recipes (${n})`); }
  // one paste box: reply → green row, name from the reply; copy-request row expands in place
  await go('brew?coffee=c1&src=ref', 'brew_paste', async () => {
    await page.fill('.bp-paste textarea', 'الوصفة: تجربة\nالنوع: حار\nالبن: 18 غ\nالماء: 288 مل\nالطحنة: 62\nسرعة المطحنة: 80\n1) 54 مل، 93°م، 3.0 مل/ث، حلزوني، انتظار 40 ث\n2) 117 مل، 92°م، 3.0 مل/ث، حلزوني، انتظار 15 ث\n3) 117 مل، 91°م، 3.0 مل/ث، حلزوني، انتظار 0 ث');
    await page.waitForTimeout(400);
  });
  if (!(await page.locator('.bp-pasted').count())) errors.push(`${W} brew: pasted reply not accepted`);
  if ((await page.locator('.bp-tastes button').count()) !== 5 || (await page.locator('.bp-tastes button[aria-pressed=true]').count())) errors.push(`${W} brew: pasted recipe keeps the same layout, nothing pre-selected`);
  if ((await page.locator('input[aria-label="البن بالجرام"]').inputValue()) !== '18' || (await page.locator('input[aria-label="الماء بالملّي"]').inputValue()) !== '288') errors.push(`${W} brew: pasted recipe must keep its own amounts`);
  // the button never sits on content: at the bottom, the last block ends above the button's band
  { await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(150);
    const last = await page.locator('.bp-sec').last().boundingBox(), cta = await page.locator('.bp-cta').boundingBox();
    if (!last || !cta || last.y + last.height > cta.y - 8) errors.push(`${W} brew: «حضّر» covers the last block`); }
  await page.locator('.bp-pasted .link-btn').click(); await page.waitForTimeout(200);
  await page.locator('.bp-mini', { hasText: 'انسخ الطلب' }).click(); await page.waitForTimeout(200);
  if (!(await page.locator('.bp-ask input').count())) errors.push(`${W} brew: copy-request row did not expand with a note field`);
  await page.fill('.bp-paste textarea', 'https://example.com/x'); await page.waitForTimeout(200);
  if (!(await page.locator('.bp-err').count())) errors.push(`${W} brew: plain link should show a short error`);
  // «+ وصفة» is the same page, the button creates instead of brewing
  // pasted iced recipe that never says its ice: nothing invented, hot water + pours stay, the split completes it
  { const reply = (ice) => JSON.stringify({ title: 'Iced test', mode: 'iced', doseG: 18, brewWaterMl: 180, ...(ice ? { iceG: ice } : {}), grindSize: 60, grindRpm: 80,
      pours: [{ volumeMl: 40, temperatureC: 94, flowMlS: 3, pattern: 'spiral', pauseAfterS: 30 }, { volumeMl: 70, temperatureC: 94, flowMlS: 3.2, pattern: 'circular', pauseAfterS: 10 }, { volumeMl: 70, temperatureC: 93, flowMlS: 3.2, pattern: 'centered', pauseAfterS: 0 }] });
    const hotTxt = () => page.locator('.bp-split .hotw b').innerText().catch(() => ''), iceVal = () => page.locator('input[aria-label="الثلج بالجرام"]').inputValue().catch(() => '');
    await page.goto(`http://localhost:${PORT}/#/brew?coffee=c3`); await page.reload(); await page.waitForTimeout(500);
    await page.locator('.bp-paste textarea').fill(reply(0)); await page.waitForTimeout(400);
    if (!/180/.test(await hotTxt()) || !(await page.locator('.bp-split .ice.open').count()) || !(await page.locator('.sticky-cta button').isDisabled())) errors.push(`${W} ice unknown: should keep 180 ml, show no ice and wait (${await hotTxt()})`);
    await page.screenshot({ path: `${OUT}/${W}_ice_unknown.png` });
    await page.locator('.bp-chips button', { hasText: '60/40' }).click(); await page.waitForTimeout(200);
    if (!/180/.test(await hotTxt()) || (await iceVal()) !== '120') errors.push(`${W} ice unknown + 60/40: expected 180 ml + 120 g, got ${await hotTxt()} / ${await iceVal()}`);
    await page.locator('.bp-chips button', { hasText: '70/30' }).click(); await page.waitForTimeout(200);
    if ((await iceVal()) !== '77' || !/180/.test(await hotTxt())) errors.push(`${W} ice unknown + 70/30: expected 77 g`);
    if (await page.locator('.sticky-cta button').isDisabled()) errors.push(`${W} ice chosen: brew should be possible`);
    await page.goto(`http://localhost:${PORT}/#/brew?coffee=c3`); await page.reload(); await page.waitForTimeout(500);
    await page.locator('.bp-paste textarea').fill(reply(100)); await page.waitForTimeout(400);
    if (!/180/.test(await hotTxt()) || (await iceVal()) !== '100' || !(await page.locator('.bp-chips button[aria-checked=true]', { hasText: 'الأصل' }).count())) errors.push(`${W} known ice: kept as is with «الأصل» selected (${await hotTxt()} / ${await iceVal()})`);
    await page.locator('.bp-chips button', { hasText: '50/50' }).click(); await page.waitForTimeout(200);
    if (!/140/.test(await hotTxt())) errors.push(`${W} known ice + 50/50 should re-split the 280 cup (${await hotTxt()})`);
    await page.locator('.bp-chips button', { hasText: 'الأصل' }).click(); await page.waitForTimeout(200);
    if (!/180/.test(await hotTxt()) || (await iceVal()) !== '100') errors.push(`${W} «الأصل» should restore 180 + 100`);
    await page.locator('.bp-step-b[aria-label="الثلج بالجرام: أكثر"]').click(); await page.waitForTimeout(150);
    if ((await iceVal()) !== '101') errors.push(`${W} ice + should add 1 g (${await iceVal()})`);
    const cupIn = page.locator('input[aria-label="الكوب بالملّي (ماء + ثلج)"]'), plus = page.locator('.bp-step-b[aria-label="الكوب بالملّي (ماء + ثلج): أكثر"]');
    const cup0 = Number(await cupIn.inputValue()); await plus.click(); await page.waitForTimeout(150);
    const cup1 = Number(await cupIn.inputValue()); if (cup1 - cup0 !== 5) errors.push(`${W} water + should add 5 ml (${cup0}→${cup1})`);
    const bb = await plus.boundingBox(); await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); await page.waitForTimeout(150);
    const cup2 = Number(await cupIn.inputValue()); if (cup2 - cup1 < 25) errors.push(`${W} holding + should repeat (${cup1}→${cup2})`);
    await page.screenshot({ path: `${OUT}/${W}_ice.png` }); }
  // one brew path: every entry lands on «حضّر» and the same recipe gives the same settings
  const brewState = async () => ({ title: await page.locator('.bp-line-t b').innerText().catch(() => ''), tag: await page.locator('.bp-line-t small').innerText().catch(() => ''),
    facts: await page.locator('.bp-facts').innerText().catch(() => ''), dose: await page.locator('input[aria-label="البن بالجرام"]').inputValue().catch(() => ''),
    hot: await page.locator('.bp-mode button[aria-checked=true]').innerText().catch(() => '') });
  await page.goto(`http://localhost:${PORT}/#/recipe/r1`); await page.reload(); await page.waitForTimeout(500);
  if (!(await page.locator('.rd-sum').count()) || (await page.locator('.cup-amount, .mode-switch').count())) errors.push(`${W} recipe page: summary only, no amount controls`);
  await go('recipe/r1', 'entry_recipe', async () => { await page.click('.sticky-cta button'); await page.waitForTimeout(400); });
  const fromRecipe = await brewState();
  if (!(await page.locator('h1:has-text("حضّر")').count()) || fromRecipe.title !== 'شلشلي — متوازنة' || !/^من وصفاتنا/.test(fromRecipe.tag)) errors.push(`${W} recipe → «حضّر» with that recipe: ${JSON.stringify(fromRecipe)}`);
  if (await page.locator('.sheet').count()) errors.push(`${W} recipe → should open the page, not the confirm sheet`);
  await page.goto(`http://localhost:${PORT}/#/recipe/r1?brew=1`); await page.reload(); await page.waitForTimeout(600);
  if (JSON.stringify(await brewState()) !== JSON.stringify(fromRecipe)) errors.push(`${W} old ?brew=1 link differs from recipe entry`);
  await page.goto(`http://localhost:${PORT}/#/brew?recipe=r1`); await page.reload(); await page.waitForTimeout(600);
  if (JSON.stringify(await brewState()) !== JSON.stringify(fromRecipe)) errors.push(`${W} card quick brew differs from recipe entry`);
  // an explicit recipe ignores memory / earlier tuning: strength + taste neutral
  if ((await page.locator('.bp-seg3 button[aria-checked=true]').innerText()) !== 'متوسطة' || (await page.locator('.bp-tastes button[aria-pressed=true]').count())) errors.push(`${W} explicit recipe should open neutral`);
  // confirm sheet takes exactly what the page shows
  await page.click('.sticky-cta button'); await page.waitForTimeout(400);
  if (!(await page.locator('.sheet .brew-sum').count()) || !(await page.locator('.sheet .brew-sum').innerText()).includes(fromRecipe.dose)) errors.push(`${W} confirm sheet: dose / water / ice summary missing`);
  if (await page.locator('.sheet .cup-amount, .sheet .mode-switch').count()) errors.push(`${W} confirm sheet must not have its own amount controls`);
  // memory is written by a confirmed brew only — not by opening the page or the confirm sheet
  { const writes = []; const h = r => { if (r.url().includes('/user_settings') && r.method() === 'PATCH') writes.push(r.postData() || ''); }; page.on('request', h);
    await page.waitForTimeout(300); const before = writes.length;
    await page.locator('.sheet .btn.primary', { hasText: 'بدأت التحضير' }).click().catch(() => {}); await page.waitForTimeout(600);
    page.off('request', h);
    if (before !== 0) errors.push(`${W} memory written before confirming (${before})`);
    if (!writes.some(w => w.includes('lastBrew'))) errors.push(`${W} memory not written on «بدأت التحضير»`); }
  await page.goto(`http://localhost:${PORT}/#/brew?recipe=r1`); await page.reload(); await page.waitForTimeout(500);
  // experiments log: each brew opens its own final settings + ratings; «أعدها» on the row and on the page
  await page.goto(`http://localhost:${PORT}/#/recipes`); await page.reload(); await page.waitForTimeout(500);
  await page.locator('.rc-tabs button', { hasText: 'التجارب' }).click(); await page.waitForTimeout(200);
  if (!(await page.locator('.exp-row .exp-again').count())) errors.push(`${W} log: «أعدها» missing on rows`);
  await page.goto(`http://localhost:${PORT}/#/exp/b4`); await page.reload(); await page.waitForTimeout(500);
  if (!(await page.locator('.rd-sum').count()) || !(await page.locator('.card.people').count()) || !(await page.locator('.sticky-cta button', { hasText: 'أعدها' }).count())) errors.push(`${W} experiment page: settings / ratings / «أعدها» missing`);
  if (!(await page.locator('button', { hasText: 'موجودة في وصفاتنا' }).count())) errors.push(`${W} experiment same as a library recipe should say so (no duplicate save)`);
  await overflowCheck('experiment'); await page.screenshot({ path: `${OUT}/${W}_experiment.png`, fullPage: true });
  await page.locator('.sticky-cta button', { hasText: 'أعدها' }).click(); await page.waitForTimeout(900);
  if (!(await page.locator('.sheet .brew-sum').count())) errors.push(`${W} experiment «أعدها» (complete): confirm should open`);
  await page.goto(`http://localhost:${PORT}/#/exp/b1`); await page.reload(); await page.waitForTimeout(500);
  if (!(await page.locator('.bp-note', { hasText: 'تجربة قديمة' }).count())) errors.push(`${W} old experiment page: partial note missing`);
  // «أعدها» for a brew with full settings: straight to confirm; an older brew: page + honest note, no auto-confirm
  await page.goto(`http://localhost:${PORT}/#/brew?rebrew=b4&go=1`); await page.reload(); await page.waitForTimeout(900);
  if (!(await page.locator('.sheet .brew-sum').count())) errors.push(`${W} rebrew (complete): confirm sheet should open`);
  await page.goto(`http://localhost:${PORT}/#/brew?rebrew=b1&go=1`); await page.reload(); await page.waitForTimeout(900);
  if (await page.locator('.sheet .brew-sum').count()) errors.push(`${W} rebrew (older, partial): must not auto-confirm`);
  if (!/البيانات المتوفرة/.test(await page.locator('.bp-line-t small').innerText().catch(() => ''))) errors.push(`${W} rebrew (older): should say it was rebuilt`);
  await page.screenshot({ path: `${OUT}/${W}_rebrew_partial.png` });
  await go('recipes/new', 'recipes_new');
  if (!(await page.locator('h1:has-text("وصفة جديدة")').count()) || !(await page.locator('.sticky-cta button:has-text("إنشاء وصفة")').count())) errors.push(`${W} recipes/new: same page with «إنشاء وصفة» expected`);
  // coffee page and home lead here
  await go('coffee/c3', 'brew_norecipe', async () => { await page.click('button.btn.primary:has-text("حضّر")'); await page.waitForTimeout(400); });
  if (!(await page.locator('h1:has-text("حضّر")').count())) errors.push(`${W} coffee without recipe: brew screen not opened`);
  await go('coffee/c1', 'brew_recipe', async () => { await page.click('button.btn.primary:has-text("حضّر")'); await page.waitForTimeout(400); });
  if (!(await page.locator('h1:has-text("حضّر")').count()) || (await page.locator('.bp-cof[aria-checked=true]').innerText()).indexOf('شلشلي') < 0) errors.push(`${W} coffee → «حضّر» with that coffee`);
  await page.goto(`http://localhost:${PORT}/#/home`); await page.reload(); await page.waitForTimeout(500);
  await page.click('button:has-text("حضّرها")'); await page.waitForTimeout(500);
  if (!(await page.locator('h1:has-text("حضّر")').count()) || !(await page.locator('.bp-line').count())) errors.push(`${W} home «حضّرها»: should open «حضّر» with the recipe ready`);
  // save-only variant from the recipes tab
  await go('recipes/new', 'add_saveonly');
  if (!(await page.locator('input[placeholder="اكتب اسم الوصفة"]').count()) && await page.locator('.bp-line').count()) errors.push(`${W} recipes/new: name field missing`);
  if (!(await page.locator('h1:has-text("وصفة جديدة")').count())) errors.push(`${W} recipes/new: title`);
  if (await page.locator('.seg button:has-text("وصفاتنا")').count()) errors.push(`${W} recipes/new: «وصفاتنا» should not show`);
  // recipe list: taste filters
  await go('recipes', 'recipes_taste', async () => { await page.click('.chips.scroll button:has-text("تعجبني")'); await page.waitForTimeout(200); });
  if ((await page.locator('.rcard').count()) < 1) errors.push(`${W} taste filter «تعجبني» empty`);
  // cards: grams + total ml only, and each person's verdict as a labelled pill
  await go('recipes', 'recipes_cards');
  { const all = (await page.locator('.rcard').allInnerTexts()).join('\n');
    if (/مل ماء حار|غ ثلج|1:\d/.test(all)) errors.push(`${W} cards: hot/ice split or ratio still shown`);
    if (/\d غ · \d+ مل/.test(all)) errors.push(`${W} cards: grams · ml should not be shown`);
    if ((await page.locator('.rcard .tp').count()) < 2) errors.push(`${W} cards: per-person ratings missing`);
    await overflowCheck('recipes_cards'); }
  // renaming: the title itself is the button
  await page.goto(`http://localhost:${PORT}/#/recipe/r1`); await page.reload(); await page.waitForTimeout(500);
  await page.locator('.title-edit').click(); await page.waitForSelector('.sheet input'); await page.fill('.sheet input', 'اسم جديد'); await page.waitForTimeout(150);
  if (await page.locator('.sheet-foot .btn.primary').isDisabled()) errors.push(`${W} rename: save disabled after typing`);
  await page.screenshot({ path: `${OUT}/${W}_rename.png` }); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
}
// duplicate coffee is caught before saving
if (!EMPTY) {
  await go('coffees?add=1', 'dup_coffee', async () => {
    await page.click('text=يدويًا'); await page.waitForTimeout(200);
    await page.locator('.sheet input').first().fill('شلشلي ضحى'); await page.getByRole('textbox', { name: 'المحمصة', exact: true }).fill('محمصة تجريبية'); await page.waitForTimeout(100);
    await page.click('button:has-text("حفظ المحصول")'); await page.waitForTimeout(400);
  });
  if (!(await page.locator('text=عندكم هذا المحصول غالبًا').count())) errors.push(`${W} duplicate coffee not detected`);
  if (!(await page.locator('button:has-text("أضفه كعبوة جديدة")').count())) errors.push(`${W} duplicate coffee: no «add as bag»`);
  // same coffee from another roaster is NOT a duplicate
  await go('coffees?add=1', 'dup_coffee_other', async () => {
    await page.click('text=يدويًا'); await page.waitForTimeout(200);
    await page.locator('.sheet input').first().fill('شلشلي ضحى'); await page.getByRole('textbox', { name: 'المحمصة', exact: true }).fill('بيت التحميص'); await page.waitForTimeout(100);
    await page.click('button:has-text("حفظ المحصول")'); await page.waitForTimeout(400);
  });
  if (await page.locator('text=عندكم هذا المحصول غالبًا').count()) errors.push(`${W} other roaster wrongly flagged as duplicate`);
}

  // ───── «ابتكر لي وصفة» ─────
  await page.goto(`http://localhost:${PORT}/#/brew?coffee=c1`); await page.reload(); await page.waitForTimeout(700);
  const doseBefore = await page.locator('input[aria-label="البن بالجرام"]').inputValue();
  if (!(await page.locator('.bp-create').count())) errors.push(`${W} create: button missing`);
  else {
    await page.click('.bp-create'); await page.waitForTimeout(400);
    const n = (await page.locator('.cr-count').count()) ? +(/من (\d+)/.exec(await page.locator('.cr-count').innerText())?.[1] ?? 1) : 1;
    await page.screenshot({ path: `${OUT}/${W}_create1.png` });
    const t1 = await page.locator('.cr-head b').innerText(), g1 = await page.locator('.cr-grid').innerText();
    if (n > 1) { await page.click('button[aria-label="التالية"]'); await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/${W}_create2.png` });
      const t2 = await page.locator('.cr-head b').innerText(); if (t1 === t2) errors.push(`${W} create: arrow did not change card`); }
    
    await page.click('.sheet .btn.primary'); await page.waitForTimeout(500);
    const tag = await page.locator('.bp-line-t small').innerText().catch(() => '');
    if (!/مبتكرة/.test(tag)) errors.push(`${W} create: line tag after use = ${tag}`);
    await page.screenshot({ path: `${OUT}/${W}_create3.png` });
    console.log(W, 'CREATE', n, t1, g1.replace(/\n/g, ' '), '| dose before', doseBefore, '| tag', tag);
  }
console.log(W, JSON.stringify(errors));
await browser.close(); srv.close();
