# HANDOFF — xBloom Lab (آخر تحديث: 5 ديسمبر 2026)

## الوضع باختصار
- **المنجز في هذه الجلسة:** الأجزاء المستقلة عن xBloom (بطلب المالك): قاعدة البيانات + RLS + RPC ذرية، محرك الوصفة (تحقق/لصق/تصدير) مع اختبارات، واجهة PWA عربية RTL كاملة للمسارات الأساسية، الأيقونات والـ manifest.
- **لم يبدأ:** المرحلة صفر (ربط xBloom) والمرحلة الثانية (AI). لا يوجد أي ادعاء بإرسال إلى xBloom؛ زر «حضّر في الإكسبلوم» معطل ويظهر «غير مربوط».
- **النشر:** منشور على https://xbloom-lab.netlify.app (النشر من Claude عبر Netlify MCP مع `NODE_USE_ENV_PROXY=1`). Confirm email مطفأ (الدخول بكلمة مرور يعمل للعضوين).
- **اختبار حي:** `tools/e2e.mjs` — 18/18 ناجحة مرتين متتاليتين على قاعدة البيانات الحقيقية بهاتفين محاكيين. كشف وأصلح 3 أخطاء حقيقية: ورقة التقييم تختفي بعد التأكيد، بقاء كاش المستخدم بعد الخروج، وكتابة صامتة فوق تعديل الطرف الآخر إذا وصل تحديثه والنموذج مفتوح.

## الموارد
| المورد | المعرف |
|---|---|
| Supabase project | `xbloom-lab` — ref `ltkbpczphmsshwdpavqw` (eu-central-1، خطة مجانية، org الشاليه) |
| Netlify site | `xbloom-lab` — id `cce70ca4-42e6-4030-b525-12343dbd5e32` (الإنتاج عام، المعاينات تتطلب دخول الفريق) |
| xbloom-agent المرجعي | `denull0/xbloom-agent` commit `79e55c78bdb0448b695bcf62566866f0ffc4d604` (MIT) |

## إجراءات مطلوبة من المالك
0. ~~النشر~~ تم. ~~Confirm email~~ تم. ~~بيانات الاختبار~~ حُذفت (قاعدة البيانات فارغة وجاهزة).
1. **(قديم) النشر (اختر واحدًا):**
   - ارفع `xbloom-lab-site.zip` (محتوى `app/dist`) بالسحب والإفلات في Netlify → Projects → xbloom-lab → Deploys. يحتاج كمبيوتر.
   - أو اسمح بالنطاقات `api.netlify.com` و`mcp.netlify.com` في claude.ai → Settings → Capabilities، وأطلب من Claude النشر.
2. **إعدادات الدخول في Supabase** (Dashboard → Authentication):
   - URL Configuration: Site URL = `https://xbloom-lab.netlify.app`، وأضفه في Redirect URLs.
   - خادم البريد المدمج في Supabase يرسل غالبًا لأعضاء فريق المشروع فقط وبحد منخفض في الساعة — **بريد الزوجة لن يصله رمز**. أحد خيارين:
     - (الأسهل) Sign In / Providers → Email → عطّل «Confirm email»، واستخدما «كلمة مرور» في شاشة الدخول.
     - (المفضل في المواصفة) أضف SMTP مخصص (مثل Resend المجاني) **و**عدّل قالبي «Magic Link» و«Confirm signup» ليحتويا `{{ .Token }}` حتى يصل رمز من 6 أرقام. الرابط السحري وحده لا يصلح لأن iOS يفتحه في Safari لا في التطبيق المثبت.
3. **للمرحلة صفر:** الجهاز أمامك + الآيفونين + حساب xBloom. لن يُشغَّل الجهاز إلا بإجراء صريح منك.

## نتائج اختبارات القبول (القسم 17)
مصادر الدليل: `supabase/tests/rls_scenarios.sql` (28 فحصًا على قاعدة البيانات الحقيقية داخل معاملة تُلغى)، `app/src/domain/recipe.test.ts` (26 اختبار وحدة)، اختبار واجهة بـ Chrome على عرض 390px ببيانات وهمية (ليس دليلًا على الخدمة).

