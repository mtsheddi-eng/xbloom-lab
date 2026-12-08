// Deterministic parsing of pasted recipes (JSON or the standard text template). No AI.
// Never invents a value: anything not found is reported in `missing`.
import type { BrewMode, Pour, PourPattern, RecipeParams } from './recipe';

export interface ParseResult {
  ok: boolean;
  format: 'json' | 'text' | 'unknown';
  params: Partial<Omit<RecipeParams, 'pours'>> & { pours?: Partial<Pour>[] };
  title?: string;
  missing: string[];
  notes: string[];
}

const ALIASES: Record<string, string> = {
  dose: 'doseG', dose_g: 'doseG', dosegrams: 'doseG', coffee_g: 'doseG', coffeeg: 'doseG',
  brew_water_ml: 'brewWaterMl', water_ml: 'brewWaterMl', hot_water_ml: 'brewWaterMl', hotwaterml: 'brewWaterMl', hot_water: 'brewWaterMl', hotwater: 'brewWaterMl', waterml: 'brewWaterMl', water: 'brewWaterMl', brewwater: 'brewWaterMl', brewwaterml: 'brewWaterMl',
  ice_g: 'iceG', ice: 'iceG', iceg: 'iceG', ice_grams: 'iceG', icegrams: 'iceG', ice_ml: 'iceG', iceml: 'iceG',
  post_brew_water_ml: 'postBrewWaterMl', bypass_ml: 'postBrewWaterMl', postbrewwaterml: 'postBrewWaterMl', bypassml: 'postBrewWaterMl',
  grind_size: 'grindSize', grind: 'grindSize', grindsize: 'grindSize',
  grind_rpm: 'grindRpm', rpm: 'grindRpm', grindrpm: 'grindRpm',
  schema_version: 'schemaVersion', schemaversion: 'schemaVersion',
  rinse: 'rinse', rinse_ml: 'rinse', rinseml: 'rinse', filter_rinse: 'rinse', filterrinse: 'rinse', rinse_water_ml: 'rinse', rinsewaterml: 'rinse',
  mode: 'mode', device: 'device', dripper: 'dripper', pours: 'pours', name: 'title', title: 'title',
};
const POUR_ALIASES: Record<string, keyof Pour> = {
  volume_ml: 'volumeMl', volume: 'volumeMl', volumeml: 'volumeMl', ml: 'volumeMl', water: 'volumeMl',
  temperature_c: 'temperatureC', temperature: 'temperatureC', temp: 'temperatureC', temperaturec: 'temperatureC',
  flow_rate: 'flowMlS', flow: 'flowMlS', flow_ml_s: 'flowMlS', flowmls: 'flowMlS', flowrate: 'flowMlS',
  pattern: 'pattern',
  pause_seconds: 'pauseAfterS', pause: 'pauseAfterS', pause_after_s: 'pauseAfterS', pauseafters: 'pauseAfterS', wait: 'pauseAfterS',
};
const RINSE_RE = /rinse|pre-?wet|ترطيب الفلتر|شطف|غسل الفلتر/i;
const norm = (k: string) => k.trim().toLowerCase().replace(/[\s-]/g, '_');
const key = (k: string) => ALIASES[norm(k)] ?? ALIASES[norm(k).replace(/_/g, '')] ?? k;
const pkey = (k: string) => POUR_ALIASES[norm(k)] ?? POUR_ALIASES[norm(k).replace(/_/g, '')] ?? (k as keyof Pour);

/** Arabic-Indic digits and decimal comma → ASCII */
export function asciiDigits(s: string): string {
  return s.replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.').replace(/٬/g, '');
}

function extractJson(text: string): unknown | undefined {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = fence ? [fence[1]] : [];
  const start = text.indexOf('{');
  if (start >= 0) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) { candidates.push(text.slice(start, i + 1)); break; } }
    }
  }
  for (const c of candidates) { try { return JSON.parse(c); } catch { /* try next */ } }
  return undefined;
}

const toNum = (v: unknown): number | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') { const m = asciiDigits(v).match(/-?\d+(?:\.\d+)?/); if (m) return Number(m[0]); }
  return undefined;
};
const PATTERN_WORDS: Record<string, PourPattern> = {
  spiral: 'spiral', 'حلزوني': 'spiral', 'حلزوني‌': 'spiral', circular: 'circular', circle: 'circular', 'دائري': 'circular',
  centered: 'centered', center: 'centered', centre: 'centered', 'مركزي': 'centered', 'وسط': 'centered',
};
const toPattern = (v: unknown): PourPattern | undefined => typeof v === 'string' ? PATTERN_WORDS[v.trim().toLowerCase()] : undefined;
const toMode = (v: unknown): BrewMode | undefined => {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (['hot', 'حار', 'ساخن'].includes(s)) return 'hot';
  if (['iced', 'ice', 'cold', 'بارد', 'مثلج'].includes(s)) return 'iced';
  return undefined;
};

