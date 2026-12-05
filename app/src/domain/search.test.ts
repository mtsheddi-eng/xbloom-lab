import { describe, expect, it } from 'vitest';
import { coffeeHaystack, haystack, matches } from './search';

const ethiopia = coffeeHaystack({ name: 'شلشلي (Chelchele)', roaster: 'ضحى', country: 'إثيوبيا', region: 'يرقاشيفي (Yirgacheffe)', process: 'مغسولة', flavor_notes: ['ياسمين', 'خوخ'] });
const brazil = coffeeHaystack({ name: 'موجيانا (Mogiana)', roaster: 'Twelve Cups', country: 'البرازيل', region: 'ساو باولو' });
const costa = coffeeHaystack({ name: 'Tarrazú Honey', roaster: 'Long Roaster', country: 'Costa Rica' });

describe('forgiving search', () => {
  it('hamza and alef forms are the same', () => {
    for (const q of ['إثيوبيا', 'اثيوبيا', 'أثيوبيا', 'آثيوبيا']) expect(matches(q, ethiopia)).toBe(true);
  });
  it('ة/ه, ى/ي, diacritics, tatweel', () => {
    expect(matches('مغسوله', ethiopia)).toBe(true);
    expect(matches('شَلشَلي', ethiopia)).toBe(true);
    expect(matches('شلـشلي', ethiopia)).toBe(true);
    expect(matches('ضحي', ethiopia)).toBe(true);
  });
  it('optional «ال»', () => {
    expect(matches('برازيل', brazil)).toBe(true);
    expect(matches('البرازيل', brazil)).toBe(true);
    expect(matches('الياسمين', ethiopia)).toBe(true);
  });
  it('Arabic ↔ English countries', () => {
    expect(matches('ethiopia', ethiopia)).toBe(true);
    expect(matches('brazil', brazil)).toBe(true);
    expect(matches('كوستاريكا', costa)).toBe(true);
    expect(matches('ethiopia', brazil)).toBe(false);
  });
  it('case, accents, partial words, word order', () => {
    expect(matches('TARRAZU', costa)).toBe(true);
    expect(matches('tarr', costa)).toBe(true);
    expect(matches('cups twelve', brazil)).toBe(true);
    expect(matches('شلش', ethiopia)).toBe(true);
  });
  it('one typo in longer words', () => {
    expect(matches('اثيوببا', ethiopia)).toBe(true);
    expect(matches('chelchel', ethiopia)).toBe(true);
    expect(matches('موجيانه', brazil)).toBe(true);
  });
  it('every word must match; no false hits', () => {
    expect(matches('شلشلي برازيل', ethiopia)).toBe(false);
    expect(matches('كينيا', ethiopia)).toBe(false);
    expect(matches('xyz', haystack(['قهوة']))).toBe(false);
    expect(matches('', ethiopia)).toBe(true);
  });
  it('digits in either script', () => {
    expect(matches('١٨', haystack(['وصفة 18 غ']))).toBe(true);
  });
});
