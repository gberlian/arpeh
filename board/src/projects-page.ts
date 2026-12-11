import { boardNav } from "./board-nav.ts";
import { REPLY_LANGUAGES, type ReplyLanguage } from "./harness/reply-language.ts";
import { CHAT_MARKDOWN_JS } from "./session-chat-render.ts";
import { PROJECT_CHAT_CLIENT } from "./project-chat-client.ts";
import { DOC_STYLE, DOC_RENDER_JS } from "./docs-page.ts";
import { DELIVERY_BOARD_CLIENT, DELIVERY_BOARD_CSS, DELIVERY_DIALOG } from "./delivery-board-client.ts";
import { DELIVERY_SIDEBAR_CLIENT } from "./delivery-sidebar-client.ts";
import { CARD_LANE_JS } from "./card-lane.ts";
import { ROW_MENU_CSS, ROW_MENU_JS } from "./row-menu.ts";
import { CHAT_IMAGE_BUTTON, CHAT_IMAGE_HTML, CHAT_IMAGE_CLIENT, CHAT_IMAGE_CSS } from "./chat-image-client.ts";
import { CHAT_DICTATION_BUTTON, CHAT_DICTATION_STATUS, CHAT_DICTATION_CLIENT, CHAT_DICTATION_CSS, chatDictationLanguage } from "./chat-dictation-client.ts";
import { WORKSPACE_SETTINGS_BUTTON, WORKSPACE_SETTINGS_DIALOG, WORKSPACE_SETTINGS_CSS, WORKSPACE_SETTINGS_CLIENT, SUBSCRIPTIONS_CLIENT, SUBSCRIPTIONS_CSS } from "./workspace-settings-client.ts";
import { NOTIFY_CLIENT, NOTIFY_CSS, appHead } from "./turn-notify-client.ts";
/** HTML for /board/projects and /board/p/<ray>. Same palette and type as /board: dense, few words. */
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

const HEAD = (title: string, extra = "") => `<!doctype html><html lang="en"><head><meta charset="utf-8">${extra}
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap" rel="stylesheet">
<style>::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:var(--scrollbar);border-radius:8px;border:2px solid transparent;background-clip:padding-box}::-webkit-scrollbar-thumb:hover{background:var(--scrollbar-hover);background-clip:padding-box}*{scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent}${CSS}${NOTIFY_CSS}${DOC_STYLE}${DELIVERY_BOARD_CSS}${ROW_MENU_CSS}${WORKSPACE_SETTINGS_CSS}${CHAT_IMAGE_CSS}${CHAT_DICTATION_CSS}</style></head>`;

