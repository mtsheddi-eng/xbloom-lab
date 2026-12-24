// The cup of the live screen: one circle that fills with the water the machine really reports, and is rated in the same place when it is full.
// Everything it shows comes in through `of` (a ref written by LiveBrew on each reading); this only draws it, smoothly.
import { useEffect, useRef, type MutableRefObject, type ReactNode } from 'react';

export interface CupNow { level: number; pouring: boolean; big: string; small: string; done: boolean; iced: boolean }
const Z = 272, C = Z / 2, R = 118, LEN = 2 * Math.PI * 126;
export function LiveCup({ of, children }: { of: MutableRefObject<CupNow>; children?: ReactNode }) {
  const cv = useRef<HTMLCanvasElement>(null), arc = useRef<SVGCircleElement>(null);
  useEffect(() => {
    const v = cv.current!, x = v.getContext('2d')!, D = Math.min(3, window.devicePixelRatio || 1); v.width = v.height = Z * D; x.setTransform(D, 0, 0, D, 0, 0);
    let raf = 0, last = performance.now(), s = 0, lv = 0, amp = 0, pour = 0, words = 1;
    const ice = Array.from({ length: 6 }, (_, i) => ({ o: (i - 2.5) * 30 + (i % 2 ? 6 : -4), a: i * 1.3, d: i % 2 * 9 }));
    const tick = (now: number) => {
      raf = 0; if (!arc.current) return; raf = requestAnimationFrame(tick); const dt = Math.min(.05, (now - last) / 1000); if (dt < .012) return; last = now; s += dt;
      const n = of.current; lv += (Math.min(1, n.level) - lv) * Math.min(1, dt * 5); pour += ((n.pouring ? 1 : 0) - pour) * Math.min(1, dt * 7); amp += ((n.pouring ? 1 : .3) - amp) * Math.min(1, dt * 4); words = Math.max(0, Math.min(1, words + (n.done ? -1 : 1) * dt * 2.6));
      arc.current!.setAttribute('stroke-dasharray', `${(LEN * lv).toFixed(1)} 999`); arc.current!.style.stroke = n.done ? '#5E8A4E' : n.iced ? '#4F82AE' : '#C4923E'; arc.current!.style.opacity = lv > .004 ? '1' : '0';
      x.clearRect(0, 0, Z, Z); x.save(); x.beginPath(); x.arc(C, C, R, 0, 7); x.clip(); x.fillStyle = '#FFFDF8'; x.fillRect(0, 0, Z, Z);
      const top = C + R - R * 2 * .84 * lv, w = (i: number, h: number, p: number) => top + Math.sin(i * .034 + s * 5.4 + p) * h * amp + Math.sin(i * .016 - s * 3.4 + p) * h * .7 * amp;
      if (pour > .02) { const o = (q: number) => C + Math.sin(q * .045 + s * 10) * 1.3; x.globalAlpha = pour; x.strokeStyle = '#7A4E2C'; x.lineCap = 'round'; x.lineWidth = 8 * pour; x.beginPath(); x.moveTo(C, 8); for (let q = 8; q < top + 8; q += 8) x.lineTo(o(q), q); x.stroke(); x.strokeStyle = 'rgba(226,184,132,.75)'; x.lineWidth = 2; x.setLineDash([14, 18]); x.lineDashOffset = -s * 250; x.stroke(); x.setLineDash([]); x.globalAlpha = 1; }
      const g = x.createLinearGradient(0, top, 0, C + R); g.addColorStop(0, '#A06D40'); g.addColorStop(.28, '#6E4526'); g.addColorStop(1, '#3D2413');
      const wave = (h: number, p: number) => { x.beginPath(); x.moveTo(0, Z); for (let i = 0; i <= Z; i += 6) x.lineTo(i, w(i, h, p)); x.lineTo(Z, Z); x.closePath(); };
      if (lv > .003) {
        wave(7, 1.8); x.fillStyle = 'rgba(176,124,76,.5)'; x.fill();
        if (n.iced) for (const c of ice) { const y = w(C + c.o, 5, 0) + 4 + c.d; x.save(); x.translate(C + c.o, y); x.rotate(c.a + Math.sin(s * 1.6 + c.o) * .1); x.fillStyle = 'rgba(206,228,246,.92)'; x.strokeStyle = 'rgba(120,168,208,.8)'; x.lineWidth = 1.4; x.beginPath(); x.roundRect?.(-12, -12, 24, 24, 5); x.fill(); x.stroke(); x.restore(); }
        x.globalAlpha = n.iced ? .88 : 1; wave(5, 0); x.fillStyle = g; x.fill(); x.globalAlpha = 1;
        x.strokeStyle = 'rgba(240,212,170,.85)'; x.lineWidth = 2.6; x.beginPath(); for (let i = 0; i <= Z; i += 6) { if (i) x.lineTo(i, w(i, 5, 0)); else x.moveTo(i, w(i, 5, 0)); } x.stroke();
        x.fillStyle = 'rgba(240,212,170,.35)'; for (let i = 0; i < 16; i++) { const u = (s * (.18 + i % 4 * .07) * (.4 + pour) + i * .27) % 1, y = C + R - (C + R - top - 8) * u; x.beginPath(); x.arc(C + Math.sin(i * 2.4) * R * .74 + Math.sin(s * 2 + i) * 3, y, 1.4 + i % 3, 0, 7); x.fill(); }
      }
      // the number: dark on paper, light where the coffee has reached it, with a soft edge so the stream never hides it
      if (words > 0) {
        const put = (a: string, b: string, halo: string) => { x.textAlign = 'center'; x.direction = 'rtl'; x.lineJoin = 'round'; x.strokeStyle = halo; const big = n.big.length > 4 ? 30 : 52; x.font = `700 ${big}px "Thmanyah Sans", sans-serif`; x.lineWidth = 7; x.strokeText(n.big, C, 142); x.fillStyle = a; x.fillText(n.big, C, 142); x.font = '500 16px "Thmanyah Sans", sans-serif'; x.lineWidth = 5; x.strokeText(n.small, C, 172); x.fillStyle = b; x.fillText(n.small, C, 172); };
        // each half of the number is drawn only on its own side of the surface, so nothing has to be painted over
        x.globalAlpha = words;
        if (top > 88) { x.save(); x.beginPath(); x.moveTo(0, 0); for (let i = 0; i <= Z; i += 6) x.lineTo(i, w(i, 5, 0)); x.lineTo(Z, 0); x.closePath(); x.clip(); put('#403128', '#6B5C51', 'rgba(255,253,248,.92)'); x.restore(); }
        if (top < 190) { x.save(); wave(5, 0); x.clip(); put('#FFF6E6', '#F2DFC3', 'rgba(70,42,24,.35)'); x.restore(); }
        x.globalAlpha = 1;
      }
      if (n.done && !n.iced) { x.strokeStyle = '#8C7258'; x.lineWidth = 3.4; x.lineCap = 'round'; for (const k of [-1, 0, 1]) { x.globalAlpha = (1 - words) * (.3 + .14 * Math.sin(s * 2.2 + k * 1.7)); x.beginPath(); for (let u = 0; u <= 1; u += .1) { const y = top - 8 - u * 22, q = C + k * 22 + Math.sin(u * 5.2 - s * 3 + k) * 4; if (u) x.lineTo(q, y); else x.moveTo(q, y); } x.stroke(); } x.globalAlpha = 1; }
      x.restore();
    };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [of]);
  return <div className="lc-w"><canvas ref={cv} aria-hidden /><svg viewBox="0 0 272 272" aria-hidden><circle cx="136" cy="136" r="126" className="lc-t" /><circle ref={arc} cx="136" cy="136" r="126" className="lc-a" transform="rotate(-90 136 136)" /></svg>{children}</div>;
}
