// Every bag photo the same way: background to white, empty edges cut, the bag centred at one size on a white 4:5 card.
export const CARD = { w: 960, h: 1200, pad: 0.07 };
export interface Box { x: number; y: number; w: number; h: number }
type Px = { data: Uint8ClampedArray; width: number; height: number };

/** The photo's backdrop when it is one light, plain colour all around the edge; null for anything else (a table, a scene, a dark design). */
export function backdrop({ data, width: W, height: H }: Px): [number, number, number] | null {
  const e: number[][] = [], add = (x: number, y: number) => { const i = (y * W + x) * 4; e.push([data[i], data[i + 1], data[i + 2]]); };
  for (let x = 0; x < W; x += 2) { add(x, 0); add(x, H - 1); }
  for (let y = 0; y < H; y += 2) { add(0, y); add(W - 1, y); }
  const med = [0, 1, 2].map(k => e.map(p => p[k]).sort((a, b) => a - b)[e.length >> 1]) as [number, number, number];
  const near = e.filter(p => Math.max(...p.map((v, k) => Math.abs(v - med[k]))) <= 18).length / e.length;
  return near >= 0.85 && Math.min(...med) >= 205 ? med : null;
}

/** Loose bits beside the bag (a printed «250 g», a store stamp) count as backdrop: anything under 6% of the largest piece goes. */
function dropBits(seen: Uint8Array, W: number, H: number) {
  const id = new Int32Array(W * H), size = [0], st: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || id[s]) continue;
    const n = size.length; let c = 0; id[s] = n; st.push(s);
    while (st.length) { const p = st.pop()!, x = p % W; c++; const go = (q: number) => { if (!seen[q] && !id[q]) { id[q] = n; st.push(q); } }; if (x) go(p - 1); if (x < W - 1) go(p + 1); if (p >= W) go(p - W); if (p < W * (H - 1)) go(p + W); }
    size.push(c);
  }
  const min = size.reduce((a, b) => Math.max(a, b), 0) * 0.06;
  for (let p = 0; p < W * H; p++) if (id[p] && size[id[p]] < min) seen[p] = 1;
}

/** Paints the backdrop white (only what is connected to the edge, so white print on the bag stays) and returns the bag's box; null = nothing sensible found. */
export function whiten(px: Px, bg: [number, number, number], tol = 20): Box | null {
  const { data, width: W, height: H } = px, seen = new Uint8Array(W * H), st: number[] = [];
  const dist = (p: number) => Math.max(Math.abs(data[p * 4] - bg[0]), Math.abs(data[p * 4 + 1] - bg[1]), Math.abs(data[p * 4 + 2] - bg[2]));
  const push = (p: number) => { if (!seen[p] && dist(p) <= tol) { seen[p] = 1; st.push(p); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (st.length) { const p = st.pop()!, x = p % W; if (x) push(p - 1); if (x < W - 1) push(p + 1); if (p >= W) push(p - W); if (p < W * (H - 1)) push(p + W); }
  dropBits(seen, W, H);
  const cols = new Uint32Array(W), rows = new Uint32Array(H); let left = 0;
  for (let p = 0; p < W * H; p++) {
    if (seen[p]) { data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 255; } else { cols[p % W]++; rows[(p / W) | 0]++; left++; }
  }
  const span = (a: Uint32Array, min: number) => { let s = 0, e = a.length - 1; while (s < e && a[s] < min) s++; while (e > s && a[e] < min) e--; return [s, e] as const; };
  const [x0, x1] = span(cols, Math.max(2, H * 0.012)), [y0, y1] = span(rows, Math.max(2, W * 0.012));   // a few specks of noise are not the bag
  const b = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  return left < W * H * 0.02 || b.w < W * 0.08 || b.h < H * 0.08 ? null : b;
}

/** Where the box goes on the card: as large as the margins allow, centred. */
export function place(b: { w: number; h: number }, card = CARD): Box {
  const m = card.w * card.pad, k = Math.min((card.w - 2 * m) / b.w, (card.h - 2 * m) / b.h), w = b.w * k, h = b.h * k;
  return { x: (card.w - w) / 2, y: (card.h - h) / 2, w, h };
}

/** Returns the finished card, and whether the backdrop was clean (a busy photo is only cropped to the same shape). */
export async function studio(src: Blob): Promise<{ blob: Blob; clean: boolean; small: boolean }> {
  const bmp = await createImageBitmap(src), k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const a = document.createElement('canvas'); a.width = Math.max(1, Math.round(bmp.width * k)); a.height = Math.max(1, Math.round(bmp.height * k));
  const ac = a.getContext('2d', { willReadFrequently: true })!; ac.fillStyle = '#fff'; ac.fillRect(0, 0, a.width, a.height); ac.drawImage(bmp, 0, 0, a.width, a.height);
  const px = ac.getImageData(0, 0, a.width, a.height), bg = backdrop(px), box = bg ? whiten(px, bg) : null;
  const c = document.createElement('canvas'); c.width = CARD.w; c.height = CARD.h;
  const cc = c.getContext('2d')!; cc.fillStyle = '#fff'; cc.fillRect(0, 0, c.width, c.height); cc.imageSmoothingQuality = 'high';
  if (box) { ac.putImageData(px, 0, 0); const p = place(box); cc.drawImage(a, box.x, box.y, box.w, box.h, p.x, p.y, p.w, p.h); }
  else { const s = Math.max(c.width / a.width, c.height / a.height), w = a.width * s, h = a.height * s; cc.drawImage(a, (c.width - w) / 2, (c.height - h) / 2, w, h); }
  const blob = await new Promise<Blob>((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', 0.92));
  const used = box ?? { w: a.width, h: a.height };
  return { blob, clean: !!box, small: Math.max(used.w, used.h) < 420 };
}
