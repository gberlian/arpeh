import { NARROW } from "./reader-style.ts";
export const PAGE_CSS = `
/* A part with more than fits scrolls in place; at its end the page goes on. */
.overview-part > h3 { display:flex; align-items:baseline; gap:6px; } .overview-part > h3 > .quiet { margin-inline-start:auto; }
.overview-scroll { max-height:min(336px,42dvh); overflow-y:auto; overscroll-behavior:auto; }
[data-overview=needs] .overview-scroll { max-height:min(230px,34dvh); } [data-overview=working] .overview-scroll { max-height:160px; }
.overview-scroll:focus-visible { outline:2px solid var(--busy); outline-offset:2px; }
#list-window .overview-scroll { max-height:none; overflow:visible; } #list-window [data-overview=changed] > h3 { display:none; }
.project-changed:empty, .project-working:empty { display:none; }
.change-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 18px; align-items:baseline; padding:11px 0; border-bottom:1px solid var(--rule); }
.change-what { display:grid; gap:5px; min-width:0; } .change-what > small { color:var(--mute); }
.change-commit { color:var(--text); text-decoration:none; overflow-wrap:anywhere; } .change-commit:is(:hover,:focus-visible) { text-decoration:underline; text-underline-offset:3px; }
.change-what details { display:block; } .change-what summary { width:max-content; color:var(--soft); cursor:pointer; } .change-what details .change-commit { display:block; margin-top:5px; }
.change-what .turn-produced { margin:2px 0 0; } .change-what details .turn-produced { margin-top:6px; }
.change-reply { color:var(--soft); white-space:nowrap; text-decoration:none; } .change-reply:is(:hover,:focus-visible) > span { text-decoration:underline; text-underline-offset:3px; } .change-reply small { color:var(--mute); }
@media (max-width:900px) { .change-row { grid-template-columns:minmax(0,1fr); } }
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
.ws-board > .page-facts { margin:0 0 20px; } .ws-board > .overview-part, .ws-board > .project-changed { margin-top:28px; }
.task-state { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; margin:2px 0 14px; } .task-state small { color:var(--mute); } .task-state .task-result { margin:0; }
body:not(.docked):has(#panel:not([hidden])) :is(#list-window,#list-veil) { visibility:hidden; }
#pdiscuss { float:right; margin:0 14px 0 0; } #pdiscuss[hidden], body.beside #pdiscuss { display:none; }
aside.panel.wide:has(.document-reader:not([hidden])) > #pdiscuss { position:absolute; top:14px; right:56px; z-index:2; margin:0; }
aside.panel h2 { margin-right:130px; }
body.beside #pveil { display:none; }
body.beside aside.panel { left:var(--beside-left) !important; top:var(--beside-top) !important; width:var(--beside-width) !important; height:calc(100dvh - var(--beside-top)) !important; max-height:none !important; transform:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
/* Owner 31 Dec: a document or the details of a change stand on the right, where a branch has its chat; expanded they fill the page. */
.delivery-layout.panel-beside { padding-right:clamp(340px,var(--dockw,50%),calc(100% - 400px)); }
body:is(.docked,.docked-full) aside.panel { left:var(--dock-left) !important; top:var(--dock-top) !important; width:var(--dock-width) !important; height:calc(100dvh - var(--dock-top)) !important; max-height:none !important; transform:none !important; border:0 !important; border-radius:0 !important; box-shadow:none !important; }
body.docked aside.panel { border-left:1px solid var(--rule) !important; }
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
/* A list stays open beside the document picked from it. */
body.docked #list-window { inset:5vh auto auto calc(var(--dock-page) + 16px); width:calc(var(--dock-left) - var(--dock-page) - 32px); margin:0; }
#list-window .overview-part + .overview-part { margin-top:26px; }
.tree-needs { flex:none; display:flex; align-items:center; justify-content:space-between; gap:8px; height:auto; margin:0 8px 6px; padding:8px 10px; border:1px solid var(--rule); border-radius:7px; background:var(--row); color:var(--text); font:inherit; font-weight:600; text-align:start; cursor:pointer; } .tree-needs small { color:var(--busy); } .tree-personal { flex:none; height:auto; margin:10px 10px 0; padding:8px 10px; border:1px solid var(--rule); border-radius:7px; background:var(--row); color:var(--text); font:inherit; font-weight:600; text-align:start; cursor:pointer; } .tree-personal[aria-pressed=true] { border-color:var(--text); }
/* Beside the chat the contents open from their button, so the text keeps the width. */
body:is(.beside,.docked) {
${NARROW}}
`;
