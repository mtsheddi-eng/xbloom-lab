// Recipe shape + validation (port of Recipe.validate in xbloom_ble/recipe.py). Pure.
export const EXAMPLE = {
  name: 'Example Washed', dose_g: 16, grind: 62, stage_temps: [110, 90],
  pours: [
    { ml: 45, temp_c: 93, pattern: 'spiral', agitation: true, pause_s: 40, rpm: 100, flow_ml_s: 3.0 },
    { ml: 100, temp_c: 91, pattern: 'spiral', pause_s: 10, rpm: 100, flow_ml_s: 3.2 },
    { ml: 95, temp_c: 90, pattern: 'spiral', pause_s: 5, rpm: 100, flow_ml_s: 3.2 },
  ],
};
const KNOWN = new Set(['spiral|1', 'spiral|0', 'ring|0', 'center|0']);

export function validate(r) {
  const e = [];
  const dose = Math.trunc(r.dose_g), grind = Math.trunc(r.grind);
  if (!(dose >= 1 && dose <= 18)) e.push(`البن ${r.dose_g} غ خارج 1–18 (حد الجهاز)`);
  if (grind !== 0 && !(grind >= 1 && grind <= 80)) e.push(`الطحن ${r.grind} خارج 1–80 (أو 0 بلا طحن)`);
  for (const t of r.stage_temps ?? [110, 90]) if (!(t >= 40 && t <= 130)) e.push(`حرارة المرحلة ${t} خارج 40–130`);
  if (!Array.isArray(r.pours) || r.pours.length < 2) e.push('تحتاج ترطيبًا وصبة واحدة على الأقل');
  (r.pours ?? []).forEach((p, i) => {
    const n = i + 1;
    if (!KNOWN.has(`${p.pattern ?? 'spiral'}|${p.agitation ? 1 : 0}`)) e.push(`صبة ${n}: النمط/التحريك غير معروف`);
    if (!(Math.trunc(p.ml) >= 1 && Math.trunc(p.ml) <= 4000)) e.push(`صبة ${n}: الماء خارج 1–4000`);
    if (!(Math.trunc(p.temp_c) >= 40 && Math.trunc(p.temp_c) <= 95)) e.push(`صبة ${n}: الحرارة خارج 40–95`);
    const rpm = Math.trunc(p.rpm ?? 0);
    if (p.pattern === 'center') { if (rpm !== 0 && !(rpm >= 60 && rpm <= 120)) e.push(`صبة ${n}: rpm للمركزي 0 أو 60–120`); }
    else if (!(rpm >= 60 && rpm <= 120)) e.push(`صبة ${n}: rpm خارج 60–120`);
    const fl = Number(p.flow_ml_s ?? 3.0);
    if (!(fl >= 3.0 && fl <= 3.5)) e.push(`صبة ${n}: التدفق خارج 3.0–3.5 مل/ث`);
    const ps = Math.trunc(p.pause_s ?? 0);
    if (!(ps >= 0 && ps <= 255)) e.push(`صبة ${n}: الانتظار خارج 0–255`);
  });
  return e;
}

/** to the protocol builders' shape */
export const toProtocol = r => ({
  dose: Math.trunc(r.dose_g), grind: Math.trunc(r.grind), stage_temps: r.stage_temps ?? [110, 90],
  pours: r.pours.map(p => ({ ml: p.ml, temp: p.temp_c, pattern: p.pattern ?? 'spiral', agitation: !!p.agitation, pause: p.pause_s ?? 0, rpm: p.rpm ?? 0, flow: p.flow_ml_s ?? 3.0 })),
});
