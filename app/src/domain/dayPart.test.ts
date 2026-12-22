import { describe, expect, it } from 'vitest';
import { greetingAt, sunTimes } from './dayPart';

const riyadh = (iso: string) => new Date(`${iso}+03:00`);

describe('الترحيب بحسب الشمس (الدلم)', () => {
  it('Fajr and sunset fall where they should in winter and summer', () => {
    const w = sunTimes(2026, 12, 21), s = sunTimes(2026, 6, 21);
    expect(w.fajr).toBeGreaterThan(5.0); expect(w.fajr).toBeLessThan(5.6);
    expect(w.sunset).toBeGreaterThan(17.1); expect(w.sunset).toBeLessThan(17.6);
    expect(s.fajr).toBeGreaterThan(3.4); expect(s.fajr).toBeLessThan(4.1);
    expect(s.sunset).toBeGreaterThan(18.5); expect(s.sunset).toBeLessThan(19.2);
  });
  it('after midnight: good morning with the moon', () => {
    expect(greetingAt(riyadh('2026-12-21T00:30:00'))).toEqual({ word: 'صباح الخير', sun: false });
    expect(greetingAt(riyadh('2026-12-21T04:30:00'))).toEqual({ word: 'صباح الخير', sun: false });
  });
  it('after Fajr until noon: good morning with the sun', () => {
    expect(greetingAt(riyadh('2026-12-21T06:00:00'))).toEqual({ word: 'صباح الخير', sun: true });
    expect(greetingAt(riyadh('2026-12-21T11:59:00'))).toEqual({ word: 'صباح الخير', sun: true });
  });
  it('noon until sunset: good evening with the sun', () => {
    expect(greetingAt(riyadh('2026-12-21T12:00:00'))).toEqual({ word: 'مساء الخير', sun: true });
    expect(greetingAt(riyadh('2026-12-21T16:30:00'))).toEqual({ word: 'مساء الخير', sun: true });
  });
  it('after sunset until midnight: good evening with the moon', () => {
    expect(greetingAt(riyadh('2026-12-21T18:00:00'))).toEqual({ word: 'مساء الخير', sun: false });
    expect(greetingAt(riyadh('2026-12-21T23:50:00'))).toEqual({ word: 'مساء الخير', sun: false });
  });
  it('sunset moves with the season', () => {
    expect(greetingAt(riyadh('2026-06-21T18:00:00')).sun).toBe(true);
    expect(greetingAt(riyadh('2026-12-21T18:00:00')).sun).toBe(false);
  });
});

import { CITIES, cityOf } from './cities';
describe('other cities', () => {
  it('the sun reaches the east first, each on its own clock', () => {
    const at = (k: string) => sunTimes(2026, 12, 22, cityOf(k));
    expect(at('dammam').sunset).toBeLessThan(at('riyadh').sunset); expect(at('riyadh').sunset).toBeLessThan(at('jeddah').sunset);
    expect(at('dubai').sunset).toBeGreaterThan(17.3); expect(at('dubai').sunset).toBeLessThan(17.8);
  });
  it('noon and midnight follow the city clock', () => { const t = new Date('2026-12-22T08:30:00Z'); expect(greetingAt(t, cityOf('riyadh')).word).toBe('صباح الخير'); expect(greetingAt(t, cityOf('dubai')).word).toBe('مساء الخير'); });
  it('unknown or unset stays on the first city; keys are unique', () => { expect(cityOf(undefined).key).toBe('dilam'); expect(cityOf('x').key).toBe('dilam'); expect(new Set(CITIES.map(c => c.key)).size).toBe(CITIES.length); });
});

import { strengthOf } from './strength';
it('ratio in words', () => { expect(strengthOf(288 / 18)).toEqual({ word: 'قوة متوازنة', ratio: 16 }); expect(strengthOf(14).word).toBe('قوة عالية'); expect(strengthOf(18).word).toBe('قوة خفيفة'); });
