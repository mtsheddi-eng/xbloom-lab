import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { supabase, type Coffee, type Lot } from '../lib/supabase';
import { useStore } from '../lib/store';
import { activeLot, daysSince, fmtG, rankRecipesForCoffee, relTime } from '../lib/insights';
import { deleteBagPhoto, uploadBagPhoto, useSignedUrl } from '../lib/photos';
import { lab, labMessage, toBase64Jpeg, useLabEnabled } from '../lib/lab';
import { findSameCoffee } from '../domain/refEngine';
import { arError } from '../lib/errors';
import { coffeeTemplate, parseCoffee, type CoffeeFields } from '../domain/coffeeParse';
import { Empty, Field, Sheet, Who, back, copyText, go, useAction, useToast } from '../ui/kit';
import * as I from '../ui/icons';
import { OriginLine } from '../ui/Origin';
import { coffeeHaystack, matches } from '../domain/search';
import { RecipeCard } from './Recipes';
import { BrewSheet } from './Brew';

export function Thumb({ c, size }: { c?: Coffee; size?: 'md' | 'sm' | 'xs' }) {
  const url = useSignedUrl(c?.photo_paths?.[0]);
  return <div className={`thumb ${size ?? ''}${url ? ' has-photo' : ''}`} style={url ? { backgroundImage: `url(${url})` } : undefined}>{!url && <I.BagArt seed={c?.id ?? c?.name ?? ''} size={size === 'xs' ? 24 : size === 'sm' ? 30 : 46} />}</div>;
}

export function CoffeeTile({ c }: { c: Coffee }) {
  return (
    <button className="coffee-tile" onClick={() => go(`coffee/${c.id}`)}>
      <Thumb c={c} />
      <OriginLine c={c} size={18} />
      <span className="cname ellipsis" dir="auto">{c.name}</span>
      <span className="croaster ellipsis" dir="auto">{c.roaster || '—'}</span>
    </button>
  );
}

export function CoffeesScreen({ autoAdd }: { autoAdd?: boolean }) {
  const d = useStore();
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [adding, setAdding] = useState(!!autoAdd);
  const archivedCount = d.coffees.filter(c => c.archived_at).length;
  const list = useMemo(() => d.coffees
    .filter(c => showArchived ? !!c.archived_at : !c.archived_at)
    .filter(c => !q.trim() || matches(q, coffeeHaystack(c)))
    .sort((a, b) => (activeLot(d, b.id) ? 1 : 0) - (activeLot(d, a.id) ? 1 : 0) || b.updated_at.localeCompare(a.updated_at)), [d, q, showArchived]);

  return (<>
    <div className="topbar">
      <h1>{showArchived ? 'المحاصيل المؤرشفة' : 'محاصيلنا'}</h1>
      <div className="row">
        {(archivedCount > 0 || showArchived) && <button className="icon-btn" aria-pressed={showArchived} aria-label={showArchived ? 'المحاصيل الحالية' : 'المؤرشفة'} onClick={() => setShowArchived(s => !s)}><I.Archive /></button>}
        {!showArchived && <button className="btn primary sm" onClick={() => setAdding(true)}><I.Plus size={18} />محصول</button>}
      </div>
    </div>
    {d.coffees.length > 0 && <div className="search" style={{ marginBottom: 12 }}><I.Search size={18} /><input className="input" type="search" placeholder="ابحث بالاسم أو المحمصة أو البلد" value={q} onChange={e => setQ(e.target.value)} /></div>}
    {list.length === 0
      ? (q ? <Empty icon={<I.Search size={28} />} title="لا توجد نتائج" text="جرّب كلمة ثانية." />
        : showArchived ? <Empty icon={<I.Archive size={28} />} title="ما فيه محاصيل مؤرشفة" />
        : <Empty icon={<I.BagArt size={40} />} title="ما فيه محاصيل بعد" text="صوّر الكيس أو الصق بياناته أو اكتبها بنفسك."><button className="btn primary" onClick={() => setAdding(true)}><I.Plus size={18} />أضف أول محصول</button></Empty>)
      : list.map(c => <CoffeeListItem key={c.id} c={c} />)}
    <CoffeeForm open={adding} onClose={() => setAdding(false)} />
  </>);
}

