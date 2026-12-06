import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { coffeeTemplate } from '../domain/coffeeParse';
import { DESCRIPTORS, VERDICT_SCORE } from '../lib/insights';
import { Avatar, Field, copyText, go, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { useTemplate } from './Recipes';
import { GOALS } from '../domain/refEngine';


/** Lab tab. Works fully without AI today; the smart lab (spec §8/§12) stays planned, not dropped. */
export function LabScreen() {
  const d = useStore();
  const toast = useToast();
  const tpl = useTemplate();
  const coffees = d.coffees.filter(c => !c.archived_at);
  const [coffee, setCoffee] = useState(coffees[0]?.id ?? '');
  const [goal, setGoal] = useState('متوازنة');

  const findings = useMemo(() => {
    const out: { uid: string; text: string }[] = [];
    for (const m of d.members) {
      const mine = d.tastings.filter(t => t.user_id === m.user_id);
      if (mine.length < 3) continue; // no rules from one cup
      const counts = Object.fromEntries(DESCRIPTORS.map(x => [x, mine.filter(t => t.descriptors.includes(x)).length]));
      const top = Object.entries(counts).filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1])[0];
      if (top) out.push({ uid: m.user_id, text: `يتكرر وصف «${top[0]}» في ${top[1]} من ${mine.length} تقييمات.` });
      const ratios: number[] = [];
      for (const t of mine.filter(t => t.verdict === 'great')) {
        const b = d.brews.find(x => x.id === t.brew_session_id); const v = b && d.versions.find(x => x.id === b.recipe_version_id);
        if (v) ratios.push(v.params.brewWaterMl / v.params.doseG);
      }
      if (ratios.length >= 2) out.push({ uid: m.user_id, text: `الوصفات الممتازة بنسبة بين 1:${Math.min(...ratios).toFixed(1)} و1:${Math.max(...ratios).toFixed(1)} (${ratios.length} تجارب).` });
      const avg = mine.reduce((s, t) => s + VERDICT_SCORE[t.verdict], 0) / mine.length;
      if (avg >= 2.5) out.push({ uid: m.user_id, text: `أغلب تجاربه ناجحة (${mine.filter(t => t.verdict === 'great').length} ممتازة من ${mine.length}).` });
    }
    return out;
  }, [d]);

  return (<>
    <div className="topbar"><h1>المختبر</h1></div>

    <div className="card stack">
      <div className="row"><I.Flask size={22} style={{ color: 'var(--primary)' }} /><h3 style={{ margin: 0 }}>وصفة جديدة لمحصولك</h3></div>
      <Field label="المحصول">
        <select value={coffee} onChange={e => setCoffee(e.target.value)}>
          <option value="">بدون محصول محدد</option>
          {coffees.map(c => <option key={c.id} value={c.id}>{c.name}{c.roaster ? ` — ${c.roaster}` : ''}</option>)}
        </select>
      </Field>
      <div>
        <div className="muted small" style={{ marginBottom: 6 }}>الهدف</div>
        <div className="chips" style={{ margin: 0 }}>{GOALS.map(g => <button key={g} className="chip" aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}</div>
      </div>
      <button className="btn primary block" disabled={!coffee} onClick={() => go(`recipes/new?coffee=${coffee}&mode=ref&goal=${encodeURIComponent(goal)}`)}><I.Flask size={18} />اقتراح من المراجع</button>
      <p className="small muted" style={{ margin: 0 }}>من وصفات المحمصة المحفوظة، ثم وصفاتكم لنفس المحصول ولمحاصيل مشابهة، مع تقييماتكم. فوري وبدون ذكاء اصطناعي.</p>
      <div className="muted small" style={{ marginTop: 4 }}>أو اطلبها من مساعدك:</div>
      <div className="steps">
        <div className="step"><div className="grow"><b>انسخ الطلب</b><div className="small muted">فيه المحصول وهدفك وإعداداتك ({d.prefs.doseG} غ / {d.prefs.brewWaterMl} مل) وحدود الجهاز.</div></div></div>
        <div className="step"><div className="grow"><b>أرسله لـ ChatGPT أو Claude</b></div></div>
        <div className="step"><div className="grow"><b>الصق الرد في «إضافة وصفة»</b><div className="small muted">نتحقق من كل قيمة قبل الحفظ.</div></div></div>
      </div>
      <div className="grid2">
        <button className="btn" onClick={async () => { await copyText(tpl(coffee || undefined, goal)); toast('تم نسخ الطلب'); }}><I.Copy size={18} />نسخ الطلب</button>
        <button className="btn" onClick={() => go(`recipes/new${coffee ? `?coffee=${coffee}` : ''}`)}><I.Clipboard size={18} />لصق الرد</button>
      </div>
    </div>

    <div className="card stack">
      <div className="row"><I.Camera size={22} style={{ color: 'var(--primary)' }} /><h3 style={{ margin: 0 }}>قراءة كيس جديد</h3></div>
      <p className="muted small" style={{ margin: 0 }}>انسخ طلب القراءة وأرسله مع صورة الكيس لمساعدك، ثم الصق الرد في «محصول جديد».</p>
      <div className="grid2">
        <button className="btn" onClick={async () => { await copyText(coffeeTemplate()); toast('تم نسخ طلب القراءة'); }}><I.Copy size={18} />نسخ طلب القراءة</button>
        <button className="btn" onClick={() => go('coffees?add=1')}><I.Plus size={18} />محصول جديد</button>
      </div>
    </div>

    <div className="section-t">اكتشافاتنا</div>
    {findings.length === 0
      ? <div className="card flat muted small">تظهر هنا الأنماط بعد ما تتكرر التجارب (3 تقييمات على الأقل لكل واحد). ما نطلع قاعدة من كوب واحد.</div>
      : findings.map((f, i) => <div key={i} className="card flat row" style={{ gap: 10 }}><Avatar p={d.profileOf(f.uid)} /><span className="small grow">{f.text}</span></div>)}

    <div className="section-t">المختبر الذكي</div>
    <div className="card flat stack">
      <div className="row between"><span className="row"><I.Sparkle size={20} style={{ color: 'var(--primary)' }} /><b>قيد التجهيز</b></span><span className="tag">غير مفعّل</span></div>
      <ul className="small muted" style={{ margin: 0, paddingInlineStart: 18, lineHeight: 1.9 }}>
        <li>قراءة صورة الكيس مباشرة وتعبئة المحصول</li>
                <li>تفسير نتيجة التذوق واقتراح تعديل متغير واحد</li>
        <li>مقارنة وصفتين واكتشافات أعمق من تقييماتكم</li>
      </ul>
      <p className="small muted" style={{ margin: 0 }}>اختياري وبميزانية شهرية واضحة؛ كل شي ثاني يشتغل بدونه.</p>
    </div>
  </>);
}
