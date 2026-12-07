// xBloom adapter for xBloom Lab — Supabase Edge Function (Deno).
// Talks to xBloom's client API directly (no MCP, no LLM in the path).
// Protocol knowledge adapted from denull0/xbloom-agent @ 79e55c78bdb0448b695bcf62566866f0ffc4d604 (MIT License).
//
// Security:
// - Every call requires a valid Supabase user session; household membership is checked server-side.
//   (Gateway JWT verification is off because this project uses asymmetric signing keys; auth is verified in code.)
// - The xBloom password is used once for login and never stored or logged.
// - The xBloom session (member id + token) is AES-256-GCM encrypted (key: XBLOOM_SESSION_KEY or derived server-side)
//   and stored in xbloom_connection_secrets, which has RLS on and no client policies.
// - Nothing here ever reports success unless xBloom confirmed it (create) AND a read-back found it (verify).

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { Buffer } from "node:buffer";
import { constants, publicEncrypt } from "node:crypto";

const API_BASE = "https://client-api.xbloom.com";
const SHARE_BASE = "https://share-h5.xbloom.com";
const RSA_PUBLIC_KEY_B64 =
  "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC4LF40GZ72SdhMyl765K/i4nY5" +
  "CPcHz2Q1IKWKZ9S79xmK7G8pUhbVf4EZLvnNF1+9IvOFQUKV5Z7ZNNviqSpnql9" +
  "tAT+8+J/He0R7pcirvVSxgdr2i9V/C/gmqAEZ5qVTzRnd3uWdFoKzPdEBxP0Ipor" +
  "J1VBbCv90yBSOhVxO+QIDAQAB";
const RSA_PEM = `-----BEGIN PUBLIC KEY-----\n${RSA_PUBLIC_KEY_B64.match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----`;
const API_HEADERS = { "Content-Type": "application/json", "Referer": `${SHARE_BASE}/`, "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" };
const PATTERN_TO_X: Record<string, number> = { centered: 1, spiral: 2, circular: 3 };
const PATTERN_FROM_X: Record<number, string> = { 1: "centered", 2: "spiral", 3: "circular" };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SESSION_KEY_B64 = Deno.env.get("XBLOOM_SESSION_KEY") ?? "";
const ALLOWED_ORIGINS = ["https://mtsheddi-eng.github.io", "https://xbloom-lab.netlify.app", "http://localhost:5173", "http://localhost:4173", "http://localhost:4174"];

const svc: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// ───────── helpers ─────────
const log = (event: string, f: Record<string, unknown> = {}) => console.log(JSON.stringify({ event, ...f })); // never pass secrets here

class Fail extends Error { constructor(public code: string, public status = 400) { super(code); } }

function cors(origin: string | null) {
  const o = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return { "Access-Control-Allow-Origin": o, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
}

/** 32-byte key: the dedicated XBLOOM_SESSION_KEY secret if set, otherwise HMAC-derived from the service-role key
 *  (server-only; never sent to clients). Changing either one invalidates stored sessions → users reconnect. */
let keyBytes: Uint8Array<ArrayBuffer> | null = null;
async function rawKey(): Promise<Uint8Array<ArrayBuffer>> {
  if (keyBytes) return keyBytes;
  const dedicated = Buffer.from(SESSION_KEY_B64, "base64");
  if (dedicated.length === 32) return (keyBytes = Uint8Array.from(dedicated));
  if (!SERVICE_KEY) throw new Fail("server_not_configured", 500);
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(SERVICE_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return (keyBytes = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("xbloom-lab/session-key/v1"))));
}
async function aesKey(): Promise<CryptoKey> {
  return await crypto.subtle.importKey("raw", await rawKey(), "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(obj: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(JSON.stringify(obj))));
  return Buffer.concat([Buffer.from(iv), Buffer.from(ct)]).toString("base64url");
}
async function unseal<T>(blob: string): Promise<T | null> {
  try {
    const b = Buffer.from(blob, "base64url");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, await aesKey(), b.subarray(12));
    return JSON.parse(new TextDecoder().decode(pt)) as T;
  } catch { return null; }
}
async function fingerprint(v: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", await rawKey(), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode("member:" + v))).toString("hex").slice(0, 24);
}
const maskEmail = (e: string) => { const [u, d] = e.split("@"); return `${u.slice(0, 1)}•••@${d ?? ""}`; };

function rsa(payload: unknown): string {
  const pt = Buffer.from(JSON.stringify(payload), "utf-8");
  const out: Buffer[] = [];
  for (let i = 0; i < pt.length; i += 117) out.push(publicEncrypt({ key: RSA_PEM, padding: constants.RSA_PKCS1_PADDING }, pt.subarray(i, i + 117)));
  return Buffer.concat(out).toString("base64");
}

