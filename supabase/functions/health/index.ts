// connect: store the Google refresh token. sync: refresh a stored snapshot. delete: remove everything.
import { createClient } from "npm:@supabase/supabase-js@2";
import { collect, NoData } from "./collect.js";

const env = (k: string) => Deno.env.get(k)!;
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
const ORIGIN = Deno.env.get("SITE_ORIGIN") ?? "https://prideandproduct.com";
const CORS = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function google(refresh_token: string) {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ refresh_token, grant_type: "refresh_token",
      client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_SECRET") }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error === "invalid_grant" ? "reconnect" : `google ${res.status}`);
  return body as { access_token: string; scope?: string };
}

async function sync(userId: string, force: boolean) {
  const { data: snap } = await db.from("snapshots").select("synced_at").eq("user_id", userId).maybeSingle();
  const age = snap ? Date.now() - Date.parse(snap.synced_at) : Infinity;
  // Fresh enough for an hour; a manual refresh is allowed every 5 minutes.
  if (age < (force ? 5 : 60) * 60e3) return { status: "fresh" };
  const { data: row } = await db.from("google_tokens").select("refresh_token").eq("user_id", userId).maybeSingle();
  if (!row) return { status: "reconnect" };
  const { access_token } = await google(row.refresh_token);
  const data = await collect(access_token, new Date(), fetch, console.log);
  const { error } = await db.from("snapshots").upsert({ user_id: userId, data, synced_at: new Date().toISOString() });
  if (error) throw new Error("save failed");
  return { status: "synced" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply({ status: "bad_request" }, 405);
  const jwt = req.headers.get("Authorization")?.replace("Bearer ", "") ?? "";
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user?.email) return reply({ status: "signed_out" }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    const allowed = await db.from("allowed_emails").select("email").eq("email", user.email.toLowerCase()).maybeSingle();
    // Anyone may delete their own data, invited or not.
    if (body.action === "delete") {
      const { data: row } = await db.from("google_tokens").select("refresh_token").eq("user_id", user.id).maybeSingle();
      if (row) await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: row.refresh_token }) });
      const { error } = await db.auth.admin.deleteUser(user.id); // cascades to every table
      if (error) throw new Error("delete failed");
      return reply({ status: "deleted" });
    }
    if (!allowed.data) return reply({ status: "not_invited" }, 403);

    if (body.action === "connect") {
      const token = String(body.refresh_token ?? "");
      const { scope = "" } = await google(token);
      if (!scope.includes("/auth/googlehealth.")) return reply({ status: "no_health_scope" });
      const name = String(user.user_metadata?.full_name ?? user.email.split("@")[0]).slice(0, 80);
      await db.from("members").upsert({ user_id: user.id, name }, { onConflict: "user_id" });
      const { error } = await db.from("google_tokens").upsert({ user_id: user.id, refresh_token: token });
      if (error) throw new Error("save failed");
      await db.from("snapshots").delete().eq("user_id", user.id);
      return reply(await sync(user.id, true));
    }

    if (body.action === "sync") {
      const target = String(body.user_id ?? user.id);
      if (target !== user.id) {
        const { data: m } = await db.from("members").select("share").eq("user_id", target).maybeSingle();
        if (!m?.share) return reply({ status: "not_shared" }, 403);
      }
      return reply(await sync(target, body.force === true));
    }
    return reply({ status: "bad_request" }, 400);
  } catch (e) {
    if (e instanceof NoData) return reply({ status: "no_data" });
    const why = e instanceof Error ? e.message : "error";
    if (why === "reconnect") return reply({ status: "reconnect" });
    console.error(why);
    return reply({ status: "error" }, 500);
  }
});
