// Decode ffe2 notifications. Pure. Port of xbloom_ble/telemetry.py (MIT, © 2026 Janczykkkko).
// Every value returned here comes from a frame the machine sent. Nothing is estimated or interpolated.
import { crc16Kermit } from './protocol.js';

export const STATE_NAMES: Record<number, string> = {
  0x01: 'idle', 0x0c: 'no_water', 0x0f: 'no_beans', 0x10: 'brewing', 0x1d: 'loading', 0x1f: 'armed',
  0x1e: 'awaiting_confirm', 0x20: 'starting', 0x22: 'starting', 0x23: 'brewing', 0x24: 'ready', 0x3b: 'brewing', 0x41: 'complete',
  0x43: 'saving_slots', 0x25: 'slots_saved',
};
const WATER_TYPE = 0x4b, COFFEE_TYPE = 0x15, STATUS_TYPE = 0x57, MARKER = 0xc1;

const markerIdx = (d: Uint8Array) => (d.length > 9 && d[9] === MARKER ? 9 : d.indexOf(MARKER, 5));

function scaleGrams(d: Uint8Array, scale: number, min = 0): number | null {
  const m = markerIdx(d);
  if (m < 0 || m + 5 > d.length) return null;
  const raw = new DataView(d.buffer, d.byteOffset, d.byteLength).getFloat32(m + 1, true);
  const g = raw * scale;
  if (Number.isNaN(g) || g < min || g > 2000) return null; // idle/untared noise is dropped, not shown as a reading (the cup scale reads below zero when the cup it was zeroed with is lifted off: min lets those through)
  return Math.round(g * 100) / 100;
}

/** one Bluetooth packet may carry several frames back to back (seen on hardware by XBRW): each is read by its own length, so a state is never lost behind another reading */
export function splitFrames(d: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (d.length - i > 11 && d[i] === 0x58) {
    const n = d[i + 5]! | (d[i + 6]! << 8);
    if (n < 11 || i + n >= d.length || d[i + n] !== 0x58) break;
    out.push(d.slice(i, i + n)); i += n;
  }
  out.push(i ? d.slice(i) : d);
  return out;
}

export interface Notif { kind: 'state' | 'water' | 'coffee' | 'ack' | 'other'; type: number; state?: number; stateName?: string; waterG?: number | null; coffeeG?: number | null; crcOk: boolean; raw: Uint8Array }
export function parseNotification(data: Uint8Array | ArrayBuffer): Notif | null {
  const d = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (d.length < 10 || d[0] !== 0x58) return null;
  const type = d[3];
  const crcOk = d.length >= 4 && crc16Kermit(d.subarray(0, d.length - 2)) === (d[d.length - 2]! | (d[d.length - 1]! << 8)); // informational only
  const base = { type, crcOk, raw: d };
  if (type === WATER_TYPE) return { ...base, kind: 'water', waterG: scaleGrams(d, 0.001) };
  if (type === COFFEE_TYPE) return { ...base, kind: 'coffee', coffeeG: scaleGrams(d, 1, -2000) };
  const m = markerIdx(d);
  if (type === STATUS_TYPE && m >= 0 && m + 1 < d.length - 2) {
    const state = d[m + 1];
    return { ...base, kind: 'state', state, stateName: STATE_NAMES[state] ?? `unknown_0x${state.toString(16).padStart(2, '0')}` };
  }
  if ([0xa4, 0xa6, 0xa8, 0x41, 0x44, 0x56, 0x42, 0x46].includes(type)) return { ...base, kind: 'ack' };
  return { ...base, kind: 'other' };
}

/** Best-effort: printable ASCII runs in an info frame (type 0x49 carries serial + firmware per the original docs). */
export function asciiRuns(d: Uint8Array, min = 4): string[] {
  const out: string[] = []; let cur = '';
  for (const b of d) { if (b >= 0x20 && b < 0x7f) cur += String.fromCharCode(b); else { if (cur.length >= min) out.push(cur); cur = ''; } }
  if (cur.length >= min) out.push(cur);
  return out;
}
export const TERMINAL = new Set(['ready', 'complete']);
