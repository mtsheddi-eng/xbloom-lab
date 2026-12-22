// Pieces of the «حضّر» wizard (coffee → method → recipe → prep → brew): header with the connection pill, the step bar,
// the curved coffee carousel and the shared «التالي» button. Nothing here knows about recipes or the machine's protocol.
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import * as I from '../ui/icons';
import { Flag } from '../ui/Origin';
import { originOf } from '../domain/origin';
import type { Coffee } from '../lib/supabase';
import { machine, useMachine } from '../machine/store';
import { baseName } from './Recipes';
import { Thumb } from './Coffees';

/** the owner wants the motion on for everyone, also with the system's «reduce motion» setting */
export const reducedMotion = () => false;

export const STEP_NAMES = ['المحصول', 'الطريقة', 'الوصفة', 'التجهيز', 'التحضير'] as const;

/** 5 thin bars (done / now / to come) and the current step's name under them */
export function StepsBar({ n }: { n: number }) {
  return <div className="wz-bars" role="img" aria-label={`الخطوة ${n} من 5: ${STEP_NAMES[n - 1]}`}>
    <span className="wz-bars-r wz-nums" aria-hidden>{STEP_NAMES.map((t, i) => <span key={t} className="wz-nd-w">{i > 0 && <u className={i < n ? 'd' : ''} />}<i className={i + 1 < n ? 'd' : i + 1 === n ? 'n' : ''}>{i + 1}</i></span>)}</span>
    <small aria-hidden><b key={n}>{STEP_NAMES[n - 1]}</b></small>
  </div>;
}

/** the connection: a round Bluetooth button with a green dot once connected; a worded pill while it is not (a tap connects) */
export function ConnPill() {
  const m = useMachine();
  if (!m.supported) return <span className="wz-side" aria-hidden />;
  const on = m.status === 'connected', wait = m.status === 'connecting' || m.status === 'lost';
  const label = on ? 'الجهاز متصل' : m.status === 'connecting' ? 'جارٍ الاتصال…' : m.status === 'lost' ? 'نعيد الاتصال…' : m.remembered ? 'غير متصل' : 'اتصل بالجهاز';
  if (on) return <span className="wz-bt" role="status" aria-label={label} title={label}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M7 7l10 10-5 4V3l5 4L7 17" /></svg></span>;
  return <button type="button" className={`wz-conn ${wait ? 'wait' : ''}`} disabled={wait} aria-live="polite" onClick={() => { void machine.connect(false); }}><i />{label}</button>;
}

export function WzHead({ title, n, onBack, backOff, action, bare }: { title: string; n: number; onBack: () => void; backOff?: boolean; action?: ReactNode; bare?: boolean }) {
  return <>
    <div className="wz-hd">
      <button type="button" className="icon-btn soft wz-back" aria-label="رجوع" disabled={backOff} onClick={onBack}><I.Back /></button>
      <StepsBar n={n} />
      {n >= 4 ? <ConnPill /> : <span className="wz-side" aria-hidden />}
    </div>
    {n === 1 ? <div className="wz-ttl e" key={title}><div className="grow"><small>وش ودك تحضّر اليوم</small><h1>{title}</h1></div>{action}</div>
      : !bare && n !== 4 && n !== 2 && <h1 className="wz-ttl" key={title}>{title}</h1>}
  </>;
}

/** the one «التالي» button: a calm gradient pill with a round arrow */
export function Cta({ label, onClick, disabled, busy, sub }: { label: string; onClick: () => void; disabled?: boolean; busy?: boolean; sub?: string }) {
  return <button type="button" className="wz-cta" disabled={disabled || busy} onClick={onClick}>
    <span className="wz-cta-l"><b>{label}</b>{sub && <small>{sub}</small>}</span>
    <i>{busy ? <span className="spinner" /> : <I.Chevron size={22} strokeWidth={2.4} />}</i>
  </button>;
}
export const Dock = ({ children }: { children: ReactNode }) => <div className="wz-dock">{children}</div>;

/**
 * The coffees as big cards on a curved strip. Scrolling is the browser's own (momentum, snap); we only bend the cards by their distance
 * from the middle. The card that rests in the middle is the chosen coffee.
 */
/** centres `el` inside its own scroll strip without touching any other scroller (scrollIntoView also scrolls the page, which made the whole page slide sideways while it was animating in) */
export function centerIn(box: HTMLElement | null | undefined, el: HTMLElement | null | undefined, smooth: boolean) {
  if (!box || !el) return;
  const b = box.getBoundingClientRect(), c = el.getBoundingClientRect(), d = (c.left + c.width / 2) - (b.left + b.width / 2);
  if (Math.abs(d) < 1) return;
  box.scrollTo({ left: box.scrollLeft + d, behavior: smooth ? 'smooth' : 'auto' });
}

