# xBloom Lab — مختبر الإكسبلوم

تطبيق PWA منزلي خاص لشخصين: محاصيل مشتركة، مكتبة وصفات، تأكيد التحضير وخصم المخزون، وتقييم مستقل لكل شخص. تطبيق شخصي غير رسمي وغير تابع لشركة xBloom.

## البنية
```
app/                     React + TypeScript + Vite + vite-plugin-pwa
  src/domain/            عقد الوصفة، التحقق الحتمي، اللصق، التصدير (بلا شبكة وبلا AI) + اختبارات
  src/lib/               Supabase، المتجر المشترك (Realtime + إعادة الجلب)، التوصيات بالكود، الصور
  src/screens/           الشاشات
  public/icons           الأيقونات المستخدمة (الأصل الكبير في tools/assets)
supabase/migrations/     الجداول، RLS، الدوال الذرية (تُطبق بالترتيب)
supabase/tests/          سيناريوهات قبول قاعدة البيانات (SQL داخل معاملة)
HANDOFF.md               الحالة، نتائج القبول، ما يلزم من المالك، الخطوة التالية
```

## التشغيل محليًا
```bash
cd app
cp .env.example .env.development   # ضع رابط المشروع والمفتاح العام (publishable)
npm install
npm run dev        # تطوير
npm test           # اختبارات محرك الوصفة
npm run build      # بناء الإنتاج في dist/
```

## متغيرات البيئة
| المتغير | المكان | سري؟ |
|---|---|---|
| `VITE_SUPABASE_URL` | `app/.env.*` أو Netlify env | لا |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `app/.env.*` أو Netlify env | لا (مفتاح عام، الحماية عبر RLS) |
| `XBLOOM_SESSION_KEY` | Supabase → Edge Functions → Secrets | **نعم** (المرحلة صفر) |
| `ANTHROPIC_API_KEY` | Supabase → Edge Functions → Secrets | **نعم** (اختياري، المرحلة 2) |

لا تضع service role key أو أي سر في الواجهة.

## قاعدة البيانات
طبّق ملفات `supabase/migrations` بالترتيب (`supabase db push` أو محرر SQL). لاختبار الأمان والمخزون: نفّذ `supabase/tests/rls_scenarios.sql` — كل صف يجب أن يكون `ok = true`، والمعاملة تُلغى في النهاية.

الدوال (RPC): `create_household`, `create_invite`, `revoke_invites`, `accept_invite`, `create_recipe`, `add_recipe_version`, `add_lot`, `adjust_stock`, `archive_lot`, `confirm_brew`, `cancel_brew`, `reverse_brew`.

## عقد الوصفة (schemaVersion 1)
```json
{ "schemaVersion": 1, "mode": "hot", "device": "xbloom_studio", "dripper": "omni_dripper_2",
  "doseG": 18, "brewWaterMl": 288, "iceG": 0, "postBrewWaterMl": 0, "grindSize": 62, "grindRpm": 80,
  "pours": [{ "volumeMl": 54, "temperatureC": 93, "flowMlS": 3.0, "pattern": "spiral", "pauseAfterS": 40 }] }
```
- `brewWaterMl` = ماء الجهاز فقط ويساوي مجموع الصبات بالضبط. الثلج والماء المضاف لا يدخلان الصبات.
- الجرعة الآمنة 5–18 غ (Omni Dripper 2). نطاقات API من README غير الرسمي وتعتبر «غير متحقق منها» حتى المرحلة صفر.
- الإصدارات ثابتة لا تُعدّل؛ كل تعديل = إصدار جديد مع سطر «ما تغيّر».
- اللصق يقبل JSON (camelCase أو snake_case) أو القالب النصي العربي/الإنجليزي، ولا يخمّن أي قيمة ناقصة.

## الـ adapter مع xBloom
لم يُبنَ بعد (المرحلة صفر). الجداول جاهزة: `xbloom_connections`, `xbloom_connection_secrets` (بلا سياسات — service role فقط), `external_recipe_mappings`, `sync_jobs`. التفاصيل في HANDOFF.md.

## اختبار على جهاز حقيقي
1. افتح الرابط في Safari على الآيفون → مشاركة → «إضافة إلى الشاشة الرئيسية». تأكد أن الاسم `xBloom Lab` والأيقونة الزيتونية بلا قص.
2. سجّل، أنشئ المنزل، أرسل الدعوة من الإعدادات. على الهاتف الثاني افتح الرابط، سجّل، انضم.
3. أضف محصولًا من هاتف وتأكد من ظهوره في الآخر (والتطبيق مفتوح، وبعد تعليقه والعودة).
4. الصق وصفة 18 غ/288 مل، حضّر، «تم التحضير» من الهاتفين لنفس التحضير — يجب أن يخصم مرة واحدة.
5. قيّم من الهاتفين — يظهر التقييمان منفصلين.
