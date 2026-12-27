import { describe, expect, it, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { appUrl, peopleLine, pickGroup } from './group';
import { readyFor, type ReadyCoffee } from './ready';

describe('groups', () => {
  const all = [{ id: 'g' }, { id: 'h' }], mine = [{ household_id: 'h', joined_at: '2026-12-05' }, { household_id: 'g', joined_at: '2026-12-27' }];
  it('the first one joined is first, and shown when nothing (or a group I left) is remembered', () => {
    expect(pickGroup(all, mine, null)).toEqual({ list: [{ id: 'h' }, { id: 'g' }], active: { id: 'h' } });
    expect(pickGroup(all, mine, 'g').active).toEqual({ id: 'g' }); expect(pickGroup(all, mine, 'gone').active).toEqual({ id: 'h' }); expect(pickGroup([], [], 'g').active).toBeNull();
  });
  it('who is in it', () => { expect(peopleLine([])).toBe('أنت لحالك'); expect(peopleLine(['ريم'])).toBe('أنت وريم'); expect(peopleLine(['ريم', 'فهد'])).toBe('أنت وريم وفهد'); expect(peopleLine(['ريم', 'فهد', 'سعد', 'علي'])).toBe('أنت وريم و3 غيركم'); });
  it('a typed name finds the ready bag, but not another roaster’s', () => {
    const list = [{ id: '1', name: 'قوجي (Guji)', roaster: 'Twelve Cups', country: null }] as ReadyCoffee[];
    expect(readyFor('قوج', '', list)?.id).toBe('1'); expect(readyFor('guj', '', list)?.id).toBe('1'); expect(readyFor('قو', '', list)).toBeNull();
    expect(readyFor('قوجي', 'Twelve Cups', list)?.id).toBe('1'); expect(readyFor('قوجي', 'محمصة ثانية', list)).toBeNull();
  });
});
it('the address given to others is always a web address, also from inside Portal', () => {
  expect(appUrl('ourbrowser-app://app-acd9')).toBe('https://mtsheddi-eng.github.io/xbloom-lab/'); expect(appUrl('https://x.y')).toBe('https://x.y/');
});
