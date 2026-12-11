import { REPLY_LANGUAGES } from "./harness/reply-language.ts";
import { MAX_TURN_MINUTES, MODEL_CALL_TIMEOUT_MS } from "./workspace-settings.ts";
import { CHECK_TIMEOUT_MS } from "./board-tasks.ts";
import { RUN_DEFAULT_S, RUN_MAX_S } from "./harness/tool-execution.ts";

export const WORKSPACE_SETTINGS_BUTTON = '<button type="button" id="open-workspace-settings" aria-label="Workspace settings" title="Workspace settings" aria-haspopup="dialog"><span aria-hidden="true">⚙</span></button>';

const REPLY_OPTIONS = Object.entries(REPLY_LANGUAGES).map(([code, label]) => '<option value="' + code + '">' + label + "</option>").join("");

export const WORKSPACE_SETTINGS_DIALOG = `<dialog id="workspace-settings-dialog" aria-labelledby="workspace-settings-heading">
<header class="workspace-settings-header"><div><h2 id="workspace-settings-heading">Workspace settings</h2><code id="workspace-settings-location" aria-label="Workspace folder" data-no-translate hidden></code></div><button type="button" data-close aria-label="Close workspace settings">×</button></header>
<div class="workspace-folder-tabs" role="tablist" aria-label="Workspace settings">
<button id="settings-general-tab" type="button" role="tab" data-settings-tab="general" aria-controls="settings-general" aria-selected="true">General</button>
<button id="settings-subscriptions-tab" type="button" role="tab" data-settings-tab="subscriptions" aria-controls="settings-subscriptions" aria-selected="false" tabindex="-1">Subscriptions</button>
<button id="settings-chat-tab" type="button" role="tab" data-settings-tab="chat" aria-controls="settings-chat" aria-selected="false" tabindex="-1">Chat</button>
<button id="settings-sharing-tab" type="button" role="tab" data-settings-tab="sharing" aria-controls="settings-sharing" aria-selected="false" tabindex="-1">Sharing</button>
</div>
<section id="settings-general" role="tabpanel" aria-labelledby="settings-general-tab">
  <div class="settings-fields">
  <label class="settings-field"><span>Workspace name</span><input id="workspace-name-input" maxlength="80" autocomplete="off" data-no-translate></label>
  <label class="settings-field"><span>Agents reply in<small>The language of replies, decisions and summaries.</small></span><select id="workspace-reply-language" data-no-translate><option value="">Not set</option>${REPLY_OPTIONS}</select></label>

  <!-- DICTATION -->
  </div>
  <output id="workspace-general-status" role="status"></output>
</section>
<section id="settings-subscriptions" role="tabpanel" aria-labelledby="settings-subscriptions-tab" hidden>
  <p class="mute">Pick the subscription this workspace's agents use. It applies from their next reply.</p>
  <div id="workspace-provider" hidden></div>
  <div id="workspace-subscriptions"></div>
  <output id="workspace-subscriptions-status" role="status"></output>
  <output id="workspace-provider-status" role="status"></output>
  <div id="workspace-model-tools" hidden><button type="button" class="quiet" id="workspace-refresh-models">Refresh models</button><output role="status"></output></div>
  <div class="settings-manage"><button type="button" data-open-subscriptions>Manage subscriptions</button><span class="mute">Sign in to another account, sign out, or change the board default.</span></div>
</section>
<section id="settings-sharing" role="tabpanel" aria-labelledby="settings-sharing-tab" hidden>
<form id="invite-address-form"><div class="settings-fields">
  <label class="settings-field"><span>Address for invite links<small>The address people open to accept an invite, for example gberlian.arpeh.xyz. One address serves every workspace on this board.</small></span><input type="text" name="address" spellcheck="false" autocomplete="off" data-no-translate></label>
</div><output role="status"></output></form>
</section>
<section id="settings-chat" role="tabpanel" aria-labelledby="settings-chat-tab" hidden>
<form id="workspace-chat-settings">
  <h3>Chat memory</h3>
  <label><span>Summarise older turns when the chat passes<small>Older turns shrink to one line each.</small></span><span class="setting-value"><input type="number" name="foldTokens" min="2000" max="400000" step="1000" aria-label="Fold old chat turns past this many tokens"><i>tokens</i></span></label>
  <label><span>Recent turns always kept in full</span><span class="setting-value"><input type="number" name="keepTurns" min="1" max="100"><i>turns</i></span></label>
  <label><span>Shrink earlier tool output during a turn at<small>Share of the model's context window.</small></span><span class="setting-value"><input type="number" name="foldPercent" min="50" max="99" aria-label="Fold during a turn at this percent of the model’s window"><i>%</i></span></label>
  <h3>Turn limits</h3>
  <label><span>Steps an agent may take in one turn</span><span class="setting-value"><input type="number" name="maxSteps" min="1" max="500"><i>steps</i></span></label>
  <label><span>Turn deadline<small id="turn-deadline-hint">0 means no deadline. Applies to new turns.</small></span><span class="setting-value"><input type="number" name="maxTurnMinutes" min="0" max="${MAX_TURN_MINUTES}" required aria-describedby="turn-deadline-hint"><i>min</i></span></label>
  <label><span>Ask the agent to reply after steps without a file change<small>0 means never.</small></span><span class="setting-value"><input type="number" name="noProgressSteps" min="0" max="500"><i>steps</i></span></label>
  <output role="status"></output>
  <p class="mute settings-footnote">Fixed limits: a model response that sends nothing for ${MODEL_CALL_TIMEOUT_MS / 60_000} min is stopped · a shell command ${RUN_DEFAULT_S} s by default, up to ${RUN_MAX_S / 60} min · a requirement check ${CHECK_TIMEOUT_MS / 1000} s.</p>
</form>
</section>
</dialog>
<dialog id="subscriptions-dialog" aria-labelledby="subscriptions-heading">
<header class="workspace-settings-header"><div><h2 id="subscriptions-heading">Subscriptions</h2><p>Every workspace uses the one marked Board default, unless it picked its own in its settings.</p></div><button type="button" data-close aria-label="Close subscriptions">\u00D7</button></header>
<div id="board-subscriptions"></div>
<output id="board-subscriptions-status" role="status"></output>
</dialog>
<dialog id="workspace-repo-dialog" aria-labelledby="workspace-repo-heading">
<header class="workspace-settings-header"><div><h2 id="workspace-repo-heading">Workspace folder</h2><code id="workspace-folder-path" data-no-translate></code></div><button type="button" data-close aria-label="Close workspace folder">×</button></header>
<div class="workspace-folder-tabs" role="tablist" aria-label="Workspace folder">
<button id="folder-repo-tab" type="button" role="tab" data-folder-tab="repo" aria-controls="workspace-repo-body" aria-selected="true">Repository</button>
<button id="folder-services-tab" type="button" role="tab" data-folder-tab="services" aria-controls="workspace-services-body" aria-selected="false" tabindex="-1">Services</button>
<button id="folder-people-tab" type="button" role="tab" data-folder-tab="people" aria-controls="workspace-people-body" aria-selected="false" tabindex="-1">People</button>
</div>
<section id="workspace-repo-body" role="tabpanel" aria-labelledby="folder-repo-tab"></section>
<section id="workspace-services-body" role="tabpanel" aria-labelledby="folder-services-tab" hidden></section>
<section id="workspace-people-body" role="tabpanel" aria-labelledby="folder-people-tab" hidden>
<p class="mute">Invite someone to work in this workspace under their name.</p>
<div class="people-permissions"><div><strong>Everyone you invite can</strong><span>Read the board, chats, message logs, documents and services</span><span>Write to the agents and switch the chat model</span><span>Answer decisions</span></div><div><strong>Only you can</strong><span>Change settings, subscriptions and people</span><span>Edit requirements, documents and the Result</span><span>Stop, reset or delete chat messages</span></div></div>
<form id="people-add"><input name="name" maxlength="60" required autocomplete="off" placeholder="Name, for example Oleg" aria-label="Name of the person"><button type="submit" class="primary-action">Add person</button></form>
<div id="people-list"></div>
<output id="people-status" role="status"></output>
</section>
</dialog>`;

