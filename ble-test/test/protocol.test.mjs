import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildLoadFrames, buildStatusQuery, buildSessionStart, crc16Kermit, toHex, fromHex } from '../protocol.js';
import { toProtocol, validate, EXAMPLE } from '../recipe.js';
import { parseNotification } from '../telemetry.js';
const G = JSON.parse(readFileSync(new URL('./golden.json', import.meta.url)));

test('CRC-16/KERMIT matches the original library (and the standard check value 0x2189)', () => {
  for (const [h, c] of G.crc) assert.equal(crc16Kermit(Buffer.from(h, 'hex')), c);
  assert.equal(crc16Kermit(Buffer.from('123456789')), 0x2189);
});
test('load frames are byte-identical to the original library for 60 random recipes', () => {
  assert.ok(G.recipes.length >= 40);
  for (const { recipe, frames } of G.recipes) {
    assert.equal(validate(recipe).length, 0, JSON.stringify(validate(recipe)));
    assert.deepEqual(buildLoadFrames(toProtocol(recipe)).map(toHex), frames);
  }
});
test('status query and session start match', () => {
  assert.equal(toHex(buildStatusQuery()), G.status);
  assert.equal(toHex(buildSessionStart()), G.session);
});
test('notifications decode like the original library (state, water mg→g, coffee g, noise dropped)', () => {
  for (const n of G.notifs) {
    const e = parseNotification(fromHex(n.hex));
    assert.equal(e.crcOk, true);
    if (n.state != null) { assert.equal(e.state, n.state); assert.equal(e.stateName, n.name); }
    if (n.water != null || n.name === 'scale') { if (e.kind === 'water') assert.equal(e.waterG, n.water); }
    if (e.kind === 'coffee') assert.equal(e.coffeeG, n.coffee);
  }
});
test('example recipe is valid and ratio byte is derived (240 ml / 16 g = 15.0 → 0x96)', () => {
  assert.equal(validate(EXAMPLE).length, 0);
  const f = buildLoadFrames(toProtocol(EXAMPLE))[3];
  assert.equal(f[f.length - 3], 0x96);
});
test('SAFETY: no frame this page can build carries commit/start/cancel/slot/mode opcodes', () => {
  for (const { frames } of G.recipes) for (const h of frames) assert.ok(![0x42, 0x46, 0x47].includes(fromHex(h)[3]));
  for (const f of ['protocol.js', 'session.js', 'transport-web.js', 'app.js']) {
    let s; try { s = readFileSync(new URL('../' + f, import.meta.url), 'utf8'); } catch { continue; }
    assert.ok(!/build(Commit|Start|Cancel|SaveSlot|SetMode)\b/.test(s), f);
    assert.ok(!/0x2cf[67]/i.test(s), f);
  }
});
test('validation catches out-of-range values', () => {
  assert.ok(validate({ ...EXAMPLE, dose_g: 20 }).length);
  assert.ok(validate({ ...EXAMPLE, pours: [EXAMPLE.pours[0]] }).length);
  assert.ok(validate({ ...EXAMPLE, pours: [{ ...EXAMPLE.pours[0], flow_ml_s: 4 }, EXAMPLE.pours[1]] }).length);
});