type XResp = Record<string, unknown> & { result?: string };
/** network failure → throws NetErr (outcome unknown); otherwise returns parsed JSON */
class NetErr extends Error {}
async function xpost(endpoint: string, payload: unknown, encrypted: boolean): Promise<XResp> {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`${API_BASE}/${endpoint}`, { method: "POST", headers: API_HEADERS, body: JSON.stringify(encrypted ? rsa(payload) : payload), signal: ctl.signal });
    const txt = await r.text();
    try { return JSON.parse(txt); } catch { return { result: "error", httpStatus: r.status }; }
  } catch (e) { throw new NetErr(String(e)); } finally { clearTimeout(t); }
}
const xMsg = (r: XResp) => [r.msg, r.message, r.errorMsg, r.errorMessage, r.error, r.reason, r.tips, r.info].find(v => typeof v === "string" && (v as string).trim()) as string | undefined;
const looksAuth = (r: XResp) => /token|login|auth|expire|unauthor|登录|登陆|会话|未登录/i.test(xMsg(r) ?? "");

interface XSession { memberId: number; token: string }
const authBase = (s: XSession) => ({ interfaceVersion: 20240918, skey: "testskey", phoneType: "Android", memberId: s.memberId, clientType: 2, languageType: 1, token: s.token });

// ───────── recipe mapping ─────────
interface Pour { volumeMl: number; temperatureC: number; flowMlS: number; pattern: string; pauseAfterS: number; vibrateBefore?: boolean; vibrateAfter?: boolean }
interface Params { schemaVersion: 1; mode: "hot" | "iced"; doseG: number; brewWaterMl: number; iceG: number; postBrewWaterMl: number; grindSize: number; grindRpm: number; pours: Pour[] }

/** Server-side guard (mirrors the client validator; the client one is authoritative for UX). */
function check(p: Params): string[] {
  const e: string[] = [];
  const n = (v: unknown) => typeof v === "number" && Number.isFinite(v);
  if (!n(p.doseG) || p.doseG < 1 || p.doseG > 31) e.push("dose_out_of_range");
  if (!n(p.grindSize) || p.grindSize < 40 || p.grindSize > 120) e.push("grind_out_of_range");
  if (!n(p.grindRpm) || p.grindRpm < 60 || p.grindRpm > 120) e.push("rpm_out_of_range");
  if (!Array.isArray(p.pours) || !p.pours.length || p.pours.length > 8) e.push("pours_invalid");
  else {
    for (const x of p.pours) {
      if (!n(x.volumeMl) || x.volumeMl <= 0) e.push("pour_volume");
      if (!n(x.temperatureC) || x.temperatureC < 40 || x.temperatureC > 95) e.push("pour_temperature");
      if (!n(x.flowMlS) || x.flowMlS < 3 || x.flowMlS > 3.5) e.push("pour_flow");
      if (!(x.pattern in PATTERN_TO_X)) e.push("pour_pattern");
      if (!n(x.pauseAfterS) || x.pauseAfterS < 0 || x.pauseAfterS > 255) e.push("pour_pause");
    }
    const sum = p.pours.reduce((s, x) => s + x.volumeMl, 0);
    if (Math.abs(sum - p.brewWaterMl) > 0.5) e.push("pour_sum_mismatch");
  }
  return [...new Set(e)];
}

/** `b` is `a` as brewed this time: another amount and/or hot ↔ iced (worked out by the app's brew engine).
 *  Everything that defines the recipe's character must match: pours count, temperatures, flow, pattern and pauses;
 *  the grind may move a few steps (iced grinds finer). Volumes are free but still pass check(). */
function isDerivedFrom(b: Params, a: Params): boolean {
  if (!b || !Array.isArray(b.pours) || b.pours.length !== a.pours.length) return false;
  if (b.mode !== "hot" && b.mode !== "iced") return false;
  if (b.grindRpm !== a.grindRpm || Math.abs(b.grindSize - a.grindSize) > 6) return false;
  return b.pours.every((x, i) => { const y = a.pours[i];
    return x.temperatureC === y.temperatureC && x.flowMlS === y.flowMlS && x.pattern === y.pattern && x.pauseAfterS === y.pauseAfterS && !!x.vibrateBefore === !!y.vibrateBefore && !!x.vibrateAfter === !!y.vibrateAfter; });
}

const ratioOf = (p: Params) => Math.round((p.brewWaterMl / p.doseG) * 100) / 100;
const pourList = (p: Params) => p.pours.map((x, i) => ({
  theName: i === 0 ? "Bloom" : `Pour ${i + 1}`, volume: x.volumeMl, temperature: x.temperatureC, flowRate: x.flowMlS,
  pattern: PATTERN_TO_X[x.pattern], pausing: x.pauseAfterS, isEnableVibrationBefore: x.vibrateBefore ? 1 : 2, isEnableVibrationAfter: x.vibrateAfter ? 1 : 2,
}));
const cleanName = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 40) || "xBloom Lab";