function fromObject(o: Record<string, unknown>): ParseResult {
  const params: ParseResult['params'] = {};
  const notes: string[] = [];
  let title: string | undefined;
  for (const [k0, v] of Object.entries(o)) {
    const k = key(k0);
    switch (k) {
      case 'title': if (typeof v === 'string') title = v; break;
      case 'schemaVersion': params.schemaVersion = toNum(v) as 1; break;
      case 'mode': params.mode = toMode(v); if (v && !params.mode) notes.push(`نوع تحضير غير مفهوم: ${String(v)}`); break;
      case 'device': if (typeof v === 'string' && /studio/i.test(v)) params.device = 'xbloom_studio'; else if (v) { (params as Record<string, unknown>).device = v; } break;
      case 'dripper': if (typeof v === 'string' && /omni/i.test(v)) params.dripper = 'omni_dripper_2'; else if (v) { (params as Record<string, unknown>).dripper = v; } break;
      case 'doseG': case 'brewWaterMl': case 'iceG': case 'postBrewWaterMl': case 'grindSize': case 'grindRpm':
        (params as Record<string, unknown>)[k] = toNum(v); break;
      case 'pours':
        if (Array.isArray(v)) params.pours = v.filter(p => {
          // a filter rinse is a separate xBloom recipe for us — never a pour of the coffee recipe
          const isRinse = p && typeof p === 'object' && Object.values(p as Record<string, unknown>).some(x => typeof x === 'string' && RINSE_RE.test(x));
          if (isRinse) notes.push('حذفنا صبة «ترطيب الفلتر» من الرد: تسويها بوصفة مستقلة في xBloom وما تدخل في ماء الوصفة.');
          return !isRinse;
        }).map(p => {
          const out: Partial<Pour> = {};
          if (p && typeof p === 'object') for (const [pk0, pv] of Object.entries(p as Record<string, unknown>)) {
            const pk = pkey(pk0);
            if (pk === 'pattern') out.pattern = toPattern(pv) ?? (pv as PourPattern);
            else if (pk in POUR_LABELS) (out as Record<string, unknown>)[pk] = toNum(pv);
            else notes.push(`حقل صبة غير معروف تم تجاهله: ${pk0}`);
          }
          return out;
        });
        break;
      case 'rinse': notes.push('تجاهلنا «ترطيب الفلتر» في الرد: ما يدخل في الوصفة ولا في حساب الماء.'); break;
      default:
        if (!['explanation', 'goal', 'notes', 'reason'].includes(norm(k0))) notes.push(`حقل غير معروف تم تجاهله: ${k0}`);
    }
  }
  if (params.schemaVersion === undefined) params.schemaVersion = 1; // the only contract we accept; validated later
  return finish({ ok: true, format: 'json', params, title, missing: [], notes });
}
const POUR_LABELS = { volumeMl: 1, temperatureC: 1, flowMlS: 1, pauseAfterS: 1 } as const;

// ───────────── text template (Arabic or English) ─────────────
const LINE_FIELDS: { re: RegExp; k: keyof RecipeParams | 'title' }[] = [
  { re: /^(?:اسم الوصفة|الوصفة|الاسم|recipe|name|title)\s*[:：]\s*(.+)$/i, k: 'title' },
  { re: /^(?:النوع|نوع التحضير|mode|type)\s*[:：]\s*(.+)$/i, k: 'mode' },
  { re: /^(?:البن|كمية البن|الجرعة|dose|coffee)\s*[:：]\s*(.+)$/i, k: 'doseG' },
  { re: /^(?:ماء التحضير|الماء الحار|ماء حار|الماء|hot water|water|brew water)(?:\s*\([^)]*\))?\s*[:：]\s*(.+)$/i, k: 'brewWaterMl' },
  { re: /^(?:الثلج|ثلج|ice)(?:\s*\([^)]*\))?\s*[:：]\s*(.+)$/i, k: 'iceG' },
  { re: /^(?:ماء بعد التقطير|الماء المضاف|bypass|post[- ]brew water)\s*[:：]\s*(.+)$/i, k: 'postBrewWaterMl' },
  { re: /^(?:الطحنة|درجة الطحن|grind(?: size)?)\s*[:：]\s*(.+)$/i, k: 'grindSize' },
  { re: /^(?:سرعة المطحنة|rpm|grind rpm|grinder rpm)\s*[:：]\s*(.+)$/i, k: 'grindRpm' },
];

