// What «ينتظرك» on the home screen holds, and whether the app should open there (something waits) or straight on «حضّر».
import type { Data } from './store';
import type { Brew } from './supabase';
import { hiddenRatings } from './rateHide';

const REMIND_MIN = { hot: 18, iced: 8 };   // the rating reminder shows this long after the brew (time to taste it; an iced cup is drunk at once)
const RATE_FOR_H = 48;                     // and goes away by itself after two days
const remindMin = (b: Brew) => (b.equipment_snapshot as { brewed?: { mode?: string } } | null)?.brewed?.mode === 'iced' ? REMIND_MIN.iced : REMIND_MIN.hot;

/** cups waiting for my rating: the ones I made, and the ones we drank together. A cup that was not shared may have been drunk by the other one: their rating closes it.
 *  A shared cup waits for each of us alone. Not dismissed with ✕ */
export function toRate(d: Data, uid: string) {
  const now = Date.now(), hidden = hiddenRatings();
  return d.brews.filter(b => b.status === 'brewed' && (b.created_by === uid || !!b.shared_with?.includes(uid))
    && now - new Date(b.created_at).getTime() >= remindMin(b) * 60000
    && now - new Date(b.confirmed_at ?? b.created_at).getTime() < RATE_FOR_H * 3600000
    && !d.tastings.some(t => t.brew_session_id === b.id && (t.user_id === uid || !b.shared_with?.length)) && !hidden.includes(b.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** my own brews not confirmed yet (confirmed by themselves 15 min after the start; shown until then) */
export function pendingMine(d: Data, uid: string) {
  return d.brews.filter(b => b.status === 'pending' && b.created_by === uid && Date.now() - new Date(b.created_at).getTime() < 3 * 86400000);
}

export const somethingWaits = (d: Data, uid: string) => toRate(d, uid).length > 0 || pendingMine(d, uid).length > 0;
