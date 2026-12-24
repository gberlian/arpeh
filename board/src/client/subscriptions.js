import { h, render as tradRender } from "tradjs/client";
import { CustomUrlForm, customAbout, providerNames, usageLines } from "./subscription-usage";

// Tells the New workspace form, on this page or in another tab, to look for an AI account again.
function announce() { const channel = new BroadcastChannel("board-subscriptions"); channel.postMessage("changed"); channel.close(); }

/** Owner 24 Dec: ChatGPT's page for a one-time code talks about Codex, so a teammate looked for a key in a program they did not have. */
export function ChatGPTCodeSignIn(signIn, { onCopy, onNew, onCancel }) {
  const off = signIn.renewing ? true : undefined;
  if (signIn.ended) return h("div", { key:"signin", class:"subscription-signin code-signin", "data-code-ended":"1" },
    h("p", { key:"why", role:"alert" }, signIn.ended),
    h("div", { key:"actions", class:"code-signin-actions" },
      h("button", { key:"new", type:"button", class:"primary-action", disabled:off, "data-new-code":"1", onClick:onNew }, "Get a new code"),
      h("button", { key:"close", type:"button", class:"quiet", disabled:off, onClick:onCancel }, "Close")));
  return h("div", { key:"signin", class:"subscription-signin code-signin" },
    h("div", { key:"code", class:"code-signin-code" },
      h("code", { key:"text", "data-device-code":"1", "data-no-translate":"" }, signIn.deviceCode),
      h("button", { key:"copy", type:"button", "data-copy-code":"1", onClick:onCopy }, signIn.copied || "Copy")),
    h("p", { key:"until" }, h("span", { key:"words" }, "The code expires at"), " ", h("strong", { key:"time", "data-no-translate":"" }, new Date(signIn.until).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" }))),
    h("ol", { key:"steps" },
      h("li", { key:"1" }, "Copy the code."),
      h("li", { key:"2" }, h("a", { key:"link", href:signIn.url, target:"_blank", rel:"noopener" }, "Open the ChatGPT sign-in page")),
      h("li", { key:"3" }, "Sign in to your own ChatGPT account."),
      h("li", { key:"4" }, "Paste the code. Enter only this one, never a code someone sent you.")),
    h("p", { key:"codex" }, "The page mentions Codex because ChatGPT uses that name for this sign-in. Codex does not need to be installed."),
    h("p", { key:"off" }, "If ChatGPT says code sign-in is turned off: in ChatGPT open Settings, Security and turn on device code authorization for Codex. For a work account, its ChatGPT admin allows device code login in the workspace permissions. Then get a new code."),
    h("div", { key:"actions", class:"code-signin-actions" },
      h("button", { key:"new", type:"button", class:"quiet", disabled:off, "data-new-code":"1", onClick:onNew }, "Get a new code"),
      h("button", { key:"cancel", type:"button", class:"quiet", disabled:off, onClick:onCancel }, "Cancel")));
}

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
  function endSignIn(signIn) {
    if (signIn.ended) { subscriptionSignIn = null; subscriptionsNote(""); drawSubscriptions(); return; }
    signIn.cancelled = true;
    void subscriptionPost({ action:"cancel", attempt:signIn.attempt }).catch(() => {});
  }
  async function copyDeviceCode(signIn, button) {
    try { await navigator.clipboard.writeText(signIn.deviceCode); signIn.copied = "Copied"; }
    catch { getSelection().selectAllChildren(button.parentElement.querySelector("code")); signIn.copied = "Copy failed"; }
    drawSubscriptions();
  }
  function subscriptionSignInNode(signIn, name) {
    if (signIn.deviceCode) return ChatGPTCodeSignIn(signIn, { onCopy:e => void copyDeviceCode(signIn, e.target.closest("button")),
      onNew:() => void beginSubscriptionSignIn(signIn.provider, signIn.requested), onCancel:() => endSignIn(signIn) });
    return h("div", { key:"signin", class:"subscription-signin" },
          h("p", { key:"how" }, signIn.opensHere ? "The " + name + " sign-in page opened in the browser on this computer. Finish there; this window follows along." :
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
    const before = subscriptionSignIn;
    if (before) before.renewing = true;
    subscriptionBusy = true; drawSubscriptions();
    subscriptionsNote("Opening the " + (subscriptionNames[provider] || provider) + " sign-in… The first time can take a minute.");
    try {
      const opened = await subscriptionPost({ action:"signin", provider, account });
      subscriptionSignIn = { ...opened, requested:account, until:Date.now() + (opened.leftMs || 0) };
      // With a one-time code the person copies it first and opens the page from the steps.
      if (!opened.opensHere && !opened.deviceCode) window.open(subscriptionSignIn.url, "_blank", "noopener");
      subscriptionsNote("Waiting for the sign-in to finish…");
      watchSubscriptionSignIn();
    } catch (error) { if (before) { clearInterval(subscriptionPoll); before.renewing = false; before.ended = error.message; subscriptionsNote(""); } else subscriptionsNote(error.message, true); }
    finally { subscriptionBusy = false; drawSubscriptions(); }
  }
  function watchSubscriptionSignIn() {
    clearInterval(subscriptionPoll);
    subscriptionPoll = setInterval(async () => {
      const current = subscriptionSignIn;
      if (!current) { clearInterval(subscriptionPoll); return; }
      try {
        const state = await (await fetch(endpoint + (workspace ? "&attempt=" : "?attempt=") + encodeURIComponent(current.attempt), { cache:"no-store" })).json();
        if (!state.done || subscriptionSignIn !== current || current.renewing) return;
        clearInterval(subscriptionPoll);
        if (current.deviceCode && !state.ok && !current.cancelled) { current.ended = state.detail || "The sign-in did not finish."; subscriptionsNote(""); drawSubscriptions(); return; }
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