function fromText(text: string): ParseResult {
  const params: ParseResult['params'] = { schemaVersion: 1 };
  const notes: string[] = [];
  let title: string | undefined;
  const pours: Partial<Pour>[] = [];
  const lines = asciiDigits(text).split(/\r?\n/).map(l => l.replace(/^[\s>*•\-–]+/, '').trim()).filter(Boolean);
  let matched = 0;
  for (const line of lines) {
    const f = LINE_FIELDS.find(x => x.re.test(line));
    if (f) {
      matched++;
      const val = line.match(f.re)![1].trim();
      if (f.k === 'title') title = val;
      else if (f.k === 'mode') params.mode = toMode(val.split(/\s/)[0]);
      else (params as Record<string, unknown>)[f.k] = toNum(val);
      continue;
    }
    if (RINSE_RE.test(line)) { notes.push('تجاهلنا سطر «ترطيب الفلتر»: ما يدخل في الوصفة ولا في حساب الماء.'); continue; }
    // pour line: "1) 54 مل، 93°م، 3.0 مل/ث، حلزوني، انتظار 40 ث" or "Pour 1: 54ml, 93C, 3.0ml/s, spiral, pause 40s"
    const pm = line.match(/^(?:(?:الصبة|صبة|pour)\s*)?(\d+)\s*[).:：\-]\s*(.+)$/i);
    if (pm && /(مل|ml)/i.test(pm[2])) {
      matched++;
      const body = pm[2];
      const p: Partial<Pour> = {};
      const vol = body.match(/(\d+(?:\.\d+)?)\s*(?:مل|ml)(?!\s*\/)/i); if (vol) p.volumeMl = Number(vol[1]);
      const tmp = body.match(/(\d+(?:\.\d+)?)\s*(?:°\s*[cم]?|درجة|c\b|م\b)/i); if (tmp) p.temperatureC = Number(tmp[1]);
      const flw = body.match(/(\d+(?:\.\d+)?)\s*(?:مل\s*\/\s*ث|ml\s*\/\s*s)/i); if (flw) p.flowMlS = Number(flw[1]);
      const pat = Object.keys(PATTERN_WORDS).find(w => body.toLowerCase().includes(w)); if (pat) p.pattern = PATTERN_WORDS[pat];
      const pau = body.match(/(?:انتظار|pause|wait)\s*(\d+(?:\.\d+)?)/i); if (pau) p.pauseAfterS = Number(pau[1]);
      else if (/(?:بدون انتظار|no pause)/i.test(body)) p.pauseAfterS = 0;
      pours.push(p);
    }
  }
  if (pours.length) params.pours = pours;
  if (!matched) return { ok: false, format: 'unknown', params: {}, missing: [], notes: ['لم أتعرف على الصيغة. استخدم قالب الطلب أو JSON.'] };
  return finish({ ok: true, format: 'text', params, title, missing: [], notes });
}

const REQUIRED: (keyof RecipeParams)[] = ['mode', 'doseG', 'brewWaterMl', 'grindSize', 'grindRpm', 'pours'];
const POUR_REQ: (keyof Pour)[] = ['volumeMl', 'temperatureC', 'flowMlS', 'pattern', 'pauseAfterS'];
export const FIELD_AR: Record<string, string> = {
  mode: 'نوع التحضير', doseG: 'كمية البن', brewWaterMl: 'ماء التحضير', grindSize: 'درجة الطحن', grindRpm: 'سرعة المطحنة', pours: 'الصبات',
  volumeMl: 'الكمية', temperatureC: 'الحرارة', flowMlS: 'التدفق', pattern: 'النمط', pauseAfterS: 'الانتظار',
};