export function CoffeeFlow({ coffees, value, onChange, onOpen }: { coffees: Coffee[]; value: string; onChange: (id: string) => void; onOpen?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const openedAt = useRef(Date.now()), raf = useRef(0), settle = useRef<number | undefined>(undefined), mine = useRef(value), programmatic = useRef(0), rest = useRef(value);
  const paint = useCallback(() => {
    const el = box.current; if (!el) return;
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, still = reducedMotion();
    const cards = Array.from(el.querySelectorAll<HTMLElement>('.wz-cf'));
    const rects = cards.map(c => c.getBoundingClientRect());   // all reads first, then all writes: no layout thrash
    cards.forEach((c, i) => {
      const b = rects[i], a = Math.max(-2, Math.min(2, (b.left + b.width / 2 - cx) / Math.max(1, b.width * .95))), k = Math.min(1, Math.abs(a));
      const inner = c.firstElementChild as HTMLElement | null; if (!inner) return;
      inner.style.transform = still ? '' : `perspective(700px) rotateY(${(-a * 26).toFixed(1)}deg) scale(${(1 - k * .2).toFixed(3)})`;
      inner.style.opacity = String((1 - k * .5).toFixed(2));
      if (Math.abs(a) < .12) rest.current = c.dataset.id ?? rest.current;
    });
    // the frame leaves WITH the choice, not with the card: the card that was resting in the middle loses its frame the moment it starts to move away
    // (the new one gets it as soon as it crosses the middle, as before)
    cards.forEach((c, i) => {
      const inner = c.firstElementChild as HTMLElement | null; if (!inner) return;
      const a = (rects[i].left + rects[i].width / 2 - cx) / Math.max(1, rects[i].width * .95);
      if (c.getAttribute('aria-checked') === 'true' && c.dataset.id === rest.current && Math.abs(a) > .12) inner.setAttribute('data-nf', ''); else inner.removeAttribute('data-nf');
    });
  }, []);
  const center = useCallback((id: string, smooth: boolean) => {
    const c = box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`); if (!c) return;
    programmatic.current = Date.now();
    // while the page is still opening (data arriving, the slide-in) the strip is set in place, never travelled to
    centerIn(box.current, c, smooth && !reducedMotion() && Date.now() - openedAt.current > 1200);
  }, []);
  // first paint: the chosen one is already in the middle
  useLayoutEffect(() => { center(value, false); paint(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [coffees.map(c => c.id).join(',')]);
  // chosen from outside (a quick chip): bring it to the middle
  useEffect(() => { if (mine.current !== value) { mine.current = value; center(value, true); } }, [value, center]);
  const nearest = () => {
    const el = box.current; if (!el) return '';
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2; let best = '', bd = Infinity;
    el.querySelectorAll<HTMLElement>('.wz-cf').forEach(c => { const b = c.getBoundingClientRect(), dd = Math.abs(b.left + b.width / 2 - cx); if (dd < bd) { bd = dd; best = c.dataset.id ?? ''; } });
    return best;
  };
  const commit = () => { const best = nearest(); if (best && best !== mine.current) { mine.current = best; onChange(best); } };
  const onScroll = () => {
    cancelAnimationFrame(raf.current);
    // the card that crosses the middle is chosen right then (frame by frame), not after the strip stops — unless the strip is travelling by itself to a card that was just chosen
    raf.current = requestAnimationFrame(() => { paint(); if (Date.now() - programmatic.current > 900) commit(); });
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(commit, 110);   // safety net
  };
  useEffect(() => () => { cancelAnimationFrame(raf.current); window.clearTimeout(settle.current); }, []);
  useEffect(() => { paint(); }, [value, paint]);
  const idx = Math.max(0, coffees.findIndex(c => c.id === value));
  return <div className="wz-flow">
    <div className="wz-cfs" ref={box} onScroll={onScroll} role="radiogroup" aria-label="المحصول">
      {coffees.map(cf => { const o = originOf(cf), on = cf.id === value;
        return <button key={cf.id} type="button" role="radio" aria-checked={on} data-id={cf.id} className="wz-cf" onClick={() => { if (!on) { mine.current = cf.id; onChange(cf.id); center(cf.id, true); } else onOpen?.(); }}>
          <div className="wz-cf-in">
            <Thumb c={cf} size="md" />
            <b dir="auto">{baseName(cf.name)}</b>
            <small>{o ? <><Flag code={o.code} size={14} /><em>{o.ar}</em></> : cf.country?.trim() ? <em>{cf.country.trim()}</em> : <em>&nbsp;</em>}</small>
            {onOpen && <span className="wz-cf-pick" aria-hidden>اختر</span>}
          </div>
        </button>; })}
    </div>
    {coffees.length > 1 && (coffees.length <= 9
      ? <div className="wz-dots" aria-hidden>{coffees.map((c, i) => <i key={c.id} className={i === idx ? 'on' : ''} />)}</div>
      : <div className="wz-count num" aria-hidden>{idx + 1} / {coffees.length}</div>)}
  </div>;
}
