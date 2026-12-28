import { arCount, FACTS, HOT_W, ICED_W, processAr } from '../lib/ar';
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { supabase, type Coffee } from '../lib/supabase';
import { useStore } from '../lib/store';
import { approved, rankRecipesForCoffee, ratingsByUser, relTime, rootId } from '../lib/insights';
import { sameParams } from '../domain/recipe';
import { findPhotos, getPhoto, linkMessage } from '../lib/bagLink';
import { linkIn } from '../lib/linkIn';
import { draw, finish, NO_NUDGE, prepare, type Nudge, type Prep } from '../lib/bagStudio';
import { deleteBagPhoto, uploadBagPhoto, useSignedUrl, isToday, mainPhoto } from '../lib/photos';
import { addReady, readyCoffees, readyFor, type ReadyCoffee } from '../lib/ready';
import { lab, labMessage, toBase64Jpeg, useLabEnabled } from '../lib/lab';
import { findSameCoffee } from '../domain/refEngine';
import { coffeeTemplate, parseCoffee, type CoffeeFields } from '../domain/coffeeParse';
import { Empty, Field, RName, Sheet, Stars, Who, back, copyText, go, useAction, useToast, ItemBar, MenuSheet, useAsk, Gone } from '../ui/kit';
import * as I from '../ui/icons';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { CoffeeGroup } from './Recipes';
import { Journey } from './Journey';
import { Bag, Shelf } from './Shelf';
import { journey, labelOf, nextCup } from '../lib/loop';
import { cupDay, gap, winner } from '../lib/champ';
import { baseName, starsOf } from '../domain/taste';

export function Thumb({ c, size }: { c?: Coffee; size?: 'md' | 'sm' | 'xs' }) {
  const url = useSignedUrl(mainPhoto(c));
  return <div className={`thumb ${size ?? ''}${url ? ' has-photo' : ''}`} style={url ? { backgroundImage: `url(${url})` } : undefined}>{!url && <I.BagArt seed={c?.id ?? c?.name ?? ''} size={size === 'xs' ? 24 : size === 'sm' ? 30 : 46} />}</div>;
}

/** the bag photo in a small white frame (as on «قهوة اليوم»); the drawn bag when there is no photo */
export function BagFrame({ c, w, h }: { c: Coffee; w: number; h: number }) {
  const url = useSignedUrl(mainPhoto(c));
  return <span className="bf" style={{ width: w, height: h }}>{url ? <img src={url} alt="" /> : <span className="bf-art"><I.BagArt seed={c.id} size={Math.round(w * .5)} /></span>}</span>;
}

/** «إثيوبيا · مغسولة · غوجي» with a round flag */
function OriginWords({ c, size = 20, short }: { c: Coffee; size?: number; short?: boolean }) {
  const o = originOf(c);
  const words = short ? [o?.ar ?? c.country?.trim()].filter(Boolean) : [o?.ar ?? c.country?.trim(), processAr(c.process), c.region?.trim()].filter(Boolean);
  return <span className="ow">{o && <Flag code={o.code} size={size} />}{words.length ? words.map((w, i) => <span key={i}>{i > 0 && ' · '}<bdi>{w}</bdi></span>) : <span className="muted">المنشأ غير محدد</span>}</span>;
}

/** the archived coffees, opened from «تصفية» in «قهوتنا». The living ones stand on one shelf only: «حضّر» */
export function ArchivedCoffees() {
  const d = useStore();
  const list = d.coffees.filter(c => c.archived_at);
  return (<>
    <div className="topbar"><button className="icon-btn" aria-label="رجوع" onClick={() => back('recipes')}><I.Back /></button><h1 className="grow">المحاصيل المؤرشفة</h1></div>
    {list.length === 0 ? <Empty icon={<I.Archive size={28} />} title="ما فيه محاصيل مؤرشفة" /> : <Shelf coffees={list} onPick={c => go(`coffee/${c.id}`)} />}
  </>);
}

