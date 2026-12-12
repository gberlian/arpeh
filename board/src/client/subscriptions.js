import { h, render as tradRender } from "tradjs/client";

export function mountSubscriptions({ withPageToken, onDraw, onNote, onChange }) {
  // Owner 10 Dec: sign in to Claude or ChatGPT subscriptions from the board (no terminal), keep several side by side,
  // and choose the one the agents use. Drawn with the TradJS renderer.
  const subscriptionsBox = document.getElementById("board-subscriptions");
  const subscriptionsStatus = document.getElementById("board-subscriptions-status");
  const subscriptionNames = { claude:"Claude", codex:"ChatGPT" };
  let subscriptions = null, subscriptionSignIn = null, subscriptionBusy = false, subscriptionPoll = 0;
  function subscriptionsNote(text, error = false) {
    onNote?.(text, error);
    subscriptionsStatus.textContent = text;
    subscriptionsStatus.classList.toggle("bad", error);
  }
  async function subscriptionPost(body) {
    const r = await withPageToken("/api/board/subscriptions", JSON.stringify(body), AbortSignal.timeout(120000));
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Could not update the subscriptions.");
    return data;
  }
  function subscriptionSignInNode(signIn, name) {
    return h("div", { key:"signin", class:"subscription-signin" },
          h("p", { key:"how" }, signIn.opensHere ? "The " + name + " sign-in page opened in the browser on this computer. Finish there; this window follows along." :
            "Open the " + name + " sign-in page, approve, then paste the code it shows."),
          h("a", { key:"link", href:signIn.url, target:"_blank", rel:"noopener" }, "Open the sign-in page"),
          signIn.takesCode ? h("form", { key:"code", onSubmit:e => { e.preventDefault(); sendSubscriptionCode(e.target.closest("form").querySelector("input")); } },
            h("input", { key:"input", name:"code", autocomplete:"off", placeholder:signIn.opensHere ? "Only if the page shows a code" : "Code from the sign-in page", "aria-label":"Code from the sign-in page" }),
            h("button", { key:"send", type:"submit" }, "Submit code")) : null,
          h("button", { key:"cancel", type:"button", class:"quiet", onClick:() => { void subscriptionPost({ action:"cancel", attempt:signIn.attempt }).catch(() => {}); } }, "Cancel"));
  }
  function drawSubscriptions() {
    onDraw?.(!!subscriptionSignIn);
    if (!subscriptions) { tradRender(h("p", { class:"mute" }, "Loading subscriptions…"), subscriptionsBox); return; }
    const signIn = subscriptionSignIn, off = subscriptionBusy || signIn ? true : undefined;
    tradRender(h("div", { class:"subscription-groups" }, (subscriptions.signIn || []).map(provider => {
      const name = subscriptionNames[provider] || provider;
      const rows = (subscriptions.accounts || []).filter(a => a.provider === provider);
      return h("div", { key:provider, class:"subscription-group" },
        h("strong", { key:"name" }, name),
        rows.map(a => h("div", { key:"account:" + a.id, class:"subscription-row" + (a.active ? " active" : "") },
          h("span", { key:"label", class:"subscription-label", "data-no-translate":"" }, h("strong", { key:"name" }, a.label),
            h("small", { key:"plan" }, [a.plan, a.signedIn ? "" : "signed out"].filter(Boolean).join(" · ") || name)),
          !a.signedIn ? h("button", { key:"signin", type:"button", class:"quiet", disabled:off, onClick:() => beginSubscriptionSignIn(provider, a.id) }, "Sign in") :
            a.active ? h("span", { key:"use", class:"subscription-in-use" }, "Board default") :
            h("button", { key:"use", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"use", provider, account:a.id }, a.label + " is now the board default.") }, "Make default"),
          a.own ? null : h("button", { key:"remove", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"remove", provider, account:a.id }, "Removed " + a.label + ".") }, "Remove"))),
        h("button", { key:"add", type:"button", class:"quiet", disabled:off, onClick:() => beginSubscriptionSignIn(provider, "") }, "Add a " + name + " subscription"),
        signIn && signIn.provider === provider ? subscriptionSignInNode(signIn, name) : null);
    })), subscriptionsBox);
  }
  async function loadSubscriptions() {
    try {
      const r = await fetch("/api/board/subscriptions", { cache:"no-store" });
      if (!r.ok) throw Error("Could not load the subscriptions.");
      subscriptions = await r.json();
      drawSubscriptions();
    } catch (error) { tradRender(null, subscriptionsBox); subscriptionsNote("Could not load the subscriptions.", true); }
  }
  async function subscriptionAction(body, done) {
    subscriptionBusy = true; drawSubscriptions(); subscriptionsNote("Saving…");
    try { subscriptions = await subscriptionPost(body); subscriptionsNote(done); onChange?.(); }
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
        const state = await (await fetch("/api/board/subscriptions?attempt=" + encodeURIComponent(current.attempt), { cache:"no-store" })).json();
        if (!state.done || subscriptionSignIn !== current) return;
        clearInterval(subscriptionPoll);
        subscriptionSignIn = null;
        subscriptionsNote(state.detail || (state.ok ? "Signed in." : "The sign-in did not finish."), !state.ok);
        await loadSubscriptions();
      } catch (error) {}
    }, 2000);
  }

  function open() {
    subscriptions = null;
    drawSubscriptions();
    subscriptionsNote("");
    void loadSubscriptions();
  }
  return { open, load: loadSubscriptions, post: subscriptionPost };
}
