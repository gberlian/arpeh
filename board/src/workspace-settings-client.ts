import { REPLY_LANGUAGES } from "./harness/reply-language.ts";
import {
  MAX_TURN_MINUTES,
  MODEL_CALL_TIMEOUT_MS,
} from "./workspace-settings.ts";
import { CHECK_TIMEOUT_MS } from "./board-tasks.ts";
import { RUN_DEFAULT_S, RUN_MAX_S } from "./harness/tool-execution.ts";

export const WORKSPACE_SETTINGS_BUTTON =
  '<button type="button" id="open-workspace-settings" aria-label="Workspace settings" title="Workspace settings" aria-haspopup="dialog"><span aria-hidden="true">⚙</span></button>';

const REPLY_OPTIONS = Object.entries(REPLY_LANGUAGES)
  .map(([code, label]) => '<option value="' + code + '">' + label + "</option>")
  .join("");

export const WORKSPACE_SETTINGS_DIALOG = `<dialog id="workspace-settings-dialog" aria-labelledby="workspace-settings-heading">
<header class="workspace-settings-header"><div><h2 id="workspace-settings-heading">Workspace settings</h2><small>Shared with everyone in this workspace</small><code id="workspace-settings-location" aria-label="Workspace folder" data-no-translate hidden></code></div><button type="button" data-close aria-label="Close workspace settings">×</button></header>
<div class="workspace-folder-tabs" role="tablist" aria-label="Workspace settings">
<button id="settings-general-tab" type="button" role="tab" data-settings-tab="general" aria-controls="settings-general" aria-selected="true">General</button>
<button id="settings-models-tab" type="button" role="tab" data-settings-tab="models" aria-controls="settings-models" aria-selected="false" tabindex="-1">Models</button>
<button id="settings-chat-tab" type="button" role="tab" data-settings-tab="chat" aria-controls="settings-chat" aria-selected="false" tabindex="-1">Chat</button>
<button id="settings-sharing-tab" type="button" role="tab" data-settings-tab="sharing" aria-controls="settings-sharing" aria-selected="false" tabindex="-1">Sharing</button>
<button id="settings-people-tab" type="button" role="tab" data-settings-tab="people" aria-controls="workspace-people-body" aria-selected="false" tabindex="-1">People</button>
</div>
<section id="settings-general" role="tabpanel" aria-labelledby="settings-general-tab">
  <div class="settings-fields">
  <label class="settings-field"><span>Workspace name</span><input id="workspace-name-input" maxlength="80" autocomplete="off" data-no-translate></label>
  <label class="settings-field"><span>Vision</span><textarea id="workspace-vision-input" rows="3" maxlength="4000" data-no-translate></textarea></label>
  <label class="settings-field"><span>Purpose</span><textarea id="workspace-purpose-input" rows="3" maxlength="4000" data-no-translate></textarea></label>
  <label class="settings-field"><span>Agents reply in<small>The language of replies, decisions and summaries.</small></span><select id="workspace-reply-language" data-no-translate><option value="">Not set</option>${REPLY_OPTIONS}</select></label>

  <!-- DICTATION -->
  </div>
  <output id="workspace-general-status" role="status"></output>
  <div class="settings-danger"><label class="settings-field"><span>Delete workspace<small>Its folder moves to .deleted-workspaces in the workspaces folder; moving it back restores it. Type its name to confirm.</small></span><input id="delete-workspace-confirm" autocomplete="off" data-no-translate></label><button type="button" id="delete-workspace" class="danger" disabled>Delete workspace</button></div>
</section>
<section id="settings-models" role="tabpanel" aria-labelledby="settings-models-tab" hidden>
  <output id="settings-models-status" role="status"></output>
  <div id="workspace-model-tools" hidden><button type="button" class="quiet" id="workspace-refresh-models">Refresh models</button><output role="status"></output><dl id="workspace-model-lists" hidden></dl></div>
  <form id="model-defaults" hidden><p>New workspaces start on</p>
    <div class="model-default-row"><span>Claude</span><select name="claude-model" aria-label="Claude model for new workspaces" data-no-translate></select><select name="claude-effort" aria-label="Claude thinking level for new workspaces"></select></div>
    <div class="model-default-row"><span>GPT</span><select name="codex-model" aria-label="GPT model for new workspaces" data-no-translate></select><select name="codex-effort" aria-label="GPT thinking level for new workspaces"></select></div>
    <output role="status"></output></form>
  <form id="speech-service" hidden><p>Dictation</p>
    <span data-speech-state></span>
    <div class="speech-service-row"><input name="key" type="password" autocomplete="new-password" aria-label="Fish Audio key" placeholder="Fish Audio key"><button type="submit">Save key</button><button type="button" class="quiet" data-speech-remove hidden>Remove key</button></div>
    <output role="status"></output></form>
</section>
<section id="settings-sharing" role="tabpanel" aria-labelledby="settings-sharing-tab" hidden>
<form id="team-address-form"><div class="settings-fields">
  <label class="settings-field"><span>Teammate sign-in address<small>Use an HTTPS address routed to this deployment’s team listener. It does not enable teammate access.</small></span><input type="text" name="address" spellcheck="false" autocomplete="off" data-no-translate></label>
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
<section id="workspace-people-body" role="tabpanel" aria-labelledby="settings-people-tab" hidden>
<p class="mute">Teammates can sign in on any device to this workspace. Agent commands still run with the board’s system permissions.</p>
<div class="people-permissions"><div><strong>Teammates can</strong><span>Read the board, chats, message logs, documents and services</span><span>Write to the agents and switch the chat model</span><span>Answer decisions</span></div><div><strong>Only you can</strong><span>Change settings, subscriptions and people</span><span>Edit requirements, documents and the Result</span><span>Stop, reset or delete chat messages</span></div></div>
<div id="people-list"></div>
</section>
</dialog>
<dialog id="subscription-window" aria-labelledby="subscription-window-heading">
<header class="workspace-settings-header"><h2 id="subscription-window-heading">Subscriptions</h2><button type="button" data-close aria-label="Close subscriptions">\u00D7</button></header>
<div id="subscription-branch"><h3 id="subscription-branch-name">This branch</h3>
<div class="subscription-choice"><label><span>Model</span><select id="subscription-model" data-no-translate></select></label><label><span>Effort</span><select id="subscription-effort"></select></label></div>
<p class="mute">Subscriptions switch automatically for this model. Only you or your agent can switch between Claude and GPT.</p></div>
<div id="subscription-limits"></div>
<div id="workspace-subscriptions"></div>
<output id="workspace-subscriptions-status" role="status"></output>
<output id="workspace-provider-status" role="status"></output>
</dialog>
<dialog id="subscriptions-dialog" aria-labelledby="subscriptions-heading">
<header class="workspace-settings-header"><div><h2 id="subscriptions-heading">Subscriptions</h2><p>Every workspace uses the one marked Board default, unless it has its own selection.</p></div><button type="button" data-close aria-label="Close subscriptions">\u00D7</button></header>
<div id="board-subscriptions"></div>
<output id="board-subscriptions-status" role="status"></output>
</dialog>`;

