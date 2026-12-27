// One shared household store. Postgres is the source of truth; Realtime + refetch-on-resume keep both phones in sync.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { XConnection, XJob, XMapping } from './xbloom';
import { keepGroup, pickGroup, savedGroup, setGroupId } from './group';
import { clearPhotoCache, syncPhotoCache } from './photos';
import { flush, waiting } from './outbox';
import { forgetTrail } from './swipeBack';
import { supabase, type Brew, type Coffee, type Equipment, type Favorite, type Household, type Member, type Profile, type Recipe, type Tasting, type Version } from './supabase';

/** Per person. `doseG`/`brewWaterMl` = my hot defaults; `iced` = my own iced defaults (grams, whole cup hot water + ice, ice share). */
export interface Prefs { city?: string; doneSound?: boolean; rinse?: { ml: number; tempC: number; pattern: 'spiral' | 'ring' | 'center' }; doseG: number; brewWaterMl: number; mode: 'hot' | 'iced'; iced?: { doseG: number; cupMl: number; iceShare: number }; learnReset?: Record<string, string>; lastBrew?: Record<string, BrewMemo> }
/** My last brew of one coffee: the base recipe + my choices (never the result, so tuning is never applied twice). */
export interface BrewMemo { base: { kind: 'ours'; id: string } | { kind: 'ref' } | { kind: 'pasted'; p: unknown }; mode: 'hot' | 'iced'; doseG: number | null; cupMl: number | null; iceShare: number | null; strength: -1 | 0 | 1; goal: string; resultId: string; at: string; overrides?: unknown; iceFill?: number }
export const DEFAULT_ICED = { doseG: 18, cupMl: 288, iceShare: 0.4 };
export const DEFAULT_PREFS: Prefs = { doseG: 18, brewWaterMl: 288, mode: 'hot', iced: DEFAULT_ICED };
/** My default amount for a mode: grams, and the water (hot) or whole cup (iced). */
export const prefFor = (p: Prefs, mode: 'hot' | 'iced') => mode === 'iced'
  ? { doseG: p.iced?.doseG ?? DEFAULT_ICED.doseG, cupMl: p.iced?.cupMl ?? DEFAULT_ICED.cupMl, iceShare: p.iced?.iceShare ?? DEFAULT_ICED.iceShare }
  : { doseG: p.doseG, cupMl: p.brewWaterMl, iceShare: DEFAULT_ICED.iceShare };

export interface Data {
  household: Household | null; households: Household[]; allMembers: Member[]; members: Member[]; profiles: Profile[]; equipment: Equipment[];
  coffees: Coffee[]; recipes: Recipe[]; versions: Version[]; favorites: Favorite[]; brews: Brew[]; tastings: Tasting[];
  xbloomConnections: XConnection[]; xbloomMappings: XMapping[]; xbloomJobs: XJob[];
}
const EMPTY: Data = { household: null, households: [], allMembers: [], members: [], profiles: [], equipment: [], coffees: [], recipes: [], versions: [], favorites: [], brews: [], tastings: [], xbloomConnections: [], xbloomMappings: [], xbloomJobs: [] };

type TableKey = Exclude<keyof Data, 'household' | 'households' | 'allMembers'>;
const TABLES: Record<TableKey, { table: string; order?: string; limit?: number }> = {
  members: { table: 'household_members' }, profiles: { table: 'profiles' }, equipment: { table: 'equipment_profiles' },
  coffees: { table: 'coffees', order: 'created_at' },
  recipes: { table: 'recipes', order: 'updated_at' }, versions: { table: 'recipe_versions', order: 'created_at' },
  favorites: { table: 'favorites' }, brews: { table: 'brew_sessions', order: 'created_at', limit: 1000 },
  tastings: { table: 'tastings', order: 'created_at', limit: 600 },
  xbloomConnections: { table: 'xbloom_connections' }, xbloomMappings: { table: 'external_recipe_mappings', order: 'updated_at' },
  xbloomJobs: { table: 'sync_jobs', order: 'updated_at', limit: 200 },
};
const REALTIME: Record<string, TableKey> = {
  coffees: 'coffees', recipes: 'recipes', recipe_versions: 'versions', brew_sessions: 'brews',
  tastings: 'tastings', favorites: 'favorites', household_members: 'members',
  xbloom_connections: 'xbloomConnections', external_recipe_mappings: 'xbloomMappings', sync_jobs: 'xbloomJobs',
};

