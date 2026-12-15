// Bluetooth layer #1: Web Bluetooth (Bluefy on iPhone, Chrome on Android/desktop).
// A Capacitor build would add transport-capacitor.js with the same four methods; protocol.js / telemetry.js / session.js stay untouched.
import { SERVICE_UUID, CHAR_COMMAND, CHAR_STATUS, NAME_PREFIX } from './protocol.js';

export class WebBluetoothTransport {
  constructor() { this.device = null; this.cmd = null; this.status = null; this._notify = () => {}; this._disc = () => {}; }
  static supported() { return typeof navigator !== 'undefined' && !!navigator.bluetooth; }
  get name() { return this.device?.name ?? ''; }
  get connected() { return !!this.device?.gatt?.connected; }
  onNotify(cb) { this._notify = cb; }
  onDisconnect(cb) { this._disc = cb; }

  /** Must be called from a user tap. Shows the system device picker. */
  async connect() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SERVICE_UUID] }, { namePrefix: NAME_PREFIX }],
      optionalServices: [SERVICE_UUID],
    });
    this.device.addEventListener('gattserverdisconnected', () => this._disc());
    const server = await this.device.gatt.connect();
    const svc = await server.getPrimaryService(SERVICE_UUID);
    this.cmd = await svc.getCharacteristic(CHAR_COMMAND);
    this.status = await svc.getCharacteristic(CHAR_STATUS);
    this.status.addEventListener('characteristicvaluechanged', e => this._notify(new Uint8Array(e.target.value.buffer.slice(e.target.value.byteOffset, e.target.value.byteOffset + e.target.value.byteLength))));
    await this.status.startNotifications();
  }
  /** ffe1 accepts only Write Without Response. */
  async write(bytes) { await this.cmd.writeValueWithoutResponse(bytes); }
  async disconnect() { try { await this.status?.stopNotifications(); } catch {} try { this.device?.gatt?.disconnect(); } catch {} }
}
