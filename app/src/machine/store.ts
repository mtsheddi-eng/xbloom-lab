// One machine connection for the whole app (module singleton) + a React hook. The only place that creates the transport.
import { useSyncExternalStore } from 'react';
import { Session } from './session';
import { bluetoothSupported, WebBluetoothTransport, type Transport } from './transport';

const KEY = 'xbl.machine';
export type Status = 'off' | 'connecting' | 'connected' | 'lost';
export interface Snap { status: Status; error: string | null; name: string; remembered: { id: string; name: string } | null; supported: boolean; v: number }

const readMem = (): { id: string; name: string } | null => { try { const j = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return j?.id ? j : null; } catch { return null; } };
const writeMem = (m: { id: string; name: string } | null) => { try { if (m) localStorage.setItem(KEY, JSON.stringify(m)); else localStorage.removeItem(KEY); } catch { /* private mode */ } };

let transport: Transport | null = null;
let session: Session | null = null;
let snap: Snap = { status: 'off', error: null, name: '', remembered: readMem(), supported: bluetoothSupported(), v: 0 };
const subs = new Set<() => void>();
const set = (p: Partial<Snap>) => { snap = { ...snap, ...p, v: snap.v + 1 }; subs.forEach(f => f()); };
let busyBrew = false;       // while a brew is armed/running we never write anything on reconnect
let retry = 0;
let meant = false;          // «قطع» pressed: this drop is wanted, nothing reconnects by itself
// live state without reconnecting: while connected and nothing of ours is running, ask for the status (0x56, the same query the vendor app
// sends) every few seconds, but only when the machine is not already «ready/armed». It never dispenses and never changes a state.
setInterval(() => {
  if (snap.status !== 'connected' || busyBrew || !session) return;
  const st = session.lastState;
  if (st === 0x01 || st === 0x1f) return;
  void session.requestInfo().catch(() => undefined);
}, 4000);

export function getSession(): Session {
  if (!session) {
    transport = new WebBluetoothTransport();
    session = new Session(transport);
    session.subscribe(e => { 
      if (e.kind === 'disconnected') { if (meant) { set({ status: 'off' }); return; } set({ status: 'lost' }); void autoReconnect(); }
      if (e.kind === 'complete' || e.kind === 'stopped') busyBrew = false;   // whoever is (or is no longer) looking: the machine is free again
    });
  }
  return session;
}
const msg = (e: unknown) => {
  const m = String((e as Error)?.message ?? e);
  if (/cancel|chooser|user/i.test(m)) return 'ما اخترت جهاز';
  if (/no-silent/.test(m)) return 'ما قدرنا نتصل لحالنا';
  if (/timeout|انتهت/i.test(m)) return 'الجهاز ما رد. تأكد إنه شغّال وقريب، وقفّل تطبيق xBloom.';
  return 'ما قدرنا نتصل بالجهاز. طفّه وشغّله وجرّب مرة ثانية.';
};

export const machine = {
  snapshot: () => snap,
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  setBusyBrew: (b: boolean) => { busyBrew = b; },
  busy: () => busyBrew,
  /** silent=true: only reuse a device the browser remembers (no picker). A tap is needed otherwise. */
  async connect(silent = false) {
    if (!snap.supported) { set({ error: 'هذا المتصفح ما يدعم البلوتوث. افتح التطبيق من Portal أو Bluefy.' }); return false; }
    meant = false; const s = getSession(); set({ status: 'connecting', error: null });
    try {
      await transport!.connect({ silent, knownId: snap.remembered?.id });
      const mem = { id: transport!.deviceId, name: transport!.name || 'XBLOOM' }; writeMem(mem);
      if (!busyBrew) s.clear();   // before anyone sees «connected»: the last visit's weight must not flash on the new dial
      set({ status: 'connected', name: mem.name, remembered: mem, error: null }); retry = 0;
      if (!busyBrew) await s.open(); else await s.requestInfo();   // mid-cup: only ask where it is (the status question never pours or stops anything)
      return true;
    } catch (e) { set({ status: 'off', error: silent ? null : msg(e) }); return false; }
  },
  async disconnect() { busyBrew = false; meant = true; await transport?.disconnect(); set({ status: 'off' }); },
  forget() { writeMem(null); set({ remembered: null }); },
};

async function autoReconnect() {
  if (retry >= 4 || !snap.remembered) return;
  retry++;
  await new Promise(r => setTimeout(r, 3000));
  if (meant || (snap.status as Status) === 'connected') return;
  const ok = await machine.connect(true);
  if (!ok && (snap.status as Status) !== 'connected') { set({ status: 'lost' }); void autoReconnect(); }
}

export const useMachine = () => useSyncExternalStore(machine.subscribe, machine.snapshot, machine.snapshot);
