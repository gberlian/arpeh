import { MAX_TURN_MINUTES, MODEL_CALL_TIMEOUT_MS } from "./workspace-settings.ts";
import { CHECK_TIMEOUT_MS } from "./board-tasks.ts";
import { RUN_DEFAULT_S, RUN_MAX_S } from "./harness/tool-execution.ts";

export const WORKSPACE_SETTINGS_BUTTON = '<button type="button" id="open-workspace-settings" aria-label="Workspace settings" title="Workspace settings" aria-haspopup="dialog"><span aria-hidden="true">⚙</span></button>';

export const WORKSPACE_SETTINGS_DIALOG = `<dialog id="workspace-settings-dialog" aria-labelledby="workspace-settings-heading">
<header class="workspace-settings-header"><div><h2 id="workspace-settings-heading">Workspace settings</h2><p id="workspace-settings-name" data-no-translate></p><code id="workspace-settings-location" aria-label="Workspace folder" data-no-translate hidden></code></div><button type="button" data-close aria-label="Close workspace settings">×</button></header>
<section aria-labelledby="workspace-model-heading">
  <h3 id="workspace-model-heading">Model connection</h3>
  <div id="workspace-provider"></div>
  <output id="workspace-provider-status" role="status"></output>
  <div id="workspace-model-tools" hidden><button type="button" class="quiet" id="workspace-refresh-models">Refresh models</button><output role="status"></output></div>
</section>
<section aria-labelledby="board-subscriptions-heading">
  <h3 id="board-subscriptions-heading">Subscriptions</h3>
  <p class="mute">The subscription this workspace sends its requests through. Board default follows the choice on the home page.</p>
  <div id="workspace-subscriptions"></div>
  <output id="workspace-subscriptions-status" role="status"></output>
  <button type="button" class="quiet" data-open-subscriptions>Manage subscriptions</button>
</section>
<form id="workspace-chat-settings">
  <h3>Chat limits</h3>
  <label><span>Fold old chat turns past</span><span><input type="number" name="foldTokens" min="2000" max="400000" step="1000" aria-label="Fold old chat turns past this many tokens"> tokens</span></label>
  <label><span>Fold during a turn at</span><span><input type="number" name="foldPercent" min="50" max="99" aria-label="Fold during a turn at this percent of the model’s window">% of model window</span></label>
  <label><span>Chat turns kept in full</span><input type="number" name="keepTurns" min="1" max="100"></label>
  <label><span>Agent steps per turn</span><input type="number" name="maxSteps" min="1" max="500"></label>
  <label><span>Turn deadline</span><span><input type="number" name="maxTurnMinutes" min="0" max="${MAX_TURN_MINUTES}" required aria-describedby="turn-deadline-hint"> min</span></label>
  <p id="turn-deadline-hint" class="mute">Set 0 for no deadline. Applies to new turns.</p>
  <label><span>Ask for a reply after steps without a change</span><input type="number" name="noProgressSteps" min="0" max="500"></label>
  <p class="mute">Individual model response ${MODEL_CALL_TIMEOUT_MS / 60_000} min · Shell command ${RUN_DEFAULT_S} s by default, up to ${RUN_MAX_S / 60} min · Requirement check ${CHECK_TIMEOUT_MS / 1000} s</p>
  <output role="status"></output>
</form>
</dialog>
<dialog id="subscriptions-dialog" aria-labelledby="subscriptions-heading">
<header class="workspace-settings-header"><div><h2 id="subscriptions-heading">Subscriptions</h2><p>Every workspace uses the one marked Board default, unless it picked its own in its settings.</p></div><button type="button" data-close aria-label="Close subscriptions">\u00D7</button></header>
<div id="board-subscriptions"></div>
<output id="board-subscriptions-status" role="status"></output>
</dialog>
<dialog id="people-dialog" aria-labelledby="people-heading">
<header class="workspace-settings-header"><div><h2 id="people-heading">People</h2><p>Add a person by name and send them their link. They see this workspace only, can write to its agents and answer its decisions, and their messages show their name.</p></div><button type="button" data-close aria-label="Close people">×</button></header>
<form id="people-add"><input name="name" maxlength="60" required autocomplete="off" placeholder="Name" aria-label="Name of the person"><button type="submit">Add</button></form>
<div id="people-list"></div>
<output id="people-status" role="status"></output>
</dialog>
<dialog id="workspace-repo-dialog" aria-labelledby="workspace-repo-heading">
<header class="workspace-settings-header"><div><h2 id="workspace-repo-heading">Workspace repository</h2><p>The workspace's own repository: its documents, decisions and plans. It is private to you; each project keeps its code in its own repository (the project's Repo tab), which can be made public.</p></div><button type="button" data-close aria-label="Close repository">×</button></header>
<div id="workspace-repo-body"></div>
</dialog>`;

