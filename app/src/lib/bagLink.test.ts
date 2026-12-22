import { describe, expect, it } from 'vitest';
import { cleanPage, original, pageImages, privateIp, safeUrl } from '../../../supabase/functions/bagphoto/extract';
import { linkIn } from './linkIn';
import { floodPaper, mainBox, onPaper, place, unlikeEdge } from './bagStudio';

describe('product page → photos', () => {
  it('zid and salla resizers give the original file', () => {
    expect(original('https://img.zid.store/img/w=1200,h=630,q=90,fit=pad,background=white/https://media.zid.store/a/b.png')).toBe('https://media.zid.store/a/b.png');
    expect(original('https://cdn.salla.sa/cdn-cgi/image/fit=scale-down,width=400/GleZa/x.jpg')).toBe('https://cdn.salla.sa/GleZa/x.jpg');
  });
  it('structured data first, no logos, no repeats', () => {
    const html = `<img class="logo" src="https://cdn.x.sa/a.png"><meta property="og:image" content="https://cdn.x.sa/share.jpg"><meta property="og:image:width" content="600">
      <script type="application/ld+json">{"@type":"Product","image":["https:\\/\\/cdn.x.sa\\/bag.jpg"]}</script><img src="/p/2.webp?a=1&amp;b=2"><img src="https://cdn.x.sa/bag.jpg"><img src="data:image/gif;base64,AA"><img src="https://cdn.x.sa/payment-mada.png">`;
    expect(pageImages(html, 'https://x.sa/p/1')).toEqual(['https://cdn.x.sa/bag.jpg', 'https://cdn.x.sa/share.jpg', 'https://x.sa/p/2.webp?a=1&b=2']);
  });
  it('refuses anything that is not a public https address', () => {
    for (const u of ['http://x.sa/a', 'https://127.0.0.1/', 'https://localhost/', 'https://[::1]/', 'https://a.internal/', 'https://x.sa:8443/', 'https://u:p@x.sa/', 'file:///etc/passwd', 'https://2130706433/']) expect(safeUrl(u)).toBeNull();
    for (const ip of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(privateIp(ip)).toBe(true);
    for (const ip of ['104.18.2.3', '2606:4700::1']) expect(privateIp(ip)).toBe(false);
  });
  it('finds the link in a shared text', () => { expect(linkIn('قوجي 250 جرام https://12cups.com.sa/products/x شوف')).toBe('https://12cups.com.sa/products/x'); expect(linkIn('قوجي')).toBeNull(); });
});

const img = (W: number, H: number, bg: number[], bag: [number, number, number, number, number[]]) => { const data = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [x0, y0, w, h, c] = bag, p = x >= x0 && x < x0 + w && y >= y0 && y < y0 + h ? c : bg; data.set([...p, 255], (y * W + x) * 4); } return { data, width: W, height: H }; };
describe('one look for every bag', () => {
  const set = (p: ReturnType<typeof img>, x0: number, y0: number, w: number, h: number, c: number[]) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) p.data.set([...c, 255], (y * p.width + x) * 4); return p; };
  it('plain light backdrop: the bag is found wherever it stands', () => { const p = img(100, 100, [236, 234, 230], [5, 20, 40, 60, [40, 60, 40]]); expect(onPaper(p)).toBe(true); expect(mainBox(floodPaper(p), 100, 100)).toEqual({ x: 5, y: 20, w: 40, h: 60 }); });
  it('a soft shadow beside the bag does not push it off centre', () => { const p = img(100, 100, [255, 255, 255], [30, 20, 30, 60, [40, 60, 40]]); for (let i = 0; i < 25; i++) set(p, 60 + i, 60, 1, 20, [190 + i * 2.6, 190 + i * 2.6, 190 + i * 2.6]); for (let i = 0; i < 10; i++) set(p, 60, 50 + i, 25, 1, [255 - i * 6, 255 - i * 6, 255 - i * 6]); const b = mainBox(floodPaper(p), 100, 100)!; expect(b.x).toBe(30); expect(b.w).toBeLessThan(34); });
  it('print beside the bag is dropped', () => { const p = set(img(100, 100, [255, 255, 255], [30, 30, 40, 50, [20, 20, 20]]), 85, 4, 10, 5, [0, 0, 0]), bg = floodPaper(p); expect(mainBox(bg, 100, 100)).toEqual({ x: 30, y: 30, w: 40, h: 50 }); expect(bg[6 * 100 + 90]).toBe(1); });
  it('a scene: the bag is what does not look like the edges', () => { const p = set(img(100, 100, [190, 160, 130], [8, 30, 35, 55, [20, 70, 50]]), 0, 80, 100, 20, [150, 120, 95]); set(p, 8, 30, 35, 55, [20, 70, 50]); expect(onPaper(p)).toBe(false); expect(mainBox(unlikeEdge(p), 100, 100)).toEqual({ x: 8, y: 30, w: 35, h: 55 }); });
  it('any bag shape is centred; a nudge moves it, zoom keeps its middle', () => { for (const b of [{ w: 40, h: 60 }, { w: 90, h: 40 }]) { const p = place(b), z = place(b, { dx: 0, dy: 0, zoom: 2 }), m = place(b, { dx: 0.1, dy: 0, zoom: 1 }); for (const q of [p, z]) { expect(q.x + q.w / 2).toBeCloseTo(480); expect(q.y + q.h / 2).toBeCloseTo(600); } expect(m.x - p.x).toBeCloseTo(96); } });
  it('ad tails are not kept in the link', () => expect(cleanPage('https://x.sa/p/1?gad_source=1&gclid=abc&v=2#r')).toBe('https://x.sa/p/1?v=2'));
});
