// Flag + Arabic country name for a coffee, detected from its saved data.
// Flags: flag-icons (MIT), only the coffee-origin countries are bundled.
import { originOf } from '../domain/origin';

const FLAGS = import.meta.glob('../assets/flags/*.{svg,webp}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const flagUrl = (code: string) => FLAGS[`../assets/flags/${code}.svg`] ?? FLAGS[`../assets/flags/${code}.webp`];

type C = { country?: string | null; region?: string | null; name?: string | null; farm?: string | null };

export function Flag({ code, size = 20 }: { code: string; size?: number }) {
  const url = flagUrl(code);
  if (!url) return null;
  return <img className="flag" src={url} alt="" width={size} height={Math.round(size * 0.75)} decoding="sync" />;
}

/** Bold origin line. Unknown origin → the raw country text if any, else a quiet placeholder (keeps card heights equal). */
export function OriginLine({ c, size = 20 }: { c: C; size?: number }) {
  const o = originOf(c);
  if (o) return <span className="origin"><Flag code={o.code} size={size} /><b className="ellipsis">{o.ar}</b></span>;
  if (c.country?.trim()) return <span className="origin"><b className="ellipsis">{c.country.trim()}</b></span>;
  return <span className="origin unknown"><span className="ellipsis">المنشأ غير محدد</span></span>;
}

/** The origin as a big flag with its Arabic name under it: the end column of a recipe card (same height as the card's own two rows). */
export function OriginBadge({ c }: { c: C }) {
  const o = originOf(c);
  const name = o?.ar ?? c.country?.trim();
  const url = o ? flagUrl(o.code) : undefined;
  if (!url && !name) return null;
  return <div className="origin-badge" aria-label={name ? `المنشأ: ${name}` : undefined}>
    {url ? <img src={url} alt="" decoding="sync" /> : <span className="ob-none" />}
    {name && <small className="ellipsis">{name}</small>}
  </div>;
}
