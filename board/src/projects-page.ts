import {
  PERSONAL_SCREEN,
  PERSONAL_SCREEN_CSS,
} from "./personal-screen-client.ts";
import { CHAT_QUOTES_HTML, CHAT_QUOTE_CSS } from "./chat-quote-client.ts";
import type { ProjectAccess } from "./client/project-access";
import { clientEntry } from "./client-entry.ts";
import { DIRECTORY_CSS } from "./directory-style.ts";
import { boardNav } from "./board-nav.ts";
import type { ReplyLanguage } from "./harness/reply-language.ts";
import { DOC_STYLE } from "./docs-page.ts";
import {
  DELIVERY_BOARD_CSS,
  DELIVERY_DIALOG,
} from "./delivery-board-client.ts";
import { ROW_MENU_CSS } from "./row-menu.ts";
import {
  CHAT_IMAGE_BUTTON,
  CHAT_IMAGE_HTML,
  CHAT_IMAGE_CSS,
} from "./chat-image-client.ts";
import {
  CHAT_DICTATION_BUTTON,
  CHAT_DICTATION_STATUS,
  CHAT_DICTATION_CSS,
  chatDictationLanguage,
} from "./chat-dictation-client.ts";
import {
  WORKSPACE_SETTINGS_BUTTON,
  WORKSPACE_SETTINGS_DIALOG,
  WORKSPACE_SETTINGS_CSS,
  TEAM_PEOPLE_CSS,
  SUBSCRIPTIONS_CSS,
} from "./workspace-settings-client.ts";
import { NOTIFY_CSS, appHead } from "./turn-notify-client.ts";
import { READER_CSS } from "./reader-style.ts";
import { PAGE_CSS } from "./page-style.ts";
/** HTML for /board/projects and /board/p/<ray>. Same palette and type as /board: dense, few words. */
const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

