// Bluetooth layer (the ONLY file that touches a Bluetooth API). Web Bluetooth today (Bluefy on iPhone); a Capacitor
// transport would implement the same interface and nothing else in /machine would change.
import { CHAR_COMMAND, CHAR_STATUS, NAME_PREFIX, SERVICE_UUID } from './protocol';

export interface Transport {
  readonly name: string;
  readonly deviceId: string;
  readonly connected: boolean;
  /** silent: reuse a device the browser already knows (no picker). Throws if that is not possible. */
  connect(opts?: { silent?: boolean; knownId?: string }): Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  onNotify(cb: (d: Uint8Array) => void): void;
  onDisconnect(cb: () => void): void;
  disconnect(): Promise<void>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export const bluetoothSupported = () => typeof navigator !== 'undefined' && !!(navigator as any).bluetooth;

const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) => new Promise<T>((res, rej) => {
  const h = setTimeout(() => rej(new Error(`${what}: انتهت المهلة`)), ms);
  p.then(v => { clearTimeout(h); res(v); }, e => { clearTimeout(h); rej(e); });
});

export class WebBluetoothTransport implements Transport {
  private device: any = null; private cmd: any = null; private status: any = null;
  private notify: (d: Uint8Array) => void = () => undefined; private disc: () => void = () => undefined;
  private onChanged = (e: any) => { const v: DataView = e.target.value; this.notify(new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))); };
  private onDisc = () => this.disc();
  get name() { return this.device?.name ?? ''; }
  get deviceId() { return this.device?.id ?? ''; }
  get connected() { return !!this.device?.gatt?.connected; }
  onNotify(cb: (d: Uint8Array) => void) { this.notify = cb; }
  onDisconnect(cb: () => void) { this.disc = cb; }

  async connect(opts: { silent?: boolean; knownId?: string } = {}) {
    const bt = (navigator as any).bluetooth;
    let dev: any = null;
    if (opts.silent) {
      if (!bt.getDevices) throw new Error('no-silent');
      const list: any[] = await bt.getDevices();
      dev = list.find(d => (opts.knownId ? d.id === opts.knownId : String(d.name ?? '').toUpperCase().startsWith(NAME_PREFIX)));
      if (!dev) throw new Error('no-silent');
    } else {
      dev = await bt.requestDevice({ filters: [{ services: [SERVICE_UUID] }, { namePrefix: NAME_PREFIX }], optionalServices: [SERVICE_UUID] });   // from a user tap
    }
    if (this.device && this.device !== dev) this.device.removeEventListener?.('gattserverdisconnected', this.onDisc);
    this.device = dev;
    dev.removeEventListener?.('gattserverdisconnected', this.onDisc);
    dev.addEventListener('gattserverdisconnected', this.onDisc);
    try {
    const server: any = await withTimeout<any>(dev.gatt.connect(), 12000, 'الاتصال');
    const svc: any = await withTimeout<any>(server.getPrimaryService(SERVICE_UUID), 8000, 'الخدمة');
    this.cmd = await withTimeout<any>(svc.getCharacteristic(CHAR_COMMAND), 8000, 'الأوامر');
    this.status = await withTimeout<any>(svc.getCharacteristic(CHAR_STATUS), 8000, 'الحالة');
    this.status.removeEventListener?.('characteristicvaluechanged', this.onChanged);
    this.status.addEventListener('characteristicvaluechanged', this.onChanged);
    await withTimeout(this.status.startNotifications(), 8000, 'القراءات');
    } catch (e) { try { dev.gatt.disconnect(); } catch { /* never opened */ } throw e; }   // a half-open link would keep the machine busy for every other app
  }
  /** ffe1 accepts only Write Without Response. */
  async write(bytes: Uint8Array) { await this.cmd.writeValueWithoutResponse(bytes); }
  async disconnect() { try { await this.status?.stopNotifications(); } catch { /* already gone */ } try { this.device?.gatt?.disconnect(); } catch { /* already gone */ } }
}
