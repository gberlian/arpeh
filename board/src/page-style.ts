import { NARROW } from "./reader-style.ts";
export const PAGE_CSS = `
.project-glance { margin:12px 0; font-size:calc(14px * var(--font-scale)); overflow-wrap:anywhere; }
/* The expanded branch list has its own status and work summary. */
.delivery-project:has(> #project-contents:not([hidden])) > .project-glance { display:none; }
.glance-summary { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr)); gap:10px; border-block:1px solid var(--rule); padding:10px 0; }
.glance-summary b { display:block; }
.project-glance a, .project-glance button { display:block; color:var(--soft); font:inherit; padding:3px 0; border:0; background:none; text-decoration:none; text-align:left; cursor:pointer; margin:0; }
.project-glance a:hover, .project-glance button:hover { text-decoration:underline; color:var(--text); }
.glance-summary :is(a,button) { max-width:100%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.project-glance summary { cursor:pointer; padding:8px 0; font-weight:600; }
.project-glance details details { margin-left:14px; border-top:1px solid var(--rule); }
.project-glance [data-glance-card] { display:flex; flex-wrap:wrap; gap:4px 12px; padding:6px 0 6px 14px; justify-content:space-between; }
.project-glance small { font-size:.9em; color:var(--soft); font-weight:400; }
@media(max-width:520px){.glance-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.project-glance summary small{display:block}}
/* A part with more than fits scrolls in place; at its end the page goes on. */
.overview-part > h3 { display:flex; align-items:baseline; gap:6px; } .overview-part > h3 > .quiet { margin-inline-start:auto; }
.overview-scroll { max-height:min(336px,42dvh); overflow-y:auto; overscroll-behavior:auto; }
[data-overview=working] .overview-scroll { max-height:160px; }
/* Both inventories are in view on entry. The same grid adapts when the reader takes half the page. */
.workspace-records { display:grid; gap:20px; min-width:0; margin-bottom:24px; }
.workspace-records:empty { display:none; }
.workspace-records .overview-part h3 { color:var(--text); font-size:calc(16px * var(--font-scale)); margin-bottom:9px; }
.workspace-records .overview-part h3 small { color:var(--mute); }
.workspace-records .waiting-total { color:var(--busy); font-size:calc(13px * var(--font-scale)); margin-left:8px; }
.workspace-records .waiting-total small { color:inherit; font-weight:600; }
.workspace-records .overview-scroll { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,216px),1fr)); gap:9px; max-height:min(252px,31dvh); }
.workspace-records .record-tile { display:flex; flex-direction:column; gap:6px; min-width:0; height:auto; padding:11px 13px; text-align:left; align-items:stretch; border:1px solid var(--rule); border-radius:9px; background:var(--row); color:var(--text); font:inherit; line-height:1.32; cursor:pointer; overflow-wrap:anywhere; white-space:normal; }
.workspace-records .record-tile:is(:hover,:focus-visible,[aria-current=true]) { border-color:var(--busy); background:color-mix(in srgb,var(--busy) 7%,var(--row)); }
.workspace-records .record-tile:focus-visible { outline:2px solid var(--busy); outline-offset:-2px; }
.record-tile .record-byline { display:flex; align-items:baseline; justify-content:space-between; gap:8px; font-size:calc(12px * var(--font-scale)); color:var(--mute); }
.record-byline > span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.record-byline > time { flex:none; }
.record-tile[data-state=waiting] .record-byline > span { color:var(--busy); font-weight:600; }
.record-tile[data-state=answered] .record-byline > span { color:var(--done); }
.record-tile strong, .workspace-records .record-tile .overview-meta { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; font-size:calc(15px * var(--font-scale)); font-weight:600; }
.workspace-records .record-tile .overview-meta { font-size:calc(13px * var(--font-scale)); color:var(--soft); font-weight:400; -webkit-line-clamp:1; margin-top:auto; }
.workspace-records .record-tile .overview-meta:empty { display:none; }
.overview-scroll:focus-visible { outline:2px solid var(--busy); outline-offset:2px; }
#list-window .overview-scroll { max-height:none; overflow:visible; } #list-window [data-overview=changed] > h3 { display:none; }
.project-changed:empty, .project-working:empty { display:none; }
.change-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 18px; align-items:baseline; padding:11px 0; border-bottom:1px solid var(--rule); }
.change-what { display:grid; gap:5px; min-width:0; } .change-what > small { color:var(--mute); }
.change-commit { color:var(--text); text-decoration:none; overflow-wrap:anywhere; } .change-commit:is(:hover,:focus-visible) { text-decoration:underline; text-underline-offset:3px; }
.change-what details { display:block; } .change-what summary { width:max-content; color:var(--soft); cursor:pointer; } .change-what details .change-commit { display:block; margin-top:5px; }
.change-what .turn-produced { margin:2px 0 0; } .change-what details .turn-produced { margin-top:6px; }
.change-reply { color:var(--mute); text-decoration:underline dotted; text-underline-offset:4px; text-decoration-color:var(--rule); }
.change-reply:is(:hover,:focus-visible) { color:var(--text); text-decoration-color:currentColor; }
.commit-time { color:inherit; font-size:.83em; font-variant-numeric:tabular-nums; white-space:nowrap; }
.change-row > .commit-time { color:var(--mute); }
@media (max-width:600px) { .change-row { grid-template-columns:minmax(0,1fr); } }
.page-facts { display:flex; flex-wrap:wrap; gap:0 18px; }
.page-facts button { height:auto; min-height:32px; padding:4px 0; border:0; background:none; color:var(--soft); font:inherit; cursor:pointer; text-decoration:underline; text-decoration-color:var(--rule); text-underline-offset:5px; }
.page-facts button:is(:hover,:focus-visible) { color:var(--text); text-decoration-color:currentColor; }
.page-facts .bad { color:var(--fail); font-weight:600; }
.overview-part h3:has(> .quiet) { display:flex; align-items:baseline; gap:6px; } .overview-part h3 > .quiet { margin-inline-start:auto; }
.project-row-name { display:flex; flex-wrap:wrap; gap:0 12px; align-items:baseline; min-width:0; } .project-row-name .bad { color:var(--fail); font-weight:600; }
.project-row .overview-meta { -webkit-line-clamp:1; }
#list-veil { position:fixed; inset:0; z-index:27; background:var(--panel-veil); } #list-veil[hidden], #list-window[hidden] { display:none; }
#list-window { --board-control-size:max(16px,calc(16px * var(--font-scale))); position:fixed; z-index:28; inset:5vh 0 auto; margin:0 auto; width:min(920px,calc(100vw - 32px)); height:90vh; display:flex; flex-direction:column; overflow:hidden; color:var(--text); background:var(--row); border:1px solid var(--rule); border-radius:14px; font-size:var(--board-control-size); }
#list-window > header { flex:none; display:flex; align-items:baseline; gap:14px; padding:18px 24px 10px; }
#list-window h2 { margin:0; font-size:calc(20px * var(--font-scale)); font-weight:600; } #list-window > header a { color:var(--soft); }
#list-window .close { margin-inline-start:auto; }
#list-window .project-details { flex:1; min-height:0; padding:4px 24px 32px; }
@media (max-width:900px) { #list-window { inset:0; width:100%; height:100%; border:0; border-radius:0; } #list-window > header { padding:14px 16px 8px; } #list-window .project-details { padding:4px 16px 32px; } }
.page-facts { margin-top:10px; } .page-facts small { color:var(--mute); font-size:.9em; } .page-facts small.bad { color:var(--fail); }
.task-state { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; margin:2px 0 14px; } .task-state small { color:var(--mute); } .task-state .task-result { margin:0; }
body:not(.docked):has(#panel:not([hidden])) :is(#list-window,#list-veil) { visibility:hidden; }
#pdiscuss { float:right; margin:0 14px 0 0; } #pdiscuss[hidden], body.beside #pdiscuss { display:none; }
aside.panel.wide:has(.document-reader:not([hidden])) > #pdiscuss { position:absolute; top:14px; right:56px; z-index:2; margin:0; }
aside.panel h2 { margin-right:130px; }
body.beside #pveil { display:none; }
body.beside aside.panel { left:var(--beside-left) !important; top:var(--beside-top) !important; width:var(--beside-width) !important; height:calc(100dvh - var(--beside-top)) !important; max-height:none !important; transform:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
/* Owner 31 Dec: a document, a decision or the details of a change stand on the right, where a branch has its chat; expanded they fill the page. */
.delivery-layout.panel-beside { padding-right:clamp(340px,var(--dockw,50%),calc(100% - 400px)); }
body:is(.docked,.docked-full) aside.panel { left:var(--dock-left) !important; top:var(--dock-top) !important; width:var(--dock-width) !important; height:calc(100dvh - var(--dock-top)) !important; max-height:none !important; transform:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
body.docked aside.panel { border-left:1px solid var(--rule) !important; }
body:is(.docked,.docked-full) .card-decision .dec-bar { padding-right:76px; }
body:is(.docked,.docked-full) .commit-diff-frame { height:calc(100dvh - var(--dock-top) - 76px); }
/* The round button of the personal agent stands in this corner. */
body:is(.docked,.docked-full) .reader-bar { padding-right:92px; }
.board-shell:has(> .personal-pane.open) .panel-beside .page-facts { padding-right:0; }
#pexpand { float:right; margin:0 10px 0 0; } #pexpand[hidden] { display:none; }
aside.panel.wide:has(.document-reader:not([hidden])) > #pexpand { position:absolute; top:14px; right:136px; z-index:2; margin:0; }
body:is(.docked,.docked-full) aside.panel h2 { margin-right:250px; }
.dock-resize { display:none; }
.panel-beside > .dock-resize { display:block; position:fixed; left:calc(var(--dock-left) - 4px); top:var(--dock-top); bottom:0; width:8px; z-index:31; cursor:col-resize; touch-action:none; }
.dock-resize:is(:hover,.on) { background:var(--rule); }
.dock-resize::after { content:""; position:absolute; top:calc(50% - 20px); left:3px; height:40px; width:3px; border-radius:2px; background:var(--mute); opacity:.6; }
.dock-resize:is(:hover,:focus-visible,.on)::after { background:var(--text); opacity:1; }
.archived-branches summary { cursor:pointer; font-weight:600; }
.archived-branch:not([hidden]) { display:flex; align-items:center; gap:12px; padding-top:8px; flex-wrap:wrap; }
.archived-branch span { flex:1; min-width:100px; overflow-wrap:anywhere; }
.archived-branch small { flex-basis:100%; }
.project-work .task-items:not(:empty) { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr)); gap:9px; }
.project-work .board-task-card > small { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; }
.project-history { min-width:0; margin-bottom:22px; } .project-history .turn-produced a { max-width:100%; box-sizing:border-box; } .project-history .turn-produced a > small:first-child { flex:none; }
/* The brief and history use one reading column and the main pane's scrollbar. */
.delivery-board:has(.project-history) { max-width:960px; padding-bottom:90px; }
.project-history h2 { font-size:1.08em; margin:0; line-height:1.65; }
.project-history .change-row { padding-block:14px; }
.project-history .change-row:first-child { margin-top:8px; border-top:1px solid var(--rule); }
.project-history .change-what { line-height:1.42; }
.project-history [data-overview=changed] { container-type:inline-size; clear:both; }
.delivery-project:has(.project-history) .project-context { margin-bottom:0; }
.project-history .change-what { grid-template-columns:minmax(0,1fr); gap:9px; }
.project-history .change-commit { font-size:1.05em; font-weight:600; }
.project-history .history-commit + .history-commit { margin-top:6px; }
.project-history .turn-produced { display:grid; grid-template-columns:minmax(0,1fr); gap:1px; min-width:0; margin:0; }
.project-history .turn-produced :is(a,.produced-gone) { display:grid; grid-template-columns:7em minmax(0,1fr) auto; gap:2px 10px; border:0; border-radius:4px; padding:3px 0; font-size:.96em; line-height:1.45; align-items:baseline; overflow-wrap:anywhere; }
.project-history .turn-produced :is(a,.produced-gone) > small { white-space:normal; overflow-wrap:anywhere; font-size:.95em; }
.project-history .turn-produced :is(a,.produced-gone) > small:first-child { opacity:1; color:var(--soft); }
.project-history .turn-produced [data-sent-route] { grid-column:2/-1; }
@container (max-width:32rem) {
  .project-history .turn-produced :is(a,.produced-gone) { grid-template-columns:5em minmax(0,1fr); }
  .project-history .turn-produced :is(.req-state,[data-sent-status]) { grid-column:2; }
}
.history-commit { min-width:0; }
.history-files { display:flex; flex-wrap:wrap; gap:5px; margin-top:7px; align-items:baseline; }
.history-files details { min-width:0; max-width:100%; font-size:.85em; }
.history-files details[open] { flex-basis:100%; }
.history-file { display:inline-block; min-width:0; max-width:100%; overflow-wrap:anywhere; padding:3px 7px; border-radius:5px; box-sizing:border-box; font:calc(13px * var(--font-scale))/1.5 ui-monospace,monospace; color:var(--text); background:color-mix(in srgb,var(--soft) 8%,transparent); text-decoration:none; }
.history-file:is(:hover,:focus-visible) { color:var(--text); background:color-mix(in srgb,var(--soft) 16%,transparent); outline:1px solid var(--rule); }
@container (max-width:32rem) { .project-history .change-row { grid-template-columns:minmax(0,1fr); gap:7px; } }
.history-preview { position:fixed; z-index:80; width:min(680px,calc(100vw - 16px)); box-sizing:border-box; overflow:auto; overscroll-behavior:contain; background:var(--row); color:var(--text); border:1px solid var(--rule); border-radius:9px; box-shadow:0 8px 30px #0003; font:calc(12px * var(--font-scale))/1.5 ui-monospace,monospace; }
.history-preview header { padding:9px 12px; font-weight:600; border-bottom:1px solid var(--rule); overflow-wrap:anywhere; }
.history-preview p { margin:9px 12px; }
.history-preview pre { margin:0; padding:0; font:inherit; tab-size:2; white-space:pre-wrap; overflow-wrap:anywhere; }
.history-preview pre span { display:block; padding-inline:12px; }
.history-preview .hunk { color:var(--soft); background:color-mix(in srgb,var(--soft) 10%,transparent); }
.history-preview .added { background:color-mix(in srgb,#25b66e 17%,transparent); }
.history-preview .removed { background:color-mix(in srgb,#ea4545 16%,transparent); }
.project-history [data-more-history] { margin-top:14px; }
.page-tools > summary { list-style:none; cursor:pointer; padding:0 8px; border:1px solid var(--rule); border-radius:5px; color:var(--soft); line-height:20px; }
.page-tools > summary::-webkit-details-marker { display:none; }
.page-tools[open] > summary { color:var(--text); border-color:var(--mute); }
:is(#project-contents,.workspace-contents):not([hidden]) { margin-bottom:22px; }
:is(#project-contents,.workspace-contents) #agent-menu { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:12px; }
:is(#project-contents,.workspace-contents) .page-facts, :is(#project-contents,.workspace-contents) .project-working:not(:empty) { margin:0 0 16px; }
#project-contents .task-inbox { margin-top:16px; }
.workspace-contents > .overview-part { margin-top:24px; }
/* A list stays open beside the document picked from it. */
body.docked #list-window { inset:5vh auto auto calc(var(--dock-page) + 16px); width:calc(var(--dock-left) - var(--dock-page) - 32px); margin:0; }
#list-window .overview-part + .overview-part { margin-top:26px; }
/* Beside the chat the contents open from their button, so the text keeps the width. */
body:is(.beside,.docked) {
${NARROW}}
`;