export const SUBSCRIPTIONS_CSS = `.subscription-group { display:grid; gap:5px; margin:0 0 12px; }
.subscription-group > button { justify-self:start; }
.subscription-row { display:flex; gap:12px; align-items:center; border:1px solid var(--rule); border-radius:8px; padding:10px 12px; background:var(--ink); color:var(--text); }
.subscription-row.active { border-color:var(--done); }
.subscription-label { flex:1; min-width:0; display:grid; gap:2px; overflow-wrap:anywhere; }
.subscription-label strong { font-weight:600; }
.subscription-group > strong { color:var(--mute); font-size:calc(12px * var(--font-scale)); text-transform:uppercase; letter-spacing:.05em; margin-top:6px; }
.subscription-row button, .subscription-group > button { padding:5px 11px; border-radius:6px; white-space:nowrap; }
.subscription-label small { color:var(--mute); }
.subscription-in-use { color:var(--done); font-weight:600; font-size:calc(12px * var(--font-scale)); white-space:nowrap; }
.subscription-signin { display:grid; gap:7px; justify-items:start; border:1px dashed var(--rule); border-radius:6px; padding:9px 11px; }
.subscription-signin p { margin:0; color:var(--mute); }
.subscription-signin form { display:flex; gap:6px; width:100%; }
.subscription-signin input { flex:1; min-width:0; }
#board-subscriptions-status.bad { color:var(--bad, #d66); }
`;