export function CoffeeListItem({ c, onClick }: { c: Coffee; onClick?: () => void }) {
  return (
    <button className="list-item coffee-row" onClick={onClick ?? (() => go(`coffee/${c.id}`))}>
      <Thumb c={c} size="sm" />
      <div className="grow">
        <OriginLine c={c} />
        <div className="cname ellipsis" dir="auto">{c.name}</div>
        <div className="croaster ellipsis" dir="auto">{c.roaster || '—'}</div>
      </div>
      <I.Chevron size={18} className="go" />
    </button>
  );
}

// ───────────────────────── add / edit ─────────────────────────
const BASIC: [keyof Coffee, string][] = [['roaster', 'المحمصة'], ['country', 'البلد'], ['process', 'المعالجة']];
const EXTRA: [keyof Coffee, string][] = [['region', 'المنطقة'], ['farm', 'المزرعة / المحطة'], ['variety', 'السلالة'], ['roast_level', 'درجة التحميص'], ['altitude', 'الارتفاع']];
const ALL = [...BASIC, ...EXTRA];
const SRC_AR: Record<string, string> = { user: 'أدخلته', bag: 'من الكيس', source: 'من المصدر', assistant: 'من المساعد' };
type Method = 'photo' | 'paste' | 'manual';

interface PendingPhoto { file: File; url: string }