| ID | النتيجة | الملاحظة |
|---|---|---|
| A01 | ناجح (حي) | دعوة، انضمام بحساب واسم مستقل، رفض إعادة استخدام الرابط. |
| A02 | ناجح (حي) | حساب ثالث حقيقي عبر API: صفر صفوف من كل الجداول، جدول الأسرار 403، لا ملفات Storage. Realtime محكوم بنفس RLS. |
| A03 | ناجح جزئيًا (حي) | المحصول يظهر عند الطرف الآخر خلال أقل من ثانية. الاستئناف بعد تعليق iOS لم يُختبر على جهاز. |
| A04 | ناجح (حي) | تعديل متزامن لنفس الحقل يظهر «تم تعديل هذه البيانات من الطرف الآخر». |
| A05 | ناجح (حي) | |
| A06 | مؤجل | تحليل الصور مرحلة 2. الإدخال اليدوي يقبل الحقول الفارغة. |
| A07 | منفذ | تعريف محصول + عبوات مستقلة (`add_lot`)؛ لم يُختبر حيًّا. |
| A08 | ناجح | مجموع 288، نسبة 1:16. |
| A09 | ناجح | 20 غ مرفوض مع اقتراح، والحفظ معطل في الواجهة. |
| A10–A13, A21 | لم يختبر | تعتمد على المرحلة صفر. |
| A14 | ناجح (حي) | |
| A15 | ناجح (حي) | تأكيد متزامن من هاتفين: 250 ← 232 غ، خصم واحد. |
| A16 | ناجح جزئيًا | لا رصيد سالب، سؤال قبل التصفير. التزامن الفعلي مضمون بـ `FOR UPDATE` ولم يُختبر بطلبين متوازيين. |
| A17 | ناجح (حي) | |
| A18 | ناجح (حي) | إصدار 2 مع «الطحنة 62 ← 60». |
| A19 | ناجح بالتصميم | لا يوجد استدعاء AI في التطبيق أصلًا. التكرار الخارجي: مرحلة صفر. |
| A20, A26 | ناجح بالتصميم | كل المسارات تعمل بلا AI. |
| A22 | ناجح | الثلج منفصل عن الصبات. |
| A23 | منفذ، لم يختبر | كاش للقراءة + شريط «غير متصل» + رفض الحفظ دون اتصال. |
| A24 | ناجح (حي) | لا كاش ولا توكن بعد الخروج. |
| A25 | جزئي | التصدير منفذ. RTL على 390px بلا تجاوز أفقي (بيانات وهمية). الهواتف لم تُختبر. |
| A27 | ناجح (حي) | |
| A28 | ناجح (حي) | |
| A29 | ناجح | النواقص تُعرض ولا تُخمَّن؛ النص الحر يُرفض. |
| A30 | ناجح (حي) لكشف التكرار | |
| A31 | لم يختبر | الأيقونات جاهزة (عادية + maskable + apple-touch 180)؛ يحتاج تثبيتًا على الهاتفين. |

## ما الذي يأتي بعد ذلك (بالترتيب)
1. **المرحلة صفر — xBloom:** في `xbloom-agent` العمليات: `tuRecipeDelete.tuhtml` وإنشاء/تعديل وصفات بتشفير RSA، و`RecipeDetail.html` لجلب وصفة من رابط مشاركة (`share-h5.xbloom.com/?id=base64(tableId)`). الكود يبني رابط المشاركة من tableId — **يجب إثبات أنه يفتح في التطبيق الرسمي على الهاتفين** قبل الاعتماد عليه. ابنِ Edge Function `xbloom-adapter` (بدون MCP/LLM) تستخدم `xbloom_connections` و`xbloom_connection_secrets` (جدول بلا سياسات = service role فقط) و`sync_jobs` (idempotency_key فريد) و`external_recipe_mappings`. لاحظ: الكود المرجعي يشتق مفتاح AES من service role key؛ استخدم بدلًا منه سر `XBLOOM_SESSION_KEY` مستقلًا، وAES-GCM بدل CBC.
2. جدول توافق الحقول (`FIELD_SUPPORT` في `domain/recipe.ts` كلها `unverified` الآن).
3. المرحلة 2: Claude API خلف Edge Function بميزانية؛ قراءة الأكياس؛ قاعدة الأدلة (`sources`, `recipe_evidence` لم تُنشأ بعد).

