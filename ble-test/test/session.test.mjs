// Logic test with a FAKE transport. This proves the page logic only — it is NOT evidence that the real machine connects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../session.js';
import { EXAMPLE } from '../recipe.js';
import { crc16Kermit } from '../protocol.js';

const notif = (t, payload) => { const b = [0x58, 2, 7, t, 0, 0, 0, 0, 0, 0xc1, ...payload]; const n = b.length + 2; b[5] = n & 255; const c = crc16Kermit(Uint8Array.from(b)); return Uint8Array.from([...b, c & 255, c >> 8]); };
const f32 = v => [...new Uint8Array(new Float32Array([v]).buffer)];
function fake({ armOnPours = true } = {}) {
  const w = []; let cb = () => {};
  const tr = { written: w, onNotify: f => (cb = f), onDisconnect() {}, push: d => cb(d),
    async write(b) { w.push(b); if (armOnPours && (b[3] === 0x41 || b[3] === 0x44)) setTimeout(() => cb(notif(0x57, [0x1f])), 20); } };
  return tr;
}
test('load writes a4,0x56,a6,a8,pours in order, never a brew opcode, and is accepted only after an armed frame that follows the pours', async () => {
  const tr = fake(); const s = new Session(tr);
  tr.push(notif(0x57, [0x1f])); // an OLD armed frame must not count
  const res = await s.loadRecipe(EXAMPLE, { timeoutMs: 6000 });
  assert.deepEqual(tr.written.map(f => f[3]), [0xa4, 0x56, 0xa6, 0xa8, 0x41]);
  assert.ok(tr.written.every(f => ![0x42, 0x46, 0x47].includes(f[3])));
  assert.equal(res.armed, true);
});
test('no armed frame after the pours → NOT reported as accepted', async () => {
  const tr = fake({ armOnPours: false }); const s = new Session(tr);
  tr.push(notif(0x57, [0x1f]));
  const res = await s.loadRecipe(EXAMPLE, { timeoutMs: 1500 });
  assert.equal(res.armed, false); assert.equal(res.reason, 'timeout');
});
test('invalid recipe is refused before anything is written', async () => {
  const tr = fake(); const s = new Session(tr);
  await assert.rejects(s.loadRecipe({ ...EXAMPLE, dose_g: 40 }));
  assert.equal(tr.written.length, 0);
});
test('real weights only; noise dropped; completion needs real brewing then the machine ready state', () => {
  const tr = fake(); const s = new Session(tr, { now: (() => { let t = 0; return () => (t += 100); })() }); const done = [];
  s.subscribe(e => e.kind === 'complete' && done.push(e));
  tr.push(notif(0x4b, f32(-3)));                 // noise → dropped
  tr.push(notif(0x57, [0x1f]));
  tr.push(notif(0x57, [0x24]));                  // ready without brewing → no completion
  assert.equal(done.length, 0);
  tr.push(notif(0x57, [0x1f])); tr.push(notif(0x57, [0x3b]));
  tr.push(notif(0x4b, f32(60000))); tr.push(notif(0x15, f32(12.5)));
  tr.push(notif(0x57, [0x24]));
  assert.equal(done.length, 1);
  assert.equal(s.weights.length, 2); assert.equal(s.water, 60); assert.equal(s.coffee, 12.5);
  assert.equal(s.run.maxWater, 60);
});
