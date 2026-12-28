// «نسيت كلمة المرور»: a recovery code (made in the settings while signed in, kept only as a hash) sets a new password, once.
// Ten wrong tries close the account's code for an hour (use_recovery_code). Every failure gives the same answer, so nobody learns which emails exist.
import { createClient } from "npm:@supabase/supabase-js@2";

const svc = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };   // no cookies are used here
const say = (o: Record<string, unknown>, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return say({ ok: false, code: "method" }, 405);
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>;
    const email = String(b.email ?? "").slice(0, 200), code = String(b.code ?? "").slice(0, 60), password = String(b.password ?? "");
    if (!email || !code || password.length < 8 || password.length > 72) return say({ ok: false, code: "bad_code" }, 400);
    const { data: uid, error } = await svc.rpc("use_recovery_code", { p_email: email, p_code: code });
    if (error) throw new Error("db");
    if (!uid) return say({ ok: false, code: "bad_code" }, 400);
    const { error: e2 } = await svc.auth.admin.updateUserById(uid as string, { password });
    if (e2) return say({ ok: false, code: /weak|pwned|password/i.test(e2.message) ? "weak_new" : "server_error" }, 400);   // the code stays good for another try
    await svc.from("recovery_codes").delete().eq("user_id", uid);
    console.log(JSON.stringify({ event: "recover.ok" }));
    return say({ ok: true });
  } catch { console.log(JSON.stringify({ event: "recover.error" })); return say({ ok: false, code: "server_error" }, 500); }
});