const CSS = `

* { box-sizing:border-box; }
[hidden] { display:none !important; }
html, body { margin:0; background:var(--ink); color:var(--text); font:400 calc(14px * var(--font-scale))/1.35 var(--font); font-variant-numeric:tabular-nums; }
a { color:inherit; }
button { font:inherit; color:var(--soft); background:transparent; border:1px solid var(--rule); border-radius:4px; padding:2px 9px; cursor:pointer; }
button:hover { background:var(--row); color:var(--text); }
/* Owner 8 Dec ("why Checking button still clickable"): one rule for every busy or unavailable button on the board: dimmed, no
   hover, no pointer, no click. Code that marks a button busy sets its disabled attribute; this makes that visible. */
button:disabled, button[aria-disabled="true"] { opacity:.5 !important; cursor:default !important; pointer-events:none !important; }
nav.top { display:flex; gap:14px; align-items:center; padding:10px 18px; border-bottom:1px solid var(--rule); background:var(--row); }
nav.top a { color:var(--soft); text-decoration:none; } nav.top a:hover, nav.top [aria-current] { color:var(--text); } nav.top [aria-current] { font-weight:600; }
nav.top > a { display:inline-block; } nav.top > a::first-letter { text-transform:uppercase; } /* all, docs, stats sat lowercase beside Projects and Sessions */
nav.top .grow { flex:1; }
nav.top .tabs { display:inline-flex; align-items:center; gap:6px; color:var(--mute); font-size:calc(13px * var(--font-scale)); }
nav.top .tabs b { color:var(--text); font-weight:600; min-width:2ch; text-align:right; }
nav.top .tabs button { width:22px; height:22px; padding:0; border:1px solid var(--rule); border-radius:4px; background:transparent; color:var(--soft); cursor:pointer; font:inherit; line-height:1; }
nav.top .tabs button:hover { color:var(--text); border-color:var(--dim); }
nav.top .tabs i { font-style:normal; color:var(--mute); min-width:1ch; }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--dim); vertical-align:1px; }
.dot.idle { background:var(--done); } .dot.running { background:var(--busy); }
@media (prefers-reduced-motion:no-preference) { .dot.running { animation:beat 1.4s ease-in-out infinite; } }
@keyframes beat { 50% { opacity:.25; } }
/* list */
.list { max-width:1400px; margin:0 auto; }
.prow { display:grid; grid-template-columns:minmax(140px, 220px) minmax(0,1fr) auto; gap:12px; align-items:center; padding:12px 18px;
  border-bottom:1px solid var(--rule); background:var(--row); text-decoration:none; }
.prow:hover { background:var(--hover); }
.prow .name { font-size:calc(17px * var(--font-scale)); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.prow.stopped .name { color:var(--mute); }
.prow .vision { color:var(--soft); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:calc(15px * var(--font-scale)); line-height:1.35; margin:0; }
.prow .ago { color:var(--mute); text-align:right; font-size:calc(13px * var(--font-scale)); }
dialog { background:var(--row); color:var(--text); border:1px solid var(--rule); border-radius:6px; width:min(460px, calc(100vw - 32px)); }
dialog::backdrop { background:var(--backdrop); }
dialog label { display:block; color:var(--mute); font-size:calc(13px * var(--font-scale)); margin:8px 0 2px; }
dialog input, dialog textarea, dialog select { width:100%; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; padding:6px 8px; font:inherit; }
dialog#dlg { width:min(560px, calc(100vw - 32px)); } dialog#dlg textarea { resize:vertical; line-height:1.45; } dialog .seg { display:inline-flex; border:1px solid var(--rule); border-radius:6px; overflow:hidden; } dialog .seg label { display:inline-flex; align-items:center; gap:6px; margin:0; padding:6px 14px; color:var(--text); cursor:pointer; } dialog .seg label:has(input:checked) { background:var(--card); } dialog .seg input { width:auto; margin:0; accent-color:var(--busy); } dialog #test-connection { margin-top:10px; }
dialog button:disabled { opacity:.45; cursor:default; }
dialog .row { display:flex; gap:8px; justify-content:flex-end; margin-top:12px; align-items:center; }
.err { color:var(--hot); font-size:calc(13px * var(--font-scale)); flex:1; }
/* Owner 2 Dec: one screen to start a project: what to build, why, which model answers, Create. */
.onb { max-width:560px; margin:12vh auto 0; padding:0 16px; }
dialog#dlg { box-sizing:border-box; width:min(560px, calc(100vw - 32px)); max-height:calc(100dvh - 32px); padding:24px; } dialog#dlg .onb { margin:0; padding:0; max-width:none; }
.onb h1 { font-size:calc(24px * var(--font-scale)); font-weight:600; margin:0 0 14px; }
.onb textarea, .onb input { display:block; width:100%; box-sizing:border-box; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:6px; padding:9px 12px; font:inherit; }
.onb textarea { font-size:calc(17px * var(--font-scale)); resize:vertical; min-height:3.2em; }
.onb-field { display:block; margin:0 0 16px; color:var(--soft); font-size:14px; }
.onb-field > :is(input,textarea,select) { margin-top:6px; }
.onb-field > span { color:var(--mute); }
.onb-field select { box-sizing:border-box; width:100%; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:6px; font:inherit; padding:9px 12px; }
.onb-fields { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; }
@media (max-width:440px) { .onb-fields { grid-template-columns:1fr; gap:0; } }
.onb-meta { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; margin-top:12px; color:var(--mute); font-size:calc(13px * var(--font-scale)); }
.onb .onb-name { display:flex; align-items:center; gap:6px; margin:0; color:var(--mute); }
.onb .onb-name input { width:200px; padding:3px 8px; font-size:calc(13px * var(--font-scale)); }
.onb-prov { display:flex; gap:14px; flex:1; } .onb-prov span { white-space:nowrap; cursor:default; color:var(--mute); } .onb-prov i { font-style:normal; margin-left:4px; }
.onb-prov .ok i { color:var(--done); } .onb-prov .no { color:var(--dim); } .onb-prov .no i { color:var(--hot); }
.onb-prov button { padding:5px 10px; border-radius:6px; }
.onb-prov button[aria-pressed="true"] { color:var(--text); border-color:var(--done); }
.onb-prov button:disabled { opacity:.65; }
.onb-fix { color:var(--hot); }
.onb .row { display:flex; gap:8px; justify-content:flex-end; margin-top:16px; align-items:center; }
.onb #create { background:var(--done); color:var(--ink); border:0; border-radius:6px; padding:7px 20px; font-weight:600; display:inline-flex; align-items:center; gap:8px; }
.onb #create:disabled { opacity:.45; }
.onb .spin { display:none; width:12px; height:12px; border:2px solid currentColor; border-right-color:transparent; border-radius:50%; animation:onbspin .8s linear infinite; }
.onb.busy .spin { display:inline-block; }
@keyframes onbspin { to { transform:rotate(360deg); } }
.onb:not(.in-dlg) #cancel { display:none; }
/* project */
.tabs { display:flex; gap:2px; overflow-x:auto; padding:0 12px; border-bottom:1px solid var(--rule); background:var(--row); scrollbar-width:thin; }
.tabs a { padding:8px 10px; color:var(--mute); text-decoration:none; white-space:nowrap; border-bottom:2px solid transparent; }
.tabs a:hover { color:var(--text); } .tabs a.on { color:var(--text); border-bottom-color:var(--busy); }
.tabs a .dot { margin-right:5px; width:6px; height:6px; }
.proj { display:grid; grid-template-columns:minmax(0,1fr) var(--chatw,420px); height:calc(100vh - 48px); }
.rpm { overflow-y:auto; padding:14px 22px 60px; }
.chat { border-left:1px solid var(--rule); display:flex; flex-direction:column; min-height:0; min-width:0; background:var(--row); position:relative; }
html, body { overflow-x:hidden; }
.chat-resize { position:absolute; left:-4px; top:0; bottom:0; width:8px; cursor:col-resize; z-index:5; } .chat-resize:hover, .chat-resize.on { background:var(--rule); }
@media (max-width: 900px) { .chat-resize { display:none; } }
.chat header { display:flex; gap:10px; align-items:center; padding:8px 12px; border-bottom:1px solid var(--rule); color:var(--mute); font-size:calc(13px * var(--font-scale)); }
.chat header .grow { flex:1; }
.chat header select { min-width:0; max-width:100%; font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:4px; padding:3px 6px; }
.chat header button { flex:none; }
.chat header:has(#workspace-chats:not([hidden])) .chat-title { display:none; }
.chat.parallel-active :is(#chat-usage, .planner-brief, #chat-opts, #log, #lean-reply, #planner-model, #planner-effort) { display:none; }
#parallel-meta { display:flex; flex-wrap:wrap; align-items:baseline; gap:5px 10px; padding:6px 12px; font-size:12px; border-bottom:1px solid var(--rule); }
#parallel-meta .checkout-location { min-width:0; flex:1 0 100%; display:flex; gap:6px; white-space:nowrap; overflow:auto; color:var(--mute); }
#parallel-meta .checkout-location code { color:var(--soft); }
#new-chat-dialog form { display:grid; gap:12px; padding:18px; width:min(360px, 80vw); }
#new-chat-dialog :is(h2,p) { margin:0; }
dialog#new-chat-dialog { width:min(560px, calc(100vw - 32px)); padding:0; }
#new-chat-dialog form { width:100%; }

#new-chat-dialog label { display:grid; gap:4px; }
#new-chat-dialog :is(input,select) { font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:4px; padding:6px; }
#new-chat-dialog output:empty, .card-chat-actions [data-card-chats]:empty { display:none; }
.card-chat-actions, .card-chat-actions [data-card-chats] { display:flex; flex-wrap:wrap; gap:6px; }
.card-chat-actions { margin-top:10px; }

.side-tabs { display:flex; overflow-x:auto; flex-wrap:nowrap; scrollbar-width:thin; gap:2px; min-width:0; } .side-tabs button { white-space:nowrap; background:none; border:0; border-bottom:2px solid transparent; color:var(--mute); font:inherit; font-size:calc(13px * var(--font-scale)); padding:4px 8px; cursor:pointer; } .side-tabs button[aria-current] { color:var(--text); border-bottom-color:var(--done); } .side-tabs i { font-style:normal; color:var(--dim); }
/* The project's state dot already sits beside its name in the top bar; a second one floated between the tab rows. */
.chat header #sdot { display:none; } .side-tabs { row-gap:0; } .side-tabs button { padding:3px 7px; }
.chat header label { white-space:nowrap; } .chat.lib-on header label, .chat.lib-on #older { display:none; }
.doc-sort { display:flex; gap:4px; margin:0 0 8px; } .doc-sort button[aria-pressed="true"] { color:var(--text); border-color:var(--done); }
.side-lib { overflow-y:auto; padding:8px 12px; flex:1; min-height:0; }
.project-shell.proj { height:100dvh !important; }
.project-shell .left-pane { display:flex; flex-direction:column; min-width:0; min-height:0; }
.project-shell .main-pane { flex:1; }
.project-shell main.shared { height:100%; }
.project-nav-row { display:flex; align-items:center; padding-right:12px; border-bottom:1px solid var(--rule); background:var(--row); }
.project-nav { display:flex; gap:2px; min-width:0; overflow-x:auto; padding:0 10px; scrollbar-width:thin; }
.project-nav a { white-space:nowrap; color:var(--mute); border-bottom:2px solid transparent; padding:8px; text-decoration:none; }
.project-nav a:hover { color:var(--text); background:var(--hover); }
.project-nav a[aria-current] { color:var(--text); border-bottom-color:var(--done); }
.project-nav i { font-style:normal; color:var(--hot); }
.settings-page { max-width:640px; margin:0 auto; padding:18px 22px 40px; }
.settings-page input:not([type=checkbox]) { box-sizing:border-box; max-width:50%; border:1px solid var(--rule); background:var(--ink); color:var(--text); border-radius:4px; padding:5px; font:inherit; }
.side-tabs .worker-tab { display:inline-flex; flex:none; max-width:175px; min-width:0; align-items:center; }
.side-tabs .worker-tab > [data-tab] { overflow:hidden; text-overflow:ellipsis; }
.side-tabs .worker-tab > [data-close-chat]:hover { background:var(--hover); color:var(--text); }
.chat header .add-chat { margin-left:auto; flex:none; }
.worker-assignment { display:block; padding:8px 12px; }
.worker-assignment select { max-width:100%; font:inherit; color:var(--text); background:var(--row); }
@media (max-width:900px) { .project-shell.proj { height:auto !important; } }
.shared-list { max-width:880px; margin:0 auto; padding:10px 18px 48px; height:100%; overflow-y:auto; box-sizing:border-box; }
.shared-list h3.ray-h { margin:22px 0 4px; font-size:calc(14px * var(--font-scale)); font-weight:600; } .shared-list h3.ray-h:first-child { margin-top:6px; } .shared-list h3.ray-h a { color:var(--text); text-decoration:none; } .shared-list h3.ray-h a:hover { text-decoration:underline; }
.shared-list .lrow .t small.used { color:var(--mute); } .shared-list .lrow .t small.used:empty { display:none; }
.shared-list select { background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; padding:3px 6px; max-width:60%; }
.skills-for { display:block; margin:6px 0 10px; } .skills-for select { max-width:100%; }
.role-add { display:flex; gap:6px; margin-top:22px; } .role-add input { flex:1; min-width:0; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; padding:3px 6px; }
.shared-list .repo { margin:8px 0 12px; } .shared-list .repo > b { color:var(--soft); font-weight:500; } .shared-list .more { margin-top:8px; }
.chat-log { overflow-y:auto; padding:8px 12px; flex:1; min-height:0; }
.lean-reply { padding:8px 12px; border-top:1px solid var(--rule); max-height:30%; overflow-y:auto; }
.lean-reply p { margin:0 0 6px; white-space:pre-wrap; }
.lean-reply .q { opacity:.65; }
.ex { padding:10px 0 12px; border-bottom:1px solid var(--rule); }
.ex .turn { border-bottom:0; padding:0; }
.ex .turn.owner, .ex .turn.peer { margin-bottom:6px; }
.ex .turn.owner .msg, .ex .turn.peer .msg { color:var(--busy); font-size:calc(13px * var(--font-scale)); }
.turn-meta { display:flex; justify-content:flex-end; min-height:18px; margin:0 0 3px; }
.turn-meta .tm { padding:0 3px; margin:0; color:var(--mute); }
.turn-meta button.tm { border:0; background:transparent; }
.chat #log .msg a[data-worker-chat] { color:var(--text); text-underline-offset:3px; }
.ex .ev { display:flex; flex-wrap:wrap; gap:4px 12px; color:var(--mute); font-size:calc(12px * var(--font-scale)); margin-bottom:2px; }
.ex .ev span::before { content:"↳ "; color:var(--dim); }
.ex .ev span.bad { color:var(--fail, #e5484d); }
.scroll-pane { box-sizing:border-box; min-width:0; max-height:min(34dvh, 240px); overflow:auto; }
.scroll-pane:focus-visible { outline:2px solid var(--done); outline-offset:1px; }
/* Owner 7 Dec: the newest exchange shows in full; older messages fold to a few lines and open on click. */
.ex .msg { overflow-wrap:anywhere; }
.ex:not(:last-child) .msg:not(.open) { max-height:4.4em; overflow:hidden; cursor:pointer; -webkit-mask-image:linear-gradient(#000 55%, transparent); mask-image:linear-gradient(#000 55%, transparent); }
.ex .msg pre { margin:4px 0; }
.chat-table { max-width:100%; overflow-x:auto; margin:0 0 .85em; border:1px solid var(--rule); border-radius:6px; }
.chat-table:focus-visible { outline:2px solid var(--done); outline-offset:2px; }
.chat-table table { width:100%; border-collapse:collapse; font:inherit; }
.chat-table :is(th, td) { padding:.45em .65em; text-align:start; vertical-align:top; overflow-wrap:anywhere; }
.chat-table th { background:var(--row); color:var(--text); }
.chat-table td { border-top:1px solid var(--rule); }
.turn .msg > :is(h1,h2,h3,h4,h5,h6) { margin:1em 0 .4em; font-size:1em; line-height:1.35; }
.turn .msg > :is(h1,h2,h3,h4,h5,h6):first-child { margin-top:0; }
.ctx-rows details { border-top:1px solid var(--rule); } .ctx-rows summary { display:flex; align-items:center; gap:8px; padding:7px 0; cursor:pointer; list-style:none; }
.ctx-rows summary::-webkit-details-marker { display:none; } .ctx-rows .sw { width:10px; height:10px; border-radius:2px; flex:none; }
.ctx-rows .n { margin-left:auto; color:var(--mute); font-variant-numeric:tabular-nums; } .ctx-rows pre { max-height:50vh; overflow:auto; margin:0 0 10px; }
.tool-defs summary code { flex:none; } .tool-defs .tool-line { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--mute); } .tool-defs details > :not(summary) { margin:0 0 10px; } .tool-defs .tool-total { display:flex; gap:8px; border-top:1px solid var(--rule); padding:7px 0; margin:0; color:var(--soft); } .tool-params { padding-left:1.2em; } .tool-params li { margin:.35em 0; } .tool-params .tool-params { margin:.3em 0 0; }
.trace .request-text { white-space:pre-wrap; overflow-wrap:anywhere; max-height:60dvh; overflow:auto; margin:0; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:8px; padding:10px 12px; font:13px/1.5 ui-monospace,Consolas,monospace; }
.ex .msg a.dec { color:var(--done); }
.turn { padding:6px 0; border-bottom:1px solid var(--rule); } .turn .tm { color:var(--dim); font-size:calc(11px * var(--font-scale)); margin-right:6px; white-space:nowrap; } .turn > .msg > :first-child { margin-top:0; }
.turn.owner .msg { color:var(--busy); } .turn .msg :is(p,ul,ol,pre) { margin:0 0 .7em; } .turn .msg :is(ul,ol) { padding-left:1.4em; } .turn .msg li { margin:.2em 0; } .turn .msg > :last-child { margin-bottom:0; } .turn pre { white-space:pre-wrap; font-size:calc(12px * var(--font-scale)); color:var(--soft); }
.trace h2 { margin:0 36px 6px 0; }
.trace .trace-meta { color:var(--mute); margin:0 0 14px; }
.trace dl { display:grid; grid-template-columns:repeat(auto-fit,minmax(125px,1fr)); gap:8px; margin:12px 0; }
.trace dl div { background:var(--ink); border:1px solid var(--rule); border-radius:6px; padding:8px 10px; }
.trace dt { color:var(--mute); font-size:12px; }
.trace dd { margin:2px 0 0; }
.trace-step, .trace-tool, .trace-payload { border-top:1px solid var(--rule); padding:8px 0; }
.trace [hidden] { display:none !important; } .trace-switch { display:inline-flex; gap:8px; margin:4px 0 8px; color:var(--soft); } .trace-said { margin:6px 0 2px; } .trace-said :is(p,ul,ol,pre) { margin:0 0 .7em; } .trace-said :is(ul,ol) { padding-left:1.4em; } .trace-said > :last-child { margin-bottom:0; }
.trace :is(h3,h4,h5), .content-group > h3 { margin:4px 0 6px; color:var(--soft); font-size:14px; overflow-wrap:anywhere; }
.trace .trace-tool { padding:8px 10px; }
.trace .context-rendered { max-height:60dvh; overflow:auto; overscroll-behavior:contain; padding:4px 2px; } .trace .context-rendered blockquote { margin:0 0 .7em 14px; color:var(--soft); } .trace .context-rendered :is(h3,h4,h5,h6) { margin:14px 0 6px; }
.trace .trace-tools { border:1px solid var(--rule); border-radius:6px; } .trace .trace-groups { display:grid; gap:8px; } .trace .trace-tokens { margin:-2px 0 8px; font-size:12px; }
.trace .trace-tools pre { max-height:min(40dvh,320px); overflow:auto; overscroll-behavior:contain; }
.trace .trace-pair { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr)); gap:10px; }
.trace .trace-pair > * { min-width:0; }
.trace-tool small { color:var(--mute); margin-left:6px; }
.trace pre { margin:6px 0 10px; padding:10px; max-height:300px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; border:1px solid var(--rule); border-radius:6px; background:var(--ink); }
.trace .trace-copy { margin:0 0 12px; }
.turn .tm[data-ref], .turn .tm[data-chat-turn] { cursor:pointer; } .turn .tm:is([data-ref],[data-chat-turn]):is(:hover,:focus-visible) { color:var(--text); text-decoration:underline; } .turn .tm.copied::after { content:' copied'; color:var(--done); }
.turn .tool { color:var(--mute); font-size:calc(12px * var(--font-scale)); white-space:pre-wrap; overflow-wrap:anywhere; }
.turn .tool[data-read-tool] { cursor:pointer; border-radius:4px; } .turn .tool[data-read-tool]:hover { color:var(--text); background:var(--hover); } .turn .tool[data-read-tool]:focus-visible { outline:2px solid var(--done); outline-offset:1px; }
.turn .tool.bad { color:var(--fail, #e5484d); } .turn .res { display:none; }
.turn .tool-activity { margin:4px 0 6px; font-size:calc(12px * var(--font-scale)); color:var(--mute); min-width:0; }
.turn .tool-activity .bad { color:var(--fail, #e5484d); }
.turn .trun { margin:6px 0 0; }
.turn .trun pre { margin:0; padding:6px 8px; white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.4; border:1px solid var(--rule); border-radius:6px; background:var(--ink); color:var(--soft); max-height:12.5em; overflow:auto; overscroll-behavior:contain; }
.turn .trun .tout { max-height:7.2em; color:var(--dim); }
.turn .trun .tout-label { margin:6px 0 2px; color:var(--mute); }
.chat .jump-latest { align-self:center; position:relative; z-index:2; margin:-34px 0 8px; background:var(--row); } .chat.has-project-details .jump-latest { display:none; }
.turn .tsay { margin:1px 6px 3px; color:var(--soft); white-space:pre-wrap; overflow-wrap:anywhere; line-height:1.45; }
.turn .tsteps { max-height:min(52vh, 460px); margin-top:3px; border-left:1px solid var(--rule); padding-left:5px; }
.turn .tstep > .mute { display:block; padding:3px 6px; }
.turn .trow { display:flex; align-items:baseline; width:100%; gap:8px; padding:4px 6px; white-space:nowrap; text-align:left; border:1px solid transparent; background:transparent; }
.turn .trow:is(:hover,:focus-visible) { background:var(--hover); border-color:var(--rule); }
.turn .trow code { color:var(--soft); flex:none; font-size:.92em; }
.turn .tool-names { color:var(--soft); }
.turn .no-tools { margin:2px 0 6px; font-size:12px; } .turn .tstep { padding:1px 0; }
.turn .trow .tt { overflow:hidden; text-overflow:ellipsis; color:var(--text); flex:0 1 auto; } .turn .trow.bad .tt { color:var(--fail, #e5484d); }
.turn .trow .tg { overflow:hidden; text-overflow:ellipsis; color:var(--dim); flex:1 1 0; min-width:0; }
@media (max-width: 600px) { .turn .trow { flex-wrap:wrap; row-gap:0; } .turn .trow .tt { flex:1 1 auto; max-width:calc(100% - 56px); } .turn .trow .tg { order:3; flex-basis:100%; } } .turn .trow .tm2 { margin-left:auto; color:var(--dim); font-variant-numeric:tabular-nums; flex:none; }
.turn .facts { display:flex; flex-wrap:wrap; gap:2px 14px; margin-top:4px; font-size:calc(12px * var(--font-scale)); color:var(--soft); }
.turn .facts i { font-style:normal; color:var(--dim); } .turn .facts a { color:var(--soft); text-decoration:none; } .turn .facts a:hover { color:var(--text); text-decoration:underline; } .turn .facts .ok { color:var(--done); }
.chat-log:not(.sys) .turn:not(.break):not(:has(.msg,.ev,.tool-activity,.dq,.turn-meta button,.agent-turn-activity,[role=status])) { display:none; }
/* Owner 2 Dec: a decision the session asks sits right under its answer, answerable there. */
.dq { margin:8px 0 2px; padding:10px 12px; border:1px solid var(--rule); border-radius:8px; background:var(--ink); font-size:calc(13px * var(--font-scale)); }
.dq b { display:block; font-weight:600; color:var(--text); }
.dq p { margin:3px 0 0; color:var(--soft); white-space:pre-wrap; overflow-wrap:anywhere; }
.dq .dq-opts { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
.dq .dq-opts button { border:1px solid var(--rule); border-radius:6px; background:transparent; color:var(--text); padding:5px 12px; font:inherit; cursor:pointer; text-align:left; }
.dq .dq-opts button:hover:not(:disabled) { border-color:var(--done); }
.dq .dq-opts button small { display:block; color:var(--mute); font-size:calc(11px * var(--font-scale)); }
.dq .dq-opts button:disabled { cursor:default; color:var(--dim); }
.dq .dq-opts button.on { border-color:var(--done); color:var(--text); background:color-mix(in srgb, var(--done) 12%, transparent); }
.dq textarea { display:block; width:100%; box-sizing:border-box; margin-top:8px; resize:vertical; background:var(--row); color:var(--text); border:1px solid var(--rule); border-radius:6px; padding:6px 10px; font:inherit; }
.dq .dq-bar { display:flex; align-items:center; gap:10px; margin-top:8px; } .dq .dq-bar output { flex:1; color:var(--hot); } .dq .dq-bar output:empty { display:none; }
.dq .dq-bar button { border:0; border-radius:6px; padding:5px 14px; background:var(--done); color:var(--ink); font-weight:600; cursor:pointer; margin-left:auto; }
.dq .dq-bar button:disabled { opacity:.5; }
.dq fieldset { border:0; padding:0; margin:8px 0 0; min-width:0; } .dq legend { padding:0; color:var(--text); }
.dq .question-option { display:flex; gap:8px; align-items:flex-start; padding:5px 10px; margin:4px 0; border:1px solid var(--rule); border-radius:6px; color:var(--soft); cursor:pointer; }
.dq .question-option:has(input:checked) { border-color:var(--done); color:var(--text); }
.dq .question-option input { accent-color:var(--done); margin:3px 0 0; } .dq .question-option small { display:block; color:var(--mute); }
.dq.answered { padding:6px 12px; } .dq.answered > p:not(.dq-chose) { display:none; } .dq .dq-chose { color:var(--busy); }
.dq.flash { border-color:var(--busy); }
.planner-brief { display:grid; margin:0; background:var(--row); padding:0 12px; font-family:system-ui,sans-serif; }
.planner-brief:has(#dq-wait:not([hidden]), #chat-now:not(:empty)) { border-bottom:1px solid var(--rule); padding-block:7px; }
.planner-brief .brief-line { display:flex; align-items:baseline; gap:6px 9px; min-width:0; padding:3px 0; text-align:left; font:inherit; font-size:12px; color:var(--soft); }
.planner-brief .brief-label { color:var(--mute); white-space:nowrap; flex:none; }
.planner-brief :is(#dq-wait, #chat-now a) { color:var(--text); text-decoration:none; overflow-wrap:anywhere; }
.planner-brief #dq-wait { border:0; background:transparent; cursor:pointer; }
.planner-brief :is(#dq-wait, #chat-now a):hover { color:var(--busy); text-decoration:underline; }
.planner-brief .wake-pause { justify-self:start; margin-bottom:5px; font-size:12px; }
.context-summary { display:grid; gap:8px; margin:14px 0 18px; }
.context-summary > div { display:grid; gap:2px; padding:8px 0; border-bottom:1px solid var(--rule); }
.context-summary dt { color:var(--text); font-weight:600; }
.context-summary dd { color:var(--soft); margin:0; }
.context-technical { padding-top:10px; border-top:1px solid var(--rule); }
.planner-context [data-context-automation] { margin-top:16px; }
.context-technical pre { max-height:240px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; }
.turn.break { display:flex; align-items:center; gap:10px; color:var(--dim); font-size:calc(12px * var(--font-scale)); margin:14px 0; border:0; }
.turn.break::before, .turn.break::after { content:""; flex:1; border-top:1px solid var(--rule); }
.chat-log:not(.sys) .turn.system { display:none; }
.chat-log.sys .turn .res { display:block; white-space:pre-wrap; color:var(--dim); }
h1 { font-size:calc(26px * var(--font-scale)); font-weight:600; margin:0 0 4px; }
.vision { font-size:calc(19px * var(--font-scale)); line-height:1.3; color:var(--text); margin:2px 0 6px; }
.meta { color:var(--soft); margin:2px 0; } .meta b { color:var(--mute); font-weight:500; margin-right:6px; }
.week { color:var(--soft); font-size:calc(13px * var(--font-scale)); margin:8px 0; }\n.limit { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin:8px 0; color:var(--soft); }\n.limit input { width:64px; background:var(--ink); border:1px solid var(--rule); color:var(--text); padding:3px; border-radius:4px; font:inherit; }\n.proof-warning { color:var(--hot); } .proof { margin:10px 0; overflow-wrap:anywhere; } .proof a { color:var(--done); } .job pre { overflow-wrap:anywhere; } .job iframe { width:100%; height:360px; border:1px solid var(--rule); margin:6px 0; } .job .child { margin-left:12px; }
.docs { display:flex; flex-wrap:wrap; gap:4px 28px; margin:10px 0 4px; padding-left:22px; font-size:calc(13px * var(--font-scale)); }
.docs a { color:var(--done); text-decoration:none; } .docs a:hover { text-decoration:underline; }
.result { margin-top:18px; padding:12px 14px 14px; background:var(--row); border:1px solid var(--rule); border-radius:6px; }

.hidden-items { margin:8px 0; color:var(--soft); } .hidden-items div { margin:4px 0; } .rhead .ray-sw { margin-left:8px; } .ray-off { padding:8px 0; color:var(--soft); } .ray-off .num { color:var(--mute); margin-right:6px; }
.result.dragging { opacity:.4; } .result.drop { border-color:var(--busy); }
.rhead { display:flex; gap:10px; align-items:baseline; }
.rhead .num { color:var(--busy); font-weight:600; white-space:nowrap;  }
.rhead .title { font-size:calc(18px * var(--font-scale)); font-weight:500; flex:1; }
.rhead .count { color:var(--mute); font-size:calc(13px * var(--font-scale)); white-space:nowrap; }
.rtext { font-size:calc(15px * var(--font-scale)); margin:4px 0 2px; color:var(--text); }
.rpurp { color:var(--mute); margin:0 0 8px; }
.rnow { color:var(--soft); font-size:calc(13px * var(--font-scale)); margin:6px 0 0; border-top:1px solid var(--rule); padding-top:8px; }
.kanban { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:10px; margin-top:6px; }
.col { min-height:40px; border-radius:4px; padding:4px; }
.col.drop { background:var(--drop); outline:1px dashed var(--busy); }
.col h3 { margin:0 0 4px; font-size:calc(12px * var(--font-scale)); font-weight:500; color:var(--dim); display:flex; justify-content:space-between; }
.col.running h3 { color:var(--busy); } .col.done h3 { color:var(--done); } .col.failing h3, .card-detail .card-state.failing { color:var(--hot); }
.card-backlog { margin-top:8px; padding:8px 4px 0; border-top:1px solid var(--rule); }
.card-backlog h3 { margin:0 0 5px; font-size:calc(12px * var(--font-scale)); font-weight:500; color:var(--mute); }
.card-backlog.waiting h3, .card-detail .card-state.waiting { color:var(--busy); }
.card-backlog .backlog-list { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr)); gap:5px; }
.card-backlog .card { margin-bottom:0; }
.card { background:var(--card); border:1px solid var(--rule); border-radius:4px; padding:6px 8px; margin-bottom:5px; cursor:pointer; }
.card:hover { border-color:var(--mute); }
.card .card-note { display:block; margin-top:3px; color:var(--mute); }

.col.done .card .t { color:var(--soft); }
.card .t { display:block; }
@media (max-width:600px) { .rhead { flex-wrap:wrap; row-gap:2px; } .rhead .title { flex-basis:100%; order:9; } .rhead .count { margin-left:auto; } }
.card .m { display:flex; gap:6px; color:var(--mute); font-size:calc(12px * var(--font-scale)); margin-top:2px; }
.card .must { color:var(--busy); margin-right:4px; }
.rhead .check-light { display:inline-block; width:9px; height:9px; flex:none; border-radius:50%; background:var(--mute); align-self:center; }
.rhead .check-light.pass { background:var(--pass); } .rhead .check-light.fail { background:var(--fail); }
.card .j { margin-left:auto; color:var(--soft); }
.chat-now { display:flex; align-items:baseline; gap:10px; margin:6px 12px 0; font-size:calc(13px * var(--font-scale)); color:var(--mute); min-height:18px; }
.chat-now > #chat-now { flex:1; min-width:0; overflow-wrap:anywhere; }
#chat-now a { display:block; color:var(--text); text-underline-offset:3px; }
.chat-title { color:var(--text); font-weight:600; }
.chat header .chat-usage { margin-left:auto; }
.commit-diff-frame { display:block; width:100%; height:min(74dvh, 760px); border:0; }
.worker-activity .pg { max-height:none; overflow-wrap:anywhere; }
.chat-now b { color:var(--text); font-weight:600; }
/* Owner 1 Dec: the context figure looks like the Pause control beside it; both are the top bar's quiet buttons. */
.chat-now { align-items:center; gap:6px; }
#wake-pause { border:1px solid var(--rule); border-radius:4px; background:transparent; color:var(--soft); font:inherit; font-size:calc(12px * var(--font-scale)); line-height:1.4; padding:1px 8px; cursor:pointer; white-space:nowrap; font-variant-numeric:tabular-nums; }
#wake-pause:hover, #wake-pause:focus-visible { color:var(--text); border-color:var(--mute); }
/* Owner 1 Dec: the figures are information, not a second button beside Pause: plain text, a link on hover. */
.chat-usage { border:0; background:transparent; color:var(--mute); font:inherit; font-size:calc(12px * var(--font-scale)); padding:1px 2px; cursor:pointer; white-space:nowrap; }
.chat-usage:hover, .chat-usage:focus-visible { color:var(--text); text-decoration:underline; }
.chat-usage[hidden], .chat.lib-on .chat-usage, .chat.lib-on #wake-pause { display:none; }
.chat-compose { flex-shrink:0; margin:8px 12px 12px; border:1px solid var(--rule); border-radius:8px; background:var(--ink); }
.chat-compose:focus-within { border-color:var(--mute); }
.chat-compose textarea { display:block; width:100%; box-sizing:border-box; resize:none; font:inherit; font-size:calc(15px * var(--font-scale)); background:transparent; color:var(--text); border:0; outline:0; padding:10px 12px 4px; min-height:56px; max-height:40vh; }
.effort-caption { color:var(--mute); font-size:10px; padding-inline-start:6px; }
.compose-bar { display:flex; align-items:center; gap:4px; padding:4px 8px 8px; }
.compose-bar output#chat-status { flex:1; min-width:0; font-size:12px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-align:right; padding:0 6px; }
.compose-bar output#chat-status.err { color:var(--warn, #e0a050); }
.compose-bar output { flex:1; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:calc(12px * var(--font-scale)); color:var(--mute); padding:0 6px; }
.compose-bar button#chat-send { border:0; border-radius:6px; padding:5px 14px; background:var(--done); color:var(--ink); font:inherit; font-weight:600; cursor:pointer; }
.compose-bar button#chat-send:disabled { opacity:.5; }
.chip-switch { position:relative; display:inline-flex; align-items:center; cursor:pointer; font-size:calc(12px * var(--font-scale)); }
.chip-switch input { position:absolute; opacity:0; pointer-events:none; }
.chip-switch span, .chip-select select { border:0; border-radius:5px; padding:4px 8px; color:var(--mute); background:transparent; }
.chip-switch:hover span, .chip-select select:hover { color:var(--text); background:var(--row); }
.chip-switch input:checked + span { color:var(--text); }
.chip-switch input:focus-visible + span, .chip-select select:focus-visible { outline:2px solid var(--done); outline-offset:1px; }
.chip-select { flex:0 1 auto; min-width:0; }
.chip-select select { appearance:auto; color:var(--text); border:1px solid var(--rule); border-radius:6px; padding:4px 6px; background:var(--row); font:inherit; font-size:calc(12px * var(--font-scale)); cursor:pointer; max-width:min(172px, 100%); min-height:30px; text-overflow:ellipsis; }
.chip-select :is(option,optgroup) { background:var(--ink); color:var(--text); }
@supports (appearance:base-select) {
  .chip-select select, .chip-select select::picker(select), #new-chat-dialog select, #new-chat-dialog select::picker(select) { appearance:base-select; }
  .chip-select select::picker(select), #new-chat-dialog select::picker(select) { color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:8px; padding:4px; margin-block:4px; box-shadow:0 8px 24px #0005; }
  .chip-select option, #new-chat-dialog option { border-radius:4px; padding:6px 9px; }
  .chip-select option:is(:hover,:checked), #new-chat-dialog option:is(:hover,:checked) { background:var(--row); }
}
.req-table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; font-size:calc(13px * var(--font-scale)); } .req-table th, .req-table td { text-align:right; padding:4px 8px; border-bottom:1px solid var(--rule); white-space:nowrap; } .req-table th:first-child, .req-table td:first-child, .req-table th:last-child, .req-table td:last-child { text-align:left; } .req-table td:last-child { white-space:normal; color:var(--soft); } .reqs { overflow-x:auto; } .req-table tr.req-detail td { text-align:left; white-space:pre-wrap; color:var(--soft); font-size:calc(12px * var(--font-scale)); padding:2px 8px 10px; } .req-reply { color:var(--text); margin-bottom:4px; max-height:12em; overflow:auto; }
.docs-sidebar { display:none !important; } .proj.docs-open { grid-template-columns:unset; }
.pick { position:relative; } .pick > button { display:flex; align-items:center; gap:7px; background:transparent; border:0; color:var(--text); font:inherit; font-size:calc(15px * var(--font-scale)); cursor:pointer; padding:2px 4px; }
.pick > button b { font-weight:600; } .pick > button i { font-style:normal; color:var(--mute); font-size:calc(11px * var(--font-scale)); }
.pick-menu { position:absolute; top:calc(100% + 6px); left:0; z-index:20; min-width:220px; max-height:70vh; overflow:auto; background:var(--card); border:1px solid var(--rule); border-radius:6px; padding:4px; box-shadow:0 10px 30px var(--shadow); }
.pick-menu a { display:flex; align-items:center; gap:8px; padding:6px 10px; border-radius:4px; color:var(--soft); text-decoration:none; }
.pick-menu a:hover, .pick-menu a.on { background:var(--row); color:var(--text); } .pick-menu hr { border:0; border-top:1px solid var(--rule); margin:4px 0; }
nav.top .navbtn, .quiet { display:inline-block; text-decoration:none; background:transparent; border:1px solid var(--rule); color:var(--soft); font:inherit; font-size:calc(13px * var(--font-scale)); border-radius:4px; padding:2px 9px; cursor:pointer; } nav.top .navbtn:hover, .quiet:hover { color:var(--text); }
.usage table { border-collapse:collapse; width:100%; font-size:calc(13px * var(--font-scale)); } .usage td, .usage th { text-align:left; padding:3px 8px 3px 0; border-bottom:1px solid var(--rule); white-space:nowrap; } .usage th { color:var(--mute); font-weight:500; } .usage .big { font-size:calc(26px * var(--font-scale)); font-weight:600; } .usage .ctxbar { display:flex; width:100%; height:14px; border-radius:3px; overflow:hidden; margin:6px 0 2px; background:var(--rule); } .usage .ctxbar i { display:block; height:100%; } .usage .miss { color:var(--hot); } .usage p { color:var(--soft); }
section#settings label { display:flex; justify-content:space-between; align-items:center; gap:16px; margin:10px 0; color:var(--soft); }
section#settings input { width:72px; } section#settings input[type=text] { width:180px; } section#settings .counts { color:var(--mute); font-size:calc(13px * var(--font-scale)); }
details.result > summary, details.lib > summary { list-style:none; cursor:pointer; } details.result > summary::-webkit-details-marker, details.lib > summary::-webkit-details-marker { display:none; }
details.result:not([open]) .rhead .count::after { content:' ▸'; } details.result[open] .rhead .count::after { content:' ▾'; }
details.lib { margin:18px 0; border-top:1px solid var(--rule); padding-top:10px; } details.lib > summary { font-size:calc(17px * var(--font-scale)); font-weight:600; color:var(--text); }
details.lib > summary span { color:var(--mute); font-weight:400; font-size:calc(13px * var(--font-scale)); margin-left:6px; }
.insight { margin:12px 0; } .insight b, .insight > a { display:block; color:var(--text); font-weight:600; overflow-wrap:anywhere; } .insight > a { text-decoration:underline; text-underline-offset:2px; } .insight p { overflow-wrap:anywhere; } .lib-heading { margin:4px 0 10px; } .lib-heading h2 { margin:0; font-size:calc(15px * var(--font-scale)); } .lib-heading p { margin:3px 0 0; color:var(--mute); } .insight p { margin:3px 0 0; color:var(--soft); line-height:1.45; } .insight time, .lrow time { color:var(--dim); font-size:calc(12px * var(--font-scale)); }
.repo { margin:14px 0; } .repo > b { color:var(--text); } .repo > small { color:var(--dim); }
.lrow { display:flex; gap:12px; align-items:baseline; padding:5px 0; border-bottom:1px solid var(--rule); } .lrow a.t { flex:1; color:var(--soft); text-decoration:none; } .lrow a.t:hover { color:var(--text); } .lrow a.pdf { color:var(--mute); font-size:calc(12px * var(--font-scale)); text-decoration:none; }
.lib .empty { color:var(--dim); }
.pcard h2 { font-size:calc(19px * var(--font-scale)); line-height:1.3; margin:0 0 4px; } .pcard .ctx { color:var(--mute); font-size:calc(13px * var(--font-scale)); margin-bottom:14px; }
.pcard .plinks { list-style:none; padding:0; margin:6px 0 14px; } .pcard .plinks li { padding:4px 0; border-bottom:1px solid var(--rule); } .pcard .plinks a { color:var(--done); text-decoration:none; }
.pcard .flist { list-style:none; padding:0; margin:4px 0 12px; font-size:calc(13px * var(--font-scale)); } .pcard .flist li { padding:4px 0; border-bottom:1px solid var(--rule); overflow-wrap:anywhere; } .pcard .flist a { color:var(--done); text-decoration:none; } .pcard .flist .thumb { display:block; margin-top:6px; } .pcard .flist .thumb img { max-width:100%; max-height:220px; border:1px solid var(--rule); border-radius:4px; }
.turn .msg.clamp { display:-webkit-box; -webkit-line-clamp:5; -webkit-box-orient:vertical; overflow:hidden; } .turn .more { display:inline-block; margin-top:2px; font-size:calc(12px * var(--font-scale)); color:var(--done); } .turn .msg.clamp + .tool { } .turn:has(.msg.clamp) .more { }
.pcard .pview { display:block; width:100%; margin:8px 0 14px; border:1px solid var(--rule); border-radius:4px; background:var(--paper); } .pcard img.pview, .pcard a.pview img { max-width:100%; display:block; } .pcard a.pview { border:0; background:none; } .pcard iframe.pview.pdf { height:70vh; } .pcard iframe.pview.doc { height:55vh; }
.pcard h3 { font-size:calc(13px * var(--font-scale)); color:var(--mute); font-weight:500; margin:16px 0 4px; }
.pg { font-size:calc(13px * var(--font-scale)); line-height:1.5; max-height:62vh; overflow:auto; }
.pg p { margin:6px 0; white-space:pre-wrap; overflow-wrap:anywhere; }
.pg .tool { color:var(--busy); font-family:ui-monospace,monospace; font-size:calc(12px * var(--font-scale)); overflow-wrap:anywhere; margin:4px 0 0; }
.pg .out { color:var(--mute); font-family:ui-monospace,monospace; font-size:calc(11px * var(--font-scale)); white-space:pre-wrap; overflow-wrap:anywhere; max-height:5.5em; overflow:hidden; margin:0 0 4px 12px; }
.pg .st { color:var(--soft); font-size:calc(12px * var(--font-scale)); margin:8px 0 2px; }
.pg pre { white-space:pre-wrap; overflow-wrap:anywhere; border-left:2px solid var(--rule); padding-left:8px; }
.pg pre.pass { border-color:var(--done); } .pg pre.fail, .pg .err { border-color:var(--hot); color:var(--hot); }
.roles .lrow select { background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; padding:3px 6px; max-width:60%; }
.roles form { display:flex; gap:6px; margin-top:10px; } .roles form input { flex:1; min-width:0; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; padding:3px 6px; }
.job .fr { color:var(--hot); font-size:calc(13px * var(--font-scale)); }
.card .j.live::before { content:""; display:inline-block; width:6px; height:6px; border-radius:50%; background:var(--busy); margin-right:4px; vertical-align:1px; }
.add { width:100%; border-style:dashed; color:var(--dim); }
[contenteditable="true"] { outline:1px solid var(--busy); border-radius:3px; background:var(--ink); padding:0 3px; }
.editable:hover { outline:1px dashed var(--dim); border-radius:3px; cursor:text; }
.newres { margin-top:14px; }
aside.panel.card-modal { width:min(720px, calc(100vw - 32px)); border-radius:14px; padding:24px; }
.card-detail { padding:0; }
.card-detail header { margin:0 36px 18px 0; }
.card-detail header h2 { margin:5px 0 10px; font-size:clamp(22px, 3vw, 29px); line-height:1.2; overflow-wrap:anywhere; }
.card-detail .card-result { color:var(--mute); font-size:13px; }
.card-detail .card-state { display:inline-block; border:1px solid var(--rule); border-radius:999px; padding:2px 9px; font-size:13px; }
.card-detail .card-state.done { color:var(--done); }
.card-detail .card-state.running { color:var(--busy); }
.card-detail .card-section { padding:14px 0; border-top:1px solid var(--rule); }
.card-detail .card-section h3 { margin:0 0 8px; color:var(--text); font-size:15px; }
.card-detail .card-section p { margin:0 0 6px; }
.card-detail [data-task-outcome] { white-space:pre-wrap; overflow-wrap:anywhere; }
.card-detail .worker-heading { display:flex; flex-wrap:wrap; gap:6px 12px; align-items:baseline; justify-content:space-between; }
.card-detail details { margin-top:8px; }
.card-detail details summary { cursor:pointer; color:var(--soft); }
.card-detail .validation-output { max-height:230px; overflow:auto; line-height:1.5; padding:12px; border:1px solid var(--rule); border-radius:8px; margin:10px 0 0; }
.card-detail .validation-heading { display:flex; gap:12px; align-items:center; justify-content:space-between; margin-bottom:10px; }
.card-detail .validation-heading h3 { margin:0; }
.card-acceptance ul { margin:0 0 8px; padding-left:20px; }
.card-acceptance li + li { margin-top:5px; }
.card-detail .validation-scope { white-space:pre-wrap; margin:8px 0; }
.card-detail [data-task-notice]:empty { display:none; }
.card-detail .card-files a { border:1px solid var(--rule); border-radius:6px; padding:4px 8px; }
.card-tabs { display:flex; gap:2px; overflow-x:auto; margin:0 34px 12px 0; border-bottom:1px solid var(--rule); scrollbar-width:thin; position:sticky; top:0; z-index:2; background:var(--row); }
.card-tabs button { flex:none; white-space:nowrap; max-width:240px; overflow:hidden; text-overflow:ellipsis; border:0; border-radius:0; border-bottom:2px solid transparent; padding:7px 10px; }
.card-tabs button[aria-selected="true"] { color:var(--text); border-bottom-color:var(--done); }
.panel.card-modal .close { position:sticky; top:0; z-index:3; background:var(--row); }
.card-files { display:flex; flex-wrap:wrap; gap:6px 14px; margin:10px 0; } .card-files a, .card-files span { color:var(--soft); }
/* Focus follows the selected tab, whose underline already shows it; the ring boxed the first tab on every open. */
.card-tabs button:focus-visible { outline:none; color:var(--text); }
.card-proof,.check-output { white-space:pre-wrap; overflow-wrap:anywhere; background:var(--ink); padding:8px; margin:4px 0 12px; font-size:calc(12px * var(--font-scale)); }
.check-state.pass { color:var(--done); } .check-state.fail { color:var(--hot); } .card-proof-text { white-space:pre-wrap; overflow-wrap:anywhere; color:var(--soft); margin:4px 0 8px; }
.pcard details.fold > summary { cursor:pointer; color:var(--soft); overflow-wrap:anywhere; } .pcard details.fold[open] > summary { color:var(--mute); }
@media(max-width:480px) { aside.panel.card-modal { top:2vh; width:calc(100vw - 12px); max-height:96vh; padding:10px; } .card-tabs button { max-width:180px; padding:7px 8px; } }
aside.panel.wide { width:min(1040px, calc(100vw - 32px)); }
aside.panel { position:fixed; top:5vh; left:50%; transform:translateX(-50%); width:min(760px, calc(100vw - 32px)); max-height:90vh; background:var(--row); border:1px solid var(--rule);
  overflow-y:auto; padding:12px 16px 24px; z-index:30; box-shadow:0 20px 60px var(--panel-heavy-shadow); }
aside.panel[hidden], #pveil[hidden] { display:none; }
#pveil { position:fixed; inset:0; background:var(--panel-veil); z-index:29; }
.pcard .mdoc { background:transparent; border:1px solid var(--rule); padding:12px 18px; max-height:60vh; overflow:auto; }
.workspace-library { box-sizing:border-box; max-width:880px; min-width:0; margin:0 auto; padding:16px 22px 48px; }
.workspace-library .library-group + .library-group { margin-top:24px; }
.workspace-library h2 { font-size:16px; margin:12px 0 8px; }
.workspace-library h3 { font-size:14px; margin:12px 0 6px; color:var(--soft); }
.library-tools { display:flex; gap:14px; align-items:baseline; margin:0 0 6px; font-size:calc(13px * var(--font-scale)); }
.library-tools button { background:none; border:0; padding:0; color:var(--mute); font:inherit; cursor:pointer; } .library-tools button:hover { color:var(--text); }
.library-tools button[aria-pressed=true] { color:var(--text); text-decoration:underline; text-underline-offset:4px; }
.library-strip { display:flex; align-items:stretch; gap:10px; overflow-x:auto; padding-bottom:8px; }
.library-strip > * { flex:0 0 auto; max-width:min(280px, 80%); }
.library-strip > :is(.fold,.lrow) { width:240px; border:1px solid var(--rule); padding:10px; border-radius:6px; }
.decision-list h3 { margin:0 0 6px; }
.decision-list a.decision-row { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:9px 0; border-top:1px solid var(--rule); color:var(--text); text-decoration:none; overflow-wrap:anywhere; }
.decision-list a.decision-row:hover, .decision-list a.decision-row:focus-visible { color:var(--busy); }
.decision-list a.decision-row::after { content:"›"; color:var(--mute); flex:none; }
.decision-row .decision-title { flex:1 1 45%; min-width:0; }
.decision-row .decision-choice { flex:0 1 50%; min-width:0; color:var(--done); font-size:13px; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.decision-history { margin-top:16px; }
.decision-history a.decision-row { color:var(--soft); }
.decision-history a.decision-row:hover { color:var(--text); }
.decision-options { margin-top:10px; }
.decision-options ul { padding-left:22px; margin-block:4px 8px; }
#side-lib { padding:12px; }
#side-lib .pg { max-height:none; overflow-wrap:anywhere; }
#side-lib .pg p { white-space:pre-wrap; margin:0 0 10px; }
.worker-history { margin:10px 0 20px; }
.worker-history summary, .task-history summary { color:var(--soft); cursor:pointer; }
.task-history a { display:block; margin-top:7px; }
.shared-list button.trow { display:flex; width:100%; text-align:left; border-width:0 0 1px; border-radius:0; }
.shared-list button.trow:hover { background:var(--hover); }
.worker-activity h2 { max-width:calc(100% - 38px); margin:0 0 6px; font-size:clamp(20px, 3vw, 25px); line-height:1.25; }
.worker-conversation { margin-top:16px; }
.worker-conversation [data-worker-status] { margin:0 0 12px; color:var(--soft); font-size:14px; }
.worker-conversation .content-group { border-top:1px solid var(--rule); padding:8px 0; }
.worker-tool-list { max-height:min(44dvh, 320px); }
.worker-conversation pre { white-space:pre-wrap; overflow-wrap:anywhere; }
.worker-view-switch { display:flex; gap:4px; border-bottom:1px solid var(--rule); margin:14px 0 0; }
.worker-view-switch button { color:var(--mute); font:inherit; padding:8px 12px; margin-bottom:-1px; border:0; border-bottom:2px solid transparent; border-radius:0; }
.worker-view-switch button[aria-pressed="true"] { border-bottom-color:var(--done); color:var(--text); }
.worker-updates { display:grid; gap:0; }
.worker-update { padding:12px 0; border-bottom:1px solid var(--rule); }
.worker-update time { color:var(--mute); font-size:12px; }
.worker-update p { white-space:pre-wrap; overflow-wrap:anywhere; max-width:68ch; margin:4px 0 0; font-size:15px; line-height:1.55; }
.worker-tool-list { display:grid; }
.worker-conversation .worker-tool { display:flex; gap:12px; justify-content:space-between; align-items:baseline; text-align:left; width:100%; padding:9px 6px; border:0; border-bottom:1px solid var(--rule); border-radius:0; background:transparent; color:var(--text); font:inherit; cursor:pointer; }
.worker-conversation .worker-tool:hover, .worker-conversation .worker-tool:focus-visible { background:var(--hover); }
.worker-tool span { min-width:0; overflow-wrap:anywhere; }
.worker-tool small { color:var(--mute); flex:none; white-space:nowrap; }
.worker-tool[data-failed] small { color:var(--hot); }
.chat #log .msg { font-family:system-ui, sans-serif; font-size:14px; line-height:1.58; overflow-wrap:anywhere; }
.chat #log .turn.owner .msg p { background:var(--card); padding:7px 10px; border-radius:8px; }
.chat #log .turn.session .msg p + p { margin-top:8px; }
.chat #log .tool-activity { margin:0 0 6px; }
.chat-changes { margin-top:7px; color:var(--mute); font-size:12px; }
.chat-changes summary { cursor:pointer; }
.chat .chat-compose textarea { height:52px; min-height:52px; }
.side-tabs button, .tabs a { border-radius:0; }
.chat-opts { padding:0 12px; }
.side-lib h3 { margin:14px 0 4px; font-size:calc(12px * var(--font-scale)); font-weight:600; color:var(--mute); } .side-lib h3:first-child, .side-lib .roles h3:first-child { margin-top:4px; }
.lrow .t small { display:block; color:var(--dim); font-size:calc(12px * var(--font-scale)); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .lrow .t { flex:1; min-width:0; overflow:hidden; } .lrow time { white-space:nowrap; }
.roles .lrow .t small, .trow .t small, .hrow .t small { display:inline; }
.shared-list .srow { gap:8px 14px; }
.service-summary { flex:1; min-width:0; display:flex; align-items:baseline; gap:6px 12px; text-align:left; padding:4px 0; border:0; color:var(--text); }
.service-summary:hover, .service-summary:focus-visible { background:transparent; color:var(--busy); }
.service-summary :is(.service-name,code,.service-cwd) { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.service-summary .service-name { font-weight:600; }
.service-summary code { color:var(--text); }
.service-summary .service-cwd, .srow .service-pid { color:var(--mute); font-size:12px; white-space:nowrap; }
.service-detail .service-command { white-space:pre-wrap; overflow-wrap:anywhere; }
.service-detail .service-log { box-sizing:border-box; height:min(38dvh,350px); overflow:auto; margin:6px 0; padding:10px; border:1px solid var(--rule); border-radius:6px; background:var(--ink); white-space:pre-wrap; overflow-wrap:anywhere; }
.service-detail .service-log-controls { display:flex; flex-wrap:wrap; gap:6px; margin-top:12px; }
.service-log-controls [aria-pressed=true] { color:var(--text); border-color:var(--done); }
.service-detail .service-log-notice { margin:4px 0; color:var(--mute); }
@media(max-width:550px) {
  .shared-list .srow { flex-wrap:wrap; gap:2px 12px; }
  .service-summary { flex-basis:100%; }
}
.srow .hs { font-size:calc(12px * var(--font-scale)); white-space:nowrap; } .srow.up .hs { color:var(--done); } .srow.bad .hs { color:var(--hot); } .srow a.addr { color:var(--mute); font-size:calc(12px * var(--font-scale)); text-decoration:none; } .srow a.addr:hover { color:var(--text); }
.fold { display:grid; grid-template-columns:1fr auto; column-gap:12px; padding:7px 0; border-bottom:1px solid var(--rule); color:var(--soft); text-decoration:none; } .fold:hover .ft { color:var(--text); }
.fold .ft { color:var(--text); font-weight:500; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .fold .ft i { font-style:normal; color:var(--dim); font-weight:400; font-size:calc(12px * var(--font-scale)); margin-left:8px; }
.fold time { color:var(--dim); font-size:calc(12px * var(--font-scale)); white-space:nowrap; } .fold p { grid-column:1 / -1; margin:2px 0 0; color:var(--mute); font-size:calc(13px * var(--font-scale)); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere; }
.side-lib .more { margin-top:10px; } #settings-board label[hidden] { display:none; } #settings-board .theme-controls > h3 { display:none; } p.err:empty { display:none; }
.trow { cursor:pointer; } .trow .hs { color:var(--mute); font-size:calc(12px * var(--font-scale)); white-space:nowrap; } .trow.bad .hs, .lrow.bad .hs { color:var(--hot); } .trow.live .hs { color:var(--done); }
.sk { cursor:pointer; align-items:center; } .sk input { appearance:none; flex:none; width:30px; height:16px; border-radius:8px; background:var(--rule); position:relative; cursor:pointer; margin:0; } .sk input::after { content:""; position:absolute; top:2px; left:2px; width:12px; height:12px; border-radius:50%; background:var(--soft); transition:left .15s; } .sk input:checked { background:var(--done); } .sk input:checked::after { left:16px; background:var(--ink); } .sk input:disabled { opacity:.5; cursor:default; }
section#settings .theme-controls { background:none; padding:0; margin:0; border:0; } section#settings .theme-controls > :is(h3, button, p) { display:none; }
section#settings .row .hs { margin-left:8px; } section#settings h3 { margin:18px 0 4px; } section#settings h4 { margin:10px 0 2px; color:var(--mute); font-weight:600; font-size:calc(12px * var(--font-scale)); } section#settings .set-list label.lrow { margin:0; }
section#settings .set-list select { background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; font:inherit; padding:3px 6px; max-width:60%; } section#settings .set-list input:not([type=checkbox]) { width:auto; } section#settings .sk input { width:30px; }
.hrow { cursor:pointer; } .hrow .hs { color:var(--mute); font-size:calc(12px * var(--font-scale)); white-space:nowrap; } .hrow.bad .hs { color:var(--hot); } .hrow.ok .hs { color:var(--done); }
.chat-opts #older { display:block; width:100%; margin:6px 0 2px; padding:6px; color:var(--soft); border:1px solid var(--rule); border-radius:4px; background:transparent; }
.chat-opts #older:hover { background:var(--row); color:var(--text); }
.chat-opts #older[hidden] { display:none; }
#settings .switch { display:flex; justify-content:space-between; align-items:center; gap:12px; }
#settings .switch input { appearance:none; width:34px; height:18px; border-radius:9px; background:var(--rule); position:relative; cursor:pointer; margin:0; }
#settings .switch input::after { content:""; position:absolute; top:2px; left:2px; width:14px; height:14px; border-radius:50%; background:var(--soft); transition:left .15s; }
#settings .switch input:checked { background:var(--done); }
#settings .switch input:checked::after { left:18px; background:var(--ink); }
.chat-opts[hidden] { display:none; }
aside.panel .close { float:right; }
aside.panel h2 { font-size:calc(18px * var(--font-scale)); font-weight:500; margin:2px 40px 8px 0; }
.marks { display:flex; gap:6px; margin:4px 0 10px; } .marks button.on { border-color:var(--busy); color:var(--text); }
.job { border-top:1px solid var(--rule); padding:8px 0; }
.job .jn { font-weight:500; } .job .js { color:var(--mute); font-size:calc(13px * var(--font-scale)); }
.job .links { display:flex; flex-wrap:wrap; gap:4px 12px; margin:4px 0; font-size:calc(13px * var(--font-scale)); }
.job .links a { color:var(--done); }
.codeblock { white-space:pre-wrap; overflow-wrap:anywhere; background:var(--ink); border:1px solid var(--rule); padding:8px 10px; border-radius:4px; font:calc(12px * var(--font-scale))/1.5 ui-monospace,Consolas,monospace; color:var(--text); max-height:50vh; overflow:auto; margin:4px 0 10px; } .codekey { margin:8px 0 2px; font-size:calc(12px * var(--font-scale)); color:var(--soft); font-weight:600; }
.job pre { white-space:pre-wrap; background:var(--ink); padding:6px 8px; border-radius:4px; font-size:calc(12px * var(--font-scale)); color:var(--soft); max-height:260px; overflow:auto; margin:4px 0; }
.job .lbl { color:var(--dim); font-size:calc(12px * var(--font-scale)); margin-top:6px; }
.imgs { display:grid; grid-template-columns:repeat(auto-fill, minmax(120px,1fr)); gap:6px; margin-top:6px; }
.imgs img { width:100%; border-radius:4px; border:1px solid var(--rule); }
.main-pane { min-width:0; min-height:0; overflow:auto; }
.main-pane .rpm { overflow:visible; }
.proj.docs-open { grid-template-columns:220px minmax(0,1fr) var(--chatw,420px); }
.docs-sidebar { min-width:0; overflow:auto; border-right:1px solid var(--rule); background:var(--row); padding:10px; }
.docs-sidebar header { display:flex; align-items:center; justify-content:space-between; }
.docs-sidebar input { width:100%; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; padding:7px; font:inherit; margin:8px 0; }
.docs-sidebar ul { list-style:none; padding-left:12px; margin:3px 0; }
.docs-sidebar a, .docs-sidebar summary { display:block; padding:4px; color:var(--soft); overflow-wrap:anywhere; cursor:pointer; }
.docs-sidebar a:hover, .docs-sidebar a[aria-current] { color:var(--done); }
.pdoc .board-document { overflow-wrap:anywhere; padding:12px 4px 40px; } .msgdoc .board-document { font-size:calc(15px * var(--font-scale)); line-height:1.55; }
.card .decision-answer, .card-decision .decision-answer { color:var(--done); overflow-wrap:anywhere; }
.decision-chosen { margin:8px 0 0; } .decision-chosen dt { color:var(--mute); font-size:calc(13px * var(--font-scale)); margin-top:10px; overflow-wrap:anywhere; } .decision-chosen dd { margin:2px 0 0; color:var(--text); overflow-wrap:anywhere; }
/* Owner 1 Dec "looks terrible": the decision reads like a short form; no nested boxes, one question after another. */
.card-decision { margin:4px 0 0; overflow-wrap:anywhere; color:var(--text); }
.card-decision h3 { font-size:calc(19px * var(--font-scale)); font-weight:600; color:var(--text); margin:0 40px 6px 0; line-height:1.3; }
.card-decision > p { white-space:pre-wrap; color:var(--soft); margin:0 0 14px; }
.card-decision fieldset { border:0; padding:0; margin:18px 0 0; min-width:0; }
.card-decision legend { padding:0; margin:0 0 8px; font-weight:500; line-height:1.45; color:var(--text); white-space:normal; }
.card-decision .question-option { display:flex; gap:10px; align-items:flex-start; padding:9px 12px; margin:6px 0; border:1px solid var(--rule); border-radius:8px; cursor:pointer; color:var(--soft); }
.card-decision .question-option:hover { border-color:var(--mute); color:var(--text); }
.card-decision .question-option:has(input:checked) { border-color:var(--done); color:var(--text); background:color-mix(in srgb, var(--done) 10%, transparent); }
.card-decision .question-option input { accent-color:var(--done); margin:3px 0 0; flex:none; }
.card-decision .question-option small { display:block; color:var(--mute); margin-top:2px; } .question-option > span { min-width:0; } .question-option small { white-space:pre-wrap; } .question-option pre.decision-code { margin:6px 0 2px; padding:8px 10px; border:1px solid var(--rule); border-radius:6px; font:12px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace; white-space:pre; overflow-x:auto; color:var(--text); }
.card-decision fieldset[disabled] .question-option { cursor:default; }
.card-decision textarea { display:block; width:100%; min-height:0; resize:vertical; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:8px; padding:8px 12px; font:inherit; margin:6px 0 0; }
.card-decision img { width:min(100%,240px); display:block; margin:6px 0; }
.card-decision .dec-bar { display:flex; align-items:center; gap:12px; margin-top:20px; position:sticky; bottom:-16px; padding:10px 0; background:var(--row); }
.card-decision .dec-bar output { flex:1; color:var(--hot); }
.card-decision .dec-bar button[type=submit] { border:0; border-radius:6px; padding:7px 18px; background:var(--done); color:var(--ink); font-weight:600; }
.card-decision .dec-bar button[type=submit]:disabled { opacity:.5; }
.card-decision .dec-bar .dismiss { border:0; color:var(--mute); padding:7px 0; }
.dec-links { margin-top:14px; font-size:calc(12px * var(--font-scale)); color:var(--mute); } .dec-links .ctx { margin:0; }
.decision-sharing { margin:0 0 14px; }
.decision-share-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.decision-share-actions output { color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.decision-share-url { box-sizing:border-box; width:100%; margin-top:8px; }
.decision-guest-response { padding:8px 0; border-top:1px solid var(--rule); }
.decision-guest-response p { margin:4px 0 0; white-space:pre-wrap; overflow-wrap:anywhere; }
@media (max-width: 900px) {
  .proj, .proj.docs-open { grid-template-columns:minmax(0,1fr); height:auto; }
  .docs-sidebar { position:fixed; top:0; bottom:0; left:0; width:min(320px, 90vw); z-index:11; box-shadow:8px 0 30px var(--shadow); }
  nav.top { flex-wrap:wrap; }
  .rpm { overflow:visible; padding:12px 16px 30px; }
  .chat { border-left:0; border-top:1px solid var(--rule); height:75vh; }
  .kanban { grid-template-columns:1fr; }
  .prow { padding:9px 16px; }
  .prow { grid-template-columns:minmax(0,1fr) auto; }
  .prow .vision { grid-column:1 / -1; grid-row:2; white-space:normal; font-size:calc(13px * var(--font-scale)); }
  .prow .ago { grid-column:2; grid-row:1; }
  nav.top { padding:10px 16px; }
}
/* Owner 7 Dec: the project page's left side stays put (vision, tabs, brief and summary row) and each of the Inbox,
   Failing and Passing columns scrolls on its own, its heading and the add box pinned on top. The brief and the summary
   share a capped row with their own scroll; a narrow or short pane (phone) keeps normal scrolling. */
.delivery-layout .main-pane { container:mainpane / size; }
@container mainpane (min-width:790px) and (min-height:420px) {
  .delivery-layout .main-pane .rpm { height:100%; }
  .delivery-layout .delivery-board { --lead-cap:min(38dvh,46cqh); height:100%; box-sizing:border-box; display:flex; flex-direction:column; padding-bottom:0; }
  .delivery-layout .delivery-board > .delivery-error:empty { display:none; }
  .delivery-layout .delivery-project { flex:1; min-height:0; display:flex; flex-direction:column; }
  .delivery-layout .project-lead { flex:none; margin-bottom:16px; }
  .delivery-layout .project-brief { max-height:var(--lead-cap); overflow-y:auto; }
  .delivery-layout .delivery-preview { max-height:var(--lead-cap); display:flex; flex-direction:column; }
  .delivery-layout .delivery-preview:has(.delivery-site) { height:var(--lead-cap); }
  .delivery-layout .delivery-preview > * { flex:none; }
  .delivery-layout .delivery-preview > :is(.preview-document,.delivery-site) { flex:1 1 auto; min-height:0; max-height:none; height:auto; }
  .delivery-layout .delivery-preview > img { min-height:0; max-height:100%; }
  .delivery-layout .project-work { flex:1; min-height:0; grid-template-rows:minmax(0,1fr); grid-auto-rows:auto; align-items:stretch; }
  .delivery-layout .project-work :is(.task-inbox,.task-lane) { display:flex; flex-direction:column; min-height:0; }
  .delivery-layout .project-work :is(.task-heading,.task-add,.task-add-error) { flex:none; }
  .delivery-layout .project-work .task-items { flex:1 1 auto; min-height:0; overflow-y:auto; padding:0 4px 14px 0; }
}
`;

