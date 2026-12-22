import { describe, expect, it } from 'vitest';
import { original, pageImages, privateIp, safeUrl } from '../../../supabase/functions/bagphoto/extract';
import { linkIn } from './linkIn';
import { backdrop, place, whiten } from './bagStudio';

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
  it('light plain backdrop: whitened and the bag box found', () => { const p = img(100, 100, [236, 234, 230], [30, 20, 40, 60, [40, 60, 40]]), bg = backdrop(p); expect(bg).toEqual([236, 234, 230]); expect(whiten(p, bg!)).toEqual({ x: 30, y: 20, w: 40, h: 60 }); expect([...p.data.slice(0, 3)]).toEqual([255, 255, 255]); });
  it('a small print beside the bag is not part of it', () => { const p = img(100, 100, [255, 255, 255], [30, 30, 40, 50, [20, 20, 20]]); for (let x = 85; x < 95; x++) for (let y = 4; y < 9; y++) p.data.set([0, 0, 0, 255], (y * 100 + x) * 4); expect(whiten(p, [255, 255, 255])).toEqual({ x: 30, y: 30, w: 40, h: 50 }); expect(p.data[(6 * 100 + 90) * 4]).toBe(255); });
  it('a dark design is left alone', () => expect(backdrop(img(60, 60, [70, 80, 80], [20, 20, 20, 20, [255, 255, 255]]))).toBeNull());
  it('any bag shape is centred inside the same margins', () => { for (const b of [{ w: 40, h: 60 }, { w: 90, h: 40 }]) { const p = place(b); expect(p.x + p.w / 2).toBeCloseTo(480); expect(p.y + p.h / 2).toBeCloseTo(600); expect(p.x).toBeGreaterThanOrEqual(67); expect(p.y).toBeGreaterThanOrEqual(67); } });
});