export function CoffeeForm({ open, onClose, coffee, onCreated, initialPaste, initialPhotos, saveLabel }: { open: boolean; onClose: () => void; coffee?: Coffee; onCreated?: (id: string) => void; initialPaste?: string; initialPhotos?: File[]; saveLabel?: string }) {
  const [dupOf, setDupOf] = useState<Coffee | null>(null);
  const [dupOk, setDupOk] = useState(false);
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const init = (c = coffee) => ({
    name: c?.name ?? '', notes: c?.flavor_notes.join('، ') ?? '', source_url: c?.source_url ?? '',
    ...Object.fromEntries(ALL.map(([k]) => [k, (c?.[k] as string) ?? ''])),
    roast_date: '', bag_weight_g: '',
  } as Record<string, string>);
  const [f, setF] = useState(init);
  const [srcs, setSrcs] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<Method | null>(coffee ? 'manual' : null);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [kept, setKept] = useState<string[]>(coffee?.photo_paths ?? []); // existing photos still attached
  const [paste, setPaste] = useState('');
  const labOn = useLabEnabled();
  const [readInfo, setReadInfo] = useState<{ busy?: boolean; msg?: string; err?: boolean } | null>(null);
  const [readFor, setReadFor] = useState('');
  const [pasteInfo, setPasteInfo] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Coffee | null>(null);
  // the version this form was opened on — realtime updates must not silently become our base (A04)
  const [opened, setOpened] = useState<Coffee | undefined>(coffee);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setOpened(coffee); setF(init()); setSrcs({}); setReadInfo(null); setReadFor(''); setDupOf(null); setDupOk(false); setConflict(null); setMethod(coffee ? 'manual' : initialPhotos?.length ? 'photo' : initialPaste ? 'paste' : null); setPhotos((initialPhotos ?? []).slice(0, 2).map(file => ({ file, url: URL.createObjectURL(file) }))); setKept(coffee?.photo_paths ?? []); setPaste(''); setPasteInfo(null); if (initialPaste) setTimeout(() => applyPaste(initialPaste), 0); }
  }
  useEffect(() => () => photos.forEach(p => URL.revokeObjectURL(p.url)), [photos]);
  const set = (k: string, v: string) => { setF(s => ({ ...s, [k]: v })); setSrcs(s => ({ ...s, [k]: 'user' })); };
  const extraFilled = EXTRA.some(([k]) => f[k]) || !!f.notes || !!f.source_url;

  const addPhotos = (list: FileList | null) => {
    const room = 2 - photos.length - kept.length;
    const next = [...(list ?? [])].filter(x => x.type.startsWith('image/')).slice(0, Math.max(0, room)).map(file => ({ file, url: URL.createObjectURL(file) }));
    setPhotos(p => [...p, ...next]);
  };
  const fillFields = (fields: CoffeeFields, found: string[], src: string, onlyEmpty = false) => {
    const keep = (k: string) => !onlyEmpty || !f[k]?.trim();
    const pick = (k: string, v: unknown) => (v != null && v !== '' && keep(k) ? { [k]: String(v) } : {});
    setF(s => ({
      ...s,
      ...Object.assign({}, ...ALL.map(([k]) => pick(k as string, fields[k as keyof CoffeeFields]))),
      ...pick('name', fields.name),
      ...(fields.flavor_notes && keep('notes') ? { notes: fields.flavor_notes.join('، ') } : {}),
      ...pick('source_url', fields.source_url), ...pick('roast_date', fields.roast_date), ...pick('bag_weight_g', fields.bag_weight_g),
    }));
    setSrcs(s => ({ ...s, ...Object.fromEntries(found.filter(k => keep(k === 'flavor_notes' ? 'notes' : k)).map(k => [k === 'flavor_notes' ? 'notes' : k, src])) }));
  };
  // smart lab: read the bag photo automatically as soon as it is added (fields stay editable; nothing is saved until «حفظ»)
  const photoSig = photos.map(p => p.url).join('|');
  useEffect(() => {
    if (!labOn || method !== 'photo' || !photos.length || coffee || photoSig === readFor) return;
    setReadFor(photoSig); setReadInfo({ busy: true });
    (async () => {
      try {
        const images = await Promise.all(photos.map(p => toBase64Jpeg(p.file)));
        const r = await lab<{ fields: CoffeeFields }>({ action: 'read_bag', images });
        const found = Object.keys(r.fields);
        fillFields(r.fields, found, 'bag', true);
        setReadInfo({ msg: found.length ? `قرأت ${found.length} معلومة من الكيس. راجعها قبل الحفظ.` : 'ما لقيت بيانات واضحة في الصورة. اكتبها تحت.' });
      } catch (e) { setReadInfo({ msg: labMessage(e), err: true }); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labOn, method, photoSig]);
  const applyPaste = (text: string) => {
    setPaste(text);
    const r = parseCoffee(text);
    if (!r.ok) { setPasteInfo(text.trim() ? 'ما قدرت أقرأ البيانات. تأكد إنك نسخت رد المساعد كامل.' : null); return; }
    const fields = r.fields as CoffeeFields;
    setF(s => ({
      ...s,
      ...Object.fromEntries(ALL.filter(([k]) => fields[k as keyof CoffeeFields] != null).map(([k]) => [k, String(fields[k as keyof CoffeeFields])])),
      ...(fields.name ? { name: fields.name } : {}),
      ...(fields.flavor_notes ? { notes: fields.flavor_notes.join('، ') } : {}),
      ...(fields.source_url ? { source_url: fields.source_url } : {}),
      ...(fields.roast_date ? { roast_date: fields.roast_date } : {}),
      ...(fields.bag_weight_g ? { bag_weight_g: String(fields.bag_weight_g) } : {}),
    }));
    setSrcs(s => ({ ...s, ...Object.fromEntries(r.found.map(k => [k, 'assistant'])) }));
    setPasteInfo(`قرأت ${r.found.length} معلومة. راجعها تحت قبل الحفظ.`);
  };

  const payload = (base?: Coffee) => {
    const fs: Record<string, string> = { ...(base?.field_sources ?? {}) };
    const row: Record<string, unknown> = { name: f.name.trim() };
    for (const [k] of ALL) {
      const v = f[k].trim() || null;
      if (v !== ((base?.[k] as string) ?? null)) fs[k] = srcs[k] ?? 'user';
      row[k] = v;
    }
    row.flavor_notes = f.notes.split(/[،,]/).map(s => s.trim()).filter(Boolean);
    const url = f.source_url.trim();
    row.source_url = url && /^https?:\/\//i.test(url) ? url : null;
    row.field_sources = fs;
    return row;
  };

  const addAsBag = () => run(async () => {
    if (!dupOf) return false;
    const { error } = await supabase.rpc('add_lot', { p_coffee_id: dupOf.id, p_roast_date: f.roast_date || null, p_bag_weight_g: f.bag_weight_g ? Number(f.bag_weight_g) : 250, p_remaining_g: null });
    if (error) throw error;
    await d.reload(['lots']); const id = dupOf.id; setDupOf(null); onClose();
    if (onCreated) onCreated(id); else go(`coffee/${id}`);
  }, 'أضفنا عبوة جديدة للمحصول الموجود');
  const save = (force?: Coffee, sure = dupOk) => run(async () => {
    if (!d.household) return false;
    if (!coffee && !sure) { // the same coffee under another name/spelling? ask once before adding it again
      const same = findSameCoffee({ name: f.name, roaster: f.roaster, country: f.country }, d.coffees.filter(x => !x.archived_at));
      if (same) { setDupOf(same as Coffee); return false; }
    }
    const paths: string[] = [];
    for (const p of photos) paths.push(await uploadBagPhoto(d.household.id, p.file));
    if (!coffee) {
      const { data, error } = await supabase.from('coffees').insert({ household_id: d.household.id, ...payload(), photo_paths: paths }).select('id').single();
      if (error) throw error;
      if (f.roast_date || f.bag_weight_g) {
        const { error: e2 } = await supabase.rpc('add_lot', { p_coffee_id: data.id, p_roast_date: f.roast_date || null, p_bag_weight_g: f.bag_weight_g ? Number(f.bag_weight_g) : null, p_remaining_g: null });
        if (e2) throw e2;
      }
      await d.reload(['coffees', 'lots']);
      onClose();
      if (onCreated) onCreated(data.id); else go(`coffee/${data.id}`);
    } else {
      const base = force ?? opened ?? coffee;
      const removed = (opened ?? coffee).photo_paths.filter(x => !kept.includes(x));
      const { data, error } = await supabase.from('coffees').update({ ...payload(base), photo_paths: [...paths, ...base.photo_paths.filter(x => !removed.includes(x))] })
        .eq('id', coffee.id).eq('revision', base.revision).select('id');
      if (error) throw error;
      if (!data?.length) { // someone else saved first → never overwrite silently
        const { data: latest } = await supabase.from('coffees').select('*').eq('id', coffee.id).single();
        setConflict(latest as Coffee); return false;
      }
      for (const x of removed) await deleteBagPhoto(x).catch(() => {});
      setConflict(null); setOpened(undefined); await d.reload(['coffees']); onClose();
    }
  }, coffee ? 'تم الحفظ' : 'تمت إضافة المحصول');

  const showForm = !!coffee || method === 'manual' || method === 'photo' || (method === 'paste' && !!pasteInfo && !/ما قدرت/.test(pasteInfo));
  const fieldEl = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <Field key={k} label={label} src={srcs[k] ? SRC_AR[srcs[k]] : coffee?.field_sources?.[k] ? SRC_AR[coffee.field_sources[k]] : undefined}>
      <input value={f[k]} onChange={e => set(k, e.target.value)} {...props} />
    </Field>);

  return (
    <Sheet open={open} onClose={onClose} title={coffee ? 'تعديل المحصول' : 'محصول جديد'}
      footer={(showForm || coffee) ? <button className="btn primary block big" disabled={busy || !f.name.trim()} onClick={() => save()}>{busy ? <span className="spinner" /> : <><I.Check size={20} />{saveLabel ?? 'حفظ المحصول'}</>}</button> : undefined}>
      <div className="stack">
        {dupOf && <div className="banner info" style={{ display: 'block' }}>
          <b>عندكم هذا المحصول غالبًا: «{dupOf.name}»{dupOf.roaster ? ` — ${dupOf.roaster}` : ''}</b>
          <div className="small" style={{ marginTop: 4 }}>إذا هو نفسه، أضف الكيس كعبوة جديدة له بدل محصول مكرر.</div>
          <div className="grid2" style={{ marginTop: 10 }}>
            <button className="btn sm primary" disabled={busy} onClick={addAsBag}>أضفه كعبوة جديدة</button>
            <button className="btn sm" disabled={busy} onClick={() => { setDupOk(true); setDupOf(null); save(undefined, true); }}>لا، محصول مختلف</button>
          </div>
        </div>}
        {conflict && <div className="banner err" style={{ display: 'block' }}>
          <b>تم تعديل هذه البيانات من الطرف الآخر</b>
          <div className="small">آخر تعديل {relTime(conflict.updated_at)}. راجع ثم اختر:</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn sm" onClick={() => { setF(init(conflict)); setSrcs({}); d.reload(['coffees']); setOpened(conflict); setConflict(null); toast('تم تحميل نسخة الطرف الآخر'); }}>اعرض نسخته</button>
            <button className="btn sm primary" onClick={() => save(conflict)}>احفظ تعديلي فوقها</button>
          </div>
        </div>}

        {!coffee && <div className="tiles three" role="group" aria-label="طريقة الإضافة">
          <button className="tile" aria-pressed={method === 'photo'} onClick={() => setMethod('photo')}><I.ScanBean size={26} />صورة الكيس</button>
          <button className="tile" aria-pressed={method === 'paste'} onClick={() => setMethod('paste')}><I.Clipboard size={26} />لصق البيانات</button>
          <button className="tile" aria-pressed={method === 'manual'} onClick={() => setMethod('manual')}><I.Pencil size={26} />يدويًا</button>
        </div>}
        {!coffee && !method && <p className="muted center small">اختر طريقة. تقدر تعدّل كل شي قبل الحفظ.</p>}

        {(method === 'photo' || coffee) && <div className="stack">
          {(photos.length > 0 || kept.length > 0) && <div className="photos">
            {kept.map(path => <SavedPhoto key={path} path={path} onRemove={() => setKept(k => k.filter(x => x !== path))} />)}
            {photos.map((p, i) =>
            <div key={p.url} className="photo" style={{ backgroundImage: `url(${p.url})` }}><button aria-label="إزالة الصورة" onClick={() => setPhotos(ps => ps.filter((_, j) => j !== i))}><I.Close size={16} /></button></div>)}</div>}
          {photos.length + kept.length < 2 && <label className="drop"><I.Camera size={28} />{photos.length + kept.length ? 'أضف صورة ثانية' : 'صوّر الكيس أو اختر صورة'}<small>صورة أو صورتين (الأمام والخلف)</small>
            <input type="file" accept="image/*" multiple onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label>}
          {method === 'photo' && labOn && readInfo && <div className={`issue ${readInfo.err ? 'warning' : 'okay'}`}>{readInfo.busy ? <span className="spinner" /> : readInfo.err ? <I.Alert size={18} /> : <I.Sparkle size={18} />}<span>{readInfo.busy ? 'أقرأ الكيس…' : readInfo.msg}</span></div>}
          {method === 'photo' && labOn && !photos.length && <div className="banner info small"><I.Sparkle size={18} /><span>صوّر الكيس ونعبّي البيانات تلقائيًا.</span></div>}
          {method === 'photo' && !labOn && <div className="banner info small"><I.Info size={18} /><span>القراءة التلقائية للكيس تأتي مع المختبر الذكي. الحين: اكتب الاسم تحت، أو <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => setMethod('paste')}>خلّ مساعدك يقرأ الصورة</button> والصق رده.</span></div>}
        </div>}

        {method === 'paste' && !coffee && <div className="stack">
          <div className="card flat steps" style={{ marginBottom: 0 }}>
            <div className="step"><div className="grow"><b>انسخ طلب القراءة</b><div className="small muted">أرسله لـ ChatGPT أو Claude مع صورة الكيس أو رابط المحمصة.</div>
              <button className="btn sm" style={{ marginTop: 8 }} onClick={async () => { await copyText(coffeeTemplate()); toast('تم نسخ الطلب'); }}><I.Copy size={16} />نسخ الطلب</button></div></div>
            <div className="step"><div className="grow"><b>الصق الرد هنا</b><div className="small muted">نملأ الحقول تلقائيًا، وما لم يُذكر يبقى فارغًا.</div></div></div>
          </div>
          <div className="row">
            <button className="btn sm" onClick={async () => { try { applyPaste(await navigator.clipboard.readText()); } catch { toast('اسمح بالوصول للحافظة أو الصق يدويًا.', 'err'); } }}><I.Clipboard size={16} />لصق من الحافظة</button>
          </div>
          <Field label="رد المساعد"><textarea dir="auto" value={paste} onChange={e => applyPaste(e.target.value)} placeholder="المحصول: …&#10;المحمصة: …" style={{ minHeight: 110 }} /></Field>
          {pasteInfo && <div className={`issue ${/ما قدرت/.test(pasteInfo) ? 'warning' : 'okay'}`}>{/ما قدرت/.test(pasteInfo) ? <I.Alert size={18} /> : <I.Check size={18} />}<span>{pasteInfo}</span></div>}
        </div>}

        {showForm && <div className="stack">
          {fieldEl('name', 'اسم المحصول *', { maxLength: 120, autoFocus: method === 'manual' && !coffee })}
          <div className="grid2">{BASIC.slice(0, 2).map(([k, l]) => fieldEl(k, l))}</div>
          {fieldEl('process', 'المعالجة', { placeholder: 'مغسولة، طبيعية، هني…' })}
          {!coffee && <div className="grid2">
            <Field label="تاريخ التحميص" src={srcs.roast_date ? SRC_AR[srcs.roast_date] : undefined}><input type="date" value={f.roast_date} onChange={e => set('roast_date', e.target.value)} /></Field>
            <Field label="وزن العبوة (غ)" src={srcs.bag_weight_g ? SRC_AR[srcs.bag_weight_g] : undefined}><input inputMode="decimal" value={f.bag_weight_g} onChange={e => set('bag_weight_g', e.target.value.replace(/[^\d.]/g, ''))} placeholder="غير معروف" /></Field>
          </div>}
          <details className="more" open={extraFilled}>
            <summary><I.Chevron size={18} />تفاصيل إضافية</summary>
            <div className="stack" style={{ marginTop: 6 }}>
              <div className="grid2">{EXTRA.map(([k, l]) => fieldEl(k, l))}</div>
              {fieldEl('notes', 'الإيحاءات (افصل بفاصلة)', { placeholder: 'ياسمين، خوخ، عسل' })}
              {fieldEl('source_url', 'رابط المحمصة', { dir: 'ltr', inputMode: 'url', placeholder: 'https://' })}
            </div>
          </details>
        </div>}
      </div>
    </Sheet>
  );
}

