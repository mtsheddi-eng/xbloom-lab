// Flag + Arabic country name for a coffee, detected from its saved data.
// Flags: flag-icons (MIT), only the coffee-origin countries are bundled.

const FLAGS = import.meta.glob('../assets/flags/*.{svg,webp}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const flagUrl = (code: string) => FLAGS[`../assets/flags/${code}.svg`] ?? FLAGS[`../assets/flags/${code}.webp`];


export function Flag({ code, size = 20 }: { code: string; size?: number }) {
  const url = flagUrl(code);
  if (!url) return null;
  return <img className="flag" src={url} alt="" width={size} height={Math.round(size * 0.75)} decoding="sync" />;
}