function createPayload(s: XSession, name: string, p: Params, stamp: number) {
  return {
    ...authBase(s), theName: cleanName(name), dose: p.doseG, grandWater: ratioOf(p), grinderSize: p.grindSize, rpm: p.grindRpm,
    cupType: 2, adaptedModel: 1, isEnableBypassWater: 2, isSetGrinderSize: 1, theColor: "#526044", theSubsetId: 0,
    bypassTemp: 85.0, bypassVolume: 5.0, subSetType: 2, appPlace: [4], createTimeStamp: stamp, isShortcuts: 2,
    pourDataJSONStr: JSON.stringify(pourList(p)),
  };
}

/** Field-by-field comparison of what we sent vs. what xBloom stores (read-back). */
function compare(p: Params, name: string, r: Record<string, unknown>) {
  const rows: { field: string; sent: unknown; stored: unknown; ok: boolean }[] = [];
  const add = (field: string, sent: unknown, stored: unknown, ok?: boolean) => rows.push({ field, sent, stored, ok: ok ?? Number(sent) === Number(stored) });
  add("name", cleanName(name), r.theName, cleanName(name) === r.theName);
  add("doseG", p.doseG, r.dose);
  add("ratio", ratioOf(p), r.grandWater, Math.abs(Number(r.grandWater) - ratioOf(p)) < 0.011);
  add("brewWaterMl (dose×ratio)", p.brewWaterMl, Math.round(Number(r.dose) * Number(r.grandWater) * 10) / 10, Math.abs(Number(r.dose) * Number(r.grandWater) - p.brewWaterMl) <= 1);
  add("grindSize", p.grindSize, r.grinderSize);
  add("grindRpm", p.grindRpm, r.rpm);
  const pl = (r.pourList as Record<string, unknown>[] | undefined) ?? [];
  add("pours.count", p.pours.length, pl.length);
  p.pours.forEach((x, i) => {
    const y = pl[i] ?? {};
    add(`pours.${i + 1}.volumeMl`, x.volumeMl, y.volume);
    add(`pours.${i + 1}.temperatureC`, x.temperatureC, y.temperature);
    add(`pours.${i + 1}.flowMlS`, x.flowMlS, y.flowRate);
    add(`pours.${i + 1}.pattern`, x.pattern, PATTERN_FROM_X[Number(y.pattern)], x.pattern === PATTERN_FROM_X[Number(y.pattern)]);
    add(`pours.${i + 1}.pauseAfterS`, x.pauseAfterS, y.pausing);
    add(`pours.${i + 1}.vibrate`, `${x.vibrateBefore ? 1 : 2}/${x.vibrateAfter ? 1 : 2}`, `${y.isEnableVibrationBefore ?? 2}/${y.isEnableVibrationAfter ?? 2}`,
      Number(y.isEnableVibrationBefore ?? 2) === (x.vibrateBefore ? 1 : 2) && Number(y.isEnableVibrationAfter ?? 2) === (x.vibrateAfter ? 1 : 2));
  });
  return { rows, allMatch: rows.every(r => r.ok) };
}

async function listRecipes(s: XSession): Promise<Record<string, unknown>[]> {
  const r = await xpost("tuMyTeaRecipeCreated.tuhtml", { ...authBase(s), pageNumber: 1, countPerPage: 100, adaptedModel: 1 }, true);
  if (r.result !== "success") throw new Fail(looksAuth(r) ? "xbloom_session_expired" : "xbloom_list_failed", 502);
  return (r.list as Record<string, unknown>[]) ?? [];
}
const shareFor = (rec: Record<string, unknown> | undefined, tableId: number) =>
  (typeof rec?.shareRecipeLink === "string" && /^https:\/\//.test(rec.shareRecipeLink as string)) ? rec.shareRecipeLink as string : `${SHARE_BASE}/?id=${encodeURIComponent(btoa(String(tableId)))}`;

/** Public detail lookup by share id — used for import and to prove a share link resolves. */
async function detailByShareId(shareId: string): Promise<Record<string, unknown> | null> {
  const r = await xpost("RecipeDetail.html", { tableIdOfRSA: shareId, interfaceVersion: 19700101, skey: "testskey" }, false);
  return r.result === "success" ? (r.recipeVo as Record<string, unknown>) ?? null : null;
}
function shareIdFromUrl(u: string): string | null {
  try {
    const url = new URL(u.trim());
    if (!/(^|\.)xbloom\.com$/i.test(url.hostname)) return null;
    // id may sit in the query or after the hash (#/?id=…); a raw "+" in a copied link arrives as a space
    const pick = (q: URLSearchParams) => q.get("id") ?? q.get("recipeId") ?? q.get("tableIdOfRSA");
    const h = url.hash.includes("?") ? new URLSearchParams(url.hash.slice(url.hash.indexOf("?") + 1)) : null;
    const id = pick(url.searchParams) ?? (h ? pick(h) : null);
    return id ? id.trim().replace(/ /g, "+") : null;
  } catch { return null; }
}
async function verifyShare(link: string, tableId: number): Promise<boolean> {
  const id = shareIdFromUrl(link); if (!id) return false;
  const d = await detailByShareId(id).catch(() => null);
  return !!d && (Number(d.tableId) === tableId || d.tableId === undefined);
}

// ───────── access ─────────
interface Ctx { uid: string; householdId: string; role: string; canManage: boolean }
async function context(req: Request): Promise<Ctx> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) throw new Fail("not_authenticated", 401);
  const { data, error } = await svc.auth.getUser(token);
  if (error || !data.user) throw new Fail("not_authenticated", 401);
  const { data: m } = await svc.from("household_members").select("household_id, role, can_manage_integration").eq("user_id", data.user.id).maybeSingle();
  if (!m) throw new Fail("no_household", 403);
  return { uid: data.user.id, householdId: m.household_id, role: m.role, canManage: m.role === "owner" || m.can_manage_integration };
}

