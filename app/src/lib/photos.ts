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

const cache = new Map<string, { url: string; exp: number }>();
export function useSignedUrl(path: string | undefined | null): string | null {
  const [url, setUrl] = useState<string | null>(() => (path && cache.get(path)?.exp! > Date.now() ? cache.get(path)!.url : null));
  useEffect(() => {
    if (!path) { setUrl(null); return; }
    const c = cache.get(path);
    if (c && c.exp > Date.now()) { setUrl(c.url); return; }
    let alive = true;
    supabase.storage.from('coffee-photos').createSignedUrl(path, 3600).then(({ data }) => {
      if (data?.signedUrl && alive) { cache.set(path, { url: data.signedUrl, exp: Date.now() + 3500_000 }); setUrl(data.signedUrl); }
    });
    return () => { alive = false; };
  }, [path]);
  return url;
}
export const clearPhotoCache = () => cache.clear();

/** Remove a bag photo file (members of the household only, enforced by storage policy). */
export async function deleteBagPhoto(path: string): Promise<void> {
  await supabase.storage.from('coffee-photos').remove([path]);
  cache.delete(path);
}
