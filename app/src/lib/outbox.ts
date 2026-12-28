// Cups finished without internet wait here, on the phone, and go to the server by themselves when it is back. Every step can safely run twice (one id per cup).
import { supabase } from './supabase';

export interface BrewRow { id: string; household_id: string; recipe_id: string; recipe_version_id: string; dose_g: number; equipment_snapshot: unknown }
interface Item { row?: BrewRow; id: string; at: string; end?: 'confirm' | 'cancel'; share?: string[]; tries: number }
export type Sent = 'saved' | 'queued';
const key = (uid: string) => `xbl-outbox-${uid}`;
const read = (uid: string): Item[] => { try { const a = JSON.parse(localStorage.getItem(key(uid)) ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
const write = (uid: string, a: Item[]) => { if (a.length) localStorage.setItem(key(uid), JSON.stringify(a)); else localStorage.removeItem(key(uid)); };
const put = (uid: string, id: string, p: Partial<Item>) => { const a = read(uid), x = a.find(i => i.id === id); if (x) Object.assign(x, p); else a.push({ id, at: new Date().toISOString(), tries: 0, ...p }); write(uid, a); };
export const waiting = (uid: string | null) => uid ? read(uid).length : 0;

/** brewed over Bluetooth with the app watching: when its end was never seen, only the person can say it was a cup (it is never counted by itself) */
export const isLive = (b: { equipment_snapshot?: unknown }) => !!(b.equipment_snapshot as { brewed?: { live?: boolean } } | null)?.brewed?.live;

/** no answer from the server (offline, timed out, gateway down): worth trying again. Anything the server itself refused is not. */
export function isNetwork(e: unknown): boolean {
  const x = e as { message?: string; code?: string; status?: number } | null;
  return !navigator.onLine || (!x?.code && /fetch|network|load failed|timeout|aborted|connection/i.test(String(x?.message ?? x ?? ''))) || (x?.status ?? 0) >= 502;
}
const rpc = async (fn: string, args: Record<string, unknown>) => { const { data, error, status } = await supabase.rpc(fn, args); if (error) throw Object.assign(error, { status }); return data as unknown; };

export async function logBrew(uid: string, row: BrewRow): Promise<Sent> {
  try { const { error, status } = await supabase.from('brew_sessions').insert(row); if (error && error.code !== '23505') throw Object.assign(error, { status }); return 'saved'; }
  catch (e) { if (!isNetwork(e)) throw e; put(uid, row.id, { row }); return 'queued'; }
}
export async function endBrew(uid: string, id: string, end: 'confirm' | 'cancel'): Promise<Sent> {
  const mine = read(uid).find(i => i.id === id);
  if (mine?.row) {   // the cup itself has not left the phone: a cancelled one never needs to
    if (end === 'cancel') { write(uid, read(uid).filter(i => i.id !== id)); return 'queued'; }
    put(uid, id, { end }); void flush(uid); return 'queued';
  }
  try { await rpc(end === 'confirm' ? 'confirm_brew' : 'cancel_brew', { p_session_id: id, ...(end === 'confirm' ? { p_allow_shortfall: true } : {}) }); return 'saved'; }
  catch (e) { if (!isNetwork(e)) throw e; put(uid, id, { end }); return 'queued'; }
}

/** who drank this cup with me */
export async function shareBrew(uid: string, id: string, users: string[]): Promise<Sent> {
  if (read(uid).find(i => i.id === id)?.row) { put(uid, id, { share: users }); void flush(uid); return 'queued'; }
  try { await rpc('share_brew', { p_session: id, p_users: users }); return 'saved'; }
  catch (e) { if (!isNetwork(e)) throw e; put(uid, id, { share: users }); return 'queued'; }
}

let busy = false;
/** sends what waits; true = something reached the server. What the server refuses five times is let go, so one bad row never blocks the rest. */
export async function flush(uid: string): Promise<boolean> {
  if (busy || !navigator.onLine) return false; busy = true; let any = false;
  try {
    for (const it of read(uid)) {
      try {
        if (it.row) { await rpc('sync_brew', { p: { ...it.row, at: it.at } }); put(uid, it.id, { row: undefined }); any = true; }
        if (it.end) await rpc(it.end === 'confirm' ? 'confirm_brew' : 'cancel_brew', { p_session_id: it.id, ...(it.end === 'confirm' ? { p_allow_shortfall: true } : {}) });
        if (it.share && it.end !== 'cancel') await rpc('share_brew', { p_session: it.id, p_users: it.share });
        write(uid, read(uid).filter(i => i.id !== it.id || i.end !== it.end || String(i.share) !== String(it.share))); any = true;
      } catch (e) {
        if (isNetwork(e)) return any;
        if (it.tries >= 4) write(uid, read(uid).filter(i => i.id !== it.id)); else put(uid, it.id, { tries: it.tries + 1 });
      }
    }
    return any;
  } finally { busy = false; }
}