export const SUBSCRIPTIONS_CSS = `.custom-url-form { box-sizing:border-box; justify-items:stretch !important; gap:10px !important; width:100%; max-width:440px; margin:8px 0; }
.custom-url-form label { display:grid; gap:4px; margin:0; color:var(--mute); font-size:calc(13px * var(--font-scale)); }
.custom-url-form input { box-sizing:border-box; width:100%; min-width:0; padding:8px; border:1px solid var(--rule); border-radius:6px; background:var(--ink); color:var(--text); font:inherit; font-size:max(16px,calc(15px * var(--font-scale))); }
.custom-url-form .custom-url-error { color:var(--hot); overflow-wrap:anywhere; }
.custom-url-actions, .subscription-tools { display:flex; flex-wrap:wrap; gap:8px; }
.custom-url-actions button { padding:6px 12px; border-radius:6px; }
@media (max-width:560px) { .subscription-row.custom, .subscription-row:has(.subscription-tools) { flex-wrap:wrap; } .subscription-row.custom .subscription-label { flex-basis:100%; } .subscription-row .subscription-tools { flex-basis:100%; } .custom-url-actions button { flex:1; min-height:44px; } }
@media (min-width:561px) { .subscription-row[data-subscription^="custom:"] { flex-wrap:wrap; } .subscription-row[data-subscription^="custom:"] .subscription-label { flex:1 1 260px; } }
.subscription-group { display:grid; gap:5px; margin:0 0 12px; }
.subscription-group > button { justify-self:start; }
.subscription-row { display:flex; gap:12px; align-items:center; border:1px solid var(--rule); border-radius:8px; padding:10px 12px; background:var(--ink); color:var(--text); }
.subscription-row.active { border-color:var(--done); }
.subscription-label { flex:1; min-width:0; display:grid; gap:2px; overflow-wrap:anywhere; }
.subscription-label strong { font-weight:600; }
.subscription-group > strong { color:var(--mute); font-size:calc(12px * var(--font-scale)); text-transform:uppercase; letter-spacing:.05em; margin-top:6px; }
.subscription-row button, .subscription-group > button { padding:5px 11px; border-radius:6px; white-space:nowrap; }
.subscription-label small { color:var(--mute); }
.subscription-label small.subscription-account { margin-top:4px; color:var(--text); }
.subscription-in-use { color:var(--done); font-weight:600; font-size:calc(12px * var(--font-scale)); white-space:nowrap; }
.subscription-signin { display:grid; gap:7px; justify-items:start; border:1px dashed var(--rule); border-radius:6px; padding:9px 11px; }
.subscription-signin p { margin:0; color:var(--mute); }
.subscription-signin form { display:flex; gap:6px; width:100%; }
.subscription-signin input { flex:1; min-width:0; }
.code-signin { gap:10px; padding:14px; }
.code-signin-code { display:flex; flex-wrap:wrap; gap:8px 14px; align-items:center; }
.code-signin-code code { font-size:calc(28px * var(--font-scale)); line-height:1.2; font-weight:700; letter-spacing:.06em; white-space:nowrap; color:var(--text); background:transparent; padding:0; user-select:all; }
.code-signin ol { margin:0; padding-inline-start:22px; display:grid; gap:6px; color:var(--text); }
.code-signin p { overflow-wrap:anywhere; }
.code-signin p strong { color:var(--text); }
.code-signin-actions { display:flex; flex-wrap:wrap; gap:8px; }
#board-subscriptions-status.bad { color:var(--bad, #d66); }
.subscription-usage { display:block; color:var(--mute); }
`;

