import { useEffect, useRef, useState } from 'react';
import * as I from '../ui/icons';
import type { Goal } from '../domain/refEngine';

/** Short labels for the taste tiles (the engine keeps its own goal names). «متوازنة» is the default: no tile selected. */
export const TASTE_TILES: [Goal, string][] = [['حلاوة أكثر', 'حلاوة'], ['فاكهية', 'فاكهية'], ['قوام أعلى', 'قوام'], ['حموضة أقل', 'حموضة أقل'], ['وضوح', 'وضوح']];
export const STRENGTH_WORD = { '-1': 'خفيفة', '1': 'قوية' } as const;

const showN = (n: number) => (Number.isFinite(n) ? String(n) : '');
/** A number box that never fights the keyboard: it keeps what is typed, applies it while it is a valid amount, and settles on blur. */
export function AmountInput({ value, lo, hi, label, onChange }: { value: number; lo: number; hi: number; label: string; onChange: (n: number) => void }) {
  const [txt, setTxt] = useState(showN(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(showN(value)); }, [value, focus]);
  const clampN = (n: number) => Math.max(lo, Math.min(hi, n));
  return <input aria-label={label} dir="ltr" inputMode="decimal" value={txt} style={{ width: `${Math.max(2, txt.length) + 0.6}ch` }} onFocus={() => setFocus(true)}
    onChange={e => { const t = e.target.value.replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[^\d.]/g, ''); setTxt(t); const n = Number(t); if (t !== '' && Number.isFinite(n) && n >= lo && n <= hi) onChange(n); }}
    onBlur={() => { setFocus(false); const n = Number(txt); if (txt !== '' && Number.isFinite(n)) onChange(clampN(n)); }} />;
}
/** + / − that repeat while held (a short press = one step; holding speeds up). */
function useHold(step: () => void) {
  const t = useRef<number | null>(null), fired = useRef(false), fn = useRef(step); fn.current = step;
  const stop = () => { if (t.current != null) window.clearTimeout(t.current); t.current = null; };
  const start = () => { fired.current = false; stop(); let n = 0;
    const tick = () => { fired.current = true; fn.current(); n++; t.current = window.setTimeout(tick, n < 6 ? 140 : n < 20 ? 70 : 35); };
    t.current = window.setTimeout(tick, 420); };
  useEffect(() => stop, []);
  return { onPointerDown: start, onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop, onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => { if (!fired.current) fn.current(); fired.current = false; } };
}
export function Stepper({ value, unit, label, onChange, step, lo, hi, compact }: { value: number; unit: string; label: string; onChange: (n: number) => void; step: number; lo: number; hi: number; compact?: boolean }) {
  const v = useRef(value); v.current = value;
  const go1 = (d: number) => { const n = Math.max(lo, Math.min(hi, Math.round((v.current + d) * 10) / 10)); v.current = n; onChange(n); };
  const up = useHold(() => go1(step)), down = useHold(() => go1(-step));
  return <div className={`bp-step${compact ? ' compact' : ''}`} role="group" aria-label={label}>
    <button type="button" className="bp-step-b" aria-label={`${label}: أكثر`} {...up}><I.Plus size={compact ? 15 : 18} /></button>
    <div className="bp-step-v"><AmountInput label={label} value={value} lo={lo} hi={hi} onChange={onChange} /><small>{unit}</small></div>
    <button type="button" className="bp-step-b" aria-label={`${label}: أقل`} {...down}><I.Minus size={compact ? 15 : 18} /></button>
  </div>;
}