type Conn = { id: string; household_id: string; scope: string; owner_user_id: string | null; status: string; member_fp: string | null };
async function findConn(ctx: Ctx, scope?: "household" | "personal"): Promise<Conn | null> {
  const q = (s: string) => {
    let b = svc.from("xbloom_connections").select("id, household_id, scope, owner_user_id, status, member_fp").eq("household_id", ctx.householdId).eq("scope", s);
    if (s === "personal") b = b.eq("owner_user_id", ctx.uid);
    return b.maybeSingle();
  };
  if (scope) return (await q(scope)).data as Conn | null;
  const personal = (await q("personal")).data as Conn | null;
  if (personal?.status === "connected") return personal;
  return (await q("household")).data as Conn | null;
}
async function sessionFor(conn: Conn): Promise<XSession> {
  const { data } = await svc.from("xbloom_connection_secrets").select("encrypted_session").eq("connection_id", conn.id).maybeSingle();
  const s = data ? await unseal<XSession>(data.encrypted_session) : null;
  if (!s) throw new Fail("not_connected", 409);
  return s;
}
async function markExpired(conn: Conn) {
  await svc.from("xbloom_connections").update({ status: "expired", last_checked_at: new Date().toISOString(), last_error: "session_expired" }).eq("id", conn.id);
}
const publicConn = (c: Record<string, unknown>) => ({ id: c.id, scope: c.scope, owner_user_id: c.owner_user_id, status: c.status, account_hint: c.account_hint, connected_by: c.connected_by, connected_at: c.connected_at, last_checked_at: c.last_checked_at, last_error: c.last_error, last_test: c.last_test });

// ───────── actions ─────────
async function actStatus(ctx: Ctx, body: Record<string, unknown>) {
  const conn = await findConn(ctx);
  if (!conn) return { connected: false };
  if (body.check && conn.status === "connected") {
    try {
      const list = await listRecipes(await sessionFor(conn));
      await svc.from("xbloom_connections").update({ last_checked_at: new Date().toISOString(), last_error: null }).eq("id", conn.id);
      return { connected: true, checked: true, recipes: list.length, connection: publicConn((await svc.from("xbloom_connections").select("*").eq("id", conn.id).single()).data!) };
    } catch (e) {
      if (e instanceof Fail && e.code === "xbloom_session_expired") { await markExpired(conn); return { connected: false, expired: true }; }
      if (e instanceof NetErr) return { connected: true, checked: false, reachable: false };
      throw e;
    }
  }
  const { data } = await svc.from("xbloom_connections").select("*").eq("id", conn.id).single();
  return { connected: conn.status === "connected", connection: publicConn(data!) };
}

