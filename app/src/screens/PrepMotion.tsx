// The moving parts of the prep page. Each one follows something real: the ice's cold follows the scale, the rinse follows the water the machine says it poured,
// and the start is the weighed beans becoming the coffee under the finger. Nothing moves by itself. (Drawn in full even with «less motion» on: the owner's choice.)
import { useEffect, useRef, useState } from 'react';
import { getSession } from '../machine/store';
import { Weather } from '../ui/weather';
import { FULL, Pile, cubeSprite, fit } from '../ui/pile';

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** the card gets colder as the ice goes in: the same frost as on «قهوة اليوم» */
export function Cold({ of }: { of: { current: number } }) {
  const c = useRef<HTMLCanvasElement>(null), bg = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const w = new Weather(c.current!); let v = 0, raf = 0;
    const tick = () => { if (!bg.current) return; const to = clamp(of.current); v += (to - v) * .09; if (Math.abs(to - v) < .003) v = to; bg.current!.style.opacity = (v * .95).toFixed(3); w.set(-.72 * v); raf = 0; if (v !== to) raf = requestAnimationFrame(tick); };
    const id = window.setInterval(() => { if (!raf && Math.abs(clamp(of.current) - v) > .003) raf = requestAnimationFrame(tick); }, 120);
    const warm = window.setTimeout(() => { if (!v) { w.set(-.02); w.set(0); } }, 700);   // the frost is grown now, while nothing moves, not at the first cube
    return () => { window.clearTimeout(warm); window.clearInterval(id); cancelAnimationFrame(raf); w.stop(); };
  }, [of]);
  return <><div ref={bg} className="dk-cold" aria-hidden /><canvas ref={c} className="dk-sky" aria-hidden /></>;
}