export const HEAD = (
  title: string,
  extra = "",
  localOnly = false,
) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">${extra}
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
${localOnly ? "" : `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600&display=swap" rel="stylesheet" media="print" onload="this.media='all'">`}
<style>::-webkit-scrollbar{width:10px;height:10px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:var(--scrollbar);border-radius:8px;border:2px solid transparent;background-clip:padding-box}::-webkit-scrollbar-thumb:hover{background:var(--scrollbar-hover);background-clip:padding-box}*{scrollbar-width:thin;scrollbar-color:var(--scrollbar) transparent}${CSS}${NOTIFY_CSS}${DOC_STYLE}${READER_CSS}${DELIVERY_BOARD_CSS}${ROW_MENU_CSS}${WORKSPACE_SETTINGS_CSS}${TEAM_PEOPLE_CSS}${CHAT_IMAGE_CSS}${CHAT_QUOTE_CSS}${CHAT_DICTATION_CSS}${PERSONAL_SCREEN_CSS}${PAGE_CSS}</style></head>`;

const CSS = `
.workspace-home-link { color:var(--soft); text-decoration:none; white-space:nowrap; padding:0 4px; } .workspace-home-link:hover { color:var(--text); }
body.workspace-view .workspace-home-link { display:none; }
.ws-grid-head { display:flex; align-items:center; justify-content:space-between; gap:12px; margin:0 0 16px; }
.ws-grid-head h1 { margin:0 !important; }
.ws-grid-head button { border:1px solid var(--rule); border-radius:6px; padding:5px 12px; background:transparent; color:var(--text); font:inherit; cursor:pointer; }
.ws-grid-head button:hover { border-color:var(--soft); }
.ws-cards { display:grid; grid-template-columns:repeat(auto-fill,minmax(290px,1fr)); gap:12px; }
.ws-card { display:flex; flex-direction:column; align-items:stretch; gap:6px; text-align:left; padding:12px 14px; border:1px solid var(--rule); border-radius:10px; background:var(--row); color:var(--text); font:inherit; cursor:pointer; min-height:92px; }
.ws-card:hover { border-color:var(--soft); }
.ws-card[data-chat-project] { border-color:var(--mute); }
.ws-card-head { display:flex; align-items:center; gap:8px; min-width:0; }
.ws-card-head strong { overflow-wrap:anywhere; }
.ws-card-counts { display:flex; flex-wrap:wrap; gap:10px; color:var(--mute); font-size:.85em; }
.ws-card-counts .bad { color:var(--bad, #d55); }
.ws-card-purpose { color:var(--soft); font-size:.88em; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.ws-card-when { margin-left:auto; flex:none; color:var(--mute); font-size:.8em; white-space:nowrap; }
.ws-card-counts .warn { color:var(--busy); }
.ws-card-last { color:var(--mute); font-size:.85em; border-top:1px solid var(--rule); padding-top:6px; margin-top:auto; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.ws-group + .ws-group { margin-top:18px; }
.ws-group-title { margin:0 0 6px; font-size:.78em; text-transform:uppercase; letter-spacing:.06em; color:var(--mute); }
#ws-target { font:inherit; font-size:.85em; color:var(--text); background:transparent; border:1px solid var(--rule); border-radius:6px; padding:2px 6px; max-width:220px; }
.main-pane { view-transition-name:ws-main; }
::view-transition-old(ws-main), ::view-transition-new(ws-main) { animation-duration:.15s; animation-timing-function:linear; }
body[data-project-account] :is(.project-nav-row,#workspace-location,#open-workspace-settings, #parallel-context, #reset-project-chat, #agent-menu-trigger, [data-project-detail="decisions"], [data-project-detail="services"], [data-project-detail="code"], [data-project-detail="skills"]) { display:none!important; }
body[data-project-account] #pick-btn:disabled { cursor:default;opacity:1; }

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
.prow .name { font-size:calc(17px * var(--font-scale)); font-weight:500; overflow-wrap:anywhere; }
.prow.stopped .name { color:var(--mute); }
.prow .vision { color:var(--soft); font-size:calc(15px * var(--font-scale)); line-height:1.35; margin:0; overflow-wrap:anywhere; }
.prow .ago { color:var(--mute); text-align:right; font-size:calc(13px * var(--font-scale)); }
dialog { background:var(--row); color:var(--text); border:1px solid var(--rule); border-radius:6px; width:min(460px, calc(100vw - 32px)); }
dialog::backdrop { background:var(--backdrop); }
dialog label { display:block; color:var(--mute); font-size:calc(13px * var(--font-scale)); margin:8px 0 2px; }
dialog input, dialog textarea, dialog select { width:100%; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; padding:6px 8px; font:inherit; }
dialog .seg { display:inline-flex; border:1px solid var(--rule); border-radius:6px; overflow:hidden; } dialog .seg label { display:inline-flex; align-items:center; gap:6px; margin:0; padding:6px 14px; color:var(--text); cursor:pointer; } dialog .seg label:has(input:checked) { background:var(--card); } dialog .seg input { width:auto; margin:0; accent-color:var(--busy); } dialog #test-connection { margin-top:10px; }
dialog button:disabled { opacity:.45; cursor:default; }
dialog .row { display:flex; gap:8px; justify-content:flex-end; margin-top:12px; align-items:center; }
.err { color:var(--hot); font-size:calc(13px * var(--font-scale)); flex:1; }
/* project */
.tabs { display:flex; gap:2px; overflow-x:auto; padding:0 12px; border-bottom:1px solid var(--rule); background:var(--row); scrollbar-width:thin; }
.tabs a { padding:8px 10px; color:var(--mute); text-decoration:none; white-space:nowrap; border-bottom:2px solid transparent; }
.tabs a:hover { color:var(--text); } .tabs a.on { color:var(--text); border-bottom-color:var(--busy); }
.tabs a .dot { margin-right:5px; width:6px; height:6px; }
.proj { display:grid; grid-template-columns:minmax(0,1fr) var(--chatw,46%); height:calc(100vh - 48px); }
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
.side-tabs .worker-tab > [data-tab] { overflow-wrap:anywhere; }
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
.tool-defs summary code { flex:none; } .tool-defs .tool-line { min-width:0; color:var(--mute); overflow-wrap:anywhere; } .tool-defs details > :not(summary) { margin:0 0 10px; } .tool-defs .tool-total { display:flex; gap:8px; border-top:1px solid var(--rule); padding:7px 0; margin:0; color:var(--soft); } .tool-params { padding-left:1.2em; } .tool-params li { margin:.35em 0; } .tool-params .tool-params { margin:.3em 0 0; }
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
.trace-step, .trace-tool, .trace-payload { border-top:1px solid var(--rule); padding:8px 0; } .trace .trace-step { padding:14px 0; }
.trace [hidden] { display:none !important; } .trace-switch { display:inline-flex; gap:8px; margin:4px 0 8px; color:var(--soft); } .trace-said { margin:6px 0 2px; } .trace-said :is(p,ul,ol,pre) { margin:0 0 .7em; } .trace-said :is(ul,ol) { padding-left:1.4em; } .trace-said > :last-child { margin-bottom:0; }
.trace :is(h3,h4,h5), .content-group > h3 { margin:4px 0 6px; color:var(--soft); font-size:14px; overflow-wrap:anywhere; }
.trace .trace-tool { padding:8px 10px; }
.trace .context-rendered { max-height:60dvh; overflow:auto; overscroll-behavior:contain; padding:4px 2px; } .trace .context-rendered blockquote { margin:0 0 .7em 14px; color:var(--soft); } .trace .context-rendered :is(h3,h4,h5,h6) { margin:14px 0 6px; }
.trace .trace-tools { border:1px solid var(--rule); border-radius:6px; } .trace .trace-groups { display:grid; gap:8px; } .trace .trace-tokens { margin:-2px 0 8px; font-size:12px; }
.trace .trace-tools pre { max-height:min(40dvh,320px); overflow:auto; overscroll-behavior:contain; }
.trace .trace-images { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; } .trace .trace-image { padding:0; border:1px solid var(--rule); border-radius:6px; background:none; cursor:zoom-in; max-width:100%; } .trace .trace-image img { display:block; max-width:100%; max-height:360px; border-radius:6px; }
dialog.image-full { padding:0; border:0; background:transparent; max-width:96vw; max-height:96vh; overflow:auto; cursor:zoom-out; } dialog.image-full::backdrop { background:rgb(0 0 0 / .8); } dialog.image-full img { display:block; max-width:none; }
.turn.owner[data-highlight]{padding-inline:9px;box-shadow:inset 3px 0 var(--accent,currentColor);background:color-mix(in srgb,currentColor 8%,transparent);border-radius:6px}
.turn-produced { display:flex; flex-wrap:wrap; gap:6px; margin:6px 0 0; } .turn-produced a { display:inline-flex; gap:6px; align-items:baseline; padding:3px 9px; border:1px solid var(--rule); border-radius:999px; font-size:12.5px; text-decoration:none; color:inherit; overflow-wrap:anywhere; } .turn-produced a:hover { background:var(--rule); } .turn-produced small { opacity:.65; }
.turn-produced .produced-gone { display:inline-flex; gap:6px; align-items:baseline; padding:3px 9px; border:1px dashed var(--rule); border-radius:999px; font-size:12.5px; overflow-wrap:anywhere; }
.turn-produced [data-produced-card] small, .turn-produced .produced-gone small { flex:none; white-space:nowrap; } .turn-produced .req-state { opacity:1; } .turn-produced .req-passing { color:#2ea043; } .turn-produced .req-failing { color:#f85149; } .turn-produced .req-running { color:var(--done); } .turn-produced .req-unchecked { opacity:.65; }
.task-add-send { display:none; } @media (pointer:coarse) { .task-add-send { display:block; min-height:36px; margin-top:6px; } }
.turn-produced [data-sent-route]:empty { display:none; } .turn-produced [data-produced-message]:has([data-sent-route]:not(:empty)) { flex-wrap:wrap; border-radius:10px; } .turn-produced [data-sent-route] { flex-basis:100%; font-size:12px; }
.turn-produced-more { align-self:center; font-size:12.5px; opacity:.65; }
.turn-produced a.doc-added small { color:#2ea043; } .turn-produced a.doc-deleted small { color:#f85149; } .turn-produced a.doc-edited small { color:var(--done); }
.trace .trace-pair { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr)); gap:10px; }
.trace .trace-pair > * { min-width:0; }
.trace-tool small { color:var(--mute); margin-left:6px; }
.trace pre { margin:6px 0 10px; padding:10px; max-height:300px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; border:1px solid var(--rule); border-radius:6px; background:var(--ink); }
.trace .trace-copy { margin:0 0 12px; }
.trace.has-chapters { display:grid; grid-template-columns:minmax(180px,260px) minmax(0,1fr); gap:0 20px; align-items:start; }
.trace .trace-chapters { position:sticky; top:0; max-height:calc(100dvh - 48px); overflow:auto; overscroll-behavior:contain; padding:2px 8px 12px 0; border-right:1px solid var(--rule); font-size:13px; }
.trace .trace-chapters ol { list-style:none; margin:0; padding:0; } .trace .trace-chapters li { margin:0 0 6px; }
.trace .trace-chapters button { display:block; width:100%; text-align:left; background:none; border:0; padding:3px 6px; border-radius:4px; color:var(--soft); font:inherit; cursor:pointer; overflow-wrap:anywhere; }
.trace .trace-chapters button:hover { background:var(--hover); color:var(--text); }
.trace .trace-chapters .chap-step { font-weight:600; color:var(--text); } .trace .trace-chapters .chap-say { display:block; font-weight:400; color:var(--mute); overflow-wrap:anywhere; }
.trace .trace-chapters .chap-tool { padding-left:16px; font-size:12px; color:var(--mute); } .trace .trace-chapters .chap-tool code { color:var(--soft); margin-right:6px; } .trace .trace-chapters .chap-tool.bad, .trace .trace-chapters .chap-tool.bad code { color:var(--fail, #e5484d); }
.trace .trace-chapters li[aria-current] > .chap-step { background:var(--hover); }
.trace .trace-step, .trace .trace-tool { scroll-margin-top:12px; } .trace .trace-flash { animation:traceflash 1.4s ease-out; } @keyframes traceflash { from { background:var(--hover); } to { background:transparent; } }
@media (max-width:760px) { .trace.has-chapters { display:block; } .trace .trace-chapters { position:static; max-height:35dvh; border-right:0; border-bottom:1px solid var(--rule); margin-bottom:10px; } }
.trace details.trace-step > summary, .trace details.trace-tool > summary { display:flex; align-items:baseline; gap:8px; min-width:0; cursor:pointer; list-style:none; color:var(--soft); font-size:14px; }
.trace details > summary::-webkit-details-marker { display:none; }
.trace details.trace-step > summary::before, .trace details.trace-tool > summary::before { content:'▸'; color:var(--mute); flex:none; }
.trace details.trace-step[open] > summary::before, .trace details.trace-tool[open] > summary::before { content:'▾'; }
.trace details.trace-step > summary:hover, .trace details.trace-tool > summary:hover { color:var(--text); }
.trace .trace-step-title { flex:none; font-weight:600; } .trace .trace-step-say { flex:1 1 0; min-width:0; color:var(--mute); overflow-wrap:anywhere; }
.trace details.trace-step[open] > summary { margin-bottom:6px; } .trace details.trace-step[open] > summary .trace-step-say { visibility:hidden; }
.trace details.trace-tool { padding:5px 10px; } .trace .trace-tools > .trace-tool:first-child { border-top:0; } .trace details.trace-tool[open] > summary { margin-bottom:6px; }
.trace details.trace-tool > summary code { flex:none; } .trace details.trace-tool > summary .tt { flex:0 1 auto; min-width:0; color:var(--text); overflow-wrap:anywhere; }
.trace details.trace-tool.bad > summary .tt { color:var(--fail, #e5484d); } .trace details.trace-tool > summary small { margin-left:auto; flex:none; font-variant-numeric:tabular-nums; }
.trace .trace-step-head { display:flex; align-items:baseline; gap:8px; margin-bottom:6px; color:var(--soft); font-size:14px; } .trace .trace-tool-head { display:flex; align-items:baseline; gap:8px; min-width:0; margin-bottom:6px; } .trace .trace-tool-head code { flex:none; } .trace .trace-tool-head .tt { flex:0 1 auto; min-width:0; overflow-wrap:anywhere; } .trace .trace-tool.bad .trace-tool-head .tt { color:var(--fail, #e5484d); } .trace .trace-tool-head small { margin-left:auto; flex:none; font-variant-numeric:tabular-nums; }
@media (max-width:600px) { .trace details.trace-step > summary { flex-wrap:wrap; } .trace .trace-step-say { flex-basis:100%; } }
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
.chat-terminal {border:1px solid var(--rule);border-radius:10px;padding:10px;margin:5px 0;overflow-wrap:anywhere;font:13px/1.45 system-ui;min-width:0;}
.chat-terminal .tty-title {font-weight:650;color:inherit;font-size:14px;} .chat-terminal a {display:inline-block;margin-right:6px;font-weight:600;} .chat-terminal button[type=submit] {background:#b3ead0;color:#13261e;}
.chat-terminal pre {box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;overscroll-behavior:contain;height:clamp(66px,13dvh,126px);padding:8px;margin:7px 0;background:#16202c;color:#edf5ff;border-radius:6px;font:13px/1.45 ui-monospace,monospace;}
.chat-terminal form {display:flex;gap:6px;margin-top:7px;}
.chat-terminal input {flex:1;min-width:0;width:0;font-size:16px;padding:6px;}
.chat-terminal button {padding:7px 10px;min-height:36px;border:1px solid var(--rule);border-radius:7px;font-size:13px;}
.chat-terminal > div,.chat-terminal > div > div {display:flex;flex-wrap:wrap;gap:6px;align-items:end;}
.chat-terminal > div > div {display:contents;}
.chat-terminal form,.chat-terminal > div > div > div {flex:0 0 100%;min-width:0;}
.turn .tsteps { max-height:min(52vh, 460px); margin-top:3px; border-left:1px solid var(--rule); padding-left:5px; }
.turn .tstep > .mute { display:block; padding:3px 6px; }
.turn .trow { display:flex; align-items:baseline; width:100%; gap:8px; padding:4px 6px; white-space:nowrap; text-align:left; border:1px solid transparent; background:transparent; }
.turn .trow:is(:hover,:focus-visible) { background:var(--hover); border-color:var(--rule); }
.turn .trow code { color:var(--soft); flex:none; font-size:.92em; }
.turn .tool-names { color:var(--soft); }
.turn .no-tools { margin:2px 0 6px; font-size:12px; } .turn .tstep { padding:1px 0; }
.turn .trow .tt { color:var(--text); flex:0 1 auto; min-width:0; white-space:normal; overflow-wrap:anywhere; } .turn .trow.bad .tt { color:var(--fail, #e5484d); }
.turn .trow .tg { color:var(--dim); flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; }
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
#assigned-strip:not([hidden]),.assign-picker {display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:12px;border-bottom:1px solid var(--rule)}
#assigned-strip>div {flex:1;min-width:0;overflow:auto;display:flex;gap:5px}
#assigned-strip button,.assign-picker button {font-size:12px;white-space:nowrap;padding:5px 7px}
#assigned-strip [data-assigned]{max-width:100%;overflow:hidden;text-overflow:ellipsis;flex:none;color:var(--accent)}
.assign-picker{flex-wrap:wrap;justify-content:space-between;margin-bottom:12px}.assign-picker select{width:9em;max-width:45vw}
.chat-compose { flex-shrink:0; margin:8px 12px 12px; border:1px solid var(--rule); border-radius:8px; background:var(--ink); }
.chat-compose:focus-within { border-color:var(--mute); }
.chat-compose textarea { display:block; width:100%; box-sizing:border-box; resize:none; font:inherit; font-size:calc(15px * var(--font-scale)); background:transparent; color:var(--text); border:0; outline:0; padding:10px 12px 4px; min-height:56px; max-height:40vh; }
.effort-caption { color:var(--mute); font-size:10px; padding-inline-start:6px; }
.compose-bar { display:flex; align-items:center; gap:4px; padding:4px 8px 8px; }
.compose-bar output#chat-status { flex:1; min-width:0; font-size:12px; color:var(--muted); text-align:right; padding:0 6px;overflow-wrap:anywhere; }
.compose-bar output#chat-status.err { color:var(--warn, #e0a050); }
.compose-bar output { flex:1; min-width:0; font-size:calc(12px * var(--font-scale)); color:var(--mute); padding:0 6px;overflow-wrap:anywhere; }
.compose-bar button#chat-send { border:0; border-radius:6px; padding:5px 14px; background:var(--done); color:var(--ink); font:inherit; font-weight:600; cursor:pointer; }
.compose-bar button#chat-send:disabled { opacity:.5; }
.chip-switch { position:relative; display:inline-flex; align-items:center; cursor:pointer; font-size:calc(12px * var(--font-scale)); }
.chip-switch input { position:absolute; opacity:0; pointer-events:none; }
.chip-switch span, .chip-select select { border:0; border-radius:5px; padding:4px 8px; color:var(--mute); background:transparent; }
.chip-switch:hover span, .chip-select select:hover { color:var(--text); background:var(--row); }
.chip-switch input:checked + span { color:var(--text); }
.chip-switch input:focus-visible + span, .chip-select select:focus-visible { outline:2px solid var(--done); outline-offset:1px; }
.chip-select { flex:0 1 auto; min-width:0; }
.chip-select select { white-space:nowrap; appearance:auto; color:var(--text); border:1px solid var(--rule); border-radius:6px; padding:4px 6px; background:var(--row); font:inherit; font-size:calc(12px * var(--font-scale)); cursor:pointer; max-width:min(172px, 100%); min-height:30px; text-overflow:ellipsis; }
.chip-select :is(option,optgroup) { background:var(--ink); color:var(--text); }
@supports (appearance:base-select) {
  .chip-select select, .chip-select select::picker(select), #new-chat-dialog select, #new-chat-dialog select::picker(select) { appearance:base-select; }
  .chip-select select::picker(select), #new-chat-dialog select::picker(select) { color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:8px; padding:4px; margin-block:4px; box-shadow:0 8px 24px #0005; }
  .chip-select select::picker(select) { box-sizing:border-box; max-width:calc(100vw - 40px); }
  .chip-select option { white-space:normal; overflow-wrap:anywhere; }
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
.card-tabs button { flex:none; max-width:240px; border:0; border-radius:0; border-bottom:2px solid transparent; padding:7px 10px;overflow-wrap:anywhere; }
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
.decision-row .decision-choice { flex:0 1 50%; min-width:0; color:var(--done); font-size:13px; text-align:right; overflow-wrap:anywhere; }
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
.ex.waiting .turn.owner .msg { opacity:.7; }
.turn-switched { margin:2px 0 8px; font-size:calc(12px * var(--font-scale)); }
.quota-wait { margin:10px 0; padding:10px 12px; border:1px solid var(--rule); border-radius:6px; }
.quota-wait p { margin:0; }
.quota-wait-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:8px; }
.quota-wait-actions select { min-width:0; max-width:100%; }
.quota-wait output:not(:empty) { display:block; margin-top:8px; }
.turn-waiting { margin:2px 0 10px; font-size:calc(12px * var(--font-scale)); }
.chat #log .turn.session .msg p + p { margin-top:8px; }
.chat #log .tool-activity { margin:0 0 6px; }
.chat-changes { margin-top:7px; color:var(--mute); font-size:12px; }
.chat-changes summary { cursor:pointer; }
.chat .chat-compose textarea { height:52px; min-height:52px; }
.side-tabs button, .tabs a { border-radius:0; }
.chat-opts { padding:0 12px; }
.side-lib h3 { margin:14px 0 4px; font-size:calc(12px * var(--font-scale)); font-weight:600; color:var(--mute); } .side-lib h3:first-child, .side-lib .roles h3:first-child { margin-top:4px; }
.lrow .t small { display:block; color:var(--dim); font-size:calc(12px * var(--font-scale)); overflow-wrap:anywhere; } .lrow .t { flex:1; min-width:0; overflow:hidden; } .lrow time { white-space:nowrap; }
.roles .lrow .t small, .trow .t small, .hrow .t small { display:inline; }
.shared-list .srow { gap:8px 14px; }
.service-summary { flex:1; min-width:0; display:flex; align-items:baseline; gap:6px 12px; text-align:left; padding:4px 0; border:0; color:var(--text); }
.service-summary:hover, .service-summary:focus-visible { background:transparent; color:var(--busy); }
.service-summary :is(.service-name,code,.service-cwd) { min-width:0; overflow-wrap:anywhere; }
.service-summary .service-name { font-weight:600; }
.service-summary code { color:var(--text); }
.service-summary .service-cwd, .srow .service-pid { color:var(--mute); font-size:12px; white-space:nowrap; }
.board-service-group .host-service { display:flex; align-items:center; flex-wrap:wrap; gap:8px 12px; padding:12px 0; border-bottom:1px solid var(--rule); }
.host-service .host-details { flex:1 1 210px; min-width:0; overflow-wrap:anywhere; }
.host-facts,.host-issue { font-size:12px; color:var(--mute); overflow-wrap:anywhere; margin:4px 0; }
.host-service .host-issue { color:var(--hot); }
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
.fold .ft { color:var(--text); font-weight:500; min-width:0; overflow-wrap:anywhere; } .fold .ft i { font-style:normal; color:var(--dim); font-weight:400; font-size:calc(12px * var(--font-scale)); margin-left:8px; }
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
.proj.docs-open { grid-template-columns:220px minmax(0,1fr) var(--chatw,46%); }
.docs-sidebar { min-width:0; overflow:auto; border-right:1px solid var(--rule); background:var(--row); padding:10px; }
.docs-sidebar header { display:flex; align-items:center; justify-content:space-between; }
.docs-sidebar input { width:100%; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; padding:7px; font:inherit; margin:8px 0; }
.docs-sidebar ul { list-style:none; padding-left:12px; margin:3px 0; }
.docs-sidebar a, .docs-sidebar summary { display:block; padding:4px; color:var(--soft); overflow-wrap:anywhere; cursor:pointer; }
.docs-sidebar a:hover, .docs-sidebar a[aria-current] { color:var(--done); }
.pdoc .board-document { overflow-wrap:anywhere; padding:12px 4px 40px; } .pcard .board-document h1 { font-size:1.78em; margin:0 0 .45em; } .pcard .board-document h2 { font-size:1.33em; margin:1.7em 0 .45em; } .pcard .board-document h3 { font-size:1.12em; font-weight:600; color:var(--text); margin:1.4em 0 .35em; } .pcard .board-document h4 { font-size:1em; font-weight:600; color:var(--text); margin:1.2em 0 .3em; } .pcard .board-document :is(h1,h2,h3,h4):first-child { margin-top:0; } .msgdoc .board-document { font-size:calc(15px * var(--font-scale)); line-height:1.55; }
.card .decision-answer, .card-decision .decision-answer { color:var(--done); overflow-wrap:anywhere; }
.decision-chosen { margin:8px 0 0; } .decision-chosen dt { color:var(--mute); font-size:calc(13px * var(--font-scale)); margin-top:10px; overflow-wrap:anywhere; } .decision-change { margin-top:14px; } .decision-chosen dd { margin:2px 0 0; white-space:pre-wrap; color:var(--text); overflow-wrap:anywhere; }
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
.card-decision textarea { display:block; width:100%; min-height:62px; max-height:min(45vh, 420px); field-sizing:content; resize:vertical; background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:8px; padding:8px 12px; font:inherit; margin:6px 0 0; }
.card-decision img { width:min(100%,240px); display:block; margin:6px 0; }
/* The line being typed stays above the button bar. */
aside.panel:has(.dec-bar) { scroll-padding-bottom:90px; }
.card-decision .dec-bar { display:flex; align-items:center; gap:12px; margin-top:20px; position:sticky; bottom:-24px; padding:10px 0 18px; background:var(--row); }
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
/* Owner 17 Dec: the left side scrolls as one page, so every list shows all its cards. */
.delivery-layout .main-pane { container:mainpane / inline-size; }
`;

export function workspacesPage(member: boolean): string {
  return `${HEAD("All workspaces", "", true)}<body>
<style>${DIRECTORY_CSS}</style>${boardNav("", "", member)}
<main id="workspace-directory"><p role="status">Loading workspaces…</p></main>
</div></div></body></html>`;
}

export function projectsPage(
  token = "",
  starter: ReturnType<typeof import("./welcome").welcomeState> = null,
): string {
  return `${HEAD("Home")}<body>
${boardNav("workspaces", '<a href="#home-workspaces" id="home-manage" hidden>Workspaces &amp; settings</a><button id="new" hidden>New workspace</button>')}
<style>${SUBSCRIPTIONS_CSS}
.home-section{max-width:960px;margin:22px auto;padding:0 18px;box-sizing:border-box}
.home-section h2,.home-section summary{font-size:16px;font-weight:600;cursor:pointer;margin:12px 0}
#home-manage[hidden],#home-agent[hidden]{display:none}
#home-agent{display:block;width:100%;height:calc(100dvh - var(--home-nav,56px));border:none;border-bottom:1px solid var(--rule);box-sizing:border-box}
.board-wide:has(#home-agent) nav.top{height:auto;flex-wrap:wrap;gap:6px 10px}
#home-workspaces .list{max-height:42vh;overflow:auto}
#home-workspaces .prow{padding:10px 0;grid-template-columns:minmax(0,1fr) minmax(0,2fr) auto}
#home-workspaces .name{font-size:15px}
#home-setup{display:grid;grid-template-columns:1fr 1.6fr;gap:18px;margin-top:clamp(18px,6vh,64px)}
#home-setup>div:first-child>*:not(h1){width:100%;box-sizing:border-box}#home-setup>div:first-child{counter-reset:step}#home-setup>div:first-child>:not(h1):before{counter-increment:step;content:counter(step) "  ·  "}#home-setup>div:first-child>[data-done=true]:not(h1):before{content:"✓  "}#home-setup>*{min-width:0}#home-setup h1{font-size:25px;margin:0 0 14px;letter-spacing:-.6px}
#home-setup p{margin:0 0 14px;line-height:1.55}
#home-setup :is(button,a),#home-connect{font:inherit;display:block;white-space:normal;text-align:left;padding:10px 12px;border:1px solid var(--rule);background:transparent;color:var(--text);border-radius:9px;cursor:pointer;text-decoration:none;margin:6px 0}
#home-setup :is(button,a):hover{background:var(--hover)}
#home-setup [data-done=true]:before{content:'✓ ';color:#199369}
#home-setup .start-card{padding:20px;border-radius:14px;border:1px solid var(--rule);box-shadow:0 6px 22px #18275509}
#home-setup #welcome-example{color:var(--text);background:var(--hover);font-size:14px}
#home-setup textarea{width:100%;box-sizing:border-box;background:var(--ink);color:var(--text);border:1px solid var(--rule);border-radius:9px;padding:12px;resize:vertical;font:inherit;font-size:16px;margin-top:10px}
#home-setup #welcome-send{background:var(--text);color:var(--ink);margin-left:auto}
#home-setup small{color:var(--mute)}
#home-subscriptions{margin:auto;background:var(--ink);color:var(--text);border:1px solid var(--rule);border-radius:14px;width:min(560px,94vw);padding:20px;max-height:88dvh;overflow:auto}
#home-subscriptions::backdrop{background:#15244455}
#home-settings .settings-page{max-width:640px;margin:0}
@media(max-width:680px){#home-setup{grid-template-columns:1fr;gap:10px}#home-setup .start-card{padding:14px}#home-setup h1{font-size:21px;margin-bottom:6px}#home-setup :is(button,a){padding:7px 10px}#home-workspaces .prow{grid-template-columns:1fr auto}#home-workspaces .vision{display:none}}
#home-subscriptions .subscription-signin input { background:var(--ink); color:var(--text); border:1px solid var(--rule); border-radius:4px; padding:5px; font:inherit; }
#board-subscriptions-status { color:var(--mute); margin-top:6px; }
.subscription-usage { display:block; color:var(--mute); }
</style>
${
  starter
    ? `<section class="home-section" id="home-setup" data-id="${esc(starter.id)}">
<div><h1>Welcome to Arpeh</h1>
<button id="home-connect">Connect a subscription</button><button id="home-try" data-done="${starter.tried}">Try chat</button><a id="home-create" data-done="${starter.created}" href="/board/p/personal?new=1">Create your own project</a></div>
<div class="start-card"><p>Each project has its own chat, files and goals. Tell your agent what you want to build. It can make changes, check its work and ask you for decisions.</p>
<button id="welcome-example">Show me how to start my first project.</button>
<textarea id="welcome-draft" rows="2" maxlength="16000" aria-label="Message your agent" placeholder="What would you like to build?"></textarea>
<small id="welcome-hint" role="status">Connect ChatGPT, Claude or a Custom URL to send. Keep keys out of chat.</small><button id="welcome-send">Connect to send</button>
<a id="welcome-open" href="/board/p/personal?project=${esc(starter.id)}&amp;pane=chat" ${starter.tried ? "" : "hidden"}>Continue chat →</a></div></section>`
    : ""
}
<iframe id="home-agent" title="Notifications and personal agent" allow="microphone; autoplay; clipboard-write" hidden></iframe>
<section class="home-section" id="home-workspaces"><h2>Recent workspaces</h2>
<main class="list" id="list"></main>
<div style="padding:0 18px" id="connected-companies"></div></section>
<section class="home-section"><button id="manage-connections">${starter ? "Subscriptions" : "Connect a subscription"}</button></section>
<details class="home-section" id="home-settings"><summary>Board settings</summary><p class="home-note">These apply to every workspace on this computer.</p>
<section id="settings" class="settings-page"><form id="floor-form"><h3>Defaults for new projects</h3><div class="set-list" id="settings-defaults"></div><h3>Board</h3><div class="set-list" id="settings-board"><label hidden>ChatGPT chats at once, all projects <input type="number" name="fleet" min="1" max="40"></label><label hidden>Workspaces folder <input type="text" name="raysRoot" spellcheck="false" required><output id="workspace-folder-status" aria-live="polite"></output></label><label hidden>New project repositories <input type="text" name="codeRoot" spellcheck="false" required></label></div></form></section></details>
<dialog class="home-section" id="home-subscriptions"><button style="float:right" id="close-connect">Close</button><h2>Connect a subscription</h2><p>ChatGPT · Claude · Custom URL</p><p class="home-note">Every workspace sends its requests through the one marked Board default, unless it has its own selection.</p>
<div id="board-subscriptions"></div>
<output id="board-subscriptions-status" role="status"></output></dialog>
<section class="new-workspace-inline" id="onb" hidden></section>
</div></div>${clientEntry("home", { token })}</body></html>`;
}

export function projectPage(
  ray: string,
  decisionToken = "",
  place = "",
  taskBoard = false,
  replyLanguage?: ReplyLanguage,
  access?: ProjectAccess,
  /** The page inside the personal agent's own pane: only that conversation, without the tree. */
  framed = false,
  address?: { project: string; card: string },
): string {
  // Owner 26 Dec: a tree of workspaces, projects and cards on the left; what is selected fills the one pane beside it.
  const tree = !access && !taskBoard && !framed;
  const q = "?p=" + encodeURIComponent(ray) + (taskBoard ? "&tasks=1" : "");
  const places = access
    ? ""
    : [
        "project",
        "services",
        "docs",
        "decisions",
        "code",
        ...(taskBoard ? ["workers"] : []),
        "skills",
        "settings",
      ]
        .map((k) => {
          const href =
            k === "project"
              ? "/board/p/" +
                encodeURIComponent(ray) +
                (taskBoard ? "?tasks=1" : "")
              : "/board/" + k + q;
          const label =
            k === "project"
              ? "Board"
              : k === "docs"
                ? "Documents"
                : k[0]!.toUpperCase() + k.slice(1);
          return `<a href="${href}" data-place="${k}">${label}${k === "workers" ? ' <i id="workers-count"></i>' : k === "decisions" ? ' <i id="decisions-count" hidden></i>' : ""}</a>`;
        })
        .join("");
  return `${HEAD((place === "docs" ? "Documents" : place ? place[0]!.toUpperCase() + place.slice(1) : ray) + " · board", access ? "" : appHead(ray), !!access)}<body${access ? ' data-project-account="1"' : framed ? ' data-beside="1"' : ""}>
${tree ? `<div class="board-shell"><aside id="board-tree" class="board-tree"></aside><div class="tree-veil"></div>` : ""}<div class="proj project-shell${taskBoard ? "" : " delivery-layout"}" id="project-layout" data-address="${esc(JSON.stringify(address ?? null))}"><div class="left-pane"><nav class="top project-top" aria-label="Workspaces">${tree ? `<div class="pick"><button type="button" id="pick-btn" aria-label="Workspaces and projects" title="Workspaces and projects" aria-controls="board-tree" aria-expanded="true">☰<span class="dot" id="pick-dot"></span></button></div><a class="workspace-home-link" href="/board/p/${encodeURIComponent(ray)}"><b id="pick-name" data-no-translate></b></a>` : `<div class="pick"><button id="pick-btn" ${access ? 'disabled aria-label="Workspace"' : 'aria-label="Switch workspace"'} aria-haspopup="true" aria-expanded="false"><span class="dot" id="pick-dot"></span><b id="pick-name"></b>${access ? "" : "<i>▾</i>"}</button><div class="pick-menu" id="pick-menu" hidden></div></div>`}
${access || tree ? "" : `<a class="workspace-home-link" href="/board/p/${encodeURIComponent(ray)}" title="Every project of this workspace" aria-label="All projects">‹<span> All projects</span></a>`}<button type="button" id="workspace-location" class="workspace-location" data-no-translate hidden></button>${access ? '<button type="button" id="scoped-search">Search</button>' : WORKSPACE_SETTINGS_BUTTON}</nav>
<div class="delivery-project-nav-row" id="delivery-nav" hidden><div id="delivery-tabs"></div></div>
<div class="project-nav-row"><nav class="project-nav" id="places" aria-label="Workspace pages">${places}</nav></div>
<div class="main-pane"><section class="workspace-intro" id="workspace-intro" aria-label="Workspace brief"><div id="workspace-brief"></div></section><div class="rpm" id="rpm"></div><main class="shared" id="shared" hidden><div class="shared-list" id="shared-list"></div></main>
<main class="workspace-library" id="workspace-library" hidden></main>
<section id="settings" class="settings-page" hidden><form id="floor-form"><h2>App settings</h2><h3>Defaults for new projects</h3><div class="set-list" id="settings-defaults"></div><h3>Board</h3><div class="set-list" id="settings-board"><label>ChatGPT chats at once, all projects <input type="number" name="fleet" min="1" max="40"></label><label hidden>Workspaces folder <input type="text" name="raysRoot" spellcheck="false" required><output id="workspace-folder-status" aria-live="polite"></output></label><label hidden>New project repositories <input type="text" name="codeRoot" spellcheck="false" required></label></div><h3>Subscriptions</h3><div class="set-list"><button type="button" class="quiet" data-open-subscriptions>Manage subscriptions</button></div></form></section></div><section class="project-details" id="project-details" aria-label="Project details" hidden></section></div>
${taskBoard ? "" : '<aside id="notice-strip" aria-label="Notifications" hidden></aside>'}<section class="chat${taskBoard ? "" : " parallel-active"}">${taskBoard ? "" : PERSONAL_SCREEN}<div class="chat-resize" id="chat-resize" role="separator" aria-orientation="vertical" aria-label="Chat width" tabindex="0" title="Drag to resize"></div><header class="project-sidebar-heading" id="project-sidebar-heading" hidden><strong><a id="sidebar-project-title"></a></strong><strong id="sidebar-card-title" data-no-translate></strong></header><nav class="project-detail-tabs" id="project-detail-tabs" aria-label="Chat or page" hidden><button type="button" data-project-detail="chat" aria-pressed="true">Chat</button><button type="button" data-project-board aria-pressed="false">Page</button><button type="button" data-project-detail="check" aria-pressed="false" hidden>Page</button></nav><header><span class="chat-title">${taskBoard ? "Planner" : "Project agent"}</span>${taskBoard ? "" : '<select id="ws-target" aria-label="Send to" hidden></select>'}<select id="workspace-chats" aria-label="Workspace chat" hidden><option value="">Planner</option></select><button type="button" id="new-chat" hidden>${taskBoard ? "New chat" : "New agent"}</button><button type="button" class="chat-usage" id="chat-usage" hidden>Context</button><button type="button" class="chat-usage" id="parallel-context" hidden>Context</button><details class="row-menu agent-menu-trigger" id="agent-menu-trigger" hidden><summary aria-label="Agent options" title="Agent options">⋯</summary><div id="agent-menu"><button type="button" id="open-project-skills" hidden>Skills</button><button type="button" id="new-project-decision" hidden>New decision</button><button type="button" id="new-project-note" hidden>Add note</button><button type="button" id="reset-project-chat" hidden>Reset chat</button></div></details></header><div id="no-project-agent" class="delivery-agent-empty" hidden><p></p><a href="?workspaceSettings=1&amp;gpt=choose" id="project-connect" hidden>Connect AI</a></div><div class="planner-brief"><button class="brief-line" id="dq-wait" type="button" hidden><span class="brief-label">Needs you</span><span data-decision-title></span></button><div class="brief-line" id="chat-now" aria-live="polite"></div><button type="button" class="wake-pause" id="wake-pause" hidden></button></div><div class="chat-opts" id="chat-opts"><button id="older" type="button" hidden>Load older messages</button></div><div class="chat-log" id="log"></div><div id="parallel-meta" hidden></div><div class="chat-log" id="parallel-log" hidden></div><div class="lean-reply" id="lean-reply" hidden></div><form class="chat-compose" id="chat-compose"${taskBoard ? "" : " hidden"}><div id="assigned-strip" hidden></div><div data-following="" hidden></div><div id="chat-replies" aria-label="Replies this message shows" hidden></div><div id="chat-lines">${CHAT_QUOTES_HTML}<textarea id="chat-text" enterkeyhint="enter" aria-label="Message the planner" rows="3" maxlength="16000" placeholder="Message the planner"></textarea></div>${CHAT_IMAGE_HTML}<div class="compose-bar"><label id="planner-model" class="chip-select"><select id="model" aria-label="Model"><option value="default">Model…</option></select></label><label id="planner-effort" class="chip-select" hidden><select id="effort" aria-label="Thinking effort"></select></label><label id="parallel-model-label" class="chip-select" hidden><select id="parallel-model" aria-label="Chat model"><option value="">Model…</option></select></label><label id="parallel-effort-label" class="chip-select" hidden><select id="parallel-effort" aria-label="Thinking effort"></select></label><output id="chat-status" aria-live="polite"></output>${CHAT_IMAGE_BUTTON}${CHAT_DICTATION_BUTTON}<button id="chat-send" type="submit">Send</button></div>${CHAT_DICTATION_STATUS}</form></section></div>${tree ? '<aside id="personal-pane" class="personal-pane" aria-label="Personal agent"><div class="agent-start" role="status"><strong>Personal agent</strong><span>Opening…</span></div></aside><div id="agent-news" class="agent-news" aria-live="polite" hidden></div><button type="button" id="personal-open" class="personal-open" onclick="this.dataset.pressed=1" aria-label="Personal agent" title="Personal agent" aria-controls="personal-pane" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="agent-chat" d="M12 3.5c-5 0-9 3.4-9 7.7 0 2.4 1.3 4.6 3.300 6V21l3.500-2.200c.7.100 1.400.200 2.200.200 5 0 9-3.500 9-7.800S17 3.500 12 3.500Z"/><path class="agent-close" d="m6 9.500 6 6 6-6"/></svg><b hidden></b></button></div>' : ""}
${DELIVERY_DIALOG}
${access ? "" : WORKSPACE_SETTINGS_DIALOG.replace("<!-- DICTATION -->", chatDictationLanguage(replyLanguage))}
<dialog id="new-chat-dialog" aria-labelledby="new-chat-title"><form>
<h2 id="new-chat-title">${taskBoard ? "New chat" : "New agent"}</h2>
<div class="agent-identity">
<label>${taskBoard ? "Chat name" : "Agent name"}<input name="title" maxlength="160" required autofocus></label>
<label>Model<select name="model"><option value="">Model…</option></select></label>
<label hidden>Thinking effort<select name="effort"></select></label>
</div>
<output class="bad" aria-live="polite"></output><div class="agent-dialog-actions"><button type="button" data-cancel>Cancel</button><button type="submit" name="create">${taskBoard ? "Create chat" : "Create agent"}</button></div></form></dialog>
<div id="pveil" hidden></div><aside class="panel" id="panel" role="dialog" aria-modal="true" aria-label="Details" hidden><button class="close" id="pclose" aria-label="Close">×</button><div id="pbody"></div></aside>
${clientEntry("workspace", { ray, token: decisionToken, view: place || "project", taskBoard, access, framed, branchChats: process.env.ARPEH_BRANCH_CHATS !== "0" })}</body></html>`;
}

/** Owner 23 Dec: where "Connect account" leads: sign in to Claude or ChatGPT, or enter a custom URL and its key. */
export function connectPage(token: string): string {
  return `${HEAD("Connect an AI account")}<body>
<style>${SUBSCRIPTIONS_CSS}
.connect-page { box-sizing:border-box; max-width:640px; margin:8vh auto 0; padding:0 18px 40px; }
.connect-page h1 { margin:0 0 16px; font-size:calc(22px * var(--font-scale)); }
.connect-page output { display:block; margin-top:6px; color:var(--mute); }
.connect-page output.bad { color:var(--hot); }
.subscription-usage { display:block; color:var(--mute); }
</style>
<main class="connect-page"><h1>Connect an AI account</h1>
<div id="board-subscriptions"></div>
<output id="board-subscriptions-status" role="status"></output></main>
${clientEntry("connect", { token })}</body></html>`;
}

/** The board-wide decision inbox at /board/decisions (no project): every workspace's open decisions as list rows,
 * grouped by workspace. The row opens the decision in its workspace; the ⋯ menu dismisses it in place. The rays'
 * own instructions and the decisions CLI send the owner here, so it must never fall back to the workspace list. */
export function decisionInboxPage(
  items: {
    ray: string;
    id: string;
    title: string;
    question: string;
    createdAt: string;
  }[],
  token: string,
): string {
  const when = (at: string) => {
    const d = new Date(at);
    if (isNaN(+d)) return "";
    const now = new Date(),
      hm = d.toTimeString().slice(0, 5),
      day = d.getDate() + " " + d.toLocaleString("en", { month: "short" });
    return d.toDateString() === now.toDateString()
      ? hm
      : d.getFullYear() === now.getFullYear()
        ? day + " " + hm
        : day + " " + d.getFullYear();
  };
  const groups = new Map<string, typeof items>();
  for (const x of items) groups.set(x.ray, [...(groups.get(x.ray) ?? []), x]);
  const body = [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([ray, rows]) =>
        `<section class="dgroup"><h2><a href="/board/p/${encodeURIComponent(ray)}">${esc(ray)}</a></h2>` +
        rows
          .map(
            (x) =>
              `<div class="drow" data-ray="${esc(ray)}" data-id="${esc(x.id)}"><a class="dmain" href="/board/p/${encodeURIComponent(ray)}?decision=${encodeURIComponent(x.id)}"><b>${esc(x.title)}</b><span>${esc(x.question.replace(/\s+/g, " "))}</span></a>` +
              `<time datetime="${esc(x.createdAt)}">${esc(when(x.createdAt))}</time><details class="row-menu"><summary aria-label="Actions for ${esc(x.title)}">⋯</summary><div><button type="button" data-dismiss>Dismiss</button><output></output></div></details></div>`,
          )
          .join("") +
        `</section>`,
    )
    .join("");
  return `${HEAD("Decisions")}<body>
${boardNav("")}
<style>
.dinbox { max-width:900px; margin:0 auto; padding:8px 18px 40px; } .dinbox > h1 { font-size:calc(20px * var(--font-scale)); font-weight:600; margin:18px 0 6px; }
.dgroup h2 { font-size:calc(14px * var(--font-scale)); font-weight:500; margin:22px 0 4px; } .dgroup h2 a { color:var(--mute); text-decoration:none; } .dgroup h2 a:hover { color:var(--text); }
.drow { display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:12px; align-items:center; border-bottom:1px solid var(--rule); }
.dmain { display:block; min-width:0; padding:10px 0; color:var(--text); text-decoration:none; } .dmain:hover b { text-decoration:underline; text-underline-offset:3px; }
.dmain b { display:block; font-weight:500; overflow-wrap:anywhere; } .dmain span { display:block; color:var(--mute); font-size:calc(13px * var(--font-scale)); overflow-wrap:anywhere; }
.drow time { color:var(--dim); font-size:calc(12px * var(--font-scale)); white-space:nowrap; }
</style>
<main class="dinbox"><h1>Decisions</h1>${body || `<p class="mute">Nothing waits for you.</p>`}</main>
</div></div>${clientEntry("decision-inbox", { token })}</body></html>`;
}
