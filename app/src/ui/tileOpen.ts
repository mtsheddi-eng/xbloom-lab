// «الطريقة»: the page opens in the very moment of the tap; the beauty is in the opening itself, never before it.
// The tapped tile grows out over the page that is already there (and can already be touched) and fades; the coffee's name stays where it was. Going back, it folds into its tile again.
type Box = { left: number; top: number; width: number; height: number };
let head: { flag?: DOMRect; name?: DOMRect } | null = null, tile: { box: Box; face: HTMLElement } | null = null;
const EASE = 'cubic-bezier(.22,.8,.25,1)';
const headEls = () => ({ flag: document.querySelector<HTMLElement>('.wz-pg .ph-flag'), name: document.querySelector<HTMLElement>('.wz-pg .ph-n h2') });
const keepHead = () => { const h = headEls(); head = { flag: h.flag?.getBoundingClientRect(), name: h.name?.getBoundingClientRect() }; };

/** just before the page changes. `el`: the tile that was tapped (none on the way back) */
export function before(el?: HTMLElement | null) {
  keepHead(); tile = null; if (!el) return;
  const r = el.getBoundingClientRect(), face = el.cloneNode(true) as HTMLElement; face.removeAttribute('role'); tile = { box: { left: r.left, top: r.top, width: r.width, height: r.height }, face };
}
/** the room under the coffee's name, down to the bar */
function room(): Box {
  const h = document.querySelector('.wz-pg .ph')?.getBoundingClientRect(), n = document.querySelector('.nav')?.getBoundingClientRect(), p = document.querySelector('.wz-pg')?.getBoundingClientRect();
  const top = (h?.bottom ?? 160) + 14, bottom = n && n.height ? n.top - 12 : window.innerHeight - 20; return { left: p?.left ?? 14, top, width: p?.width ?? window.innerWidth - 28, height: Math.max(120, bottom - top) };
}
function play(face: HTMLElement, a: Box, b: Box, back: boolean) {
  const g = document.createElement('div'); g.className = 'mt-fly'; g.setAttribute('aria-hidden', 'true'); Object.assign(g.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  const bg = document.createElement('div'); bg.className = face.className.replace(/\boff\b/, '') + ' mt-bg'; const ic = face.querySelector<HTMLElement>('.mt-ic'); const pic = document.createElement('div'); pic.className = bg.className.replace('mt-bg', 'mt-pic'); if (ic) pic.append(ic);
  g.append(bg, pic); document.body.append(g);
  const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2, big = `translate(${dx}px,${dy}px) scale(${b.width / a.width},${b.height / a.height})`, far = `translate(${dx}px,${dy * .55}px) scale(1.9)`;
  const o = { duration: back ? 240 : 300, easing: EASE, fill: 'both' as const };
  const fr = back ? [{ transform: big, opacity: 0 }, { opacity: .8, offset: .5 }, { transform: 'none', opacity: 1 }] : [{ transform: 'none', opacity: 1 }, { opacity: .82, offset: .35 }, { transform: big, opacity: 0 }];
  const m = bg.animate(fr, o); pic.animate(back ? [{ transform: far, opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: 'none', opacity: 1 }, { transform: far, opacity: 0 }], o);
  const end = () => g.remove(); m.onfinish = end; m.oncancel = end; window.setTimeout(end, 600);
}
/** right after it changed, before anything is painted. `into`: the tile to fold back into */
export function after(into?: HTMLElement | null) {
  const h = headEls(), was = head; head = null;
  for (const k of ['flag', 'name'] as const) { const e = h[k], o = was?.[k]; if (!e || !o) continue; const n = e.getBoundingClientRect(), x = o.right - n.right, y = o.top - n.top; if ((Math.abs(x) > .5 || Math.abs(y) > .5) && Math.abs(y) < 60) e.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration: 220, easing: EASE }); }
  if (tile) { play(tile.face, tile.box, room(), false); tile = null; } else if (into) play(into.cloneNode(true) as HTMLElement, into.getBoundingClientRect(), room(), true);
}