const SHARED_JS = `
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const ago = (ms) => { if (!ms) return ""; const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 60 ? "now" : s < 3600 ? Math.round(s / 200) + "m" : s < 86400 ? Math.round(s / 3600) + "h" : Math.round(s / 86400) + "d"; };
async function post(url, body, headers = {}) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(out.error || ("HTTP " + r.status));
  return out;
}`;

export function projectsPage(token = ""): string {
  return `${HEAD("Workspaces")}<body>
${boardNav('workspaces', '<button id="new" hidden>New workspace</button>')}
<style>${SUBSCRIPTIONS_CSS}
.home-section { max-width:1400px; margin:0 auto; }
.home-section > h2 { margin:26px 18px 8px; font-size:calc(18px * var(--font-scale)); font-weight:600; }
.home-section > .home-note { margin:0 18px 10px; color:var(--mute); }
#home-settings .settings-page { max-width:640px; margin:0; padding:0 18px; }
#home-subscriptions { padding-bottom:48px; }
#home-subscriptions > :is(div, output) { display:block; max-width:604px; margin:0 18px; }
#home-subscriptions .subscription-signin input { background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; padding:5px; font:inherit; }
#board-subscriptions-status { color:var(--mute); margin-top:6px; }
</style>
<section class="home-section" id="home-workspaces"><h2>Workspaces</h2>
<main class="list" id="list"></main>
<div style="padding:0 18px" id="connected-companies"></div></section>
<section class="home-section" id="home-settings"><h2>Board settings</h2><p class="home-note">These apply to every workspace on this computer.</p>
<section id="settings" class="settings-page"><form id="floor-form"><h3>Defaults for new projects</h3><div class="set-list" id="settings-defaults"></div><h3>Board</h3><div class="set-list" id="settings-board"><label hidden>ChatGPT chats at once, all projects <input type="number" name="fleet" min="1" max="40"></label><label hidden>Workspaces folder <input type="text" name="raysRoot" spellcheck="false" required><output id="workspace-folder-status" aria-live="polite"></output></label><label hidden>New project repositories <input type="text" name="codeRoot" spellcheck="false" required></label></div></form></section></section>
<section class="home-section" id="home-subscriptions"><h2>Default subscriptions</h2><p class="home-note">Every workspace sends its requests through the one marked Board default, unless it picked its own in its settings.</p>
<div id="board-subscriptions"></div>
<output id="board-subscriptions-status" role="status"></output></section>
<dialog id="dlg"></dialog>
<section class="onb" id="onb" hidden><form id="form" autocomplete="off">
<h1>Create a workspace</h1>
<label class="onb-field">What do you want to build?
<textarea name="mission" id="onb-mission" rows="3" maxlength="500" required placeholder="Describe what you want to make"></textarea></label>
<label class="onb-field">Purpose <span>(optional)</span>
<input name="purpose" maxlength="500" placeholder="Why does it matter?"></label>
<div class="onb-fields">
<label class="onb-field">Workspace name <input name="name" required pattern="[a-z0-9][a-z0-9\\-]*" maxlength="64" spellcheck="false"></label>
<label class="onb-field">Reply language <select name="replyLanguage" id="onb-language">
${Object.entries(REPLY_LANGUAGES).map(([code, label]) => `<option value="${code}">${label}</option>`).join("")}
</select></label>
</div>
<div class="onb-meta"><span>Agent</span><span class="onb-prov" id="onb-prov" aria-live="polite"></span><a class="onb-fix" id="onb-fix" href="/board/connect" target="_blank" rel="noopener" hidden>Connect account</a></div>
<div class="row"><span class="err" id="err" aria-live="polite"></span><button type="button" id="cancel">Cancel</button><button type="submit" id="create" disabled><span class="spin" aria-hidden="true"></span>Create</button></div>
</form></section>
<script>${SHARED_JS}
const list = document.getElementById("list");
// Owner 10 Dec: this page draws its lists with the TradJS renderer too.
let h, tradRender, Fragment;
const tradReady = import("/board/vendor/tradjs-render.js").then((m) => { h = m.h; tradRender = m.render; Fragment = m.Fragment; });
async function load() {
  await tradReady;
  const d = await (await fetch("/api/board/projects", { cache: "no-store" })).json();
  document.getElementById("new").hidden = !d.editEnabled;
  taken = new Set(d.projects.map((p) => p.ray));
  homeBoard(d);
  // Owner 2 Dec: a board with no projects opens on the new-project screen itself.
  if (!d.projects.length && d.editEnabled) { tradRender(null, list); if (onb.hidden || onb.classList.contains("in-dlg")) showOnboard(false); return; }
  if (!onb.classList.contains("in-dlg") && !onb.hidden) { onb.hidden = true; }
  tradRender(h(Fragment, null, d.projects.map(p => h("a", { class: "prow", key: p.ray, href: "/board/p/" + encodeURIComponent(p.ray) },
    h("span", { class: "name" }, p.ray),
    h("span", { class: "vision", title: p.vision }, p.vision),
    h("span", { class: "ago" }, ago(p.lastActivity))))), list);
}
const dlg = document.getElementById("dlg"), form = document.getElementById("form"), onb = document.getElementById("onb");
const create = document.getElementById("create"), err = document.getElementById("err"), provEl = document.getElementById("onb-prov"), fixEl = document.getElementById("onb-fix");
const missionEl = form.elements.mission, nameEl = form.elements.name;
let providers = null, pick = null, creating = false, nameTouched = false, taken = new Set(), probing = false;
const STOP = new Set("a an the to for of and or in on at with my our your we i me that this which build make create want app tool".split(" "));
// The folder name comes from the sentence: its first few meaningful words, lowercase, joined by dashes.
function slug(text) {
  const words = String(text).toLowerCase().replace(/[^a-z0-9\\s-]/g, " ").split(/\\s+/).filter(Boolean);
  const keep = words.filter((w) => !STOP.has(w)); const pickW = (keep.length ? keep : words).slice(0, 3);
  let base = pickW.join("-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "";
  if (!base) return ""; let name = base, n = 2; while (taken.has(name)) name = base + "-" + n++; return name;
}
function ready() { create.disabled = creating || !pick || !missionEl.value.trim() || !nameEl.value || !nameEl.checkValidity(); }
missionEl.addEventListener("input", () => { if (!nameTouched) nameEl.value = slug(missionEl.value); err.textContent = ""; ready(); });
missionEl.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!create.disabled) form.requestSubmit(); } });
nameEl.addEventListener("input", () => { nameTouched = !!nameEl.value; err.textContent = ""; ready(); });
form.addEventListener("input", ready);
function drawProviders() {
  if (!providers) { tradRender(h(Fragment, null, h("span", { key: "claude" }, "Claude", h("i", null, "…")), h("span", { key: "codex" }, "Codex", h("i", null, "…"))), provEl); fixEl.hidden = true; return; }
  const shown = providers.length ? providers : [{ provider: "claude", ok: false, detail: err.textContent }, { provider: "codex", ok: false, detail: err.textContent }];
  tradRender(h(Fragment, null, shown.map((p, i) => h("button", { type: "button", key: p.provider, "data-pick": p.ok ? String(i) : undefined, "aria-pressed": p.ok ? String(pick === p) : undefined, disabled: p.ok ? undefined : true, title: (p.ok ? p.model : p.detail) || undefined }, p.provider === "claude" ? "Claude" : "Codex"))), provEl);
  fixEl.hidden = providers.some((p) => p.ok);
}
provEl.addEventListener("click", (e) => { const s = e.target.closest("[data-pick]"); if (!s) return; pick = providers[Number(s.dataset.pick)]; drawProviders(); provEl.querySelector('[data-pick="' + s.dataset.pick + '"]')?.focus(); ready(); });
async function probe() {
  if (probing) return; probing = true; await tradReady; providers = null; pick = null; drawProviders(); ready();
  try { const out = await projectPost("/api/projects/providers", {}); providers = out.providers || []; pick = providers.find((p) => p.ok) || null; }
  catch (e) { providers = []; err.textContent = e.message; } finally { probing = false; drawProviders(); ready(); }
}
fixEl.addEventListener("click", () => setTimeout(() => { addEventListener("focus", () => probe(), { once: true }); }, 0));
async function projectPost(url, body) {
  const r = await fetch(url, {method:"POST", headers:{"content-type":"application/json", "x-decision-token":${JSON.stringify(token)}}, body:JSON.stringify(body)});
  const out = await r.json(); if (!r.ok) throw Error(out.error || "Request failed"); return out;
}
const initialReplyLanguage = navigator.language?.split("-")[0];
const replyLanguageSelect = document.getElementById("onb-language");
if ([...replyLanguageSelect.options].some(option => option.value === initialReplyLanguage)) replyLanguageSelect.value = initialReplyLanguage;
function showOnboard(inDialog) {
  onb.hidden = false; onb.classList.toggle("in-dlg", inDialog);
  if (inDialog) { dlg.append(onb); if (!dlg.open) dlg.showModal(); } else { list.after(onb); }
  if (!providers && !probing) probe(); ready(); missionEl.focus();
}
document.getElementById("new").onclick = () => showOnboard(true);
document.getElementById("cancel").onclick = () => { if (!creating) dlg.close(); };
dlg.addEventListener("cancel", e => { if (creating) e.preventDefault(); });
form.addEventListener("submit", async (e) => {
  e.preventDefault(); if (creating || create.disabled) return;
  const body = { name: nameEl.value, mission: missionEl.value.replace(/\\s+/g, " ").trim(), purpose: form.elements.purpose.value.replace(/\\s+/g, " ").trim(), provider: pick.provider, auth: pick.auth, replyLanguage: form.elements.replyLanguage.value };
  creating = true; onb.classList.add("busy"); ready(); err.textContent = "";
  for (const el of form.elements) el.disabled = true;
  try { const out = await projectPost("/api/projects/create", body); location.href = out.href; }
  catch (e2) { for (const el of form.elements) el.disabled = false; creating = false; onb.classList.remove("busy"); ready(); err.textContent = e2.message; }
});
// Owner 10 Dec: a real home page: the workspaces, the board-wide settings and the default subscriptions on the page itself.
const HOME_TOKEN = ${JSON.stringify(token)};
async function withPageToken(url, body, signal) { return fetch(url, { method:"POST", signal, body, headers:{ "content-type":"application/json", "x-decision-token":HOME_TOKEN } }); }
${SUBSCRIPTIONS_CLIENT}
const floorForm = document.getElementById("floor-form"), workspaceFolderStatus = document.getElementById("workspace-folder-status");
const HOME_FIELDS = ["fleet", "raysRoot", "codeRoot"];
const folderStatus = f => f.raysRoot === f.activeRaysRoot ? "" : "Restart to use this folder. The board is using " + f.activeRaysRoot + ".";
let homeEdit = false, homeStarted = false, DEFAULTS = null;
// Theme and language controls are added by their own scripts; they sit first under Board.
function placeHomeControls() {
  const board = document.getElementById("settings-board");
  for (const el of [floorForm.querySelector(".theme-controls"), floorForm.querySelector("[data-language]")]) if (el && el.parentElement !== board) board.prepend(el);
}
placeHomeControls(); addEventListener("load", placeHomeControls); setTimeout(placeHomeControls, 600);
function homeBoard(d) {
  homeEdit = !!d.editEnabled;
  const fleet = floorForm.elements.fleet;
  if (document.activeElement !== fleet) fleet.value = d.fleetLimit ?? "";
  fleet.closest("label").hidden = d.fleetLimit == null;
  for (const name of HOME_FIELDS) floorForm.elements[name].disabled = !homeEdit;
  for (const select of floorForm.querySelectorAll("select[data-def-role]")) select.disabled = !homeEdit;
  placeHomeControls();
  if (homeStarted) return;
  homeStarted = true;
  fetch("/api/board/folders", { cache:"no-store" }).then(r => r.json()).then(f => {
    if (!f || !f.raysRoot) return;
    floorForm.elements.raysRoot.value = f.raysRoot; floorForm.elements.codeRoot.value = f.codeRoot;
    workspaceFolderStatus.textContent = folderStatus(f);
    floorForm.elements.raysRoot.closest("label").hidden = false; floorForm.elements.codeRoot.closest("label").hidden = false;
  }).catch(() => {});
  loadDefaults(); loadSubscriptions();
}
async function loadDefaults() {
  const box = document.getElementById("settings-defaults");
  try {
    const r = await fetch("/api/board/defaults", { cache:"no-store" });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Defaults unavailable");
    DEFAULTS = d;
  } catch (e) { tradRender(h("p", { class:"err" }, e.message), box); return; }
  const models = DEFAULTS.models || [];
  const chosen = r => r.provider === "chatgpt" ? "chatgpt" : r.provider === "codex" && !String(r.model).startsWith("codex:") ? "codex:" + r.model : r.model;
  tradRender(h("div", null, h("h4", { key:"title" }, "Roles"), Object.entries(DEFAULTS.roles || {}).map(([role, r]) => {
    const sel = chosen(r) || "";
    return h("div", { key:"role:" + role, class:"lrow" }, h("span", { class:"t" }, role),
      h("select", { "data-def-role":role, "data-picked":sel, "aria-label":"Default model for " + role, disabled:homeEdit ? undefined : true },
        models.map(m => h("option", { key:m.id, value:m.id }, m.name)),
        models.some(m => m.id === sel) || !sel ? null : h("option", { key:"own:" + sel, value:sel }, sel)));
  }), h("p", { key:"err", class:"err", id:"defaults-err" })), box);
  for (const select of box.querySelectorAll("select[data-def-role]")) select.value = select.dataset.picked;
}
async function saveDefault(select) {
  const err = document.getElementById("defaults-err"); if (err) err.textContent = "";
  const before = select.dataset.picked;
  try {
    const r = await fetch("/api/board/defaults", { method:"PUT", headers:{ "content-type":"application/json" }, body:JSON.stringify({ roles:{ [select.dataset.defRole]:{ model:select.value } } }) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Not saved");
    DEFAULTS = d; select.dataset.picked = select.value;
  } catch (e) { select.value = before; if (err) err.textContent = e.message; }
}
floorForm.addEventListener("submit", (e) => e.preventDefault());
floorForm.addEventListener("change", async (e) => {
  const input = e.target;
  if (input.matches && input.matches("select[data-def-role]")) { saveDefault(input); return; }
  if (!HOME_FIELDS.includes(input.name) || input.disabled) return;
  let output = input.parentElement.querySelector("output");
  if (!output) { output = document.createElement("output"); output.setAttribute("aria-live", "polite"); input.parentElement.append(output); }
  if (!input.reportValidity()) return;
  input.disabled = true; output.textContent = "Saving…";
  try {
    if (input.name === "fleet") await post("/api/board/fleet/jobs", { limit:Number(input.value) });
    else {
      const response = await withPageToken("/api/board/folders", JSON.stringify({ [input.name]:input.value.trim() }));
      const saved = await response.json();
      if (!response.ok) throw new Error(saved.error || "Could not save folder.");
      input.value = saved[input.name];
      workspaceFolderStatus.textContent = folderStatus(saved);
      if (input.name === "raysRoot" && workspaceFolderStatus.textContent) return;
    }
    output.textContent = "Saved";
  } catch (err) { output.textContent = "Save failed: " + err.message; }
  finally { input.disabled = false; }
});
async function loadConnections(){try{const r=await fetch('/api/companies/connections',{cache:'no-store'});if(!r.ok)return;const d=await r.json();const parent=document.getElementById('connected-companies');parent.replaceChildren();for(const c of d.cards){const row=document.createElement('div');row.className='result';const a=document.createElement('a');a.href='/api/companies/connections/'+encodeURIComponent(c.id)+'/open';a.textContent=c.name+' · connected';row.append(a);const p=document.createElement('p');p.textContent=c.error||c.vision;row.append(p);parent.append(row)}}catch{}}loadConnections();setInterval(loadConnections,30000);
load().then(() => { if (new URLSearchParams(location.search).get("new") && !document.getElementById("new").hidden) document.getElementById("new").click(); }); setInterval(() => { if (document.visibilityState !== "hidden") load(); }, 15000);
</script></body></html>`;
}

export function projectPage(ray: string, decisionToken = "", place = "", taskBoard = false, replyLanguage?: ReplyLanguage): string {
  const q = "?p=" + encodeURIComponent(ray) + (taskBoard ? "&tasks=1" : "");
  const places = ["project", "services", "docs", "decisions", "code", ...(taskBoard ? ["workers"] : []), "skills", "settings"].map(k => {
    const href = k === "project" ? "/board/p/" + encodeURIComponent(ray) + (taskBoard ? "?tasks=1" : "") : "/board/" + k + q;
    const label = k === "project" ? "Board" : k === "docs" ? "Documents" : k[0]!.toUpperCase() + k.slice(1);
    return `<a href="${href}" data-place="${k}">${label}${k === "workers" ? ' <i id="workers-count"></i>' : k === "decisions" ? ' <i id="decisions-count" hidden></i>' : ""}</a>`;
  }).join("");
  return `${HEAD((place === "docs" ? "Documents" : place ? place[0]!.toUpperCase() + place.slice(1) : ray) + " · board", appHead(ray))}<body>
<div class="proj project-shell${taskBoard ? "" : " delivery-layout"}" id="project-layout"><div class="left-pane"><nav class="top project-top" aria-label="Workspaces"><div class="pick"><button id="pick-btn" aria-label="Switch workspace" aria-haspopup="true" aria-expanded="false"><span class="dot" id="pick-dot"></span><b id="pick-name"></b><i>▾</i></button><div class="pick-menu" id="pick-menu" hidden></div></div>
<button type="button" id="workspace-location" class="workspace-location" aria-label="Open workspace folder details" aria-haspopup="dialog" data-no-translate hidden></button>${WORKSPACE_SETTINGS_BUTTON}
</nav><div class="mobile-panes" id="mobile-panes" role="group" aria-label="Show"><button type="button" data-mobile-pane="board" aria-pressed="true">Project</button><button type="button" data-mobile-pane="agents" aria-pressed="false">Chat</button></div>
<section class="workspace-intro" id="workspace-intro" aria-label="Workspace brief"><div id="workspace-brief"></div></section>
<div class="delivery-project-nav-row" id="delivery-nav" hidden><div id="delivery-tabs"></div></div>
<div class="project-nav-row"><nav class="project-nav" id="places" aria-label="Workspace pages">${places}</nav></div>
<div class="main-pane"><div class="rpm" id="rpm"></div><main class="shared" id="shared" hidden><div class="shared-list" id="shared-list"></div></main>
<main class="workspace-library" id="workspace-library" hidden></main>
<section id="settings" class="settings-page" hidden><form id="floor-form"><h2>App settings</h2><h3>Defaults for new projects</h3><div class="set-list" id="settings-defaults"></div><h3>Board</h3><div class="set-list" id="settings-board"><label>ChatGPT chats at once, all projects <input type="number" name="fleet" min="1" max="40"></label><label hidden>Workspaces folder <input type="text" name="raysRoot" spellcheck="false" required><output id="workspace-folder-status" aria-live="polite"></output></label><label hidden>New project repositories <input type="text" name="codeRoot" spellcheck="false" required></label></div><h3>Subscriptions</h3><div class="set-list"><button type="button" class="quiet" data-open-subscriptions>Manage subscriptions</button></div></form></section></div></div>
<section class="chat${taskBoard ? "" : " parallel-active"}"><div class="chat-resize" id="chat-resize" title="Drag to resize"></div><header class="project-sidebar-heading" id="project-sidebar-heading" hidden><strong id="sidebar-project-title"></strong></header><nav class="project-detail-tabs" id="project-detail-tabs" aria-label="Project sidebar" hidden><button type="button" data-project-detail="chat" aria-pressed="true">Chat</button><button type="button" data-project-detail="decisions" aria-pressed="false">Decisions<small id="project-decision-count" hidden></small></button><button type="button" data-project-detail="documents" aria-pressed="false">Documents</button><button type="button" data-project-detail="code" aria-pressed="false">Repo</button><button type="button" data-project-detail="skills" aria-pressed="false">Skills</button></nav><header><span class="chat-title">${taskBoard ? "Planner" : "Project agent"}</span><select id="workspace-chats" aria-label="Workspace chat" hidden><option value="">Planner</option></select><button type="button" id="new-chat" hidden>${taskBoard ? "New chat" : "New agent"}</button><button type="button" class="chat-usage" id="chat-usage" hidden>Context</button><button type="button" class="chat-usage" id="parallel-context" hidden>Context</button><details class="row-menu agent-menu-trigger" id="agent-menu-trigger" hidden><summary aria-label="Agent options" title="Agent options">⋯</summary><div id="agent-menu"><button type="button" id="reset-project-chat" hidden>Reset chat</button></div></details></header><nav class="agent-tabs" id="agent-tabs" aria-label="Agent chats" hidden></nav><div id="no-project-agent" class="delivery-agent-empty" hidden><p></p><a href="/board/connect" id="project-connect" hidden>Connect AI</a></div><div class="planner-brief"><button class="brief-line" id="dq-wait" type="button" hidden><span class="brief-label">Needs you</span><span data-decision-title></span></button><div class="brief-line" id="chat-now" aria-live="polite"></div><button type="button" class="wake-pause" id="wake-pause" hidden></button></div><div class="chat-opts" id="chat-opts"><button id="older" type="button" hidden>Load older messages</button></div><div class="chat-log" id="log"></div><div id="parallel-meta" hidden></div><div class="chat-log" id="parallel-log" hidden></div><div class="lean-reply" id="lean-reply" hidden></div><form class="chat-compose" id="chat-compose"${taskBoard ? "" : " hidden"}><textarea id="chat-text" aria-label="Message the planner" rows="3" maxlength="16000" placeholder="Message the planner"></textarea>${CHAT_IMAGE_HTML}<div class="compose-bar"><label id="planner-model" class="chip-select"><select id="model" aria-label="Model"><option value="default">Model…</option></select></label><label id="planner-effort" class="chip-select" hidden><select id="effort" aria-label="Thinking effort"></select></label><label id="parallel-model-label" class="chip-select" hidden><select id="parallel-model" aria-label="Chat model"><option value="">Model…</option></select></label><label id="parallel-effort-label" class="chip-select" hidden><select id="parallel-effort" aria-label="Thinking effort"></select></label><output id="chat-status" aria-live="polite"></output>${CHAT_IMAGE_BUTTON}${CHAT_DICTATION_BUTTON}<button id="chat-send" type="submit">Send</button></div>${CHAT_DICTATION_STATUS}</form><section class="project-details" id="project-details" aria-label="Project details" hidden></section></section></div>
${DELIVERY_DIALOG}
${WORKSPACE_SETTINGS_DIALOG.replace("<!-- DICTATION -->", chatDictationLanguage(replyLanguage))}
<dialog id="new-chat-dialog" aria-labelledby="new-chat-title"><form>
<h2 id="new-chat-title">${taskBoard ? "New chat" : "New agent"}</h2>
<div class="agent-identity">
<label>${taskBoard ? "Chat name" : "Agent name"}<input name="title" maxlength="160" required autofocus></label>
<label>Model<select name="model"><option value="">Model…</option></select></label>
<label hidden>Thinking effort<select name="effort"></select></label>
</div>
<output class="bad" aria-live="polite"></output><div class="agent-dialog-actions"><button type="button" data-cancel>Cancel</button><button type="submit" name="create">${taskBoard ? "Create chat" : "Create agent"}</button></div></form></dialog>
<div id="pveil" hidden></div><aside class="panel" id="panel" role="dialog" aria-modal="true" aria-label="Details" hidden><button class="close" id="pclose" aria-label="Close">×</button><div id="pbody"></div></aside>
<script type="module">const RAY = ${JSON.stringify(ray).replace(/</g, "\\u003c")};
const TASK_BOARD = ${taskBoard} || location.hash.startsWith("#card");
var VIEW = ${JSON.stringify(place || "project")};
${SHARED_JS}
${CARD_LANE_JS}
let DECISION_TOKEN = ${JSON.stringify(decisionToken).replace(/</g, "\\u003c")};
${DOC_RENDER_JS}
${PROJECT_JS}</script></body></html>`;
}