// ───────────────────────── add / edit ─────────────────────────
const BASIC: [keyof Coffee, string][] = [['roaster', 'المحمصة'], ['country', 'البلد'], ['process', 'المعالجة']];
const EXTRA: [keyof Coffee, string][] = [['region', 'المنطقة'], ['farm', 'المزرعة / المحطة'], ['variety', 'السلالة'], ['roast_level', 'درجة التحميص'], ['altitude', 'الارتفاع']];
const ALL = [...BASIC, ...EXTRA];
const SRC_AR: Record<string, string> = { bag: 'من الكيس', source: 'من المصدر', assistant: 'من المساعد' }; // what you typed yourself needs no label
const PROCESS = ['مغسولة', 'مجففة', 'عسلية', 'لاهوائية'];
const ROAST = ['فاتحة', 'فاتحة لمتوسطة', 'متوسطة', 'متوسطة لغامقة', 'غامقة'];
const normW = (x: string) => x.trim().replace(/\s*\(.*\)\s*/g, '').replace(/[ةه]$/, '').replace(/[ةه](?=\s)/g, '').replace(/^ال/, '');
/** Pick from the usual words; «أخرى» opens a text box for anything else (an imported value that is not in the list shows there). */
function ChipPick({ label, src, value, options, onChange, placeholder }: { label: string; src?: string; value: string; options: string[]; onChange: (v: string) => void; placeholder?: string }) {
  const alias: Record<string, string> = { طبيعي: 'مجففة', هني: 'عسلية', 'فاتح': 'فاتحة', 'غامق': 'غامقة', 'متوسط': 'متوسطة' };
  const w = normW(value), hit = value.trim() ? options.find(o => normW(o) === w || normW(alias[w] ?? '') === normW(o)) : undefined;
  const [open, setOpen] = useState(false);
  const other = open || (!!value.trim() && !hit);
  return <div className="field"><span>{label}{src && <em className="src">({src})</em>}</span>
    <div className="cp" role="group" aria-label={label}>
      {options.map(o => <button key={o} type="button" className="chip" aria-pressed={!other && hit === o} onClick={() => { setOpen(false); onChange(hit === o && !other ? '' : o); }}>{o}</button>)}
      <button type="button" className="chip" aria-pressed={other} onClick={() => { if (other) { setOpen(false); onChange(''); } else setOpen(true); }}>أخرى</button>
    </div>
    {other && <input dir="auto" autoFocus={!value} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} />}
  </div>;
}
/** Flavor notes as chips: × removes one, Enter / comma adds what you typed. Kept as «a، b» text in the form state. */
function NotesPick({ value, onChange, src }: { value: string; onChange: (v: string) => void; src?: string }) {
  const list = value.split(/[،,]/).map(x => x.trim()).filter(Boolean);
  const [t, setT] = useState('');
  const add = () => { const n = t.split(/[،,]/).map(x => x.trim()).filter(x => x && !list.includes(x)); if (n.length) onChange([...list, ...n].join('، ')); setT(''); };
  return <div className="field"><span>الإيحاءات{src && <em className="src">({src})</em>}</span>
    <div className="np">{list.map(n => <span key={n} className="np-c"><bdi>{n}</bdi><button type="button" aria-label={`احذف ${n}`} onClick={() => onChange(list.filter(x => x !== n).join('، '))}><I.Close size={13} /></button></span>)}
      <input className="np-in" dir="auto" value={t} placeholder={list.length ? 'أضف إيحاء' : 'ياسمين، خوخ، عسل…'} enterKeyHint="done"
        onChange={e => { const v = e.target.value; if (/[،,]$/.test(v)) { setT(v.slice(0, -1)); setTimeout(add, 0); } else setT(v); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} onBlur={add} /></div>
  </div>;
}
type Method = 'photo' | 'paste' | 'manual';

interface PendingPhoto { file: File; url: string }

/** The card as it will be saved: drag moves the bag, two fingers or the slider size it. */
function CardCanvas({ p, n, onChange }: { p: Prep; n: Nudge; onChange: (n: Nudge) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), pts = useRef(new Map<number, { x: number; y: number }>()), now = useRef(n);
  now.current = n;
  useEffect(() => { if (ref.current) draw(p, n, ref.current); }, [p, n]);
  const move = (e: PointerEvent) => {
    const old = pts.current.get(e.pointerId), r = ref.current?.getBoundingClientRect(); if (!old || !r) return;
    const gap = () => { const [a, b] = [...pts.current.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
    const g0 = gap(), share = 1 / pts.current.size; pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); const g1 = gap(), v = now.current;
    const lim = (x: number) => Math.max(-0.6, Math.min(0.6, x));
    const next = { dx: lim(v.dx + (e.clientX - old.x) / r.width * share), dy: lim(v.dy + (e.clientY - old.y) / r.height * share), zoom: g0 > 10 ? Math.max(0.5, Math.min(3, v.zoom * g1 / g0)) : v.zoom };
    now.current = next; onChange(next);
  };
  const up = (e: PointerEvent) => { pts.current.delete(e.pointerId); };
  return <canvas ref={ref} width={480} height={600} role="img" aria-label="الصورة بعد التوسيط. حرّكها بإصبعك" onPointerDown={e => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* old browser */ } pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />;
}

/** What «حفظ المحصول» asks the link box for: the photo on show (it waits for one still loading). */
type TakeLink = () => Promise<{ file: File; link: string } | null>;
/** «صورة من الرابط»: paste a product link → the store's photo appears, centred (adjustable by hand). No separate confirm: it is saved with the coffee and takes the old photo's place. */
function LinkPhoto({ saved, replaces, take, onFound }: { saved: string; replaces: boolean; take: { current: TakeLink | null }; onFound?: (f: File) => void }) {
  const [open, setOpen] = useState(false), [link, setLink] = useState(''), [list, setList] = useState<string[]>([]), [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [prep, setPrep] = useState<Prep | null>(null), [n, setN] = useState<Nudge>(NO_NUDGE);
  const seq = useRef(0), job = useRef<Promise<void> | null>(null), asked = useRef(''), now = useRef({ prep, n, link }), input = useRef<HTMLInputElement>(null);
  now.current = { prep, n, link };
  useEffect(() => {
    take.current = async () => { await job.current; const c = now.current; return c.prep ? { file: new File([await finish(c.prep, c.n)], 'bag.jpg', { type: 'image/jpeg' }), link: c.link } : null; };
    return () => { take.current = null; };
  }, [take]);
  const put = (p: Prep | null) => { now.current.prep = p; now.current.n = NO_NUDGE; setPrep(p); setN(NO_NUDGE); };
  const show = async (l: string[], i: number, me: number) => {
    setAt(i); setBusy(true); setErr('');
    try { const p = await prepare(await getPhoto(l[i])); if (me === seq.current) { put(p); if (i === 0) onFound?.(new File([await finish(p, NO_NUDGE)], 'bag.jpg', { type: 'image/jpeg' })); } }
    catch (e) { if (me === seq.current) { put(null); setErr(linkMessage(e)); } } finally { if (me === seq.current) setBusy(false); }
  };
  const find = (text: string) => {
    const u = linkIn(text); if (!u) { if (text.trim()) setErr('الصق رابط صفحة المحصول من متجر المحمصة.'); return; }
    if (u === asked.current && (busy || prep)) return;
    const me = ++seq.current; asked.current = u; setLink(u); setBusy(true); setErr(''); put(null); setList([]);
    job.current = (async () => { try { const f = await findPhotos(u); if (me !== seq.current) return; asked.current = f.page; now.current.link = f.page; setLink(f.page); setList(f.images); await show(f.images, 0, me); } catch (e) { if (me === seq.current) { setErr(linkMessage(e)); setBusy(false); } } })();
  };
  // one tap: read the clipboard (iOS asks with its own little «Paste» bubble). Refused or unsupported → the keyboard opens on the field instead
  const paste = async () => {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch { input.current?.focus(); setErr('المتصفح ما سمح باللصق المباشر. اضغط مطوّل على الخانة ثم «لصق».'); return; }
    if (linkIn(t)) { input.current?.blur(); find(t); } else setErr(t.trim() ? 'اللي نسخته مو رابط. انسخ رابط المنتج وارجع اضغط «لصق».' : 'الحافظة فاضية. انسخ رابط المنتج أول.');
  };
  const next = () => { job.current = show(list, (at + 1) % list.length, ++seq.current); };
  const close = () => { seq.current++; asked.current = ''; job.current = null; setOpen(false); setBusy(false); setErr(''); setLink(''); setList([]); put(null); };
  const moved = n.dx !== 0 || n.dy !== 0 || n.zoom !== 1;
  if (!open) return <button type="button" className="btn soft lkp-b" onClick={() => setOpen(true)}><I.LinkI size={18} />صورة من الرابط</button>;
  return <div className="lkp">
    <div className="lkp-r"><input ref={input} dir="ltr" inputMode="url" placeholder="رابط المنتج" aria-label="رابط المحصول في متجر المحمصة" value={link}
      onChange={e => { setLink(e.target.value); setErr(''); }} onPaste={e => { const t = e.clipboardData.getData('text'); if (linkIn(t)) { e.preventDefault(); find(t); } }} onBlur={() => { if (link.trim() && linkIn(link) !== asked.current) find(link); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); find(link); } }} />
      {!link && <button type="button" className="btn sm primary" onMouseDown={e => e.preventDefault()} onClick={() => void paste()}><I.Clipboard size={16} />لصق</button>}
      <button type="button" className="icon-btn" aria-label="إلغاء الصورة من الرابط" onClick={close}><I.Close size={18} /></button></div>
    {saved && !link && <button type="button" className="link-btn lkp-s" onClick={() => find(saved)}>استخدم الرابط المحفوظ</button>}
    {err && <div className="issue warning"><I.Alert size={18} /><span>{err}</span></div>}
    {prep && <p className="lkp-ok"><I.Check size={15} />{replaces ? 'بتحل محل الصورة الحالية لما تحفظ المحصول' : 'بتنحفظ مع المحصول'}</p>}
    {(busy || prep) && <div className={`lkp-v${busy ? ' dim' : ''}`}>{prep && <CardCanvas p={prep} n={n} onChange={setN} />}{busy && <span className="spinner" />}</div>}
    {prep && <>
      <p className="lkp-n">{prep.small ? 'الصورة صغيرة في الموقع، ممكن ما تطلع واضحة.' : 'حرّكها بإصبعك إذا ما جت بالنص.'}</p>
      <label className="lkp-z"><span>الحجم</span><input type="range" min={0.5} max={3} step={0.02} value={n.zoom} disabled={busy} onChange={e => setN({ ...n, zoom: Number(e.target.value) })} />
        <button type="button" className="link-btn" disabled={!moved || busy} onClick={() => setN(NO_NUDGE)}>رجّعها</button></label>
      {list.length > 1 && <div className="lkp-a"><button type="button" className="btn sm" disabled={busy} onClick={next}>صورة ثانية <bdi dir="ltr">{at + 1}/{list.length}</bdi></button></div>}</>}
  </div>;
}

function ReadyBag({ r }: { r: ReadyCoffee }) {
  const url = useSignedUrl(r.photo);
  return <span className="bf" style={{ width: 44, height: 54 }}>{url ? <img src={url} alt="" /> : <span className="bf-art"><I.BagArt seed={r.id} size={24} /></span>}</span>;
}
const ordinary = (c?: Coffee) => c?.photo_paths.filter(p => !isToday(p)) ?? [];
export function CoffeeForm({ open, onClose, coffee, onCreated, initialPaste }: { open: boolean; onClose: () => void; coffee?: Coffee; onCreated?: (id: string) => void; initialPaste?: string }) {
  const [dupOf, setDupOf] = useState<Coffee | null>(null);
  const [dupOk, setDupOk] = useState(false);
  const d = useStore();
  const toast = useToast();
  const { busy, run } = useAction();
  const init = (c = coffee) => ({
    name: c?.name ?? '', notes: c?.flavor_notes.join('، ') ?? '', source_url: c?.source_url ?? '',
    ...Object.fromEntries(ALL.map(([k]) => [k, (c?.[k] as string) ?? ''])),
  } as Record<string, string>);
  const [f, setF] = useState(init);
  const [srcs, setSrcs] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<Method | null>(coffee ? 'manual' : null);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [kept, setKept] = useState<string[]>(ordinary(coffee)); // existing photos still attached
  const [keptToday, setKeptToday] = useState(coffee?.photo_paths.find(isToday)), [newToday, setNewToday] = useState<PendingPhoto | null>(null);   // the photo of «قهوة اليوم»
  const [paste, setPaste] = useState('');
  const labOn = useLabEnabled();
  // coffees already entered in the app: added with one tap, photo and all
  const [ready, setReady] = useState<ReadyCoffee[]>([]), [added, setAdded] = useState<Record<string, true>>({}), [adding, setAdding] = useState<string | null>(null), [q, setQ] = useState('');
  const hid = d.household?.id;
  useEffect(() => { if (!open || coffee || !hid) return; let on = true; setAdded({}); setQ(''); void readyCoffees(hid).then(r => { if (on) setReady(r); }).catch(() => undefined); return () => { on = false; }; }, [open, coffee, hid]);
  const mine = d.coffees.filter(x => !x.archived_at), fresh = ready.filter(r => added[r.id] || !findSameCoffee(r, mine));
  const seen = q.trim() ? fresh.filter(r => `${r.name} ${r.roaster ?? ''} ${r.country ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())) : fresh;
  const takeReady = (r: ReadyCoffee, close = false) => run(async () => {
    setAdding(r.id);
    try { const id = await addReady(r.id, hid!); setAdded(a => ({ ...a, [r.id]: true })); await d.reload(['coffees', 'recipes', 'versions']); if (close) { onClose(); if (onCreated) onCreated(id); else go(`coffee/${id}`); } }
    finally { setAdding(null); }
  }, `أضفنا ${baseName(r.name)}`);
  const [readInfo, setReadInfo] = useState<{ busy?: boolean; msg?: string; err?: boolean } | null>(null);
  const [readFor, setReadFor] = useState('');
  const [pasteInfo, setPasteInfo] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Coffee | null>(null);
  // the version this form was opened on — realtime updates must not silently become our base (A04)
  const [opened, setOpened] = useState<Coffee | undefined>(coffee);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setOpened(coffee); setF(init()); setSrcs({}); setReadInfo(null); setReadFor(''); setDupOf(null); setDupOk(false); setConflict(null); setMethod(coffee ? 'manual' : initialPaste ? 'paste' : null); setPhotos([]); setKept(ordinary(coffee)); setKeptToday(coffee?.photo_paths.find(isToday)); setNewToday(null); setPaste(''); setPasteInfo(null); if (initialPaste) setTimeout(() => applyPaste(initialPaste), 0); }
  }
  useEffect(() => () => photos.forEach(p => URL.revokeObjectURL(p.url)), [photos]);
  useEffect(() => () => { if (newToday) URL.revokeObjectURL(newToday.url); }, [newToday]);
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
      ...pick('source_url', fields.source_url),
    }));
    setSrcs(s => ({ ...s, ...Object.fromEntries(found.filter(k => keep(k === 'flavor_notes' ? 'notes' : k)).map(k => [k === 'flavor_notes' ? 'notes' : k, src])) }));
  };
  // smart lab: read the bag photo automatically as soon as it is added (fields stay editable; nothing is saved until «حفظ»)
  const takeLink = useRef<TakeLink | null>(null);
  const photoSig = photos.map(p => p.url).join('|');
  useEffect(() => {
    if (!labOn || method !== 'photo' || !photos.length || coffee || photoSig === readFor) return;
    setReadFor(photoSig); void readBag(photos.map(p => p.file));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labOn, method, photoSig]);
  async function readBag(files: File[]) {
      setReadInfo({ busy: true });
      try {
        const images = await Promise.all(files.map(x => toBase64Jpeg(x)));
        const r = await lab<{ fields: CoffeeFields }>({ action: 'read_bag', images });
        const found = Object.keys(r.fields);
        fillFields(r.fields, found, 'bag', true);
        setReadInfo({ msg: found.length ? `قرينا ${arCount(found.length, FACTS)} من الكيس. راجعها قبل الحفظ.` : 'ما لقينا بيانات واضحة في الصورة. اكتبها تحت.' });
      } catch (e) { setReadInfo({ msg: labMessage(e), err: true }); }
  }
  const applyPaste = (text: string) => {
    setPaste(text);
    const r = parseCoffee(text);
    if (!r.ok) { setPasteInfo(text.trim() ? 'ما قدرنا نقرأ البيانات. تأكد إنك نسخت رد المساعد كامل.' : null); return; }
    const fields = r.fields as CoffeeFields;
    setF(s => ({
      ...s,
      ...Object.fromEntries(ALL.filter(([k]) => fields[k as keyof CoffeeFields] != null).map(([k]) => [k, String(fields[k as keyof CoffeeFields])])),
      ...(fields.name ? { name: fields.name } : {}),
      ...(fields.flavor_notes ? { notes: fields.flavor_notes.join('، ') } : {}),
      ...(fields.source_url ? { source_url: fields.source_url } : {}),
    }));
    setSrcs(s => ({ ...s, ...Object.fromEntries(r.found.map(k => [k, 'assistant'])) }));
    setPasteInfo(`قرينا ${arCount(r.found.length, FACTS)}. راجعها تحت قبل الحفظ.`);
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

  const save = (force?: Coffee, sure = dupOk) => run(async () => {
    if (!d.household) return false;
    if (!coffee && !sure) { // the same coffee under another name/spelling? ask once before adding it again
      const same = findSameCoffee({ name: f.name, roaster: f.roaster, country: f.country }, d.coffees.filter(x => !x.archived_at));
      if (same) { setDupOf(same as Coffee); return false; }
    }
    // the photo from the link is first, in place of the one that was first (the back of the bag stays)
    const linked = await takeLink.current?.() ?? null, room = linked ? 1 : 2;
    const keepNow = linked ? kept.slice(1) : kept, addNow = linked && !kept.length ? photos.slice(1) : photos;
    const link = linked && /^https?:/i.test(linked.link) ? { source_url: linked.link } : {};
    const paths: string[] = linked ? [await uploadBagPhoto(d.household.id, linked.file)] : [];
    for (const p of addNow.slice(0, Math.max(0, room - keepNow.length))) paths.push(await uploadBagPhoto(d.household.id, p.file));
    const today = newToday ? [await uploadBagPhoto(d.household.id, newToday.file, true)] : [];
    if (!coffee) {
      const { data, error } = await supabase.from('coffees').insert({ household_id: d.household.id, ...payload(), ...link, photo_paths: [...paths, ...today] }).select('id').single();
      if (error) throw error;
      await d.reload(['coffees']);
      onClose();
      if (onCreated) onCreated(data.id); else go(`coffee/${data.id}`);
    } else {
      const base = force ?? opened ?? coffee;
      const removed = (opened ?? coffee).photo_paths.filter(x => isToday(x) ? x !== keptToday || !!newToday : !keepNow.includes(x));
      const { data, error } = await supabase.from('coffees').update({ ...payload(base), ...link, photo_paths: [...paths, ...base.photo_paths.filter(x => !removed.includes(x)), ...today] })
        .eq('id', coffee.id).eq('revision', base.revision).select('id');
      if (error) throw error;
      if (!data?.length) { // someone else saved first → never overwrite silently
        const { data: latest } = await supabase.from('coffees').select('*').eq('id', coffee.id).single();
        setConflict(latest as Coffee); return false;
      }
      for (const x of removed) await deleteBagPhoto(x).catch(() => {});
      setConflict(null); setOpened(undefined); await d.reload(['coffees']); onClose();
    }
  }, coffee ? 'انحفظ' : 'أضفنا المحصول');

  const hit = coffee ? null : readyFor(f.name, f.roaster, fresh.filter(r => !added[r.id]));
  const showForm = !!coffee || method === 'manual' || method === 'photo' || (method === 'paste' && !!pasteInfo && !/ما قدرنا/.test(pasteInfo));
  const srcOf = (k: string) => srcs[k] ? SRC_AR[srcs[k]] : coffee?.field_sources?.[k] ? SRC_AR[coffee.field_sources[k]] : undefined;
  const fieldEl = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <Field key={k} label={label} src={srcOf(k)}>
      {k === 'altitude' ? <span className="fsuf"><input value={f[k]} onChange={e => set(k, e.target.value)} inputMode="numeric" {...props} />{!/متر|m\b/i.test(f[k]) && <em>متر</em>}</span>
        : <input value={f[k]} onChange={e => set(k, e.target.value)} {...props} />}
    </Field>);

  const start = init(), dirty = open && !busy && (Object.keys(start).some(k => (f[k] ?? '').trim() !== (start[k] ?? '').trim()) || photos.length > 0 || !!newToday || (!!coffee && (kept.length !== ordinary(coffee).length || keptToday !== coffee.photo_paths.find(isToday))));
  return (
    <Sheet open={open} dirty={dirty} onClose={onClose} title={coffee ? 'تعديل المحصول' : 'محصول جديد'}
      footer={(showForm || coffee) ? <button className="btn primary block big" disabled={busy || !f.name.trim()} onClick={() => save()}>{busy ? <span className="spinner" /> : <><I.Check size={20} />حفظ المحصول</>}</button> : undefined}>
      <div className="stack">
        {dupOf && <div className="banner info" style={{ display: 'block' }}>
          <b>عندكم «{dupOf.name}»{dupOf.roaster ? ` من ${dupOf.roaster}` : ''}</b>
          <div className="small" style={{ marginTop: 4 }}>هو نفسه؟</div>
          <div className="grid2" style={{ marginTop: 10 }}>
            <button className="btn sm primary" disabled={busy} onClick={() => { const id = dupOf.id; setDupOf(null); onClose(); if (onCreated) onCreated(id); else go(`coffee/${id}`); }}>إيه، افتحه</button>
            <button className="btn sm" disabled={busy} onClick={() => { setDupOk(true); setDupOf(null); save(undefined, true); }}>لا، محصول مختلف</button>
          </div>
        </div>}
        {conflict && <div className="banner err" style={{ display: 'block' }}>
          <b>{d.profileOf(conflict.updated_by)?.display_name ?? 'شريكك'} عدّل هالمحصول قبلك</b>
          <div className="small">آخر تعديل {relTime(conflict.updated_at)}. راجع واختر:</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn sm" onClick={() => { setF(init(conflict)); setSrcs({}); d.reload(['coffees']); setOpened(conflict); setConflict(null); toast('فتحنا النسخة الجديدة'); }}>اعرض نسخته</button>
            <button className="btn sm primary" onClick={() => save(conflict)}>احفظ تعديلي فوقها</button>
          </div>
        </div>}

        {!coffee && !method && fresh.length > 0 && <div className="rdy">
          <div className="h-lbl">محاصيل جاهزة</div>
          {fresh.length > 8 && <input type="search" value={q} placeholder="دوّر بالاسم أو المحمصة" aria-label="بحث في المحاصيل الجاهزة" onChange={e => setQ(e.target.value)} />}
          {seen.map(r => <div key={r.id} className="rdy-r"><ReadyBag r={r} /><span className="grow"><b dir="auto">{baseName(r.name)}</b><small>{[r.roaster && baseName(r.roaster), r.country].filter(Boolean).join(' · ')}</small>{r.has_recipe && <small className="rdy-o">معها وصفة المحمصة</small>}</span>
            {added[r.id] ? <span className="rdy-k"><I.Check size={16} />انضاف</span> : <button type="button" className="btn sm" disabled={busy} aria-label={`أضف ${baseName(r.name)}`} onClick={() => void takeReady(r)}>{adding === r.id ? <span className="spinner" /> : 'أضف'}</button>}</div>)}
          {!seen.length && <small className="muted">ما لقيناه في الجاهزة. أضفه من تحت.</small>}
          <div className="h-lbl">محصول جديد</div>
        </div>}
        {!coffee && <div className="tiles three" role="group" aria-label="طريقة الإضافة">
          <button className="tile" aria-pressed={method === 'photo'} onClick={() => setMethod('photo')}><I.ScanBean size={26} />صورة الكيس</button>
          <button className="tile" aria-pressed={method === 'paste'} onClick={() => setMethod('paste')}><I.Clipboard size={26} />لصق البيانات</button>
          <button className="tile" aria-pressed={method === 'manual'} onClick={() => setMethod('manual')}><I.Pencil size={26} />يدويًا</button>
        </div>}
        {!coffee && !method && !fresh.length && <p className="muted center small">اختر طريقة. تقدر تعدّل كل شي قبل الحفظ.</p>}

        {(method === 'photo' || coffee) && <div className="stack">
          {(photos.length > 0 || kept.length > 0) ? <>
            <div className="fph fpc">
              {kept.map((path, i) => <div key={path}><SavedPhoto path={path} onRemove={() => setKept(k => k.filter(x => x !== path))} /><small>{i ? 'ظهر الكيس' : 'الرفوف والتطبيق'}</small></div>)}
              {photos.map((p, i) => <div key={p.url}><span className="bf fph-f"><img src={p.url} alt="" /><button type="button" className="fph-x" aria-label="إزالة الصورة" onClick={() => setPhotos(ps => ps.filter((_, j) => j !== i))}><I.Close size={14} /></button></span><small>{i + kept.length ? 'ظهر الكيس' : 'الرفوف والتطبيق'}</small></div>)}
              {newToday ? <div><span className="bf fph-f"><img src={newToday.url} alt="" /><button type="button" className="fph-x" aria-label="إزالة صورة قهوة اليوم" onClick={() => setNewToday(null)}><I.Close size={14} /></button></span><small>قهوة اليوم</small></div>
                : keptToday ? <div><SavedPhoto path={keptToday} onRemove={() => setKeptToday(undefined)} /><small>قهوة اليوم</small></div>
                : <div><label className="fph-add"><I.Camera size={20} /><span>أضف صورة</span><input type="file" accept="image/*" aria-label="صورة قهوة اليوم" onChange={e => { const x = e.target.files?.[0]; if (x?.type.startsWith('image/')) setNewToday({ file: x, url: URL.createObjectURL(x) }); e.target.value = ''; }} /></label><small>قهوة اليوم</small></div>}
              {/* the back of the bag only helps reading a new coffee's details */}
              {!coffee && photos.length + kept.length < 2 && <div><label className="fph-add"><I.Camera size={20} /><span>أضف صورة</span><input type="file" accept="image/*" aria-label="ظهر الكيس" onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label><small>ظهر الكيس</small></div>}
            </div>
            {!newToday && !keptToday && <p className="small muted" style={{ margin: 0 }}>إذا ما حطيت صورة لقهوة اليوم، تطلع فيها صورة الرفوف.</p>}
          </>
          : <label className="drop"><I.Camera size={28} />صوّر الكيس أو اختر صورة<small>صورة أو صورتين (الأمام والخلف)</small>
            <input type="file" accept="image/*" multiple onChange={e => { addPhotos(e.target.files); e.target.value = ''; }} /></label>}
          <LinkPhoto key={`${coffee?.id ?? 'new'}${open}`} saved={f.source_url} replaces={photos.length + kept.length > 0} take={takeLink} onFound={coffee ? undefined : file => { if (labOn && method === 'photo' && !photos.length) void readBag([file]); }} />
          {method === 'photo' && labOn && readInfo && <div className={`issue ${readInfo.err ? 'warning' : 'okay'}`}>{readInfo.busy ? <span className="spinner" /> : readInfo.err ? <I.Alert size={18} /> : <I.Sparkle size={18} />}<span>{readInfo.busy ? 'نقرأ الكيس…' : readInfo.msg}</span></div>}
          {method === 'photo' && labOn && !photos.length && <div className="banner info small"><I.Sparkle size={18} /><span>صوّر الكيس ونعبّي البيانات تلقائيًا.</span></div>}
          {method === 'photo' && !labOn && <div className="banner info small"><I.Info size={18} /><span>اكتب البيانات تحت، أو <button className="link-btn" style={{ minHeight: 0, padding: 0 }} onClick={() => setMethod('paste')}>خلّ مساعدك يقرأ الصورة</button> والصق رده.</span></div>}
        </div>}

        {method === 'paste' && !coffee && <div className="stack">
          <div className="card flat steps" style={{ marginBottom: 0 }}>
            <div className="step"><div className="grow"><b>انسخ طلب القراءة</b><div className="small muted">أرسله لـ ChatGPT أو Claude مع صورة الكيس أو رابط المحمصة.</div>
              <button className="btn sm" style={{ marginTop: 8 }} onClick={async () => { await copyText(coffeeTemplate()); toast('نسخنا الطلب'); }}><I.Copy size={16} />نسخ الطلب</button></div></div>
            <div className="step"><div className="grow"><b>الصق الرد هنا</b><div className="small muted">نعبّي البيانات لك، واللي ما انذكر يبقى فاضي.</div></div></div>
          </div>
          <div className="row">
            <button className="btn sm" onClick={async () => { try { applyPaste(await navigator.clipboard.readText()); } catch { toast('اسمح بالوصول للحافظة أو الصق يدويًا.', 'err'); } }}><I.Clipboard size={16} />لصق من الحافظة</button>
          </div>
          <Field label="رد المساعد"><textarea dir="auto" value={paste} onChange={e => applyPaste(e.target.value)} placeholder="المحصول: …&#10;المحمصة: …" style={{ minHeight: 110 }} /></Field>
          {pasteInfo && <div className={`issue ${/ما قدرنا/.test(pasteInfo) ? 'warning' : 'okay'}`}>{/ما قدرنا/.test(pasteInfo) ? <I.Alert size={18} /> : <I.Check size={18} />}<span>{pasteInfo}</span></div>}
        </div>}

        {showForm && <div className="stack">
          {fieldEl('name', 'اسم المحصول *', { maxLength: 120, autoFocus: method === 'manual' && !coffee })}
          {hit && <div className="rdy-r hit"><ReadyBag r={hit} /><span className="grow"><b dir="auto">{baseName(hit.name)}</b><small>جاهز عندنا بصورته وبياناته</small></span><button type="button" className="btn sm primary" disabled={busy} onClick={() => void takeReady(hit, true)}>{adding === hit.id ? <span className="spinner" /> : 'أضفه'}</button></div>}
          <div className="grid2">{BASIC.slice(0, 2).map(([k, l]) => fieldEl(k, l))}</div>
          <ChipPick label="المعالجة" src={srcOf('process')} value={f.process} options={PROCESS} onChange={v => set('process', v)} placeholder="مثل: بلاك هني، تخمير طويل…" />
          <details className="more" open={extraFilled}>
            <summary><I.Chevron size={18} />تفاصيل إضافية</summary>
            <div className="stack" style={{ marginTop: 6 }}>
              <NotesPick value={f.notes} onChange={v => set('notes', v)} src={srcOf('notes')} />
              <ChipPick label="درجة التحميص" src={srcOf('roast_level')} value={f.roast_level} options={ROAST} onChange={v => set('roast_level', v)} />
              <div className="grid2">{EXTRA.filter(([k]) => k !== 'roast_level').map(([k, l]) => fieldEl(k, l))}</div>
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
  const [menu, setMenu] = useState(false), [ask, askSheet] = useAsk();
  const { run } = useAction();
  if (!c) return <Gone title="ما لقينا المحصول" to="recipes" />;
  const ranked = d.uid ? rankRecipesForCoffee(d, d.uid, c.id, d.prefs.mode) : [];
  const mode = d.prefs.lastBrew?.[c.id]?.mode ?? d.prefs.mode;
  // mine for this coffee: the way I last had it, else the other way
  const mine = d.uid ? approved(d, d.uid, c.id, mode) ?? approved(d, d.uid, c.id, mode === 'iced' ? 'hot' : 'iced') : null;
  const next = d.uid ? nextCup(d, d.uid, c.id, mode) : null;
  const mineBy = mine && d.uid ? ratingsByUser(d, mine.id)[d.uid] : undefined;

  const win = d.uid ? winner(d, d.uid, c.id, mode) ?? winner(d, d.uid, c.id, mode === 'iced' ? 'hot' : 'iced') : null;
  const beat = win?.beaten, diff = win && beat ? gap(win.params, beat.params) : null;
  // «معتمدتك» brews exactly that cup: said on her card, not in a second card with a second button
  const mineP = mine && d.versions.find(v => v.id === mine.current_version_id)?.params, same = !!win && !!mineP && rootId(win.recipe) === mine!.id && sameParams(mineP, win.params);

  const others = ranked.map(x => x.recipe).filter(r => r.id !== mine?.id);
  return (<>
    <ItemBar onBack={() => back('recipes')} onEdit={() => setEdit(true)} editLabel="تعديل المحصول" onMore={() => setMenu(true)} />
    {/* the bag stands on the same sand as «قهوة اليوم», in the same place, so the coffee looks the same wherever it is met */}
    <div className="tc sb ch">
      <div className="sb-tx"><b dir="auto">{baseName(c.name)}</b><OriginWords c={c} size={22} short />{c.roaster?.trim() ? <small className="ch-r" dir="auto">{c.roaster.trim()}</small> : !c.country && <small className="ch-r">بياناته ناقصة · كمّلها متى ما عرفت</small>}</div>
      <div className="ch-b"><Bag c={c} w={132} h={158} /></div>
    </div>

    {mine ? <div className="appr">
        <small>معتمدتك</small>
        <button type="button" className="appr-t" onClick={() => go(`recipe/${mine.id}`)}><b dir="auto"><RName t={labelOf(d, mine, c)} /></b><em className={mine.mode === 'iced' ? 'c' : 'h'}>{mine.mode === 'iced' ? ICED_W : HOT_W}</em><span className="grow" />{mineBy && <Stars n={starsOf(mineBy)} size={16} />}</button>
        {same && beat && <p className="appr-w"><I.Star size={16} filled />الكوب الفايز على {cupDay(beat.brew.created_at)}{diff && ` · ${diff}`}</p>}
        <button className="btn primary big block" onClick={() => go(`brew?recipe=${mine.id}`)}>حضّرها</button></div>
      : <button className="btn primary big block" style={{ marginTop: 12 }} onClick={() => go(`brew?coffee=${c.id}`)}>حضّر</button>}
    {win && beat && !same && <button type="button" className="nx-row win" onClick={() => go(`brew?rebrew=${win.brew.id}&go=1`)}><I.Star size={20} filled /><span className="grow"><small>الكوب الفايز{win.params.mode === 'iced' ? '، بارد' : ''}</small><b>فاز على {cupDay(beat.brew.created_at)}{diff && <em>{diff}</em>}</b></span><span className="nx-go">حضّره<I.Chevron size={14} /></span></button>}
    {next && <button type="button" className="nx-row" onClick={() => go(`brew?next=${next.brewId}&go=1`)}><span className="grow"><small>آخر كوب بتعديلك</small><b>{next.words}</b></span><span className="nx-go">حضّرها<I.Chevron size={14} /></span></button>}
    {!mine && !next && ranked.length === 0 && <p className="small muted center" style={{ margin: '10px 0 0' }}>ما عندكم وصفة له بعد: نجهّز لك وصفة وتحضّرها مباشرة.</p>}

    <div className="section-t">{mine ? 'وصفات ثانية لها' : 'وصفاتها'} <button className="btn soft sm hd-add" onClick={() => go(`recipes/new?coffee=${c.id}`)}><I.Plus size={16} />وصفة</button></div>
    {others.length > 0 && <CoffeeGroup plain c={c} rs={others} />}

    {d.uid && <Journey steps={journey(d, d.uid, c.id)} won={win?.brew.id} />}
    <div className="card cd">
      {c.flavor_notes.length > 0 && <div className="cd-notes" style={{ marginTop: 0 }}>{c.flavor_notes.map(n => <span key={n}>{n}</span>)}</div>}
      <div className="cd-who" style={c.flavor_notes.length ? undefined : { marginTop: 0 }}><Who p={d.profileOf(c.created_by)} prefix="أضافه " /><span>· آخر تعديل {relTime(c.updated_at)}{c.updated_by && c.updated_by !== c.created_by ? ` بواسطة ${d.profileOf(c.updated_by)?.display_name ?? ''}` : ''}</span></div>
      <details className="more"><summary><I.Chevron size={18} />كل التفاصيل</summary>
        <dl className="kv">{ALL.map(([k, l]) => <KV key={k} k={l} v={(c[k] as string) || '—'} />)}
          {c.source_url && <KV k="الرابط" v={<a href={c.source_url} target="_blank" rel="noopener noreferrer">فتح صفحة المحمصة</a>} />}
        </dl>
      </details>
    </div>

    <MenuSheet open={menu} onClose={() => setMenu(false)} items={[
      !!c.source_url && { icon: <I.LinkI />, label: 'صفحة المحمصة', onClick: () => { window.open(c.source_url!, '_blank', 'noopener'); } },
      c.archived_at ? { icon: <I.Undo />, label: 'استعادة المحصول', onClick: () => void run(async () => { const { error } = await supabase.from('coffees').update({ archived_at: null }).eq('id', c.id); if (error) throw error; await d.reload(['coffees']); }, 'تمت الاستعادة') }
        : { icon: <I.Archive />, label: 'أرشفة المحصول', danger: true, onClick: async () => { if (!(await ask({ title: 'أرشفة المحصول؟', text: 'يختفي من الرف، وتبقى تجاربه ووصفاته محفوظة. تقدر ترجعه من «تصفية» في «قهوتنا».', yes: 'أرشفه' }))) return;
          void run(async () => { const { error } = await supabase.from('coffees').update({ archived_at: new Date().toISOString() }).eq('id', c.id); if (error) throw error; await d.reload(['coffees']); back('recipes'); }, 'تمت الأرشفة'); } },
    ]} />
    {askSheet}
    <CoffeeForm open={edit} onClose={() => setEdit(false)} coffee={c} />
  </>);
}

function SavedPhoto({ path, onRemove }: { path: string; onRemove: () => void }) {
  const url = useSignedUrl(path);
  return <span className="bf fph-f">{url && <img src={url} alt="" />}<button type="button" className="fph-x" aria-label="إزالة الصورة" onClick={onRemove}><I.Close size={14} /></button></span>;
}

function KV({ k, v }: { k: string; v: ReactNode }) { return <><dt>{k}</dt><dd>{v}</dd></>; }