export const WORKSPACE_SETTINGS_CSS = `
.settings-danger { display:grid; gap:8px; margin-top:18px; padding-top:14px; border-top:1px solid var(--rule); }
.settings-danger button.danger { justify-self:start; color:var(--fail, #e5484d); border-color:currentColor; }
.workspace-folder-tabs { display:flex; gap:16px; border-bottom:1px solid var(--rule); margin-bottom:16px; }
.workspace-folder-tabs button { padding:8px 3px; color:var(--mute); background:transparent; border:0; border-radius:0; border-bottom:2px solid transparent; }
.workspace-folder-tabs button[aria-selected=true] { color:var(--text); border-bottom-color:var(--done); }
.workspace-repo .detail-row { min-height:32px; }
.workspace-repo h3 { margin:16px 0 4px; }
#workspace-settings-name :is(.inline-input,.inline-value) { font:inherit; color:inherit; }
.people-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 8px; align-items:center; padding:8px 0; border-top:1px solid var(--line, rgba(128,128,128,.3)); }
.people-row code { overflow-wrap:anywhere; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
#workspace-people-body output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.turn-by { display:block; margin:0 0 2px; font-size:calc(11px * var(--font-scale)); font-weight:600; color:var(--mute); }
#subscriptions-dialog { width:min(510px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#subscriptions-dialog #board-subscriptions { margin-top:16px; }
#subscriptions-dialog output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#subscriptions-dialog output:not(:empty) { margin-top:6px; }
.workspace-toolbar { display:flex; flex:none; gap:6px; align-items:center; margin-inline-start:auto; }
.workspace-location { font-family:monospace; background:transparent; border:0; min-width:0; margin-inline-start:auto;overflow-wrap:anywhere; }
.workspace-location, #workspace-settings-location { color:var(--mute); font-size:calc(12px * var(--font-scale)); }
nav.top .workspace-toolbar .notify-bell { margin:0; }
nav.top #open-workspace-settings { display:grid; place-items:center; flex:none; width:30px; height:30px; padding:0; line-height:1; font-size:19px; }
nav.top #open-workspace-settings:hover { color:var(--text); }
/* Owner 19 Dec: settings belong to the workspace view. */
body.in-project nav.top #open-workspace-settings { display:none; }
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
#workspace-model-tools:not([hidden]) { display:flex; flex-wrap:wrap; align-items:center; gap:9px; margin-top:12px; }
#workspace-model-lists:not([hidden]) { flex:1 0 100%; margin:0; display:grid; gap:2px; font-size:calc(12px * var(--font-scale)); }
#workspace-model-lists dt { overflow-wrap:anywhere; }
#workspace-model-lists dd { margin:0 0 8px; color:var(--mute); }
#model-defaults:not([hidden]) { display:grid; gap:6px; margin-top:16px; padding-top:12px; border-top:1px solid var(--rule); }
#speech-service:not([hidden]) { display:grid; gap:6px; margin-top:16px; padding-top:12px; border-top:1px solid var(--rule); }
#speech-service p { margin:0 0 2px; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.speech-service-row { display:flex; flex-wrap:wrap; gap:8px; }
.speech-service-row input { flex:1 1 180px; min-width:0; box-sizing:border-box; padding:5px 8px; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:6px; font:inherit; }
@media (pointer:coarse) { .speech-service-row input { font-size:16px; } }
#model-defaults p { margin:0 0 2px; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.model-default-row { display:grid; grid-template-columns:6ch minmax(0,1fr) minmax(0,9rem); gap:8px; align-items:center; }
#model-defaults select { min-width:0; padding:4px; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; }
#workspace-settings-dialog output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#workspace-settings-dialog output.bad { color:var(--hot); }
#workspace-settings-dialog output:not(:empty) { margin-top:6px; }
#workspace-chat-settings label { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:baseline; gap:6px 12px; padding:6px 0; border-top:1px solid var(--rule); font-size:calc(13px * var(--font-scale)); }
#workspace-chat-settings input { width:8.5ch; padding:4px; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; }
#workspace-chat-settings input[name=foldTokens] { width:10ch; }
#workspace-chat-settings label > span:last-child { color:var(--mute); }
${SUBSCRIPTIONS_CSS}.workspace-subscription-list { display:grid; gap:8px; margin-top:12px; }
.subscription-row.signed-out { opacity:.65; }
.subscription-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; }
.subscription-actions button { padding:5px 11px; border-radius:6px; }
.subscription-add { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:6px; }
.subscription-add .subscription-signin { flex:1; }
#workspace-settings-dialog { width:min(560px,calc(100vw - 24px)); min-height:min(420px,75dvh); }
#workspace-settings-dialog .workspace-folder-tabs { margin-top:14px; }
@media (max-width:560px) { #workspace-settings-dialog .workspace-folder-tabs { flex-wrap:wrap; gap:0 8px; } }
#workspace-model-tools { margin-top:12px; }
#subscription-window { width:min(560px,calc(100vw - 24px)); max-height:calc(100dvh - 30px); box-sizing:border-box; padding:22px; overflow:auto; }
#subscription-window h3 { margin:16px 0 0; color:var(--mute); font-size:calc(13px * var(--font-scale)); font-weight:500; }
#subscription-branch p { margin:6px 0 0; font-size:calc(12px * var(--font-scale)); }
.subscription-choice { display:grid; grid-template-columns:minmax(0,2fr) minmax(0,1fr); gap:10px; margin-top:8px; }
.subscription-choice label { display:grid; gap:4px; margin:0; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.subscription-choice select { box-sizing:border-box; width:100%; min-width:0; padding:7px 8px; border:1px solid var(--rule); border-radius:6px; background:var(--ink); color:var(--text); font:inherit; font-size:calc(14px * var(--font-scale)); }
.subscription-row[data-state=next] .subscription-in-use { color:var(--mute); }
.subscription-row[data-state=used-up] .subscription-in-use { color:var(--busy); }
#subscription-window output { display:block; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
#subscription-window output.bad { color:var(--hot); }
#subscription-window output:not(:empty) { margin-top:6px; }
#subscription-limits .usage { margin-top:14px; }
#subscription-limits .usage > strong { overflow-wrap:anywhere; }
#subscription-limits .limit-windows { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:12px 22px; margin-top:8px; }
#subscription-limits .limit-windows h3 { margin:0; font-size:calc(13px * var(--font-scale)); color:var(--mute); font-weight:500; }
#subscription-limits p { margin:4px 0 0; }
nav.top #subscription-quota { flex:none; font-size:13px; }
@media (max-width:480px) { #subscription-window { padding:16px; } }
:is(#workspace-settings-dialog,#subscription-window,#subscriptions-dialog) button:not([role=tab]):not([data-close]) { padding:5px 11px; border-radius:6px; }
.primary-action { background:var(--done); border-color:var(--done); color:var(--ink); font-weight:600; }
.settings-manage { display:flex; flex-wrap:wrap; gap:8px 12px; align-items:center; margin-top:16px; padding-top:14px; border-top:1px solid var(--rule); }
.settings-manage span { flex:1; min-width:180px; font-size:calc(12px * var(--font-scale)); }
#workspace-settings-dialog :is(.settings-field,#chat-dictation-language-label) { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,220px); align-items:center; gap:12px; margin:0; padding:11px 0; border-bottom:1px solid var(--rule); color:var(--text); font-size:calc(13px * var(--font-scale)); }
#workspace-settings-dialog .settings-field small { display:block; color:var(--mute); margin-top:2px; }
#workspace-settings-dialog :is(.settings-field,#chat-dictation-language-label) :is(input,select,textarea) { width:100%; box-sizing:border-box; min-height:32px; padding:5px 8px; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:6px; font:inherit; }
#workspace-settings-dialog .settings-field :is(input,textarea) { cursor:text; }
#workspace-settings-dialog .settings-field textarea { resize:vertical; }
#workspace-chat-settings h3:first-child { margin-top:4px; }
#workspace-chat-settings label { grid-template-columns:minmax(0,1fr) 128px; align-items:center; margin:0; padding:10px 0; border-top:0; border-bottom:1px solid var(--rule); color:var(--text); }
#workspace-chat-settings label small { display:block; color:var(--mute); margin-top:2px; }
#workspace-chat-settings .setting-value { display:flex; align-items:center; gap:7px; }
#workspace-chat-settings .setting-value input, #workspace-chat-settings input[name=foldTokens] { width:74px; flex:none; box-sizing:border-box; text-align:right; padding:5px 7px; border-radius:6px; }
#workspace-chat-settings .setting-value i { font-style:normal; color:var(--mute); }
#workspace-chat-settings .settings-footnote { margin:12px 0 0; font-size:calc(12px * var(--font-scale)); }
#workspace-services-body .board-service-group h3 { margin:0 0 4px; font-size:calc(12px * var(--font-scale)); text-transform:uppercase; letter-spacing:.05em; color:var(--mute); }
#workspace-services-body .srow { align-items:center; gap:12px; padding:9px 0; }
#workspace-services-body .srow .hs { order:-1; flex:none; min-width:70px; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
#workspace-services-body .srow.up .hs { color:var(--done); }
#workspace-services-body .srow.bad .hs { color:var(--hot); }
#workspace-services-body .srow .addr { font-family:monospace; font-size:calc(12px * var(--font-scale)); }
.people-row { padding:10px 0; }
.people-who { display:grid; gap:2px; min-width:0; }
.people-who small { color:var(--mute); }
.people-permissions { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin:8px 0 12px; padding:10px 12px; border:1px solid var(--rule); border-radius:8px; font-size:calc(13px * var(--font-scale)); } .people-permissions div { display:grid; gap:3px; align-content:start; } .people-permissions span { color:var(--mute); }
@media (max-width:480px) {
  #workspace-settings-dialog { padding:16px; }
  .workspace-toolbar { gap:4px; }
  .workspace-location { flex:0 1 auto; }
}
`;

/** The subscriptions list with sign-in: needs h, tradRender, withPageToken and the #board-subscriptions elements. */

export const TEAM_PEOPLE_CSS = `
.team-account-header {display:flex; flex-wrap:wrap; gap:10px; align-items:end; margin:14px 0}
.team-account-header label {flex:1 1 205px; display:grid; gap:4px; font-size:.9em}
.team-account-header input, .team-account-dialog input {font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); padding:8px; border-radius:6px; width:100%; box-sizing:border-box}
.team-account-dialog {color:var(--text); background:var(--row); border:1px solid var(--rule); border-radius:12px; padding:20px; width:min(410px, calc(100vw - 54px));}
.team-account-dialog::backdrop {background:#0008}
.team-account-dialog form, .team-account-dialog label {display:grid; gap:8px}
.team-account-dialog form {gap:12px}
.team-account-dialog form p {margin:0}
.team-account-dialog small {color:var(--mute)}
`;