export const SUBSCRIPTIONS_CSS = `.subscription-group { display:grid; gap:5px; margin:0 0 12px; }
.subscription-group > button { justify-self:start; }
.subscription-row { display:flex; gap:8px; align-items:center; border:1px solid var(--rule); border-radius:6px; padding:7px 10px; }
.subscription-row.active { background:var(--row); border-color:var(--mute); }
.subscription-label { flex:1; min-width:0; overflow-wrap:anywhere; }
.subscription-label small { color:var(--mute); }
.subscription-in-use { color:var(--done); font-weight:600; }
.subscription-signin { display:grid; gap:7px; justify-items:start; border:1px dashed var(--rule); border-radius:6px; padding:9px 11px; }
.subscription-signin p { margin:0; color:var(--mute); }
.subscription-signin form { display:flex; gap:6px; width:100%; }
.subscription-signin input { flex:1; min-width:0; }
#board-subscriptions-status.bad { color:var(--bad, #d66); }
`;

export const WORKSPACE_SETTINGS_CSS = `
#board-home { display:grid; place-items:center; flex:none; width:28px; height:28px; text-decoration:none; color:var(--mute); font-size:19px; line-height:1; }
#board-home:hover { color:var(--text); }
#workspace-subscription-switch { max-width:210px; text-overflow:ellipsis; }
#people-dialog { width:min(560px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#people-add { display:flex; gap:8px; margin:16px 0 12px; }
#workspace-repo-dialog { width:min(640px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#workspace-repo-body { margin-top:16px; }
#people-add input { flex:1; min-width:0; }
.people-row { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:4px 8px; align-items:center; padding:8px 0; border-top:1px solid var(--line, rgba(128,128,128,.3)); }
.people-row code { grid-column:1 / -1; overflow-wrap:anywhere; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
#people-dialog output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.turn-by { display:block; margin:0 0 2px; font-size:calc(11px * var(--font-scale)); font-weight:600; color:var(--mute); }
#subscriptions-dialog { width:min(510px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#subscriptions-dialog #board-subscriptions { margin-top:16px; }
#subscriptions-dialog output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#subscriptions-dialog output:not(:empty) { margin-top:6px; }
.workspace-toolbar { display:flex; flex:none; gap:6px; align-items:center; margin-inline-start:auto; }
.workspace-location { min-width:0; margin-inline-start:auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.workspace-location, #workspace-settings-location { color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.project-top:has(.workspace-location:not([hidden])) .workspace-toolbar { margin-inline-start:0; }
nav.top .workspace-toolbar .notify-bell { margin:0; }
nav.top #open-workspace-settings { display:grid; place-items:center; flex:none; width:30px; height:30px; padding:0; line-height:1; font-size:19px; }
nav.top #open-workspace-settings:hover { color:var(--text); }
#workspace-settings-dialog { width:min(510px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
.workspace-settings-header { display:flex; justify-content:space-between; align-items:start; gap:12px; }
.workspace-settings-header h2 { margin:0; }
.workspace-settings-header p { margin:3px 0 0; color:var(--mute); overflow-wrap:anywhere; }
#workspace-settings-location { display:block; margin-block-start:4px; overflow-wrap:anywhere; }
.workspace-settings-header button { font-size:20px; padding:0 8px; line-height:1.25; flex:none; }
#workspace-settings-dialog h3 { margin:20px 0 8px; font-size:calc(15px * var(--font-scale)); }
.workspace-connection-options { display:grid; gap:6px; padding:0; margin:0; border:0; }
.workspace-connection-choice { display:grid; grid-template-columns:auto 1fr; gap:9px; align-items:start; border:1px solid var(--rule); border-radius:6px; padding:9px 11px; cursor:pointer; }
.workspace-connection-choice:has(:checked) { background:var(--row); border-color:var(--mute); }
.workspace-connection-choice input { accent-color:var(--done); margin:3px 0 0; }
.workspace-connection-choice small { display:block; color:var(--mute); margin-top:2px; line-height:1.4; }
.workspace-connection-action p { margin:9px 0 7px; color:var(--mute); }
.workspace-connection-action button { margin-top:6px; }
.workspace-connection-action .primary { background:var(--done); border-color:var(--done); color:var(--ink); font-weight:600; }
#workspace-model-tools:not([hidden]) { display:flex; align-items:center; gap:9px; margin-top:12px; }
#workspace-settings-dialog output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#workspace-settings-dialog output.bad { color:var(--hot); }
#workspace-settings-dialog output:not(:empty) { margin-top:6px; }
#workspace-chat-settings label { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:baseline; gap:6px 12px; padding:6px 0; border-top:1px solid var(--rule); font-size:calc(13px * var(--font-scale)); }
#workspace-chat-settings input { width:8.5ch; padding:4px; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; }
#workspace-chat-settings input[name=foldTokens] { width:10ch; }
#workspace-chat-settings label > span:last-child { color:var(--mute); }
${SUBSCRIPTIONS_CSS}.workspace-subscription-list label { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:6px 0; border-top:1px solid var(--rule); }
.workspace-subscription-list select { max-width:65%; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; padding:3px 6px; }
#workspace-subscriptions + output + button { margin-top:8px; }
@media (max-width:480px) {
  #workspace-settings-dialog { padding:16px; }
  .workspace-toolbar { gap:4px; }
  nav.project-top:has(.workspace-location:not([hidden])) { flex-wrap:wrap; row-gap:4px; }
  .workspace-location { order:1; flex:1 0 100%; margin:0; }
}
`;