// ───────────────────────── detail ─────────────────────────
export function CoffeeDetail({ id }: { id: string }) {
  const d = useStore();
  const c = d.coffees.find(x => x.id === id);
  const [edit, setEdit] = useState(false);
  const [lotSheet, setLotSheet] = useState<'add' | Lot | null>(null);
  const [brewing, setBrewing] = useState(false);
  const { run } = useAction();
  if (!c) return <Empty icon={<I.Search size={28} />} title="المحصول غير موجود"><button className="btn" onClick={() => go('coffees')}>رجوع</button></Empty>;
  const lots = d.lots.filter(l => l.coffee_id === c.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const cur = activeLot(d, c.id);
  const ranked = d.uid ? rankRecipesForCoffee(d, d.uid, c.id, d.prefs.mode) : [];
  const bestR = ranked.find(x => x.recipe.current_version_id);
  const best = bestR ? { recipe: bestR.recipe, version: d.versions.find(v => v.id === bestR.recipe.current_version_id) } : null;

  return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('coffees')}><I.Back /></button><h1 className="grow ellipsis">{c.name}</h1>
      <button className="icon-btn" aria-label="تعديل المحصول" onClick={() => setEdit(true)}><I.Pencil /></button></div>
    <div className="card">
      <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
        <Thumb c={c} size="md" />
        <div className="grow">
          <OriginLine c={c} />
          <div className="muted">{[c.roaster, c.region].filter(Boolean).join(' · ') || (c.country ? '' : 'بيانات ناقصة — أكملها متى عرفت')}</div>
          {c.flavor_notes.length > 0 && <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>{c.flavor_notes.map(n => <span key={n} className="tag">{n}</span>)}</div>}
          <div style={{ marginTop: 8 }}><Who p={d.profileOf(c.created_by)} prefix="أضافه " /> <span className="small muted">· آخر تعديل {relTime(c.updated_at)}{c.updated_by && c.updated_by !== c.created_by ? ` بواسطة ${d.profileOf(c.updated_by)?.display_name ?? ''}` : ''}</span></div>
        </div>
      </div>
      <details className="more"><summary><I.Chevron size={18} />كل التفاصيل</summary>
        <dl className="kv">{ALL.map(([k, l]) => <KV key={k} k={l} v={(c[k] as string) || '—'} />)}
          {c.source_url && <KV k="الرابط" v={<a href={c.source_url} target="_blank" rel="noopener noreferrer">فتح صفحة المحمصة</a>} />}
        </dl>
      </details>
    </div>

    <button className="btn primary big block" style={{ marginTop: 12 }} onClick={() => best ? setBrewing(true) : go(`brew?coffee=${c.id}`)}><I.Dripper size={22} />حضّر</button>
    <p className="small muted center" style={{ margin: '6px 0 0' }}>{best ? <>بوصفة «{best.recipe.title}» — {bestR!.why}</> : 'ما عندكم وصفة له بعد: نجهّز لك وصفة مقترحة وتحضّرها مباشرة.'}</p>

    <div className="section-t">الوصفات <button className="link-btn" onClick={() => go(`recipes/new?coffee=${c.id}`)}><I.Plus size={16} />وصفة جديدة</button></div>
    {ranked.length === 0 ? <div className="card flat muted small">ما فيه وصفات لهذا المحصول بعد.</div>
      : ranked.map(({ recipe, why }) => <RecipeCard key={recipe.id} r={recipe} hint={why} />)}

    <div className="section-t">العبوات <button className="link-btn" onClick={() => setLotSheet('add')}><I.Plus size={16} />عبوة جديدة</button></div>
    {lots.length === 0 && <div className="card flat muted small">لا توجد عبوة. أضف عبوة لتتبع المخزون (اختياري).</div>}
    {lots.map(l => (
      <div key={l.id} className="card flat" style={{ opacity: l.archived_at ? .6 : 1 }}>
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div className="grow">
            <div className="row"><b>{l.id === cur?.id ? 'العبوة الحالية' : l.archived_at ? 'منتهية' : 'عبوة'}</b>{l.id === cur?.id && <span className="tag ok">قيد الاستخدام</span>}</div>
            <div className="small muted">{l.roast_date ? <>تحميص <span className="num">{l.roast_date}</span> · {daysSince(l.roast_date)} يوم</> : 'تاريخ التحميص غير معروف'}</div>
            <div className="small">{l.remaining_g == null ? 'الكمية غير معروفة' : <><span className="num">{fmtG(l.remaining_g)}</span> غ متبقية{l.bag_weight_g ? <> من <span className="num">{fmtG(l.bag_weight_g)}</span></> : ''}</>}</div>
          </div>
          {!l.archived_at && <div className="row">
            <button className="btn sm" onClick={() => setLotSheet(l)}>تصحيح</button>
            <button className="btn sm ghost" onClick={() => confirm('أرشفة هذه العبوة؟') && run(async () => { const { error } = await supabase.rpc('archive_lot', { p_lot_id: l.id }); if (error) throw error; await d.reload(['lots']); }, 'تمت الأرشفة')}>انتهت</button>
          </div>}
        </div>
      </div>))}

    <div className="center" style={{ marginTop: 14 }}>
      {!c.archived_at
        ? <button className="link-btn" style={{ color: 'var(--text-2)' }} onClick={() => confirm('أرشفة المحصول؟ تبقى تجاربه ووصفاته محفوظة.') && run(async () => { const { error } = await supabase.from('coffees').update({ archived_at: new Date().toISOString() }).eq('id', c.id); if (error) throw error; await d.reload(['coffees']); go('coffees'); }, 'تمت الأرشفة')}><I.Archive size={16} />أرشفة المحصول</button>
        : <button className="link-btn" onClick={() => run(async () => { const { error } = await supabase.from('coffees').update({ archived_at: null }).eq('id', c.id); if (error) throw error; await d.reload(['coffees']); }, 'تمت الاستعادة')}><I.Undo size={16} />استعادة</button>}
    </div>
    <CoffeeForm open={edit} onClose={() => setEdit(false)} coffee={c} />
    {brewing && best?.version && <BrewSheet recipe={best.recipe} version={best.version} onClose={() => setBrewing(false)} />}
    {lotSheet && <LotSheet coffee={c} lot={lotSheet === 'add' ? undefined : lotSheet} onClose={() => setLotSheet(null)} />}
  </>);
}

