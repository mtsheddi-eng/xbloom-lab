// Rating-reminder push for xBloom Lab (Deno edge function).
// - subscribe / unsubscribe: the signed-in user's own device (Web Push subscription).
// - tick: called once a minute by pg_cron (header x-cron-key); sends «قيّم قهوتك» for brews whose queue time has come
//   and that the user has not rated yet. Dead subscriptions (404/410) are removed.
// Keys: generated here on first use and kept in public.push_config (service role only, RLS on, no client policies) — they never
// pass through any client or AI. The cron key is created by the migration. Nothing secret is logged.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const ALLOWED = ["https://mtsheddi-eng.github.io", "https://xbloom-lab.netlify.app", "http://localhost:5173", "http://localhost:4173", "http://localhost:4174"];
const APP_URL = "https://mtsheddi-eng.github.io/xbloom-lab/";
const cors = (o: string | null) => ({ "Access-Control-Allow-Origin": o && ALLOWED.includes(o) ? o : ALLOWED[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-key", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" });
const log = (event: string, f: Record<string, unknown> = {}) => console.log(JSON.stringify({ event, ...f }));
class Fail extends Error { constructor(public code: string, public status = 400) { super(code); } }

let vapid: { publicKey: string; privateKey: string } | null = null;
async function config(): Promise<{ vapid: { publicKey: string; privateKey: string }; cronKey: string }> {
  const read = async () => Object.fromEntries(((await svc.from("push_config").select("key, value")).data ?? []).map(r => [r.key, r.value as string]));
  let c = await read();
  if (!c.vapid_public || !c.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    await svc.from("push_config").upsert([{ key: "vapid_public", value: k.publicKey }, { key: "vapid_private", value: k.privateKey }], { onConflict: "key", ignoreDuplicates: true });
    c = await read(); // another instance may have won the race: always use what is stored
  }
  vapid = { publicKey: c.vapid_public, privateKey: c.vapid_private };
  webpush.setVapidDetails("mailto:noreply@example.com", vapid.publicKey, vapid.privateKey);
  return { vapid, cronKey: c.cron_key ?? "" };
}

async function userOf(req: Request): Promise<string> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Fail("not_authenticated", 401);
  const { data, error } = await svc.auth.getUser(token);
  if (error || !data.user) throw new Fail("not_authenticated", 401);
  return data.user.id;
}
const okEndpoint = (e: unknown) => typeof e === "string" && e.length < 600 && /^https:\/\//.test(e);

async function tick() {
  await config();
  const { data: due } = await svc.from("push_due").select("brew_session_id, user_id, with_brew_id").is("sent_at", null).lte("send_at", new Date().toISOString()).limit(25);
  let sent = 0;
  for (const row of due ?? []) {
    // claim first (a second tick can't double-send)
    const { data: claimed } = await svc.from("push_due").update({ sent_at: new Date().toISOString() }).eq("brew_session_id", row.brew_session_id).eq("user_id", row.user_id).is("sent_at", null).select("brew_session_id");
    if (!claimed?.length) continue;
    // one cup, or two of the same sitting (with_brew_id): only the ones that count and wait for this person's rating
    const ids = [row.with_brew_id, row.brew_session_id].filter(Boolean) as string[];
    const { data: made } = await svc.from("brew_sessions").select("id, status, recipe_id, created_by, created_at").in("id", ids).neq("status", "cancelled").order("created_at");
    const { data: rated } = await svc.from("tastings").select("brew_session_id").in("brew_session_id", ids).eq("user_id", row.user_id);
    const cups = (made ?? []).filter(b => !(rated ?? []).some(t => t.brew_session_id === b.id));
    if (!cups.length) continue;
    const brew = cups[0], two = cups.length === 2;
    const { data: rec } = await svc.from("recipes").select("title").eq("id", brew.recipe_id).maybeSingle();
    const { data: subs } = await svc.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", row.user_id);
    const name = (rec?.title ?? "قهوتك").slice(0, 40), shared = brew.created_by !== row.user_id;   // drank it, did not make it
    const payload = JSON.stringify({ title: "قيّم قهوتك ☕", body: two ? "كيف طلع الكوبين؟ قيّمهم مع بعض." : shared ? `شربتوا «${name}» سوا. وش رأيك أنت؟` : `كيف طلعت «${name}»؟ قيّمها ونعدّلها لك.`, url: two ? `${APP_URL}#/home` : `${APP_URL}#/home?rate=${brew.id}`, tag: `rate-${brew.id}` });
    for (const s of subs ?? []) {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 6 * 3600 }); sent++; }
      catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await svc.from("push_subscriptions").delete().eq("id", s.id);
        log("push.fail", { code: code ?? null });
      }
    }
  }
  log("push.tick", { due: due?.length ?? 0, sent });
  return { due: due?.length ?? 0, sent };
}

Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return new Response("method", { status: 405, headers: h });
  try {
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = String(body.action ?? "");
    let out: Record<string, unknown>;
    if (action === "tick") {
      const { cronKey } = await config();
      if (!cronKey || req.headers.get("x-cron-key") !== cronKey) throw new Fail("forbidden", 403);
      out = await tick();
    } else if (action === "key") {
      await userOf(req);
      out = { publicKey: (await config()).vapid.publicKey };
    } else if (action === "subscribe") {
      const uid = await userOf(req);
      const s = body.subscription as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | undefined;
      if (!okEndpoint(s?.endpoint) || !s?.keys?.p256dh || !s?.keys?.auth) throw new Fail("bad_subscription");
      const { error } = await svc.from("push_subscriptions").upsert({ user_id: uid, endpoint: s!.endpoint, p256dh: s!.keys!.p256dh, auth: s!.keys!.auth }, { onConflict: "endpoint" });
      if (error) throw new Fail("db_error", 500);
      out = { subscribed: true };
    } else if (action === "unsubscribe") {
      const uid = await userOf(req);
      if (okEndpoint(body.endpoint)) await svc.from("push_subscriptions").delete().eq("user_id", uid).eq("endpoint", body.endpoint as string);
      out = { subscribed: false };
    } else throw new Fail("unknown_action");
    return new Response(JSON.stringify({ ok: true, ...out }), { headers: { ...h, "Content-Type": "application/json" } });
  } catch (e) {
    const f = e instanceof Fail ? e : new Fail("server_error", 500);
    if (!(e instanceof Fail)) log("error", { message: String((e as Error)?.message ?? e).slice(0, 120) });
    return new Response(JSON.stringify({ ok: false, code: f.code }), { status: f.status, headers: { ...h, "Content-Type": "application/json" } });
  }
});
