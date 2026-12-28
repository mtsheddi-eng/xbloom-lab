// One filter rinse at a time, kept outside any page: it starts only from the person's tap («start»), never because a page appeared or the link came back.
// Pages only show it. A dropped link, a reconnect or another page changes nothing here: the machine's own states move it on.
import { useEffect, useSyncExternalStore } from 'react';
import { ABORTED } from './session';
import { getSession, machine } from './store';
import { rinseRecipe, sanitizeRinse, type RinseCfg } from './rinse';
import { sendBlock } from './status';
import { logBegin, logEnd, logNote } from '../lib/machineLog';

/** wait: the start was sent and the machine has not poured yet */
export type RinsePhase = 'none' | 'sending' | 'wait' | 'running' | 'done' | 'stopped' | 'fail';
export interface RinseJob { phase: RinsePhase; msg: string | null; cfg: RinseCfg }
const WAIT_MS = 15000;
const NONE: RinseJob = { phase: 'none', msg: null, cfg: sanitizeRinse() };
let job: RinseJob = NONE, ctl: AbortController | null = null, off: (() => void) | null = null, timer = 0, watchers = 0;
const subs = new Set<() => void>();
const set = (p: Partial<RinseJob>) => { job = { ...job, ...p }; subs.forEach(f => f()); };
const end = (phase: RinsePhase, msg: string | null = null) => { logEnd(msg ? `${phase}: ${msg}` : phase); clearTimeout(timer as unknown as ReturnType<typeof setTimeout>); machine.setBusyBrew(false); set({ phase, msg }); if (!watchers && phase !== 'fail') clearRinse(); };
const noWater = 'خلص الماء. عبّ الخزان وجرّب مرة ثانية.';

function follow() {
  off?.();
  const s = getSession();
  off = s.subscribe(ev => {
    if (s.run?.kind !== 'rinse') return;
    if (ev.kind === 'state' && s.run.brewingT != null && !s.run.done && (job.phase === 'wait' || job.phase === 'fail' || job.phase === 'sending')) { clearTimeout(timer as unknown as ReturnType<typeof setTimeout>); machine.setBusyBrew(true); set({ phase: 'running', msg: null }); }
    if (ev.kind === 'state' && job.phase === 'running' && !s.run.done) set({ msg: ev.e.stateName === 'no_water' ? 'خلص الماء. عبّ الخزان والجهاز يكمل.' : ev.e.stateName === 'armed' ? 'الجهاز موقّف مؤقت. اضغط المثلث على الجهاز عشان يكمل.' : null });
    if (ev.kind === 'state' && ev.e.stateName === 'idle' && job.phase === 'wait' && ctl?.signal.aborted && s.run.brewingT == null) { end('stopped', 'انلغى قبل ما ينزل الماء.'); return; }
    if (ev.kind === 'complete') { end('done'); try { navigator.vibrate?.(150); } catch { /* not supported */ } }
    if (ev.kind === 'stopped') end('stopped');
  });
}

export async function startRinse(cfg: RinseCfg) {
  if (job.phase === 'sending' || job.phase === 'wait' || job.phase === 'running') return;
  const my = ctl = new AbortController(), s = getSession(), c = sanitizeRinse(cfg);
  machine.setBusyBrew(true); set({ phase: 'sending', msg: null, cfg: c }); logBegin('rinse', s, { rinse: c, state: s.lastState });
  try {
    const why = sendBlock(await s.knownState());
    if (my.signal.aborted) throw new Error(ABORTED);
    if (why) { end('fail', why); return; }
    const res = await s.loadRecipe(rinseRecipe(c), { kind: 'rinse', signal: my.signal });
    logNote('load', res.armed ? 'armed' : res.reason ?? 'no');
    // right after a cup the machine (0x41 / 0x24) takes the recipe without answering «armed»: start anyway, exactly as a brew does
    if (!res.armed && res.reason === 'loaded_unconfirmed') s.forceArm('rinse');
    else if (!res.armed) { end('fail', res.reason === 'no_water' ? noWater : 'الجهاز ما استقبل الترطيب، وما اشتغل شي. ارفع الكوب ورجّعه وجرّب مرة ثانية.'); return; }
    follow();
    const r = await s.startBrew({ signal: my.signal });     // the tap that opened this job covers this one start
    logNote('start', r.started ? 'started' : r.reason ?? 'no');
    if ((job.phase as RinsePhase) !== 'sending') return;     // it is already pouring (or over)
    if (r.started || r.reason === 'unconfirmed') {
      set({ phase: 'wait', msg: null });
      timer = setTimeout(() => { if (job.phase === 'wait') end('fail', 'الجهاز ما بدأ. ارفع الكوب ورجّعه وجرّب مرة ثانية، أو تخطّ الترطيب.'); }, r.started ? WAIT_MS * 2 : WAIT_MS) as unknown as number;
    } else end('fail', r.reason === 'no_water' ? noWater : r.reason === 'no_beans' ? 'الجهاز يطلب بن مع إن الترطيب بدون طحن. ما اشتغل شي.' : 'ما بدأ الترطيب، وما اشتغل شي.');
  } catch (e) {
    if ((e as Error).message === ABORTED) { await undo(); if (ctl === my) clearRinse(); return; }
    end('fail', 'انقطع الاتصال بالجهاز. قرّب الجوال وجرّب مرة ثانية.');
  }
}
/** the recipe may already sit in the machine: take it back so nobody starts it by mistake */
async function undo() { logEnd('cancelled'); try { await getSession().cancelBrew(); } catch { /* the link is gone, and with it the job */ } machine.setBusyBrew(false); }

/** «إلغاء» while it is being prepared, «إيقاف» while the water runs. Always leaves a way out. */
export async function stopRinse() {
  logNote('person: stop');
  if (job.phase === 'sending') { ctl?.abort(); set({ msg: 'نلغيه…' }); return; }
  if (job.phase !== 'wait' && job.phase !== 'running') return;
  ctl?.abort();
  try { if (await getSession().cancelBrew()) { set({ msg: 'نوقفه…' }); clearTimeout(timer as unknown as ReturnType<typeof setTimeout>); timer = setTimeout(() => { if (job.phase === 'wait' || job.phase === 'running') end('stopped'); }, 6000) as unknown as number; } else end('stopped'); }
  catch { end('stopped', 'ما وصل أمر الإيقاف. وقّفه من الجهاز نفسه.'); }
}
export function clearRinse() { clearTimeout(timer as unknown as ReturnType<typeof setTimeout>); off?.(); off = null; ctl = null; job = NONE; subs.forEach(f => f()); }

/** the job as a page sees it. Leaving the page while it is still being prepared cancels it; a finished one is not carried to the next page. */
export function useRinse(): RinseJob {
  useEffect(() => { watchers++; return () => { watchers--; if (watchers) return; if (job.phase === 'sending') ctl?.abort(); else if (job.phase === 'done' || job.phase === 'stopped' || job.phase === 'fail') clearRinse(); }; }, []);
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => job, () => job);
}
