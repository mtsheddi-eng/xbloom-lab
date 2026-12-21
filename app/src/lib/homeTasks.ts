// What «ينتظرك» on the home screen holds, and whether the app should open there (something waits) or straight on «حضّر».
import type { Data } from './store';
import { hiddenRatings } from './rateHide';

const REMIND_MIN = 18;          // the rating reminder shows 18 minutes after the brew (time to taste it)
const RATE_FOR_H = 24;          // and goes away by itself after a day: a rating from yesterday is not a fair one

/** my brews waiting for a rating: 18 min to 24 h old, not rated by anyone (either of us may drink and rate a cup), not dismissed with ✕ */
export function toRate(d: Data, uid: string) {
  const now = Date.now(), hidden = hiddenRatings();
  return d.brews.filter(b => b.status === 'brewed' && b.created_by === uid
    && now - new Date(b.created_at).getTime() >= REMIND_MIN * 60000
    && now - new Date(b.confirmed_at ?? b.created_at).getTime() < RATE_FOR_H * 3600000
    && !d.tastings.some(t => t.brew_session_id === b.id) && !hidden.includes(b.id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** my own brews not confirmed yet (confirmed by themselves 15 min after the start; shown until then) */
export function pendingMine(d: Data, uid: string) {
  return d.brews.filter(b => b.status === 'pending' && b.created_by === uid && Date.now() - new Date(b.created_at).getTime() < 3 * 86400000);
}

export const somethingWaits = (d: Data, uid: string) => toRate(d, uid).length > 0 || pendingMine(d, uid).length > 0;
