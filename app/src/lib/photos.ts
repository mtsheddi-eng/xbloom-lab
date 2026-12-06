import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Re-encode through a canvas: shrinks the file and drops EXIF/GPS metadata. */
export async function compressImage(file: File, max = 1600, quality = 0.82): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(async () => {
    const img = new Image(); img.src = URL.createObjectURL(file); await img.decode(); return img as unknown as ImageBitmap;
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

export async function uploadBagPhoto(householdId: string, file: File): Promise<string> {
  const blob = await compressImage(file);
  const path = `${householdId}/${crypto.randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('coffee-photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

// ───────── photo cache ─────────
// Photos are immutable (each upload gets a new uuid path), so once downloaded they are kept on the device
// (Cache Storage) and shown instantly on every later visit — no signed URLs that change every hour, no re-download.
// Downloads go through the signed-in Supabase client, so storage policies still apply. Cleared on sign-out.
const CACHE = 'xbl-photos-v1';
const keyFor = (path: string) => `${location.origin}/__xbl_photos/${path}`;
const mem = new Map<string, string>();                    // path → object URL (this session)
const inflight = new Map<string, Promise<string | null>>();
const listeners = new Map<string, Set<(u: string) => void>>();
const hasCaches = () => typeof caches !== 'undefined';
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function fromDevice(path: string): Promise<Blob | null> {
  if (!hasCaches()) return null;
  try { const r = await (await caches.open(CACHE)).match(keyFor(path)); return r ? await r.blob() : null; } catch { return null; }
}
async function fromServer(path: string): Promise<Blob | null> {
  for (let i = 0; i < 3; i++) {
    const { data } = await supabase.storage.from('coffee-photos').download(path).catch(() => ({ data: null }));
    if (data && data.size > 0) {
      if (hasCaches()) { try { await (await caches.open(CACHE)).put(keyFor(path), new Response(data, { headers: { 'content-type': data.type || 'image/jpeg' } })); } catch { /* quota: still show it */ } }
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

/** Warm the device cache in the background so pages open with photos already there; drops photos no longer used. */
export async function syncPhotoCache(paths: string[]) {
  const want = new Set(paths);
  for (const p of paths) { if (!mem.has(p)) { await loadPhoto(p); } }
  if (!hasCaches()) return;
  try {
    const c = await caches.open(CACHE);
    for (const req of await c.keys()) {
      const path = decodeURI(new URL(req.url).pathname.replace(/^\/__xbl_photos\//, ''));
      if (!want.has(path)) await c.delete(req);
    }
  } catch { /* ignore */ }
}
export async function clearPhotoCache() {
  mem.forEach(u => URL.revokeObjectURL(u)); mem.clear();
  if (hasCaches()) { try { await caches.delete(CACHE); } catch { /* ignore */ } }
}

/** Remove a bag photo file (members of the household only, enforced by storage policy). */
export async function deleteBagPhoto(path: string): Promise<void> {
  await supabase.storage.from('coffee-photos').remove([path]);
  const u = mem.get(path); if (u) URL.revokeObjectURL(u); mem.delete(path);
  if (hasCaches()) { try { await (await caches.open(CACHE)).delete(keyFor(path)); } catch { /* ignore */ } }
}
