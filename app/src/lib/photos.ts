import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Re-encode through a canvas: shrinks the file and drops EXIF/GPS metadata. */
export async function compressImage(file: File, max = 1600, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(async () => {
    const img = new Image(), u = URL.createObjectURL(file); img.src = u; try { await img.decode(); } finally { setTimeout(() => URL.revokeObjectURL(u), 5000); } return img as unknown as ImageBitmap;
  });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  // JPEG has no transparency: paint the app's ivory first so cut-out product shots don't turn black
  ctx.fillStyle = '#FFFDF8';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise<Blob>((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', quality));
}

/** a coffee may have a photo of its own for «قهوة اليوم»: it is told apart by its file name, so no other photo (the back of the bag) can end up there.
 *  Each place falls back to the other photo when its own is missing */
const TODAY = /\/today-/;
type Pics = { photo_paths?: string[] | null } | undefined;
export const isToday = (path: string) => TODAY.test(path);
export const mainPhoto = (c: Pics) => c?.photo_paths?.find(p => !isToday(p)) ?? c?.photo_paths?.[0];
export const todayPhoto = (c: Pics) => c?.photo_paths?.find(isToday) ?? mainPhoto(c);

export async function uploadBagPhoto(householdId: string, file: File, today = false): Promise<string> {
  const blob = await compressImage(file);
  const path = `${householdId}/${today ? 'today-' : ''}${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('coffee-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

// ───────── photo cache ─────────
// Photos are immutable (each upload gets a new uuid path), so once downloaded they are kept on the device
// (Cache Storage) and shown instantly on every later visit — no signed URLs that change every hour, no re-download.
// Downloads go through the signed-in Supabase client, so storage policies still apply. Cleared on sign-out.
const CACHE = 'xbl-photos-v1';
export const CUT = 'cut1/';   // the bag cut out of its photo is kept next to it
const keyFor = (path: string) => `${location.origin}/__xbl_photos/${path}`;
const mem = new Map<string, string>();                    // path → object URL (this session)
const inflight = new Map<string, Promise<string | null>>();
const listeners = new Map<string, Set<(u: string) => void>>();
const hasCaches = () => typeof caches !== 'undefined';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

// In-app browsers (Portal on iOS) may have no Cache Storage: IndexedDB keeps the photos there instead.
let idbP: Promise<IDBDatabase | null> | null = null;
const idb = () => idbP ??= new Promise(res => {
  try {
    if (typeof indexedDB === 'undefined') return res(null);
    const q = indexedDB.open('xbl-photos', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('p');
    q.onsuccess = () => res(q.result); q.onerror = () => res(null);
  } catch { res(null); }
});
const idbDo = async <T,>(mode: IDBTransactionMode, f: (st: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => {
  const db = await idb(); if (!db) return null;
  return new Promise(res => { try { const r = f(db.transaction('p', mode).objectStore('p')); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch { res(null); } });
};
export async function fromDevice(path: string): Promise<Blob | null> {
  if (hasCaches()) {
    try { const r = await (await caches.open(CACHE)).match(keyFor(path)); if (r) return await r.blob(); } catch { /* fall through */ }
  }
  const b = await idbDo<Blob>('readonly', st => st.get(path));
  return b instanceof Blob && b.size > 0 ? b : null;
}
export async function keepOnDevice(path: string, data: Blob) {
  let ok = false;
  if (hasCaches()) { try { await (await caches.open(CACHE)).put(keyFor(path), new Response(data, { headers: { 'content-type': data.type || 'image/jpeg' } })); ok = true; } catch { /* quota */ } }
  if (!ok) await idbDo('readwrite', st => st.put(data, path));
}
async function fromServer(path: string): Promise<Blob | null> {
  for (let i = 0; i < 3; i++) {
    const { data } = await supabase.storage.from('coffee-photos').download(path).catch(() => ({ data: null }));
    if (data && data.size > 0) {
      await keepOnDevice(path, data);
      return data;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    await sleep(600 * (i + 1));
  }
  return null;
}
export function loadPhoto(path: string): Promise<string | null> {
  const m = mem.get(path); if (m) return Promise.resolve(m);
  let p = inflight.get(path);
  if (!p) {
    p = (async () => {
      const blob = (await fromDevice(path)) ?? (await fromServer(path));
      if (!blob) return null;
      const url = URL.createObjectURL(blob);
      mem.set(path, url);
      listeners.get(path)?.forEach(f => f(url));
      return url;
    })().finally(() => inflight.delete(path));
    inflight.set(path, p);
  }
  return p;
}

/** Shows a stored photo: instant from memory/device, otherwise downloaded once; retries when back online. */
export function usePhoto(path: string | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(() => (path ? mem.get(path) ?? null : null));
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    const hit = mem.get(path); if (hit) { setUrl(hit); return; }
    setUrl(null);
    let alive = true;
    const set = (u: string) => { if (alive) setUrl(u); };
    let ls = listeners.get(path); if (!ls) listeners.set(path, ls = new Set()); ls.add(set);
    loadPhoto(path).then(u => { if (u) set(u); });
    const retry = () => { if (!mem.has(path)) loadPhoto(path); };
    window.addEventListener('online', retry);
    return () => { alive = false; ls!.delete(set); window.removeEventListener('online', retry); };
  }, [path]);
  return url;
}
/** @deprecated name kept for existing imports */
export const useSignedUrl = usePhoto;

/** what else is held in memory for these photos (cut bags) goes with them at sign-out */
export const onClear = new Set<() => void>();
/** Warm the device cache in the background so pages open with photos already there; drops photos no longer used. */
export async function syncPhotoCache(paths: string[], otherGroups: string[] = []) {   // the photos of my other groups stay, so moving between groups loads nothing again
  const want = { has: (p: string) => paths.includes(p) || otherGroups.some(h => p.startsWith(`${h}/`)) };
  // first everything already on the device, all at once (milliseconds), then the missing ones from the server one by one
  await Promise.all(paths.map(async p => { if (mem.has(p) || inflight.has(p)) return; const b = await fromDevice(p); if (b && !mem.has(p)) { const u = URL.createObjectURL(b); mem.set(p, u); listeners.get(p)?.forEach(f => f(u)); } }));
  for (const p of paths) { if (!mem.has(p)) { await loadPhoto(p); } }
  const keys = await idbDo<IDBValidKey[]>('readonly', st => st.getAllKeys());
  for (const k of keys ?? []) if (!want.has(String(k).replace(CUT, ''))) await idbDo('readwrite', st => st.delete(k));
  if (!hasCaches()) return;
  try {
    const c = await caches.open(CACHE);
    for (const req of await c.keys()) {
      const path = decodeURI(new URL(req.url).pathname.replace(/^\/__xbl_photos\//, ''));
      if (!want.has(path.replace(CUT, ''))) await c.delete(req);
    }
  } catch { /* ignore */ }
}
export async function clearPhotoCache() {
  onClear.forEach(f => f());
  mem.forEach(u => URL.revokeObjectURL(u)); mem.clear();
  if (hasCaches()) { try { await caches.delete(CACHE); } catch { /* ignore */ } }
  await idbDo('readwrite', st => st.clear());
}

/** Remove a bag photo file (members of the household only, enforced by storage policy). */
export async function deleteBagPhoto(path: string): Promise<void> {
  await supabase.storage.from('coffee-photos').remove([path]);
  const u = mem.get(path); if (u) URL.revokeObjectURL(u); mem.delete(path);
  if (hasCaches()) { try { await (await caches.open(CACHE)).delete(keyFor(path)); } catch { /* ignore */ } }
  await idbDo('readwrite', st => st.delete(path)); await idbDo('readwrite', st => st.delete(CUT + path));
}