function finish(r: ParseResult): ParseResult {
  const p = r.params;
  if (p.iceG === undefined) p.iceG = 0;                 // absent ice = none (not an invented value)
  if (p.postBrewWaterMl === undefined) p.postBrewWaterMl = 0;
  if (!p.device) p.device = 'xbloom_studio';
  if (!p.dripper) p.dripper = 'omni_dripper_2';
  const poursTotal = (p.pours ?? []).every(x => typeof x.volumeMl === 'number') ? (p.pours ?? []).reduce((a, x) => a + (x.volumeMl as number), 0) : NaN;
  if (p.mode === 'iced' && typeof p.brewWaterMl === 'number' && (p.iceG ?? 0) > 0 && Math.abs(poursTotal + (p.iceG as number) - p.brewWaterMl) <= 1 && Math.abs(poursTotal - p.brewWaterMl) > 1) {
    r.notes.push(`الماء اللي كتبه المساعد (${p.brewWaterMl} مل) كان يشمل الثلج؛ اعتبرنا ماء الجهاز مجموع الصبات ${poursTotal} مل والثلج ${p.iceG} غ.`);
    p.brewWaterMl = poursTotal;
  }
  if (p.mode === 'iced' && !((p.iceG ?? 0) > 0)) r.notes.push('وصفة باردة بدون كمية ثلج — راجع الرد أو أضف الثلج قبل الحفظ.');
  for (const k of REQUIRED) if (p[k] === undefined || (k === 'pours' && !p.pours?.length)) r.missing.push(k);
  (p.pours ?? []).forEach((x, i) => POUR_REQ.forEach(k => { if (x[k] === undefined) r.missing.push(`pours.${i}.${k}`); }));
  return r;
}

export function parseRecipe(text: string): ParseResult {
  const t = text.trim();
  if (!t) return { ok: false, format: 'unknown', params: {}, missing: [], notes: ['النص فارغ.'] };
  const j = extractJson(t);
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    const o = j as Record<string, unknown>;
    // tolerate {"recipe": {...}}
    const inner = (o.recipe && typeof o.recipe === 'object') ? { ...(o.recipe as object), title: o.title ?? o.name ?? (o.recipe as Record<string, unknown>).title } as Record<string, unknown> : o;
    return fromObject(inner);
  }
  return fromText(t);
}

export function missingLabel(path: string): string {
  const m = path.match(/^pours\.(\d+)\.(\w+)$/);
  if (m) return `الصبة ${Number(m[1]) + 1}: ${FIELD_AR[m[2]] ?? m[2]}`;
  return FIELD_AR[path] ?? path;
}

export interface TemplateCoffee {
  name: string; roaster?: string | null; country?: string | null; region?: string | null; variety?: string | null;
  process?: string | null; roast_level?: string | null; altitude?: string | null; flavor_notes?: string[]; roastAgeDays?: number | null;
}
/** Prompt the user copies to ChatGPT/Claude so the answer pastes back cleanly. Includes coffee + personal defaults. */
function refLines(r: { label: string; params: RecipeParams }): string {
  const p = r.params;
  const pours = p.pours.map((x, i) => `${i + 1}) ${x.volumeMl} مل، ${x.temperatureC}°م، ${x.flowMlS} مل/ث، ${x.pattern}، انتظار ${x.pauseAfterS} ث`).join('\n');
  return `نقطة البداية (${r.label}، من وصفاتنا المحفوظة): ${p.mode === 'iced' ? `بارد، ${p.brewWaterMl} مل ماء حار + ${p.iceG} غ ثلج، ` : ''}الطحنة ${p.grindSize}، سرعة المطحنة ${p.grindRpm}\n${pours}\nانطلق منها، وعدّل فقط إذا عندك سبب واضح للهدف المطلوب.\n\n`;
}

export interface TemplateCtx {
  coffee?: string | TemplateCoffee; doseG?: number; brewWaterMl?: number; iceG?: number; iceShare?: number; mode?: BrewMode; goal?: string; strength?: -1 | 0 | 1; note?: string;
  filter?: string | null; water?: string | null; reference?: { label: string; params: RecipeParams };
}
const STRENGTH_AR = { '-1': 'أخف من المعتاد', '0': 'عادية', '1': 'أقوى من المعتاد' } as const;
const r1 = (n: number) => Math.round(n * 10) / 10;