## قرارات اتخذت
- التوجيه بـ hash (`#/…`) حتى يعمل في PWA على iOS بلا إعادة توجيه خادم.
- كل تعديل للمخزون عبر RPC فقط (صلاحيات أعمدة تمنع تعديل `remaining_g` مباشرة). حالة التحضير لا تتغير إلا عبر `confirm_brew`/`cancel_brew`/`reverse_brew`.
- `authorship` (`created_by`) يضبطه الخادم بـ trigger ولا يُقبل من العميل.
- حدود API مأخوذة من README غير الرسمي ومعلّمة «unverified»؛ حدود الجرعة الآمنة 5–18 غ أشد منها.
- المخزون المجهول = `null` (لا يُعرض رقم متخيل).

## تحديث — تحسينات الواجهة (5 ديسمبر 2026، المساء)
- أيقونات SVG موحدة (`app/src/ui/icons.tsx`) بدل كل الإيموجي، ورمز حبة بن مرسوم. الصور الرمزية = الحرف الأول من الاسم بنفس اللون للطرفين.
- النوافذ: عنوان ثابت وشريط حفظ ثابت (`Sheet footer`). إصلاح تداخل التاريخ/الوزن على iOS (`minmax(0,1fr)` + `appearance:none`).
- «محاصيلنا / وصفاتنا»، فلتر «وصفات <اسم الشريك>»، الأرشيف أيقونة صغيرة في الأعلى، الفلاتر تلتف بدل القص.
- إضافة محصول: صورة / لصق بيانات من مساعد خارجي (`domain/coffeeParse.ts` حتمي + اختبارات) / يدوي، الأساسيات أولًا و«تفاصيل إضافية».
- إضافة وصفة: 4 بطاقات، قالب الطلب يتضمن بيانات المحصول وإعداداتي وأدوات المنزل، تعرّف تلقائي (رابط / بيانات محصول / وصفة)، معاينة، إضافة محصول من نفس الصفحة، وسوم مقترحة، والتكرار يعرض «افتح الموجودة / احفظها كتجربة جديدة» بدل المنع.
- المختبر: خطوات نسخ/لصق مع اختيار المحصول والهدف، طلب قراءة الكيس، وقسم «المختبر الذكي» بالمزايا المخططة (لم تُلغَ).
- الدخول بكلمة مرور فقط (الرمز بالبريد معطل حتى ضبط SMTP: `CODE_ENABLED` في `Auth.tsx`).
- اختبارات: 30 وحدة، فحص بصري 375/390/430 فارغ وممتلئ (`tools/ui-visual.mjs`)، و19/19 حيًّا (`tools/e2e.mjs`) بما فيها رفع صورة الكيس وظهورها للشريك.
- بقايا اختبار: ملف صورة واحد (نسخة من أيقونة التطبيق) في مجلد منزل محذوف بـ Storage؛ لا يراه أحد بسبب RLS. حذفه يحتاج Storage API أو لوحة Supabase.
- شارة Netlify: تُطفأ من Project configuration → General → Powered by Netlify badge (لا توجد أداة لها هنا).

## تحديث — الربط مع xBloom (5 ديسمبر 2026، الليل)
**الاستضافة انتقلت:** رصيد Netlify المجاني للشهر انتهى ("account credit usage exceeded")، فصار النشر على GitHub Pages:
`https://mtsheddi-eng.github.io/xbloom-lab/` (المستودع `mtsheddi-eng/xbloom-lab`، الفرع `gh-pages` = ملفات البناء). البناء: `XBL_BASE=/xbloom-lab/ npm run build` ثم انسخ `dist/` + `.nojekyll` + `404.html` إلى `gh-pages`. رابط Netlify القديم يبقى على نسخة أقدم.