interface Store extends Data {
  session: Session | null; ready: boolean; loaded: boolean; loading: boolean; online: boolean; fromCache: boolean; loadFailed: boolean;
  me: Profile | null; prefs: Prefs; uid: string | null;
  reload: (keys?: TableKey[]) => Promise<boolean>; savePrefs: (p: Partial<Prefs>) => Promise<void>; prefsLoaded: boolean;
  profileOf: (id: string | null | undefined) => Profile | undefined; partner: Profile | undefined; others: Profile[]; isOwner: boolean;
  /** another group of mine on screen; false = it could not be opened and nothing changed */
  switchGroup: (id: string) => Promise<boolean>;
  signOut: () => Promise<void>;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => { const s = useContext(Ctx); if (!s) throw new Error('store'); return s; };

const cacheKey = (uid: string) => `xbl-cache-v1-${uid}`, prefsKey = (uid: string) => `xbl-prefs-v1-${uid}`;
function savedSession(): Session | null {
  try { const k = Object.keys(localStorage).find(x => /^sb-.+-auth-token$/.test(x)), s = k ? JSON.parse(localStorage.getItem(k)!) as Session : null; return s?.user?.id ? s : null; } catch { return null; }
}
export function clearAllCaches() {
  // our cache + any leftover Supabase auth keys (token, PKCE verifiers) from this browser
  try { Object.keys(localStorage).filter(k => (k.startsWith('xbl-') && !k.startsWith('xbl-outbox-')) || k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); } catch { /* storage unavailable */ }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<Data>(EMPTY);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [prefsLoaded, setPrefsLoaded] = useState(false);   // my saved settings arrived (memory of last brews lives there)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [fromCache, setFromCache] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);   // the first load could not reach the server (offline): never read as «no household yet»
  const uid = session?.user.id ?? null;
  const uidRef = useRef<string | null>(null); uidRef.current = uid;
  const asked = useRef<Record<string, number>>({}), seq = useRef(0);   // the newest request per table: a slow older answer never lands on a newer one

  useEffect(() => {
    // without internet an old session cannot be renewed and the answer can take half a minute: the session kept on the phone is enough to show the saved pages meanwhile
    let answered = false;
    const saved = () => { if (answered) return; const k = savedSession(); if (k) { setSession(p => p ?? k); setReady(true); } };
    const early = setTimeout(saved, navigator.onLine ? 2500 : 300);
    supabase.auth.getSession().then(({ data, error }) => { answered = true; clearTimeout(early); if (data.session || !error || !savedSession()) setSession(data.session); else setSession(p => p ?? savedSession()); setReady(true); })
      .catch(() => { answered = true; clearTimeout(early); setSession(p => p ?? savedSession()); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((e, s) => {
      if (!s && e === 'INITIAL_SESSION') return;   // getSession above decides the first answer
      setSession(prev => {
        if (prev?.user.id && prev.user.id !== s?.user.id) { setData(EMPTY); setPrefs(DEFAULT_PREFS); } // A24: never mix users
        return s;
      });
    });
    return () => { clearTimeout(early); sub.subscription.unsubscribe(); };
  }, []);

  // the group on screen. Everything read and shown belongs to it alone; the others stay in memory for a quick way back
  const want = useRef<string | null>(null), shown = useRef<string | null>(null), kept = useRef(new Map<string, Data>());
  shown.current = data.household?.id ?? null; setGroupId(shown.current);
  useEffect(() => { if (data.household) kept.current.set(data.household.id, data); }, [data]);

  const saves = useRef(0);
  const keepPrefs = useCallback((u: string, p: Partial<Prefs>) => { try { localStorage.setItem(prefsKey(u), JSON.stringify(p)); } catch { /* quota */ } setPrefs({ ...DEFAULT_PREFS, ...p }); setPrefsLoaded(true); }, []);
  const loadGroups = useCallback(async (u: string) => {
    const [hh, mm] = await Promise.all([supabase.from('households').select('id,name,created_by,max_members'), supabase.from('household_members').select('*')]);
    if (hh.error ?? mm.error) throw hh.error ?? mm.error;
    const all = (mm.data ?? []) as Member[], { list, active } = pickGroup((hh.data ?? []) as Household[], all.filter(m => m.user_id === u), want.current ?? savedGroup(u));
    return { households: list, household: active, allMembers: all };
  }, []);

  const reload = useCallback(async (keys?: TableKey[]): Promise<boolean> => {
    const u = uidRef.current; if (!u) return false;
    let good = false;
    setLoading(true);
    try {
      const ks = keys ?? (Object.keys(TABLES) as TableKey[]), my = ++seq.current; ks.forEach(k => { asked.current[k] = my; });
      const groups = keys ? undefined : await loadGroups(u), hid = groups ? groups.household?.id ?? null : shown.current, aim = want.current;
      const results = await Promise.all(ks.map(async k => {
        const t = TABLES[k];
        if (!hid && k !== 'profiles') return [k, []] as const;
        let q = supabase.from(t.table).select('*');
        if (k !== 'profiles') q = q.eq('household_id', hid!);
        if (t.order) q = q.order(t.order, { ascending: false });
        if (t.limit) q = q.limit(t.limit);
        const { data, error } = await q;
        if (error) throw error;
        return [k, data ?? []] as const;
      }));
      if (uidRef.current !== u || aim !== want.current) return false; // the user or the group changed mid-flight
      good = true;
      setData(prev => {
        const moved = !!groups && prev.household?.id !== groups.household?.id;
        if (!groups && prev.household?.id !== hid) return prev;   // a late answer about the group that was on screen before
        const next: Data = { ...prev, ...(groups ?? {}) };
        for (const [k, rows] of results) if (moved || asked.current[k] === my) (next as unknown as Record<string, unknown>)[k] = rows;
        // a deleted experiment (status «cancelled») takes its ratings with it everywhere
        const gone = new Set(next.brews.filter(b => b.status === 'cancelled').map(b => b.id));
        if (gone.size) next.tastings = next.tastings.filter(t => !gone.has(t.brew_session_id));
        if (uidRef.current === u) { try { localStorage.setItem(cacheKey(u), JSON.stringify(next)); } catch { /* quota */ } }
        return next;
      });
      if (!keys) {
        const at = saves.current, { data: s, error } = await supabase.from('user_settings').select('prefs').eq('user_id', u).maybeSingle();
        if (error) throw error;
        if (uidRef.current === u && at === saves.current) keepPrefs(u, (s?.prefs ?? {}) as Partial<Prefs>);   // a setting changed meanwhile is newer than this answer
      }
      setFromCache(false); if (!keys) setLoadFailed(false);
    } catch {
      // keep what we have; banner shows offline/cached state
      if (!keys) setLoadFailed(true);
    } finally { setLoading(false); if (!keys && uidRef.current === u) setLoaded(true); }
    return good;
  }, [loadGroups, keepPrefs]);

  const switchGroup = useCallback(async (id: string) => {
    const u = uidRef.current; if (!u) return false;
    const before = want.current ?? shown.current;
    want.current = id;
    if (await reload()) { keepGroup(u, id); forgetTrail(); return true; }
    const old = kept.current.get(id);   // no internet: as it was when last seen in this visit
    if (old && want.current === id) { setData(old); setFromCache(true); keepGroup(u, id); forgetTrail(); return true; }
    if (want.current === id) want.current = before;
    return false;
  }, [reload]);

  // initial load (+ cached read while loading / offline)
  useEffect(() => {
    setLoaded(false); want.current = null; kept.current.clear();
    if (!uid) return;
    try {
      const c = localStorage.getItem(cacheKey(uid));
      if (c) { setData({ ...EMPTY, ...JSON.parse(c) }); setFromCache(true); }
      const p = localStorage.getItem(prefsKey(uid)); if (p) { setPrefs({ ...DEFAULT_PREFS, ...JSON.parse(p) }); setPrefsLoaded(true); }
    } catch { /* ignore */ }
    reload();
  }, [uid, reload]);

  // realtime: one private channel per household; RLS filters events
  const hid = data.household?.id;
  useEffect(() => {
    if (!uid || !hid) return;
    const timers: Record<string, ReturnType<typeof setTimeout>> = {};
    const bump = (k: TableKey) => { clearTimeout(timers[k]); timers[k] = setTimeout(() => reload([k]), 250); };
    let ch = supabase.channel(`hh-${hid}`);
    for (const [table, key] of Object.entries(REALTIME)) {
      ch = ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table, filter: `household_id=eq.${hid}` }, () => { bump(key); if (key === 'members') bump('profiles'); });
      ch = ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table, filter: `household_id=eq.${hid}` }, () => { bump(key); if (key === 'members') bump('profiles'); });
      // DELETE events can't be filtered by household (they carry only the primary key), so any delete triggers a
      // refetch of that table; the refetch itself is RLS-scoped, and the event exposes no row data.
      ch = ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, () => {
        bump(key);
        if (key === 'recipes') { bump('versions'); bump('brews'); bump('tastings'); bump('favorites'); bump('xbloomMappings'); }
      });
    }
    ch = ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, () => bump('profiles'));
    ch.subscribe();
    return () => { Object.values(timers).forEach(clearTimeout); supabase.removeChannel(ch); };
  }, [uid, hid, reload]);

  // cups that waited on the phone go out as soon as there is a way
  const sendWaiting = useCallback(async () => { const u = uidRef.current; if (u && waiting(u) && await flush(u)) await reload(['brews']); }, [reload]);
  useEffect(() => { if (!uid) return; void sendWaiting(); const h = setInterval(() => { void sendWaiting(); }, 20000); return () => clearInterval(h); }, [uid, sendWaiting]);

  // iOS suspends sockets: refetch on resume / reconnect
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') { void sendWaiting(); reload(); } };
    const on = () => { setOnline(true); void sendWaiting(); reload(); };
    const off = () => setOnline(false);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [reload, sendWaiting]);

  // only what changed is sent, and the server puts it into the rest: nothing else can be written over (another phone, a slow first load, a second quick tap)
  const savePrefs = useCallback(async (p: Partial<Prefs>) => {
    const u = uidRef.current; if (!u) return;
    const my = ++saves.current, undo: Partial<Prefs> = {};
    setPrefs(q => { for (const k of Object.keys(p) as (keyof Prefs)[]) (undo as Record<string, unknown>)[k] = q[k]; return { ...q, ...p, ...(p.lastBrew ? { lastBrew: { ...q.lastBrew, ...p.lastBrew } } : {}), ...(p.learnReset ? { learnReset: { ...q.learnReset, ...p.learnReset } } : {}) }; });
    const { data, error } = await supabase.rpc('patch_prefs', { p: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? null])) });
    if (error) { if (my === saves.current) setPrefs(q => ({ ...q, ...undo })); throw error; }
    if (my === saves.current && uidRef.current === u) keepPrefs(u, (data ?? {}) as Partial<Prefs>);
  }, [keepPrefs]);

  const signOut = useCallback(async () => {
    uidRef.current = null; // stop any in-flight reload from writing the cache back
    await supabase.removeAllChannels().catch(() => undefined);
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);   // this phone only, and also without internet
    forgetTrail();
    clearAllCaches(); void clearPhotoCache();
    setData(EMPTY); setPrefs(DEFAULT_PREFS); setPrefsLoaded(false); setSession(null);
  }, []);

  // keep every coffee photo on the device, fetched once in the background
  const photoKey = data.coffees.flatMap(c => c.archived_at ? [] : c.photo_paths ?? []).join('|');
  useEffect(() => {
    if (!uid || !photoKey) return;
    const t = setTimeout(() => { void syncPhotoCache(photoKey.split('|'), data.households.map(h => h.id).filter(h => h !== data.household?.id)); }, 0);   // at once: photos on the device show before the pages need them
    return () => clearTimeout(t);
  }, [uid, photoKey]);

  const value = useMemo<Store>(() => {
    const profileOf = (id: string | null | undefined) => data.profiles.find(p => p.id === id);
    const me = uid ? profileOf(uid) ?? null : null;
    const others = data.members.filter(m => m.user_id !== uid).map(m => profileOf(m.user_id)).filter(Boolean) as Profile[];
    return {
      ...data, session, ready, loaded, loading, online, fromCache, loadFailed, me, prefs, prefsLoaded, uid, reload, savePrefs, profileOf,
      partner: others[0], others, switchGroup, isOwner: data.members.some(m => m.user_id === uid && m.role === 'owner'), signOut,
    };
  }, [data, session, ready, loaded, loading, online, fromCache, loadFailed, prefs, prefsLoaded, uid, reload, savePrefs, switchGroup, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
