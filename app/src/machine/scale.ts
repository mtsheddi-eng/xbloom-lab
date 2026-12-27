// The machine's scale as the app shows it. REAL readings only (frames the machine sent); the only thing computed here is the app-side zero
// (a subtraction shown as such — the machine itself is never told to tare: no such command is documented).
export interface ScaleView {
  state: 'none' | 'stale' | 'live';   // none = no weight frame yet · stale = last one older than staleMs · live
  raw: number | null; net: number | null;
  diff: number | null; status: 'under' | 'ok' | 'over' | 'high' | null;   // over = a little above the recipe dose · high = more than 1 g above (an alert only: the machine itself accepts it)
}
export const STALE_MS = 3000;

export function scaleView(raw: number | null, rawAt: number, now: number, zero: number, target: number | null, tol = 0.3, highAt = 1): ScaleView {
  if (raw == null || rawAt < 0) return { state: 'none', raw: null, net: null, diff: null, status: null };
  const net = Math.round((raw - zero) * 10) / 10;
  const live = now - rawAt <= STALE_MS;
  if (target == null || !(target > 0)) return { state: live ? 'live' : 'stale', raw, net, diff: null, status: null };
  const diff = Math.round((net - target) * 10) / 10;
  return { state: live ? 'live' : 'stale', raw, net, diff, status: Math.abs(diff) <= tol ? 'ok' : diff < 0 ? 'under' : diff > highAt ? 'high' : 'over' };
}

/** a drop this big (g) means the cup was lifted, not a slip of the scale */
export const LIFTED_G = -5;
export interface ZeroState {
  zero: number | null;    // null = just opened: nothing is shown until the first steady reading, which becomes zero
  prev: number | null;    // what the zero was before the last one («إلغاء التصفير»)
  cup: number | null;     // the zero of a cup that has been lifted: it is back in force when that cup returns (with whatever was put in it)
  rest: { v: number; t: number } | null;
  last?: number | null;   // where the previous step's scale ended: the same thing still standing there is that step's cup, so it is not waited for after it goes
  gone?: boolean;
  since?: number;         // first reading after opening
}
export const openZero = (prev: number | null = null, last: number | null = null): ZeroState => ({ zero: null, prev, cup: null, rest: null, last });
export const tareAt = (s: ZeroState, raw: number): ZeroState => ({ zero: raw, prev: s.zero, cup: null, rest: null });
/**
 * The machine keeps its own zero from whatever stood on it last (−201 g on an empty platform after a brew), so its raw number means nothing by itself.
 * One rule instead: opening the scale zeroes it on what is there, like any kitchen scale. After that:
 *  - a cup lifted off: the bare platform is the zero; the same cup put back reads its contents again, another lighter one reads its own weight
 *  - a small steady minus is drift, and is zeroed away
 * Called with every fresh reading; returns the same object when nothing changed.
 */
export function stepZero(s: ZeroState, raw: number | null, live: boolean, now: number): ZeroState {
  if (raw == null || !live) return s.rest ? { ...s, rest: null } : s;
  // the lifted cup (or something heavier) is back on the platform
  if (s.cup != null && raw >= s.cup - 1.5) return { zero: s.cup, prev: s.prev, cup: null, rest: null };
  const net = s.zero == null ? null : raw - s.zero;
  if (net != null && net > -0.3) return s.rest ? { ...s, rest: null } : s;
  if (net == null && s.since == null) return { ...s, since: now, rest: { v: raw, t: now } };
  // a platform that never quite settles still opens: after 3 s the reading of that moment is taken
  const waited = net == null && now - s.since! >= 3000;
  if (!waited && (!s.rest || Math.abs(s.rest.v - raw) > 0.5)) return { ...s, rest: { v: raw, t: now } };
  if (!waited && now - s.rest!.t < (net == null ? 600 : 1000)) return s;
  if (net == null) return { ...s, zero: raw, rest: null, gone: s.last != null && Math.abs(raw - s.last) < 3 };
  return { zero: raw, prev: s.prev, cup: net < LIFTED_G && !s.gone ? s.cup ?? s.zero : s.cup, rest: null };
}
