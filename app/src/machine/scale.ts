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

/** Below this (g, against the current zero) the reading cannot be a slip of the scale: the vessel the machine zeroed itself with has been taken away. */
export const LIFTED_G = -30;
export interface RestTrack { v: number; t: number }
/**
 * The machine zeroes its scale with the server on it, so once that is lifted the EMPTY platform reads about minus its weight (−201 g seen after a brew)
 * and a lighter cup put there still reads far below zero. When a reading rests below LIFTED_G for `restMs`, that resting value becomes the app-side zero.
 * Returns the new zero, or the tracker to pass in next time.
 */
export function restingZero(raw: number | null, live: boolean, zero: number, prev: RestTrack | null, now: number, restMs = 1000): { zero?: number; track: RestTrack | null } {
  if (raw == null || !live || raw - zero >= LIFTED_G) return { track: null };
  if (!prev || Math.abs(prev.v - raw) > 0.5) return { track: { v: raw, t: now } };
  return now - prev.t >= restMs ? { zero: raw, track: null } : { track: prev };
}
