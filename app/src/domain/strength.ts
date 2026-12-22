/** The ratio in words: how strong a cup reads to someone who has never heard of 1:16. */
export function strengthOf(ratio: number): { word: 'قوة عالية' | 'قوة متوازنة' | 'قوة خفيفة'; ratio: number } {
  const r = Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 10) / 10 : 0;
  return { word: r < 15 ? 'قوة عالية' : r <= 17 ? 'قوة متوازنة' : 'قوة خفيفة', ratio: r };
}