/** filter over an empty cup. While the machine rinses: water falls when it really pours, the paper darkens, the cup fills by what was poured. */
export function RinseArt({ on, ml }: { on: boolean; ml: number }) {
  const box = useRef<SVGSVGElement>(null), run = useRef(on); run.current = on;
  const wake = useRef<() => void>(() => undefined);
  useEffect(() => {
    const q = (s: string) => box.current!.querySelector<SVGElement>(s)!, wet = q('.r-wet'), sh = q('.r-sh'), wa = q('.r-wa'), po = q('.r-po'), pl = q('.r-pl'), dr = q('.dk-drops');
    let raf = 0, last = 0, s = 0, wv = 0, cv = 0, top = 0, bot = 0, seen = -1, seenAt = -1e9;
    const tick = (t: number) => {
      const dt = Math.min(.05, Math.max(.001, (t - last) / 1000)); last = t; s += dt;
      const S = getSession(), r = S.run, mine = run.current && r?.kind === 'rinse' && r.brewingT != null, fresh = mine && S.waterAt >= r!.brewingT!, g = fresh ? S.water ?? 0 : 0, done = mine && r!.done;
      if (!fresh) seen = -1; else if (g > seen + .05) { seen = g; seenAt = t; }
      const pours = !!fresh && !done && t - seenAt < 1100 && g > .2;
      const go = (v: number, to: number, k: number) => { const n = v + (to - v) * Math.min(1, dt * k); return Math.abs(to - n) < .002 ? to : n; };
      // the stream comes down from the top and ends from the top
      if (pours) { if (bot >= 1 && top >= 1) { bot = 0; top = 0; } top = go(top, 0, 12); bot = Math.min(1, bot + dt * 4); } else if (bot > 0 && top < 1) { bot = 1; top = Math.min(1, top + dt * 4); }
      wv = go(wv, done ? 1 : clamp(g / (ml * .35)), 4); cv = go(cv, done ? 1 : clamp((g - ml * .12) / (ml * .88)), 3);
      const flow = pours ? 1 : 0, line = `M105 ${(2 + 80 * top).toFixed(1)}V${(2 + 80 * bot).toFixed(1)}`, show = bot > top ? '1' : '0';
      po.setAttribute('d', line); pl.setAttribute('d', line); po.style.opacity = pl.style.opacity = show; pl.setAttribute('stroke-dashoffset', (-s * 190).toFixed(0));
      dr.style.opacity = pours || wv > .003 || bot > top ? '0' : '1';   // the drops wait with you until the real water comes
      const y = 79 + 58 * wv, d = 9 * Math.sin(Math.min(1, wv * 1.05) * Math.PI);
      wet.setAttribute('d', wv > .003 ? `M40 70H170V${(y - d).toFixed(1)}Q138 ${(y + 2).toFixed(1)} 105 ${(y + d).toFixed(1)}T40 ${(y - d).toFixed(1)}Z` : 'M0 0');
      sh.setAttribute('d', `M66 ${84 + Math.sin(s * 7) * 1.2}Q105 ${88 + Math.sin(s * 9) * 1.6} 144 ${84 - Math.sin(s * 7) * 1.2}`); sh.style.opacity = flow ? '.8' : '0';
      const lv = 176 - 27 * cv, a = flow ? 1.8 : .5; wa.setAttribute('d', cv > .003 ? `M66 180V${lv + Math.sin(s * 8) * a}Q88 ${lv - Math.sin(s * 8 + 1) * a * 1.6} 105 ${lv + Math.sin(s * 8 + 2) * a}T144 ${lv + Math.sin(s * 8 + 3) * a}V180Z` : 'M0 0');
      const rest = !run.current ? wv === 0 && cv === 0 && !(bot > top) : !!done && wv === 1 && cv === 1 && !(bot > top);
      raf = rest ? 0 : requestAnimationFrame(tick);
    };
    wake.current = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };
    if (run.current) wake.current();
    return () => cancelAnimationFrame(raf);
  }, [ml]);
  useEffect(() => { wake.current(); }, [on]);
  return <svg ref={box} className="dk-art" viewBox="0 0 210 190" aria-hidden fill="none" strokeLinecap="round" strokeLinejoin="round">
    <defs><clipPath id="r-f"><path d="M53 80h104l-33 55H86z" /></clipPath><clipPath id="r-c"><path d="M71.5 143.5h67V168a7 7 0 0 1-7 7h-53a7 7 0 0 1-7-7z" /></clipPath></defs>
    <ellipse cx="105" cy="178" rx="66" ry="7" fill="#EFE6D6" />
    <path d="M40 72h130l-40 70H80z" fill="#FFFDF8" stroke="#5E4634" strokeWidth="3" />
    <path d="M53 80h104l-33 55H86z" fill="#F8F0DF" /><g clipPath="url(#r-f)"><path className="r-wet" fill="#DDBF8E" /><path className="r-sh" stroke="#FFF8E8" strokeWidth="2.5" style={{ opacity: 0 }} /></g>
    <path d="M53 80h104l-33 55H86z" stroke="#C9A86A" strokeWidth="2" />
    <path d="M70 142h70v26a8 8 0 0 1-8 8H78a8 8 0 0 1-8-8z" fill="#FFFDF8" /><g clipPath="url(#r-c)"><path className="r-wa" fill="#A9CDE0" /></g>
    <path d="M70 142h70v26a8 8 0 0 1-8 8H78a8 8 0 0 1-8-8z" stroke="#5E4634" strokeWidth="3" />
    <path className="r-po" stroke="#8FBDD6" strokeWidth="5" style={{ opacity: 0 }} /><path className="r-pl" stroke="#fff" strokeWidth="1.8" strokeDasharray="9 15" style={{ opacity: 0 }} />
    <g fill="#B79A78" className="dk-drops"><path d="M105 18c6 9 9 14 9 18a9 9 0 0 1-18 0c0-4 3-9 9-18z" /><path d="M80 40c4 6 6 9 6 12a6 6 0 0 1-12 0c0-3 2-6 6-12z" opacity=".6" /><path d="M130 40c4 6 6 9 6 12a6 6 0 0 1-12 0c0-3 2-6 6-12z" opacity=".6" /></g>
  </svg>;
}

const HOLD = 1.35;   // seconds of holding until the machine is told to start
/**
 * The start. The weighed beans wait in the same circle; hold it and the coffee covers them (ice floats on it, or steam rises); let go early and it drains, nothing is sent.
 * `sending`: the recipe is on its way (the machine needs a few seconds): the coffee stays, alive, until the live screen opens out of the circle.
 */