async function actConnect(ctx: Ctx, body: Record<string, unknown>) {
  const scope = body.scope === "personal" ? "personal" : "household";
  if (scope === "household" && !ctx.canManage) throw new Fail("not_allowed", 403);
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length > 200) throw new Fail("bad_credentials_input");

  let r: XResp;
  try {
    r = await xpost("tMemberLogin.thtml", { interfaceVersion: 20240918, skey: "testskey", clientType: 2, phoneType: "Android", languageType: 1, email, password }, false);
  } catch { throw new Fail("xbloom_unreachable", 502); }
  const member = r.member as Record<string, unknown> | undefined;
  const token = r.token as string | undefined;
  if (r.result !== "success" || !member?.tableId || !token) { log("connect.login_failed", { result: r.result ?? null }); throw new Fail("xbloom_login_failed", 401); }
  const session: XSession = { memberId: Number(member.tableId), token };

  // prove the token actually works before we call it "connected"
  let count = 0;
  try { count = (await listRecipes(session)).length; } catch { throw new Fail("xbloom_verify_failed", 502); }

  const fp = await fingerprint(String(session.memberId));
  const existing = await findConn(ctx, scope as "household" | "personal");
  const now = new Date().toISOString();
  const row = { household_id: ctx.householdId, scope, owner_user_id: scope === "personal" ? ctx.uid : null, status: "connected", account_hint: maskEmail(email),
    member_fp: fp, connected_by: ctx.uid, connected_at: now, last_checked_at: now, last_error: null, label: scope === "household" ? "حساب المنزل" : "حسابي" };
  let id: string;
  if (existing) {
    if (existing.member_fp && existing.member_fp !== fp) {
      // a different xBloom account: old links point to recipes in another account → forget them
      await svc.from("external_recipe_mappings").delete().eq("connection_id", existing.id);
      await svc.from("sync_jobs").delete().eq("connection_id", existing.id);
      await svc.from("xbloom_connections").update({ last_test: null }).eq("id", existing.id);
    }
    await svc.from("xbloom_connections").update(row).eq("id", existing.id);
    id = existing.id;
  } else {
    const { data, error } = await svc.from("xbloom_connections").insert(row).select("id").single();
    if (error) throw new Fail("db_error", 500);
    id = data.id;
  }
  const { error: se } = await svc.from("xbloom_connection_secrets").upsert({ connection_id: id, encrypted_session: await seal(session), updated_at: now });
  if (se) throw new Fail("db_error", 500);
  log("connect.ok", { scope, household: ctx.householdId, recipes: count });
  return { connected: true, recipes: count, connection: publicConn((await svc.from("xbloom_connections").select("*").eq("id", id).single()).data!) };
}

async function actDisconnect(ctx: Ctx, body: Record<string, unknown>) {
  const scope = body.scope === "personal" ? "personal" : "household";
  if (scope === "household" && !ctx.canManage) throw new Fail("not_allowed", 403);
  const conn = await findConn(ctx, scope as "household" | "personal");
  if (!conn) return { connected: false };
  await svc.from("xbloom_connection_secrets").delete().eq("connection_id", conn.id);
  await svc.from("xbloom_connections").update({ status: "disconnected", last_error: null }).eq("id", conn.id);
  log("disconnect.ok", { scope });
  return { connected: false };
}

/** The recipe's own public fields as xBloom returns them (no account or profile data), so the app can show what was read. */
function publicRecipeFields(rv: Record<string, unknown>): Record<string, unknown> {
  const personal = /member|creator|avatar|nick|phone|mail|user|token|head|portrait|author/i;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rv)) {
    if (personal.test(k)) continue;
    if (v === null || ["string", "number", "boolean"].includes(typeof v)) out[k] = typeof v === "string" ? (v as string).slice(0, 120) : v;
    else if (Array.isArray(v)) out[k] = v.slice(0, 8).map(x => x && typeof x === "object" ? Object.fromEntries(Object.entries(x as Record<string, unknown>).filter(([kk, vv]) => !personal.test(kk) && (vv === null || typeof vv !== "object"))) : x);
  }
  return out;
}

