// «قهوة اليوم»: the bag stands on its own. A photo on white paper is cut to the bag and its paper made pure white, so no edge of the photo shows;
// any other photo (a table, a bag that fills the frame) stays whole with soft corners. The saved photo is never changed.
export interface BagCut { free: boolean; x: number; y: number; w: number; h: number; paper: [number, number, number] }

/** reads the pixels (RGBA): is the edge white paper, what tone is it, and where is the bag */
export function seeBag(px: Uint8ClampedArray, W: number, H: number): BagCut {
  const whole: BagCut = { free: false, x: 0, y: 0, w: W, h: H, paper: [255, 255, 255] };
  const edge: number[] = [], e = Math.max(1, Math.round(Math.min(W, H) * 0.015));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { if (y >= e && y < H - e && x >= e && x < W - e) { x = W - e - 1; continue; } edge.push((y * W + x) * 4); }
  const light = edge.filter(i => Math.min(px[i], px[i + 1], px[i + 2]) >= 232 && Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) <= 14);
  if (light.length < edge.length * 0.86) return whole;
  const mid = (c: number) => { const v = light.map(i => px[i + c]).sort((a, b) => a - b); return v[Math.floor(v.length * .3)]; };
  const paper: BagCut['paper'] = [mid(0), mid(1), mid(2)];
  const ink = (x: number, y: number) => { const i = (y * W + x) * 4; return Math.min(px[i] / paper[0], px[i + 1] / paper[1], px[i + 2] / paper[2]) < 0.92; };
  // the stretch that holds the bag: a small thing standing apart from it (a weight printed in the corner, a crumb of the frame) is left out
  const span = (a: number[], len: number): [number, number] => {
    const on = a.map(v => v > len * 0.02), gap = Math.max(2, Math.round(a.length * 0.03)), runs: [number, number, number][] = [];
    for (let i = 0, off = gap; i < a.length; i++) { if (!on[i]) { off++; continue; } if (off >= gap) runs.push([i, i + 1, a[i]]); else { const r = runs[runs.length - 1]; r[1] = i + 1; r[2] += a[i]; } off = 0; }
    const total = runs.reduce((t, r) => t + r[2], 0), keep = runs.filter(r => r[2] >= total * 0.06);
    return keep.length ? [keep[0][0], keep[keep.length - 1][1]] : [0, 0];
  };
  const rows = new Array(H).fill(0); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink(x, y)) rows[y]++;
  const [y0, y1] = span(rows, W);
  const cols = new Array(W).fill(0); for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) if (ink(x, y)) cols[x]++;
  const [x0, x1] = span(cols, Math.max(1, y1 - y0));
  if ((x1 - x0) * (y1 - y0) < W * H * 0.06) return whole;
  return { free: true, x: x0, y: y0, w: x1 - x0, h: y1 - y0, paper };
}

/** makes the paper around the bag see-through (the card's colour moves behind it). Only paper reached from the edge goes, so white inside the design stays.
 *  A white bag on white paper would be eaten into: that is noticed, nothing is changed, and the photo keeps its paper */
export function clearPaper(p: Uint8ClampedArray, W: number, H: number): boolean {
  const n = W * H, out = new Uint8Array(n), st: number[] = [];
  const paper = (k: number) => { const i = k * 4, lo = Math.min(p[i], p[i + 1], p[i + 2]); return lo > 196 && Math.max(p[i], p[i + 1], p[i + 2]) - lo < 26; };
  const push = (k: number) => { if (!out[k] && paper(k)) { out[k] = 1; st.push(k); } };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (st.length) { const k = st.pop()!, x = k % W; if (x) push(k - 1); if (x < W - 1) push(k + 1); if (k >= W) push(k - W); if (k < n - W) push(k + W); }
  // cleared paper with bag on both sides of it, across and down, is bag that was eaten
  const L = new Int32Array(H).fill(W), R = new Int32Array(H).fill(-1), T = new Int32Array(W).fill(H), B = new Int32Array(W).fill(-1); let kept = 0, eaten = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!out[y * W + x]) { kept++; if (x < L[y]) L[y] = x; if (x > R[y]) R[y] = x; if (y < T[x]) T[x] = y; if (y > B[x]) B[x] = y; }
  for (let y = 0; y < H; y++) for (let x = L[y]; x <= R[y]; x++) if (out[y * W + x] && y > T[x] && y < B[x]) eaten++;
  if (!kept || eaten > kept * 0.08) return false;
  // a soft edge a pixel or two inside the bag, so no white line is left around it
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && !out[Y * W + X]) sum++; }
    p[(y * W + x) * 4 + 3] = Math.round(Math.max(0, Math.min(1, (sum / 25 - 0.56) / 0.4)) * 255);
  }
  return true;
}

export interface FreeBag { src: string; ratio: number; free: boolean }
const done = new Map<string, FreeBag>();
export const freeBagOf = (key: string) => done.get(key);

/** the picture to show for a photo already on the device (an object URL); on any trouble the photo as it is */
export async function freeBag(key: string, url: string): Promise<FreeBag> {
  const had = done.get(key); if (had) return had;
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
      const blob = await new Promise<Blob | null>(r => o.toBlob(r, cutOut ? 'image/png' : 'image/jpeg', .92)); if (blob) out = { src: URL.createObjectURL(blob), ratio: o.width / o.height, free: cutOut };
    }
  } catch { /* the photo as it is */ }
  done.set(key, out); return out;
}
