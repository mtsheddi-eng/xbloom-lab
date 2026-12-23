// Pieces of the «حضّر» wizard (coffee → method → recipe → prep → brew): header with the connection pill, the step bar,
// and the shared «التالي» button. Nothing here knows about recipes or the machine's protocol.
import type { ReactNode } from 'react';
import type { BackTo } from '../lib/swipeBack';
import * as I from '../ui/icons';
import { machine, useMachine } from '../machine/store';

/** the owner wants the motion on for everyone, also with the system's «reduce motion» setting */
export const reducedMotion = () => false;

export const STEP_NAMES = ['المحصول', 'الطريقة', 'التجهيز', 'التحضير'] as const;

/** 4 thin bars (done / now / to come) and the current step's name under them */
export function StepsBar({ n }: { n: number }) {
  return <div className="wz-bars" role="img" aria-label={`الخطوة ${n} من 4: ${STEP_NAMES[n - 1]}`}>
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

export function WzHead({ title, n, onBack, backOff, action, bare, to }: { to?: BackTo; title: string; n: number; onBack: () => void; backOff?: boolean; action?: ReactNode; bare?: boolean }) {
  return <>
    <div className="wz-hd">
      <button type="button" className="icon-btn soft wz-back" aria-label="رجوع" data-back={to} disabled={backOff} onClick={onBack}><I.Back /></button>
      <StepsBar n={n} />
      {n >= 3 ? <ConnPill /> : <span className="wz-side" aria-hidden />}
    </div>
    {n === 1 ? <div className="wz-ttl e" key={title}><h1 className="grow">{title}</h1>{action}</div>
      : !bare && n < 3 && <h1 className="wz-ttl" key={title}>{title}</h1>}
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

/** centres `el` inside its own scroll strip without touching any other scroller (scrollIntoView also scrolls the page, which made the whole page slide sideways while it was animating in) */
export function centerIn(box: HTMLElement | null | undefined, el: HTMLElement | null | undefined, smooth: boolean) {
  if (!box || !el) return;
  const b = box.getBoundingClientRect(), c = el.getBoundingClientRect(), d = (c.left + c.width / 2) - (b.left + b.width / 2);
  if (Math.abs(d) < 1) return;
  box.scrollTo({ left: box.scrollLeft + d, behavior: smooth ? 'smooth' : 'auto' });
}
