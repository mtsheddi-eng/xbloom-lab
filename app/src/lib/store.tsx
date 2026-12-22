// One shared household store. Postgres is the source of truth; Realtime + refetch-on-resume keep both phones in sync.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { XConnection, XJob, XMapping } from './xbloom';
import { clearPhotoCache, syncPhotoCache } from './photos';
import { supabase, type Brew, type Coffee, type Equipment, type Favorite, type Household, type Lot, type Member, type Profile, type Recipe, type Tasting, type Version } from './supabase';

/** Per person. `doseG`/`brewWaterMl` = my hot defaults; `iced` = my own iced defaults (grams, whole cup hot water + ice, ice share). */
export interface Prefs { city?: string; doneSound?: boolean; trackStock?: boolean; rinse?: { ml: number; tempC: number; pattern: 'spiral' | 'ring' | 'center' }; doseG: number; brewWaterMl: number; ratio: number; mode: 'hot' | 'iced'; mugMl?: number; useServer?: boolean; goal?: string; iced?: { doseG: number; cupMl: number; iceShare: number }; learnReset?: Record<string, string>; lastBrew?: Record<string, BrewMemo> }
/** My last brew of one coffee: the base recipe + my choices (never the result, so tuning is never applied twice). */
export interface BrewMemo { base: { kind: 'ours'; id: string } | { kind: 'ref' } | { kind: 'pasted'; p: unknown }; mode: 'hot' | 'iced'; doseG: number | null; cupMl: number | null; iceShare: number | null; strength: -1 | 0 | 1; goal: string; resultId: string; at: string; overrides?: unknown; iceFill?: number }
/** stock tracking is retired for the whole household (decision 2026-12-16): no bags, quantities or deduction are shown anywhere */
export const stockOn = (_p: Prefs) => false;
export const DEFAULT_ICED = { doseG: 18, cupMl: 288, iceShare: 0.4 };
export const DEFAULT_PREFS: Prefs = { doseG: 18, brewWaterMl: 288, ratio: 16, mode: 'hot', mugMl: 380, useServer: true, iced: DEFAULT_ICED };
/** My default amount for a mode: grams, and the water (hot) or whole cup (iced). */
export const prefFor = (p: Prefs, mode: 'hot' | 'iced') => mode === 'iced'
  ? { doseG: p.iced?.doseG ?? DEFAULT_ICED.doseG, cupMl: p.iced?.cupMl ?? DEFAULT_ICED.cupMl, iceShare: p.iced?.iceShare ?? DEFAULT_ICED.iceShare }
  : { doseG: p.doseG, cupMl: p.brewWaterMl, iceShare: DEFAULT_ICED.iceShare };

export interface Data {
  household: Household | null; members: Member[]; profiles: Profile[]; equipment: Equipment[];
  coffees: Coffee[]; lots: Lot[]; recipes: Recipe[]; versions: Version[]; favorites: Favorite[]; brews: Brew[]; tastings: Tasting[];
  xbloomConnections: XConnection[]; xbloomMappings: XMapping[]; xbloomJobs: XJob[];
}
const EMPTY: Data = { household: null, members: [], profiles: [], equipment: [], coffees: [], lots: [], recipes: [], versions: [], favorites: [], brews: [], tastings: [], xbloomConnections: [], xbloomMappings: [], xbloomJobs: [] };

type TableKey = Exclude<keyof Data, 'household'>;
const TABLES: Record<TableKey, { table: string; order?: string; limit?: number }> = {
  members: { table: 'household_members' }, profiles: { table: 'profiles' }, equipment: { table: 'equipment_profiles' },
  coffees: { table: 'coffees', order: 'created_at' }, lots: { table: 'coffee_lots', order: 'created_at' },
  recipes: { table: 'recipes', order: 'updated_at' }, versions: { table: 'recipe_versions', order: 'created_at' },
  favorites: { table: 'favorites' }, brews: { table: 'brew_sessions', order: 'created_at', limit: 300 },
  tastings: { table: 'tastings', order: 'created_at', limit: 600 },
  xbloomConnections: { table: 'xbloom_connections' }, xbloomMappings: { table: 'external_recipe_mappings', order: 'updated_at' },
  xbloomJobs: { table: 'sync_jobs', order: 'updated_at', limit: 200 },
};
const REALTIME: Record<string, TableKey> = {
  coffees: 'coffees', coffee_lots: 'lots', recipes: 'recipes', recipe_versions: 'versions', brew_sessions: 'brews',
  tastings: 'tastings', favorites: 'favorites', household_members: 'members',
  xbloom_connections: 'xbloomConnections', external_recipe_mappings: 'xbloomMappings', sync_jobs: 'xbloomJobs',
};

