// Every bag photo the same way: the bag found, centred at one size on a 4:5 card; a light backdrop turns white. The person may then nudge or zoom it.
export const CARD = { w: 960, h: 1200, pad: 0.09 };
export interface Box { x: number; y: number; w: number; h: number }
export interface Nudge { dx: number; dy: number; zoom: number }   // dx/dy in card widths/heights
export const NO_NUDGE: Nudge = { dx: 0, dy: 0, zoom: 1 };
type Px = { data: Uint8ClampedArray; width: number; height: number };

const lo = (d: Uint8ClampedArray, i: number) => Math.min(d[i], d[i + 1], d[i + 2]), hi = (d: Uint8ClampedArray, i: number) => Math.max(d[i], d[i + 1], d[i + 2]);
const paper = (d: Uint8ClampedArray, i: number) => { const a = lo(d, i); return a >= 178 && hi(d, i) - a <= 34; };   // white, grey-white, cream: a studio backdrop or its soft shadow
const edge = (W: number, H: number) => { const e: number[] = []; for (let x = 0; x < W; x++) e.push(x, (H - 1) * W + x); for (let y = 1; y < H - 1; y++) e.push(y * W, y * W + W - 1); return e; };

/** Is the photo standing on a light backdrop (plain, shaded or gradient)? */
export const onPaper = ({ data, width: W, height: H }: Px) => { const e = edge(W, H); return e.filter(p => paper(data, p * 4)).length / e.length >= 0.8; };

/** Light pixels reached from the edge without crossing a sharp line: the backdrop. White print and white bags with an outline stay. */
export function floodPaper({ data, width: W, height: H }: Px, step = 9): Uint8Array {
  const out = new Uint8Array(W * H), st: number[] = [];
  for (const p of edge(W, H)) if (!out[p] && paper(data, p * 4)) { out[p] = 1; st.push(p); }
  while (st.length) {
    const p = st.pop()!, x = p % W, i = p * 4;
    const go = (q: number) => { if (out[q]) return; const j = q * 4; if (Math.max(Math.abs(data[i] - data[j]), Math.abs(data[i + 1] - data[j + 1]), Math.abs(data[i + 2] - data[j + 2])) <= step && paper(data, j)) { out[q] = 1; st.push(q); } };
    if (x) go(p - 1); if (x < W - 1) go(p + 1); if (p >= W) go(p - W); if (p < W * (H - 1)) go(p + W);
  }
  return out;
}

/** On a scene: whatever does not look like the colours along the edge. */
export function unlikeEdge({ data, width: W, height: H }: Px, tol = 46): Uint8Array {
  const count = new Map<number, number>(), e = edge(W, H), key = (i: number) => (data[i] >> 4 << 8) | (data[i + 1] >> 4 << 4) | (data[i + 2] >> 4);
  for (const p of e) count.set(key(p * 4), (count.get(key(p * 4)) ?? 0) + 1);
  const cols = [...count].filter(([, n]) => n >= e.length * 0.01).map(([k]) => [((k >> 8) << 4) + 8, ((k >> 4 & 15) << 4) + 8, ((k & 15) << 4) + 8]);
  const memo = new Map<number, number>(), bg = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) { const k = key(p * 4); let v = memo.get(k); if (v == null) { const c = [((k >> 8) << 4) + 8, ((k >> 4 & 15) << 4) + 8, ((k & 15) << 4) + 8]; v = cols.some(m => Math.max(Math.abs(m[0] - c[0]), Math.abs(m[1] - c[1]), Math.abs(m[2] - c[2])) <= tol) ? 1 : 0; memo.set(k, v); } bg[p] = v; }
  return bg;
}

