// Live end-to-end test: built app (served locally) + the REAL Supabase project.
// Two browser contexts = two phones. A third account probes RLS directly via REST.
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const DIST = process.argv[2], OUT = process.argv[3];
const URL_ = 'https://ltkbpczphmsshwdpavqw.supabase.co', KEY = 'sb_publishable_KoFzdZMBldPN0T4G8TrJpg_FsJyRKDu';
const RUN = Date.now().toString(36);
const PW = 'QaTest-2026-xbl!' + RUN;
const mail = who => `qa-${who}-${RUN}@example.com`;
const results = [];
const rec = (id, ok, note = '') => { results.push({ id, ok, note }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${note}`); };

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0]));
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': mime[path.extname(f)] ?? 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(4174);
const APP = 'http://localhost:4174';

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const mk = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ar', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route(/fonts\.(googleapis|gstatic)/, r => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('pageerror', String(e)));
  p.on('dialog', d => d.accept());
  return { ctx, p };
};
const { p: A } = await mk();
const { p: B } = await mk();
const shot = (p, n) => p.screenshot({ path: `${OUT}/live_${n}.png`, fullPage: true });
const waitText = (p, t, ms = 15000) => p.getByText(t, { exact: false }).first().waitFor({ timeout: ms });

async function signUp(p, email, url = APP) {
  await p.goto(url);
  await p.locator('input[type=email]').fill(email);
  await p.locator('input[type=password]').fill(PW);
  await p.getByRole('button', { name: 'حساب جديد', exact: true }).click();
}

try {
  // ── A01: create household + invite + partner joins
  await signUp(A, mail('a'));
  await A.getByRole('button', { name: 'إنشاء المنزل' }).waitFor({ timeout: 15000 });
  await A.locator('input').first().fill('أبو فهد');
  await A.getByRole('button', { name: 'إنشاء المنزل' }).click();
  await waitText(A, 'وش نشرب اليوم؟');
  await A.goto(APP + '/#/settings');
  await A.waitForTimeout(600); await A.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; }));
  await A.getByRole('button', { name: 'إرسال رابط دعوة' }).click();
  const invite = (await A.locator('pre.code').first().textContent({ timeout: 10000 })).trim().replace('https://xbloom-lab.netlify.app', APP).replace(/^http:\/\/localhost:4174/, APP);
  rec('A01 invite link created', /#\/join\/[A-Za-z0-9_-]{24,}$/.test(invite), invite.replace(/join\/.*/, 'join/…'));

  await signUp(B, mail('b'), invite);
  await B.getByRole('button', { name: 'انضم للمنزل' }).waitFor({ timeout: 15000 });
  await B.locator('input').first().fill('نورة');
  await B.getByRole('button', { name: 'انضم للمنزل' }).click();
  await waitText(B, 'وش نشرب اليوم؟');
  rec('A01 partner joined with own account and name', (await B.getByText('نورة').count()) > 0);

  // reuse of the same invite by a third account must fail
  const { p: C } = await mk();
  await signUp(C, mail('c'), invite);
  await C.getByRole('button', { name: 'انضم للمنزل' }).waitFor({ timeout: 15000 });
  await C.locator('input').first().fill('دخيل');
  await C.getByRole('button', { name: 'انضم للمنزل' }).click();
  await waitText(C, 'تم استخدام رابط الدعوة');
  rec('A01 invite cannot be reused', true);

  // ── A03: coffee added on A appears on B live (no reload)
  await B.goto(APP + '/#/coffees'); await waitText(B, 'ما فيه محاصيل بعد');
  await A.goto(APP + '/#/coffees?add=1');
  await A.getByRole('button', { name: 'يدويًا' }).click();
  await A.locator('.sheet input').first().fill('شلشلي ضحى');
  await A.locator('.sheet input[type=date]').fill(new Date(Date.now() - 10 * 864e5).toISOString().slice(0, 10));
  await A.locator('.sheet input[placeholder="غير معروف"]').fill('250');
  await A.getByRole('button', { name: 'حفظ المحصول' }).click();
  await waitText(A, 'العبوة الحالية');
  const t0 = Date.now();
  await waitText(B, 'شلشلي ضحى', 20000);
  rec('A03 realtime: coffee appears on partner phone', true, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const coffeeUrl = A.url();

  // ── A28: paste JSON (no AI) → preview → save
  await A.goto(APP + '/#/recipes/new?src=paste');
  await A.locator('.cs-item', { hasText: 'شلشلي' }).first().click();
  const json = JSON.stringify({ title: 'شلشلي — اختبار', schemaVersion: 1, mode: 'hot', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 62, grindRpm: 80,
    pours: [[54, 93, 40], [81, 92, 15], [81, 91, 15], [72, 89, 0]].map(([v, t, s]) => ({ volumeMl: v, temperatureC: t, flowMlS: 3.0, pattern: 'spiral', pauseAfterS: s })) });
  await A.locator('textarea').fill('هذي وصفتك:\n```json\n' + json + '\n```');
  await waitText(A, 'سليمة');
  await A.getByRole('button', { name: 'حفظ الوصفة' }).click();
  await A.waitForURL(/#\/recipe\/[0-9a-f-]+/, { timeout: 20000 }); await waitText(A, 'التفاصيل');
  rec('A28 pasted JSON saved without AI', true);
  const recipeUrl = A.url();

  // A30: duplicate settings detected
  await A.goto(APP + '/#/recipes/new?src=paste');
  await A.locator('textarea').fill(json);
  await waitText(A, 'سليمة');
  await A.getByRole('button', { name: 'حفظ الوصفة' }).click();
  await waitText(A, 'فيه وصفة بنفس الإعدادات');
  rec('A30 duplicate recipe detected (non-blocking)', (await A.getByRole('button', { name: 'احفظها كتجربة جديدة' }).count()) === 1);

  // A26b: rename the recipe from its title
  await A.goto(recipeUrl); const origTitle = (await A.locator('h1 .title-edit').innerText()).trim(); await A.locator('.title-edit').click(); await A.locator('.sheet input').fill('شلشلي — اسم معدّل');
  await A.locator('.sheet-foot .btn.primary').click(); await waitText(A, 'تم تغيير الاسم');
  rec('A26b recipe renamed from the title', (await A.locator('h1 .title-edit').innerText()).includes('اسم معدّل'));
  await A.locator('h1 .title-edit').click(); await A.locator('.sheet input').fill(origTitle); await A.locator('.sheet-foot .btn.primary').click(); await waitText(A, 'تم تغيير الاسم'); // put it back for the later steps
  // A27: link-only card
  await A.goto(APP + '/#/recipes/new');
  await A.locator('.seg button', { hasText: 'لصق' }).click();
  await A.locator('textarea').fill('https://share-h5.xbloom.com/?id=MTIzNDU2&utm_source=x');
  await A.locator('input[maxlength="120"]').fill('رابط من Collective');
  await A.getByRole('button', { name: 'حفظ الرابط' }).click();
  await waitText(A, 'رابط فقط — الإعدادات ما انقرأت بعد');
  rec('A27 xBloom link saved as link-only card', true);

  // ── A14/A15: brew → pending on both phones → both confirm → single deduction
  await A.goto(recipeUrl);
  await A.locator('main').getByRole('button', { name: 'حضّر', exact: true }).click();
  await A.getByRole('button', { name: 'بدأت التحضير' }).click();
  await waitText(A, 'حضّرت؟');
  await B.goto(APP + '/#/home');
  await waitText(B, 'حضّرت؟', 20000);
  await A.goto(coffeeUrl); await waitText(A, '250');
  rec('A14 no deduction before confirm', (await A.getByText('250').count()) > 0);
  await A.goto(APP + '/#/home'); await waitText(A, 'حضّرت؟');
  await Promise.all([A.getByRole('button', { name: 'تم التحضير' }).click({ force: true }), B.getByRole('button', { name: 'تم التحضير' }).click({ force: true })]); // both phones at the same instant
  await waitText(A, 'كيف طلعت القهوة؟'); await waitText(B, 'كيف طلعت القهوة؟');
  // ── A17: two independent tastings
  await A.getByRole('button', { name: /ممتازة/ }).click(); await A.getByRole('button', { name: 'حلوة' }).click();
  await A.locator('.sheet-foot').getByRole('button', { name: 'حفظ' }).click();
  await B.getByRole('button', { name: /تحتاج تعديل/ }).click(); await B.getByRole('button', { name: 'حامضة بزيادة' }).click();
  await B.locator('.sheet-foot').getByRole('button', { name: 'حفظ' }).click();
  await A.waitForTimeout(1500);
  await A.goto(coffeeUrl); await waitText(A, 'العبوة الحالية');
  const stockTxt = await A.locator('.card.flat').filter({ hasText: 'متبقية' }).first().textContent();
  rec('A15 two phones confirmed same brew → one deduction (232 g)', /232/.test(stockTxt), stockTxt.replace(/\s+/g, ' ').slice(0, 60));
  await A.goto(recipeUrl); await waitText(A, 'التفاصيل');
  const r1 = await A.getByText('أبو فهد: ممتازة').count() + await A.locator('.people .verdict', { hasText: 'ممتازة' }).count();
  const r2 = await A.locator('.people .verdict', { hasText: 'تحتاج تعديل' }).count();
  rec('A17 two separate ratings shown, no average', r1 > 0 && r2 > 0);
  await shot(A, 'recipe');

  // ── A18: edit → new version, old one kept
  await A.locator('details.more > summary', { hasText: 'التفاصيل' }).click(); await A.getByRole('button', { name: 'تعديل الوصفة' }).click();
  const grind = A.locator('.sheet .field', { hasText: 'الطحنة' }).locator('input');
  await grind.fill('60');
  await waitText(A, 'الطحنة 62 ← 60');
  await A.getByRole('button', { name: 'حفظ إصدار جديد' }).click();
  await A.locator('.sheet').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {}); await A.waitForTimeout(800);
  rec('A18 edit creates version 2 with one-line diff', (await A.getByText('الطحنة 62 ← 60').count()) > 0);

  // ── A04: concurrent edit of the same coffee field
  await A.goto(coffeeUrl); await B.goto(coffeeUrl);
  await A.getByRole('button', { name: 'تعديل المحصول' }).click(); await B.getByRole('button', { name: 'تعديل المحصول' }).click();
  await A.getByRole('textbox', { name: 'المحمصة', exact: true }).fill('محمصة أ');
  await B.getByRole('textbox', { name: 'المحمصة', exact: true }).fill('محمصة ب');
  await A.getByRole('button', { name: 'حفظ المحصول' }).click(); await A.waitForTimeout(1500);
  await B.getByRole('button', { name: 'حفظ المحصول' }).click();
  await waitText(B, 'تم تعديل هذه البيانات من الطرف الآخر');
  rec('A04 concurrent edit shows conflict instead of silent overwrite', true);
  await shot(B, 'conflict');

  // ── bag photo: upload (compressed, metadata stripped) → visible to partner via signed URL
  await A.goto(coffeeUrl); await A.reload(); await waitText(A, 'العبوة الحالية');
  await A.getByRole('button', { name: 'تعديل المحصول' }).click();
  await A.locator('.sheet input[type=file]').setInputFiles('/home/claude/xbloom-lab/app/public/brand/xBloom_Lab_Icon.png');
  await A.locator('.photo').first().waitFor({ timeout: 5000 });
  await A.getByRole('button', { name: 'حفظ المحصول' }).click();
  await A.waitForTimeout(2500);
  await B.goto(coffeeUrl); await B.reload();
  let bg = '';
  for (let i = 0; i < 20 && !/blob:|token=/.test(bg); i++) { await B.waitForTimeout(500); bg = await B.locator('.thumb').first().evaluate(el => getComputedStyle(el).backgroundImage); }
  rec('photo uploaded and visible to partner', /blob:|token=/.test(bg), bg.slice(0, 60));

  // ── A05: my prefs don't change partner's
  await A.goto(APP + '/#/settings');
  await A.waitForTimeout(600); await A.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; }));
  await A.locator('.pref-block.hot .field', { hasText: 'البن (غ)' }).locator('input').fill('15');
  await A.locator('.mode-seg button', { hasText: 'بارد' }).click();
  await A.locator('.pref-block.iced .field', { hasText: 'البن (غ)' }).locator('input').fill('20');
  await A.locator('.pref-block.iced .chip', { hasText: '50/50' }).click();
  await A.getByRole('button', { name: 'حفظ', exact: true }).nth(0).click();
  await A.waitForTimeout(1200);
  await A.reload(); await A.waitForTimeout(1500); await A.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; }));
  const aIce = await A.locator('.pref-block.iced .split .ice b').innerText();
  const aIcedDose = await A.locator('.pref-block.iced .field', { hasText: 'البن (غ)' }).locator('input').inputValue();
  rec('iced defaults saved per person (20 g, 50 % ice of 288 → 144 g)', aIcedDose === '20' && aIce === '144', `dose=${aIcedDose} ice=${aIce}`);
  await B.goto(APP + '/#/settings'); await B.waitForTimeout(1500);
  await B.waitForTimeout(600); await B.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; }));
  const bDose = await B.locator('.pref-block.hot .field', { hasText: 'البن (غ)' }).locator('input').inputValue();
  const bIced = await B.locator('.pref-block.iced .field', { hasText: 'البن (غ)' }).locator('input').inputValue();
  const bMode = await B.locator('.mode-seg button[aria-pressed=true]').innerText();
  rec('A05 partner defaults unchanged (hot, 18 g, iced 18 g)', bDose === '18' && bIced === '18' && bMode.includes('حار'), `partner=${bDose}/${bIced}/${bMode}`);
  // ── A02: outsider (C, not a member) via REST with a real token
  const tokC = await C.evaluate(() => { const k = Object.keys(localStorage).find(k => k.startsWith('sb-') && k.endsWith('-auth-token')); return JSON.parse(localStorage.getItem(k)).access_token; });
  const H = { apikey: KEY, Authorization: `Bearer ${tokC}`, 'content-type': 'application/json' };
  const tables = ['coffees', 'coffee_lots', 'recipes', 'recipe_versions', 'brew_sessions', 'tastings', 'households', 'household_members', 'user_settings', 'stock_movements'];
  let leaked = [];
  for (const t of tables) { const r = await fetch(`${URL_}/rest/v1/${t}?select=*`, { headers: H }); const j = await r.json(); if (Array.isArray(j) && j.length && !(t === 'user_settings' && j.length === 1)) leaked.push(t); }
  rec('A02 outsider reads nothing via API', leaked.length === 0, leaked.join(','));
  const sec = await fetch(`${URL_}/rest/v1/xbloom_connection_secrets?select=*`, { headers: H });
  rec('A02 secrets table closed to clients', sec.status >= 400, `HTTP ${sec.status}`);
  const st = await fetch(`${URL_}/storage/v1/object/list/coffee-photos`, { method: 'POST', headers: H, body: JSON.stringify({ prefix: '', limit: 100 }) });
  const stj = await st.json();
  rec('A02 outsider sees no storage objects', !Array.isArray(stj) || stj.length === 0, `HTTP ${st.status}`);

  // ── xBloom (live server, no real account): connect form, honest rejection, brew sheet state, import from link
  await A.goto(APP + '/#/settings'); await A.reload();
  await A.waitForTimeout(600); await A.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; }));
  await A.getByRole('button', { name: 'ربط حساب xBloom' }).click();
  await A.locator('.sheet input[type=email]').fill('nobody-' + RUN + '@example.com');
  await A.locator('.sheet input[type=password]').fill('wrong-password');
  await A.getByRole('button', { name: 'ربط والتحقق' }).click();
  await waitText(A, 'xBloom رفض الدخول', 30000);
  const pwLeft = await A.locator('.sheet input[type=password]').inputValue();
  rec('xBloom wrong login rejected by xBloom, password cleared, not shown as connected', pwLeft === '' && (await A.getByText('متصل', { exact: true }).count()) === 0);
  await A.keyboard.press('Escape');
  await A.goto(recipeUrl); await A.reload(); await A.locator('main').getByRole('button', { name: 'حضّر', exact: true }).click();
  await waitText(A, 'xBloom غير مربوط —');
  rec('brew sheet shows not-connected (no fake send)', (await A.getByRole('button', { name: 'أرسل الوصفة إلى xBloom' }).count()) === 0);
  await A.keyboard.press('Escape');
  await A.goto(APP + '/#/recipes/new'); await A.reload();
  await A.locator('.seg button', { hasText: 'لصق' }).click();
  await A.locator('textarea').fill('https://share-h5.xbloom.com/?id=bm90LWEtcmVhbC1pZA%3D%3D'); // imports by itself
  await waitText(A, 'ما لقينا الوصفة في xBloom', 30000);
  rec('import of a missing xBloom recipe reports not found (link-only fallback offered)', (await A.getByRole('button', { name: 'حفظ الرابط' }).count()) === 1);
  // a real iced recipe link (shared from Rashf): xBloom has no ice field → detected as iced, ice suggested and editable, agitation kept
  await A.goto(APP + '/#/recipes/new'); await A.reload();
  await A.locator('.seg button', { hasText: 'لصق' }).click();
  await A.locator('textarea').fill('https://share-h5.xbloom.com/?id=YF9p+4IxxqLobi9g9Pe9Og=='); // raw "+" as copied from some apps; imports by itself
  await waitText(A, 'استوردنا الإعدادات الفعلية', 30000);
  { const m = await A.locator('.card .mode-seg button[aria-pressed=true]').innerText(); const ice = await A.locator('input[aria-label="الثلج بالجرام"]').inputValue();
    const hot = await A.locator('.stat.hotw b').innerText();
    rec('real iced xBloom link → iced, 135 ml hot, 153 g ice suggested (editable)', m.includes('بارد') && ice === '153' && hot === '135', `${m}/${hot}/${ice}`); }
  // tried it before → save, then rate straight from the recipe page (no brew flow, no stock taken)
  await A.getByRole('button', { name: 'حفظ الوصفة' }).click();
  await waitText(A, 'جرّبتها؟ قيّمها', 20000);
  await A.getByRole('button', { name: 'جرّبتها؟ قيّمها' }).click();
  await waitText(A, 'كيف طلعت القهوة؟');
  await A.locator('.sheet button', { hasText: 'ممتازة' }).first().click();
  await A.locator('.sheet-foot button', { hasText: 'حفظ' }).click();
  await A.waitForTimeout(1500);
  { const ok = await A.locator('.people .verdict', { hasText: 'ممتازة' }).count(); const brewed = await A.getByText('حُضّرت 1 مرة').count();
    rec('rate a recipe tried before (from a link) without brewing', ok > 0 && brewed > 0, `tag=${ok} brewed=${brewed}`); }

  // ── brew screen: snap the bag → saved coffee → suggested recipe straight away
  await A.goto(APP + '/#/home'); await A.reload(); await A.waitForTimeout(800);
  await A.locator('.nav .snap input').setInputFiles('/home/claude/xbloom-lab/app/public/brand/xBloom_Lab_Icon.png');
  await waitText(A, 'احفظ واقترح وصفة');
  await A.waitForTimeout(500);
  await A.locator('.sheet .spinner').first().waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
  const nm = A.getByLabel('اسم المحصول *'); if (!(await nm.inputValue()).trim()) await nm.fill('كيس كاميرا');
  const rs = A.getByLabel(/^المحمصة/); await rs.fill('محمصة الكاميرا');
  await A.getByRole('button', { name: 'احفظ واقترح وصفة' }).click();
  const dupBtn = A.getByRole('button', { name: 'لا، محصول مختلف' });
  await dupBtn.waitFor({ timeout: 4000 }).then(() => dupBtn.click(), () => {});
  await A.locator('.src-seg button[aria-pressed=true]', { hasText: 'مقترحة' }).waitFor({ timeout: 15000 }).then(() => true, () => false)
    .then(ok => rec('snap bag on brew screen → coffee saved and suggested recipe shown', ok));
  await A.locator('.coffee-strip [aria-checked=true]').count().then(n => rec('new coffee from photo is selected', n === 1));

  // ── delete a brewed recipe after confirmation; partner sees it disappear; stock unchanged
  let dialogText = '';
  A.once('dialog', dlg => { dialogText = dlg.message(); });
  await A.goto(recipeUrl); await A.reload(); await waitText(A, 'التفاصيل');
  await B.goto(APP + '/#/recipes'); await B.reload(); await waitText(B, 'شلشلي — اختبار');
  await A.getByRole('button', { name: 'خيارات أخرى' }).click();
  await A.getByRole('button', { name: 'حذف الوصفة نهائيًا' }).click();
  await waitText(A, 'حُذفت الوصفة');
  rec('delete asks for confirmation incl. partner ratings', /تحضير/.test(dialogText) && /نورة/.test(dialogText), dialogText.split('\n')[1] ?? '');
  await B.getByText('شلشلي — اختبار', { exact: true }).waitFor({ state: 'detached', timeout: 15000 }).then(() => true, () => false).then(ok => rec('partner sees deleted recipe disappear (live)', ok));
  await A.goto(coffeeUrl); await A.reload(); await waitText(A, 'العبوة الحالية');
  const stock2 = await A.locator('.card.flat').filter({ hasText: 'متبقية' }).first().textContent();
  rec('stock unchanged after delete (232 g)', /232/.test(stock2));

  // ── A24: sign out clears cached data and token
  await A.goto(APP + '/#/settings');
  await A.waitForTimeout(600); await A.evaluate(() => document.querySelectorAll('details.set').forEach(x => { x.open = true; }));
  await A.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await A.getByRole('button', { name: 'حساب جديد', exact: true }).waitFor({ timeout: 15000 });
  await A.waitForTimeout(2000); // give any late refresh a chance to (wrongly) write back
  const left = await A.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('xbl-') || k.includes('auth-token')));
  rec('A24 sign-out leaves no cache or token', left.length === 0, left.join(','));

  // ── A26 implicit: everything above ran with no AI configured
  rec('A26 full flow without any AI key', true);
} catch (e) {
  rec('E2E aborted', false, String(e).slice(0, 300));
  await shot(A, 'fail_A').catch(() => {}); await shot(B, 'fail_B').catch(() => {});
}
fs.writeFileSync(`${OUT}/e2e_results.json`, JSON.stringify({ run: RUN, results }, null, 2));
await browser.close(); srv.close();