export const WORKSPACE_SETTINGS_CSS = `
#people-add { display:flex; gap:8px; margin:16px 0 12px; }
#workspace-repo-dialog { width:min(640px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#workspace-repo-dialog { min-height:min(400px,75dvh); width:min(680px,calc(100vw - 24px)); }
#workspace-folder-path { display:block; color:var(--mute); overflow-wrap:anywhere; }
.workspace-folder-tabs { display:flex; gap:16px; border-bottom:1px solid var(--rule); margin-bottom:16px; }
.workspace-folder-tabs button { padding:8px 3px; color:var(--mute); background:transparent; border:0; border-radius:0; border-bottom:2px solid transparent; }
.workspace-folder-tabs button[aria-selected=true] { color:var(--text); border-bottom-color:var(--done); }
.workspace-repo .detail-row { min-height:32px; }
.workspace-repo h3 { margin:16px 0 4px; }
#workspace-settings-name :is(.inline-input,.inline-value) { font:inherit; color:inherit; }
#workspace-repo-body { margin-top:16px; }
#people-add input { flex:1; min-width:0; }
.people-row { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:4px 8px; align-items:center; padding:8px 0; border-top:1px solid var(--line, rgba(128,128,128,.3)); }
.people-row code { grid-column:1 / -1; overflow-wrap:anywhere; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
#workspace-people-body output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.turn-by { display:block; margin:0 0 2px; font-size:calc(11px * var(--font-scale)); font-weight:600; color:var(--mute); }
#subscriptions-dialog { width:min(510px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#subscriptions-dialog #board-subscriptions { margin-top:16px; }
#subscriptions-dialog output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#subscriptions-dialog output:not(:empty) { margin-top:6px; }
.workspace-toolbar { display:flex; flex:none; gap:6px; align-items:center; margin-inline-start:auto; }
.workspace-location { font-family:monospace; background:transparent; border:0; min-width:0; margin-inline-start:auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.workspace-location, #workspace-settings-location { color:var(--mute); font-size:calc(12px * var(--font-scale)); }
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
${SUBSCRIPTIONS_CSS}.workspace-subscription-list { display:grid; gap:8px; margin-top:12px; }
.subscription-pick { cursor:pointer; margin:0; font-size:inherit; }
.subscription-row.signed-out { opacity:.65; }
.subscription-pick input { accent-color:var(--done); margin:0; flex:none; width:auto; }
.subscription-add { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:6px; }
.subscription-add .subscription-signin { flex:1; }
#workspace-settings-dialog { width:min(560px,calc(100vw - 24px)); min-height:min(420px,75dvh); }
#workspace-settings-dialog .workspace-folder-tabs { margin-top:14px; }
#settings-subscriptions > button, #workspace-model-tools { margin-top:12px; }
:is(#workspace-settings-dialog,#workspace-repo-dialog,#subscriptions-dialog) button:not([role=tab]):not([data-close]) { padding:5px 11px; border-radius:6px; }
.primary-action { background:var(--done); border-color:var(--done); color:var(--ink); font-weight:600; }
.settings-manage { display:flex; flex-wrap:wrap; gap:8px 12px; align-items:center; margin-top:16px; padding-top:14px; border-top:1px solid var(--rule); }
.settings-manage span { flex:1; min-width:180px; font-size:calc(12px * var(--font-scale)); }
#workspace-settings-dialog :is(.settings-field,#chat-dictation-language-label) { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,220px); align-items:center; gap:12px; margin:0; padding:11px 0; border-bottom:1px solid var(--rule); color:var(--text); font-size:calc(13px * var(--font-scale)); }
#workspace-settings-dialog .settings-field small { display:block; color:var(--mute); margin-top:2px; }
#workspace-settings-dialog :is(.settings-field,#chat-dictation-language-label) :is(input,select) { width:100%; box-sizing:border-box; min-height:32px; padding:5px 8px; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:6px; font:inherit; }
#workspace-settings-dialog .settings-field input { cursor:text; }
#workspace-chat-settings h3:first-child { margin-top:4px; }
#workspace-chat-settings label { grid-template-columns:minmax(0,1fr) 128px; align-items:center; margin:0; padding:10px 0; border-top:0; border-bottom:1px solid var(--rule); color:var(--text); }
#workspace-chat-settings label small { display:block; color:var(--mute); margin-top:2px; }
#workspace-chat-settings .setting-value { display:flex; align-items:center; gap:7px; }
#workspace-chat-settings .setting-value input, #workspace-chat-settings input[name=foldTokens] { width:74px; flex:none; box-sizing:border-box; text-align:right; padding:5px 7px; border-radius:6px; }
#workspace-chat-settings .setting-value i { font-style:normal; color:var(--mute); }
#workspace-chat-settings .settings-footnote { margin:12px 0 0; font-size:calc(12px * var(--font-scale)); }
#workspace-repo-dialog .repo-facts { display:grid; margin:0 0 6px; border:1px solid var(--rule); border-radius:8px; background:var(--ink); }
#workspace-repo-dialog .repo-fact { display:grid; grid-template-columns:130px minmax(0,1fr); gap:12px; padding:9px 12px; align-items:baseline; }
#workspace-repo-dialog .repo-fact + .repo-fact { border-top:1px solid var(--rule); }
#workspace-repo-dialog .repo-fact span { color:var(--mute); }
#workspace-repo-dialog .repo-fact code { overflow-wrap:anywhere; }
#workspace-repo-dialog .detail-list { list-style:none; margin:0; padding:0; }
#workspace-repo-dialog .detail-row { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:baseline; gap:12px; padding:8px 0; border-bottom:1px solid var(--rule); }
#workspace-repo-dialog .detail-row code { color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#workspace-repo-dialog .detail-row a { color:var(--text); text-decoration:none; overflow-wrap:anywhere; }
#workspace-repo-dialog .detail-row a:hover { text-decoration:underline; }
#workspace-repo-dialog .detail-row small { color:var(--mute); white-space:nowrap; }
#workspace-services-body .board-service-group h3 { margin:0 0 4px; font-size:calc(12px * var(--font-scale)); text-transform:uppercase; letter-spacing:.05em; color:var(--mute); }
#workspace-services-body .srow { align-items:center; gap:12px; padding:9px 0; }
#workspace-services-body .srow .hs { order:-1; flex:none; min-width:70px; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
#workspace-services-body .srow.up .hs { color:var(--done); }
#workspace-services-body .srow.bad .hs { color:var(--hot); }
#workspace-services-body .srow .addr { font-family:monospace; font-size:calc(12px * var(--font-scale)); }
#workspace-people-body #people-add input { min-height:32px; box-sizing:border-box; }
.people-row { padding:10px 0; }
.people-who { display:grid; gap:2px; min-width:0; }
.people-who small { color:var(--mute); }
.people-permissions { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:8px 0 12px; padding:10px 12px; border:1px solid var(--rule); border-radius:8px; font-size:calc(13px * var(--font-scale)); } .people-permissions div { display:grid; gap:3px; align-content:start; } .people-permissions span { color:var(--mute); }
.people-row.joined .people-who small { color:var(--done); }
@media (max-width:480px) {
  #workspace-settings-dialog { padding:16px; }
  .workspace-toolbar { gap:4px; }
  .workspace-location { flex:0 1 auto; }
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
// Owner 11 Dec: General holds the name as a plain text field, the language agents reply in and the interface language.
const workspaceNameInput = document.getElementById("workspace-name-input");
const workspaceReplyLanguage = document.getElementById("workspace-reply-language");

const workspaceGeneralStatus = document.getElementById("workspace-general-status");
function workspaceGeneralNote(text, error = false) {
  workspaceGeneralStatus.textContent = text;
  workspaceGeneralStatus.classList.toggle("bad", error);
}
workspaceNameInput.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); workspaceNameInput.blur(); } };
workspaceNameInput.onchange = async () => {
  const value = workspaceNameInput.value.trim();
  workspaceGeneralNote("Saving…");
  try {
    await post(workspaceApi + "/settings", { displayName:value });
    const shown = value || RAY;
    if (P) P.name = shown;
    workspaceNameInput.value = shown;
    document.getElementById("pick-name").textContent = shown;
    if (typeof tabs === "function") void tabs();
    workspaceGeneralNote("Saved");
  } catch (error) { workspaceGeneralNote(error.message, true); }
};
workspaceReplyLanguage.onchange = async () => {
  workspaceGeneralNote("Saving…");
  try {
    const data = await post(workspaceApi + "/settings", { replyLanguage:workspaceReplyLanguage.value });
    workspaceReplyLanguage.value = data.replyLanguage || "";
    workspaceGeneralNote("Saved. Agents use it from their next reply.");
  } catch (error) { workspaceGeneralNote(error.message, true); }
};

let workspaceConnection;
function workspaceStatus(text, error = false) {
  workspaceProviderStatus.textContent = text;
  workspaceProviderStatus.classList.toggle("bad", error);
}
function drawWorkspaceConnection(connection) {
  workspaceConnection = connection;
  workspaceModelTools.hidden = !connection.provider;
  drawWorkspaceSubscriptions();
}
// Owner 11 Dec: one shared list of every connected subscription, Claude and ChatGPT together; adding one asks the provider.
// Owner 10 Dec: each workspace picks the subscription its agents use; without a pick it follows the board default.
const workspaceSubscriptions = document.getElementById("workspace-subscriptions");
const workspaceSubscriptionsStatus = document.getElementById("workspace-subscriptions-status");

let workspaceSubscriptionData = null;
function workspaceSubscriptionsNote(text, error = false) {
  workspaceSubscriptionsStatus.textContent = text;
  workspaceSubscriptionsStatus.classList.toggle("bad", error);
}
let workspaceSubscriptionBusy = false, workspaceAddOpen = false, workspaceHadSignIn = false;
function drawWorkspaceSubscriptions() {
  const d = workspaceSubscriptionData, c = workspaceConnection;
  if (!d || !c) { tradRender(h("p", { class:"mute" }, "Loading subscriptions…"), workspaceSubscriptions); return; }
  if (!c.provider) { tradRender(h("a", { href:"/board/connect" }, "Connect an AI account"), workspaceSubscriptions); return; }
  const locked = typeof P !== "undefined" && P?.editEnabled === false;
  const signIn = typeof subscriptionSignIn === "undefined" ? null : subscriptionSignIn;
  const off = locked || workspaceSubscriptionBusy || signIn ? true : undefined;
  const pick = (value, label, kind, note, on, extra) => h("label", { key:value, class:"subscription-row subscription-pick" + (on ? " active" : "") },
    h("input", { key:"pick", type:"radio", name:"workspace-subscription", value, "data-on":on ? "1" : "0", disabled:off, "aria-label":label + ", " + kind }),
    h("span", { key:"label", class:"subscription-label", "data-no-translate":"" }, h("strong", { key:"name" }, label), h("small", { key:"kind" }, kind + (note ? " · " + note : ""))),
    on ? h("span", { key:"use", class:"subscription-in-use" }, "In use") : null, extra || null);
  const rows = (d.accounts || []).filter(a => a.provider === "claude").map(a => {
    const on = c.provider === "claude" && !!a.inUse;
    if (!a.signedIn) return h("div", { key:"claude:" + a.id, class:"subscription-row signed-out" },
      h("span", { key:"label", class:"subscription-label", "data-no-translate":"" }, h("strong", { key:"name" }, a.label), h("small", { key:"kind" }, "Claude · signed out")));
    return pick("claude:" + a.id, a.label, "Claude", a.plan, on, null);
  });
  const legacy = c.provider === "codex" && !c.active;
  if (c.connected || c.provider !== "claude") rows.push(pick("chatgpt", c.email || "ChatGPT", "ChatGPT", legacy ? "through the Codex program" : "", c.provider !== "claude",
    legacy && c.local ? h("button", { key:"move", type:"button", class:"quiet", disabled:off, onClick:e => { e.preventDefault(); pickWorkspaceSubscription("chatgpt"); } }, "Move to the board's own connection") : null));
  tradRender(h("div", { class:"workspace-subscription-list" }, rows.length ? rows : h("p", { key:"none", class:"mute" }, "No subscription is connected yet. Use Manage subscriptions to sign in.")), workspaceSubscriptions);
  for (const input of workspaceSubscriptions.querySelectorAll("input[type=radio]")) input.checked = input.dataset.on === "1";
}
async function loadWorkspaceSubscriptions() {
  try {
    const r = await fetch("/api/board/subscriptions?workspace=" + encodeURIComponent(RAY), { cache:"no-store" });
    if (!r.ok) throw Error("Could not load the subscriptions.");
    workspaceSubscriptionData = await r.json();
    drawWorkspaceSubscriptions();
  } catch (error) { tradRender(null, workspaceSubscriptions); workspaceSubscriptionsNote("Could not load the subscriptions.", true); }
}
async function workspaceConnectionPost(action) {
  const r = await withPageToken(workspaceApi + "/chatgpt-plan", JSON.stringify({ action }), AbortSignal.timeout(30000));
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Could not update the connection.");
  if (data.url) { location.assign(data.url); return null; }
  workspaceConnection = data;
  workspaceModelTools.hidden = !data.provider;
  return data;
}
async function pickWorkspaceSubscription(value) {
  const at = value.indexOf(":"), kind = at < 0 ? value : value.slice(0, at), id = at < 0 ? "" : value.slice(at + 1);
  workspaceSubscriptionBusy = true; drawWorkspaceSubscriptions(); workspaceStatus(""); workspaceSubscriptionsNote("Saving…");
  try {
    if (kind === "claude") {
      workspaceSubscriptionData = await subscriptionPost({ action:"use", provider:"claude", account:id, workspace:RAY });
      if (workspaceConnection.provider !== "claude") {
        workspaceSubscriptionsNote("Checking the selected Claude subscription…");
        if (!await workspaceConnectionPost("claude")) return;
      }
      workspaceSubscriptionsNote("Claude answers the next message through this subscription.");
    } else {
      if (!await workspaceConnectionPost(workspaceConnection.connected ? "direct" : "connect")) return;
      workspaceSubscriptionsNote("ChatGPT answers the next message.");
    }
    refreshWorkspaceConnectionControls();
  } catch (error) { workspaceSubscriptionsNote(error.message, true); }
  finally { workspaceSubscriptionBusy = false; drawWorkspaceSubscriptions(); }
}
async function removeWorkspaceSubscription(a) {
  if (!confirm("Remove " + a.label + " from this board? Its sign-in is deleted for every workspace.")) return;
  workspaceSubscriptionBusy = true; drawWorkspaceSubscriptions(); workspaceSubscriptionsNote("Removing…");
  try { workspaceSubscriptionData = await subscriptionPost({ action:"remove", provider:"claude", account:a.id, workspace:RAY }); workspaceSubscriptionsNote("Removed " + a.label + "."); }
  catch (error) { workspaceSubscriptionsNote(error.message, true); }
  finally { workspaceSubscriptionBusy = false; drawWorkspaceSubscriptions(); }
}
workspaceSubscriptions.addEventListener("change", e => {
  const input = e.target.closest && e.target.closest("input[name=workspace-subscription]");
  if (input && input.checked) void pickWorkspaceSubscription(input.value);
});
workspaceSubscriptions.addEventListener("click", e => {
  const button = e.target.closest && e.target.closest("button");
  if (!button) return;
  if (button.id === "workspace-add-subscription") { workspaceAddOpen = true; drawWorkspaceSubscriptions(); }
  else if (button.hasAttribute("data-add-cancel")) { workspaceAddOpen = false; drawWorkspaceSubscriptions(); }
  else if (button.dataset.addProvider === "claude") { workspaceAddOpen = false; void beginSubscriptionSignIn("claude", ""); }
  else if (button.dataset.addProvider === "chatgpt") {
    workspaceAddOpen = false; workspaceSubscriptionsNote("Opening ChatGPT…");
    workspaceConnectionPost("connect").then(() => drawWorkspaceSubscriptions(), error => { workspaceSubscriptionsNote(error.message, true); drawWorkspaceSubscriptions(); });
  }
});
function afterSubscriptionsDraw() {
  if (!workspaceSettingsDialog.open) return;
  const now = !!subscriptionSignIn;
  if (workspaceHadSignIn && !now) { workspaceAddOpen = false; void loadWorkspaceSubscriptions(); }
  workspaceHadSignIn = now;
  drawWorkspaceSubscriptions();
}
function mirrorSubscriptionsNote(text, error) {
  if (workspaceSettingsDialog.open && !document.getElementById("subscriptions-dialog").open) workspaceSubscriptionsNote(text, error);
}
const settingsTabs = [...workspaceSettingsDialog.querySelectorAll("[data-settings-tab]")];
function openSettingsTab(name, focus = false) {
  for (const tab of settingsTabs) {
    const on = tab.dataset.settingsTab === name;
    tab.setAttribute("aria-selected", String(on)); tab.tabIndex = on ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
    if (on && focus) tab.focus();
  }
}
settingsTabs.forEach((button, i) => {
  button.onclick = () => openSettingsTab(button.dataset.settingsTab);
  button.onkeydown = e => {
    const next = e.key === "ArrowRight" ? (i + 1) % settingsTabs.length : e.key === "ArrowLeft" ? (i + settingsTabs.length - 1) % settingsTabs.length : -1;
    if (next >= 0) { e.preventDefault(); openSettingsTab(settingsTabs[next].dataset.settingsTab, true); }
  };
});
// Owner 11 Dec: the address invite links use sits in the Sharing tab; one address serves the whole board.
const inviteForm = document.getElementById("invite-address-form");
async function loadInviteAddress() {
  if (!inviteForm) return;
  const input = inviteForm.elements.address, out = inviteForm.querySelector("output");
  const show = d => { input.value = d.address || ""; input.placeholder = d.fallback || "No address yet"; out.textContent = d.address ? "" : d.fallback ? "Not set: links use " + d.fallback : "Not set, and Tailscale is not running on this computer: links have no address."; };
  inviteForm.onsubmit = e => e.preventDefault();
  input.disabled = typeof P !== "undefined" && P?.editEnabled === false;
  try { const r = await fetch("/api/board/invite-address", { cache:"no-store" }); const d = await r.json(); if (!r.ok) throw Error(d.error || "Unavailable"); show(d); } catch (e) { out.textContent = e.message; }
  input.onchange = async () => {
    out.textContent = "Saving…";
    try {
      const r = await withPageToken("/api/board/invite-address", JSON.stringify({ address:input.value.trim() }));
      const d = await r.json(); if (!r.ok) throw Error(d.error || "Not saved");
      show(d); if (d.address) out.textContent = "Saved. Invite links use this address.";
    } catch (e) { out.textContent = e.message; }
  };
}
function openWorkspaceSettings(outcome) {
  if (workspaceSettingsDialog.open) return;
  workspaceNameInput.value = document.getElementById("pick-name").textContent || RAY;
  workspaceNameInput.disabled = workspaceReplyLanguage.disabled = TASK_BOARD || P?.editEnabled === false;
  
  workspaceGeneralNote("");
  workspaceConnection = null;
  workspaceStatus("");
  workspaceModelTools.hidden = true;
  const controls = workspaceChatSettings.querySelectorAll("input");
  for (const input of controls) input.disabled = true;
  const feedback = workspaceChatSettings.querySelector("output");
  feedback.textContent = "";
  feedback.classList.remove("bad");
  workspaceSettingsDialog.showModal();
  openSettingsTab(outcome ? "subscriptions" : "general");
  void loadInviteAddress();
  workspaceSubscriptionData = null; drawWorkspaceSubscriptions(); workspaceSubscriptionsNote(""); void loadWorkspaceSubscriptions();
  fetch(workspaceApi + "/chatgpt-plan", { cache:"no-store" }).then(async r => {
    if (!r.ok) throw Error(r.status === 403 ? "Open the board on the computer running Apetown to change the model connection." : "Could not load the model connection.");
    if (!workspaceSettingsDialog.open) return;
    drawWorkspaceConnection(await r.json());
    if (outcome === "connected" && workspaceConnection.provider) {
      
      workspaceStatus("Apetown is authorized. Pick ChatGPT in the list to use it for the next reply.");
    } else if (outcome === "direct") workspaceStatus("ChatGPT is active in this workspace.");
    else if (outcome === "codex") workspaceStatus("This workspace is using the Codex sign-in.");
    else if (outcome === "claude") workspaceStatus("Claude is active in this workspace.");
  }).catch(error => { tradRender(null, workspaceProvider); workspaceStatus(error.message, true); });
  fetch(workspaceApi + "/settings", { cache:"no-store" }).then(async r => {
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "Could not load the chat limits.");
    for (const input of controls) { input.value = data[input.name]; input.disabled = P?.editEnabled === false; }
    workspaceReplyLanguage.value = data.replyLanguage || "";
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
  if (typeof mirrorSubscriptionsNote === "function") mirrorSubscriptionsNote(text, error);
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
  if (typeof afterSubscriptionsDraw === "function") afterSubscriptionsDraw();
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
function refreshWorkspaceConnectionControls() {
  workspaceModels = workspaceCatalog = undefined;
  parallelModel.removeAttribute("data-chat");
  if (activeChat) void loadParallelChat();
  else if (TASK_BOARD) { modelLoaded = false; ensureModel(); }
  else showPendingModel();
  void refreshSubscriptionQuota();
}
// Owner 10 Dec: People, next to Services and Settings: add a person by name and send them their own link.
const peopleList = document.getElementById("people-list");
const peopleStatus = document.getElementById("people-status");
const peopleForm = document.getElementById("people-add");
let peopleData = null;
function peopleNote(text, error = false) { peopleStatus.textContent = text; peopleStatus.classList.toggle("bad", error); }
function drawPeople() {
  const d = peopleData;
  if (!d) { tradRender(h("p", { class:"mute" }, "Loading people…"), peopleList); return; }
  // Owner 11 Dec: links always open from any network (no switch), and a link is an invite accepted once.
  const where = !d.origin ? "Tailscale is not running on this computer, so the links have no address yet."
    : d.anyNetwork ? "A link opens from any network and works once: the person accepts the invite, and that device stays signed in."
    : "A link works once. For now it opens only on your Tailscale network.";
  const day = at => new Date(at).toLocaleDateString([], { month:"short", day:"numeric" });
  tradRender(h("div", { class:"people-rows" },
    h("p", { key:"where", class:"mute" }, where),
    d.people.length ? null : h("p", { key:"none", class:"mute" }, "Nobody is added yet."),
    d.people.map(p => h("div", { key:"person:" + p.id, class:"people-row" + (p.joined ? " joined" : "") },
      h("div", { key:"who", class:"people-who" }, h("strong", { key:"name", "data-no-translate":"" }, p.name),
        h("small", { key:"state" }, (p.joined ? "Joined " + day(p.joined) : "Invite not accepted yet") + " · Member")),
      p.joined ? h("button", { key:"relink", type:"button", onClick:() => changePeople({ action:"relink", id:p.id }, "New link for " + p.name + ". The device they used before is signed out.") }, "New link")
        : h("button", { key:"copy", type:"button", onClick:() => copyPersonLink(p) }, "Copy link"),
      h("button", { key:"remove", type:"button", class:"quiet", onClick:() => changePeople({ action:"remove", id:p.id }, "Removed " + p.name + ". Their link and sign-in no longer work.") }, "Remove"),
      p.joined ? null : h("code", { key:"link", "data-no-translate":"" }, p.link || p.path)))), peopleList);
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
// Owner 10 Dec: the workspace's own repository (private: documents, decisions, plans) has its own window.
const repoDialog = document.getElementById("workspace-repo-dialog");
const repoBody = document.getElementById("workspace-repo-body");
let workspaceRepo = null, workspaceRepoError = "";
function drawWorkspaceRepo() {
  const r = workspaceRepo;
  if (!r) { tradRender(h("p", { class: workspaceRepoError ? "bad" : "mute" }, workspaceRepoError || "Loading the repository…"), repoBody); return; }
  const fact = (label, value) => h("div", { key:"fact:" + label, class:"repo-fact" }, h("span", null, label), h("code", { title:String(value), "data-no-translate":"" }, String(value)));
  tradRender(h("div", { class:"workspace-repo" },
    h("div", { key:"facts", class:"repo-facts" }, r.path ? fact("Folder", r.path) : null, r.branch ? fact("Current branch", r.branch) : null, fact("Remote", r.remote || "No remote configured"),
      fact("Changes", r.dirty ? r.dirty + " uncommitted file" + (r.dirty === 1 ? "" : "s") : "None uncommitted")),
    r.error ? h("p", { key:"error", class:"bad" }, String(r.error)) : null,
    h("h3", { key:"history" }, "Commit history"),
    r.commits.length ? h("ul", { key:"commits", class:"detail-list" }, r.commits.map(c => h("li", { key:"commit:" + c.hash, class:"detail-row" }, h("code", { key:"hash", "data-no-translate":"" }, String(c.hash).slice(0, 7)),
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
const folderTabs = [...repoDialog.querySelectorAll("[data-folder-tab]")];
function openFolderTab(button, focus = false) {
  for (const tab of folderTabs) {
    tab.setAttribute("aria-selected", String(tab === button)); tab.tabIndex = tab === button ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = tab !== button;
  }
  if (focus) button.focus();
  if (button.dataset.folderTab === "repo") { workspaceRepo = null; workspaceRepoError = ""; drawWorkspaceRepo(); void loadWorkspaceRepo(); }
  if (button.dataset.folderTab === "services") loadBoardServices(document.getElementById("workspace-services-body"), () => repoDialog.close());
  if (button.dataset.folderTab === "people") { peopleData = null; drawPeople(); peopleNote(""); void loadPeople(); }
}
folderTabs.forEach((button, i) => {
  button.onclick = () => openFolderTab(button);
  button.onkeydown = e => {
    const next = e.key === "ArrowRight" ? (i + 1) % folderTabs.length : e.key === "ArrowLeft" ? (i + folderTabs.length - 1) % folderTabs.length : e.key === "Home" ? 0 : e.key === "End" ? folderTabs.length - 1 : -1;
    if (next >= 0) { e.preventDefault(); openFolderTab(folderTabs[next], true); }
  };
});
repoDialog.querySelector("[data-close]").onclick = () => repoDialog.close();
document.getElementById("workspace-location").onclick = e => {
  document.getElementById("workspace-folder-path").textContent = e.currentTarget.textContent;
  if (!repoDialog.open) repoDialog.showModal();
  openFolderTab(folderTabs[0]);
};
workspaceSettingsButton.onclick = () => openWorkspaceSettings();
// Owner 10 Dec: subscriptions have their own window, opened from the app settings and from a workspace's settings.
const subscriptionsDialog = document.getElementById("subscriptions-dialog");
function openSubscriptions() {
  subscriptions = null; drawSubscriptions(); subscriptionsNote(""); void loadSubscriptions();
  if (!subscriptionsDialog.open) subscriptionsDialog.showModal();
}
subscriptionsDialog.querySelector("[data-close]").onclick = () => subscriptionsDialog.close();
subscriptionsDialog.addEventListener("close", () => { if (workspaceSettingsDialog.open) void loadWorkspaceSubscriptions(); });
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("[data-open-subscriptions]")) { e.preventDefault(); openSubscriptions(); } });
workspaceSettingsDialog.querySelector("[data-close]").onclick = () => workspaceSettingsDialog.close();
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
