// The group on screen («البيت», «الربع»): remembered on this phone, and named in every call to our server functions.
const key = (uid: string) => `xbl-group-${uid}`;
let current: string | null = null;
export const groupId = () => current;
export const setGroupId = (id: string | null) => { current = id; };
export const savedGroup = (uid: string) => { try { return localStorage.getItem(key(uid)); } catch { return null; } };
export const keepGroup = (uid: string, id: string) => { try { localStorage.setItem(key(uid), id); } catch { /* quota */ } };
/** the remembered group if I am still in it, else the first one I joined */
export function pickGroup<T extends { id: string }>(all: T[], mine: { household_id: string; joined_at?: string }[], want: string | null): { list: T[]; active: T | null } {
  const at = (h: T) => mine.find(m => m.household_id === h.id)?.joined_at ?? '';
  const list = [...all].sort((a, b) => at(a).localeCompare(at(b)));
  return { list, active: list.find(h => h.id === want) ?? list[0] ?? null };
}
/** «أنت وريم», «أنت وريم وفهد», «أنت وريم و3 غيركم» */
export function peopleLine(names: string[]): string {
  if (!names.length) return 'أنت لحالك';
  return names.length < 3 ? ['أنت', ...names].join(' و') : `أنت و${names[0]} و${names.length - 1} غيركم`;
}

/** the app's address as anyone can open it (invitations, e-mail links). Portal runs the installed app on an address of its own (ourbrowser-app://…) that works on this phone only */
export const appUrl = (origin = location.origin) => /^https?:/.test(origin) ? `${origin}${import.meta.env.BASE_URL}` : 'https://mtsheddi-eng.github.io/xbloom-lab/';