export function requestTemplate(ctx?: TemplateCtx): string {
  const c = typeof ctx?.coffee === 'string' ? { name: ctx.coffee } as TemplateCoffee : ctx?.coffee;
  const coffeeLines = c ? [
    `المحصول: ${c.name}`,
    c.roaster && `المحمصة: ${c.roaster}`,
    (c.country || c.region) && `المنشأ: ${[c.country, c.region].filter(Boolean).join(' — ')}`,
    c.variety && `السلالة: ${c.variety}`,
    c.process && `المعالجة: ${c.process}`,
    c.roast_level && `درجة التحميص: ${c.roast_level}`,
    c.altitude && `الارتفاع: ${c.altitude}`,
    c.flavor_notes?.length && `الإيحاءات: ${c.flavor_notes.join('، ')}`,
    c.roastAgeDays != null && `عمر التحميص: ${c.roastAgeDays} يوم`,
  ].filter(Boolean).join('\n') + '\n' : '';
  const iced = ctx?.mode === 'iced';
  const fixedSplit = iced && ctx?.iceShare != null && ctx?.brewWaterMl != null && ctx?.iceG != null;
  const dose = ctx?.doseG ?? 18, hotWater = ctx?.brewWaterMl ?? 288;
  const cup = iced ? (ctx?.brewWaterMl ?? 173) + (ctx?.iceG ?? 115) : hotWater;
  // iced: only the totals are given. The split between hot water and ice is the assistant's call; the example below is only the format.
  const exWater = iced ? Math.round(cup * 0.55) : hotWater, exIce = iced ? cup - exWater : 0;
  const amount = iced
    ? `النوع: بارد — Japanese iced / flash brew: الجهاز يصب ماء حار مباشرة على ثلج في السيرفر
البن: ${dose} غ
الكوب كامل (ماء حار + ثلج): ${cup} مل
${fixedSplit ? `توزيع الماء الحار والثلج: ${ctx?.brewWaterMl} مل ماء حار + ${ctx?.iceG} غ ثلج (الثلج ${Math.round((ctx?.iceShare ?? 0) * 100)}٪ من الكوب). هذا التوزيع ثابت، لا تغيّره.` : 'توزيع الماء الحار والثلج: أنت تقرره، ما أفرض عليك نسبة.'}`
    : `النوع: حار
البن: ${dose} غ
ماء التحضير: ${hotWater} مل (النسبة 1:${r1(hotWater / dose)})`;
  const icedRules = iced ? `
صمّم وصفة باردة فعلية (مو وصفة حارة محوّلة). ${fixedSplit ? `توزيع الماء الحار والثلج ثابت كما فوق، وأنت تقرر ` : 'أنت تقرر توزيع الماء الحار والثلج، و'}الطحنة، والحرارة، وعدد الصبات وتفاصيلها، وكل شي ثاني حسب هذا البن. الشرط الوحيد: brewWaterMl + iceG = ${cup} بالضبط. الصبات للماء الحار فقط ومجموعها يساوي brewWaterMl، والثلج في iceG لوحده (لا تحسبه في الصبات ولا في brewWaterMl). الأرقام في الصيغة أدناه مثال للشكل فقط، لا تلتزم بها.` : '';
  return `صمّم لي وصفة قهوة لجهاز xBloom Studio مع قمع Omni Dripper 2.
${coffeeLines}${amount}
القوة: ${STRENGTH_AR[String(ctx?.strength ?? 0) as '0']}
الهدف: ${ctx?.goal || 'متوازنة'}
${ctx?.note?.trim() ? `ملاحظات: ${ctx.note.trim()}\n` : ''}${ctx?.filter ? `الفلتر: ${ctx.filter}\n` : ''}${ctx?.water ? `الماء: ${ctx.water}\n` : ''}
${ctx?.reference ? refLines(ctx.reference) : ''}القيود: البن 1–31 غ، الطحنة 40–120، سرعة المطحنة 60–120، الحرارة 40–95، التدفق 3.0–3.5 مل/ث، النمط spiral أو circular أو centered، الانتظار 0–255 ث، 8 صبات كحد أقصى. مجموع الصبات يساوي ماء التحضير بالضبط.
ترطيب البن (Bloom) هو الصبة الأولى على البن ويدخل ضمن ماء التحضير. لا تضف ترطيب الفلتر (Rinse) ولا تحسب له ماء — أسويه قبلها بوصفة مستقلة في xBloom.${icedRules}

أعد الوصفة فقط بهذه الصيغة داخل كتلة كود، بدون أي شرح إضافي:
\`\`\`json
{
  "title": "اسم قصير",
  "schemaVersion": 1,
  "mode": "${iced ? 'iced' : 'hot'}",
  "doseG": ${dose},
  "brewWaterMl": ${exWater},
  "iceG": ${exIce},
  "postBrewWaterMl": 0,
  "grindSize": 60,
  "grindRpm": 80,
  "pours": [
    {"volumeMl": ${Math.round(dose * 2.5)}, "temperatureC": 93, "flowMlS": 3.0, "pattern": "spiral", "pauseAfterS": 40}
  ]
}
\`\`\``;
}

/** Normalize a URL for duplicate detection. Only http(s). */
export function normalizeUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const params = [...u.searchParams.entries()].filter(([k]) => !/^utm_|^fbclid$|^gclid$|^ref$/i.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const qs = params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : '';
  const path = u.pathname.replace(/\/+$/, '');
  return `${host}${path}${qs}`;
}

export function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"'،]+/i);
  return m ? m[0].replace(/[).,]+$/, '') : null;
}

export const isXbloomShare = (url: string) => /(^|\.)xbloom\.com$/i.test((() => { try { return new URL(url).hostname; } catch { return ''; } })());
