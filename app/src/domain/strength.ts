/** The ratio in words: how strong a cup reads to someone who has never heard of 1:16. */
export function strengthOf(ratio: number): { word: 'قوة عالية' | 'قوة متوسطة' | 'قوة خفيفة'; ratio: number } {
  const r = Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 10) / 10 : 0;
  return { word: r < 15 ? 'قوة عالية' : r <= 17 ? 'قوة متوسطة' : 'قوة خفيفة', ratio: r };
}
