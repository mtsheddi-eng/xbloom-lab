// xBloom Studio wire protocol — pure functions, NO Bluetooth, NO DOM. Safe to reuse unchanged under Capacitor.
// Port of the verified builders in xbloom_ble/protocol.py (MIT, © 2026 Janczykkkko): https://github.com/Janczykkkko/xbloom-ble
// Loading a recipe only arms the machine (buildLoadFrames never carries a start opcode). The commit / start / cancel frames exist ONLY as
// their own builders below and are sent only after an explicit confirmation in the UI. Preset-slot (A/B/C) writes, mode switching and any
// undocumented command (scale tare, filter rinse, …) are deliberately NOT ported.

export const SERVICE_UUID = '0000e0ff-3c17-d293-8e48-14fe2e4da212';
export const CHAR_COMMAND = '0000ffe1-0000-1000-8000-00805f9b34fb'; // write without response
export const CHAR_STATUS = '0000ffe2-0000-1000-8000-00805f9b34fb';  // notify
export const NAME_PREFIX = 'XBLOOM';
export const LOAD_SEQ = 0x1f;

const PATTERN_CODES: Record<string, [number, number]> = { 'spiral|1': [0x02, 0x02], 'spiral|0': [0x02, 0x00], 'ring|0': [0x01, 0x00], 'center|0': [0x00, 0x01] };

// Python's round() is banker's rounding; keep the same so bytes match the original library exactly.
export function pyRound(x: number): number {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f; if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

export function crc16Kermit(bytes: Uint8Array): number { // CRC-16/KERMIT: poly 0x1021, init 0, reflected in/out, no xorout
  let crc = 0;
  for (const b of bytes) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc & 1) ? (crc >>> 1) ^ 0x8408 : crc >>> 1; }
  return crc & 0xffff;
}

export function xbloomFrame(cmd: number, seq: number, payload: Uint8Array): Uint8Array {
  const total = 9 + payload.length + 2;
  const f = new Uint8Array(total);
  f.set([0x58, 0x01, 0x01, cmd, seq, total & 0xff, total >> 8, 0, 0]);
  f.set(payload, 9);
  const crc = crc16Kermit(f.subarray(0, total - 2));
  f[total - 2] = crc & 0xff; f[total - 1] = crc >> 8;
  return f;
}

const f32le = (v: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); return b; };
const hex = (u8: Uint8Array) => Array.from(u8, x => x.toString(16).padStart(2, '0')).join('');
export const toHex = hex;
export const fromHex = (s: string) => Uint8Array.from(s.replace(/\s+/g, '').match(/../g) ?? [], h => parseInt(h, 16));

export function buildA4() { return fromHex('01b900000001000000'); }
export function buildA6(doseG: number) { const p = new Uint8Array(13); p[0] = 1; p[9] = Math.trunc(doseG) & 0xff; return p; }
export function buildA8(t1 = 110, t2 = 90) { const p = new Uint8Array(9); p[0] = 1; p.set(f32le(t1), 1); p.set(f32le(t2), 5); return p; }

export interface MPour { ml: number; temp: number; pattern?: 'spiral' | 'ring' | 'center'; agitation?: boolean; pause?: number; rpm?: number; flow?: number }
export interface MRecipe { dose: number; grind: number; stage_temps?: [number, number]; pours: MPour[]; tail?: number; seq?: number }
function pourSegments(p: MPour): number[][] {
  const key = `${p.pattern ?? 'spiral'}|${p.agitation ? 1 : 0}`;
  const code = PATTERN_CODES[key];
  if (!code) throw new Error(`نمط/تحريك غير معروف: ${key}`);
  const [pat, agit] = code;
  let remaining = Math.trunc(p.ml);
  const temp = Math.trunc(p.temp) & 0xff, pause = Math.trunc(p.pause ?? 0), rpm = Math.trunc(p.rpm ?? 0) & 0xff;
  const flow10 = pyRound(Number(p.flow ?? 3.0) * 10) & 0xff, negpause = (256 - pause) & 0xff;
  const segs: number[][] = [];
  while (remaining > 127) { segs.push([127, temp, pat, agit]); remaining -= 127; }
  segs.push([remaining & 0xff, temp, pat, agit, negpause, 0, rpm, flow10]);
  return segs;
}

export const NO_GRIND_WIRE = 0xfe;
const grindByte = (g: number) => (Math.trunc(g) === 0 ? NO_GRIND_WIRE : Math.trunc(g) & 0xff);

export function build41(pours: MPour[], grind: number, tail = 0xa0) {
  const body: number[] = [];
  pours.forEach((p, i) => { for (const s of pourSegments(i ? { ...p, rpm: 0 } : p)) body.push(...s); }); // rpm only on the first pour
  return Uint8Array.from([0x01, body.length & 0xff, ...body, grindByte(grind), tail & 0xff]);
}

/** ratio×10 byte, rounded UP. The machine multiplies it back by the dose: when that is even a little less than the pours (125 ml on 18 g sent as 69 → 124.2)
 *  it says nothing, never grinds and pours the water over whole beans. Seen here 2026-12-24 and documented by XBRW, which also finds a small overshoot is accepted. */
export function ratioByte(r: MRecipe): number {
  if (r.tail != null) return r.tail & 0xff;
  const total = r.pours.reduce((a, p) => a + Math.trunc(p.ml), 0), dose = Math.trunc(r.dose ?? 0);
  return dose ? Math.min(255, Math.ceil(total / dose * 10 - 1e-9)) : 0xa0;
}

/** [a4, a6, a8, pours] — the four LOAD frames. Never contains commit/start/cancel. */
export function buildLoadFrames(r: MRecipe): Uint8Array[] {
  const seq = r.seq ?? LOAD_SEQ, [t1, t2] = r.stage_temps ?? ([110, 90] as [number, number]);
  const cmd = Math.trunc(r.grind) === 0 ? 0x44 : 0x41;
  const frames = [
    xbloomFrame(0xa4, seq, buildA4()),
    xbloomFrame(0xa6, seq, buildA6(r.dose)),
    xbloomFrame(0xa8, seq, buildA8(t1, t2)),
    xbloomFrame(cmd, seq, build41(r.pours, r.grind, ratioByte(r))),
  ];
  for (const f of frames) if ([0x42, 0x46, 0x47].includes(f[3])) throw new Error('load frames must never carry a brew-start/cancel opcode');
  return frames;
}
// Brew control — byte-exact vs the original library's captures. ⚠️ commit/start dispense hot water: call only from an explicit user confirmation.
export const buildCommit = () => xbloomFrame(0x42, LOAD_SEQ, Uint8Array.of(1));
export const buildStart = () => xbloomFrame(0x46, 0x9e, Uint8Array.of(1));
export const buildCancel = () => xbloomFrame(0x47, 0x9e, Uint8Array.of(1));
export const buildSessionStart = () => xbloomFrame(0xa4, LOAD_SEQ, buildA4());
export const buildStatusQuery = () => xbloomFrame(0x56, LOAD_SEQ, Uint8Array.of(1));