async function actImport(_ctx: Ctx, body: Record<string, unknown>) {
  const id = shareIdFromUrl(String(body.url ?? ""));
  if (!id) throw new Fail("not_xbloom_link");
  let rv: Record<string, unknown> | null;
  try { rv = await detailByShareId(id); } catch { throw new Fail("xbloom_unreachable", 502); }
  if (!rv) throw new Fail("xbloom_recipe_not_found", 404);
  const pl = (rv.pourList as Record<string, unknown>[]) ?? [];
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const pours = pl.map(p => ({ volumeMl: num(p.volume), temperatureC: num(p.temperature), flowMlS: num(p.flowRate), pattern: PATTERN_FROM_X[Number(p.pattern)] ?? `unknown(${p.pattern})`, pauseAfterS: num(p.pausing),
    ...(Number(p.isEnableVibrationBefore) === 1 ? { vibrateBefore: true } : {}), ...(Number(p.isEnableVibrationAfter) === 1 ? { vibrateAfter: true } : {}) }));
  const dose = num(rv.dose), ratio = num(rv.grandWater);
  const sum = Math.round(pours.reduce((s, x) => s + (Number.isFinite(x.volumeMl) ? x.volumeMl : 0), 0) * 10) / 10;
  const warnings: string[] = [];
  if (Number.isFinite(dose * ratio) && Math.abs(dose * ratio - sum) > 1) warnings.push(`ratio_vs_pours:${Math.round(dose * ratio)}:${sum}`);
  if (Number(rv.isEnableBypassWater) === 1) warnings.push(`bypass:${rv.bypassVolume ?? "?"}ml@${rv.bypassTemp ?? "?"}C`);
  if (rv.cupType !== undefined && Number(rv.cupType) !== 2) warnings.push(`cup_type:${rv.cupType}`);
  // xBloom keeps no ice and no hot/iced flag: an iced recipe is told by its name or by very little water for the coffee.
  // The ice is then only a suggestion (whole cup 1:16) and the app says so — never silently invented.
  const name = String(rv.theName ?? "");
  const byName = /(^|[^a-z])(ice|iced|cold)([^a-z]|$)|بارد|باردة|ايس|آيس|مثلج|ثلج/i.test(name);
  const byRatio = dose > 0 && sum > 0 && sum / dose < 11;
  const iced = byName || byRatio;
  const iceG = iced && dose > 0 ? Math.max(0, Math.round(dose * 16 - sum)) : 0;
  if (iced) warnings.push(`iced_detected:${byName ? "name" : "ratio"}`, `ice_suggested:${iceG}`);
  const missing = [["dose", dose], ["grinderSize", num(rv.grinderSize)], ["rpm", num(rv.rpm)]].filter(([, v]) => !Number.isFinite(v as number)).map(([k]) => k as string);
  if (!pours.length) missing.push("pours");
  pours.forEach((x, i) => (["volumeMl", "temperatureC", "flowMlS", "pauseAfterS"] as const).forEach(k => { if (!Number.isFinite(x[k])) missing.push(`pours.${i}.${k}`); }));
  if (missing.length) warnings.push(`missing:${missing.join(",")}`);
  const params: Params = { schemaVersion: 1, mode: iced ? "iced" : "hot", doseG: dose, brewWaterMl: sum, iceG, postBrewWaterMl: 0, grindSize: num(rv.grinderSize), grindRpm: num(rv.rpm), pours };
  return { title: String(rv.theName ?? "وصفة xBloom"), params, warnings, external: { tableId: rv.tableId ?? null, shareId: id }, raw: publicRecipeFields(rv) };
}

async function actSync(ctx: Ctx, body: Record<string, unknown>) {
  const versionId = String(body.recipe_version_id ?? "");
  const { data: v } = await svc.from("recipe_versions").select("id, household_id, recipe_id, params").eq("id", versionId).maybeSingle();
  if (!v || v.household_id !== ctx.householdId) throw new Fail("not_found", 404);
  const { data: rec } = await svc.from("recipes").select("title").eq("id", v.recipe_id).single();
  const conn = await findConn(ctx);
  if (!conn || conn.status !== "connected") throw new Fail("not_connected", 409);
  // optional: the same recipe resized to another amount (not saved in the app; sent to xBloom under its own name)
  const override = body.params as Params | undefined;
  const orig = v.params as Params;
  const scaled = !!override && JSON.stringify(override) !== JSON.stringify(orig); // ANY difference (amounts, split, pours, grind) is its own recipe
  if (scaled && !isDerivedFrom(override!, orig)) throw new Fail("not_a_scale", 422);
  const p = (scaled ? override : v.params) as Params;
  const modeTag = scaled && p.mode !== orig.mode ? (p.mode === "iced" ? " · Iced" : " · Hot") : "";
  const suffix = scaled ? `${modeTag} · ${p.doseG}g` : "";
  const sendName = cleanName(`${cleanName(rec?.title ?? "xBloom Lab").slice(0, 40 - suffix.length).trim()}${suffix}`); // the suffix always survives the 40-char limit
  const errs = check(p);
  if (errs.length) throw new Fail("invalid_recipe:" + errs.join(","), 422);
  const session = await sessionFor(conn);
  const key = scaled ? `${v.id}:${conn.id}:${p.mode}:${p.doseG}:${p.brewWaterMl}:${p.grindSize}` : `${v.id}:${conn.id}`;
  const now = () => new Date().toISOString();

  // already in the account? (no duplicates; re-use if it still exists)
  const { data: map } = scaled ? { data: null } : await svc.from("external_recipe_mappings").select("*").eq("recipe_version_id", v.id).eq("connection_id", conn.id).maybeSingle();
  let list: Record<string, unknown>[];
  try { list = await listRecipes(session); } catch (e) {
    if (e instanceof Fail && e.code === "xbloom_session_expired") { await markExpired(conn); throw e; }
    throw new Fail("xbloom_unreachable", 502);
  }
  if (map) {
    const found = list.find(r => String(r.tableId) === String(map.external_recipe_id));
    // re-used only if it STILL matches the saved settings (it may have been edited in the xBloom app since)
    const still = found ? compare(p, String(found.theName ?? ""), found).rows.filter(x => x.field !== "name").every(x => x.ok) : false;
    if (found && still) return { status: map.verified ? "synced_verified" : "synced_unverified", reused: true, share_url: map.share_url, share_verified: map.share_verified, diffs: map.diffs };
    await svc.from("external_recipe_mappings").delete().eq("id", map.id); // deleted or changed in the official app → send again
  }

  // job row = lock against double taps / two phones (idempotency key is deterministic per version+account)
  const { data: job } = await svc.from("sync_jobs").select("*").eq("idempotency_key", key).maybeSingle();
  if (job?.status === "sending" && Date.now() - new Date(job.updated_at).getTime() < 90_000) return { status: "sending" };
  const stamp = Date.now();
  const payload = createPayload(session, sendName, p, stamp);

  // unknown outcome from a previous try → reconcile by looking for an identical recipe before creating again
  // a twin must match EVERY setting (volumes, temps, flow, grind…), not only name/dose — otherwise a stale recipe with other amounts would be reused
  const twin = map ? undefined : list.find(r => r.theName === payload.theName && compare(p, sendName, r).allMatch);
  if (job && job.status === "unknown" && twin) {
    return await finish(ctx, conn, v.id, key, Number(twin.tableId), p, sendName, list, "reconciled", !scaled);
  }
  // the same amount was sent before → reuse that xBloom recipe instead of creating a duplicate
  if (scaled && twin) return await finish(ctx, conn, v.id, key, Number(twin.tableId), p, sendName, list, "reused", false);

  if (job) {
    const { data: locked } = await svc.from("sync_jobs").update({ status: "sending", attempts: (job.attempts ?? 0) + 1, error: null, updated_at: now(), requested_by: ctx.uid })
      .eq("id", job.id).neq("status", "sending").select("id");
    if (!locked?.length) return { status: "sending" };
  } else {
    const { error } = await svc.from("sync_jobs").insert({ household_id: ctx.householdId, recipe_version_id: v.id, connection_id: conn.id, idempotency_key: key, status: "sending", attempts: 1, requested_by: ctx.uid });
    if (error) return { status: "sending" }; // another phone won the race
  }

  let r: XResp;
  try { r = await xpost("tuRecipeAdd.tuhtml", payload, true); }
  catch {
    await svc.from("sync_jobs").update({ status: "unknown", error: "network", updated_at: now() }).eq("idempotency_key", key);
    return { status: "unknown" };
  }
  if (r.result !== "success" || !r.tableId) {
    const auth = looksAuth(r);
    if (auth) await markExpired(conn);
    await svc.from("sync_jobs").update({ status: "failed", error: auth ? "session_expired" : (xMsg(r) ?? "rejected").slice(0, 200), updated_at: now() }).eq("idempotency_key", key);
    throw new Fail(auth ? "xbloom_session_expired" : "xbloom_rejected", 502);
  }
  let after: Record<string, unknown>[] = [];
  try { after = await listRecipes(session); } catch { /* read-back failed → unverified */ }
  return await finish(ctx, conn, v.id, key, Number(r.tableId), p, sendName, after, "created", !scaled);
}