export function StartRing({ iced, sending, onStart }: { iced: boolean; sending: boolean; onStart: (from: DOMRect) => void }) {
  const btn = useRef<HTMLButtonElement>(null), cb = useRef(onStart), snd = useRef(sending), nudge = useRef<() => void>(() => undefined);
  cb.current = onStart; snd.current = sending;
  const [tip, setTip] = useState(0);
  useEffect(() => {
    const el = btn.current!, q = <T extends Element>(s: string) => el.querySelector<T>(s)!, pc = q<HTMLCanvasElement>('.st-p'), arc = q<SVGCircleElement>('.sd-arc'), w = q<HTMLElement>('.st-w');
    const pile = new Pile(pc, 'beans'), [x, W] = fit(q<HTMLCanvasElement>('.st-l')), C = W / 2, R = W * 74 / 184, LEN = 2 * Math.PI * 80, cube = cubeSprite(), born = performance.now();
    pile.set(FULL.beans);
    let p = 0, on = false, raf = 0, last = 0, s = 0, amp = 0, sent = 0, id = -1, downAt = 0;
    const ice = [-34, 2, 37, -14, 22].map((o, i) => ({ o, at: .36 + i * .085, a: (i % 3 - 1) * .35, y: 0, v: 0, live: false }));
    const draw = (t: number) => {
      const dt = Math.min(.034, Math.max(.001, (t - last) / 1000)); last = t; s += dt;
      if (sent && !snd.current && t - sent > 700) sent = 0;   // it could not be sent: the coffee drains and the beans are back
      p = sent ? 1 : clamp(p + (on ? Math.min(.05, dt) / HOLD : -dt * 2.6)); amp += ((sent ? .6 : on ? 1 : p > 0 ? .6 : 0) - amp) * Math.min(1, dt * 6);
      const e = p < .5 ? 2 * p * p : 1 - 2 * (1 - p) ** 2, top = C + R - R * 1.6 * (.35 * p + .65 * e);
      arc.style.strokeDasharray = p < .004 ? '0 999' : `${(LEN * p).toFixed(1)} 999`; w.style.opacity = clamp(1 - p * 4.2).toFixed(2); pc.style.opacity = clamp(1.12 - p * 1.5).toFixed(2); if (on && p < .75) pile.shake(.35 + p * .9);
      x.clearRect(0, 0, W, W);
      if (p > 0) {
        x.save(); x.beginPath(); x.arc(C, C, R, 0, 7); x.clip();
        const wave = (i: number, h: number, ph: number) => top + Math.sin(i * .045 + s * 6.5 + ph) * h * amp + Math.sin(i * .021 - s * 4.2 + ph) * h * .7 * amp;
        if (on && !sent) { const wob = (y: number) => C + Math.sin(y * .05 + s * 11) * 1.1; x.strokeStyle = 'rgba(122,78,44,.95)'; x.lineCap = 'round'; x.lineWidth = 6.5; x.beginPath(); x.moveTo(C, C - R); for (let y = C - R; y < top + 6; y += 8) x.lineTo(wob(y), y); x.lineTo(C, top + 6); x.stroke(); x.strokeStyle = 'rgba(226,184,132,.75)'; x.lineWidth = 1.6; x.setLineDash([12, 16]); x.lineDashOffset = -s * 230; x.stroke(); x.setLineDash([]); }
        if (iced) for (const c of ice) {
          if (p <= c.at) { c.live = false; continue; }
          const ty = wave(C + c.o, 4, 0) - 1; if (!c.live) { c.live = true; c.y = C - R - 14; c.v = 60; }
          if (c.y < ty) c.v += 1100 * dt; else { c.v += (ty - c.y) * 260 * dt; c.v *= Math.exp(-dt * 9); } c.y += c.v * dt;
          x.save(); x.translate(C + c.o, c.y); x.rotate(c.a + Math.sin(s * 2.6 + c.o) * .12); x.drawImage(cube, -14, -14, 28, 28); x.restore();
        }
        else { const h = clamp((p - .6) / .4); if (h) { x.strokeStyle = '#8C7258'; x.lineWidth = 3; x.lineCap = 'round'; for (const k of [-1, 0, 1]) { x.globalAlpha = h * (.34 + .16 * Math.sin(s * 2.4 + k * 1.7)); x.beginPath(); for (let u = 0; u <= 1; u += .1) { const y = top - 7 - u * 19, X = C + k * 17 + Math.sin(u * 5.2 - s * 3.4 + k) * 3; if (u) x.lineTo(X, y); else x.moveTo(X, y); } x.stroke(); } x.globalAlpha = 1; } }
        const body = (h: number, ph: number, f: string | CanvasGradient) => { x.fillStyle = f; x.beginPath(); x.moveTo(0, W); for (let i = 0; i <= W; i += 6) x.lineTo(i, wave(i, h, ph)); x.lineTo(W, W); x.closePath(); x.fill(); };
        const g = x.createLinearGradient(0, top, 0, C + R); g.addColorStop(0, 'rgba(150,98,56,.78)'); g.addColorStop(.3, 'rgba(106,66,36,.88)'); g.addColorStop(1, 'rgba(64,38,20,.94)'); body(5.5, 1.8, 'rgba(176,124,76,.5)'); body(4, 0, g);
        x.strokeStyle = 'rgba(240,212,170,.85)'; x.lineWidth = 2.2; x.beginPath(); for (let i = 0; i <= W; i += 6) { if (i) x.lineTo(i, wave(i, 4, 0)); else x.moveTo(i, wave(i, 4, 0)); } x.stroke();
        x.fillStyle = 'rgba(240,212,170,.42)'; for (let i = 0; i < 15; i++) { const u = (s * (.32 + i % 4 * .1) + i * .27) % 1, y = C + R - (C + R - top - 6) * u; x.beginPath(); x.arc(C + Math.sin(i * 2.4) * R * .72 + Math.sin(s * 3 + i) * 3, y, 1.2 + i % 3 * .9, 0, 7); x.fill(); }
        x.restore();
      }
      if (p >= 1 && !sent) { sent = t; snd.current = true; on = false; el.classList.remove('dn'); try { navigator.vibrate?.(30); } catch { /* not supported */ } cb.current(el.getBoundingClientRect()); }
      raf = p > 0 || on || sent ? requestAnimationFrame(draw) : 0;
    };
    const go = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(draw); } };
    // a finger still on the glass from the last step must not start the machine
    const press = () => { if (sent || snd.current || performance.now() - born < 600) return false; on = true; downAt = performance.now(); el.classList.add('dn'); go(); return true; };
    const off = () => { if (on && performance.now() - downAt < 350) nudge.current(); on = false; id = -1; el.classList.remove('dn'); };
    const down = (e: PointerEvent) => { if (id !== -1 || e.button) return; if (press()) { id = e.pointerId; try { el.setPointerCapture(id); } catch { /* the finger is already up */ } } };
    const move = (e: PointerEvent) => { if (e.pointerId !== id) return; const r = el.getBoundingClientRect(); if (Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) > r.width * .8) off(); };
    const up = (e: PointerEvent) => { if (e.pointerId === id) off(); };
    const kd = (e: KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); press(); } }, ku = () => off(), hid = () => { if (document.hidden) off(); }, no = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, up);
    el.addEventListener('keydown', kd); el.addEventListener('keyup', ku); el.addEventListener('blur', ku); el.addEventListener('contextmenu', no); document.addEventListener('visibilitychange', hid);
    return () => { cancelAnimationFrame(raf); pile.stop(); document.removeEventListener('visibilitychange', hid); };
  }, [iced]);
  nudge.current = () => setTip(n => n + 1);
  return <button ref={btn} type="button" className={`st${sending ? ' wait' : ''}`} aria-label="ابدأ التحضير: ثبّت إصبعك" aria-busy={sending}>
    <canvas className="st-p" aria-hidden /><canvas className="st-l" aria-hidden />
    <svg viewBox="0 0 184 184" aria-hidden><circle className="sd-trk" cx="92" cy="92" r="80" /><circle className="sd-arc" cx="92" cy="92" r="80" transform="rotate(-90 92 92)" /><circle className="st-run" cx="92" cy="92" r="80" /></svg>
    <span className="st-w"><b>ابدأ</b><span key={tip} className={tip ? 'again' : undefined}>ثبّت إصبعك</span></span>
  </button>;
}

/** the live screen opens out of the circle the coffee was in */
export function openFromRing(r: DOMRect) {
  const el = document.querySelector<HTMLElement>('.lb'); if (!el?.animate) return;
  const b = el.getBoundingClientRect(), at = `${r.left - b.left + r.width / 2}px ${r.top - b.top + r.height / 2}px`;
  el.animate([{ clipPath: `circle(${r.width * .4}px at ${at})`, opacity: 0 }, { opacity: 1, offset: .08 }, { clipPath: `circle(150vmax at ${at})`, opacity: 1 }], { duration: 620, easing: 'cubic-bezier(.4,0,.15,1)' });
}
