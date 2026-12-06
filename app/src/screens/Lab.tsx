import { useMemo, useState } from 'react';
import { useStore } from '../lib/store';
import { coffeeTemplate } from '../domain/coffeeParse';
import { DESCRIPTORS, VERDICT_SCORE } from '../lib/insights';
import { Avatar, Seg, Sheet, copyText, go, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { useTemplate } from './Recipes';
import { Thumb } from './Coffees';
import { GOALS, type Goal } from '../domain/refEngine';
import { SAFE } from '../domain/recipe';
import { useLabEnabled } from '../lib/lab';

/** Lab: one clear flow (coffee → amount → taste → recipe), everything else one tap away. */
export function LabScreen() {
  const d = useStore();
  const toast = useToast();
  const tpl = useTemplate();
  const coffees = d.coffees.filter(c => !c.archived_at);
  const [coffee, setCoffee] = useState(coffees[0]?.id ?? '');
  const [dose, setDose] = useState(d.prefs.doseG);
  const [goal, setGoal] = useState<Goal>('متوازنة');
  const labOn = useLabEnabled();
  const [brew, setBrew] = useState<'hot' | 'iced'>(d.prefs.mode);
  const [strength, setStrength] = useState('0');
  const [askOpen, setAskOpen] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const ratio = d.prefs.brewWaterMl / d.prefs.doseG;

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

  const okDose = dose >= SAFE.doseG.min && dose <= SAFE.doseG.max;
  const step = (k: number) => setDose(x => Math.min(SAFE.doseG.max, Math.max(SAFE.doseG.min, Math.round((Number.isFinite(x) ? x : d.prefs.doseG) + k))));

  return (<>
    <div className="topbar"><h1>المختبر</h1></div>

    <div className="card stack lab-main">
      <div>
        <div className="row between"><h3 style={{ margin: 0 }}>وصفة لمحصولك</h3>{labOn && <span className="tag ok"><I.Sparkle size={14} />المختبر الذكي</span>}</div>
        <p className="small muted" style={{ margin: '4px 0 0' }}>من وصفات المحمصة المحفوظة وتجاربكم وتقييماتكم.</p>
      </div>

      <div className="lab-step"><span className="n">1</span><b>المحصول</b></div>
      {coffees.length === 0
        ? <button className="btn" onClick={() => go('coffees?add=1')}><I.Plus size={18} />أضف أول محصول</button>
        : <div className="hscroll lab-coffees" role="radiogroup" aria-label="المحصول">
            {coffees.map(c => <button key={c.id} role="radio" aria-checked={coffee === c.id} className="lab-coffee" onClick={() => setCoffee(c.id)}>
              <Thumb c={c} size="xs" /><span className="ellipsis" dir="auto">{c.name.replace(/\s*\(.*?\)\s*/g, ' ').trim()}</span>
            </button>)}
          </div>}

      <div className="lab-step"><span className="n">2</span><b>كمية البن</b></div>
      <div className="lab-dose">
        <button type="button" className="icon-btn soft" aria-label="أقل" onClick={() => step(-1)}><I.Minus /></button>
        <div className="center"><b className="num big">{Number.isFinite(dose) ? dose : '—'}</b><span className="small muted"> غ</span>
          <div className="small muted">{okDose ? <>نحو <span className="num">{Math.round(dose * ratio)}</span> مل ماء</> : `بين ${SAFE.doseG.min} و${SAFE.doseG.max} غ`}</div></div>
        <button type="button" className="icon-btn soft" aria-label="أكثر" onClick={() => step(1)}><I.Plus /></button>
      </div>

      <div className="lab-step"><span className="n">3</span><b>الطعم</b></div>
      <div className="grid2">
        <Seg value={brew} onChange={setBrew} options={[['hot', 'حار'], ['iced', 'بارد']]} />
        <Seg value={strength} onChange={setStrength} options={[['-1', 'أخف'], ['0', 'عادي'], ['1', 'أقوى']]} />
      </div>
      <div className="chips" style={{ margin: 0 }}>{GOALS.map(g => <button key={g} className="chip" aria-pressed={goal === g} onClick={() => setGoal(g)}>{g}</button>)}</div>

      <button className="btn primary block big" disabled={!coffee || !okDose}
        onClick={() => go(`recipes/new?coffee=${coffee}&mode=ref&dose=${dose}&brew=${brew}&str=${strength}&goal=${encodeURIComponent(goal)}`)}>
        <I.Flask size={20} />اصنع الوصفة
      </button>
    </div>

    <div className="tiles">
      <button className="tile" onClick={() => setBagOpen(true)}><I.Camera size={22} />كيس جديد<small>اقرأ بياناته وأضفه</small></button>
      <button className="tile" onClick={() => setAskOpen(true)}><I.Wand size={22} />اسأل مساعدك<small>ChatGPT أو Claude</small></button>
    </div>

    <div className="section-t">اكتشافاتنا</div>
    {findings.length === 0
      ? <div className="card flat muted small">تظهر هنا الأنماط بعد ما تتكرر التجارب (3 تقييمات على الأقل لكل واحد).</div>
      : findings.map((f, i) => <div key={i} className="card flat row" style={{ gap: 10 }}><Avatar p={d.profileOf(f.uid)} /><span className="small grow">{f.text}</span></div>)}

    <Sheet open={askOpen} onClose={() => setAskOpen(false)} title="اسأل مساعدك">
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>الطلب فيه المحصول والكمية والطعم، ونقطة البداية من مراجعكم، وحدود الجهاز.</p>
        <div className="steps">
          <div className="step"><div className="grow"><b>انسخ الطلب</b></div></div>
          <div className="step"><div className="grow"><b>أرسله لـ ChatGPT أو Claude</b></div></div>
          <div className="step"><div className="grow"><b>الصق الرد في «إضافة وصفة»</b><div className="small muted">نتحقق من كل قيمة قبل الحفظ.</div></div></div>
        </div>
        <div className="grid2">
          <button className="btn primary" onClick={async () => { await copyText(tpl(coffee || undefined, goal, okDose ? dose : undefined)); toast('تم نسخ الطلب'); }}><I.Copy size={18} />نسخ الطلب</button>
          <button className="btn" onClick={() => go(`recipes/new?mode=paste${coffee ? `&coffee=${coffee}` : ''}`)}><I.Clipboard size={18} />لصق الرد</button>
        </div>
      </div>
    </Sheet>

    <Sheet open={bagOpen} onClose={() => setBagOpen(false)} title="كيس جديد">
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{labOn ? 'صوّر الكيس من «محصول جديد» ونعبّي البيانات تلقائيًا، أو اكتبها بنفسك.' : 'اكتب البيانات بنفسك، أو انسخ طلب القراءة وأرسله مع صورة الكيس لمساعدك ثم الصق الرد.'}</p>
        <div className="grid2">
          <button className="btn primary" onClick={() => go('coffees?add=1')}><I.Plus size={18} />محصول جديد</button>
          <button className="btn" onClick={async () => { await copyText(coffeeTemplate()); toast('تم نسخ طلب القراءة'); }}><I.Copy size={18} />طلب القراءة</button>
        </div>
      </div>
    </Sheet>
  </>);
}