const PROJECT_JS = `
const { h, render: tradRender, Fragment } = await import("/board/vendor/tradjs-render.js");
let P = null, panelCard = null;
let initialCard = typeof location !== "undefined" ? cardHash() : null;
let initialDecision = typeof location !== "undefined" ? new URLSearchParams(location.search).get("decision") : null;
const API = "/api/board/project/" + encodeURIComponent(RAY);
const rpm = document.getElementById("rpm");
const editing = () => document.activeElement && document.activeElement.isContentEditable;
let loading = false;
function edNode(op, extra, text, cls, tag) {
  return h(tag || 'div', { class:cls + (P.editEnabled ? ' editable' : ''), 'data-edit':P.editEnabled ? JSON.stringify(Object.assign({ op }, extra)) : undefined }, String(text ?? ''));
}
function answerText(item) {
  const a = item.answer;
  if (!a) return "";
  if (a.answers) return item.decision.questions.map(q => { const v = a.answers[q.key]; return v ? q.question + ": " + [q.options?.find(o => o.key === v.key)?.label || v.key, v.note].filter(Boolean).join(" · ") : ""; }).filter(Boolean).join(" · ");
  return [a.key ? item.decision?.options.find(o => o.key === a.key)?.label || a.key : "", a.note].filter(Boolean).join(" · ");
}
// Save incomplete questionnaires locally, independently of server-side answer validation.
function questionnaireDraftKey(ray, id) {
  return "board-questionnaire-draft-v1:" + JSON.stringify([ray, id]);
}
function readQuestionnaireDraft(ray, id) {
  try { return JSON.parse(localStorage.getItem(questionnaireDraftKey(ray, id)) || "null"); } catch { return null; }
}
function saveQuestionnaireDraft(ray, id, d, form) {
  const data = new FormData(form);
  const answers = Object.fromEntries(d.questions.map(q => [q.key, {
    key: data.get("key-" + q.key) || "", note: data.get("note-" + q.key) || ""
  }]));
  try { localStorage.setItem(questionnaireDraftKey(ray, id), JSON.stringify(answers)); } catch {}
  return answers;
}
function clearQuestionnaireDraft(ray, id) {
  try { localStorage.removeItem(questionnaireDraftKey(ray, id)); } catch {}
}
function questionnaireAnswers(d, form) {
  const data = new FormData(form);
  return Object.fromEntries(d.questions.flatMap(q => {
    const key = data.get('key-' + q.key), note = data.get('note-' + q.key);
    if (q.required && !key && !note?.trim()) throw Error('Answer required: ' + q.question);
    return key || note?.trim() ? [[q.key, {...(key ? {key} : {}), ...(note?.trim() ? {note} : {})}]] : [];
  }));
}
function decisionOptionImages(o, src) { return (o.images || []).map(img => h('img', { loading:'lazy', alt:String(o.label), src:src(img) })); }
// Owner 11 Dec: an option shows the alternative itself; a fenced block in its detail is drawn as code.
function decisionDetail(detail) {
  if (!detail) return null;
  const fence = String.fromCharCode(96).repeat(3), nl = String.fromCharCode(10);
  return String(detail).split(fence).map((part, i) => i % 2 ? h('pre', { class:'decision-code' }, h('code', null, part.slice(part.indexOf(nl) + 1).trimEnd())) : part.trim() ? h('small', null, part.trim()) : null);
}
function customDecisionChoiceNode(name, checked = false, disabled = false) {
  return h('label', { class:'question-option' }, h('input', { type:'radio', name, value:'', 'data-custom-choice':'1', checked:checked ? true : undefined, disabled:disabled ? true : undefined }), h('span', null, 'Write my own answer'));
}
function questionnaireNodes(d, answer, disabled, imageBase) {
  return d.questions.map(q => {
    const a = answer?.answers?.[q.key] || {};
    // Owner 1 Dec: options are plain rows, the chosen one marked; no "No option" row (click a chosen option again to
    // clear it) and no "Answer" label (the note box says what it is).
    const opts = (q.options || []).map(o => h('label', { class:'question-option' },
      h('input', { type:'radio', name:'key-' + q.key, value:o.key, checked:a.key === o.key ? true : undefined, disabled:disabled ? true : undefined }),
      h('span', null, String(o.label), decisionDetail(o.detail), decisionOptionImages(o, img => imageBase + encodeURIComponent(img)))));
    const custom = q.options?.length ? customDecisionChoiceNode('key-' + q.key, !a.key && !!a.note, disabled) : null;
    const hint = q.options?.length ? (q.text ? 'Note or your own answer' : 'Write your own answer') : 'Your answer';
    const note = h('textarea', { name:'note-' + q.key, maxlength:'12000', rows:'2', 'aria-label':hint, placeholder:hint, required:!q.options?.length && q.required ? true : undefined,
      'data-custom-answer':!q.text && q.options?.length ? '1' : undefined, disabled:disabled ? true : undefined, value:String(a.note || '') });
    return h('fieldset', { class:'questionnaire-question', 'data-question':q.key, disabled:disabled ? true : undefined }, h('legend', null, String(q.question)), opts, custom, note);
  });
}
function decisionNode(c) {
  if (!c.decision) return null;
  const x = c.decisionItem, d = x?.decision;
  if (!d || x.state === 'error') return h('div', { class:'card-decision' }, 'Decision unavailable: ' + (x?.error || c.decision));
  const ray = c.decisionRay || RAY, locked = typeof P !== 'undefined' && P?.decisionEnabled === false;
  const title = h('h3', null, String(d.title)), question = d.question ? h('p', null, String(d.question)) : null;
  // Owner 2 Dec: an answered decision is read-only text, each question with the answer chosen, never a form that looks unanswered.
  if (x.answer) {
    const when = x.answer.at ? ' · ' + new Date(x.answer.at).toLocaleString([], { month: 'short', day: 'numeric' }) : '';
    const rows = d.questions ? d.questions.flatMap(q => { const v = x.answer.answers?.[q.key]; return [h('dt', null, String(q.question)), h('dd', null, v ? [q.options?.find(o => o.key === v.key)?.label || v.key, v.note].filter(Boolean).join(' · ') : 'No answer')]; })
      : [h('dd', null, x.answer.key === 'dismissed' ? 'Dismissed' : String(answerText(x)))];
    const list = options => h('ul', null, options.map(o => h('li', null, o.label + (o.detail ? ' · ' + o.detail : ''))));
    const options = d.questions ? d.questions.filter(q => q.options?.length > 1).flatMap(q => [h('h4', null, String(q.question)), list(q.options)]) : d.options.length > 1 ? [list(d.options)] : [];
    return h('section', { class:'card-decision answered' }, title, question, h('p', { class:'decision-answer' }, 'Answered' + when), h('dl', { class:'decision-chosen' }, rows),
      options.length ? h('section', { class:'decision-options content-group' }, h('h3', null, 'Options considered'), h('div', { class:'scroll-pane', tabindex:'0', 'aria-label':'Options considered' }, options)) : null);
  }
  if (d.questions) {
    const body = questionnaireNodes(d, { answers:readQuestionnaireDraft(ray, c.decision) }, locked, '/api/board/project/' + encodeURIComponent(ray) + '/decision-image?path=');
    const retry = x.applicationPending && !readOnly ? h('form', { id:'card-decision-form', 'data-questionnaire':'1', 'data-retry':'1' }, h('button', { type:'submit' }, 'Retry saved answers'), h('output', { 'aria-live':'polite' })) : null;
    return h('section', { class:'card-decision' }, title, question, ...(locked ? [...body, retry] :
      [h('form', { id:'card-decision-form', 'data-questionnaire':'1' }, body, h('div', { class:'dec-bar' }, h('output', { 'aria-live':'polite' }), h('button', { type:'submit' }, 'Submit')))]));
  }
  if (locked) return h('section', { class:'card-decision' }, title, question, d.options.map(o => h('p', null, o.label + (o.detail ? ' · ' + o.detail : ''),
    decisionOptionImages(o, img => '/api/board/project/' + encodeURIComponent(ray) + '/decision-image?path=' + encodeURIComponent(img)))));
  const bar = () => h('div', { class:'dec-bar' }, h('button', { type:'button', class:'dismiss', 'data-dismiss':'1' }, 'Dismiss'), h('output', { 'aria-live':'polite' }), h('button', { type:'submit' }, 'Answer'));
  const hint = d.allowNote ? 'Note or your own answer' : 'Write your own answer';
  // One "write it in the note" option is not a choice: show only a text field (owner 26 Nov).
  const noteOnly = d.options.length === 1 && d.allowNote && /note|reply/i.test(d.options[0].key + ' ' + d.options[0].label);
  return h('section', { class:'card-decision' }, title, question, noteOnly ?
    h('form', { id:'card-decision-form' }, h('input', { type:'hidden', name:'key', value:d.options[0].key }),
      h('textarea', { name:'note', maxlength:'500', rows:'3', required:true, 'aria-label':'Your answer', placeholder:'Your answer' }), bar()) :
    h('form', { id:'card-decision-form' }, h('fieldset', { class:'questionnaire-question' },
      d.options.map(o => h('label', { class:'question-option' }, h('input', { type:'radio', name:'key', value:o.key }),
        h('span', null, String(o.label), decisionDetail(o.detail), decisionOptionImages(o, img => '/api/decisions/image?ray=' + encodeURIComponent(ray) + '&path=' + encodeURIComponent(img))))),
      customDecisionChoiceNode('key'),
      h('textarea', { name:'note', maxlength:'500', rows:'2', 'aria-label':hint, placeholder:hint, 'data-custom-answer':d.allowNote ? undefined : '1' })), bar()));
}
function taskRecency(a, b) {
  return String(b.createdAt || "").localeCompare(String(a.createdAt || "")) || String(b.id).localeCompare(String(a.id));
}
function taskPriority(task) {
  return ["running", "validating", "fixing"].includes(task.status) ? 0 : task.status === "planned" ? 1 : 2;
}
function linkedTasks(card) {
  return (P?.tasks || [])
    .filter(t => t.card && card.text.startsWith(t.card))
    .sort((a, b) => b.card.length - a.card.length || taskPriority(a) - taskPriority(b) || taskRecency(a, b));
}
function taskChecksCard(task, card) { return !card.acceptance || task.acceptance === card.acceptance; }
function linkedTask(card) { return linkedTasks(card).find(task => taskChecksCard(task, card)); }
// The plan's current card can be idle. Running requires a live execution linked to this card.
function colOf(resultId, c, task = linkedTask(c)) {
  if (task && TASK_LIVE.includes(task.status)) return "running";
  if (c.mark !== "x" && (cardDecisionOpen(c) || c.mark === "~" && c.who === "owner" && !c.decision)) return "waiting";
  if (task?.status === "planned") return "planned";
  // Passing ("done") only when the card's own check ran and passed (cardLane, the same rule as the project board and
  // the agent's board_status, owner 7 Dec). A tick, a proof or an applied job alone leaves it queued, "Done · no check".
  const lane = cardLane(c);
  if (lane === "failing" || task?.recheck && task.recheck.exit !== 0 || task?.status === "failed") return "failing";
  if (lane === "passing") return "done";
  if (parallelChats.some(chat => chat.running && chat.card?.result === resultId && chat.card.title === c.text)) return "running";
  if (c.cause?.kind === "active" && c.jobs?.some(job => job.name === c.cause.job && job.state === "running")) return "running";
  if (!task && !c.acceptance && c.cause?.kind === "failed") return "failing";
  return "planned";
}
function cardDecisionOpen(card) {
  const decision = P?.decisionInbox?.find(item => item.id === card.decision) || card.decisionItem;
  return decisionOpen(decision);
}
function cardNode(r, c, state) {
  const waitingForCheck = state === 'planned' && c.acceptance && c.proof && !linkedTask(c);
  return h('div', { class:'card', 'data-id':r.id, 'data-i':String(c.index) }, h('span', { class:'t' }, String(c.text)),
    waitingForCheck ? h('small', { class:'card-note' }, 'Needs verification') : state === 'planned' && cardLaneWord(c) ? h('small', { class:'card-note' }, String(cardLaneWord(c))) : null);
}
function checkLightNode(r) {
  const state = r.checkState === 'pass' || r.checkState === 'fail' ? r.checkState : 'stale';
  const at = r.checkResult?.at;
  const tip = state.toUpperCase() + ' · Last run: ' + (at || 'never') + (!at && r.checkResult?.state === 'manual' ? ' (awaiting manual report)' : '');
  return h('span', { class:'check-light ' + state, role:'img', 'aria-label':tip, title:tip });
}
// Owner 29 Nov: any result or insight can be hidden; stored per project like collapsed results.
let hiddenItems = new Set(); try { hiddenItems = new Set(JSON.parse(localStorage.getItem("board-hidden-" + RAY) || "[]")); } catch {}
function itemKey(kind, id) { return kind + ":" + id; }
// Owner 1 Dec: a result switched off is saved in GOALS.md ("- **Off:** yes"), so every browser sees it.
function isHidden(kind, id) { return kind === "result" ? !!(P.results.find(r => r.id === id) || {}).off : hiddenItems.has(itemKey(kind, id)); }
function raySwitchNode(id, on) {
  return h('label', { class:'sk ray-sw', 'data-hide-key':itemKey('result', id), 'data-restore':on ? '0' : '1' },
    h('input', { type:'checkbox', checked:on ? true : undefined, disabled:P.editEnabled ? undefined : true, 'aria-label':on ? 'On' : 'Off' }));
}
function changeVisibility(e) {
  const b = e.target.closest("[data-hide-key]"); if (!b) return false;
  e.preventDefault(); e.stopPropagation();
  const rid = /^result:(\\d+)$/.exec(b.dataset.hideKey);
  if (rid) {
    // The default is prevented (the switch sits in a <summary>), so flip it by hand at once; the saved state re-renders it.
    const inp = b.querySelector("input"), on = b.dataset.restore === "1";
    if (inp) setTimeout(() => { inp.checked = on; });
    edit({ op: "result", id: rid[1], key: "off", text: on ? "" : "yes" }); return true;
  }
  if (b.dataset.restore === "1") hiddenItems.delete(b.dataset.hideKey); else hiddenItems.add(b.dataset.hideKey);
  try { localStorage.setItem("board-hidden-" + RAY, JSON.stringify([...hiddenItems])); } catch {}
  render(); return true;
}
let closedResults = new Set(); try { closedResults = new Set(JSON.parse(localStorage.getItem("board-closed-" + RAY) || "[]")); } catch {}
const pdfLink = (x) => API + "/artifact?path=" + encodeURIComponent(x.pdf);
const docUrl = (relative) => API + "/doc?path=" + encodeURIComponent(relative);
const docLink = (x) => docUrl(x.path) + "&view=1";
const docPdf = (x) => x.pdf ? pdfLink(x) : docUrl(x.path) + "&pdf=1";
function modalLinksNode(view, pdf) { return h("div", { key:"links", class:"ctx" }, h("a", { href:view, target:"_blank", rel:"noopener" }, "Open in new tab"), " · ", h("a", { href:pdf, target:"_blank", rel:"noopener" }, "PDF")); }
function decisionSharingNode(c) {
  if (!c.decisionItem?.decision || P?.decisionEnabled === false) return null;
  return h('section', { class:'decision-sharing' }, h('div', { class:'decision-share-actions' },
      c.decisionItem.answer ? null : h('button', { type:'button', 'data-share-decision':'1' }, 'Share link'),
      h('button', { type:'button', 'data-revoke-decision':'1', hidden:true }, 'Revoke link'), h('output', { role:'status' })),
    h('input', { class:'decision-share-url', readonly:true, hidden:true, 'aria-label':'Decision share link' }), h('div', { 'data-decision-responses':'1' }));
}
function decisionLinksNode(ray, id) {
  const url = '/api/board/project/' + encodeURIComponent(ray) + '/decision?id=' + encodeURIComponent(id);
  return modalLinksNode('/board/p/' + encodeURIComponent(ray) + '?decision=' + encodeURIComponent(id), url + '&print=1');
}
function loadDecisionSharing(c, shareNow = false) {
  const section = pbody.querySelector(".decision-sharing");
  if (!section) return;
  const share = section.querySelector("[data-share-decision]"), revoke = section.querySelector("[data-revoke-decision]");
  const out = section.querySelector("output"), url = section.querySelector("input");
  const responses = section.querySelector("[data-decision-responses]");
  async function action(op) {
    if (share) share.disabled = true;
    revoke.disabled = true;
    out.textContent = "";
    try {
      const result = await withPageToken("/api/decisions/share", JSON.stringify({ ray:c.decisionRay || RAY, id:c.decision, op }));
      const data = await result.json();
      if (!result.ok) throw Error(data.error || "Could not share this decision.");
      if (share) share.textContent = data.linked ? "Copy share link" : "Share link";
      revoke.hidden = !data.linked;
      tradInto(responses, data.responses.length ? h(Fragment, null, h("h3", { key:"title" }, "Guest responses"), h("div", { key:"pane", class:"scroll-pane", tabindex:"0", "aria-label":"Guest responses" },
        data.responses.map((row, i) => h("div", { key:"r" + i, class:"decision-guest-response" }, h("strong", { key:"n" }, row.name),
          h("p", { key:"a" }, answerText({ decision:c.decisionItem.decision, answer:row.answer })))))) : null);
      if (op === "create" && data.url) {
        url.value = data.url;
        url.hidden = false;
        try { await navigator.clipboard.writeText(data.url); out.textContent = "Link copied"; }
        catch { url.select(); }
      }
      if (op === "revoke") { url.hidden = true; url.value = ""; out.textContent = "Link revoked"; }
    } catch (error) { out.textContent = error.message; }
    finally {
      if (share) share.disabled = false;
      revoke.disabled = false;
    }
  }
  if (share) share.onclick = () => void action("create");
  revoke.onclick = () => void action("revoke");
  void action(shareNow && share ? "create" : "read");
}
function render() {
  for (const id of ["workspace-location", "workspace-settings-location"]) {
    const location = document.getElementById(id);
    const folder = P.workspacePath ?? "";
    if (location.textContent !== folder) location.textContent = folder;
    location.title = folder;
    location.hidden = !folder;
  }
  if (!TASK_BOARD) {
    renderDeliveryBoard();
    renderLibrary();
    drawDecisionCount();
    paintComposer();
    if (VIEW === "settings") for (const el of floorForm.elements) if (el.name) el.disabled = !P.editEnabled;
    return;
  }
  const pendingOnboarding = (P.decisionInbox || []).find(x => (x.id === "project-onboarding-v1" || x.id === "domain-discovery-v1") && (x.state === "pending" || x.applicationPending));
  const head = [h('a', { class:'delivery-history', href:'?' }, 'Back to projects'), h('h1', null, String(P.name)),
    pendingOnboarding ? h('p', null, h('a', { href:'/board/p/' + encodeURIComponent(RAY) + '?decision=' + encodeURIComponent(pendingOnboarding.id) },
      pendingOnboarding.applicationPending ? 'Finish saved questionnaire' : String(pendingOnboarding.decision.title))) : null,
    edNode('header', { key: 'vision' }, P.vision, 'vision'),
    P.purpose || P.editEnabled ? h('div', { class:'meta' }, h('b', null, 'purpose'), edNode('header', { key: 'purpose' }, P.purpose, '', 'span')) : null];
  const columns = [['failing', 'Failing'], ['running', 'Running'], ['done', 'Passing']];
  // Owner 29 Nov: newest card date first; retain the result IDs from GOALS.md.
  const ordered = P.resultOrder ? P.resultOrder.map(id => P.results.find(r => r.id === id)).filter(Boolean) : [...P.results].reverse();
  // Owner 2 Dec: a ray is on/off with ONE switch, and an off ray stays in its place as a single row with its switch
  // off, so flipping never moves the list.
  const results = ordered.map((r) => {
    if (isHidden('result', r.id)) return h('div', { class:'lrow sk ray-off' }, h('span', { class:'t' }, h('span', { class:'num' }, 'Result #' + r.id), ' ' + r.title), raySwitchNode(r.id, false));
    const lanes = { failing: [], running: [], done: [], waiting: [], planned: [] };
    // An archived card ([-], owner 7 Dec) stays out of the lanes.
    for (const card of r.cards) if (card.mark !== '-') lanes[colOf(r.id, card)].push(card);
    const backlog = [['waiting', 'Needs you'], ['planned', 'Not checked yet']].map(([state, label]) => lanes[state].length
      ? h('section', { class:'card-backlog ' + state, 'aria-label':label }, h('h3', null, label + ' · ' + lanes[state].length),
        h('div', { class:'backlog-list' }, lanes[state].map(c => cardNode(r, c, state)))) : null);
    return h('details', { class:'result', 'data-id':r.id, open:closedResults.has(r.id) ? undefined : true },
      h('summary', { class:'rhead' }, h('span', { class:'num' }, 'Result #' + r.id), h('span', { class:'title' }, String(r.title)), checkLightNode(r),
        h('span', { class:'count' }, lanes.done.length + '/' + r.cards.length), raySwitchNode(r.id, true)),
      edNode('result', { id: r.id, key: 'result' }, r.result, 'rtext'), edNode('result', { id: r.id, key: 'purpose' }, r.purpose, 'rpurp'),
      h('div', { class:'kanban' }, columns.map(([k, title]) => h('div', { class:'col ' + k, 'data-id':r.id },
        h('h3', null, h('span', null, title), h('span', null, String(lanes[k].length))), lanes[k].map(c => cardNode(r, c, k))))),
      backlog, r.now ? h('div', { class:'rnow' }, h('b', null, 'Now:'), ' ' + r.now) : null);
  });
  rpm.replaceChildren(...tradNodes(...head, ...results));
  document.getElementById("chat-compose").hidden = !(P.editEnabled || window.__arpehMe?.guest) || P.deliveryWorkflow;
  if (P.deliveryWorkflow) document.getElementById("new-chat").hidden = true;
  openRequestedActivity();
  if (VIEW === "settings") for (const el of floorForm.elements) if (el.name) el.disabled = !P.editEnabled;
  for (const d of rpm.querySelectorAll("details.result, details.lib")) d.ontoggle = () => {
    const key = d.dataset.id || d.dataset.lib; d.open ? closedResults.delete(key) : closedResults.add(key);
    try { localStorage.setItem("board-closed-" + RAY, JSON.stringify([...closedResults])); } catch {}
  };
  renderLibrary();
  drawNow();
  drawWaiting();
  drawDecisionCount();
}
function drawDecisionCount() {
  const badge = document.getElementById("decisions-count");
  const n = (P?.decisionInbox || []).filter(decisionOpen).length;
  badge.textContent = n || "";
  badge.hidden = !n;
  if (n) badge.setAttribute("aria-label", n + (n === 1 ? " pending decision" : " pending decisions"));
}
function refreshBoardActivity() {
  if (!P || VIEW !== "project" || editing()) return;
  render();
  if (panelCard?.c && panelCard.id) drawCardChats();
}
async function load(force) {
  if (loading || panelCard || (!force && (editing() || document.activeElement?.closest("#floor-form")))) return;
  loading = true;
  try {
    const next = await (await fetch(API, { cache: "no-store" })).json();
    const getRows = async (url,key) => { try { const r=await fetch(url,{cache:"no-store"}); return r.ok ? (await r.json())[key] : null; } catch { return null; } };
    if (TASK_BOARD) [next.tasks,next.workers,next.cardHandoffs] = await Promise.all([getRows("/api/rays/"+encodeURIComponent(RAY)+"/tasks","tasks"),getRows("/api/workers","workers"),getRows("/api/board/rays/"+encodeURIComponent(RAY)+"/card-handoffs","cards")]);
    if (panelCard || editing() || (!force && document.activeElement?.closest("#floor-form"))) return;
    P = next; if (window.__arpehMe?.guest) P.editEnabled = false; render(); if (TASK_BOARD && P.editEnabled && typeof ensureModel === "function") setTimeout(ensureModel, 1500);
    if (initialCard) {
      const wanted = initialCard; initialCard = null;
      if (P.results.some(r => r.id === wanted.id && r.cards.some(c => c.index === wanted.i))) {
        if (typeof history !== "undefined") history.replaceState({...history.state, boardModal:false}, "", location.pathname + location.search);
        openCard(wanted.id, wanted.i); return;
      }
    }
    const initialJob = new URLSearchParams(location.search).get("job");
    if (initialJob) { history.replaceState({...history.state}, "", location.pathname + location.hash); openJob(initialJob); return; }
    if (initialDecision) {
      const wanted = initialDecision; initialDecision = null;
      // A decision link opens the decision itself (its card may carry a worker task, whose window hid the question).
      openDecision(RAY, wanted);
    }
  } catch {} finally { loading = false; }
}
async function edit(body) {
  try { await post(API + "/edit", body); } catch (e) { alert(e.message); }
  await load(true);
}
const pickBtn = document.getElementById("pick-btn"), pickMenu = document.getElementById("pick-menu");
document.getElementById("pick-name").textContent = RAY;
async function tabs() {
  const d = await (await fetch("/api/board/projects", { cache: "no-store" })).json();
  const me = d.projects.find((p) => p.ray === RAY); if (me) document.getElementById("pick-dot").className = "dot" + (me.turns ? " running" : "");
  pickMenu.replaceChildren(...tradNodes(
    ...[...d.projects].sort((a, b) => (Number(b.lastActivity) || 0) - (Number(a.lastActivity) || 0)).map((p) => h("a", { key:"p:" + p.ray, href:"/board/p/" + encodeURIComponent(p.ray), class:p.ray === RAY ? "on" : undefined, title:p.ray + (p.turns ? " · agent responding" : " · no agent responding") }, h("span", { class:"dot" + (p.turns ? " running" : "") }), String(p.name || p.ray))),
    d.editEnabled ? h("hr", { key:"rule" }) : null,
    d.editEnabled ? h("a", { key:"new", href:"/board/projects?new=1" }, "+ New workspace") : null));
}
pickBtn.onclick = (e) => { e.stopPropagation(); pickMenu.hidden = !pickMenu.hidden; pickBtn.setAttribute("aria-expanded", String(!pickMenu.hidden)); };
document.addEventListener("click", (e) => { if (!pickMenu.hidden && !e.target.closest(".pick")) { pickMenu.hidden = true; pickBtn.setAttribute("aria-expanded", "false"); } });
// Inline editing: click, type, Enter or leaving the field saves; Escape cancels.
rpm.addEventListener("click", (e) => {
  if (changeVisibility(e)) return;
  const t = e.target.closest("[data-edit]");
  if (t && !t.isContentEditable) {
    t.dataset.was = t.textContent; t.contentEditable = "true"; t.focus();
    const sel = getSelection(); sel.selectAllChildren(t); sel.collapseToEnd(); return;
  }
  const card = e.target.closest(".card");
  if (card) openCard(card.dataset.id, Number(card.dataset.i));
});
rpm.addEventListener("keydown", (e) => {
  const t = e.target.closest("[data-edit]");
  if (!t) return;
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); t.blur(); }
  if (e.key === "Escape") { t.textContent = t.dataset.was; t.blur(); }
});
rpm.addEventListener("focusout", (e) => {
  const t = e.target.closest("[data-edit]");
  if (!t || !t.isContentEditable) return;
  t.contentEditable = "false";
  const text = t.textContent.trim();
  if (text === (t.dataset.was || "").trim()) return;
  edit(Object.assign(JSON.parse(t.dataset.edit), { text }));
});
// Floor is a scheduler control, not an execution-card edit.
const settings = document.getElementById("settings"), floorForm = document.getElementById("floor-form");
const workspaceFolderStatus = document.getElementById("workspace-folder-status");
const folderStatus = f => f.raysRoot === f.activeRaysRoot ? "" : "Restart to use this folder. The board is using " + f.activeRaysRoot + ".";
function loadSettings() {
  // Board section: language and theme controls are added by their own scripts; keep them first in Board.
  const board = document.getElementById("settings-board");
  for (const el of [floorForm.querySelector(".theme-controls"), floorForm.querySelector("[data-language]")]) if (el && el.parentElement !== board) board.prepend(el);
  const get = (u) => fetch(u, { cache: "no-store" }).then(r => r.json());
  // Rows for optional parts (the ChatGPT fleet, movable folders) show only when this board has them.
  const row = (name, on) => { const l = floorForm.elements[name]?.closest("label"); if (l) l.hidden = !on; };
  row("fleet", false); row("raysRoot", false); row("codeRoot", false);
  get("/api/board/projects").then(d => { floorForm.elements.fleet.value = d.fleetLimit ?? ""; row("fleet", d.fleetLimit != null); }).catch(() => {});
  get("/api/board/folders").then(f => {
    if (!f?.raysRoot) return;
    floorForm.elements.raysRoot.value = f.raysRoot;
    floorForm.elements.codeRoot.value = f.codeRoot;
    workspaceFolderStatus.textContent = folderStatus(f);
    row("raysRoot", true); row("codeRoot", true);
  }).catch(() => {});
  for (const el of floorForm.elements) if (el.name) el.disabled = !P?.editEnabled;
  loadDefaults();
}
floorForm.addEventListener("submit", (e) => e.preventDefault());
floorForm.addEventListener("change", async (e) => {
  const input = e.target;
  if (!input.name || input.disabled) return;
  let output = input.parentElement.querySelector("output");
  if (!output) { output = document.createElement("output"); output.setAttribute("aria-live", "polite"); input.parentElement.append(output); }
  if (!input.reportValidity()) return;
  input.disabled = true; output.textContent = "Saving…";
  try {
    if (input.name === "fleet") await post("/api/board/fleet/jobs", { limit: Number(input.value) });
    else if (input.name === "raysRoot" || input.name === "codeRoot") {
      const response = await withPageToken("/api/board/folders", JSON.stringify({ [input.name]: input.value.trim() }));
      const saved = await response.json();
      if (!response.ok) throw new Error(saved.error || "Could not save folder.");
      input.value = saved[input.name];
      workspaceFolderStatus.textContent = folderStatus(saved);
      if (input.name === "raysRoot" && workspaceFolderStatus.textContent) return;
    }
    output.textContent = "Saved";
  } catch (err) { output.textContent = "Save failed: " + err.message; }
  finally { input.disabled = false; }
});
// App-wide role defaults.
var DEFAULTS = null;
async function loadDefaults() {
  const box = document.getElementById("settings-defaults");
  try {
    const r = await fetch("/api/board/defaults", { cache: "no-store" });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Defaults unavailable");
    DEFAULTS = d;
  } catch (e) { if (!DEFAULTS) { box.replaceChildren(...tradNodes(h("p", { class:"err" }, e.message))); return; } }
  const edit = !!P?.editEnabled;
  const chosen = r => r.provider === "chatgpt" ? "chatgpt" : r.provider === "codex" && !String(r.model).startsWith("codex:") ? "codex:" + r.model : r.model;
  box.replaceChildren(...tradNodes(h("h4", { key:"title" }, "Roles"), ...Object.entries(DEFAULTS.roles || {}).map(([role, r]) => h("div", { key:"role:" + role, class:"lrow" }, h("span", { class:"t" }, role),
    h("select", { "data-def-role":role, "aria-label":"Default model for " + role }, modelOptionNodes(DEFAULTS.models, chosen(r))))),
    h("p", { key:"err", class:"err", id:"defaults-err" })));
  for (const select of box.querySelectorAll("select[data-def-role]")) { select.disabled = !edit; pickOption(select); }
}
async function saveDefaults(patch, control, undo) {
  const err = document.getElementById("defaults-err"); if (err) err.textContent = "";
  try {
    const r = await fetch("/api/board/defaults", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Not saved");
    DEFAULTS = d; delete SHARED.skills;
  } catch (e) { undo(); if (err) err.textContent = e.message; }
}
settings.addEventListener("change", (e) => {
  const r = e.target.closest && e.target.closest("select[data-def-role]");
  if (r) { const before = DEFAULTS?.roles?.[r.dataset.defRole]; saveDefaults({ roles: { [r.dataset.defRole]: { model: r.value } } }, r, () => { if (before) r.value = before.provider === "chatgpt" ? "chatgpt" : before.model; }); return; }
});
// Open panels are snapshots. Polling is paused while open; chat polling is independent.
const panel = document.getElementById("panel"), pbody = document.getElementById("pbody");
const scopedProofHref = (href) => {
  if (href.startsWith("/board/doc?") || href.startsWith("/board/doc-asset?")) {
    const asset = href.startsWith("/board/doc-asset?");
    const relative = new URLSearchParams(href.split("?")[1]).get("path");
    if (relative?.startsWith(RAY + "/")) return asset ? API + "/doc-asset?path=" + encodeURIComponent(relative) : docLink({path:relative});
  }
  return href;
};
const linkNode = (l) => h("a", { href:scopedProofHref(l.href), target:"_blank", rel:"noopener" }, l.label);
const diffFrameNode = (url) => h("a", { class:"difflink", href:url, target:"_blank", rel:"noopener" }, "Open the change");
/** Proof shown in the modal itself (owner 26 Nov: "cant we just embed it there in modal"). */
function fileLabel(l) {
  if (l.label.startsWith("commit ")) return "change " + l.label.slice(7, 14);
  const p = l.path || decodeURIComponent(l.href.split("path=")[1] || l.label);
  return p.split("/").pop() || l.label;
}
// The card window's address: #card=<result>.<index>, so a reload or Back reopens the same card.
function cardHash() {
  const params = new URLSearchParams((location.hash || "").slice(1));
  const m = /^(\\d+)\\.(\\d+)$/.exec(params.get("card") || "");
  return m ? { id: m[1], i: Number(m[2]) } : null;
}
// Owner 1 Dec: the running card shows the executor at work: what it says as it streams, each tool it calls, every
// validation run and the final verdict. Polls the task's progress lines every 1.5 s while the window is open.
function progressItem(x) {
  if (x.kind === "text") return h("p", null, x.text);
  if (x.kind === "tool") return h("div", { class:"tool" }, "› " + x.text);
  if (x.kind === "tool_end") return h("div", { class:"out" }, x.text);
  if (x.kind === "validation") return h("pre", { class:/^exit 0 /.test(x.text) ? "pass" : "fail" }, x.text);
  if (x.kind === "error") return h("p", { class:"err" }, x.text);
  return h("div", { class:"st" }, (x.n ? "Attempt " + x.n + " · " : "") + x.text + " · " + new Date(x.at).toLocaleTimeString());
}
function startProgress(session, el, initialView = "updates") {
  const current = () => panelCard === session;
  el.className = "worker-conversation";
  el.replaceChildren(...tradNodes(
    h("p", { key:"status", "data-worker-status":"1", "aria-live":"polite" }, "Loading activity…"),
    h("section", { key:"validation", class:"content-group", "data-worker-validation":"1" }, h("h3", { key:"h" }), h("pre", { key:"p", class:"check-output scroll-pane", tabindex:"0", "aria-label":"Validation output" })),
    h("section", { key:"brief", class:"content-group" }, h("h3", { key:"h" }, "Task brief"), h("pre", { key:"p", class:"check-output scroll-pane", tabindex:"0", "aria-label":"Task brief", "data-worker-brief":"1" }, "Loading…")),
    h("div", { key:"switch", class:"worker-view-switch", role:"group", "aria-label":"Worker activity view" }, h("button", { key:"u", type:"button", "data-worker-view":"updates", "aria-pressed":"true" }, "Updates"), h("button", { key:"t", type:"button", "data-worker-view":"tools", "aria-pressed":"false" }, "Tools")),
    h("div", { key:"updates", class:"worker-updates scroll-pane", "data-worker-updates":"1", tabindex:"0", "aria-label":"Worker updates" }, h("p", { class:"mute", "data-progress-placeholder":"1" }, "No updates yet.")),
    h("div", { key:"tools", "data-worker-tools":"1" }, h("div", { key:"list", class:"worker-tool-list scroll-pane", tabindex:"0", "aria-label":"Worker tools" }),
      h("section", { key:"diag", class:"content-group", "data-worker-diagnostics":"1" }, h("h3", { key:"h" }, "Diagnostics"), h("div", { key:"p", class:"scroll-pane", tabindex:"0", "aria-label":"Diagnostics" })))));
  for (const part of el.querySelectorAll("[data-worker-validation],[data-worker-tools],[data-worker-diagnostics]")) part.hidden = true;
  const updates = el.querySelector("[data-worker-updates]"), tools = el.querySelector("[data-worker-tools]");
  const toolList = tools.querySelector(".worker-tool-list"), diagnostics = tools.querySelector("[data-worker-diagnostics]");
  const status = el.querySelector("[data-worker-status]"), verdict = el.querySelector("[data-worker-validation]");
  const updateToggle = el.querySelector('[data-worker-view="updates"]'), toolsToggle = el.querySelector('[data-worker-view="tools"]');
  el.addEventListener("click", e => {
    const selected = e.target.closest("[data-worker-view]")?.dataset.workerView;
    if (!selected) return;
    updates.hidden = selected !== "updates";
    tools.hidden = selected !== "tools";
    updateToggle.setAttribute("aria-pressed", String(!updates.hidden));
    toolsToggle.setAttribute("aria-pressed", String(!tools.hidden));
  });
  if (initialView === "tools") toolsToggle.click();
  fetch(session.taskUrl, { cache:"no-store" }).then(r => {
    if (!r.ok) throw Error("Task brief unavailable");
    return r.json();
  }).then(d => { if (current()) el.querySelector("[data-worker-brief]").textContent = d.input || "No task brief recorded."; })
    .catch(() => { if (current()) el.querySelector("[data-worker-brief]").textContent = "Task brief unavailable."; });
  const pending = new Map();
  let from = 0, updateText = null, toolCount = 0;
  function addDiagnostic(item) {
    diagnostics.hidden = false;
    diagnostics.querySelector(".scroll-pane").append(...tradNodes(progressItem(item)));
  }
  function addTool(item) {
    const [legacyName, ...legacyArgs] = item.text.split(" ");
    const name = item.tool || legacyName, raw = item.input || legacyArgs.join(" ");
    let input = raw;
    try { input = JSON.parse(raw); } catch {}
    const title = typeof input === "object" && input?.description || name.replaceAll("_", " ");
    const key = "w" + (++chatToolSeq);
    const row = document.createElement("button"), timing = document.createElement("small");
    row.type = "button"; row.className = "worker-tool"; row.dataset.readTool = key;
    timing.textContent = "Running";
    row.append(Object.assign(document.createElement("span"), { textContent:title }), timing);
    toolList.prepend(row);
    toolsToggle.textContent = "Tools (" + (++toolCount) + ")";
    const tool = { name:title, tool:name, input, startedAt:item.at, ok:null };
    workerTools.set(key, tool);
    const id = item.callId || name, queue = pending.get(id) || [];
    queue.push({ tool, row, timing }); pending.set(id, queue);
  }
  function finishTool(item) {
    const [label, ...out] = item.text.split(": ");
    const id = item.callId || item.tool || label.replace(/ failed$/, ""), queue = pending.get(id);
    const entry = queue?.shift();
    if (!entry) { addDiagnostic(item); return; }
    if (!queue.length) pending.delete(id);
    const { tool, row, timing } = entry;
    tool.result = out.join(": ");
    tool.ok = item.failed === undefined ? !label.endsWith(" failed") : !item.failed;
    tool.endedAt = item.at;
    tool.durationMs = Math.max(0, Date.parse(item.at) - Date.parse(tool.startedAt));
    row.toggleAttribute("data-failed", !tool.ok);
    timing.textContent = (tool.ok ? "" : "Failed · ") + spanMs(tool.durationMs);
  }
  async function tick() {
    if (!current()) return;
    let d;
    try {
      const r = await fetch(session.taskUrl + "/progress?from=" + from, { cache:"no-store" });
      if (!r.ok) throw Error();
      d = await r.json();
    } catch {
      if (current() && !from) status.textContent = "Activity unavailable. Retrying…";
      if (current()) setTimeout(tick, 3000);
      return;
    }
    if (!current()) return;
    for (const item of d.items) {
      if (item.kind !== "text") {
        updateText = null;
        if (item.kind === "tool") addTool(item);
        else if (item.kind === "tool_end") finishTool(item);
        else if (item.kind !== "validation") addDiagnostic(item);
        continue;
      }
      if (!updateText) {
        updates.querySelector("[data-progress-placeholder]")?.remove();
        const row = document.createElement("article"), time = document.createElement("time");
        row.className = "worker-update";
        time.dateTime = item.at;
        time.textContent = new Date(item.at).toLocaleTimeString([], { hour:"numeric", minute:"2-digit" });
        updateText = document.createElement("p");
        row.append(time, updateText);
        updates.prepend(row);
      }
      updateText.textContent += item.text;
    }
    from = d.next;
    const attempt = d.task.attempts?.length || 0;
    const label = d.task.status === "failed" && d.task.recheck?.exit === 0
      ? "Worker attempt failed" : taskStatus(d.task);
    const nextStatus = label + (attempt > 1 && TASK_LIVE.includes(d.task.status) ? " · Attempt " + attempt + " of " + d.task.maxAttempts : "");
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    const check = d.task.recheck ? { validation:d.task.recheck, log:d.task.recheck.output } : d.attempts.filter(a => a.validation).at(-1);
    verdict.hidden = !check;
    if (check) {
      verdict.querySelector("h3").textContent = (d.task.recheck ? "Recheck: " : "Last check: ") + checkLabel(check.validation.exit);
      verdict.querySelector("pre").textContent = check.log || "";
    }
    if (TASK_LIVE.includes(d.task.status) || d.task.status === "planned") setTimeout(tick, 1500);
  }
  tick();
}
// Owner 2 Dec ("when i open it are old again why there are many tabs with handoffs etc"): the card window has no
// tabs. It shows the sentence, its state and its proof (files, pictures, commits); a worker's brief, live progress
// and check when a worker task is on it; the question with its buttons when it waits on the owner. Nothing else.
function checkLabel(exit) { return exit === 0 ? "Passed" : exit === 2 ? "Could not run" : "Failed"; }
function taskSectionNodes(task, ray = RAY) {
  const workerUrl = "/board/p/" + encodeURIComponent(ray) + "?worker=" + encodeURIComponent(task.id);
  return [h("section", { key:"task-validation", class:"card-section" }, h("div", { key:"head", class:"validation-heading" }, h("h3", { key:"h" }, "Validation"), h("button", { key:"b", type:"button", "data-task-rerun":"1" }, "Rerun validation")),
      h("p", { key:"notice", "data-task-notice":"1", "aria-live":"polite" }), h("div", { key:"check", "data-task-check":"1", "aria-live":"polite" }, h("p", { class:"mute" }, "Loading…"))),
    h("section", { key:"task-worker", class:"card-section" }, h("div", { key:"head", class:"worker-heading" }, h("h3", { key:"h", "data-task-state":"1" }, String(task.role)),
      h("a", { key:"a", class:"worker-link", href:workerUrl, "data-worker-ray":ray, "data-worker-chat":task.id, "data-worker-title":task.title }, "Worker activity")), h("div", { key:"outcome", "data-task-outcome":"1" })),
    h("section", { key:"task-brief", class:"card-section", "data-task-brief":"1" })];
}
// The brief stays hidden and Rerun disabled until the task's record has loaded.
function armTaskSections() {
  const brief = pbody.querySelector("[data-task-brief]"), rerun = pbody.querySelector("[data-task-rerun]");
  if (brief) brief.hidden = true;
  if (rerun) rerun.disabled = true;
}
async function fillTask(session) {
  const check = pbody.querySelector("[data-task-check]");
  if (!check || session.taskLoading) return;
  session.taskLoading = true;
  try {
    const res = await fetch(session.taskUrl, { cache: "no-store" }); if (!res.ok) throw Error("Task unavailable");
    const d = await res.json(); if (panelCard !== session) return;
    const signature = JSON.stringify([d.task.status, d.task.recheck, d.attempts]);
    if (signature !== session.taskSignature) {
      session.taskSignature = signature;
      const attempt = d.attempts.at(-1);
      const recheck = d.task.recheck;
      const last = recheck ? { validation: recheck, log: recheck.output } : d.attempts.filter(a => a.validation).at(-1);
      const button = pbody.querySelector("[data-task-rerun]");
      button.disabled = !P?.editEnabled || !["done", "applied", "failed"].includes(d.task.status) || !!session.rechecking;
      const passed = last?.validation.exit === 0;
      const state = {planned:"Queued", running:"Running", validating:"Checking", fixing:"Retrying", done:"Done", applied:"Applied", failed:"Failed"}[d.task.status] || d.task.status;
      const substate = session.c ? ({ validating:"Checking", fixing:"Retrying" })[d.task.status] :
        last && ["done", "applied", "failed"].includes(d.task.status) ? "" : state;
      pbody.querySelector("[data-task-state]").textContent = d.task.role + (substate ? " · " + substate : "");
      const badge = pbody.querySelector("[data-card-state]");
      if (badge) {
        const cardState = colOf(session.id, session.c, d.task);
        badge.className = "card-state " + cardState;
        badge.textContent = cardStateLabel(cardState);
        badge.hidden = !!last && (passed ? cardState === "done" : cardState === "failing");
      }
      pbody.querySelector("[data-task-outcome]").textContent = !recheck && attempt?.reply && attempt.reply !== "(no final text)" ? attempt.reply.trim() : "";
      tradInto(check, h(Fragment, null,
        d.task.checks ? h("p", { key:"scope", class:"validation-scope" }, h("strong", null, last ? "What was checked" : "What the check will measure"), h("br", null), String(d.task.checks)) : null,
        last ? h("p", { key:"state", class:"check-state " + (passed ? "pass" : "fail") }, (recheck ? "Recheck: " : "") + checkLabel(last.validation.exit) + (!recheck && last.n > 1 ? " · attempt " + last.n : "")) : h("p", { key:"state", class:"mute" }, "No verdict yet."),
        last?.log ? h("pre", { key:"log", class:"check-output validation-output", tabindex:"0", "aria-label":"Validation output" }, last.log.trim()) : null));
      const brief = pbody.querySelector("[data-task-brief]");
      if (brief.hidden && (d.input || d.validate)) {
        brief.hidden = false;
        tradInto(brief, h(Fragment, null, d.input ? h("h3", { key:"ih" }, "Assignment") : null, d.input ? h("pre", { key:"i", class:"check-output scroll-pane", tabindex:"0", "aria-label":"Assignment" }, d.input) : null,
          d.validate ? h("h3", { key:"vh" }, "Validation script") : null, d.validate ? h("pre", { key:"v", class:"check-output scroll-pane", tabindex:"0", "aria-label":"Validation script" }, d.validate) : null));
      }
    }
    if (!["done", "applied", "failed"].includes(d.task.status)) setTimeout(() => { if (panelCard === session) fillTask(session); }, 3000);
  } catch (err) { if (panelCard === session) check.textContent = err.message; }
  finally { session.taskLoading = false; }
}
pbody.addEventListener("click", async e => {
  const button = e.target.closest("[data-task-rerun]");
  const session = panelCard;
  if (!button || button.disabled || !session?.taskUrl || session.rechecking) return;
  const notice = pbody.querySelector("[data-task-notice]");
  session.rechecking = true;
  button.disabled = true;
  notice.textContent = "";
  button.textContent = "Checking…";
  try {
    const response = await withPageToken(session.taskUrl + "/validate", "{}");
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Could not run the check");
    const task = P?.tasks?.find(t => session.taskUrl === "/api/rays/" + encodeURIComponent(RAY) + "/tasks/" + encodeURIComponent(t.id));
    if (task) { task.recheck = result; render(); }
    if (SHARED.workers) loadShared("workers");
    if (panelCard !== session) load(true);
  } catch (error) {
    if (panelCard === session) notice.textContent = error.message;
  } finally {
    session.rechecking = false;
    if (panelCard === session) {
      button.textContent = "Rerun validation";
      button.disabled = false;
      await fillTask(session);
    }
  }
});
function openTaskCard(task, ray) {
  const session = { taskUrl: "/api/rays/" + encodeURIComponent(ray || RAY) + "/tasks/" + encodeURIComponent(task.id) };
  beginPanel(session);
  panel.classList.toggle("card-modal", true);
  panelRender(h("article", { class:"pcard card-detail" }, h("header", { key:"head" }, h("h2", null, String(task.title))), taskSectionNodes(task, ray || RAY))); armTaskSections();
  showPanel(); void fillTask(session);
}
// Proof: the files, pictures, commits and pages the card's proof names, plus each applied handoff's commit.
function cardProofNodes(c) {
  const tabs = (c.modalTabs || (c.proofLinks || []).map(l => ({ ...l, kind: l.label.startsWith("commit ") ? "diff" : "file", label: fileLabel(l) })))
    .filter(t => t.kind !== "card" && t.kind !== "check" && t.kind !== "diff" && !t.href?.startsWith("/board/diff"));
  const pictures = tabs.filter(t => t.kind === "file" && t.preview === "image" && t.href);
  const links = tabs.filter(t => !pictures.includes(t)).map(t => t.href
    ? h('a', { href:scopedProofHref(t.href), target:'_blank', rel:'noopener', title:t.path || t.href }, String(t.label))
    : h('span', { title:t.path || '' }, String(t.label)));
  const entries = c.proofs?.length ? c.proofs : (c.proof ? [c.proof] : []);
  const latest = entries.at(-1), earlier = entries.slice(0, -1).reverse();
  return [latest ? h('p', { class:'card-proof-text' }, String(latest)) : null,
    earlier.length ? h('div', null, h('h4', null, 'Earlier evidence (' + earlier.length + ')'), h('div', { class:'scroll-pane', tabindex:'0', 'aria-label':'Earlier evidence' },
      earlier.map(text => h('p', { class:'card-proof-text' }, String(text))))) : null,
    links.length ? h('div', { class:'card-files' }, links) : null,
    ...pictures.map(t => h('a', { class:'pview', href:scopedProofHref(t.href), target:'_blank', rel:'noopener' }, h('img', { loading:'lazy', src:scopedProofHref(t.href), alt:String(t.label) })))].filter(Boolean);
}
const cardStateLabel = state => ({planned:"Not checked yet", running:"Running", done:"Passing", failing:"Failing", waiting:"Waiting on you"})[state] || state;
function openCard(id, i) {
  const r = P?.results.find(x => x.id === id), c = r && r.cards.find(x => x.index === i);
  if (!c) return;
  const task = linkedTask(c), state = colOf(r.id, c, task);
  const previous = linkedTasks(c).filter(candidate => candidate.id !== task?.id);
  const acceptance = (c.acceptance || "").split(String.fromCharCode(10)).filter(Boolean);
  const needsVerification = acceptance.length && c.proof && !task && state === "planned";
  const criteria = acceptance.length ? h('section', { key:'criteria', class:'card-section card-acceptance' }, h('h3', null, 'What counts as passing'),
    h('ul', null, acceptance.map(line => h('li', null, line))), !task && state !== 'done' ? h('p', { class:'mute' }, 'No check has verified these criteria yet.') : null) : null;
  const earlierTasks = !previous.length ? null : h('section', { key:'earlier', class:'card-section task-history' }, h('h3', null, 'Earlier tasks (' + previous.length + ')'),
    h('div', { class:'scroll-pane', tabindex:'0', 'aria-label':'Earlier tasks' }, previous.map(t => h('a', { 'data-worker-chat':t.id, 'data-worker-title':t.title,
      href:'/board/p/' + encodeURIComponent(RAY) + '?worker=' + encodeURIComponent(t.id) }, String(t.title)))));
  const session = { id, i, c, taskUrl: task ? "/api/rays/" + encodeURIComponent(RAY) + "/tasks/" + encodeURIComponent(task.id) : null };
  beginPanel(session);
  panel.classList.toggle("card-modal", true);
  const norm = String(c.text || "").trim().replace(/^\\*\\s*/, "").replace(/\\s*\\([^()]*\\)\\s*$/, "").trim();
  const handoff = (P.cardHandoffs || []).find(x => x.card === norm);
  const proof = cardProofNodes(c);
  const hasDecision = !!(c.decision || c.decisionItem);
  const decision = key => h('section', { key, class:'card-section' }, decisionNode(c), decisionSharingNode(c));
  const pendingChoice = hasDecision && (!c.decisionItem || decisionOpen(c.decisionItem));
  panelRender(h('article', { class:'pcard card-detail' }, h('header', { key:'head' }, h('div', { class:'card-result' }, String(r.title)), h('h2', null, String(norm || c.text)),
      h('span', { 'data-card-state':'1', class:'card-state ' + state }, needsVerification ? 'Needs verification' : String(cardStateLabel(state))),
      handoff?.chip ? ' ' : null, handoff?.chip ? h('span', { class:'card-state' }, String(handoff.chip)) : null),
    criteria, pendingChoice ? decision('choice') : null,
    !task && c.cause?.kind === 'failed' && c.cause.reason ? h('section', { key:'cause', class:'card-section' }, h('p', null, String(c.cause.reason))) : null,
    proof.length ? h('section', { key:'proof', class:'card-section' }, h('h3', null, acceptance.length && !task && state !== 'done' ? 'Previous evidence' : 'Evidence'), proof) : null,
    task ? taskSectionNodes(task) : null,
    hasDecision && !pendingChoice ? decision('decided') : null,
    earlierTasks, P.editEnabled && !newChatButton.hidden ? h('div', { key:'chats', class:'card-chat-actions' }, h('div', { 'data-card-chats':'1' }),
      h('button', { type:'button', 'data-card-new-chat':'1' }, 'New chat for this card')) : null));
  if (task) armTaskSections();
  pbody.querySelector("[data-card-new-chat]")?.addEventListener("click", () => showNewChat({ result:id, index:i, title:c.text }));
  loadDecisionSharing(c);
  drawCardChats();
  showPanel();
  if (TASK_BOARD && typeof history !== "undefined") history.replaceState({ ...history.state, boardModal: true }, "", "#card=" + id + "." + i);
  if (task) void fillTask(session);
}
async function hydrateJob(el, recovered = false) {
  try {
    const response = await fetch((el.dataset.ray ? "/api/board/project/" + encodeURIComponent(el.dataset.ray) : API) + "/job/" + encodeURIComponent(el.dataset.job), { cache: "no-store" });
    if (!response.ok) throw Error("Request details unavailable");
    const t = await response.json();
    if (!el.isConnected) return;
    const patchText = (selector, value) => {
      const node = el.querySelector(selector), top = node.scrollTop;
      if (node.textContent !== value) node.textContent = value;
      node.scrollTop = top;
    };
    patchText(".req", t.prompt || "No recorded request");
    patchText(".rep", t.reply || "No recorded reply");
    const base = (a) => String(typeof a === "string" ? a : (a?.name || a?.path || "")).split(String.fromCharCode(92)).join("/").split("/").pop();
    tradInto(el.querySelector(".attachments"), t.attachments?.length ? h(Fragment, null, h("div", { key:"lbl", class:"lbl" }, "Sent with the request"),
      h("ul", { key:"list", class:"flist" }, t.attachments.map((a, i) => h("li", { key:"a" + i }, base(a))))) : null);
    const isImg = (f) => /[.](png|jpe?g|gif|webp|svg)$/i.test(decodeURIComponent(f.href) + " " + (f.label || "")) && f.href.includes("/board/doc-asset");
    tradInto(el.querySelector(".artifacts"), t.files?.length ? h(Fragment, null, h("div", { key:"lbl", class:"lbl" }, "Returned files"), h("ul", { key:"list", class:"flist" }, t.files.map((f, i) =>
      h("li", { key:"f" + i }, linkNode(f), isImg(f) ? h("a", { class:"thumb", href:f.href, target:"_blank", rel:"noopener" }, h("img", { loading:"lazy", src:f.href, alt:"" })) : null)))) : null);
    if (t.appliedCommit && (recovered || !el.querySelector(".diff a"))) {
      const url = "/board/diff?ray=" + encodeURIComponent(RAY) + "&hash=" + encodeURIComponent(t.appliedCommit);
      // The header line already links the applied commit; don't repeat it.
      tradInto(el.querySelector(".diff"), /Applied commit/.test(el.querySelector(".links")?.textContent || "") ? null : linkNode({href:url,label:"Applied commit " + t.appliedCommit.slice(0,7)}));
    } else if (t.overlayLink && (recovered || !el.querySelector(".diff a"))) tradInto(el.querySelector(".diff"), diffFrameNode(t.overlayLink));
  } catch (err) { if (el.isConnected) el.querySelector(".artifacts").textContent = err.message; }
}
pbody.addEventListener("click", e => {
  const d = e.target.closest && e.target.closest("button[data-dismiss]"); if (!d) return;
  const form = d.closest("form"); if (!form) return;
  form.dataset.dismiss = "1"; form.noValidate = true; // a dismissal needs no text (owner 27 Nov)
  form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
});
function saveCardQuestionnaire(e) {
  const field = e.target.closest?.("#card-decision-form fieldset");
  if (field) {
    const custom = field.querySelector("textarea[data-custom-answer]"), own = field.querySelector("[data-custom-choice]");
    if (custom && e.target === custom && custom.value.trim()) {
      if (own) own.checked = true;
      else {
        const chosen = field.querySelector("input:checked");
        if (chosen) chosen.checked = false;
      }
    } else if (e.target === own && own.checked && e.type === "change") {
      field.querySelector("textarea")?.focus();
    } else if (custom && e.target.type === "radio" && e.target.value && e.target.checked) custom.value = "";
  }
  const form = e.target.closest?.("form[data-questionnaire]");
  if (!form) return;
  const r = P?.results.find(r => r.id === panelCard?.id), c = panelCard?.c || r?.cards.find(c => c.index === panelCard?.i);
  if (c?.decisionItem?.decision) saveQuestionnaireDraft(c.decisionRay || RAY, c.decision, c.decisionItem.decision, form);
}
pbody.addEventListener("input", saveCardQuestionnaire);
pbody.addEventListener("change", saveCardQuestionnaire);
// A chosen option clears when clicked again, where a note alone is also an answer.
pbody.addEventListener("pointerdown", e => { const i = e.target.closest?.(".question-option")?.querySelector("input[type=radio]"); if (i) i.dataset.was = i.checked ? "1" : ""; });
pbody.addEventListener("click", e => {
  const i = e.target.closest?.(".question-option input[type=radio]");
  if (!i || i.dataset.was !== "1" || !i.closest("fieldset")?.querySelector("textarea")) return;
  i.checked = false; i.dataset.was = ""; saveCardQuestionnaire({ target: i });
});
pbody.addEventListener("submit", async e => {
  if (e.target.id !== "card-decision-form") return;
  e.preventDefault();
  const form = e.target, button = form.querySelector("button[type=submit]") || form.querySelector("button"), output = form.querySelector("output");
  const r = P?.results.find(r => r.id === panelCard?.id), c = panelCard?.c || r?.cards.find(c => c.index === panelCard?.i);
  if (P?.decisionEnabled === false || !c?.decisionItem || button.disabled) return;
  const data = new FormData(form);
  button.disabled = true;
  try {
    const payload = JSON.stringify({ray:c.decisionRay || RAY,id:c.decision,...(form.dataset.questionnaire ? {answers:form.dataset.retry ? c.decisionItem.answer.answers : questionnaireAnswers(c.decisionItem.decision, form)} : {key:form.dataset.dismiss ? "dismissed" : (data.get("key") || ""),note:form.dataset.dismiss ? "" : (data.get("note") || "")})});
    const response = await withPageToken("/api/decisions/answer", payload);
    const result = await response.json();
    if (!response.ok) throw Error(result.error || "Answer failed");
    if (form.dataset.questionnaire) {
      const ray = c.decisionRay || RAY;
      const decision = encodeURIComponent(result.next || c.decision);
      location.href = VIEW === "decisions" && ray === RAY
        ? placeHref("decisions") + "&decision=" + decision
        : "/board/p/" + encodeURIComponent(ray) + "?decision=" + decision;
      return;
    }
    c.decisionItem.answer = result.answer; c.decisionItem.state = "answered";
    const inboxItem = P?.decisionInbox?.find(x => x.id === c.decision);
    if (inboxItem) Object.assign(inboxItem, c.decisionItem);
    drawDecisionCount();
    const section = form.closest(".card-decision");
    const saved = document.createElement("p"); saved.className = "decision-answer"; saved.textContent = "Answered: " + answerText(c.decisionItem);
    if (form.dataset.questionnaire) {
      clearQuestionnaireDraft(c.decisionRay || RAY, c.decision);
      if (section) section.replaceWith(...tradNodes(decisionNode(c)));
    } else form.replaceWith(saved);
    refreshBoardActivity();
    document.dispatchEvent(new Event("decision-answered"));
    // Owner 1 Dec "pressed submit and now what, modal didn't even close": the window closes and the chat shows the
    // answer waiting for the session's next turn.
    if (panelCard?.c === c || (r && panelCard?.id === r.id)) closePanel();
    if (typeof chatStatus !== "undefined" && chatStatus) chatStatus.textContent = form.dataset.dismiss ? "Dismissed" : "Answer saved";
    if (typeof loadChat === "function") { loadChat(); setTimeout(() => loadChat(), 1500); }
  } catch(err) { output.textContent=err.message; } finally { button.disabled=false; }
});
// Conversation links open in the Chrome profile signed in to ChatGPT when this machine sets one; else a normal tab.
pbody.addEventListener("click", async e => {
  const a = e.target.closest("a.chat-link");
  if (!a || e.ctrlKey || e.metaKey) return;
  e.preventDefault();
  const r = await fetch("/api/open-chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: a.href }) }).catch(() => null);
  if (!r || !r.ok) window.open(a.href, "_blank", "noopener");
});
pbody.addEventListener("click", async e => {
  const button = e.target.closest(".rescue");
  if (!button) return;
  const el = button.closest(".job"), status = el.querySelector(".rescue-status");
  button.disabled = true; status.textContent = "Recovering…";
  try {
    const result = await post("/api/rays/" + encodeURIComponent(el.dataset.ray || RAY) + "/jobs/" + encodeURIComponent(el.dataset.job) + "/rescue", {});
    status.textContent = result.message;
    await hydrateJob(el, true);
  } catch (err) { status.textContent = err.message; }
  finally { button.disabled = false; }
});
// One history entry per modal session; opening another item replaces its content.
function beginPanel(card) {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  ++docRequest;
  panelCard = card; panel.classList.toggle("wide", false); panel.classList.toggle("card-modal", false);
  if (typeof history !== "undefined" && cardHash()) history.replaceState({...history.state}, "", location.pathname + location.search);
  if (typeof history !== "undefined" && !history.state?.boardModal) history.pushState({ ...history.state, boardModal: true }, "");
}
function showPanel() { panel.hidden = false; pveil.hidden = false; panel.scrollTop = 0; }
// A part of a window drawn by the renderer; what was there before is dropped on its first draw.
function tradInto(el, vnode) {
  if (!el) return;
  if (!el.tradOwned) { el.replaceChildren(); el.tradOwned = true; }
  tradRender(vnode, el);
}
// Owner 10 Dec: a window's content is drawn with the TradJS renderer and then placed in the window as it is.
function panelRender(vnode) {
  const host = document.createElement("div");
  tradRender(vnode, host);
  pbody.replaceChildren(...host.childNodes);
}
// Nodes drawn by the renderer, handed over to be placed by the caller (a form's fields, a row of buttons).
function tradNodes(...vnodes) {
  const host = document.createElement("div");
  tradRender(h("div", null, vnodes.filter(Boolean)), host);
  return [...host.firstElementChild.childNodes];
}
// What a list of drawn nodes says, to tell whether a part of the page needs drawing again.
function nodesSignature(nodes) {
  const serializer = new XMLSerializer();
  return nodes.map(node => node.nodeType === 1 ? serializer.serializeToString(node) : node.textContent).join('');
}
function panelDocNode(title) {
  return h("div", { class:"pcard" }, h("h2", { key:"title" }, String(title ?? "")), h("div", { key:"doc", class:"board-document" }, "Loading…"));
}
function tableNode(key, head, rows) {
  return h("table", { key }, h("tbody", { key:"body" }, h("tr", { key:"head" }, head.map((text, i) => h("th", { key:"h" + i }, text))),
    rows.map((row, i) => h("tr", { key:"r" + i, class:row.miss ? "miss" : undefined }, row.cells.map((cell, j) => h("td", { key:"c" + j }, String(cell ?? "")))))));
}
function panelNoteNode(title, text, kind) {
  return h("div", { class:"pcard " + (kind || "trace") }, h("h2", { key:"title" }, title), h("p", { key:"note", class:"mute" }, text));
}
// Owner 27 Nov: see the context the session sends with every call, and what it costs; from the usage proxy's records.
const kTok = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(n);
const usd = (n) => "$" + (n >= 10 ? n.toFixed(0) : n.toFixed(2));
const WHY = { normal_growth: "only the new messages were new", ttl_expired: "cache expired (idle over an hour)", system_changed: "instructions changed (rules, tools or memory)", history_rewritten: "earlier messages changed", model_changed: "model changed", first_call: "first call of the session" };
function usageTabsNode(start) {
  return h("div", { key:"tabs", class:"card-tabs ctx-tabs" },
    h("button", { key:"now", type:"button", "aria-selected":start ? undefined : "true", "data-ctx-now":start ? "1" : undefined }, "Now"),
    h("button", { key:"start", type:"button", "aria-selected":start ? "true" : undefined, "data-start-ctx":start ? undefined : "1" }, "At start"));
}
async function usageModal(kind) {
  const request = { usage: kind };
  const note = text => panelRender(h("div", { class:"pcard usage" }, h("p", { key:"note" }, text)));
  beginPanel(request); note("Loading…"); showPanel();
  let u; try { u = await (await fetch("/api/rays/" + encodeURIComponent(RAY) + "/usage", { cache: "no-store" })).json(); } catch { u = null; }
  if (panelCard !== request) return;
  if (!u || u.error) { note("No usage records" + (u?.error ? ": " + u.error : "")); return; }
  if (kind === "context") {
    const l = u.last; if (!l) { note("No calls recorded for the live session."); return; }
    const total = l.sysChars + l.toolsChars + l.msgsChars || 1;
    const part = (key, n, c) => h("i", { key, style:"width:" + (100 * n / total).toFixed(1) + "%;background:" + c });
    panelRender(h("div", { class:"pcard usage", "data-view":"now" }, usageTabsNode(false), h("h2", { key:"title" }, "Context"),
      h("div", { key:"big", class:"big" }, kTok(l.contextTokens) + " tokens"),
      h("p", { key:"about" }, "sent with every call · " + l.msgCount + " messages · " + l.toolCount + " tools · " + l.model),
      h("div", { key:"bar", class:"ctxbar" }, part("sys", l.sysChars, "var(--busy)"), part("tools", l.toolsChars, "var(--mute)"), part("msgs", l.msgsChars, "var(--done)")),
      tableNode("parts", ["Part", "Characters", "Share"], [["Instructions", l.sysChars], ["Tools", l.toolsChars], ["Conversation", l.msgsChars]].map(([n, c]) => ({ cells:[n, kTok(c), (100 * c / total).toFixed(0) + "%"] }))),
      h("h3", { key:"calls" }, "Last calls"),
      tableNode("last", ["Time", "From cache", "Written", "Why", "Cost"], u.calls.slice(0, 15).map(c => ({ miss:!!c.reason && c.reason !== "normal_growth",
        cells:[new Date(c.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), kTok(c.cacheRead), kTok(c.cacheWrite + c.uncached), WHY[c.reason] || c.reason, usd(c.usd)] })))));
  } else {
    const s = u.session24h, r = u.ray24h;
    panelRender(h("div", { class:"pcard usage" }, h("h2", { key:"title" }, "Spend, last 24 hours"), h("div", { key:"big", class:"big" }, usd(r.usd)),
      h("p", { key:"about" }, r.calls + " calls for this project at API prices · this session " + usd(s.usd) + " in " + s.calls + " calls"),
      tableNode("session", ["", "This session"], [{ cells:["Read from cache", kTok(s.cacheRead) + " tokens"] }, { cells:["Written to cache", kTok(s.cacheWrite) + " tokens"] }]),
      h("h3", { key:"misses" }, "Cache misses, whole project"),
      u.misses.length ? tableNode("missed", ["Why", "Calls", "Tokens rebuilt"], u.misses.map(m => ({ cells:[WHY[m.reason] || m.reason, m.calls, kTok(m.wasted)] }))) : h("p", { key:"none" }, "None.")));
  }
}
// Owner 28 Nov: the exact context the session started with, and the tools it has.
document.addEventListener("click", async (e) => {
  const b = e.target.closest && e.target.closest("[data-start-ctx]"); if (!b) return;
  if (!pbody.querySelector(".usage")) return;
  const request = panelCard;
  const draw = (...children) => { if (panelCard === request) panelRender(h("div", { class:"pcard usage" }, usageTabsNode(true), children)); };
  draw(h("p", { key:"note" }, "Loading…"));
  let c; try { c = await (await fetch("/api/rays/" + encodeURIComponent(RAY) + "/start-context", { cache: "no-store" })).json(); } catch { c = null; }
  if (!c || c.error || !c.at) { draw(h("p", { key:"note" }, "The start of this session is not in the records.")); return; }
  draw(h("h2", { key:"title" }, "At start"), h("p", { key:"when" }, new Date(c.at).toLocaleString() + " · " + c.model),
    h("h3", { key:"tools" }, "Tools (" + c.tools.length + ")"),
    h("p", { key:"names" }, c.tools.flatMap((t, i) => [i ? " " : null, h("code", { key:"tool:" + i, title:t.description }, t.name)])),
    c.system.map((t, i) => tracePayloadNode("system:" + i, "Instructions " + (i + 1) + " · " + t.length + " characters", t)),
    tracePayloadNode("first", "First message", c.firstMessage));
});
document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-ctx-now]")) usageModal("context"); });
// Owner 1 Dec: on a harness project, Context shows exactly what the model reads each turn, section by section.
async function harnessContext() {
  const session = { usage: "harness-context" };
  beginPanel(session);
  const draw = (...children) => panelRender(h("article", { class:"pcard planner-context" }, h("h2", { key:"title" }, "What the agent can see"), children));
  draw(h("p", { key:"note", class:"mute" }, "Loading…"));
  showPanel();
  let d;
  try {
    const response = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/harness-context", { cache:"no-store" });
    if (response.ok) d = await response.json();
    else if (response.status === 404 && panelCard === session) return usageModal("context");
  } catch {}
  if (panelCard !== session) return;
  if (!d) { draw(h("p", { key:"note", class:"mute" }, "The agent's context is unavailable. Reopen it to retry.")); return; }
  const sources = [
    ["This board", "The project goal, cards, acceptance criteria, and recorded evidence.", "GOALS.md"],
    ["Your input", "New messages and decisions awaiting an answer.", "Next message"],
    ["Worker progress", "Task status and validation results. The planner can open the detailed logs when needed.", "Worker tasks"],
    ["Project notes", "The project README, the latest resume note, and the status saved from earlier turns.", "README.md"],
  ].filter(([, , title]) => d.sections.some(section => section.title === title));
  const automation = P?.editEnabled && activity?.state === "idle";
  draw(h("p", { key:"note", class:"mute" }, "A snapshot for its next turn. Open Details on a reply to inspect that past turn."),
    h("dl", { key:"summary", class:"context-summary" }, sources.map(([title, explanation]) =>
      h("div", { key:title }, h("dt", { key:"title" }, title), h("dd", { key:"about" }, explanation)))),
    h("section", { key:"technical", class:"context-technical" }, h("h3", { key:"title" }, "Prompt details and usage"),
      Number.isSafeInteger(lastUsage?.todayTokens) ? h("p", { key:"usage" }, fmtN(lastUsage.todayTokens) + " tokens across agent turns today (UTC), including cached input.") : null,
      d.sections.map((section, i) => tracePayloadNode("section:" + i, section.title, section.text))),
    automation ? h("button", { key:"automation", type:"button", "data-context-automation":"1" }, activity.paused ? "Resume automatic work" : "Pause automatic work") : null,
    automation ? h("output", { key:"status", "data-automation-status":"1", "aria-live":"polite" }) : null);
}

document.addEventListener("board-layer-replaced", () => {
  if (panelCard) {
    if (typeof history !== "undefined" && cardHash()) history.replaceState({...history.state}, "", location.pathname + location.search);
    hidePanel();
  } else ++docRequest;
});
function hidePanel() {
  ++docRequest; panel.classList.toggle("wide", false); panel.classList.toggle("card-modal", false); panel.hidden = true; pveil.hidden = true; panelCard = null;
  pbody.replaceChildren(); load(true);
}
function closePanel() {
  if (panel.hidden) return;
  if (typeof history !== "undefined" && history.state?.boardModal) history.back();
  else hidePanel();
}
if (typeof window !== "undefined" && typeof history !== "undefined") {
  // Reloading a modal history entry must not leave an invisible modal entry behind.
  if (history.state?.boardModal) history.replaceState({ ...history.state, boardModal: false }, "");
  window.addEventListener("popstate", () => {
    const wanted = cardHash();
    if (wanted && P?.results.some(r => r.id === wanted.id && r.cards.some(c => c.index === wanted.i))) {
      if (!(panelCard?.c && panelCard.id === wanted.id && panelCard.i === wanted.i)) openCard(wanted.id, wanted.i);
    } else if (!panel.hidden) hidePanel();
  });
}
document.getElementById("pclose").onclick = closePanel;
const pveil = document.getElementById("pveil"); pveil.onclick = closePanel;
// Owner 10 Dec: every window closes on a click outside it. A window that is busy saving keeps itself open through its cancel handler.
let dialogPress = null;
document.addEventListener("mousedown", e => { dialogPress = e.target; });
document.addEventListener("click", e => {
  const d = e.target;
  if (!(d instanceof HTMLDialogElement) || !d.open || dialogPress !== d) return;
  const r = d.getBoundingClientRect();
  if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
  if (d.dispatchEvent(new Event("cancel", { cancelable:true }))) d.close();
});

/** A decision with no card on this project (or another project's): same modal, decision only. */
// Owner 1 Dec "clicking on decision still doesn't work": the click did nothing while the project data was still
// loading (or the decision was not in it). The window now opens at once and the one decision is fetched by itself.
async function openDecision(ray, id, shareNow = false) {
  const local = ray === RAY && P ? (P.decisionInbox || []).find(x => x.id === id) || P.results.flatMap(r => r.cards).find(c => c.decision === id)?.decisionItem : null;
  const show = (x) => {
    const c = { text: x.decision.title, decision: id, decisionItem: x, decisionRay: ray, jobs: [] };
    if (panelCard?.decisionLoading === id) panelCard = { c }; else beginPanel({ c });
    panelRender(h('div', { class:'pcard' }, decisionSharingNode(c), decisionNode(c), h('div', { class:'dec-links' }, ray === RAY ? null : h('span', { key:'ray' }, ray + ' · '), decisionLinksNode(ray, id))));
    loadDecisionSharing(c, shareNow);
    showPanel();
  };
  if (local?.decision) return show(local);
  if (P?.decisionEnabled === false) return;
  beginPanel({ decisionLoading: id });
  const request = docRequest;
  panelRender(h("div", { class:"pcard" }, h("p", { class:"mute" }, "Loading…"))); showPanel();
  let x = null;
  try {
    const r = await fetch("/api/board/project/" + encodeURIComponent(ray) + "/decision?format=json&id=" + encodeURIComponent(id), { cache: "no-store" });
    if (r.ok) x = await r.json();
  } catch {}
  if (request !== docRequest || panelCard?.decisionLoading !== id) return;
  if (!x?.decision) { panelRender(h("div", { class:"pcard" }, h("p", null, id + " not found"))); return; }
  show(x);
}
window.__openDecision = openDecision;
// Decision ids in the chat open the decision window in place instead of reloading the page.
document.getElementById("log")?.addEventListener("click", (e) => {
  const d = e.target.closest && e.target.closest("a[href]");
  if (!d || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  if (openChatDocument(e, d) || !d.dataset.decision) return;
  e.preventDefault(); e.stopPropagation(); openDecision(RAY, d.dataset.decision);
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && !panel.hidden) { e.preventDefault(); closePanel(); } });
// Chat: the ray's live session transcript, newest at the bottom.
let tokenRefresh;
function refreshPageToken() {
  tokenRefresh ??= fetch("/api/board/page-token", { method:"POST", cache:"no-store", signal:AbortSignal.timeout(5000) })
    .then(async response => {
      if (!response.ok) throw Error("Could not refresh this tab’s connection.");
      const { token } = await response.json();
      if (typeof token !== "string" || !token) throw Error("Could not refresh this tab’s connection.");
      DECISION_TOKEN = token;
    }).finally(() => { tokenRefresh = undefined; });
  return tokenRefresh;
}
async function withPageToken(url, body, signal) {
  const send = () => fetch(url, { method:"POST", signal, body, headers: {
    "content-type":"application/json", "x-decision-token":DECISION_TOKEN,
  } });
  const token = DECISION_TOKEN;
  const first = await send();
  if (first.status !== 403 || signal?.aborted) return first;
  // These board routes reject a stale token before processing the request.
  if (token === DECISION_TOKEN) await refreshPageToken();
  return send();
}
const log = document.getElementById("log"), olderBtn = document.getElementById("older");
let chat = { end: 0, before: null, signature: "" };
let chatLoading = false;
const compose = document.getElementById("chat-compose"), chatText = document.getElementById("chat-text"), sendBtn = document.getElementById("chat-send"), chatStatus = document.getElementById("chat-status");
compose.onsubmit = async (e) => {
  e.preventDefault();
  const id = activeChat, project = selectedProject, text = chatText.value, state = composerState(), images = state.images;
  if (sendBtn.disabled || !text.trim() && !images?.length) return;
  state.sending = true; state.error = false; state.status = "Sending…"; state.text = text;
  paintComposer();
  try {
    if (id) {
      await sendParallelMessage(id, text, state, images);
    } else if (!TASK_BOARD) {
      await sendFirstProjectMessage(project, text, state, images);
    } else {
      // Preserve the draft if waiting for the planner endpoint times out.
      await Promise.race([modelSave, new Promise((r) => setTimeout(r, 1500))]);
      const settings = { model:modelSel?.value || "default" };
      const message = images?.length ? await chatMessageFor(state, text, images, settings) : { ...settings, text };
      let response;
      try { response = await withPageToken("/api/rays/" + encodeURIComponent(RAY) + "/chat", JSON.stringify(message), AbortSignal.timeout(60000)); }
      catch { throw Error("Could not confirm delivery. Your draft is still here."); }
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(response.status === 403 ? "This tab could not connect to the board. Your draft is still here." : result.message || result.error || "Send failed");
      const lean = document.getElementById("lean-reply");
      if (result.mode === "lean") { lean.hidden = false; lean.replaceChildren(Object.assign(document.createElement("p"), { className: "q", textContent: text }), Object.assign(document.createElement("p"), { textContent: result.reply })); }
      state.status = result.mode === "lean" ? "Answered from the board" + (result.costUsd ? " · $" + result.costUsd.toFixed(4) : "") : result.mode === "fallback" ? "Not sent to session. Saved to " + result.file + " (" + result.reason + ")." : result.mode === "inbox" ? "Sent · the session gets it after the command it is running" : result.message;
      await loadChat();
    }
    state.retry = null;
    clearSentImages(state, images);
    if (state.text === text) state.text = "";
    keepDraft(state.id, state.text);
    if (activeChat === id && chatText.value === text) chatText.value = "";
  } catch (err) {
    state.status = err.message;
    state.error = true;
  } finally {
    state.sending = false;
    if (activeChat === id && (id || TASK_BOARD || selectedProject === project)) paintComposer();
  }
};
// Owner 10 Dec: the board's pages draw with the TradJS renderer (h builds a node, tradRender patches a container).
${CHAT_MARKDOWN_JS}
// Owner 28 Nov: tool input and output read as code blocks, one per input field, strings as written (real line breaks).
function toolInputBlocks(input) {
  const block = (v, key) => h("pre", { key, class:"codeblock" }, h("code", null, typeof v === "string" ? v : JSON.stringify(v ?? null, null, 2)));
  if (!input || typeof input !== "object" || Array.isArray(input)) return [block(input, "input")];
  return Object.entries(input).flatMap(([k, v]) => [h("h4", { key:"k:" + k, class:"codekey" }, k), block(v, "v:" + k)]);
}
const chatTools = new Map(), workerTools = new Map(); let chatToolSeq = 0;
document.addEventListener("click", async e => {
  const button = e.target.closest && e.target.closest("[data-read-tool]");
  if (!button) return;
  let tool = chatTools.get(button.dataset.readTool) || workerTools.get(button.dataset.readTool) || parallelTools.get(button.dataset.readTool); if (!tool) return;
  const activityBack = panelCard?.activity;
  beginPanel({ tool: button.dataset.readTool, activityBack });
  if (tool.location) {
    const request = button.dataset.readTool;
    pbody.textContent = "Loading tool details…"; panel.classList.toggle("wide",true); showPanel();
    try {
      const q = new URLSearchParams({toolSession:tool.location.session,offset:tool.location.offset,ordinal:tool.location.ordinal,tool:tool.location.tool});
      const r = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/chat?" + q, {cache:"no-store"});
      if (!r.ok) throw Error("HTTP " + r.status);
      tool = await r.json();
      if (panel.hidden || panelCard?.tool !== request) return;
    } catch (error) { if (panelCard?.tool === request) pbody.textContent = "Tool unavailable: " + error.message; return; }
  }
  const status = tool.exitCode != null ? "Exit " + tool.exitCode : tool.ok === null ? "Running" : tool.ok === true ? "Completed" : tool.ok === false ? "Failed" : "";
  const timing = tool.startedAt ? plainTime(tool.startedAt) + (tool.endedAt ? " to " + plainTime(tool.endedAt) : "") : "";
  panelRender(h("div", { class:"pcard pdoc" }, activityBack ? h("button", { key:"back", type:"button", "data-activity-back":"1" }, "Back to activity") : null,
    h("h2", { key:"title" }, String(tool.name)), h("p", { key:"meta", class:"tool-detail-meta" }, h("code", null, String(tool.tool || tool.location?.tool || tool.name || "Unknown")), status ? " · " + status : null),
    h("h3", { key:"in" }, "Input"), toolInputBlocks(tool.input), h("h3", { key:"out" }, "Output"),
    h("pre", { key:"result", class:"codeblock" }, h("code", null, String(tool.result ?? (tool.ok === null ? "Waiting for output" : "No output recorded")))),
    h("p", { key:"time" }, [timing, spanMs(tool.durationMs)].filter(Boolean).join(" · "))));
  panel.classList.toggle("wide", true); showPanel();
});
// Owner 27 Nov 16:40: at most two sentences show; the rest opens in the modal, "Read +N words" on the same line.
function plainTime(iso) { if (!iso) return "unknown"; const d = new Date(iso); return isNaN(d) ? String(iso) : d.toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }); }
let chatTurns = [];
const openMessages = new Set();
function replaceScrollNodes(root, ...vnodes) { keepScroll(root, () => root.replaceChildren(...tradNodes(...vnodes))); }
function keepScroll(root, place) {
  // Owner 8 Dec: a pane marked follow (the steps list, a running command's output) keeps to its newest line, like a
  // terminal, unless the owner scrolled it up; a new one starts at its newest line.
  const atEnd = pane => pane.scrollHeight - pane.scrollTop - pane.clientHeight < 8;
  const positions = new Map([...root.querySelectorAll("[data-scroll-key]")].map(pane =>
    [pane.dataset.scrollKey, [pane.scrollTop, pane.scrollLeft, pane.classList.contains("follow") && atEnd(pane)]]));
  place();
  for (const pane of root.querySelectorAll("[data-scroll-key]")) {
    const pos = positions.get(pane.dataset.scrollKey);
    if (pane.classList.contains("follow") && (!pos || pos[2])) pane.scrollTop = pane.scrollHeight;
    else if (pos) { pane.scrollTop = pos[0]; pane.scrollLeft = pos[1]; }
    if (openMessages.has(pane.dataset.scrollKey)) pane.classList.add("open");
  }
}
// A folded older message opens on click and stays open across refreshes.
document.addEventListener("click", e => {
  const msg = e.target.closest?.(".ex:not(:last-child) .msg:not(.open)");
  if (!msg || e.target.closest("a,button")) return;
  msg.classList.add("open");
  if (msg.dataset.scrollKey) openMessages.add(msg.dataset.scrollKey);
});
function exchangeNodes() {
  const groups = []; let group = null;
  for (const t of chatTurns) {
    if (t.role === 'break') { groups.push({ breakTurn: t }); group = null; continue; }
    if (t.role === 'owner' || t.role === 'peer' || !group) { group = { turns: [] }; groups.push(group); }
    group.turns.push(t);
  }
  return groups.map(entry => {
    if (entry.breakTurn) return plannerTurnNode(entry.breakTurn);
    const body = entry.turns.map(plannerTurnNode).filter(Boolean);
    return body.length ? h('div', { class:'ex' }, body) : null;
  }).filter(Boolean);
}
function drawChatLog() { chatTools.clear(); replaceScrollNodes(log, ...exchangeNodes()); }
// The first meaningful line of a tool's output, cut short, shown muted after its title.
function toolGist(x) {
  const r = String(x.result == null ? "" : x.result);
  if (!r || /^\\(output not kept/.test(r)) return "";
  const lines = r.split(/\\r?\\n/).map((l) => l.trim()).filter(Boolean);
  let first = lines[0] || "";
  if (/^exit \\d+$/.test(first)) first = first === "exit 0" ? (lines[1] || "done") : first + (lines[1] ? ": " + lines[1] : "");
  return first.length > 90 ? first.slice(0, 89) + "…" : first;
}
function spanMs(ms) { if (ms == null) return ""; if (ms < 1) return "<1 ms"; if (ms < 1000) return Math.round(ms) + " ms"; const s = ms / 1000; return s < 10 ? s.toFixed(1) + " s" : s < 60 ? Math.round(s) + " s" : Math.floor(s / 60) + " min " + Math.round(s % 60) + " s"; }
function plannerToolRow(x, registry = chatTools) {
  const key = 't' + (++chatToolSeq); registry.set(key, x);
  const label = rawCmd() && x.input && typeof x.input.command === 'string' ? x.input.command.split(String.fromCharCode(10))[0].slice(0, 160) : x.name;
  const tool = x.tool || x.name;
  const gist = toolGist(x);
  const status = x.ok === null ? runningLabel(x.startedAt) : x.ok === false ? 'Failed' : spanMs(x.durationMs);
  // Owner 7 Dec: a running tool's time ticks (tickRunning), so a long command never looks frozen.
  return h('button', { type:'button', class:'trow' + (x.ok === false ? ' bad' : ''), 'data-read-tool':key, title:String(label ?? '') }, h('code', null, String(tool)),
    label && label !== tool ? h('span', { class:'tt' }, String(label)) : gist ? h('span', { class:'tg' }, gist) : null,
    status ? h('span', { class:'tm2', 'data-since':x.ok === null && x.startedAt ? x.startedAt : undefined }, String(status)) : null);
}
function runningLabel(at) {
  const t = Date.parse(at || "");
  if (!Number.isFinite(t)) return "Running";
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  return "Running · " + (s < 60 ? s + " s" : Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s");
}
function tickRunning() {
  // The text node itself is updated, so an element drawn by the renderer keeps the node the renderer patches.
  for (const el of document.querySelectorAll("[data-since]")) {
    const text = runningLabel(el.dataset.since); if (el.textContent === text) continue;
    if (el.childNodes.length === 1 && el.firstChild.nodeType === 3) el.firstChild.nodeValue = text; else el.textContent = text;
  }
}
setInterval(tickRunning, 1000);
// Owner 8 Dec: a running tool shows its whole command (heredocs included) in a block, and under it the last lines
// of its output, labelled, in the same block style; the output block follows its newest line.
// Owner 10 Dec: a running turn shows one command and output, the tool running now (or the last one that finished),
// not every tool of the step.
function plannerToolActivity(t, registry = chatTools) {
  const steps = (t.steps || [{ tools: t.tools }]).filter(s => s.tools?.length);
  const tools = steps.flatMap(s => s.tools);
  if (!tools.length) return null;
  const names = [...new Set(tools.map(x => x.tool || x.name))];
  const namesLabel = names.slice(0, 3).join(', ') + (names.length > 3 ? ' +' + (names.length - 3) : '');
  const n = tools.length, bad = tools.filter(x => x.ok === false).length, id = t.activityId || 'tools:' + (t.turnId || t.at);
  const rows = steps.flatMap(s => {
    const list = s.tools.map(x => plannerToolRow(x, registry));
    return steps.length === 1 ? list : [h('div', { class:'tstep' }, h('span', { class:'mute' }, String(s.label || 'Step ' + (s.index + 1))), list)];
  });
  return h('section', { class:'tool-activity' }, h('div', null, n + (n === 1 ? ' tool' : ' tools') + ' · ', h('span', { class:'tool-names' }, namesLabel),
      bad ? ' · ' : null, bad ? h('span', { class:'bad' }, bad + ' failed') : null),
    h('div', { class:'tsteps scroll-pane follow', tabindex:'0', 'aria-label':'Tool activity', 'data-scroll-key':String(id) }, rows));

}
// Owner 1 Dec: what a turn changed (cards, decisions, tasks, insights) shows under the answer, not as answer lines.
function factsNodes(facts) {
  if (!facts || !facts.length) return [];
  const verb = { 'card-added': 'added', 'card-started': 'started', 'card-done': 'done', 'card-open': 'reopened', 'cards-edited': '', decision: 'asked', task: 'sent', insight: 'insight' };
  const decisions = facts.filter(f => f.kind === 'decision');
  const changes = facts.filter(f => f.kind !== 'decision');
  const row = f => {
    const v = verb[f.kind] ? [h('i', null, verb[f.kind]), ' '] : [];
    if (f.kind === 'decision' && f.ref) return h('a', { 'data-decision':f.ref, href:'?decision=' + encodeURIComponent(f.ref) }, v, String(f.label || f.ref));
    return h('span', { class:f.kind === 'card-done' ? 'ok' : undefined }, v, String(f.label ?? ''));
  };
  return [decisions.length ? h('div', { class:'facts' }, decisions.map(row)) : null,
    changes.length ? h('section', { class:'chat-changes' }, h('div', { class:'mute' }, 'Board changes'),
      h('div', { class:'facts scroll-pane', tabindex:'0', 'aria-label':'Board changes' }, changes.map(row))) : null].filter(Boolean);
}
let chatWaiting = [], chatDecisionTitles = {};
const dqWait = document.getElementById("dq-wait");
function drawWaiting() {
  const n = chatWaiting.length;
  dqWait.hidden = !n;
  const decisionTitle = chatDecisionTitles[chatWaiting[0]]?.title ||
    P?.decisionInbox?.find(d => d.id === chatWaiting[0])?.decision?.title;
  const label = n > 1 ? (decisionTitle || "Open decision") + " (1 of " + n + ")" : decisionTitle || "Open decision";
  if (dqWait.querySelector("[data-decision-title]").textContent !== label) dqWait.querySelector("[data-decision-title]").textContent = label;
}
dqWait.onclick = () => {
  const id = chatWaiting[0]; if (id) openDecision(RAY, id);
};
function takeDecisions(page) {
  chatWaiting = page?.waiting || [];
  Object.assign(chatDecisionTitles, page?.decisions || {});
  drawWaiting();
}
function plannerTurnNode(t) {
  if (t.role === 'system') return h('div', { class:'turn system', hidden:true });
  if (t.role === 'break') return h('div', { class:'turn break' }, h('span', null, 'new session' + (t.at ? ' · ' + new Date(t.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')));
  const who = t.role === "owner" ? "you" : t.role === "peer" ? (t.from || "peer") : t.role === "system" ? "system" : "session";
  const time = t.at ? new Date(t.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  const tools = plannerToolActivity(t);
  // Owner 28 Nov: hook and system texts (wake-ups, reminders) never show; the work the session did after one
  // shows as the session's own tool lines, in the same place and style as every other turn.
  if (t.role === 'system') return tools ? h('div', { class:'turn session' }, tools) : null;
  // Owner 26 Nov: only the time, on the same line; colour tells you from the session. Peers keep their name.
  const label = t.role === "peer" ? who + " · " + time : t.role === "owner" && t.source && t.source !== "harness" ? t.source + " · " + time : time;
  const events = (t.events || []).filter(x => x.kind === "decision" || x.kind === "handoff" || x.kind === "peer");
  const ev = events.length ? h('div', { class:'ev' }, events.map(x => h('span', { class:/failed/.test(x.label) ? 'bad' : undefined }, String(x.label)))) : null;
  const ref = t.at ? "message in " + RAY + " at " + plainTime(t.at) + (t.text ? ' "' + String(t.text).split(String.fromCharCode(10)).join(" ").slice(0, 60) + '"' : "") : "";
  const inspect = ref && t.role === "session" && !t.live;
  const tm = inspect ? h('button', { type:'button', class:'tm', title:'Inspect this turn', 'data-at':t.at, 'data-turn-id':t.turnId || '', 'data-ref':ref }, label + ' · Details')
    : h('span', { class:'tm' }, label);
  const meta = label ? h('div', { class:'turn-meta' }, tm) : null;
  let body = t.text ? chatMd(t.text) : "";
  // Owner 1 Dec: a decision named in a message opens when clicked.
  body = body.split(/(<pre>[\\s\\S]*?<\\/pre>)/).map((part, i) => i % 2 ? part :
    part.replace(/(<code>)?\\b(d-\\d{8}T\\d{6}-[\\w-]+|oa-[a-z0-9-]+-[0-9a-f]{10,})\\b(<\\/code>)?/g, (_m, _open, id) => {
      const title = chatDecisionTitles[id]?.title || P?.decisionInbox?.find(d => d.id === id)?.decision?.title || "Open decision";
      return '<a class="dec" data-decision="' + id + '" title="' + esc(id) + '" href="?decision=' + encodeURIComponent(id) + '">' + esc(title) + '</a>';
    })).join("");
  body = body.split(/(<pre>[\\s\\S]*?<\\/pre>|<a\\b[^>]*>[\\s\\S]*?<\\/a>)/).map((part, i) => i % 2 ? part :
    part.replace(/(<code>)?\\b(\\d{8}-\\d{4}-[a-z0-9][a-z0-9-]*)\\b(<\\/code>)?/g, (match, _open, id) => {
      const task = projectTask(id);
      if (!task) return match;
      return '<a data-worker-chat="' + esc(id) + '" data-worker-title="' + esc(task.title) +
        '" href="/board/p/' + encodeURIComponent(RAY) + '?worker=' + encodeURIComponent(id) + '">' + esc(task.title) + '</a>';
    })).join("");
  body += chatImagesHtml(t.images);
  if (!body) return tools || ev || inspect ? h('div', { class:'turn ' + t.role }, meta, ev, tools) : null;
  return h('div', { class:'turn ' + t.role }, meta, ev, tools, h('div', { class:'msg', 'data-scroll-key':'message:' + t.role + ':' + t.at, ref:rawHtml(body) }), factsNodes(t.facts));
}
// Owner 28 Nov: one live line under the chat: what the session is doing, or a countdown to its next wake-up.
let activity = null;
const nowEl = document.getElementById("chat-now"), usageEl = document.getElementById("chat-usage"), pauseBtn = document.getElementById("wake-pause");
let lastUsage = null;
function drawUsage(usage) {
  lastUsage = usage;
  usageEl.hidden = !usage;
  usageEl.onclick = harnessContext;
}
function firstOpenCard() {
  const results = (P?.results || []).filter(result => !result.off);
  for (const lane of ["failing", "running", "planned"]) {
    for (const result of results) {
      if (lane === "planned" && result.cards.some(item => item.mark === "~" && colOf(result.id, item) === "waiting")) continue;
      const card = result.cards.find(item => colOf(result.id, item) === lane);
      if (card) return { result, card };
    }
  }
  return null;
}
function plannerCardLinkNode({ result, card }, suffix = '') {
  return h('a', { href:'/board/p/' + encodeURIComponent(RAY) + '#card=' + result.id + '.' + card.index, 'data-planner-result':result.id, 'data-planner-card':String(card.index) }, card.text + suffix);
}
function drawNow() {
  const a = activity;
  let label = "", detail = "";
  if (a?.state === "worker") {
    const linked = findTaskCard(projectTask(a.taskId), RAY);
    label = ({ running:"In progress", validating:"Checking", fixing:"Retrying" })[a.status] || "In progress";
    detail = linked ? plannerCardLinkNode(linked) : h('a', { 'data-worker-chat':a.taskId, 'data-worker-title':a.title,
      href:'/board/p/' + encodeURIComponent(RAY) + '?worker=' + encodeURIComponent(a.taskId) }, String(a.title));
  } else if (a?.state === "running" || a?.state === "thinking" || a?.state === "looking") {
    label = "Agent";
    detail = "Working";
  } else {
    const work = firstOpenCard();
    if (work) {
      label = "Open work";
      detail = plannerCardLinkNode(work, work.card.acceptance && !linkedTask(work.card) ? ' · Needs verification' : '');
    } else if (a?.paused) {
      label = "Agent";
      detail = "Paused";
    }
  }
  tradInto(nowEl, label ? h(Fragment, null, h('span', { key:'label', class:'brief-label' }, label), h('span', { key:'detail' }, detail)) : null);
  nowEl.hidden = !label;
  pauseBtn.hidden = !a?.paused || !P?.editEnabled;
  pauseBtn.textContent = a?.paused ? "Resume automatic work" : "Pause automatic work";
}
nowEl.addEventListener("click", e => {
  const link = e.target.closest("a[data-planner-card]");
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openCard(link.dataset.plannerResult, Number(link.dataset.plannerCard));
});
async function toggleAutomaticWork(button, output) {
  if (!activity || button.disabled) return;
  const paused = !activity.paused;
  button.disabled = true;
  if (output) output.textContent = "";
  try {
    const r = await withPageToken("/api/rays/" + encodeURIComponent(RAY) + "/wake", JSON.stringify({ paused }));
    if (!r.ok) throw Error("Could not update automatic work.");
    activity.paused = paused;
    drawNow();
    if (button !== pauseBtn) button.textContent = paused ? "Resume automatic work" : "Pause automatic work";
  } catch (error) {
    (output || chatStatus).textContent = error.message;
  } finally {
    button.disabled = false;
  }
}
pauseBtn.onclick = () => toggleAutomaticWork(pauseBtn);
pbody.addEventListener("click", e => {
  const button = e.target.closest("[data-context-automation]");
  if (button) toggleAutomaticWork(button, pbody.querySelector("[data-automation-status]"));
});

const chatUrl = (b) => "/api/rays/" + encodeURIComponent(RAY) + "/chat?limit=200" + (b != null ? "&before=" + b : "");
// Owner 1 Dec: coming back to the page shows the last chat at once, then refreshes it.
function primeChat() { try { const c = JSON.parse(sessionStorage.getItem("chat-" + RAY) || "null");
  if (c && c.turns && !log.childElementCount) { takeDecisions(c); chatTurns = c.turns.slice(); chat = { end: c.end, before: c.before, signature: "", session: c.session, base: c.start }; drawChatLog(); log.scrollTop = log.scrollHeight; } } catch {} }
async function loadChat() {
  if (chatLoading || loadingOlder) return; chatLoading = true;
  try {
    const r = await pollJson(chatUrl(null));
    if (!r.ok) { drawUsage(null); return; }
    const page = r.data;
    if (r.changed) try { sessionStorage.setItem("chat-" + RAY, JSON.stringify(page)); } catch {}
    activity = page.activity || null; drawNow();
    // Usage can change on a stream snapshot or at midnight without a new visible turn.
    drawUsage(page.usage);
    const signature = JSON.stringify([page.session, page.end, page.turns, page.decisions || null]);
    if (signature === chat.signature && log.childElementCount) return;
    takeDecisions(page);
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 60 || !chat.end;
    const top = log.scrollTop;
    if (!chat.end || chat.session !== page.session || page.start > chat.end || page.end < chat.end) {
      chatTurns = page.turns.slice();
      chat = { end: page.end, before: page.before, signature, session: page.session, base: page.start };
      olderBtn.hidden = page.before == null; olderLabel(page);
    } else {
      // Owner 26 Nov: new messages must not reset the scroll or drop older pages.
      const base = chat.base ?? 0;
      page.turns.forEach((t, i) => { chatTurns[page.start + i - base] = t; });
      chat = { ...chat, end: page.end, signature, session: page.session };
    }
    drawChatLog();
    if (!follow) log.scrollTop = top;
    if (follow) log.scrollTop = log.scrollHeight;
  } catch { drawUsage(null); } finally { chatLoading = false; }
}
let loadingOlder = false;
// Keep the explicit button as a fallback and preserve the scroll anchor on prepend.
function olderLabel(page) {
  const total = Math.max(1, Math.ceil((page.total ?? page.end ?? 0) / 200)), left = Math.ceil((chat.before ?? 0) / 200);
  olderBtn.textContent = "Load older messages · " + (total - left) + " of " + total + " pages loaded";
}
olderBtn.onclick = async () => {
  if (chat.before == null || loadingOlder || chatLoading) return;
  loadingOlder = true; try {
  const r = await fetch(chatUrl(chat.before), { cache: "no-store" });
  if (!r.ok) return;
  const page = await r.json();
  const h = log.scrollHeight;
  Object.assign(chatDecisionTitles, page.decisions || {});
  chatTurns = page.turns.concat(chatTurns); chat.base = page.start; drawChatLog();
  log.scrollTop += log.scrollHeight - h;
  chat.before = page.before; olderBtn.hidden = page.before == null; olderLabel(page);
  } catch {} finally { loadingOlder = false; }
};
// Owner 29 Nov: the time opens every request to the model behind this message: when, how big, how much came
// from the cache, and which tools it ran. The reference to the message is copied from there.
const fmtN = (n) => Number(n || 0).toLocaleString();
function tracePayload(label, text, fallback) {
  return '<section class="trace-payload"><h4>' + esc(label) + '</h4>' +
    (text != null ? '<pre class="scroll-pane" tabindex="0" aria-label="' + esc(label) + '">' + esc(text) + '</pre>' :
      '<p class="mute">' + esc(fallback || "Unavailable") + '</p>') + '</section>';
}
function tracePayloadNode(key, label, text, fallback) {
  return h("section", { key, class:"trace-payload" }, h("h4", { key:"label" }, label),
    text != null ? h("pre", { key:"text", class:"scroll-pane", tabindex:"0", "aria-label":label }, String(text)) :
      h("p", { key:"none", class:"mute" }, fallback || "Unavailable"));
}
function turnTraceNode(t) {
  const direct = t.auth === "chatgpt-plan";
  const native = t.provider === "codex" && !direct;
  const diagnostics = t.error && t.errorSummary && t.error !== t.errorSummary;
  const money = v => "$" + v.toFixed(v < .01 ? 4 : 3);
  const estimate = t.estimate?.map(money).join("–");
  const billing = t.provider === "codex" && (t.auth === "oauth" || t.auth === "chatgpt-plan") ? "ChatGPT subscription"
    : t.auth === "oauth" || t.auth === "relay" ? "Subscription" : "";
  const stats = t.input ? [[native ? "Aggregate input tokens" : "Input tokens", fmtN(t.input.total)], ["Fresh input", fmtN(t.input.fresh)], ["Cached input", fmtN(t.input.cached)],
    ...(t.input.written ? [["Cache writes", fmtN(t.input.written)]] : []), ["Output tokens", fmtN(t.output)],
    ...(t.reasoning ? [[native ? "Of which reasoning" : "Reasoning tokens", fmtN(t.reasoning)]] : []),
    ...(billing ? [["Billing", billing]] : []),
    ...(estimate ? [["API price estimate", estimate]] : !billing ? [["API pricing", "No rate configured for " + (t.model || "this model")]] : [])] : [];
  // Owner 7 Dec: each step heads "Step N · K tool calls · duration · cost" with its elapsed time once, its tokens on the
  // line under it, and the tools that ran at the same time in one group.
  let elapsed = 0;
  const all = t.steps || [];
  const steps = all.map((step, i) => {
    const runs = (step.tools || []).filter(t => !["context_fold", "no_progress"].includes(t.name));
    const notes = (step.tools || []).filter(t => ["context_fold", "no_progress"].includes(t.name));
    const count = runs.length;
    const calls = count + (count === 1 ? " tool call" : " tool calls");
    const starts = runs.map(tool => tool.startedMs).filter(v => v != null);
    const at = starts.length ? Math.min(...starts) : elapsed;
    elapsed = Math.max(elapsed, at) + (step.ms || 0);
    const k = step.tokens;
    const modelTime = step.modelMs == null ? "" : spanMs(step.modelMs) + " model";
    const caption = native ? "Codex App Server turn " + (i + 1) + " · " + calls +
      (count && t.toolExecution === "after-runtime-response" ? " after the turn" : count && t.toolExecution === "inside-codex-turn" ? " during the turn" : "") +
      (step.ms ? " · " + spanMs(step.ms) : "") :
      [(direct ? "GPT response " : "Step ") + (i + 1), calls, modelTime || (step.ms ? spanMs(step.ms) : ""), k?.estimate ? k.estimate.map(money).join("–") : "",
        direct ? (step.modelStartedMs != null ? "+" + spanMs(step.modelStartedMs) : "") : (at ? "+" + spanMs(at) : "")].filter(Boolean).join(" · ");
    const tokenLine = k ? h("p", { key:"tokens", class:"trace-meta trace-tokens" }, ["Read from cache " + fmtN(k.cached), "written to cache " + fmtN(k.written),
      "input " + fmtN(k.fresh), "output " + fmtN(k.output)].join(" · ")) : null;
    const toolNode = (tool, n) => {
      const shell = typeof tool.command === "string";
      return h("div", { key:"tool:" + n, class:"trace-tool" },
        h("h4", { key:"head" }, h("code", { key:"name" }, tool.name), tool.title ? " " + tool.title : null,
          h("small", { key:"meta" }, [tool.error ? "Failed" : "", direct && tool.startedMs != null ? "+" + spanMs(tool.startedMs) : "",
            tool.ms != null ? spanMs(tool.ms) : ""].filter(Boolean).join(" · "))),
        h("div", { key:"pair", class:"trace-pair" },
          h("div", { key:"in" }, h("h5", { key:"label" }, shell ? "Command" : "Input"), h("pre", { key:"text" }, String(shell ? tool.command : tool.args || "Unavailable"))),
          h("div", { key:"out" }, h("h5", { key:"label" }, "Output"), h("pre", { key:"text" }, String(tool.out ?? "Unavailable")))));
    };
    // Tools whose run times overlap ran together: one box per group.
    const groups = [];
    const ordered = [...runs].sort((a,b) => (a.startedMs ?? Infinity) - (b.startedMs ?? Infinity));
    for (const tool of ordered) {
      const start = tool.startedMs, end = start != null ? start + (tool.ms || 0) : null, last = groups.at(-1);
      if (last && start != null && last.end != null && start < last.end) { last.tools.push(tool); last.end = Math.max(last.end, end); }
      else groups.push({ tools: [tool], end });
    }
    const tools = groups.map((g, n) => h("div", { key:"group:" + n, class:"trace-tools" },
      direct && g.tools.length > 1 ? h("p", { key:"overlap", class:"trace-meta" }, "Overlapping tool runs") : null, g.tools.map(toolNode)));
    const capture = step.capture;
    // Owner 7 Dec: each step shows its own text (the last one is the final reply) and Raw replaces the formatted parts.
    const said = step.responseText || (i === all.length - 1 ? t.reply : "");
    const reply = said ? h("div", { key:"reply", class:"trace-said msg", "data-trace-formatted":"1", ref:rawHtml(chatMd(said)) }) : null;
    return h("section", { key:"step:" + i, class:"trace-step" }, h("h3", { key:"caption" }, caption), tokenLine,
      notes.map((note, n) => h("p", { key:"note:" + n, class:"trace-meta", "data-trace-formatted":"1" }, String(note.title || note.out || note.name))),
      direct && count ? reply : null,
      tools.length ? h("div", { key:"groups", class:"trace-groups", "data-trace-formatted":"1" }, tools) : null,
      !direct || !count ? reply : null,
      h("div", { key:"raw", class:"trace-pair", "data-trace-raw":"1", hidden:true },
        tracePayloadNode("request", direct ? "Responses API request" : native && capture?.runtimeRequest ? "Codex App Server input" : native ? "Apetown prompt" : "Runtime input", capture?.request,
          capture?.requestOmitted ? "Capture exceeded the size limit or could not be serialized." : "Input was not captured."),
        tracePayloadNode("response", direct ? "Responses API response" : native ? "Codex App Server output" : "Runtime output", capture?.response,
          capture?.responseOmitted ? "Capture exceeded the size limit or could not be serialized." : "Output was not captured.")));
  });
  // Owner 6 Dec: Copy reference comes first; the formatted view is the default and the runtime payloads show only in Raw.
  return h("div", { class:"pcard trace" }, h("h2", { key:"title" }, "Turn details"),
    h("button", { key:"copy", class:"trace-copy", type:"button", id:"copy-ref" }, "Copy reference"),
    t.deletable ? h("button", { key:"delete", class:"trace-copy quiet", type:"button", id:"delete-turn", style:"margin-left:8px" }, "Delete message") : null,
    h("p", { key:"meta", class:"trace-meta" }, [t.model, new Date(t.at).toLocaleTimeString(), spanMs(t.ms), t.estimate ? t.estimate.map(money).join("–") : ""].filter(Boolean).join(" · ")),
    steps.length || diagnostics ? h("label", { key:"switch", class:"sk trace-switch" }, "Raw ",
      h("input", { key:"input", type:"checkbox", role:"switch", "data-trace-switch":"1", "aria-label":"Show raw turn details" })) : null,
    native && steps.length ? h("p", { key:"native", class:"trace-meta" }, "Codex reports aggregate usage for each turn. Its internal model request count is unavailable. Tool times measure local execution.") : null,
    stats.length ? h("dl", { key:"stats" }, stats.map(([label, value]) => h("div", { key:label }, h("dt", { key:"label" }, label), h("dd", { key:"value" }, String(value))))) : null,
    billing && estimate ? h("p", { key:"prices", class:"mute" }, "The estimate uses API list prices.") : null,
    h("div", { key:"input", "data-trace-formatted":"1" }, tracePayloadNode("payload", "Recorded input message", t.inputMessage)),
    steps.length ? steps : t.reply ? h("section", { key:"reply", class:"trace-step" }, h("h3", { key:"caption" }, "Reply"), h("div", { key:"said", class:"trace-said msg", ref:rawHtml(chatMd(t.reply)) })) :
      h("p", { key:"none", class:"mute" }, t.busy ? "Turn in progress." : "No tool calls were recorded."),
    t.error ? h("p", { key:"error", class:"bad" }, String(t.errorSummary || t.error)) : null,
    diagnostics ? h("div", { key:"diagnostics", "data-trace-raw":"1", hidden:true }, tracePayloadNode("payload", "Error diagnostics", t.error)) : null);
}
function wireCopyReference(ref) {
  const raw = pbody.querySelector("[data-trace-switch]");
  if (raw) raw.onchange = () => {
    for (const part of pbody.querySelectorAll("[data-trace-raw]")) part.hidden = !raw.checked;
    for (const part of pbody.querySelectorAll("[data-trace-formatted]")) part.hidden = raw.checked;
  };
  pbody.querySelector("#copy-ref").onclick = async (ev) => {
    try { await navigator.clipboard.writeText(ref); ev.target.textContent = "Copied"; } catch { ev.target.textContent = "Copy failed"; }
  };
}
document.addEventListener("click", async e => {
  const el = e.target.closest && e.target.closest(".tm[data-ref]"); if (!el) return;
  if (el.dataset.turnId) {
    const request = { req: el.dataset.turnId };
    beginPanel(request);
    panelRender(panelNoteNode("Turn details", "Loading…"));
    showPanel();
    try {
      const response = await withPageToken("/api/rays/" + encodeURIComponent(RAY) + "/requests", JSON.stringify({ turnId:request.req }));
      const { turn, error } = await response.json();
      if (!response.ok) throw Error(error || "Turn unavailable");
      if (panelCard !== request) return;
      panelRender(turnTraceNode(turn));
      wireCopyReference(el.dataset.ref);
    } catch (error) {
      if (panelCard === request) panelRender(panelNoteNode("Turn details", error.message));
    }
    return;
  }

  const all = [...log.querySelectorAll(".tm[data-at]")], next = all[all.indexOf(el) + 1];
  const q = "from=" + encodeURIComponent(el.dataset.at) + (next ? "&to=" + encodeURIComponent(next.dataset.at) : "");
  beginPanel({ req: el.dataset.at });
  panelRender(h("div", { class:"pcard reqs" }, h("p", { class:"mute" }, "Loading…"))); panel.classList.toggle("wide", true); showPanel();
  let rows = [];
  try { rows = (await (await fetch("/api/rays/" + encodeURIComponent(RAY) + "/requests?" + q, { cache: "no-store" })).json()).requests || []; } catch {}
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const total = sum("total"), cached = sum("cacheRead");
  const money = (v, known) => known === false ? "price unknown" : "$" + (v < 0.01 ? v.toFixed(4) : v.toFixed(2));
  panelRender(h("div", { class:"pcard reqs" },
    h("h3", { key:"head" }, rows.length + (rows.length === 1 ? " request" : " requests") + " · " + money(sum("price"), rows.every(r => r.priceKnown !== false))),
    h("p", { key:"sum", class:"mute" }, fmtN(total) + " tokens sent in all, " + (total ? Math.round(100 * cached / total) : 0) + "% read from the cache · " + fmtN(sum("output")) + " tokens back · list prices"),
    rows.length ? h("table", { key:"table", class:"req-table" },
      h("thead", { key:"head" }, h("tr", { key:"row" }, ["Time", "Sent", "From cache", "New to cache", "Fresh", "Back", "Price", "Ran"].map(text => h("th", { key:text }, text)))),
      h("tbody", { key:"body" }, rows.flatMap((r, i) => [
        h("tr", { key:"r" + i }, [new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }), fmtN(r.total), fmtN(r.cacheRead), fmtN(r.cacheWrite), fmtN(r.input), fmtN(r.output),
          money(r.price || 0, r.priceKnown), r.tools.length ? r.tools.join(", ") : r.text ? "reply" : ""].map((cell, j) => h("td", { key:"c" + j }, cell))),
        (r.reply || (r.toolInputs || []).length) ? h("tr", { key:"d" + i, class:"req-detail" }, h("td", { key:"cell", colspan:"8" },
          r.reply ? h("div", { key:"reply", class:"req-reply" }, String(r.reply)) : null,
          (r.toolInputs || []).map((x, j) => h("div", { key:"tool" + j, class:"req-tool" }, h("b", { key:"name" }, x.name), " " + String(x.summary ?? ""))))) : null]))) :
      h("p", { key:"none", class:"mute" }, "No requests recorded for this message."),
    h("p", { key:"copy" }, h("button", { key:"button", type:"button", id:"copy-ref" }, "Copy reference"))));
  
pbody.querySelector("#copy-ref").onclick = async (ev) => {
    try { await navigator.clipboard.writeText(el.dataset.ref); ev.target.textContent = "Copied"; } catch { ev.target.textContent = "Copy failed"; }
  };
});
// Owner 28 Nov: model switch beside Tools. Shows the model the session runs now; a different choice is saved for the
// project and used from its next session start (the option then reads "next session").
const modelSel = document.getElementById("model"), plannerEffort = document.getElementById("effort");
// Owner 29 Nov "where is model selection?": the list takes seconds to load; show the box at once and retry on failure.
try { if (modelSel && !modelSel.options.length) { const o = document.createElement("option"); o.value = "default"; o.textContent = "Model…"; modelSel.append(o); } } catch {}
const modelName = (m) => m ? m.replace(/^claude-/, "").replace(/-[0-9]{8}$/, "").replace(/-([0-9]+)-([0-9]+)$/, " $1.$2") : "";
async function loadModel(post) {
  if (!modelSel) return;
  try {
    const url = "/api/rays/" + encodeURIComponent(RAY) + "/model";
    const r = post ? await withPageToken(url, JSON.stringify(post)) : await fetch(url, { cache: "no-store" });
    if (!r.ok) { modelLoaded = false; setTimeout(ensureModel, 15000); return; }
    const m = await r.json();
    const choices = (m.models || []).map(x => [x.id, x.name || x.id]);
    const defaultName = choices.find(([id]) => id === m.defaultModel)?.[1] || modelName(m.defaultModel) || "Provider default";
    const options = [["default", defaultName + (choices.length > 1 ? " (default)" : "")], ...choices.filter(([id]) => id !== m.defaultModel)];
    const selected = m.saved === m.defaultModel ? "default" : m.saved;
    if (!options.some(([id]) => id === selected)) options.push([selected, selected]);
    modelSel.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
    modelSel.disabled = options.length === 1;
    modelSel.title = options.length === 1 ? "Only one model is available for this provider" : "Model for the next turn";
    modelSel.value = selected;
    populateEfforts(plannerEffort, (m.models || []).find(x => x.id === (selected === "default" ? m.defaultModel : selected)), m.effort);
  } catch { modelLoaded = false; setTimeout(ensureModel, 15000); }
}
let modelLoaded = false, modelSave = Promise.resolve();
if (modelSel) {
  const saveChoice = effort => { const choice = { model:modelSel.value, effort }; modelSave = modelSave.then(() => loadModel(choice)); };
  modelSel.onchange = () => saveChoice("");
  plannerEffort.onchange = () => saveChoice(plannerEffort.value);
}
// Loaded once the chat tab is first shown, not on page load.
function ensureModel() { if (!modelLoaded && modelSel) { modelLoaded = true; loadModel(); } }

function rawCmd() { return false; }


let docRequest = 0;
async function openDocument(relative, edit = false) {
  const session = { doc:relative };
  beginPanel(session);
  const request = docRequest;
  const item = ["documents", "notes", "plans", "insights", "decisions"].flatMap(key => P?.library?.[key] || []).find(x => x.path === relative) || { path: relative, title: relative.split("/").pop() };
  panelRender(h("div", { class:"pcard pdoc" }, h("h2", { key:"title" }, String(item.title)), modalLinksNode(docLink(item), docPdf(item)), h("div", { key:"body", class:"doc-body" }, "Loading document…")));
  panel.classList.toggle("wide", true); showPanel();
  const docContent = pbody.querySelector(".doc-body");
  try {
    const response = await fetch(API + "/doc?path=" + encodeURIComponent(relative), {cache:"no-store"});
    if (!response.ok) throw Error("Document unavailable (" + response.status + ")");
    const html = await response.text(); if (request !== docRequest) return;
    const fragment = new DOMParser().parseFromString(html,"text/html");
    const data = JSON.parse(fragment.getElementById("doc-data").textContent);
    const article = document.createElement("article"); article.className="board-document";
    docContent.replaceChildren(article);
    addDocumentControls(session, docContent, "doc:" + relative, () => openDocument(relative), {
      edit, parts:data.map(part => ({ ref:"rays:" + part.rel, title:part.rel.split("/").pop() })),
    });
    await renderBoardDocument(article,data,RAY);
  } catch(err) { if(request===docRequest) docContent.textContent=err.message; }
}
pbody.addEventListener("click", e => { const a=e.target.closest(".doc-body a[href], .mdoc a[href], .plinks a[href]"); if(!a || a.target || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return; const u=new URL(a.href,location.href);
  if(u.origin===location.origin && (u.pathname===API+"/doc" || u.pathname==="/board/doc") && u.searchParams.get("path")?.startsWith(RAY+"/")){e.preventDefault();openDocument(u.searchParams.get("path"));} });

// Owner 2 Dec: the side tabs are only what belongs to the project: Chat, Docs, Decisions. Counts show only what
// waits for the owner (open decisions).
let requestedWorker = new URLSearchParams(location.search).get("worker");
const shortDate = (v) => { const d = v == null ? null : new Date(v); return d && !isNaN(d) ? d.toLocaleString([], { month: "short", day: "numeric" }) : ""; };
// Owner 2 Dec: "settings, skills, workers, code, and services should be in top left corner as they are shared across
// projects". Each is a board-wide page: rows grouped by project under a plain heading; projects with nothing are left out.
const handoffBad = (h) => /fail|missing|lost|dead|stale/i.test(h.state) && !h.applied && !h.supersede;
const TASK_LIVE = ["running", "validating", "fixing"];
const taskFailed = t => t.recheck ? t.recheck.exit !== 0 : t.status === "failed";
function taskStatus(t) {
  const live = { planned:"Queued", running:"Running", validating:"Checking", fixing:"Retrying" }[t.status];
  if (live) return live;
  if (t.recheck) return t.recheck.exit === 0 ? "Recheck passed" : t.recheck.exit === 2 ? "Check could not run" : "Recheck failed";
  return t.status === "failed" ? "Failed" : "Complete";
}
function workerQueue(tasks) {
  const seen = new Set();
  const ordered = [...tasks].sort((a, b) => taskPriority(a) - taskPriority(b) || taskRecency(a, b));
  return ordered.map(task => {
    const key = task.card || task.id;
    const earlier = seen.has(key);
    seen.add(key);
    return { task, earlier, inProgress: taskPriority(task) < 2, needsAttention: !earlier && taskFailed(task) };
  });
}
function modelChoice(models, sel) {
  if (/^(?:codex:)?gpt-5\\.6(?:[-.]|$)/i.test(sel)) sel = models?.find(m => /^(?:codex:)?gpt-6\\.2-sol$/.test(m.id))?.id;
  return sel;
}
function modelOptionNodes(models, sel) {
  sel = modelChoice(models, sel);
  const known = (models || []).some(m => m.id === sel);
  return [...(models || []).map(m => h("option", { key:m.id, value:m.id, "data-picked":m.id === sel ? "1" : undefined }, m.name)), known || !sel ? null : h("option", { key:"own:" + sel, value:sel, "data-picked":"1" }, sel)];
}
// A drawn select shows the option marked as picked, and remembers it as the one to go back to.
function pickOption(select) {
  const picked = select.querySelector("option[data-picked]");
  if (picked) { picked.selected = true; picked.defaultSelected = true; }
}
const canEdit = () => !P || !!P.editEnabled;
var SHARED = {}, sharedBusy = {}, codeAgain = 0;
async function loadShared(place) {
  if (!place || place === "project" || sharedBusy[place]) return; sharedBusy[place] = true;
  try {
    const r = await pollJson("/api/board/shared/" + place + "?project=" + encodeURIComponent(RAY));
    const d = r.data || {}; if (!r.ok) throw Error(d.error || "Not available");
    SHARED[place] = d;

  } catch (e) { SHARED[place] = { ...(SHARED[place] || {}), error: e.message }; }
  finally { sharedBusy[place] = false; }
  if (place === "workers") {
    placeCounts();
    if (P && !SHARED.workers.error) {
      const tasks = projectTasksForChat(RAY, []);
      if (JSON.stringify(tasks) !== JSON.stringify(P.tasks || [])) {
        P.tasks = tasks;
        refreshBoardActivity();
      }
    }
    openRequestedActivity();
    const taskNames = JSON.stringify(projectTasksForChat().map(t => [t.id, t.title]));
    if (log.taskNames !== taskNames) {
      log.taskNames = taskNames;
      if (chatTurns.length) {
        const top = log.scrollTop, follow = log.scrollHeight - top - log.clientHeight < 60;
        drawChatLog();
        log.scrollTop = follow ? log.scrollHeight : top;
      }
    }
  }
  // Repos read their git data in the background on first ask; ask again every 5 s for a minute until it is in.
  if (place === "code" && codeAgain < 12 && (SHARED.code.projects || []).some(p => p.repos.some(r => !r.commits.length && !r.error))) { codeAgain++; setTimeout(() => loadShared("code"), 5000); }
  if (VIEW === place) renderShared();
}
// Code: each project's repos with their newest commits.
// Services: address and up/down; the row opens the service with Restart.
function serviceState(status) {
  return ({ running:"Running", stopped:"Stopped", starting:"Starting", crashed:"Crashed" })[status] || status;
}
function serviceRowNodes(d) {
  return (d.projects || []).flatMap(p => p.services.map(x => {
    const directory = (x.directory || "").split(String.fromCharCode(92)).join("/");
    const parts = directory.split("/");
    const workspacePart = parts.lastIndexOf(p.ray);
    const relative = parts.slice(workspacePart + 1).join("/");
    const cwd = workspacePart >= 0 ? (relative ? "./" + relative : ".") : directory;
    const address = x.address && x.address.replace("https://", "").replace("http://", "");
    const host = address?.endsWith("/") ? address.slice(0, -1) : address;
    // Board design: a service row is its name, address and state; the command, folder and PID are in the opened service.
    return h("div", { key:p.ray + ":" + x.name, class:"lrow srow" + (x.status === "running" ? " up" : x.status === "crashed" ? " bad" : "") },
      h("button", { key:"open", type:"button", class:"service-summary", "data-svc":x.name, "data-ray":p.ray },
        h("span", { key:"name", class:"service-name", title:[x.command, cwd].filter(Boolean).join(" in ") }, String(x.label || x.name)), x.command ? h("code", { key:"cmd", "data-no-translate":"" }, String(x.command).slice(0, 60)) : null, x.pid ? h("span", { key:"pid", class:"service-cwd" }, "PID " + x.pid) : null),
      x.address ? h("a", { key:"addr", class:"addr", href:x.address, target:"_blank", rel:"noopener" }, String(host)) : null,
      h("span", { key:"state", class:"hs" }, String(serviceState(x.status))));
  }));
}
async function loadServiceLog(session) {
  if (panelCard !== session || session.loading) return;
  session.loading = true;
  const stream = session.stream;
  const pre = pbody.querySelector("[data-service-log]");
  const notice = pbody.querySelector("[data-service-log-notice]");
  try {
    const response = await fetch(session.url + "/logs?stream=" + stream, { cache:"no-store", signal:AbortSignal.timeout(6000) });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Could not read the logs.");
    if (panelCard !== session || stream !== session.stream) return;
    const keepTail = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 30;
    const next = data.output || (stream === "history" ? "No output recorded." : "No " + stream + " output recorded.");
    if (pre.textContent !== next) pre.textContent = next;
    notice.textContent = data.notice || "";
    notice.hidden = !data.notice;
    if (keepTail) pre.scrollTop = pre.scrollHeight;
  } catch (error) {
    if (panelCard === session && stream === session.stream) {
      notice.textContent = error.message;
      notice.hidden = false;
    }
  } finally {
    session.loading = false;
    if (panelCard === session && stream !== session.stream) void loadServiceLog(session);
  }
}
function openService(ray, name, selected) {
  const p = ((SHARED.services || {}).projects || []).find(x => x.ray === ray);
  const s = selected || p?.services.find(x => x.name === name);
  if (!s) return;
  const session = { service: name, url: "/api/rays/" + encodeURIComponent(ray) + "/services/" + encodeURIComponent(name), stream: s.managed && !s.separateLogs ? "history" : "stdout", managed: s.managed };
  beginPanel(session);
  panel.classList.add("wide");
  const status = [serviceState(s.status), s.pid ? "PID " + s.pid : "", s.since ? "Started " + plainTime(s.since) : "", s.restarts ? s.restarts + (s.restarts === 1 ? " restart" : " restarts") : ""].filter(Boolean);
  const tabs = [["stdout", "stdout"], ["stderr", "stderr"], ["history", "History"]];
  panelRender(h("div", { class:"pcard service-detail" }, h("h2", { key:"title" }, String(s.label || s.name)), h("p", { key:"status", class:"ctx" }, status.join(" · ")),
    s.address ? h("p", { key:"addr" }, h("a", { href:s.address, target:"_blank", rel:"noopener" }, s.address)) : null,
    s.command ? h("pre", { key:"cmd", class:"codeblock service-command" }, s.command) : null,
    s.directory ? h("p", { key:"dir", class:"ctx" }, h("code", null, s.directory)) : null,
    s.lastExit ? h("p", { key:"exit", class:"ctx" }, "Last exit · " + s.lastExit) : null,
    h("div", { key:"controls", class:"service-log-controls", role:"group", "aria-label":"Log stream" }, tabs.map(([stream, label]) =>
      h("button", { key:stream, type:"button", "data-log-stream":stream, "aria-pressed":String(stream === session.stream) }, label)),
      h("button", { key:"refresh", type:"button", "data-log-refresh":"1" }, "Refresh")),
    h("p", { key:"notice", class:"service-log-notice", "data-service-log-notice":"1" }),
    h("pre", { key:"log", class:"service-log", "data-service-log":"1", tabindex:"0", "aria-label":"Service log" }, "Loading…"),
    s.managed ? h("div", { key:"row", class:"row" }, h("output", { key:"out", id:"svc-out", "aria-live":"polite" }), h("button", { key:"restart", type:"button", id:"svc-restart" }, "Restart")) : null));
  pbody.querySelector("[data-service-log-notice]").hidden = true;
  if (!canEdit()) pbody.querySelector("#svc-restart")?.setAttribute("disabled", "");
  showPanel();
  void loadServiceLog(session);
  if (s.managed) {
    const poll = () => {
      if (panelCard !== session) return;
      if (!document.hidden) void loadServiceLog(session);
      setTimeout(poll, 3000);
    };
    setTimeout(poll, 3000);
  }
}
pbody.addEventListener("click", async e => {
  const session = panelCard;
  if (!session?.service) return;
  const stream = e.target.closest("[data-log-stream]");
  if (stream && stream.dataset.logStream !== session.stream) {
    session.stream = stream.dataset.logStream;
    pbody.querySelectorAll("[data-log-stream]").forEach(button => button.setAttribute("aria-pressed", String(button === stream)));
    pbody.querySelector("[data-service-log]").textContent = "Loading…";
    pbody.querySelector("[data-service-log-notice]").hidden = true;
    void loadServiceLog(session);
    return;
  }
  if (e.target.closest("[data-log-refresh]")) { void loadServiceLog(session); return; }
  const b = e.target.closest("#svc-restart");
  if (!b) return;
  const out = document.getElementById("svc-out");
  b.disabled = true;
  out.textContent = "Restarting…";
  try {
    const r = await fetch(session.url + "/restart", { method:"POST" });
    const d = await r.json();
    if (!r.ok) throw Error(d.error || "Restart failed");
    out.textContent = "Restarted";
    void loadShared("services");
    void loadServiceLog(session);
  } catch (error) { out.textContent = error.message; }
  finally { b.disabled = false; }
});
// Workers: per project its roles (with the model each runs on), its tasks, live first, and today's ChatGPT jobs.
const jobWord = (h) => h.applied ? "applied" : h.supersede ? "set aside" : handoffBad(h) ? "failed" : h.state === "done" ? "done" : /queue|wait|shelf|plan/.test(h.state) ? "planned" : h.state;
async function postRole(ray, body) {
  const err = document.getElementById("roles-err"); if (err) err.textContent = "";
  try {
    const r = await fetch("/api/rays/" + encodeURIComponent(ray) + "/roles", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Not saved");
    const p = ((SHARED.workers || {}).projects || []).find(x => x.ray === ray); if (p) p.roles = d.roles || p.roles;
    return true;
  } catch (e) { if (err) err.textContent = e.message; return false; }
}
async function flipSkill(c) {
  const name = c.dataset.skill, on = c.checked, err = document.getElementById("skills-err");
  if (err) err.textContent = "";
  c.disabled = true;
  try {
    const r = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/skills", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ skills: { [name]: on } }) });
    const x = await r.json(); if (!r.ok) throw Error(x.error || "Not saved");
    const project = SHARED.skills?.projects?.find(p => p.ray === RAY);
    if (project) project.on[name] = on;
  } catch (x) { c.checked = !on; if (err) err.textContent = x.message; }
  finally { c.disabled = false; }
}
function codeRowNodes(d) {
  return (d.projects || []).flatMap(p => p.repos.map(r => h('div', { class:'repo' }, h('b', null, String(r.name)), ' ',
    h('small', null, (r.branch || '') + (r.dirty ? ' · ' + r.dirty + ' uncommitted' : '') + (r.error ? ' · ' + r.error : '')),
    (r.commits || []).slice(0, 5).map(c => h('div', { class:'lrow' },
      h('a', { class:'t', title:c.hash, href:'/board/diff?hash=' + encodeURIComponent(c.hash) + '&ray=' + encodeURIComponent(p.ray) + '&repo=' + encodeURIComponent(r.name), 'data-commit':'1' }, String(c.subject)),
      h('time', { title:c.hash }, String(shortDate(c.at))))))));
}
function workerRowNodes(d) {
  const edit = canEdit();
  const sections = (d.projects || []).flatMap(p => {
    const queue = workerQueue(p.tasks);
    const roles = p.roles.map(r => h('div', { class:'lrow' }, h('span', { class:'t' }, String(r.role)),
      h('select', { 'data-role':r.role, 'data-ray':p.ray, 'aria-label':'Model for ' + r.role, disabled:edit ? undefined : true }, modelOptionNodes(d.models, r.model))));
    const taskRow = ({ task:t, earlier, needsAttention }) => h('button', { type:'button', class:'lrow trow' + (needsAttention ? ' bad' : TASK_LIVE.includes(t.status) ? ' live' : ''),
      'data-task':t.id, 'data-ray':p.ray, 'data-earlier-task':earlier ? '1' : undefined },
      h('span', { class:'t' }, String(t.title), h('small', null, ' · ' + t.role)), h('span', { class:'hs' }, String(taskStatus(t))));
    const active = queue.filter(x => x.inProgress || x.needsAttention);
    const earlier = queue.filter(x => !x.inProgress && !x.needsAttention);
    const jobs = p.handoffs.map(job => h('div', { class:'lrow hrow' + (jobWord(job) === 'failed' ? ' bad' : ''), 'data-job':job.name, 'data-ray':p.ray },
      h('span', { class:'t' }, String(job.name), h('small', null, ' · chatgpt')),
      h('span', { class:'hs', title:String(job.failureReason || job.state || '') }, jobWord(job) + (job.minutes ? ' · ' + Math.round(job.minutes) + 'm' : '')),
      h('time', null, String(job.finishedAt || job.startedAt || '').slice(11, 16))));
    return [...(active.length ? active.map(taskRow) : [h('p', { class:'empty' }, 'No active tasks.')]),
      earlier.length ? h('section', { class:'worker-history content-group' }, h('h3', null, 'Task history (' + earlier.length + ')'),
        h('div', { class:'scroll-pane', tabindex:'0', 'aria-label':'Task history', 'data-scroll-key':'tasks:' + p.ray }, earlier.map(taskRow))) : null,
      ...jobs, roles.length ? h('div', { class:'roles' }, h('h3', null, 'Worker models'), roles) : null];
  });
  const add = edit && (d.projects || []).length ? h('form', { id:'role-add', class:'role-add' },
    h('input', { name:'role', 'aria-label':'Role name', placeholder:'Role', maxlength:'40', pattern:'[A-Za-z0-9][A-Za-z0-9_-]*', required:true }), h('button', { type:'submit' }, 'Add')) : null;
  return [...sections, add, h('p', { class:'err', id:'roles-err' })];
}
function skillRowNodes(d) {
  const edit = canEdit(), enabled = d.projects?.find(p => p.ray === RAY)?.on || {};
  return [h('div', { class:'skills' }, (d.skills || []).map(s => h('label', { class:'lrow sk' },
      h('span', { class:'t' }, String(s.name), h('small', null, String(s.description || (s.missing ? 'Missing from the skills folder' : '')))),
      h('input', { type:'checkbox', 'data-skill':s.name, checked:enabled[s.name] ? true : undefined, disabled:edit ? undefined : true, 'aria-label':s.name })))),
    h('p', { class:'err', id:'skills-err' })];
}
const SHARED_RENDER = { skills: skillRowNodes, workers: workerRowNodes, code: codeRowNodes, services: serviceRowNodes };
function renderShared() {
  const list = document.getElementById("shared-list"); if (!list || VIEW === "project") return;
  const d = SHARED[VIEW];
  if (!d) { if (!list.dataset.view || list.dataset.view !== VIEW) list.replaceChildren(...tradNodes(h("p", { class:"empty" }, "Loading…"))); list.dataset.view = VIEW; return; }
  // A model select the owner is using is not redrawn under them.
  if (list.dataset.view === VIEW && list.contains(document.activeElement) && document.activeElement.matches("select,input")) return;
  const top = list.scrollTop;
  const content = (SHARED_RENDER[VIEW]?.(d) || []).filter(Boolean);
  replaceScrollNodes(list, d.error ? h('p', { class:'err' }, String(d.error)) : null,
    ...(content.length ? content : d.error ? [] : [h('p', { class:'empty' }, String(({ services:'No services', code:'No repositories', workers:'No workers' })[VIEW] || ''))]));
  for (const select of list.querySelectorAll('select')) pickOption(select);
  if (list.dataset.view === VIEW) list.scrollTop = top;
  list.dataset.view = VIEW;
}
function placeCounts() {
  const d = SHARED.workers, i = document.getElementById("workers-count"); if (!i || !d || !d.projects) return;
  i.textContent = d.projects.reduce((n, p) => n + workerQueue(p.tasks).filter(task => task.needsAttention).length + p.handoffs.filter(handoffBad).length, 0) || "";
}
const sharedList = document.getElementById("shared-list");
sharedList.addEventListener("change", async (e) => {
  const c = e.target.closest("input[data-skill]"); if (c) { flipSkill(c); return; }
  const s = e.target.closest("select[data-role]");
  if (s) { const was = [...s.options].find(o => o.defaultSelected); if (!(await postRole(s.dataset.ray, { role: s.dataset.role, model: s.value })) && was) s.value = was.value; }
});
sharedList.addEventListener("submit", async (e) => {
  if (e.target.id !== "role-add") return; e.preventDefault();
  const f = e.target, role = f.elements.role.value.trim(); if (!role) return;
  if (await postRole(RAY, { role, model: SHARED.workers?.projects?.[0]?.roles?.find(r => r.builtIn)?.model || SHARED.workers?.models?.[0]?.id })) { f.reset(); renderShared(); }
});
function openCommitDiff(commit) {
  const url = new URL(commit.href);
  url.searchParams.set("embed", "1");
  beginPanel({ diff: url.href });
  panel.classList.add("wide");
  const frame = document.createElement("iframe");
  frame.className = "commit-diff-frame";
  frame.title = commit.textContent;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.src = url.pathname + url.search;
  pbody.replaceChildren(frame);
  showPanel();
}
sharedList.addEventListener("click", (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const commit = e.target.closest("a[data-commit]");
  if (commit) {
    e.preventDefault();
    openCommitDiff(commit);
    return;
  }
  if (e.target.closest("a")) return;
  const row = e.target.closest("[data-task]");
  if (row) {
    const task = projectTask(row.dataset.task, row.dataset.ray);
    if (task) {
      if (findTaskCard(task, row.dataset.ray) || row.hasAttribute("data-earlier-task")) openWorkerActivity(task.id, row.dataset.ray, task.title);
      else openTaskCard(task, row.dataset.ray);
    }
    return;
  }
  const j = e.target.closest(".hrow[data-job]");
  if (j) { const p = (SHARED.workers.projects || []).find(x => x.ray === j.dataset.ray), h = p && p.handoffs.find(x => x.name === j.dataset.job); if (h) openJob(h.name, p.ray, h); return; }
  const s = e.target.closest("button[data-svc]"); if (s) openService(s.dataset.ray, s.dataset.svc);
});
// The workspace library shows short previews and loads the full document when opened.
const workspaceLibrary = document.getElementById("workspace-library");
var DOCS = null, docsBusy = false, docsShown = 60;
async function loadDocs() {
  if (docsBusy) return; docsBusy = true;
  try {
    const r = await fetch("/api/rays/" + encodeURIComponent(RAY) + "/docs", { cache: "no-store" });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Documents unavailable");
    DOCS = d.items || [];
  } catch (e) { if (!DOCS) DOCS = { error: e.message }; }
  finally { docsBusy = false; }
  renderLibrary();
}
const itemTime = (x) => x.mtime != null ? x.mtime : (Date.parse(x.date) || 0);
const newest = (items) => [...items].sort((a, b) => itemTime(b) - itemTime(a) || String(b.path).localeCompare(String(a.path)));
const KIND_WORD = { note: "note", plan: "plan", insight: "insight" };
// Owner 11 Dec: the Documents list sorts by date (default) or by size; the choice is remembered per browser.
var docsSort = "date";
try { if (localStorage.getItem("board-docs-sort") === "size") docsSort = "size"; } catch {}
const docSizeText = (n) => n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + " KB" : (n / 1048576).toFixed(1) + " MB";
const dayOf = (x) => x.mtime != null ? shortDate(x.mtime) : /^\\d{4}-\\d{2}-\\d{2}$/.test(x.date || "") ? shortDate(x.date + "T12:00:00") : x.date || "";
function docRowNode(x) { return foldRowNode(x, String(x.text || "").replace(/\\s+/g, " ").trim(), ""); }
const decisionOpen = (x) => !!x?.decision && (x.applicationPending || x.state === "pending" && !x.answer);
function foldRowNode(x, preview, kind, size) {
  return h('a', { class:'fold', 'data-doc':x.path, href:docLink(x) }, h('span', { class:'ft' }, String(x.title), kind ? h('i', null, String(kind)) : null),
    h('time', null, String(dayOf(x)) + (size ? ' · ' + size : '')), preview ? h('p', null, String(preview)) : null);
}
function docsRowNodes(items) {
  const sorted = docsSort === "size" ? [...items].sort((a, b) => (b.size || 0) - (a.size || 0)) : items;
  return [...sorted.slice(0, docsShown).map(x => foldRowNode(x, x.preview, KIND_WORD[x.kind] || '', x.size != null ? docSizeText(x.size) : '')),
    items.length > docsShown ? h('button', { type:'button', class:'quiet more', 'data-more':'docs' }, 'More') : null];
}
function decisionRowNodes(resultId, decisions, records) {
  const row = (x) => {
    const answer = x.answer;
    const label = (options, value) => options?.find(o => o.key === value?.key)?.label || value?.note || value?.key || '';
    const summary = !answer || decisionOpen(x) ? '' : answer.key === 'dismissed' ? 'Dismissed' : answer.answers
      ? (x.decision?.questions || []).map(q => label(q.options, answer.answers[q.key])).filter(Boolean).join(' · ')
      : label(x.decision?.options, answer);
    return h('a', { class:'decision-row', 'data-decision':x.id, href:placeHref('decisions') + '&decision=' + encodeURIComponent(x.id) },
      h('span', { class:'decision-title' }, String(x.decision?.title || 'Unavailable decision')),
      summary ? h('span', { class:'decision-choice', title:String(summary) }, String(summary)) : null);
  };
  const open = decisions.filter(decisionOpen), done = decisions.filter(x => !decisionOpen(x));
  return [open.length ? h('h3', null, 'Decisions to answer') : null,
    open.length ? h('div', { class:'scroll-pane', tabindex:'0', 'aria-label':'Decisions to answer', 'data-scroll-key':'pending:' + resultId }, open.map(row)) : null,
    done.length || records.length ? h('section', { class:'decision-history' }, h('h3', null, 'Decision history (' + (done.length + records.length) + ')'),
      h('div', { class:'scroll-pane', tabindex:'0', 'aria-label':'Decision history', 'data-decision-history':resultId, 'data-scroll-key':'decisions:' + resultId },
        done.map(row), records.map(docRowNode))) : null];
}
function renderLibrary() {
  const showDocs = VIEW === "docs";
  if (!showDocs && VIEW !== "decisions") return;
  const update = (...vnodes) => {
    const nodes = tradNodes(...vnodes), drawn = nodesSignature(nodes);
    if (workspaceLibrary.rendered !== drawn) {
      keepScroll(workspaceLibrary, () => workspaceLibrary.replaceChildren(...nodes));
      workspaceLibrary.rendered = drawn;
    }
  };
  if (!P || (showDocs && !DOCS)) return update(h('p', { class:'empty' }, 'Loading…'));
  if (showDocs && DOCS.error) return update(h('p', { class:'err' }, String(DOCS.error)));
  const results = P.results || [];
  const groups = !showDocs && !TASK_BOARD
    ? (deliveryData?.projects || results)
    : results.length ? results : [{ id: "workspace", title: "" }];
  const primary = groups[0]?.id ?? "workspace";
  // Every decision belongs to a project (owner 6 Dec; older ones were moved by migrate-decisions.ts).
  const ownerOf = (x) => String(x.decision?.project || decisionOwners.get(x.id) || primary);
  const docOwners = new Map(), decisionOwners = new Map();
  for (const result of results) for (const card of result.cards) {
    for (const proof of card.proofLinks || []) {
      const relative = new URL(proof.href, location.href).searchParams.get("path");
      if (relative) docOwners.set(relative.startsWith(RAY + "/") ? relative : RAY + "/" + relative, result.id);
    }
    if (card.decision) decisionOwners.set(card.decision, result.id);
  }
  const docs = Array.isArray(DOCS) ? DOCS : [];
  const decisions = P.decisionInbox || [];
  const records = newest(P.library?.decisions || []);
  const content = groups.map(({ id, title }) => {
    const rows = (showDocs
      ? docsRowNodes(docs.filter(x => (docOwners.get(x.path) ?? primary) === id))
      : decisionRowNodes(String(id), decisions.filter(x => ownerOf(x) === String(id)), id === primary ? records : [])).filter(Boolean);
    if (!rows.length) return null;
    return h('section', { class:'library-group' }, title ? h('h2', null, String(title)) : null, h('div', { class:showDocs ? 'library-strip' : 'decision-list' }, rows));
  }).filter(Boolean);
  const tools = showDocs && docs.length > 1 ? [h('div', { class:'library-tools', role:'group', 'aria-label':'Sort documents' },
    ['date', 'size'].map(key => h('button', { type:'button', 'data-docs-sort':key, 'aria-pressed':String(docsSort === key) }, key === 'date' ? 'Newest' : 'Largest')))] : [];
  update(...tools, ...(content.length ? content : [h('p', { class:'empty' }, showDocs ? 'No documents yet.' : 'No decisions yet.')]));
}
// Owner 27 Nov: the chat column is resizable; the width is remembered per browser.
(function () {
  const grip = document.getElementById("chat-resize"), proj = grip && grip.closest && grip.closest(".proj"); if (!grip || !proj) return;
  try { const w = Number(localStorage.getItem("board-chat-width")); if (w >= 280) proj.style.setProperty("--chatw", w + "px"); } catch {}
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add("on");
    const move = (ev) => { const w = Math.min(Math.max(280, window.innerWidth - ev.clientX), Math.round(window.innerWidth * 0.7)); proj.style.setProperty("--chatw", w + "px"); };
    const up = () => { grip.classList.remove("on"); grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up);
      try { localStorage.setItem("board-chat-width", parseInt(getComputedStyle(proj).getPropertyValue("--chatw")) || 420); } catch {} };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up);
  });
})();
function projectTasksForChat(ray = RAY, fallback = ray === RAY ? P?.tasks : null) {
  return SHARED.workers?.projects?.find(p => p.ray === ray)?.tasks || fallback || [];
}
function projectTask(id, ray = RAY) {
  return projectTasksForChat(ray).find(t => t.id === id);
}
function findTaskCard(task, ray) {
  if (ray !== RAY || !task?.card) return null;
  for (const result of P?.results || []) {
    const card = result.cards.find(c => c.text.startsWith(task.card));
    if (card) return { result, card };
  }
  return null;
}
function openWorkerActivity(id, ray = RAY, title = "", view = "updates") {
  const task = projectTask(id, ray);
  const session = { activity: { id, ray, title }, taskUrl: "/api/rays/" + encodeURIComponent(ray) + "/tasks/" + encodeURIComponent(id) };
  beginPanel(session);
  panel.classList.add("wide");
  workerTools.clear();
  const linked = findTaskCard(task, ray);
  panelRender(h("article", { class:"pcard worker-activity" }, h("h2", { key:"title" }, String(task?.title || title || "Worker activity")),
    linked ? h("button", { key:"card", type:"button", class:"quiet", "data-activity-card":linked.result.id, "data-card-index":String(linked.card.index) }, "View board card") : null,
    h("div", { key:"progress", id:"worker-progress" })));
  showPanel();
  startProgress(session, document.getElementById("worker-progress"), view);
}
pbody.addEventListener("click", e => {
  const card = e.target.closest("[data-activity-card]");
  if (card) { openCard(card.dataset.activityCard, Number(card.dataset.cardIndex)); return; }
  const back = panelCard?.activityBack;
  if (back && e.target.closest("[data-activity-back]")) openWorkerActivity(back.id, back.ray, back.title, "tools");
});
function openRequestedActivity() {
  if (!requestedWorker || !projectTask(requestedWorker) || panelCard) return;
  const id = requestedWorker;
  requestedWorker = null;
  openWorkerActivity(id);
}
document.addEventListener("click", e => {
  const link = e.target.closest("a[data-worker-chat]");
  if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  openWorkerActivity(link.dataset.workerChat, link.dataset.workerRay || RAY, link.dataset.workerTitle);
});
function openJob(name, ray, job) {
  const hand = job || (P.handoffs || []).find(x => x.name === name); if (!hand) return;
  beginPanel({ job: name });
  const rescue = hand.state === "done-zip-missing" && P?.editEnabled;
  panelRender(h("div", { class:"pcard" }, h("h2", { key:"title" }, String(name)),
    h("div", { key:"ctx", class:"ctx" }, hand.state + (hand.minutes ? " · " + Math.round(hand.minutes) + " min" : "") + (hand.failureReason ? " · " + hand.failureReason : "") + (hand.applied ? " · applied " + String(hand.applied).slice(0, 7) : "")),
    h("div", { key:"job", class:"job", "data-job":name, "data-ray":ray && ray !== RAY ? ray : undefined },
      h("div", { key:"l1", class:"lbl" }, "Request"), h("pre", { key:"req", class:"req" }, "Loading request…"), h("div", { key:"att", class:"attachments" }),
      h("div", { key:"l2", class:"lbl" }, "Reply"), h("pre", { key:"rep", class:"rep" }), h("div", { key:"art", class:"artifacts" }), h("div", { key:"diff", class:"diff" }),
      rescue ? h("button", { key:"rescue", class:"rescue" }, "Retry download") : null, rescue ? h("output", { key:"rs", class:"rescue-status" }) : null)));
  showPanel();
  hydrateJob(pbody.querySelector(".job"));
}
workspaceLibrary.addEventListener("click", (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  if (e.target.closest("button[data-more]")) { docsShown += 60; renderLibrary(); return; }
  const sort = e.target.closest("button[data-docs-sort]");
  if (sort) { docsSort = sort.dataset.docsSort; try { localStorage.setItem("board-docs-sort", docsSort); } catch {} renderLibrary(); return; }
  const decision = e.target.closest("a[data-decision]");
  if (decision) { e.preventDefault(); openDecision(RAY, decision.dataset.decision); return; }
  const doc = e.target.closest("a[data-doc]");
  if (doc) { e.preventDefault(); openDocument(doc.dataset.doc); }
});
rpm.addEventListener("click", (e) => { const a = e.target.closest("a[data-doc]"); if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); openDocument(a.dataset.doc); } });
chatText.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); compose.requestSubmit(); } });
chatText.addEventListener("input", () => { growChatText(); const draft = composerState(); draft.text = chatText.value; keepDraft(draft.id, draft.text); paintComposer(); });
// The shared places switch in place (no reload); the address follows, so Back and a pasted link work.
const placeHref = (v) => v === "project"
  ? "/board/p/" + encodeURIComponent(RAY) + (TASK_BOARD ? "?tasks=1" : "")
  : "/board/" + v + "?p=" + encodeURIComponent(RAY) + (TASK_BOARD ? "&tasks=1" : "");
const placeTitle = { skills: "Skills", workers: "Workers", code: "Code", services: "Services", docs: "Documents", decisions: "Decisions", settings: "Settings" };
function showView(v, push) {
  VIEW = v;
  const board = v === "project", showSettings = v === "settings";
  const library = v === "docs" || v === "decisions";
  rpm.hidden = !board;
  settings.hidden = !showSettings;
  document.getElementById("shared").hidden = board || showSettings || library;
  workspaceLibrary.hidden = !library;
  if (library) workspaceLibrary.setAttribute("aria-label", placeTitle[v]);
  for (const a of document.querySelectorAll("#places a[data-place]")) {
    if (a.dataset.place === v) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  document.title = (board ? RAY : placeTitle[v]) + " · board";
  if (push) {
    history.pushState({ view: v }, "", placeHref(v));
    rpm.parentElement.scrollTop = 0;
  }
  if (showSettings) loadSettings();
  else if (library) {
    if (v === "docs") loadDocs();
    renderLibrary();
  }
  else if (!board) { renderShared(); loadShared(v); }
}
document.getElementById("places").addEventListener("click", (e) => {
  const a = e.target.closest("a[data-place]"); if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;
  e.preventDefault(); showView(a.dataset.place, VIEW !== a.dataset.place);
});
window.addEventListener("popstate", () => {
  const v = location.pathname.split("/").at(-1);
  const place = Object.hasOwn(placeTitle, v) && location.pathname === "/board/" + v ? v : "project";
  if (place !== VIEW) showView(place, false);
});
${ROW_MENU_JS}
${CHAT_IMAGE_CLIENT}
${CHAT_DICTATION_CLIENT}
${PROJECT_CHAT_CLIENT}
${DELIVERY_BOARD_CLIENT}
// Each lane scrolls on its own (owner 7 Dec); a refresh replaces a lane's list, so its scroll position is put back.
{
  const laneScroll = new Map(), laneKey = list => list.closest(".delivery-project")?.id + (list.closest(".task-inbox") ? " inbox" : " " + list.closest(".task-lane")?.classList[1]);
  rpm.addEventListener("scroll", e => { if (e.target.matches?.(".task-items")) laneScroll.set(laneKey(e.target), e.target.scrollTop); }, true);
  new MutationObserver(() => { for (const list of rpm.querySelectorAll(".task-items")) { const top = laneScroll.get(laneKey(list)); if (top && list.scrollTop !== top) list.scrollTop = top; } })
    .observe(rpm, { childList: true, subtree: true });
}
${DELIVERY_SIDEBAR_CLIENT}
${WORKSPACE_SETTINGS_CLIENT}
${NOTIFY_CLIENT}
const oldLibrary = { "#project-documents": "docs", "#project-decisions": "decisions" }[location.hash];
if (VIEW === "project" && oldLibrary) {
  VIEW = oldLibrary;
  history.replaceState(history.state, "", placeHref(VIEW));
}
load(true); tabs(); restoreWorkspaceChat(); loadDeliveryBoard();
setInterval(() => { if (VIEW === "docs" && !document.hidden) loadDocs(); }, 15000);
showView(VIEW, false);
restoreWorkspaceSettings();
{
  const query = new URLSearchParams(location.search), documentRef = query.get("doc"), edit = query.get("editDoc") === "1";
  if (documentRef?.startsWith("doc:")) void openDocument(documentRef.slice(4), edit);
  else if (documentRef) void openSourceInPanel(documentRef, query.get("line"), edit);
}
// 29 Nov (desktop: nine board windows hold about 3 GB): a hidden window stops polling and redrawing; it catches up
// the moment it is shown again.
const whenShown = (fn) => () => { if (document.visibilityState !== "hidden") fn(); };
if (TASK_BOARD) { primeChat(); loadChat(); loadShared("workers"); setInterval(whenShown(loadChat), 2000); }
setInterval(whenShown(load), 15000);
setInterval(whenShown(loadDeliveryBoard), 2000);
setInterval(whenShown(loadParallelChat), 2000);
setInterval(whenShown(loadParallelChats), 5000);
// The switcher light follows running turns in every workspace; a rename being typed in the menu is left alone.
setInterval(whenShown(() => { if (!pickMenu.contains(document.activeElement)) tabs().catch(() => {}); }), 5000);
if (TASK_BOARD) setInterval(whenShown(() => loadShared("workers")), 5000);
setInterval(whenShown(() => { if (VIEW === "code" || VIEW === "services") loadShared(VIEW); else if (VIEW === "skills") loadShared(VIEW); }), 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") { load(); loadDeliveryBoard(); if (TASK_BOARD) { loadChat(); loadShared("workers"); } if (["services", "code", "skills"].includes(VIEW)) loadShared(VIEW); } });
`;

