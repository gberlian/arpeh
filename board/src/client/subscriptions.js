import { h, render as tradRender } from "tradjs/client";
import { CustomUrlForm, customAbout, providerNames, usageLines } from "./subscription-usage";

// Tells the New workspace form, on this page or in another tab, to look for an AI account again.
function announce() { const channel = new BroadcastChannel("board-subscriptions"); channel.postMessage("changed"); channel.close(); }

export function mountSubscriptions({ workspace, withPageToken, onDraw, onNote, onChange, onCustom }) {
  // Owner 10 Dec: sign in to Claude or ChatGPT subscriptions from the board (no terminal), keep several side by side,
  // and choose the one the agents use. Drawn with the TradJS renderer.
  const endpoint = "/api/board/subscriptions" + (workspace ? "?workspace=" + encodeURIComponent(workspace) : "");
  const subscriptionsBox = document.getElementById("board-subscriptions");
  const subscriptionsStatus = document.getElementById("board-subscriptions-status");
  const subscriptionNames = { claude:"Claude", codex:"ChatGPT" };
  let subscriptions = null, subscriptionSignIn = null, subscriptionBusy = false, subscriptionPoll = 0;
  // Owner 18 Dec: each subscription's 5-hour and weekly use and when each resets; Refresh usage reads them again.
  const usage = new Map();
  let usageBusy = false, usageAsked = false;
  function usageNodes(a) {
    return a.signedIn ? usageLines(usage.get(a.provider + ":" + a.id)) : null;
  }
  function usageHead() {
    if (!(subscriptions?.accounts || []).some(a => a.signedIn)) return null;
    return h("p", { key:"usage-head", class:"subscription-usage-head" },
      h("button", { type:"button", class:"quiet", "data-usage-refresh":"1", disabled:usageBusy ? true : undefined, onClick:() => loadUsage(true) }, usageBusy ? "Reading usage…" : "Refresh usage"));
  }
  async function loadUsage(refresh) {
    const rows = (subscriptions?.accounts || []).filter(a => a.signedIn);
    if (!rows.length || usageBusy) return;
    usageBusy = true;
    for (const a of rows) { const k = a.provider + ":" + a.id; usage.set(k, { ...(usage.get(k) || {}), loading:true, error:undefined }); }
    drawSubscriptions();
    await Promise.all(rows.map(async a => {
      const k = a.provider + ":" + a.id;
      try {
        const r = await fetch("/api/board/subscription-usage?" + new URLSearchParams({ provider:a.provider, account:a.id, ...(refresh ? { refresh:"1" } : {}) }), { cache:"no-store" });
        const d = await r.json();
        usage.set(k, d.error ? { error:d.error } : d);
      } catch { usage.set(k, { error:"Could not read the usage." }); }
      drawSubscriptions();
    }));
    usageBusy = false; drawSubscriptions();
  }
  function subscriptionsNote(text, error = false) {
    onNote?.(text, error);
    subscriptionsStatus.textContent = text;
    subscriptionsStatus.classList.toggle("bad", error);
  }
  async function subscriptionPost(body) {
    const r = await withPageToken(endpoint, JSON.stringify(workspace ? {...body,workspace} : body), AbortSignal.timeout(120000));
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Could not update the subscriptions.");
    return data;
  }
  function subscriptionSignInNode(signIn, name) {
    return h("div", { key:"signin", class:"subscription-signin" },
          h("p", { key:"how" }, signIn.deviceCode ? "Open ChatGPT and enter this code: " + signIn.deviceCode : signIn.opensHere ? "The " + name + " sign-in page opened in the browser on this computer. Finish there; this window follows along." :
            "Open the " + name + " sign-in page, approve, then paste the code it shows."),
          h("a", { key:"link", href:signIn.url, target:"_blank", rel:"noopener" }, "Open the sign-in page"),
          signIn.takesCode ? h("form", { key:"code", onSubmit:e => { e.preventDefault(); sendSubscriptionCode(e.target.closest("form").querySelector("input")); } },
            h("input", { key:"input", name:"code", autocomplete:"off", placeholder:signIn.opensHere ? "Only if the page shows a code" : "Code from the sign-in page", "aria-label":"Code from the sign-in page" }),
            h("button", { key:"send", type:"submit" }, "Submit code")) : null,
          h("button", { key:"cancel", type:"button", class:"quiet", onClick:() => { void subscriptionPost({ action:"cancel", attempt:signIn.attempt }).catch(() => {}); } }, "Cancel"));
  }
  // Owner 23 Dec: a custom URL (an address and a key) is a subscription too; it is tested before it is saved.
  let customDraft = null;
  function openCustom(row) { customDraft = { account:row?.id, label:row?.label, busy:false, error:"" }; subscriptionsNote(""); drawSubscriptions(); }
  function closeCustom() { if (customDraft) { customDraft = null; drawSubscriptions(); } }
  function customView(workspace) {
    return customDraft ? CustomUrlForm({ draft:customDraft, onCancel:closeCustom, onSubmit:values => void submitCustom(values, workspace) }) : null;
  }
  async function submitCustom(values, workspace) {
    const draft = customDraft;
    if (!draft || draft.busy) return;
    customDraft = { ...draft, busy:true, error:"" }; drawSubscriptions();
    try {
      const data = await subscriptionPost({ action:draft.account ? "custom-key" : "custom-add", account:draft.account, workspace, ...values });
      customDraft = null;
      if (!workspace) subscriptions = data;
      subscriptionsNote(data.note); announce(); onCustom?.(); onChange?.();
    } catch (error) { customDraft = { ...draft, busy:false, error:error.message }; }
    drawSubscriptions();
  }
  function customGroup(off) {
    return h("div", { key:"custom", class:"subscription-group" }, h("strong", { key:"name" }, "Custom URL"),
      (subscriptions.customUrls || []).map(row => {
        const all = row.providers.every(p => row.activeFor.includes(p)), some = row.activeFor.length > 0;
        return h("div", { key:"custom:" + row.id, class:"subscription-row custom" + (some ? " active" : "") },
          h("span", { key:"label", class:"subscription-label", "data-no-translate":"" }, h("strong", { key:"name" }, row.label), h("small", { key:"url" }, row.url), h("small", { key:"about" }, customAbout(row))),
          some ? h("span", { key:"use", class:"subscription-in-use" }, all ? "Board default" : "Board default for " + providerNames(row.activeFor)) : null,
          all ? null : h("button", { key:"default", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"use", account:row.id }, row.label + " is now the board default.") }, "Make default"),
          h("button", { key:"key", type:"button", class:"quiet", disabled:off, onClick:() => openCustom(row) }, "Change key"),
          h("button", { key:"remove", type:"button", class:"quiet", disabled:off, onClick:() => { closeCustom(); void subscriptionAction({ action:"remove", account:row.id }, "Removed " + row.label + "."); } }, "Remove"));
      }),
      customDraft ? null : h("button", { key:"add", type:"button", class:"quiet", disabled:off, "data-add-custom":"1", onClick:() => openCustom() }, "Add a custom URL"),
      customView());
  }
  function drawSubscriptions() {
    onDraw?.(!!subscriptionSignIn);
    if (!subscriptions) { tradRender(h("p", { class:"mute" }, "Loading subscriptions…"), subscriptionsBox); return; }
    const signIn = subscriptionSignIn, off = subscriptionBusy || signIn ? true : undefined;
    tradRender(h("div", { class:"subscription-groups" }, usageHead(), (subscriptions.signIn || []).map(provider => {
      const name = subscriptionNames[provider] || provider;
      const rows = (subscriptions.accounts || []).filter(a => a.provider === provider);
      return h("div", { key:provider, class:"subscription-group" },
        h("strong", { key:"name" }, name),
        rows.map(a => h("div", { key:"account:" + a.id, class:"subscription-row" + (a.active ? " active" : "") },
          h("span", { key:"label", class:"subscription-label", "data-no-translate":"" }, h("strong", { key:"name" }, a.label),
            h("small", { key:"plan" }, [a.plan, a.signedIn ? "" : "signed out"].filter(Boolean).join(" · ") || name), usageNodes(a)),
          !a.signedIn ? h("button", { key:"signin", type:"button", class:"quiet", disabled:off, onClick:() => beginSubscriptionSignIn(provider, a.id) }, "Sign in") :
            a.active ? h("span", { key:"use", class:"subscription-in-use" }, "Board default") :
            h("button", { key:"use", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"use", provider, account:a.id }, a.label + " is now the board default.") }, "Make default"),
          a.own ? null : h("button", { key:"remove", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"remove", provider, account:a.id }, "Removed " + a.label + ".") }, "Remove"))),
        h("button", { key:"add", type:"button", class:"quiet", disabled:off, onClick:() => beginSubscriptionSignIn(provider, "") }, "Add a " + name + " subscription"),
        signIn && signIn.provider === provider ? subscriptionSignInNode(signIn, name) : null);
    }), customGroup(off)), subscriptionsBox);
  }
  async function loadSubscriptions() {
    try {
      const r = await fetch("/api/board/subscriptions", { cache:"no-store" });
      if (!r.ok) throw Error("Could not load the subscriptions.");
      subscriptions = await r.json();
      if (!usageAsked) { usageAsked = true; void loadUsage(false); }
      drawSubscriptions();
    } catch (error) { tradRender(null, subscriptionsBox); subscriptionsNote("Could not load the subscriptions.", true); }
  }
  async function subscriptionAction(body, done) {
    subscriptionBusy = true; drawSubscriptions(); subscriptionsNote("Saving…");
    try { subscriptions = await subscriptionPost(body); subscriptionsNote(done); announce(); onChange?.(); }
    catch (error) { subscriptionsNote(error.message, true); }
    finally { subscriptionBusy = false; drawSubscriptions(); }
  }
  async function sendSubscriptionCode(input) {
    const current = subscriptionSignIn;
    if (!current || !input.value.trim()) return;
    try { await subscriptionPost({ action:"code", attempt:current.attempt, code:input.value }); input.value = ""; subscriptionsNote("Code sent. Waiting for the sign-in to finish…"); }
    catch (error) { subscriptionsNote(error.message, true); }
  }
  async function beginSubscriptionSignIn(provider, account) {
    subscriptionBusy = true; drawSubscriptions();
    subscriptionsNote("Opening the " + (subscriptionNames[provider] || provider) + " sign-in… The first time can take a minute.");
    try {
      subscriptionSignIn = await subscriptionPost({ action:"signin", provider, account });
      if (!subscriptionSignIn.opensHere) window.open(subscriptionSignIn.url, "_blank", "noopener");
      subscriptionsNote("Waiting for the sign-in to finish…");
      watchSubscriptionSignIn();
    } catch (error) { subscriptionsNote(error.message, true); }
    finally { subscriptionBusy = false; drawSubscriptions(); }
  }
  function watchSubscriptionSignIn() {
    clearInterval(subscriptionPoll);
    subscriptionPoll = setInterval(async () => {
      const current = subscriptionSignIn;
      if (!current) { clearInterval(subscriptionPoll); return; }
      try {
        const state = await (await fetch(endpoint + (workspace ? "&attempt=" : "?attempt=") + encodeURIComponent(current.attempt), { cache:"no-store" })).json();
        if (!state.done || subscriptionSignIn !== current) return;
        clearInterval(subscriptionPoll);
        subscriptionSignIn = null;
        subscriptionsNote(state.detail || (state.ok ? "Signed in." : "The sign-in did not finish."), !state.ok);
        announce();
        if (workspace) drawSubscriptions(); else await loadSubscriptions();
      } catch (error) {}
    }, 2000);
  }

  function open() {
    usageAsked = false;
    customDraft = null;
    subscriptions = null;
    drawSubscriptions();
    subscriptionsNote("");
    void loadSubscriptions();
  }
  // Owner 19 Dec: workspace Settings adds a subscription itself and shows its sign-in in place.
  return { open, openCustom, closeCustom, customView, load: loadSubscriptions, post: subscriptionPost, signIn: beginSubscriptionSignIn, signingIn: () => subscriptionSignIn,
    signInView: provider => subscriptionSignIn && subscriptionSignIn.provider === provider ? subscriptionSignInNode(subscriptionSignIn, subscriptionNames[provider] || provider) : null };
}
