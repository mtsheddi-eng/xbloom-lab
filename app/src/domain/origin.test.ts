import { describe, expect, it } from 'vitest';
import { originOf } from './origin';

describe('origin from saved data', () => {
  it('reads Arabic and English spellings', () => {
    expect(originOf({ country: 'إثيوبيا' })).toEqual({ code: 'et', ar: 'إثيوبيا' });
    expect(originOf({ country: 'اثيوبيا' })?.code).toBe('et');
    expect(originOf({ country: 'ETHIOPIA' })?.ar).toBe('إثيوبيا');
    expect(originOf({ country: 'Costa Rica' })).toEqual({ code: 'cr', ar: 'كوستاريكا' });
    expect(originOf({ country: 'كولومبيا - هويلا' })?.code).toBe('co');
    expect(originOf({ country: 'Colombia, Huila' })?.code).toBe('co');
    expect(originOf({ country: 'Brazil' })?.ar).toBe('البرازيل');
    expect(originOf({ country: 'البرازيل' })?.code).toBe('br');
  });
  it('falls back to name / region when the country is empty', () => {
    expect(originOf({ name: 'كولومبيا هويلا' })?.code).toBe('co');
    expect(originOf({ name: 'شلشلي', region: 'Guji' })?.code).toBe('et');
    expect(originOf({ name: 'Yirgacheffe Konga' })?.code).toBe('et');
  });
  it('the household\'s saved coffees', () => {
    expect(['البرازيل', 'إثيوبيا', 'كولومبيا', 'بيرو'].map(c => originOf({ country: c })?.code)).toEqual(['br', 'et', 'co', 'pe']);
  });
  it('does not guess', () => {
    expect(originOf({ name: 'شلشلي (Chelchele)' })).toBeNull();
    expect(originOf({ country: 'غير معروف' })).toBeNull();
    expect(originOf({})).toBeNull();
  });
});
