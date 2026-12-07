// Rating reminders the person chose to hide (per device). Shared by the home list and the floating prompt.
const KEY = 'xbl-rate-dismissed';
export const hiddenRatings = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
export const hideRating = (id: string) => { try { localStorage.setItem(KEY, JSON.stringify([...hiddenRatings().filter(x => x !== id), id].slice(-60))); } catch { /* */ } };
