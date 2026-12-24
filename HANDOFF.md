# HANDOFF — مختبر الإكسبلوم

- **الموقع:** https://mtsheddi-eng.github.io/xbloom-lab/ (gh-pages). **قاعدة البيانات:** Supabase `ltkbpczphmsshwdpavqw`.
- **الحالة الحالية وكل القرارات:** `docs/CURRENT.md` (الأحدث في الآخر). التسليم القديم: `docs/HANDOFF-2026-12-05.md`.
- **الكود:** `app/` (React + Vite + TS)، `app/src/machine` للاتصال المباشر بالجهاز، `supabase/functions` و`supabase/migrations`.
- **قواعد المالك:** أي شكل أو حركة جديدة = تصوّر أول، وما يتركب إلا بعد كلمته. الحركة تشتغل كاملة حتى مع «تقليل الحركة». الرئيسية بدون سحب. ما فيه تاريخ تحميص ولا عد أكواب. الصور ما تتعدل.
- **قبل النشر:** `npx tsc --noEmit`، `npx vitest run`، ثم البناء مع `XBL_BASE=/xbloom-lab/`.