const WORKSPACE_SETTINGS_HEAD = `
const workspaceSettingsButton = document.getElementById("open-workspace-settings");
const workspaceSettingsDialog = document.getElementById("workspace-settings-dialog");
const workspaceProvider = document.getElementById("workspace-provider");
const workspaceProviderStatus = document.getElementById("workspace-provider-status");
const workspaceModelTools = document.getElementById("workspace-model-tools");
const workspaceChatSettings = document.getElementById("workspace-chat-settings");
const workspaceApi = "/api/rays/" + encodeURIComponent(RAY);
let workspaceConnection;
function workspaceStatus(text, error = false) {
  workspaceProviderStatus.textContent = text;
  workspaceProviderStatus.classList.toggle("bad", error);
}
let workspaceConnectionChoice = "";
function drawWorkspaceConnection(connection) {
  workspaceConnection = connection;
  workspaceModelTools.hidden = !connection.provider;
  workspaceConnectionChoice = !connection.provider ? "" : connection.provider === "claude" ? "claude" : "direct";
  renderWorkspaceConnection();
}
function drawWorkspaceConnectionAction() {
  workspaceConnectionChoice = workspaceProvider.querySelector('input:checked')?.value || workspaceConnectionChoice;
  renderWorkspaceConnection();
}
function renderWorkspaceConnection() {
  const { active, connected, email, provider, local } = workspaceConnection;
  if (!provider) { tradRender(h("a", { href:"/board/connect" }, "Connect an AI account"), workspaceProvider); return; }
  const choice = workspaceConnectionChoice;
  const option = (value, name, note) => h("label", { key:value, class:"workspace-connection-choice" },
    h("input", { key:"input", type:"radio", name:"workspace-connection", value, checked:choice === value }),
    h("span", { key:"text" }, h("strong", { key:"name" }, name), h("small", { key:"note" }, note)));
  const button = (action, label, quiet) => h("button", { key:"action:" + action, type:"button", class:quiet ? "quiet" : "primary", "data-connection-action":action }, label);
  let action = [];
  if (choice === "claude") action = provider === "claude" ? [] : [button("claude", "Switch to Claude")];
  else action = [provider === "codex" && !active ? h("p", { key:"legacy" }, "This workspace still sends its ChatGPT calls through the Codex program. Move it to the board's own ChatGPT connection here.") : null, h("p", { key:"about" }, connected && email ? "Authorized as " + email + "." : "Authorize Apetown once to use your existing ChatGPT plan."),
    active ? (local ? button("connect", "Reauthorize", true) : null) :
      !connected && !local ? h("p", { key:"host" }, "Open the board on the host computer to authorize ChatGPT.") :
      button(connected ? "direct" : "connect", connected ? "Switch to ChatGPT" : "Authorize Apetown")];
  tradRender(h("div", { style:"display:contents" },
    h("fieldset", { key:"options", class:"workspace-connection-options", "aria-label":"Workspace model connection" },
      option("claude", "Claude", provider === "claude" ? "Current connection" : "Uses the Claude Code sign-in on this computer."),
      option("direct", "ChatGPT", active ? "Current connection" : "The board talks to OpenAI itself on your ChatGPT plan and shows each model request.")),
    h("div", { key:"action", class:"workspace-connection-action" }, action)), workspaceProvider);
}
// Owner 10 Dec: each workspace picks the subscription its agents use; without a pick it follows the board default.
const workspaceSubscriptions = document.getElementById("workspace-subscriptions");
const workspaceSubscriptionsStatus = document.getElementById("workspace-subscriptions-status");
const workspaceSubscriptionNames = { claude:"Claude", codex:"ChatGPT" };
let workspaceSubscriptionData = null;
function workspaceSubscriptionsNote(text, error = false) {
  workspaceSubscriptionsStatus.textContent = text;
  workspaceSubscriptionsStatus.classList.toggle("bad", error);
}
function drawWorkspaceSubscriptions() {
  const d = workspaceSubscriptionData;
  if (!d) { tradRender(h("p", { class:"mute" }, "Loading subscriptions…"), workspaceSubscriptions); return; }
  const choice = d.choice || {};
  tradRender(h("div", { class:"workspace-subscription-list" }, (d.signIn || []).map(provider => {
    const name = workspaceSubscriptionNames[provider] || provider;
    const rows = (d.accounts || []).filter(a => a.provider === provider);
    const base = rows.find(a => a.active), own = choice[provider] || "";
    return h("label", { key:provider }, h("span", { key:"name" }, name),
      h("select", { key:"pick", "data-workspace-subscription":provider, "aria-label":name + " subscription for this workspace", disabled:typeof P !== "undefined" && P?.editEnabled === false ? true : undefined },
        h("option", { key:"default", value:"" }, "Board default" + (base ? " (" + base.label + ")" : "")),
        rows.filter(a => a.signedIn || a.id === own).map(a => h("option", { key:"account:" + a.id, value:a.id }, a.label + (a.plan ? " · " + a.plan : "")))));
  })), workspaceSubscriptions);
  for (const select of workspaceSubscriptions.querySelectorAll("select")) select.value = choice[select.dataset.workspaceSubscription] || "";
}
async function loadWorkspaceSubscriptions() {
  try {
    const r = await fetch("/api/board/subscriptions?workspace=" + encodeURIComponent(RAY), { cache:"no-store" });
    if (!r.ok) throw Error("Could not load the subscriptions.");
    workspaceSubscriptionData = await r.json();
    drawWorkspaceSubscriptions();
  } catch (error) { tradRender(null, workspaceSubscriptions); workspaceSubscriptionsNote("Could not load the subscriptions.", true); }
}
workspaceSubscriptions.addEventListener("change", async e => {
  const select = e.target.closest && e.target.closest("select[data-workspace-subscription]");
  if (!select) return;
  const account = select.value;
  select.disabled = true; workspaceSubscriptionsNote("Saving…");
  try {
    workspaceSubscriptionData = await subscriptionPost({ action:"use", provider:select.dataset.workspaceSubscription, account, workspace:RAY });
    workspaceSubscriptionsNote(account ? "This workspace's agents use it from their next reply." : "This workspace follows the board default.");
    if (typeof refreshSubscriptionQuota === "function") refreshSubscriptionQuota();
  } catch (error) { workspaceSubscriptionsNote(error.message, true); }
  finally { select.disabled = false; drawWorkspaceSubscriptions(); }
});
function openWorkspaceSettings(outcome) {
  if (workspaceSettingsDialog.open) return;
  document.getElementById("workspace-settings-name").textContent = document.getElementById("pick-name").textContent || RAY;
  workspaceProvider.textContent = "Loading connection…";
  workspaceStatus("");
  workspaceModelTools.hidden = true;
  const controls = workspaceChatSettings.querySelectorAll("input");
  for (const input of controls) input.disabled = true;
  const feedback = workspaceChatSettings.querySelector("output");
  feedback.textContent = "";
  feedback.classList.remove("bad");
  workspaceSettingsDialog.showModal();
  workspaceSubscriptionData = null; drawWorkspaceSubscriptions(); workspaceSubscriptionsNote(""); void loadWorkspaceSubscriptions();
  fetch(workspaceApi + "/chatgpt-plan", { cache:"no-store" }).then(async r => {
    if (!r.ok) throw Error(r.status === 403 ? "Open the board on the computer running Apetown to change the model connection." : "Could not load the model connection.");
    if (!workspaceSettingsDialog.open) return;
    drawWorkspaceConnection(await r.json());
    if (outcome === "connected" && workspaceConnection.provider) {
      workspaceProvider.querySelector('input[value=direct]').checked = true;
      drawWorkspaceConnectionAction();
      workspaceStatus("Apetown is authorized. Select Switch to ChatGPT when this workspace is idle.");
    } else if (outcome === "direct") workspaceStatus("ChatGPT is active in this workspace.");
    else if (outcome === "codex") workspaceStatus("This workspace is using the Codex sign-in.");
    else if (outcome === "claude") workspaceStatus("Claude is active in this workspace.");
  }).catch(error => { tradRender(null, workspaceProvider); workspaceStatus(error.message, true); });
  fetch(workspaceApi + "/settings", { cache:"no-store" }).then(async r => {
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "Could not load the chat limits.");
    for (const input of controls) { input.value = data[input.name]; input.disabled = P?.editEnabled === false; }
  }).catch(error => { feedback.textContent = error.message; feedback.classList.add("bad"); });
}
function restoreWorkspaceSettings() {
  const url = new URL(location.href);
  if (url.searchParams.get("workspaceSettings") !== "1") return;
  const outcome = url.searchParams.get("gpt");
  url.searchParams.delete("workspaceSettings");
  url.searchParams.delete("gpt");
  history.replaceState(history.state, "", url);
  openWorkspaceSettings(outcome);
}
`;

