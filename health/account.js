"use strict";
// Sign-in, stored data and family view. Without config.js values the page is just the sample.
(() => {
  if (!HEALTH.url || !HEALTH.key || LOCAL) return;
  const SCOPES = ["activity_and_fitness", "health_metrics_and_measurements", "sleep"]
    .map(s => `https://www.googleapis.com/auth/googlehealth.${s}.readonly`).join(" ");
  const db = supabase.createClient(HEALTH.url, HEALTH.key, { auth: { flowType: "pkce" } });
  const bar = $("account"), msg = $("accountmsg");
  const button = (text, go, cls) => { const b = el("button", text, cls || "act"); b.type = "button"; b.addEventListener("click", go); return b; };
  const say = text => { msg.textContent = text || ""; };
  const MESSAGES = {
    not_invited: "Sign in with a Google account to use the dashboard.",
    no_health_scope: "Health access wasn't ticked. Connect again and allow the health permissions.",
    reconnect: "Google access has expired. Connect again.",
    no_data: "Google returned no health data. Check that your Fitbit syncs to the Google Health app with this account.",
    not_shared: "That person has stopped sharing.",
    error: "The update didn't work. Try again in a few minutes.",
  };
  let me, viewing;

  const signIn = () => db.auth.signInWithOAuth({ provider: "google", options: {
    scopes: SCOPES, redirectTo: location.origin + location.pathname,
    queryParams: { access_type: "offline", prompt: "consent" } } });

  async function server(body) {
    const { data: res, error } = await db.functions.invoke("health", { body });
    if (!error) return res;
    return await error.context?.json?.().catch(() => null) || { status: "error" };
  }

  async function show(userId) {
    viewing = userId;
    const { data: row } = await db.from("snapshots").select("data").eq("user_id", userId).maybeSingle();
    if (viewing !== userId) return false;
    if (row) { data = row.data; data.own = userId === me; render(); }
    $("content").hidden = !row;
    return !!row;
  }

  // Stored data first, so the page is quick; then ask Google for anything newer.
  async function open(userId, force) {
    say("");
    const had = await show(userId);
    say(had ? "Checking for newer data…" : "Fetching your data from Google. The first time takes a minute.");
    const { status } = await server({ action: "sync", user_id: userId, force });
    if (viewing !== userId) return;
    if (status === "synced" || !had) await show(userId);
    say(MESSAGES[status]);
    if (status === "reconnect" && userId === me) msg.append(" ", button("Connect again", signIn));
  }

  async function signedIn(session) {
    window.signedIn = true;
    me = session.user.id;
    $("content").hidden = true;
    $("status").textContent = "";
    const token = session.provider_refresh_token;
    let problem;
    if (token) {
      say("Fetching your data from Google. The first time takes a minute.");
      problem = (await server({ action: "connect", refresh_token: token })).status;
      await db.auth.refreshSession(); // drops Google's tokens from the browser's stored session
    }
    const { data: people } = await db.from("members").select("user_id,name,share").order("name");
    const mine = people?.find(p => p.user_id === me);
    const { data: family } = await db.rpc("is_invited");
    const out = button("Sign out", async () => { await db.auth.signOut(); location.reload(); }, "quiet");
    const remove = button("Delete my data", async () => {
      if (!confirm("Delete your stored health data and disconnect Google?")) return;
      const { status } = await server({ action: "delete" });
      if (status !== "deleted") return say(MESSAGES.error);
      await db.auth.signOut({ scope: "local" }); location.reload();
    }, "quiet");
    if (!mine) {
      bar.replaceChildren(button("Connect Google Health", signIn), out, remove);
      return say(MESSAGES[problem] || "Connect Google Health to see your dashboard.");
    }
    const who = el("select"); who.setAttribute("aria-label", "Whose dashboard");
    for (const p of people) { const o = el("option", p.user_id === me ? "My dashboard" : p.name); o.value = p.user_id; who.append(o); }
    who.value = me;
    who.addEventListener("change", () => open(who.value));
    const share = el("label"), box = el("input"); box.type = "checkbox"; box.checked = mine.share;
    share.append(box, " Share mine with family");
    box.addEventListener("change", async () => {
      const { error } = await db.from("members").update({ share: box.checked }).eq("user_id", me);
      if (error) { box.checked = !box.checked; say(MESSAGES.error); }
    });
    bar.replaceChildren(who, button("Refresh", () => open(who.value, true)), ...(family ? [share] : []), out, remove);
    await open(me);
  }

  bar.replaceChildren(button("See your own data", signIn));
  bar.hidden = false;
  db.auth.getSession().then(({ data: { session } }) => {
    if (session) return signedIn(session);
    if (new URLSearchParams(location.search).get("error")) say("Google sign-in was cancelled.");
  });
})();
