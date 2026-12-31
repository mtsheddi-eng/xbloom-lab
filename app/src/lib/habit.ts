// What this hour usually is for me, from my own cups of the last three weeks: a hot cup, an iced one, or two in a row. It only suggests; nothing is chosen for me.
// It needs three different days around the same hour, and goes away by itself when I stop, change, or already had it today.
import type { Data } from './store';
import type { Brew } from './supabase';
import { brewFinal } from './brewFinal';

export type Mode = 'hot' | 'iced';
export type Habit = { kind: 'one'; mode: Mode; words: string } | { kind: 'two'; first: Mode };
const DAYS = 21, AROUND_H = 2.5, SITTING_MIN = 30, MIN_DAYS = 3;
const hour = (t: Date) => t.getHours() + t.getMinutes() / 60;
const apart = (a: number, b: number) => { const x = Math.abs(a - b); return Math.min(x, 24 - x); };
export const partWords = (h: number) => h >= 3 && h < 11 ? 'زي كل صباح' : h >= 11 && h < 15 ? 'زي كل ظهر' : h >= 15 && h < 18 ? 'زي كل عصر' : 'زي كل ليلة';

export function habit(d: Pick<Data, 'brews' | 'recipes' | 'versions'>, uid: string, now = new Date()): Habit | null {
  const from = now.getTime() - DAYS * 86400000, h = hour(now);
  const mine = d.brews.filter(b => b.created_by === uid && b.status === 'brewed' && +new Date(b.created_at) >= from && +new Date(b.created_at) <= now.getTime()).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const mode = (b: Brew): Mode => (brewFinal(d, b.id)?.params.mode ?? d.recipes.find(r => r.id === b.recipe_id)?.mode) === 'iced' ? 'iced' : 'hot';
  // sittings: cups made one after the other
  const sat: { at: Date; end: number; modes: Mode[] }[] = [];
  for (const b of mine) { const at = new Date(b.created_at), s = sat[sat.length - 1]; if (s && +at - s.end <= SITTING_MIN * 60000) { s.modes.push(mode(b)); s.end = +at; } else sat.push({ at, end: +at, modes: [mode(b)] }); }
  // by day, only around this hour. A night after twelve belongs to its own date: good enough for a hint
  const days = new Map<string, Mode[][]>();
  for (const s of sat) if (apart(hour(s.at), h) <= AROUND_H) { const k = s.at.toDateString(); days.set(k, [...(days.get(k) ?? []), s.modes]); }
  if (days.has(now.toDateString())) return null;   // already had it
  const list = [...days.values()], last = list.slice(-3), two = (x: Mode[][]) => x.find(m => m.includes('hot') && m.includes('iced')), only = (x: Mode[][], m: Mode) => x.flat().every(y => y === m);
  const pairs = list.map(two).filter((x): x is Mode[] => !!x);
  if (pairs.length >= MIN_DAYS && last.some(two)) return { kind: 'two', first: pairs.filter(m => m[0] === 'iced').length * 2 >= pairs.length ? 'iced' : 'hot' };
  for (const m of ['hot', 'iced'] as const) { const n = list.filter(x => only(x, m)).length; if (n >= MIN_DAYS && n >= list.length * .75 && last.filter(x => only(x, m)).length >= Math.min(2, last.length)) return { kind: 'one', mode: m, words: partWords(h) }; }
  return null;
}
