// Official bag photo from a product link — Supabase Edge Function (Deno). The browser cannot read another site's page or picture (CORS), so this does.
//  { action: "find", url }  → { images: [url…] }  the product photos on that page (or the link itself when it is a picture)
//  { action: "get",  url }  → the picture's bytes
// Signed-in household members only. Nothing is stored here: the app trims the photo, shows it, and uploads it only after «اعتمد».
import { createClient } from "npm:@supabase/supabase-js@2";
import { cleanPage, original, pageImages, privateIp, safeUrl } from "./extract.ts";

const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
class Fail extends Error { constructor(public code: string, public status = 400) { super(code); } }
const cors = (o: string | null, rh?: string | null) => ({ "Access-Control-Allow-Origin": o && o !== "null" ? o : "*",
  "Access-Control-Allow-Headers": rh && /^[\w\-, ]{1,600}$/.test(rh) ? rh : "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Max-Age": "600", "Vary": "Origin, Access-Control-Request-Headers" });

async function member(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Fail("not_authenticated", 401);
  const { data, error } = await svc.auth.getUser(token);
  if (error || !data.user) throw new Fail("not_authenticated", 401);
  const { data: m } = await svc.from("household_members").select("household_id").eq("user_id", data.user.id).limit(1).maybeSingle();
  if (!m) throw new Fail("no_household", 403);
}

async function publicHost(u: URL) {
  const ips = (await Promise.all((["A", "AAAA"] as const).map(t => Deno.resolveDns(u.hostname, t).catch(() => [] as string[])))).flat();
  if (!ips.length) throw new Fail("not_found", 404);
  if (ips.some(privateIp)) throw new Fail("bad_url");
}

/** GET with every redirect checked again, a time limit and a size limit. */
async function grab(raw: string, limit: number): Promise<{ bytes: Uint8Array; type: string; url: string }> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    let u = safeUrl(raw);
    for (let hop = 0; hop < 5; hop++) {
      if (!u) throw new Fail("bad_url");
      await publicHost(u);
      const r = await fetch(u, { redirect: "manual", signal: ctl.signal, headers: { "user-agent": "xBloomLab/1.0 (home coffee app)", accept: "text/html,image/webp,image/png,image/jpeg;q=0.9,*/*;q=0.5", "accept-language": "ar,en" } });
      if (r.status >= 300 && r.status < 400) { const to = r.headers.get("location"); await r.body?.cancel(); u = to ? safeUrl(to, u.href) : null; continue; }
      if (!r.ok || !r.body) { await r.body?.cancel(); throw new Fail(r.status === 404 ? "not_found" : "site_refused", 502); }
      const parts: Uint8Array[] = []; let n = 0;
      for await (const c of r.body) { n += c.length; if (n > limit) throw new Fail("too_big", 413); parts.push(c); }
      const bytes = new Uint8Array(n); let at = 0; for (const p of parts) { bytes.set(p, at); at += p.length; }
      return { bytes, type: (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(), url: u.href };
    }
    throw new Fail("site_refused", 502);
  } catch (e) { if (e instanceof Fail) throw e; throw new Fail("site_unreachable", 502); } finally { clearTimeout(t); }
}
const PIC = /^image\/(jpeg|jpg|png|webp|avif)$/;

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"), req.headers.get("access-control-request-headers"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return new Response("method", { status: 405, headers: h });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...h, "Content-Type": "application/json" } });
  try {
    await member(req);
    const b = await req.json().catch(() => ({})) as Record<string, unknown>, url = String(b.url ?? "").trim().slice(0, 2000);
    if (b.action === "find") {
      const r = await grab(url, 8_000_000);
      if (PIC.test(r.type)) return json({ ok: true, images: [original(r.url)], page: cleanPage(r.url) });
      if (!/html/.test(r.type)) throw new Fail("no_photo", 404);
      const images = pageImages(new TextDecoder().decode(r.bytes), r.url);
      if (!images.length) throw new Fail("no_photo", 404);
      return json({ ok: true, images, page: cleanPage(r.url) });
    }
    if (b.action === "get") {
      const r = await grab(url, 12_000_000);
      if (!PIC.test(r.type)) throw new Fail("no_photo", 404);
      return new Response(r.bytes, { headers: { ...h, "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
    }
    throw new Fail("unknown_action");
  } catch (e) {
    const f = e instanceof Fail ? e : new Fail("server_error", 500);
    console.log(JSON.stringify({ event: "bagphoto.fail", code: f.code }));
    return json({ ok: false, code: f.code }, f.status);
  }
});
