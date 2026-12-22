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
      // a soft shadow the photo had runs out to nothing at the sides instead of ending in a line
      const fw = o.width, band = Math.round(fw * 0.1);
      for (let y = 0; y < o.height; y++) for (let x = 0; x < band; x++) for (const X of [x, fw - 1 - x]) { const i = (y * fw + X) * 4, lo = Math.min(p[i], p[i + 1], p[i + 2]), hi = Math.max(p[i], p[i + 1], p[i + 2]);
        if (lo > 165 && hi - lo < 18) { const t = x / band; for (let k2 = 0; k2 < 3; k2++) p[i + k2] = 255 - (255 - p[i + k2]) * t * t; } }
      q.putImageData(d, 0, 0);
      const blob = await new Promise<Blob | null>(r => o.toBlob(r, 'image/jpeg', .92)); if (blob) out = { src: URL.createObjectURL(blob), ratio: o.width / o.height, free: true };
    }
  } catch { /* the photo as it is */ }
  done.set(key, out); return out;
}
