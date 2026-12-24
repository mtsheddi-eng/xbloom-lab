// «قهوة اليوم»: the bag stands on its own. A photo on white paper is cut to the bag and its paper made pure white, so no edge of the photo shows;
// any other photo (a table, a bag that fills the frame) stays whole with soft corners. The saved photo is never changed.
import { useEffect, useRef, useState } from 'react';
import type { Coffee } from './supabase';
import { clearPaper, seeBag } from './bagCut';
import { CUT, onClear, fromDevice, keepOnDevice, loadPhoto, mainPhoto, todayPhoto, useSignedUrl } from './photos';

export interface FreeBag { src: string; ratio: number; free: boolean }
const done = new Map<string, FreeBag>();
export const freeBagOf = (key: string) => done.get(key);

/** the picture to show for a photo already on the device (an object URL); on any trouble the photo as it is */
export function freeBag(key: string, url: string): Promise<FreeBag> {
  const had = done.get(key); if (had) return Promise.resolve(had);
  let p = going.get(key);
  if (!p) { p = line.then(() => cut(key, url)); going.set(key, p); line = p.then(() => undefined, () => undefined); void p.finally(() => going.delete(key)).catch(() => undefined); }
  return p;
}
const drawn = new Map<string, HTMLImageElement>();   // kept decoded, so a bag is on the screen in the same frame as its name
const going = new Map<string, Promise<FreeBag>>();
onClear.add(() => { done.clear(); drawn.clear(); });
let line: Promise<void> = Promise.resolve();   // a shelf of bags is cut one after another, so the page never freezes
async function cut(key: string, url: string): Promise<FreeBag> {
  const kept = await fromDevice(CUT + key).catch(() => null);
  if (kept) try { const src = URL.createObjectURL(kept), i = new Image(); i.src = src; await i.decode(); drawn.set(key, i); const b = { src, ratio: i.naturalWidth / i.naturalHeight, free: kept.type === 'image/png' }; done.set(key, b); return b; } catch { /* cut it again */ }
  const im = new Image(); im.src = url; await im.decode();
  const nw = im.naturalWidth, nh = im.naturalHeight; let out: FreeBag = { src: url, ratio: nw / nh, free: false };
  try {
    const k = Math.min(1, 220 / Math.max(nw, nh)), W = Math.max(1, Math.round(nw * k)), H = Math.max(1, Math.round(nh * k));
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(im, 0, 0, W, H);
    const b = seeBag(g.getImageData(0, 0, W, H).data, W, H);
    if (b.free) {
      const sx = Math.max(0, b.x - 1) / k, sy = Math.max(0, b.y - 1) / k, sw = Math.min(nw - sx, (b.w + 2) / k), sh = Math.min(nh - sy, (b.h + 1) / k), z = Math.min(1, 540 / Math.max(sw, sh));
      const o = document.createElement('canvas'); o.width = Math.round(sw * z); o.height = Math.round(sh * z); const q = o.getContext('2d')!; q.imageSmoothingQuality = 'high'; q.drawImage(im, sx, sy, sw, sh, 0, 0, o.width, o.height);
      const d = q.getImageData(0, 0, o.width, o.height), p = d.data, m = b.paper.map(v => 255 / v);
      for (let i = 0; i < p.length; i += 4) { p[i] *= m[0]; p[i + 1] *= m[1]; p[i + 2] *= m[2]; if (Math.min(p[i], p[i + 1], p[i + 2]) >= 247) p[i] = p[i + 1] = p[i + 2] = 255; }
      const cutOut = clearPaper(p, o.width, o.height);
      q.putImageData(d, 0, 0);
      const blob = await new Promise<Blob | null>(r => o.toBlob(r, cutOut ? 'image/png' : 'image/jpeg', .92)); if (blob) { void keepOnDevice(CUT + key, blob).catch(() => undefined); out = { src: URL.createObjectURL(blob), ratio: o.width / o.height, free: cutOut }; }
    }
  } catch { /* the photo as it is */ }
  try { const i = new Image(); i.src = out.src; await i.decode(); drawn.set(key, i); } catch { /* it draws itself later */ }
  done.set(key, out); return out;
}

/** a coffee's bag, ready to stand anywhere: undefined while its photo is on the way (`has` says there is one) */
export function useBag(c: Coffee, today = false): { bag?: FreeBag; has: boolean; late: boolean } {
  const key = (today ? todayPhoto(c) : mainPhoto(c)) ?? '', url = useSignedUrl(key);
  const [bag, setBag] = useState(() => freeBagOf(key));   // ready at once when coming back
  useEffect(() => { let on = true; setBag(freeBagOf(key)); if (url) freeBag(key, url).then(b => { if (on) setBag(b); }, () => undefined); return () => { on = false; }; }, [key, url]);
  const early = useRef(!!bag || !key);
  return { bag, has: !!key, late: !early.current };
}

/** gets every bag ready before it is asked for: the shelf's first, then those of «قهوة اليوم» */
export async function warmBags(cs: Coffee[]) {
  const one = async (k?: string) => { if (!k || done.has(k)) return; const u = await loadPhoto(k); if (u) await freeBag(k, u).catch(() => undefined); };
  await Promise.all(cs.map(c => one(mainPhoto(c)))); await Promise.all(cs.map(c => one(todayPhoto(c))));
}
