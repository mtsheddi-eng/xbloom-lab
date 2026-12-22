// Pure helpers for the bagphoto function (no Deno APIs, so the app's tests cover them).

/** Only public https pages: no ports, no credentials, no IP literals, no local names. */
export function safeUrl(raw: string, base?: string): URL | null {
  let u: URL;
  try { u = base ? new URL(raw, base) : new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.port || u.username || u.password) return null;
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || h.startsWith("[") || /^[\d.]+$/.test(h) || /(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(h)) return null;
  return u;
}

export function privateIp(ip: string): boolean {
  const s = ip.toLowerCase();
  if (s.includes(":")) { const m = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/); return m ? privateIp(m[1]) : !/^[23]/.test(s); }   // only global unicast 2000::/3 is public
  const p = s.split(".").map(Number);
  if (p.length !== 4 || p.some(n => !(n >= 0 && n <= 255))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19));
}

/** Store CDNs wrap the original file in a resizer: take the original (full quality, no padding). */
export function original(url: string): string {
  const zid = url.match(/^https:\/\/img\.zid\.store\/img\/[^/]*\/(https:\/\/.+)$/); if (zid) return zid[1];
  const cf = url.match(/^(https:\/\/[^/]+)\/cdn-cgi\/image\/[^/]+\/(.+)$/); if (cf) return /^https:\/\//.test(cf[2]) ? cf[2] : `${cf[1]}/${cf[2]}`;
  if (/^https:\/\/([^/]+\.shopify\.com|[^/]+\/cdn\/shop)\//.test(url)) return url.replace(/([?&])(width|height|crop)=[^&]*/g, "$1").replace(/[?&]+$/, "").replace(/_(\d+x\d*|\d*x\d+)(?=\.\w+(\?|$))/, "");
  return url;
}

const unesc = (s: string) => s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&quot;/g, '"').replace(/\\\//g, "/").trim();
const attr = (tag: string, name: string) => { const m = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i")); return m ? unesc(m[2] ?? m[3] ?? "") : ""; };
const JUNK = /logo|icon|favicon|sprite|payment|placeholder|loading|avatar|badge|visa|mada|tamara|tabby|\.svg(\?|$)|\.gif(\?|$)/i;

/** Product photos of a store page, best first: structured data, then share images, then the page's own pictures. */
export function pageImages(html: string, pageUrl: string, max = 8): string[] {
  const found: string[] = [];
  const add = (v: unknown) => {
    if (typeof v !== "string" || !v.trim() || /^data:/i.test(v.trim())) return;
    const u = safeUrl(unesc(v), pageUrl); if (!u) return;
    const o = original(u.href); if (JUNK.test(o) || !safeUrl(o)) return;
    if (!found.includes(o)) found.push(o);
  };
  const image = (v: unknown): void => { if (Array.isArray(v)) v.forEach(image); else if (v && typeof v === "object") { const o = v as Record<string, unknown>; add(o.contentUrl ?? o.url); } else add(v); };
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (!n || typeof n !== "object") return;
    const o = n as Record<string, unknown>;
    if (/product/i.test(String(o["@type"] ?? ""))) image(o.image);
    if (o["@graph"]) walk(o["@graph"]);
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1].trim())); } catch { /* broken block */ } }
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) if (/^(og:image(:secure_url|:url)?|twitter:image(:src)?)$/i.test(attr(m[0], "property") || attr(m[0], "name"))) add(attr(m[0], "content"));
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) { if (JUNK.test(attr(m[0], "alt") + " " + attr(m[0], "class"))) continue; add(attr(m[0], "data-src") || attr(m[0], "src")); }
  return found.slice(0, max);
}

/** The shop's page address without ad / tracking tails. */
export function cleanPage(url: string): string {
  const u = new URL(url); for (const k of [...u.searchParams.keys()]) if (/^(utm_|gad|gcl|gbraid|wbraid|fbclid|srsltid|ttclid|sca|ref$)/i.test(k)) u.searchParams.delete(k);
  u.hash = ""; return u.href;
}