async function finish(ctx: Ctx, conn: Conn, versionId: string, key: string, tableId: number, p: Params, title: string, list: Record<string, unknown>[], how: string, keepMapping = true) {
  const stored = list.find(x => Number(x.tableId) === tableId);
  const cmp = stored ? compare(p, title, stored) : null;
  const share = shareFor(stored, tableId);
  const shareOk = await verifyShare(share, tableId).catch(() => false);
  const verified = !!cmp?.allMatch;
  const status = verified ? "synced_verified" : "synced_unverified";
  const diffs = cmp ? cmp.rows.filter(r => !r.ok) : [{ field: "readback", sent: "recipe", stored: "not_found", ok: false }];
  if (keepMapping) await svc.from("external_recipe_mappings").upsert({ household_id: ctx.householdId, recipe_version_id: versionId, connection_id: conn.id, external_recipe_id: String(tableId),
    share_url: share, verified, share_verified: shareOk, diffs, created_by: ctx.uid, updated_at: new Date().toISOString() }, { onConflict: "recipe_version_id,connection_id" });
  await svc.from("sync_jobs").update({ status, external_recipe_id: String(tableId), share_url: share, report: { how, rows: cmp?.rows ?? null, share_verified: shareOk }, error: null, updated_at: new Date().toISOString() }).eq("idempotency_key", key);
  if (!(await svc.from("sync_jobs").select("id").eq("idempotency_key", key).maybeSingle()).data) {
    await svc.from("sync_jobs").insert({ household_id: ctx.householdId, recipe_version_id: versionId, connection_id: conn.id, idempotency_key: key, status, external_recipe_id: String(tableId), share_url: share, attempts: 0, requested_by: ctx.uid, report: { how } });
  }
  log("sync.done", { status, how, share_verified: shareOk });
  return { status, share_url: share, share_verified: shareOk, diffs, reused: how === "reused" };
}

