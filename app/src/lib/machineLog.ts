// The technical log: what we sent to the machine and what it answered, for every brew and rinse, plus errors of the app itself.
// Kept on the phone while it is being written (a closed app loses nothing), then sent; nobody reads it inside the app, it only answers «what happened?» later.
import type { SessionEvent } from '../machine/session';
import { supabase } from './supabase';

type Line = [ms: number, what: string, ...rest: (string | number | null)[]];
export interface LogRow { user_id?: string; household_id?: string | null; brew_id?: string | null; kind: 'brew' | 'rinse' | 'error'; outcome: string; app: string; at: string; data: { lines?: Line[]; [k: string]: unknown } }
interface Source { subscribe(fn: (e: SessionEvent) => void): () => void; water: number | null; coffee: number | null; trace: ((hex: string) => void) | null }
const DRAFT = 'xbl-mlog-now', QUEUE = 'xbl-mlog', MAX_LINES = 600, MAX_KEPT = 8;
const app = (() => { try { return document.querySelector<HTMLScriptElement>('script[type=module][src]')?.src.split('/').pop()?.slice(0, 60) ?? 'dev'; } catch { return 'dev'; } })();
const get = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T; } catch { return null; } };
const put = (k: string, v: unknown) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* a full phone: the log is the first thing to go */ } };

let row: LogRow | null = null, t0 = 0, off: (() => void) | null = null, src: Source | null = null, beat = 0, ending = 0, state: string | undefined;
let uid: string | null = null, house: string | null = null;
const line = (what: string, ...rest: (string | number | null)[]) => { const L = row?.data.lines; if (L && L.length < MAX_LINES) L.push([Date.now() - t0, what, ...rest]); };

export function logBegin(kind: 'brew' | 'rinse', s: Source, data: Record<string, unknown>) {
  if (row) logEnd('replaced');
  t0 = Date.now(); state = undefined; row = { kind, outcome: 'open', app, at: new Date().toISOString(), household_id: house, ...(uid ? { user_id: uid } : {}), data: { ...data, ua: navigator.userAgent.slice(0, 160), lines: [] } };
  src = s; s.trace = hex => line('>', hex);
  off = s.subscribe(e => {
    if (e.kind === 'state') { if (e.e.stateName === state) return; state = e.e.stateName; line('<', e.e.state ?? null, e.e.stateName ?? null); put(DRAFT, row); }
    else if (e.kind === 'ack') line('ack', e.e.type);
    else if (e.kind === 'disconnected') { line('link lost'); put(DRAFT, row); }
    else if (e.kind === 'complete' || e.kind === 'stopped') { line(e.kind, Math.round(e.run.maxWater), Math.round(e.run.maxCoffee * 10) / 10); later(e.kind, e.kind === 'complete' ? 2500 : 90000); }   // stopped: the person may still be asked how it ended
  });
  let w = -1, c = -1;
  beat = window.setInterval(() => { const a = s.water, b = s.coffee; if (a == null && b == null || a === w && b === c) return; w = a ?? w; c = b ?? c; line('g', a, b); }, 1000);
  put(DRAFT, row);
}
const later = (outcome: string, ms: number) => { clearTimeout(ending); ending = window.setTimeout(() => logEnd(outcome), ms); };
/** something the app decided or the person did */
export function logNote(what: string, detail: string | number | null = null) { if (row) { line(what, detail); put(DRAFT, row); } }
export const logBrewId = (id: string) => { if (row?.kind === 'brew') { row.brew_id = id; put(DRAFT, row); } };
export function logEnd(outcome: string) {
  if (!row) return; const r = row; row = null;
  clearInterval(beat); clearTimeout(ending); off?.(); off = null; if (src) src.trace = null; src = null;
  r.outcome = outcome.slice(0, 200); keep(r); put(DRAFT, null); void sendLogs();
}
function keep(r: LogRow) { put(QUEUE, [...(get<LogRow[]>(QUEUE) ?? []), r].slice(-MAX_KEPT)); }

let sending = false;
/** sends what waits for this account; what the server refuses is dropped (a log is never worth a second worry) */
export async function sendLogs() {
  if (sending || !uid || !navigator.onLine) return; sending = true;
  try {
    for (const r of get<LogRow[]>(QUEUE) ?? []) {
      if (r.user_id && r.user_id !== uid) continue;
      const { error, status } = await supabase.from('machine_logs').insert({ ...r, user_id: uid });
      if (error && (!status || status >= 500)) return;
      put(QUEUE, (get<LogRow[]>(QUEUE) ?? []).filter(x => x.at !== r.at || x.kind !== r.kind)); if (!get<LogRow[]>(QUEUE)?.length) put(QUEUE, null);
    }
  } catch { /* next time */ } finally { sending = false; }
}
/** who is using the app now, in which group */
export function logWho(u: string | null, h: string | null) { const fresh = u !== uid; uid = u; house = h; if (u && fresh) void sendLogs(); }

const QUIET = /failed to fetch|networkerror|load failed|network|resizeobserver|aborterror|timeout|انتهت المهلة|cancell?ed/i, said = new Set<string>();
export function logError(where: string, e: unknown) {
  const x = e as { message?: string; stack?: string; code?: string } | null, m = String(x?.message ?? e ?? '').slice(0, 190), k = where + m;
  if (!m || QUIET.test(m) || said.has(k) || said.size >= 10) return; said.add(k);
  keep({ kind: 'error', outcome: m, app, at: new Date().toISOString(), household_id: house, ...(uid ? { user_id: uid } : {}), data: { where, page: location.hash.replace(/^#\/?/, '').split(/[/?]/)[0], ...(x?.code ? { code: x.code } : {}), stack: String(x?.stack ?? '').slice(0, 1500) } });
  void sendLogs();
}
export function installLog() {
  const left = get<LogRow>(DRAFT); if (left) { keep({ ...left, outcome: 'app closed' }); put(DRAFT, null); }   // the app was closed in the middle: what was seen until then
  window.addEventListener('error', e => logError('window', e.error ?? e.message));
  window.addEventListener('unhandledrejection', e => logError('promise', e.reason));
  window.addEventListener('xbl-err', e => logError('shown', (e as CustomEvent).detail));
  window.addEventListener('online', () => void sendLogs());
}