**الخادم:** Edge Function `xbloom` (`supabase/functions/xbloom/index.ts`)، مبنية على بروتوكول `denull0/xbloom-agent@79e55c7` (MIT) مباشرة بدون MCP/LLM.
- الإجراءات: `status` (و `check` حي)، `connect`، `disconnect`، `import` (عام، بدون حساب)، `sync`، `test`، `delete_test`.
- المصادقة: جلسة Supabase في كل طلب + عضوية المنزل. `verify_jwt=false` لأن المشروع يستخدم مفاتيح توقيع غير متماثلة؛ التحقق داخل الكود (`auth.getUser`).
- الجلسة: `{memberId, token}` مشفرة AES-256-GCM في `xbloom_connection_secrets` (بلا سياسات للعميل). المفتاح: `XBLOOM_SESSION_KEY` إن وُجد، وإلا HMAC مشتق من service role. كلمة المرور لا تُخزن ولا تُسجل.
- نموذجا الحساب: `household` (افتراضي، مشترك، يربطه المالك) و`personal` (لكل عضو). الإرسال يستخدم الخاص إن كان متصلًا وإلا حساب المنزل. تغيّر الحساب (بصمة memberId) يمسح الروابط القديمة.
- منع التكرار: مفتاح idempotency = `version:connection`، قفل عبر `sync_jobs` (sending خلال 90 ث)، حالة `unknown` عند انقطاع الشبكة ثم مصالحة بالبحث عن وصفة مطابقة قبل أي إنشاء جديد. لا يُعاد الإرسال إذا الوصفة موجودة في الحساب.
- التحقق: بعد الإنشاء نقرأ قائمة الوصفات ونقارن كل حقل (الاسم، البن، النسبة، الماء=البن×النسبة، الطحنة، السرعة، وكل صبة: الكمية/الحرارة/التدفق/النمط/الانتظار). `synced_verified` فقط إذا تطابق الكل. الرابط: `shareRecipeLink` الرسمي إن وُجد وإلا `share-h5.xbloom.com/?id=base64(tableId)`، ويُتحقق منه عبر `RecipeDetail`.
- غير مدعوم بعد: الاهتزاز قبل/بعد الصبة (نرسله مطفأ)، الماء الجانبي bypass (مطفأ؛ ماء ما بعد التقطير يضيفه المستخدم)، تشغيل الجهاز (لا يحدث أبدًا).

**ما اختُبر فعليًا:** الوصول لخوادم xBloom من الخادم، رفض تسجيل دخول خاطئ من xBloom نفسه، رفض الاستيراد لمعرّف غير موجود، رفض الطلبات بلا جلسة، CORS، وواجهات الربط/الحالة/الإرسال/الاستيراد (22/22 حي في `tools/e2e.mjs`).
**ما يحتاج حساب المالك الحقيقي:** الإعدادات ← «ربط حساب xBloom» ← «اختبار كامل». التقرير يُحفظ في `xbloom_connections.last_test` (جدول التوافق لكل حقل + الرابط). بعدها التأكد بالعين أن وصفة «xBloom Lab اختبار» ظهرت في تطبيق xBloom على الجوالين، وأن الرابط يفتحها.


## Reference-based recipe suggestions (2026-12-06)
- `app/src/domain/refEngine.ts` (+ tests): pure, local, no network/AI. References = the household's own saved structured recipes.
  Priority: same coffee (roaster label/site first) → same coffee other sources → similar coffees (origin, process, roast, variety,
  region, altitude, flavour families) → general rules. Ranked by match × reliability × the user's own ratings (partner's weigh less).
  Adapts to dose (prefs), goal chips, the base recipe's last tasting descriptors, and clamps to machine ranges.
- UI: «اقتراح من المراجع» tile in Add Recipe (default when opened from a coffee), button in Lab, source chips in «حفظ رابط».
  Saved as `fork` (parent = base reference) or `manual`, `source_label='مقترح من المراجع'`, explanation stored on the version.
- No automatic searching of xBloom Collective: xBloom's terms prohibit crawling/scraping, so references only enter via links the user saves.
- `xbl-probe` edge function is a retired stub (returns 410); can be deleted from the dashboard.