/** The bag's box: the largest piece and anything of real size touching its area; loose print and specks are marked as backdrop. Null = nothing sensible. */
export function mainBox(bg: Uint8Array, W: number, H: number, keep = 0.35): Box | null {
  const id = new Int32Array(W * H), parts: { n: number; x0: number; x1: number; y0: number; y1: number }[] = [{ n: 0, x0: 0, x1: 0, y0: 0, y1: 0 }], st: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (bg[s] || id[s]) continue;
    const k = parts.length, b = { n: 0, x0: W, x1: 0, y0: H, y1: 0 }; id[s] = k; st.push(s);
    while (st.length) {
      const p = st.pop()!, x = p % W, y = (p / W) | 0; b.n++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      const go = (q: number) => { if (!bg[q] && !id[q]) { id[q] = k; st.push(q); } };
      if (x) go(p - 1); if (x < W - 1) go(p + 1); if (p >= W) go(p - W); if (p < W * (H - 1)) go(p + W);
    }
    parts.push(b);
  }
  const area = (b: { x0: number; x1: number; y0: number; y1: number }) => (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);
  let top = 0; parts.forEach((b, i) => { if (b.n > parts[top].n) top = i; });
  if (!top) return null;
  const m = parts[top], ok = parts.map((b, i) => i > 0 && (i === top || b.n >= m.n * keep || (b.x0 >= m.x0 && b.x1 <= m.x1 && b.y0 >= m.y0 && b.y1 <= m.y1)));
  for (let p = 0; p < W * H; p++) if (id[p] && !ok[id[p]]) bg[p] = 1;
  const B = parts.reduce((a, b, i) => ok[i] ? { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) } : a, { x0: W, x1: 0, y0: H, y1: 0 });
  return m.n < W * H * 0.015 || area(B) < W * H * 0.02 ? null : { x: B.x0, y: B.y0, w: B.x1 - B.x0 + 1, h: B.y1 - B.y0 + 1 };
}

/** Where the bag goes on the card: as large as the margins allow, centred, then the person's nudge. Zoom keeps the bag's middle in place. */
export function place(b: { w: number; h: number }, n: Nudge = NO_NUDGE, card = CARD): Box {
  const m = card.w * card.pad, k = Math.min((card.w - 2 * m) / b.w, (card.h - 2 * m) / b.h) * n.zoom, w = b.w * k, h = b.h * k;
  return { x: (card.w - w) / 2 + n.dx * card.w, y: (card.h - h) / 2 + n.dy * card.h, w, h };
}

export interface Prep { img: HTMLCanvasElement; box: Box; pad: number; fill: string; found: boolean; small: boolean }
/** Reads the photo once: finds the bag and whitens a light backdrop. */
export async function prepare(src: Blob): Promise<Prep> {
  const bmp = await createImageBitmap(src), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), W = Math.max(1, Math.round(bmp.width * k)), H = Math.max(1, Math.round(bmp.height * k));
  const img = document.createElement('canvas'); img.width = W; img.height = H;
  const c = img.getContext('2d', { willReadFrequently: true })!; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.drawImage(bmp, 0, 0, W, H);
  const px = c.getImageData(0, 0, W, H), light = onPaper(px), bg = light ? floodPaper(px) : unlikeEdge(px), box = mainBox(bg, W, H);
  let fill = '#fff';
  if (light && box) { for (let p = 0; p < W * H; p++) if (bg[p]) px.data[p * 4] = px.data[p * 4 + 1] = px.data[p * 4 + 2] = 255; c.putImageData(px, 0, 0); }
  else { const e = edge(W, H), med = [0, 1, 2].map(q => e.map(p => px.data[p * 4 + q]).sort((a, b) => a - b)[e.length >> 1]); fill = `rgb(${med.join(',')})`; }
  const sides = box ? [box.x <= W * .01, box.y <= H * .01, box.x + box.w >= W * .99, box.y + box.h >= H * .99].filter(Boolean).length : 4;
  // a printed design (lines of text on one dark colour) is not a bag on a scene: its box is mostly empty
  let solid = 0; if (box) for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) solid += bg[y * W + x] ? 0 : 1;
  const whole = !box || (!light && solid < box.w * box.h * 0.5) || (!light && (sides >= 2 || box.w * box.h > W * H * 0.7));   // the photo IS the bag / a full design: show all of it
  const b = whole ? { x: 0, y: 0, w: W, h: H } : box!;
  return { img, box: b, pad: whole ? 0 : CARD.pad, fill, found: !whole, small: Math.max(b.w, b.h) < 420 };
}

/** Draws the card (any canvas size, same shape). */
export function draw(p: Prep, n: Nudge, out: HTMLCanvasElement) {
  const c = out.getContext('2d')!, s = out.width / CARD.w, b = place(p.box, n, { ...CARD, pad: p.pad }), k = b.w / p.box.w;
  c.fillStyle = p.fill; c.fillRect(0, 0, out.width, out.height); c.imageSmoothingQuality = 'high';
  c.drawImage(p.img, (b.x - p.box.x * k) * s, (b.y - p.box.y * k) * s, p.img.width * k * s, p.img.height * k * s);
}
export async function finish(p: Prep, n: Nudge): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = CARD.w; c.height = CARD.h; draw(p, n, c);
  return await new Promise<Blob>((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', 0.92));
}