function SavedPhoto({ path, onRemove }: { path: string; onRemove: () => void }) {
  const url = useSignedUrl(path);
  return <div className="photo" style={url ? { backgroundImage: `url(${url})` } : undefined}><button aria-label="إزالة الصورة" onClick={onRemove}><I.Close size={16} /></button></div>;
}

function KV({ k, v }: { k: string; v: ReactNode }) { return <><dt>{k}</dt><dd>{v}</dd></>; }

function LotSheet({ coffee, lot, onClose }: { coffee: Coffee; lot?: Lot; onClose: () => void }) {
  const d = useStore();
  const toast = useToast();
  const [roast, setRoast] = useState(lot?.roast_date ?? '');
  const [bag, setBag] = useState(lot?.bag_weight_g?.toString() ?? '');
  const [rem, setRem] = useState(lot?.remaining_g?.toString() ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      if (!lot) {
        const { error } = await supabase.rpc('add_lot', { p_coffee_id: coffee.id, p_roast_date: roast || null, p_bag_weight_g: bag ? Number(bag) : null, p_remaining_g: rem ? Number(rem) : null });
        if (error) throw error;
      } else {
        if ((lot.roast_date ?? '') !== roast || String(lot.bag_weight_g ?? '') !== bag) {
          const { error } = await supabase.from('coffee_lots').update({ roast_date: roast || null, bag_weight_g: bag ? Number(bag) : null }).eq('id', lot.id);
          if (error) throw error;
        }
        if (String(lot.remaining_g ?? '') !== rem) {
          const { error } = await supabase.rpc('adjust_stock', { p_lot_id: lot.id, p_remaining_g: rem === '' ? null : Number(rem), p_note: 'تصحيح يدوي' });
          if (error) throw error;
        }
      }
      await d.reload(['lots']); toast('تم الحفظ'); onClose();
    } catch (e) { toast(arError(e), 'err'); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={lot ? 'تصحيح العبوة' : 'عبوة جديدة'}
      footer={<button className="btn primary block big" disabled={busy} onClick={save}>{busy ? <span className="spinner" /> : 'حفظ'}</button>}>
      <div className="stack">
        {!lot && <p className="muted small" style={{ margin: 0 }}>نفس المحصول بتاريخ تحميص جديد. التجارب السابقة تبقى مرتبطة بعبوتها.</p>}
        <div className="grid2">
          <Field label="تاريخ التحميص"><input type="date" value={roast} onChange={e => setRoast(e.target.value)} /></Field>
          <Field label="وزن العبوة (غ)"><input inputMode="decimal" value={bag} onChange={e => setBag(e.target.value.replace(/[^\d.]/g, ''))} placeholder="غير معروف" /></Field>
        </div>
        <Field label="المتبقي الآن (غ)"><input inputMode="decimal" value={rem} onChange={e => setRem(e.target.value.replace(/[^\d.]/g, ''))} placeholder={lot ? 'غير معروف' : 'نفس وزن العبوة'} /></Field>
        <p className="muted small" style={{ margin: 0 }}>اتركه فارغًا إذا ما تعرف الكمية؛ ما نعرض رقم متخيل.</p>
      </div>
    </Sheet>
  );
}
