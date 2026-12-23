import { describe, expect, it } from 'vitest';
import { changeWord, earnedName, nextWords, occasionsOf, oneTweak, ownTitle, spotAt, spotOf, starsOf, verdictOf, wordsAt } from './taste';
import { applyTweak } from './refEngine';
import type { RecipeParams } from './recipe';
const P: RecipeParams = { schemaVersion: 1, mode: 'hot', device: 'xbloom_studio', dripper: 'omni_dripper_2', doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 58, grindRpm: 80,
  pours: [54, 81, 81, 72].map(v => ({ volumeMl: v, temperatureC: 91, flowMlS: 3, pattern: 'spiral' as const, pauseAfterS: 10 })) };
describe('five stars', () => {
  it('keeps the engine verdict in step', () => { expect([1, 2, 3, 4, 5].map(verdictOf)).toEqual(['needs_work', 'needs_work', 'ok', 'great', 'great']); });
  it('reads a three-star rating', () => { expect(starsOf({ stars: null, verdict: 'great' })).toBe(5); expect(starsOf({ stars: 4, verdict: 'great' })).toBe(4); });
});
describe('compass', () => {
  it('every place comes back to itself', () => { for (const x of [-1, 0, 1] as const) for (const y of [-1, 0, 1] as const) expect(spotOf(wordsAt({ x, y }))).toEqual({ x, y }); });
  it('taps snap to the nearest direction', () => { expect(spotAt(.1, .1)).toEqual({ x: 0, y: 0 }); expect(spotAt(.8, .1)).toEqual({ x: 1, y: 0 }); expect(spotAt(-.6, -.6)).toEqual({ x: -1, y: -1 }); expect(spotAt(0, .9)).toEqual({ x: 0, y: 1 }); });
  it('older words land on their side', () => { expect(spotOf(['تجفّف الفم'])).toEqual({ x: 1, y: 0 }); expect(spotOf(['نكهات ضعيفة'])).toEqual({ x: 0, y: -1 }); expect(spotOf([])).toBeNull(); });
  it('the sentence says what the engine really does', () => {
    for (const x of [-1, 0, 1] as const) for (const y of [-1, 0, 1] as const) {
      const w = wordsAt({ x, y }), s = nextWords(w), t = oneTweak(w);
      if (!t) { expect(s).toBeNull(); continue; }
      const q = applyTweak(P, t);
      expect([q.grindSize !== P.grindSize, q.pours[0].temperatureC !== 91, q.brewWaterMl !== 288].filter(Boolean)).toHaveLength(1);   // one change at a time
      expect(!!s?.includes('أنعم')).toBe(q.grindSize < P.grindSize); expect(!!s?.includes('أخشن')).toBe(q.grindSize > P.grindSize);
      expect(!!s?.includes('حرارة أعلى')).toBe(q.pours[0].temperatureC > 91); expect(!!s?.includes('حرارة أقل')).toBe(q.pours[0].temperatureC < 91);
      expect(!!s?.includes('ماء أقل')).toBe(q.brewWaterMl < 288); expect(!!s?.includes('ماء أكثر')).toBe(q.brewWaterMl > 288);
    }
  });
});
describe('names', () => {
  it('come from what was liked', () => { expect(earnedName(['حلوة'], 5, P, [])).toBe('الحلوة'); expect(earnedName([], 5, P, [])).toBe('الرهيبة'); });
  it('a second one of the same coffee gets another liked word, then the difference', () => {
    expect(earnedName(['حلوة', 'واضحة'], 5, P, [{ title: 'الحلوة' }])).toBe('الواضحة');
    expect(earnedName(['حلوة'], 5, P, [{ title: 'الحلوة', params: { ...P, grindSize: 62 } }])).toBe('الحلوة الأنعم');
    expect(earnedName(['حلوة'], 5, P, [{ title: 'الحلوة', params: P }])).toBe('الحلوة 2');
  });
  it('drops the coffee from the front of a title', () => { expect(ownTitle('كيت كات — مبتكرة', 'كيت كات (KitKat)')).toBe('مبتكرة'); expect(ownTitle('برازيلي حليو', 'موجيانا')).toBe('برازيلي حليو'); });
  it('older occasion tags still count', () => { expect(occasionsOf(['صباحية', 'x'])).toEqual(['الصباح']); });
  it('says what changed', () => { expect(changeWord({ ...P, grindSize: 60 }, P)).toBe('أخشن'); expect(changeWord(P, P)).toBe('نفسها'); });
});