interface Store extends Data {
  session: Session | null; ready: boolean; loaded: boolean; loading: boolean; online: boolean; fromCache: boolean; loadFailed: boolean;
  me: Profile | null; prefs: Prefs; uid: string | null;
  reload: (keys?: TableKey[]) => Promise<void>; savePrefs: (p: Partial<Prefs>) => Promise<void>; prefsLoaded: boolean;
  profileOf: (id: string | null | undefined) => Profile | undefined; partner: Profile | undefined; isOwner: boolean;
  signOut: () => Promise<void>;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => { const s = useContext(Ctx); if (!s) throw new Error('store'); return s; };

const cacheKey = (uid: string) => `xbl-cache-v1-${uid}`;
export function clearAllCaches() {
  // our cache + any leftover Supabase auth keys (token, PKCE verifiers) from this browser
  try { Object.keys(localStorage).filter(k => k.startsWith('xbl-') || k.startsWith('sb-')).forEach(k => localStorage.removeItem(k)); } catch { /* storage unavailable */ }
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

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(prev => {
        if (prev?.user.id && prev.user.id !== s?.user.id) { setData(EMPTY); setPrefs(DEFAULT_PREFS); } // A24: never mix users
        return s;
      });
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadHousehold = useCallback(async () => {
    const { data: hh, error } = await supabase.from('households').select('id,name,created_by,max_members').maybeSingle();
    if (error) throw error;
    return (hh as Household) ?? null;
  }, []);

  const reload = useCallback(async (keys?: TableKey[]) => {
    const u = uidRef.current; if (!u) return;
    setLoading(true);
    try {
      const household = keys ? undefined : await loadHousehold();
      const ks = keys ?? (Object.keys(TABLES) as TableKey[]);
      const results = await Promise.all(ks.map(async k => {
        const t = TABLES[k];
        let q = supabase.from(t.table).select('*');
        if (t.order) q = q.order(t.order, { ascending: false });
        if (t.limit) q = q.limit(t.limit);
        const { data, error } = await q;
        if (error) throw error;
        return [k, data ?? []] as const;
      }));
      if (uidRef.current !== u) return; // user changed mid-flight
      setData(prev => {
        const next: Data = { ...prev, ...(household !== undefined ? { household } : {}) };
        for (const [k, rows] of results) (next as unknown as Record<string, unknown>)[k] = rows;
        // a deleted experiment (status «cancelled») takes its ratings with it everywhere
        const gone = new Set(next.brews.filter(b => b.status === 'cancelled').map(b => b.id));
        if (gone.size) next.tastings = next.tastings.filter(t => !gone.has(t.brew_session_id));
        if (uidRef.current === u) { try { localStorage.setItem(cacheKey(u), JSON.stringify(next)); } catch { /* quota */ } }
        return next;
      });
      if (!keys) {
        const { data: s } = await supabase.from('user_settings').select('prefs').eq('user_id', u).maybeSingle();
        if (s?.prefs) setPrefs({ ...DEFAULT_PREFS, ...(s.prefs as Prefs) });
        setPrefsLoaded(true);
      }
      setFromCache(false); if (!keys) setLoadFailed(false);
    } catch {
      // keep what we have; banner shows offline/cached state
      if (!keys) setLoadFailed(true);
    } finally { setLoading(false); if (!keys && uidRef.current === u) setLoaded(true); }
  }, [loadHousehold]);

  // initial load (+ cached read while loading / offline)
  useEffect(() => {
    setLoaded(false);
    if (!uid) return;
    try {
      const c = localStorage.getItem(cacheKey(uid));
      if (c) { setData({ ...EMPTY, ...JSON.parse(c) }); setFromCache(true); }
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

  // iOS suspends sockets: refetch on resume / reconnect
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') reload(); };
    const on = () => { setOnline(true); reload(); };
    const off = () => setOnline(false);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [reload]);

  const savePrefs = useCallback(async (p: Partial<Prefs>) => {
    const u = uidRef.current; if (!u) return;
    const next = { ...prefs, ...p };
    const { error } = await supabase.from('user_settings').update({ prefs: next }).eq('user_id', u);
    if (error) throw error;
    setPrefs(next);
  }, [prefs]);

  const signOut = useCallback(async () => {
    uidRef.current = null; // stop any in-flight reload from writing the cache back
    await supabase.removeAllChannels();
    await supabase.auth.signOut().catch(() => {});
    clearAllCaches(); void clearPhotoCache();
    setData(EMPTY); setPrefs(DEFAULT_PREFS);
  }, []);

  // keep every coffee photo on the device, fetched once in the background
  const photoKey = data.coffees.flatMap(c => c.archived_at ? [] : c.photo_paths ?? []).join('|');
  useEffect(() => {
    if (!uid || !photoKey) return;
    const t = setTimeout(() => { void syncPhotoCache(photoKey.split('|')); }, 0);   // at once: photos on the device show before the pages need them
    return () => clearTimeout(t);
  }, [uid, photoKey]);

  const value = useMemo<Store>(() => {
    const profileOf = (id: string | null | undefined) => data.profiles.find(p => p.id === id);
    const me = uid ? profileOf(uid) ?? null : null;
    const partnerId = data.members.find(m => m.user_id !== uid)?.user_id;
    return {
      ...data, session, ready, loaded, loading, online, fromCache, loadFailed, me, prefs, prefsLoaded, uid, reload, savePrefs, profileOf,
      partner: profileOf(partnerId), isOwner: data.members.some(m => m.user_id === uid && m.role === 'owner'), signOut,
    };
  }, [data, session, ready, loaded, loading, online, fromCache, loadFailed, prefs, prefsLoaded, uid, reload, savePrefs, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
