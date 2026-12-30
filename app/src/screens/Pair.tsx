// The second cup on the prep page: a quiet line that asks, the sheet that picks, and what both take from the tank.
import { useState } from 'react';
import { HOT_W, ICED_W } from '../lib/ar';
import { labelOf } from '../lib/loop';
import { rankRecipesForCoffee } from '../lib/insights';
import { cupOf, lastBrewed, secondChoices, waterFor, type Cup } from '../lib/pair';
import { baseName } from '../domain/taste';
import { sanitizeRinse } from '../machine/rinse';
import { useStore } from '../lib/store';
import { Sheet } from '../ui/kit';
import * as I from '../ui/icons';

const word = (m: string) => m === 'iced' ? 'بارد' : 'حار';
type D = ReturnType<typeof useStore>;
export const cupName = (d: D, c: Cup) => { const f = d.coffees.find(x => x.id === c.recipe.coffee_id); return f ? baseName(f.name) : c.recipe.title; };
export const cupLabel = (d: D, c: Cup) => `${cupName(d, c)}، ${word(c.params.mode)}`;
const way = (c: Cup) => <span className={`ph-mode ${c.params.mode === 'iced' ? 'cold' : 'hot'}`}>{c.params.mode === 'iced' ? ICED_W : HOT_W}</span>;

export function PairRow({ first, second, off, begun, onPick, onSwap }: { first: Cup; second: Cup | null; /** the machine is working */ off: boolean; /** something is already weighed: the order stays */ begun: boolean; onPick: (c: Cup | null) => void; onSwap: () => void }) {
  const d = useStore(), [open, setOpen] = useState(false);
  const sheet = open && <PickSecond first={first} has={!!second} onClose={() => setOpen(false)} onPick={c => { setOpen(false); onPick(c); }} />;
  if (!second) return <><button type="button" className="w2" disabled={off} onClick={() => setOpen(true)}><span className="w2-p" aria-hidden><I.Plus size={17} /></span><b>وراه كوب ثاني؟</b></button>{sheet}</>;
  return <><div className="w2 on">
    <div className="w2-l"><i>1</i><b>{word(first.params.mode)}</b><span aria-hidden>←</span><i className="q">2</i>
      <button type="button" className="w2-n" disabled={off} aria-label={`الكوب الثاني: ${cupLabel(d, second)}. تغيير`} onClick={() => setOpen(true)}><b dir="auto">{cupName(d, second)}</b><b>{word(second.params.mode)}</b></button>
      {!begun && !off && <button type="button" className="link-btn" onClick={onSwap}>بدّل الترتيب</button>}</div>
    <p>الماء للكوبين مع الترطيب <b><bdi dir="ltr">{waterFor(first.params, second.params, sanitizeRinse(d.prefs.rinse).ml)} ml</bdi></b> · شيّك الخزان</p>
  </div>{sheet}</>;
}

function PickSecond({ first, has, onPick, onClose }: { first: Cup; has: boolean; onPick: (c: Cup | null) => void; onClose: () => void }) {
  const d = useStore(), [all, setAll] = useState(false), [cid, setCid] = useState<string | null>(null), last = lastBrewed(d);
  const row = (c: Cup, title: string, sub: string, k: string) => <button key={k} type="button" className="pk-r" onClick={() => onPick({ recipe: c.recipe, version: c.version, params: c.params })}><span className="grow"><b dir="auto">{title}</b><small><span dir="auto">{sub}</span> · <bdi dir="ltr">{c.params.doseG} g</bdi></small></span>{way(c)}</button>;
  const label = (c: Cup) => labelOf(d, c.recipe, d.coffees.find(x => x.id === c.recipe.coffee_id));
  const coffees = d.coffees.filter(c => !c.archived_at).map(c => ({ c, cups: rankRecipesForCoffee(d, d.uid!, c.id).map(x => cupOf(d, x.recipe)).filter((x): x is Cup => !!x) })).filter(x => x.cups.length)
    .sort((a, b) => (last.get(b.c.id) ?? '').localeCompare(last.get(a.c.id) ?? ''));
  const one = coffees.find(x => x.c.id === cid);
  const WHY = { way: 'نفس المحصول', again: 'نفس الكوب مرة ثانية', mine: 'معتمدتك' };
  return <Sheet open onClose={onClose} title={one ? `وصفات ${baseName(one.c.name)}` : all ? 'اختر المحصول' : 'وش الكوب الثاني؟'}>
    <div className="pk">
      {one ? one.cups.map(c => row(c, label(c), first.recipe.id === c.recipe.id ? 'نفس وصفة الأول' : 'البن', c.recipe.id))
        : all ? coffees.map(({ c, cups }) => <button key={c.id} type="button" className="pk-r" onClick={() => setCid(c.id)}><span className="grow"><b dir="auto">{baseName(c.name)}</b><small>{c.roaster?.trim() ? <bdi>{c.roaster.trim()}</bdi> : cups.length === 1 ? 'وصفة وحدة' : `الوصفات: ${cups.length}`}</small></span><I.Chevron size={16} /></button>)
        : <>{secondChoices(d, d.uid!, first).map(c => row(c, cupName(d, c), `${WHY[c.why]} · ${label(c)}`, c.why + c.recipe.id))}
          <button type="button" className="pk-r" onClick={() => setAll(true)}><b className="grow">محصول أو وصفة ثانية</b><I.Chevron size={16} /></button>
          {has && <button type="button" className="pk-no" onClick={() => onPick(null)}>بدون كوب ثاني</button>}</>}
      {(one || all) && <button type="button" className="pk-no" onClick={() => one ? setCid(null) : setAll(false)}>رجوع</button>}
    </div>
  </Sheet>;
}