/** The subscriptions list with sign-in: needs h, tradRender, withPageToken and the #board-subscriptions elements. */
export const SUBSCRIPTIONS_CLIENT = `
// Owner 10 Dec: sign in to Claude or ChatGPT subscriptions from the board (no terminal), keep several side by side,
// and choose the one the agents use. Drawn with the TradJS renderer.
const subscriptionsBox = document.getElementById("board-subscriptions");
const subscriptionsStatus = document.getElementById("board-subscriptions-status");
const subscriptionNames = { claude:"Claude", codex:"ChatGPT" };
let subscriptions = null, subscriptionSignIn = null, subscriptionBusy = false, subscriptionPoll = 0;
function subscriptionsNote(text, error = false) {
  subscriptionsStatus.textContent = text;
  subscriptionsStatus.classList.toggle("bad", error);
}
async function subscriptionPost(body) {
  const r = await withPageToken("/api/board/subscriptions", JSON.stringify(body), AbortSignal.timeout(120000));
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(data.error || "Could not update the subscriptions.");
  return data;
}
function drawSubscriptions() {
  if (!subscriptions) { tradRender(h("p", { class:"mute" }, "Loading subscriptions…"), subscriptionsBox); return; }
  const signIn = subscriptionSignIn, off = subscriptionBusy || signIn ? true : undefined;
  tradRender(h("div", { class:"subscription-groups" }, (subscriptions.signIn || []).map(provider => {
    const name = subscriptionNames[provider] || provider;
    const rows = (subscriptions.accounts || []).filter(a => a.provider === provider);
    return h("div", { key:provider, class:"subscription-group" },
      h("strong", { key:"name" }, name),
      rows.map(a => h("div", { key:"account:" + a.id, class:"subscription-row" + (a.active ? " active" : "") },
        h("span", { key:"label", class:"subscription-label", "data-no-translate":"" }, a.label,
          a.plan ? h("small", { key:"plan" }, " · " + a.plan) : null,
          a.signedIn ? null : h("small", { key:"out" }, " · signed out")),
        !a.signedIn ? h("button", { key:"signin", type:"button", class:"quiet", disabled:off, onClick:() => beginSubscriptionSignIn(provider, a.id) }, "Sign in") :
          a.active ? h("span", { key:"use", class:"subscription-in-use" }, "Board default") :
          h("button", { key:"use", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"use", provider, account:a.id }, a.label + " is now the board default.") }, "Make default"),
        a.own ? null : h("button", { key:"remove", type:"button", class:"quiet", disabled:off, onClick:() => subscriptionAction({ action:"remove", provider, account:a.id }, "Removed " + a.label + ".") }, "Remove"))),
      h("button", { key:"add", type:"button", class:"quiet", disabled:off, onClick:() => beginSubscriptionSignIn(provider, "") }, "Add a " + name + " subscription"),
      signIn && signIn.provider === provider ? h("div", { key:"signin", class:"subscription-signin" },
        h("p", { key:"how" }, signIn.opensHere ? "The " + name + " sign-in page opened in the browser on this computer. Finish there; this window follows along." :
          "Open the " + name + " sign-in page, approve, then paste the code it shows."),
        h("a", { key:"link", href:signIn.url, target:"_blank", rel:"noopener" }, "Open the sign-in page"),
        signIn.takesCode ? h("form", { key:"code", onSubmit:e => { e.preventDefault(); sendSubscriptionCode(e.target.closest("form").querySelector("input")); } },
          h("input", { key:"input", name:"code", autocomplete:"off", placeholder:signIn.opensHere ? "Only if the page shows a code" : "Code from the sign-in page", "aria-label":"Code from the sign-in page" }),
          h("button", { key:"send", type:"submit" }, "Submit code")) : null,
        h("button", { key:"cancel", type:"button", class:"quiet", onClick:() => { void subscriptionPost({ action:"cancel", attempt:signIn.attempt }).catch(() => {}); } }, "Cancel")) : null);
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
  try { subscriptions = await subscriptionPost(body); subscriptionsNote(done); if (typeof refreshSubscriptionQuota === "function") refreshSubscriptionQuota(); }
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
`;