/** Owner 2 Dec: the "Fix" link on the new-project screen; how to sign in so Claude or Codex answers. */
export function connectPage(): string {
  return `${HEAD("Connect")}<body><main class="onb" style="margin-top:8vh">
<h1>Connect Claude or Codex</h1>
<h2 style="font-size:16px;margin:22px 0 6px">Claude</h2>
<p>In a terminal run <code>claude</code>, type <code>/login</code> and sign in with your Claude account.</p>
<h2 style="font-size:16px;margin:22px 0 6px">Codex</h2>
<p>In a terminal run <code>codex login</code> and sign in with your ChatGPT account.</p>
<p style="margin-top:22px;color:var(--mute)">Then go back; the board checks again.</p>
</main></body></html>`;
}

/** The board-wide decision inbox at /board/decisions (no project): every workspace's open decisions as list rows,
 * grouped by workspace. The row opens the decision in its workspace; the ⋯ menu dismisses it in place. The rays'
 * own instructions and the decisions CLI send the owner here, so it must never fall back to the workspace list. */
export function decisionInboxPage(items: { ray: string; id: string; title: string; question: string; createdAt: string }[], token: string): string {
  const when = (at: string) => {
    const d = new Date(at); if (isNaN(+d)) return "";
    const now = new Date(), hm = d.toTimeString().slice(0, 5), day = d.getDate() + " " + d.toLocaleString("en", { month: "short" });
    return d.toDateString() === now.toDateString() ? hm : d.getFullYear() === now.getFullYear() ? day + " " + hm : day + " " + d.getFullYear();
  };
  const groups = new Map<string, typeof items>();
  for (const x of items) groups.set(x.ray, [...(groups.get(x.ray) ?? []), x]);
  const body = [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([ray, rows]) =>
    `<section class="dgroup"><h2><a href="/board/p/${encodeURIComponent(ray)}">${esc(ray)}</a></h2>` + rows.map(x =>
      `<div class="drow" data-ray="${esc(ray)}" data-id="${esc(x.id)}"><a class="dmain" href="/board/p/${encodeURIComponent(ray)}?decision=${encodeURIComponent(x.id)}"><b>${esc(x.title)}</b><span>${esc(x.question.replace(/\s+/g, " "))}</span></a>` +
      `<time datetime="${esc(x.createdAt)}">${esc(when(x.createdAt))}</time><details class="row-menu"><summary aria-label="Actions for ${esc(x.title)}">⋯</summary><div><button type="button" data-dismiss>Dismiss</button><output></output></div></details></div>`).join("") + `</section>`).join("");
  return `${HEAD("Decisions")}<body>
${boardNav('')}
<style>
.dinbox { max-width:900px; margin:0 auto; padding:8px 18px 40px; } .dinbox > h1 { font-size:calc(20px * var(--font-scale)); font-weight:600; margin:18px 0 6px; }
.dgroup h2 { font-size:calc(14px * var(--font-scale)); font-weight:500; margin:22px 0 4px; } .dgroup h2 a { color:var(--mute); text-decoration:none; } .dgroup h2 a:hover { color:var(--text); }
.drow { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:12px; align-items:center; border-bottom:1px solid var(--rule); }
.dmain { display:block; min-width:0; padding:10px 0; color:var(--text); text-decoration:none; } .dmain:hover b { text-decoration:underline; text-underline-offset:3px; }
.dmain b { display:block; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .dmain span { display:block; color:var(--mute); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:calc(13px * var(--font-scale)); }
.drow time { color:var(--dim); font-size:calc(12px * var(--font-scale)); white-space:nowrap; }
</style>
<main class="dinbox"><h1>Decisions</h1>${body || `<p class="mute">Nothing waits for you.</p>`}</main>
<script>
${ROW_MENU_JS}
const DECISION_TOKEN = ${JSON.stringify(token)};
document.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-dismiss]"); if (!button) return;
  const row = button.closest(".drow"), out = row.querySelector("output");
  button.disabled = true; button.textContent = "Dismissing…";
  try {
    const r = await fetch("/api/decisions/answer", { method:"POST", headers:{ "content-type":"application/json", "x-decision-token":DECISION_TOKEN },
      body: JSON.stringify({ ray: row.dataset.ray, id: row.dataset.id, key:"dismissed", note:"" }) });
    if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || "Could not dismiss");
    const group = row.parentElement; row.remove(); if (!group.querySelector(".drow")) group.remove();
  } catch (err) { out.textContent = err.message; button.disabled = false; button.textContent = "Dismiss"; rowMenu.open(row.querySelector(".row-menu")); }
});
</script></body></html>`;
}
