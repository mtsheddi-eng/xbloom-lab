// Ready coffees: bags already entered in the app, with their photo and the roaster's own recipe. Added with one tap; nothing says whose they were.
import { supabase, type Coffee } from './supabase';
import { isToday } from './photos';
import { findSameCoffee } from '../domain/refEngine';

export interface ReadyCoffee { id: string; name: string; roaster: string | null; country: string | null; region: string | null; farm: string | null; process: string | null; variety: string | null; altitude: string | null; roast_level: string | null; flavor_notes: string[]; photo: string | null; has_recipe: boolean }

export async function readyCoffees(household: string): Promise<ReadyCoffee[]> {
  const { data, error } = await supabase.rpc('ready_coffees', { p_household: household });
  if (error) throw error;
  return (data ?? []) as ReadyCoffee[];
}
/** the photos become the group's own files, so removing one here never empties a shelf elsewhere */
async function copyPhotos(source: string, household: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('ready_photos', { p_source: source }); if (error) throw error;
  const box = supabase.storage.from('coffee-photos'), out: string[] = [];
  for (const p of (data ?? []) as string[]) {
    const to = `${household}/${isToday(p) ? 'today-' : ''}${crypto.randomUUID()}.jpg`;
    let bad = (await box.copy(p, to)).error;
    if (bad) { const d = await box.download(p); if (d.data) bad = (await box.upload(to, d.data, { contentType: 'image/jpeg' })).error; }
    if (!bad) out.push(to);   // a photo that would not copy never stops the coffee itself
  }
  return out;
}
export async function addReady(source: string, household: string): Promise<string> {
  const photos = await copyPhotos(source, household);
  const { data, error } = await supabase.rpc('add_ready_coffee', { p_household: household, p_source: source, p_photos: photos });
  if (error) { if (photos.length) await supabase.storage.from('coffee-photos').remove(photos).catch(() => undefined); throw error; }
  return data as string;
}
/** my recipe into another group of mine, with its coffee when it is not there yet */
export async function copyRecipeTo(recipe: string, coffee: Coffee | undefined, household: string): Promise<void> {
  let cid: string | null = null;
  if (coffee) {
    const { data, error } = await supabase.from('coffees').select('id,name,roaster,country').eq('household_id', household).is('archived_at', null); if (error) throw error;
    cid = findSameCoffee(coffee, (data ?? []) as Coffee[])?.id ?? await addReady(coffee.id, household);
  }
  const { error } = await supabase.rpc('copy_recipe', { p_recipe: recipe, p_household: household, p_coffee: cid }); if (error) throw error;
}
/** what is being typed is already ready: the same coffee, or a name that starts the same way */
export function readyFor(name: string, roaster: string, list: ReadyCoffee[]): ReadyCoffee | null {
  const n = name.trim(); if (n.length < 3) return null;
  const same = roaster.trim() ? findSameCoffee({ name: n, roaster, country: null } as never, list as never) as unknown as ReadyCoffee | null : null; if (same) return same;
  if (roaster.trim()) return null;
  const low = n.toLowerCase(); return list.find(c => c.name.toLowerCase().startsWith(low) || c.name.toLowerCase().includes(`(${low}`)) ?? null;
}