/** Live end-to-end test: list → create a clearly-named test recipe → read back → compare → resolve its share link. */
const TEST_PARAMS: Params = { schemaVersion: 1, mode: "hot", doseG: 18, brewWaterMl: 288, iceG: 0, postBrewWaterMl: 0, grindSize: 62, grindRpm: 80,
  pours: [[54, 93, 40, "spiral"], [81, 92, 15, "spiral"], [81, 91, 15, "circular"], [72, 89, 0, "centered"]].map(([v, t, s, pt]) => ({ volumeMl: v as number, temperatureC: t as number, flowMlS: v === 54 ? 3.0 : 3.5, pattern: pt as string, pauseAfterS: s as number })) };
async function actTest(ctx: Ctx) {
  const conn = await findConn(ctx);
  if (!conn || conn.status !== "connected") throw new Fail("not_connected", 409);
  const s = await sessionFor(conn);
  const report: Record<string, unknown> = { at: new Date().toISOString(), by: ctx.uid, steps: {} as Record<string, unknown> };
  const steps = report.steps as Record<string, unknown>;
  try {
    const before = await listRecipes(s); steps.list = { ok: true, count: before.length };
    const name = `xBloom Lab اختبار ${new Date().toISOString().slice(5, 16).replace("T", " ")}`;
    const r = await xpost("tuRecipeAdd.tuhtml", createPayload(s, name, TEST_PARAMS, Date.now()), true);
    if (r.result !== "success" || !r.tableId) { steps.create = { ok: false, reason: looksAuth(r) ? "session_expired" : (xMsg(r) ?? "rejected").slice(0, 200) }; throw new Fail("test_create_failed"); }
    const tableId = Number(r.tableId); steps.create = { ok: true, tableId };
    const after = await listRecipes(s);
    const stored = after.find(x => Number(x.tableId) === tableId);
    const cmp = stored ? compare(TEST_PARAMS, name, stored) : null;
    steps.readback = { ok: !!stored, allMatch: cmp?.allMatch ?? false, rows: cmp?.rows ?? [] , rawKeys: stored ? Object.keys(stored).sort() : [] };
    const share = shareFor(stored, tableId);
    const official = typeof stored?.shareRecipeLink === "string" && !!stored.shareRecipeLink;
    steps.share = { ok: await verifyShare(share, tableId).catch(() => false), url: share, official };
    report.tableId = tableId; report.ok = !!cmp?.allMatch && (steps.share as { ok: boolean }).ok;
  } catch (e) {
    report.ok = false; report.error = e instanceof Fail ? e.code : e instanceof NetErr ? "network" : "error";
    if (e instanceof Fail && e.code === "xbloom_session_expired") await markExpired(conn);
  }
  await svc.from("xbloom_connections").update({ last_test: report, last_checked_at: new Date().toISOString() }).eq("id", conn.id);
  return report;
}

async function actDeleteTest(ctx: Ctx) {
  const conn = await findConn(ctx);
  if (!conn || conn.status !== "connected") throw new Fail("not_connected", 409);
  const { data } = await svc.from("xbloom_connections").select("last_test").eq("id", conn.id).single();
  const tableId = (data?.last_test as { tableId?: number } | null)?.tableId;
  if (!tableId) throw new Fail("nothing_to_delete", 404); // only ever deletes the test recipe this app created
  const r = await xpost("tuRecipeDelete.tuhtml", { ...authBase(await sessionFor(conn)), tableId }, true);
  if (r.result !== "success") throw new Fail("xbloom_rejected", 502);
  await svc.from("xbloom_connections").update({ last_test: { ...(data!.last_test as object), deleted: true } }).eq("id", conn.id);
  return { deleted: true };
}

// ───────── entry ─────────
Deno.serve(async (req) => {
  const h = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return new Response("method", { status: 405, headers: h });
  try {
    const ctx = await context(req);
    const body = await req.json().catch(() => ({})) as Record<string, unknown>;
    const action = String(body.action ?? "");
    const out =
      action === "status" ? await actStatus(ctx, body) :
      action === "connect" ? await actConnect(ctx, body) :
      action === "disconnect" ? await actDisconnect(ctx, body) :
      action === "import" ? await actImport(ctx, body) :
      action === "sync" ? await actSync(ctx, body) :
      action === "test" ? await actTest(ctx) :
      action === "delete_test" ? await actDeleteTest(ctx) :
      (() => { throw new Fail("unknown_action"); })();
    return new Response(JSON.stringify({ ok: true, ...out }), { headers: { ...h, "Content-Type": "application/json" } });
  } catch (e) {
    const f = e instanceof Fail ? e : new Fail(e instanceof NetErr ? "xbloom_unreachable" : "server_error", e instanceof NetErr ? 502 : 500);
    if (!(e instanceof Fail)) log("error", { kind: e instanceof NetErr ? "network" : "exception", message: String((e as Error)?.message ?? e).slice(0, 120) });
    return new Response(JSON.stringify({ ok: false, code: f.code }), { status: f.status, headers: { ...h, "Content-Type": "application/json" } });
  }
});