const WORKSPACE_SETTINGS_REST = `
// Owner 10 Dec: one switch in the top bar lists every connected Claude and ChatGPT subscription. Picking one makes this
// workspace's agents use it, with that provider's models; the last entry opens the sign-in window.
const subscriptionSwitch = document.getElementById("workspace-subscription-switch");
let subscriptionSwitchValue = "", subscriptionSwitchProvider = "";
async function loadSubscriptionSwitch() {
  if (!subscriptionSwitch) return;
  try {
    const [list, connection] = await Promise.all([
      fetch("/api/board/subscriptions?workspace=" + encodeURIComponent(RAY), { cache:"no-store" }).then(r => r.ok ? r.json() : null),
      fetch(workspaceApi + "/chatgpt-plan", { cache:"no-store" }).then(r => r.ok ? r.json() : null)]);
    if (!list || !connection || !connection.provider) return;
    const names = { claude:"Claude", codex:"ChatGPT" };
    subscriptionSwitchProvider = connection.provider;
    const groups = (list.signIn || []).map(provider => {
      const rows = (list.accounts || []).filter(a => a.provider === provider && (a.signedIn || a.inUse));
      if (!rows.length) return null;
      const group = document.createElement("optgroup");
      group.label = names[provider] || provider;
      group.append(...rows.map(a => new Option(a.label + (a.plan ? " · " + a.plan : ""), provider + ":" + a.id)));
      return group;
    }).filter(Boolean);
    subscriptionSwitch.replaceChildren(...groups, new Option("Sign in to a new subscription…", "new"));
    const used = (list.accounts || []).find(a => a.provider === connection.provider && a.inUse);
    subscriptionSwitchValue = used ? used.provider + ":" + used.id : "";
    subscriptionSwitch.value = subscriptionSwitchValue;
    subscriptionSwitch.parentElement.hidden = false;
    subscriptionSwitch.disabled = typeof P !== "undefined" && P?.editEnabled === false;
  } catch {}
}
subscriptionSwitch?.addEventListener("change", async () => {
  const value = subscriptionSwitch.value;
  if (value === "new") { subscriptionSwitch.value = subscriptionSwitchValue; openSubscriptions(); return; }
  const cut = value.indexOf(":"), provider = value.slice(0, cut), account = value.slice(cut + 1);
  subscriptionSwitch.disabled = true;
  try {
    await subscriptionPost({ action:"use", provider, account, workspace:RAY });
    if (provider !== subscriptionSwitchProvider) {
      const r = await withPageToken(workspaceApi + "/chatgpt-plan", JSON.stringify({ action:provider === "claude" ? "claude" : "direct" }), AbortSignal.timeout(60000));
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(body.error || "Could not switch this workspace's models.");
      location.reload();
      return;
    }
    subscriptionSwitchValue = value;
    if (typeof refreshSubscriptionQuota === "function") refreshSubscriptionQuota();
  } catch (error) { alert(error.message); await loadSubscriptionSwitch(); }
  finally { subscriptionSwitch.disabled = false; }
});
void loadSubscriptionSwitch();
// Owner 10 Dec: People, next to Services and Settings: add a person by name and send them their own link.
const peopleDialog = document.getElementById("people-dialog");
const peopleList = document.getElementById("people-list");
const peopleStatus = document.getElementById("people-status");
const peopleForm = document.getElementById("people-add");
let peopleData = null;
function peopleNote(text, error = false) { peopleStatus.textContent = text; peopleStatus.classList.toggle("bad", error); }
function drawPeople() {
  const d = peopleData;
  if (!d) { tradRender(h("p", { class:"mute" }, "Loading people…"), peopleList); return; }
  const where = !d.host ? "Tailscale is not running on this computer, so the links have no address yet."
    : !d.served ? "This board is not served on its Tailscale address yet, so the links will not open for other people."
    : d.public?.on ? (d.public.reachable ? "The links open from any network. Anyone who holds a link can read this workspace and write to its agents." : "Public links are on, but Tailscale is not publishing the board yet. Switch them off and on again.")
    : "The links open only for people on your Tailscale network.";
  tradRender(h("div", { class:"people-rows" },
    h("p", { key:"where", class:"mute" }, where),
    d.host ? h("button", { key:"public", type:"button", class:"quiet", id:"people-public", onClick:() => changePeople({ action:"public", on:!d.public?.on }, d.public?.on ? "Public links are off. Copy the links again: their address changed." : "Public links are on. Copy the links again: their address changed.") }, d.public?.on ? "Make the links private again" : "Let the links open from any network") : null,
    d.people.length ? null : h("p", { key:"none", class:"mute" }, "Nobody is added yet."),
    d.people.map(p => h("div", { key:"person:" + p.id, class:"people-row" },
      h("strong", { key:"name", "data-no-translate":"" }, p.name),
      h("button", { key:"copy", type:"button", class:"quiet", onClick:() => copyPersonLink(p) }, "Copy link"),
      h("button", { key:"remove", type:"button", class:"quiet", onClick:() => changePeople({ action:"remove", id:p.id }, "Removed " + p.name + ". Their link no longer works.") }, "Remove"),
      h("code", { key:"link", "data-no-translate":"" }, p.link || p.path)))), peopleList);
}
async function copyPersonLink(p) {
  if (!p.link) { peopleNote("This link has no address yet: Tailscale is not running on this computer.", true); return; }
  try { await navigator.clipboard.writeText(p.link); peopleNote("Copied the link for " + p.name + "."); }
  catch { peopleNote("Select the link under the name and copy it."); }
}
async function loadPeople() {
  try {
    const r = await fetch(workspaceApi + "/people", { cache:"no-store" });
    if (!r.ok) throw Error(r.status === 403 || r.status === 404 ? "Only the workspace owner manages people." : "Could not load the people.");
    peopleData = await r.json(); drawPeople();
  } catch (error) { tradRender(null, peopleList); peopleNote(error.message, true); }
}
async function changePeople(body, done) {
  peopleNote("Saving…");
  try {
    const r = await withPageToken(workspaceApi + "/people", JSON.stringify(body), AbortSignal.timeout(20000));
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Error(data.error || "Could not update the people.");
    peopleData = data; drawPeople(); peopleNote(done);
    return true;
  } catch (error) { peopleNote(error.message, true); return false; }
}
peopleForm.addEventListener("submit", async e => {
  e.preventDefault();
  const input = peopleForm.elements.name, name = input.value.trim();
  if (name && await changePeople({ action:"add", name }, "Added " + name + ". Copy their link and send it to them.")) input.value = "";
});
peopleDialog.querySelector("[data-close]").onclick = () => peopleDialog.close();
document.getElementById("open-workspace-people")?.addEventListener("click", () => {
  peopleData = null; drawPeople(); peopleNote(""); void loadPeople();
  if (!peopleDialog.open) peopleDialog.showModal();
});
// Owner 10 Dec: the workspace's own repository (private: documents, decisions, plans) has its own window.
const repoDialog = document.getElementById("workspace-repo-dialog");
const repoBody = document.getElementById("workspace-repo-body");
let workspaceRepo = null, workspaceRepoError = "";
function drawWorkspaceRepo() {
  const r = workspaceRepo;
  if (!r) { tradRender(h("p", { class: workspaceRepoError ? "bad" : "mute" }, workspaceRepoError || "Loading the repository…"), repoBody); return; }
  const fact = (label, value) => h("div", { key:"fact:" + label, class:"repo-fact" }, h("span", null, label), h("code", { title:String(value), "data-no-translate":"" }, String(value)));
  tradRender(h("div", { class:"workspace-repo" },
    h("div", { key:"facts", class:"repo-facts" }, fact("Folder", r.path), fact("Remote", r.remote || "None: it stays on this computer"), r.branch ? fact("Branch", r.branch) : null,
      fact("Changes", r.dirty ? r.dirty + " uncommitted file" + (r.dirty === 1 ? "" : "s") : "None uncommitted")),
    r.error ? h("p", { key:"error", class:"bad" }, String(r.error)) : null,
    r.commits.length ? h("ul", { key:"commits", class:"detail-list" }, r.commits.map(c => h("li", { key:"commit:" + c.hash, class:"detail-row" },
      h("a", { key:"subject", href:"/board/diff?" + new URLSearchParams({ ray:RAY, hash:c.hash }).toString(), target:"_blank", rel:"noopener", title:c.hash }, String(c.subject)),
      h("small", { key:"date" }, new Date(c.at).toLocaleDateString([], { month:"short", day:"numeric" }))))) : h("p", { key:"none", class:"mute" }, "No commits yet."),
    r.more ? h("button", { key:"more", type:"button", class:"quiet", onClick:() => loadWorkspaceRepo(r.commits.length) }, "Load more") : null), repoBody);
}
async function loadWorkspaceRepo(skip = 0) {
  try {
    const r = await fetch(workspaceApi + "/repo?skip=" + skip, { cache:"no-store" });
    if (!r.ok) throw Error("Could not load the workspace repository.");
    const d = (await r.json()).repo;
    workspaceRepo = skip && workspaceRepo ? { ...workspaceRepo, commits:workspaceRepo.commits.concat(d.commits), more:d.more } : d;
    workspaceRepoError = "";
  } catch (error) { workspaceRepo = null; workspaceRepoError = error.message; }
  drawWorkspaceRepo();
}
repoDialog.querySelector("[data-close]").onclick = () => repoDialog.close();
document.getElementById("open-workspace-repo")?.addEventListener("click", () => {
  workspaceRepo = null; workspaceRepoError = ""; drawWorkspaceRepo(); void loadWorkspaceRepo();
  if (!repoDialog.open) repoDialog.showModal();
});
workspaceSettingsButton.onclick = () => openWorkspaceSettings();
// Owner 10 Dec: subscriptions have their own window, opened from the app settings and from a workspace's settings.
const subscriptionsDialog = document.getElementById("subscriptions-dialog");
function openSubscriptions() {
  subscriptions = null; drawSubscriptions(); subscriptionsNote(""); void loadSubscriptions();
  if (!subscriptionsDialog.open) subscriptionsDialog.showModal();
}
subscriptionsDialog.querySelector("[data-close]").onclick = () => subscriptionsDialog.close();
subscriptionsDialog.addEventListener("close", () => { if (workspaceSettingsDialog.open) void loadWorkspaceSubscriptions(); void loadSubscriptionSwitch(); });
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("[data-open-subscriptions]")) { e.preventDefault(); openSubscriptions(); } });
workspaceSettingsDialog.querySelector("[data-close]").onclick = () => workspaceSettingsDialog.close();
workspaceProvider.addEventListener("change", () => { workspaceStatus(""); drawWorkspaceConnectionAction(); });
workspaceProvider.addEventListener("click", async e => {
  const button = e.target.closest("[data-connection-action]");
  if (!button) return;
  const action = button.dataset.connectionAction, options = workspaceProvider.querySelector("fieldset");
  options.disabled = button.disabled = true;
  workspaceStatus(action === "connect" ? "Opening ChatGPT…" : action === "claude" ? "Checking Claude Code sign-in…" : "Switching connection…");
  try {
    const r = await withPageToken(workspaceApi + "/chatgpt-plan", JSON.stringify({ action }), AbortSignal.timeout(30000));
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "Could not update the connection.");
    if (data.url) { location.assign(data.url); return; }
    const url = new URL(location.href);
    url.searchParams.set("workspaceSettings", "1");
    url.searchParams.set("gpt", action);
    location.replace(url);
  } catch (error) {
    workspaceStatus(error.message, true);
    options.disabled = button.disabled = false;
  }
});
document.getElementById("workspace-refresh-models").onclick = async e => {
  const button = e.currentTarget, output = workspaceModelTools.querySelector("output");
  button.disabled = true;
  output.classList.remove("bad");
  output.textContent = "Refreshing…";
  try {
    const r = await withPageToken(workspaceApi + "/model", JSON.stringify({ refresh:true }), AbortSignal.timeout(30000));
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "Could not refresh the models.");
    output.textContent = (data.models || []).length + " models";
    workspaceModels = workspaceCatalog = undefined;
    parallelModel.removeAttribute("data-chat");
    if (activeChat) void loadParallelChat();
    else if (TASK_BOARD) { modelLoaded = false; ensureModel(); }
    else showPendingModel();
  } catch (error) { output.textContent = error.message; output.classList.add("bad"); }
  finally { button.disabled = false; }
};
workspaceChatSettings.onsubmit = e => e.preventDefault();
workspaceChatSettings.onchange = async e => {
  const input = e.target;
  if (input.disabled || !input.reportValidity()) return;
  const feedback = workspaceChatSettings.querySelector("output");
  input.disabled = true;
  feedback.classList.remove("bad");
  feedback.textContent = "Saving…";
  try {
    const data = await post(workspaceApi + "/settings", { [input.name]:Number(input.value) });
    input.value = data[input.name];
    feedback.textContent = "Saved";
  } catch (error) { feedback.textContent = error.message; feedback.classList.add("bad"); }
  finally { input.disabled = false; }
};
`;

export const WORKSPACE_SETTINGS_CLIENT = WORKSPACE_SETTINGS_HEAD + SUBSCRIPTIONS_CLIENT + WORKSPACE_SETTINGS_REST;
