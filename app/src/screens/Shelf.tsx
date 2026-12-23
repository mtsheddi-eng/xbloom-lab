// The shelf: every coffee of the house standing as its own bag, three on a board, the last one brewed first.
// «حضّر» picks from it (the bag leaves the shelf and the next page opens behind it), «قهوتنا» opens a coffee from it.
import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import { baseName } from '../domain/taste';
import { useBag } from '../lib/freeBag';
import type { Coffee } from '../lib/supabase';

/** a bag standing in a box of w × h, its foot on the box's floor; a photo that keeps its paper stands as a print */
export function Bag({ c, w, h, wait }: { c: Coffee; w: number; h: number; wait?: boolean }) {
  const { bag, has } = useBag(c);
  if (!bag) return <span className="bg-b" style={{ width: w, height: h }}>{(!has || wait) && !has && <span className="bg-i art"><I.BagArt seed={c.id} size={Math.round(Math.min(w, h * .82))} /></span>}</span>;
  const bw = Math.round(Math.min(w, h * bag.ratio, bag.free ? w : w * .8));
  return <span className="bg-b" style={{ width: w, height: h }}><span className={`bg-i ${bag.free ? 'fr' : 'wh'}`} style={{ width: bw, height: Math.round(bw / bag.ratio) }}><img src={bag.src} alt="" draggable={false} /></span></span>;
}

const PER = 3;
export function Shelf({ coffees, onPick, onAdd }: { coffees: Coffee[]; onPick: (c: Coffee, bag: HTMLElement) => void; onAdd?: () => void }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(() => Math.min(536, window.innerWidth) - 36);
  useEffect(() => { const f = () => { if (box.current) setW(box.current.clientWidth); }; f(); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const slots: (Coffee | 'add' | null)[] = [...coffees, ...(onAdd ? ['add' as const] : [])]; while (slots.length % PER) slots.push(null);
  const bw = Math.min(104, Math.round(w / PER - 20)), full = bw * 1.24,
    bh = Math.round(slots.length === PER * 3 ? Math.max(84, Math.min(full, (window.innerHeight - 232) / 3 - 92)) : full);   // three boards are made to show whole, names included, without scrolling
  return <div className="shf" ref={box}>{Array.from({ length: slots.length / PER }, (_, k) => <div className="shf-r" key={k}>
    {slots.slice(k * PER, k * PER + PER).map((c, i) => {
      if (!c) return <span key={`e${i}`} aria-hidden />;
      if (c === 'add') return <button key="add" type="button" className="shf-c" aria-label="محصول جديد" onClick={onAdd}><span className="shf-add" style={{ width: Math.round(bw * .84), height: Math.round(bh * .9), marginTop: Math.round(bh * .1) }}><I.Plus size={26} /></span><b>محصول جديد</b><small>صوّر الكيس</small></button>;
      const o = originOf(c), land = o?.ar ?? c.country?.trim();
      return <button key={c.id} type="button" className="shf-c" onClick={e => onPick(c, e.currentTarget.querySelector<HTMLElement>('.bg-b')!)}><Bag c={c} w={bw} h={bh} /><b dir="auto">{baseName(c.name)}</b>
        <small>{o && <Flag code={o.code} size={18} />}{land && <span>{land}</span>}</small></button>;
    })}<i aria-hidden style={{ top: bh - 1 }} /></div>)}</div>;
}

const S = (a: number, m: number, b: number, u: number) => { const c = 2 * m - (a + b) / 2; return (1 - u) ** 2 * a + 2 * u * (1 - u) * c + u * u * b; };   // one curve through three points
const MS = 680, SWAP = 330;
/** One unbroken flight: off the shelf, large in the middle, then into the flag at the top of the next page. The speed eases in the middle but never stops,
 *  so there is no corner to feel. `then` opens the next page while the bag is still in the air. The copy is drawn at its largest size and scaled down (never blurry) */
export function liftBag(bag: HTMLElement, then: () => void) {
  const pic = bag.querySelector<HTMLElement>('.bg-i') ?? bag, a = pic.getBoundingClientRect(), box = bag.closest<HTMLElement>('.shf');
  if (!a.width || !pic.animate || !box) { then(); return; }
  const Z = Math.min(2.6, 212 / a.height), W = a.width * Z, H = a.height * Z, k = pic.cloneNode(true) as HTMLElement;
  k.classList.add('bg-fly'); k.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;margin:0;z-index:40;pointer-events:none;will-change:transform,opacity`;
  const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, xm = innerWidth / 2, ym = Math.min(innerHeight * .42, 340), app = box.getBoundingClientRect(), x1 = app.right - 28, y1 = 112;
  const fr = Array.from({ length: 41 }, (_, i) => { const t = i / 40, u = t - .86 * Math.sin(4 * Math.PI * t) / (4 * Math.PI), z = Math.exp(S(Math.log(1 / Z), 0, Math.log(.2), u));
    return { transform: `translate3d(${(S(x0, xm, x1, u) - W / 2).toFixed(2)}px,${(S(y0, ym, y1, u) - H / 2).toFixed(2)}px,0) scale(${z.toFixed(4)})`, opacity: u < .7 ? 1 : Math.max(0, 1 - (u - .7) / .26) }; });
  document.body.append(k); pic.style.visibility = 'hidden';
  box.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px)' }], { duration: 300, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
  const go = k.animate(fr, { duration: MS, easing: 'linear', fill: 'forwards' });
  const end = () => k.remove(); go.onfinish = end; go.oncancel = end;
  window.setTimeout(then, SWAP);
}

let left: { id: string; r: DOMRect; t: number } | null = null;
/** «قهوتنا» → the coffee's page: the same bag moves from its place on the shelf to its place there */
export const leaveFrom = (c: Coffee, bag: HTMLElement) => { left = { id: c.id, r: (bag.querySelector('.bg-i') ?? bag).getBoundingClientRect(), t: performance.now() }; };
export function arriveAt(id: string, el: HTMLElement | null) {
  const f = left; left = null; const pic = el?.querySelector<HTMLElement>('.bg-i'); if (!f || !pic?.animate || f.id !== id || performance.now() - f.t > 700) return;
  const b = pic.getBoundingClientRect(); if (!b.width) return;
  pic.animate([{ transform: `translate(${f.r.left + f.r.width / 2 - b.left - b.width / 2}px,${f.r.top + f.r.height / 2 - b.top - b.height / 2}px) scale(${f.r.width / b.width})` }, { transform: 'none' }], { duration: 460, easing: 'cubic-bezier(.3,.7,.2,1)' });
}
