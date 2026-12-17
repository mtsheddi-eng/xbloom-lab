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
