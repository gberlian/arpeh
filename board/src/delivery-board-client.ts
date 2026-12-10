import { bashTokens } from "./bash-highlight.ts";
export const DELIVERY_BOARD_CSS = `
.delivery-layout .main-pane .rpm { padding:0 !important; }
.delivery-layout, #delivery-dialog { --board-control-size:max(16px,calc(16px * var(--font-scale))); font-size:var(--board-control-size); }
.delivery-layout .project-top, .delivery-layout .delivery-project-nav-row, .delivery-layout .project-detail-tabs { font-size:max(15px,calc(15px * var(--font-scale))); }

.delivery-board { max-width:1240px; margin:0 auto; padding:clamp(14px,2vw,26px) clamp(14px,2vw,26px) 32px; }
.delivery-project { container-type:inline-size; }
.delivery-heading { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.delivery-heading h1 { margin:0; min-width:0; font-size:clamp(21px,2.3vw,27px); line-height:1.2; }
.project-context { display:grid; gap:4px; color:var(--soft); white-space:pre-wrap; overflow-wrap:anywhere; margin:8px 0 16px; max-width:72ch; }
.workspace-intro { padding:9px 18px; min-width:0; }
#workspace-brief { display:grid; gap:4px; color:var(--soft); line-height:1.35; }
.brief-field { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:7px; align-items:baseline; }
.brief-field-label { width:4.2em; font-size:.85em; color:var(--mute); }
.project-context .brief-field-label { width:5em; }
.workspace-rename { padding:4px 10px; }
.workspace-rename :is(.inline-value,.inline-input) { width:100%; }
.inline-brief { min-width:0; white-space:pre-wrap; overflow-wrap:anywhere; }
:is(#workspace-brief,.delivery-project,#pick-menu,.task-detail) .inline-value { color:inherit; font:inherit; text-align:start; white-space:inherit; overflow-wrap:anywhere; width:fit-content; max-width:100%; padding:0; border:0; background:none; display:block; cursor:text; }
:is(#workspace-brief,.delivery-project,#pick-menu,.task-detail) .inline-value:hover { background:var(--row); text-decoration:underline; text-decoration-style:dotted; text-underline-offset:3px; }
:is(#workspace-brief,.delivery-project) .inline-value[data-empty] { color:var(--mute); font-weight:400; }
.inline-input { display:block; width:100%; min-width:0; color:inherit; font:inherit; background:var(--ink); border:1px solid var(--rule); border-radius:4px; padding:4px 6px; }
.inline-brief output { display:block; font-size:14px; }
.inline-brief output:empty { display:none; }
.delivery-nav-actions [data-new-delivery] { width:34px; padding:0; font-size:21px; line-height:1; }
.agent-bar { display:flex; align-items:center; gap:10px; min-width:0; padding:4px 14px 0; }
.agent-bar #parallel-context { margin-inline-start:auto; flex:none; font-size:13px; }
/* Owner 8 Dec: Stop sits at a fixed spot on the right; the running line before it truncates, so the ticking time never moves it. */
.agent-bar #stop-turn { flex:none; margin-inline-start:auto; }
.agent-bar #stop-turn:not([hidden]) ~ #parallel-context { margin-inline-start:0; }
.agent-bar #subscription-quota { margin-inline-start:auto; flex:none; font-size:13px; }
.agent-bar #stop-turn:not([hidden]) + #subscription-quota, .agent-bar #subscription-quota:not([hidden]) + #parallel-context { margin-inline-start:0; }
.agent-bar #subscription-quota.warn { color:var(--busy); }
.delivery-layout .chat.has-project-details .agent-bar { order:99; padding:6px 14px; border-top:1px solid var(--rule); }
.delivery-artifact-caption { padding:8px 12px; border-bottom:1px solid var(--rule); font-size:14px; color:var(--mute); overflow-wrap:anywhere; display:flex; align-items:center; justify-content:space-between; gap:10px; }
.delivery-artifact-caption :is(a,button) { flex:none; }
.delivery-preview [data-document-preview] { cursor:pointer; }
.delivery-artifact-caption > span { flex:1; min-width:0; }
.delivery-artifact-caption > .open-tab { display:inline-grid; place-items:center; width:28px; height:26px; border:1px solid var(--rule); border-radius:5px; color:var(--soft); text-decoration:none; line-height:1; }
.delivery-artifact-caption > button.open-tab { background:transparent; padding:0; font:inherit; font-size:14px; cursor:pointer; }
.delivery-artifact-caption > .open-tab:hover { background:var(--hover); color:var(--text); }
.delivery-artifact-caption > button.open-tab:disabled { opacity:.45; cursor:default; background:transparent; }
.delivery-layout .project-nav-row { display:none; }
.delivery-project-nav-row { display:flex; align-items:center; justify-content:space-between; min-width:0; gap:8px; padding:0 12px; border-bottom:1px solid var(--rule); }
#delivery-tabs { display:flex; gap:6px; flex:1 1 auto; align-items:center; min-width:0; }
.delivery-project-nav, .project-detail-tabs { display:flex; min-width:0; overflow:auto; scrollbar-width:thin; gap:8px; }
:is(.delivery-project-nav,.project-detail-tabs) button { flex:none; padding:9px 6px; border:0; border-bottom:2px solid transparent; border-radius:0; color:var(--mute); white-space:nowrap; }
.delivery-project-nav button { max-width:260px; text-overflow:ellipsis; overflow:hidden; }
:is(.delivery-project-nav,.project-detail-tabs) button[aria-pressed=true] { color:var(--text); border-bottom-color:var(--done); }
:is(.delivery-project-nav,.project-detail-tabs) button:hover { color:var(--text); background:transparent; }
.delivery-project-select { display:none; }
.delivery-nav-actions { display:flex; flex:none; align-items:center; gap:6px; margin-inline-start:auto; }
.delivery-nav-actions button { min-height:32px; white-space:nowrap; }
.project-sidebar-heading { flex:none; min-width:0; }
#sidebar-agent-state { flex:1 1 0; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--mute); font-size:13px; font-variant-numeric:tabular-nums; }
/* Owner 7 Dec: commit messages are plain text everywhere; hovering shows the full hash. */
:is(a[data-project-commit],a[data-verification-commit],a[data-commit]) { text-decoration:none !important; color:inherit; }
:is(a[data-project-commit],a[data-verification-commit],a[data-commit]):hover { color:var(--text); background:var(--row); }
.turn-fold { margin:4px 0 6px; color:var(--mute); font-size:13px; }
#sidebar-agent-state .working { color:var(--busy); } #sidebar-agent-state .stopped { color:var(--hot); }
.project-sidebar-heading strong { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:var(--board-control-size); }
.delivery-layout .chat > header:not(.project-sidebar-heading) { display:none; }
.project-detail-tabs { flex:none; gap:3px; padding:0 6px; border-bottom:1px solid var(--rule); }
.project-detail-tabs small { color:var(--busy); margin-inline-start:4px; }
.project-details { flex:1; overflow:auto; min-height:0; padding:16px; }
.project-details h3 { color:var(--soft); font-size:1em; margin:14px 0 6px; }
.project-details h3:first-child { margin-top:0; }
.project-details p { margin:4px 0 10px; }
.project-details .detail-list { list-style:none; padding:0; margin:0; }
.project-details .detail-row { display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:9px 0; border-bottom:1px solid var(--rule); overflow-wrap:anywhere; }
.project-details .detail-row :is(button,a) { text-align:left; }
.project-details .detail-row button { border:0; text-align:left; padding:0; }
.project-details .detail-row small { color:var(--mute); white-space:nowrap; }
.project-details .detail-row small.up { color:var(--done); }
.project-details .repo-path { display:flex; justify-content:space-between; align-items:center; gap:12px; margin:0 0 12px; }
.project-details .repo-path code { min-width:0; overflow:auto; white-space:nowrap; text-overflow:ellipsis; color:var(--mute); }
.project-details .repo-path button { flex:none; }
.project-details .repo-facts { display:grid; gap:4px; margin:0 0 14px; }
.project-details .repo-fact { display:grid; grid-template-columns:96px minmax(0,1fr); gap:8px; align-items:baseline; }
.project-details .repo-fact span { color:var(--mute); }
.project-details .repo-fact code { min-width:0; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.delivery-layout .chat.has-project-details .agent-menu-trigger { display:none !important; }
.delivery-layout .chat.has-project-details > :is(.agent-tabs,#no-project-agent,#parallel-meta,#parallel-log,#chat-compose) { display:none !important; }
.project-detail-actions { display:flex; justify-content:flex-end; margin-bottom:10px; }
.project-document-row { display:grid; gap:5px; width:100%; text-align:start; border:0; border-bottom:1px solid var(--rule); border-radius:0; padding:10px 6px; white-space:normal; }
.project-document-row strong { overflow-wrap:anywhere; }
.project-document-excerpt { color:var(--mute); line-height:1.5; overflow-wrap:anywhere; white-space:pre-line; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; }
.project-document-excerpt:empty { display:none; }
#app-settings-dialog { width:min(550px,calc(100vw - 28px)); max-height:85dvh; }
#app-settings-dialog > button { display:block; margin-inline-start:auto; border:0; background:transparent; font-size:20px; line-height:1; padding:4px 8px; color:var(--mute); }
.board-service-group + .board-service-group { margin-top:18px; }
.project-lead { display:grid; grid-template-columns:minmax(0,1fr); gap:16px; margin-bottom:22px; }
.project-lead:has(.delivery-preview:not([data-preview-key=""])) .project-context { margin-bottom:0; }
.project-work { display:grid; grid-template-columns:minmax(0,1fr); gap:18px 22px; align-items:start; }
.project-work .task-lanes { display:contents; }
@container (min-width:730px) {
  .project-lead:has(.delivery-preview:not([data-preview-key=""])) { grid-template-columns:minmax(0,1fr) minmax(0,1.15fr); gap:22px; align-items:start; }
  .project-work { grid-template-columns:repeat(3,minmax(0,1fr)); }
}
@container (max-width:729px) { .task-lane.empty { display:none; } }
.summary-reader iframe { display:block; width:100%; height:min(74dvh,900px); border:1px solid var(--rule); border-radius:6px; color-scheme:light; background:white; }
.summary-reader .task-detail-actions { margin:12px 0 0; }
.delivery-preview { min-width:0; border:1px solid var(--rule); border-radius:8px; overflow:hidden; }
.delivery-preview[data-preview-key=""] { display:none; }
.delivery-site { --site-scale:.66; overflow:hidden; height:clamp(210px,37dvh,380px); }
.delivery-site iframe { display:block; width:calc(100% / var(--site-scale)); height:calc(100% / var(--site-scale)); transform:scale(var(--site-scale)); transform-origin:top left; color-scheme:light; background:white; border:0; }
.delivery-preview .preview-document { max-height:clamp(195px,35dvh,380px); overflow:auto; padding:clamp(13px,2vw,22px); overflow-wrap:anywhere; font-size:calc(16px * var(--font-scale)); line-height:1.6; }
.delivery-preview .preview-document h1 { font-size:calc(28px * var(--font-scale)); }
.delivery-preview .preview-document h2 { font-size:calc(20px * var(--font-scale)); margin-top:24px; }
.delivery-preview .preview-document > :first-child { margin-top:0; }
.delivery-preview .preview-document > :last-child { margin-bottom:0; }
.delivery-preview > img { display:block; max-width:100%; max-height:380px; margin:0 auto; object-fit:contain; }
.delivery-preview > p { margin:0 0 12px; color:var(--mute); }
.project-work .task-inbox { margin:0; min-width:0; }
.task-inbox, .task-lane { border-top:1px solid var(--rule); padding-top:10px; min-width:0; }
.task-heading { display:flex; justify-content:space-between; gap:8px; align-items:center; margin:0 0 8px; }
.task-heading h3 { margin:0; font-size:15px; font-weight:600; }
.task-count { font-variant-numeric:tabular-nums; font-size:12px; color:var(--mute); }
.task-heading [data-write-missing] { margin-left:auto; }
.task-lane.failing h3 { color:var(--fail); }
.task-lane.passing h3 { color:var(--pass); }
.task-lane.turn-failures { grid-column:1 / -1; }
.task-items { display:flex; flex-direction:column; gap:7px; }
.task-items:empty { display:none; }
.task-inbox .task-items { margin-top:9px; }
.board-task-card { display:block; width:100%; padding:9px 11px; color:var(--text); background:var(--card); border:1px solid var(--rule); border-radius:7px; text-align:left; text-decoration:none; font:inherit; line-height:1.4; overflow-wrap:anywhere; cursor:pointer; }
.board-task-card:hover, .board-task-card:focus-visible { border-color:var(--mute); background:var(--hover); }
.board-task-card small { display:block; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:var(--mute); margin-top:4px; }
.board-task-card small.bad { color:color-mix(in srgb, var(--fail) 75%, var(--mute)); }
.board-task-card > .card-menu { float:right; margin:-3px -5px 0 6px; }
.board-task-card > .card-menu summary { border-color:transparent; }
.board-task-card:hover > .card-menu summary, .board-task-card > .card-menu[open] summary { border-color:var(--rule); }
.task-card-title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden; white-space:pre-wrap; }
.task-empty { color:var(--mute); margin:0; }
/* Owner 8 Dec: one compact line that grows as the owner types; Enter adds, Shift+Enter starts a new line. */
.task-add { display:block; }
.task-add textarea { display:block; box-sizing:border-box; width:100%; min-width:0; height:34px; max-height:160px; resize:none; overflow-y:hidden; border:1px solid var(--rule); background:var(--ink); color:var(--text); border-radius:7px; padding:6px 10px; font:inherit; line-height:20px; }
.task-add textarea:focus { outline:1px solid var(--done); outline-offset:0; }
.task-add textarea:read-only { opacity:.6; }
.task-add-error { margin:.35rem 0 0; }
.task-detail h2 { line-height:1.25; white-space:pre-wrap; overflow-wrap:anywhere; }
.task-detail .task-detail-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin:12px 0 18px; }
aside.panel .pcard.task-detail h2 .inline-value { font:inherit; color:inherit; height:auto; padding:0; border:0 !important; border-radius:0; background:none !important; min-height:0; text-align:start; }
.pcard.task-detail h2 .inline-input { font:inherit; }
.task-details { margin:4px 0 0; color:var(--soft); white-space:pre-wrap; overflow-wrap:anywhere; }
.task-needs-detail { margin:12px 0 0; }
.task-needs-detail p { margin:0 0 8px; }
.task-needs-detail textarea { display:block; width:100%; box-sizing:border-box; font:inherit; color:inherit; background:var(--ink); border:1px solid var(--rule); border-radius:6px; padding:6px 8px; }
.task-needs-detail .task-detail-actions { margin:8px 0 0; }
.check-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:16px; align-items:start; margin-top:8px; }
.check-grid.editing { grid-template-columns:minmax(0,1fr); }
.check-grid .task-heading { margin:16px 0 6px; min-height:30px; }
.check-grid .check-run { margin:16px 0 6px; min-height:30px; align-items:center; }
.check-grid :is(.task-heading h3,.check-run h3) { margin:0; }
.check-grid pre.check-log { max-height:min(56dvh,440px); }
@media (max-width:760px) { .check-grid { grid-template-columns:minmax(0,1fr); gap:0; } }
.check-runs { display:grid; border-top:1px solid var(--rule); }
.check-run-row { display:grid; grid-template-columns:minmax(0,7em) minmax(0,1fr) auto; gap:12px; align-items:baseline; text-align:left; font:inherit; color:var(--text); background:none; border:0; border-bottom:1px solid var(--rule); border-radius:0; padding:7px 4px; cursor:pointer; }
.check-run-row:hover, .check-run-row[aria-pressed=true] { background:var(--row); }
.check-run-row .pass { color:var(--pass); } .check-run-row .fail { color:var(--hot); }
.check-run-row time { color:var(--mute); font-size:.9em; font-variant-numeric:tabular-nums; }
.task-edit { display:grid; gap:8px; margin-top:14px; }
.task-edit textarea { width:100%; resize:vertical; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:6px; padding:8px; font:inherit; }
.task-edit .task-detail-actions { margin:0; }
.task-edit textarea.check-editor { font:13px/1.45 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace; white-space:pre; overflow:auto; }
.check-editor-wrap { position:relative; }
/* The kit styles every textarea with !important; the editor keeps the check view's look so its highlighted copy lines up. */
.check-editor-wrap textarea.check-editor { position:relative; display:block; background:transparent !important; color:transparent !important; caret-color:var(--text);
  font:13px/1.45 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace !important; padding:8px 12px !important; border:1px solid var(--rule) !important; border-radius:6px !important; }
.check-editor-wrap textarea.check-editor::selection { color:transparent; background:var(--row); }
.check-editor-hl { position:absolute; inset:0; margin:0; padding:8px 12px; border:1px solid transparent; border-radius:6px; background:var(--ink); color:var(--text);
  font:13px/1.45 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace; white-space:pre; overflow:hidden; pointer-events:none; }
:is(pre.check-log.hl,.check-editor-hl) :is(.hljs-keyword,.hljs-built_in) { color:var(--syntax-keyword); }
:is(pre.check-log.hl,.check-editor-hl) .hljs-string { color:var(--syntax-string); }
:is(pre.check-log.hl,.check-editor-hl) .hljs-number { color:var(--syntax-number); }
:is(pre.check-log.hl,.check-editor-hl) .hljs-variable { color:var(--syntax-type); }
:is(pre.check-log.hl,.check-editor-hl) .hljs-attr { color:var(--syntax-title); }
:is(pre.check-log.hl,.check-editor-hl) :is(.hljs-operator,.hljs-comment) { color:var(--mute); }
:is(pre.check-log.hl,.check-editor-hl) .hljs-comment { font-style:italic; }
.task-heading .task-detail-actions { margin:0; display:flex; gap:6px; }
.task-detail-actions a { text-underline-offset:3px; }
.task-detail h3 { margin:16px 0 6px; font-size:15px; }
.task-detail pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:260px; overflow:auto; padding:10px; }
.check-run { display:flex; align-items:baseline; justify-content:space-between; gap:10px; }
.check-run-meta { color:var(--mute); font-size:.85em; font-variant-numeric:tabular-nums; white-space:nowrap; }
.check-run-meta .fail { color:var(--hot); }
pre.check-log { font-family:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace; font-size:13px; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; tab-size:4;
  max-height:min(50dvh,360px); overflow:auto; overscroll-behavior:contain; margin:6px 0 12px; padding:10px 12px; border:1px solid var(--rule); border-radius:6px; background:var(--ink); }
.task-detail .delivery-error:not(:empty) { display:block; }
.task-detail .task-error-line { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:color-mix(in srgb, var(--fail) 75%, var(--mute)); }
.task-result { display:flex; gap:8px 12px; flex-wrap:wrap; align-items:baseline; margin:10px 0 0; color:var(--mute); }
.task-result .passing { color:var(--pass); }
.task-result .failing { color:var(--fail); }
.task-result strong { color:var(--text); }

.delivery-actions { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
.delivery-actions button { min-height:32px; padding:5px 10px; }
.delivery-actions button:hover { border-color:var(--mute); }
#delivery-dialog button[type=submit] { background:var(--done); color:var(--ink); border-color:transparent; font-weight:600; }
.delivery-artifacts { list-style:none; padding:0; margin:0; }
.delivery-artifacts li { border-bottom:1px solid var(--rule); }
.delivery-artifacts :is(a,button) { display:block; width:100%; padding:9px 4px; color:var(--text); overflow-wrap:anywhere; text-align:left; background:none; border:0; text-decoration:none; cursor:pointer; }
.delivery-artifacts :is(a,button):hover, .delivery-artifacts :is(a,button):focus-visible { background:var(--hover); }
.project-records p, .delivery-empty, .delivery-agent-empty { color:var(--mute); }
.project-records p { margin:0; }
.skill-rows { display:flex; flex-direction:column; }
.skill-row { padding:8px 0; }
.skill-row .t { background:none; border:0; padding:0; color:var(--text); font:inherit; text-align:start; cursor:pointer; }
.skill-row .t:hover { text-decoration:underline; text-underline-offset:3px; }
/* Owner 10 Dec: hovering a skill underlines its name only, not the description under it. */
.skill-row .t small { display:inline-block; width:100%; vertical-align:top; }
.project-records .decision-entry { display:flex; gap:8px; align-items:center; border-bottom:1px solid var(--rule); }
.project-records .decision-entry > .quiet { flex:none; }
.project-records .decision-row { display:flex; flex:1; min-width:0; justify-content:space-between; align-items:baseline; gap:12px; padding:10px 4px; text-align:left; cursor:pointer; border:0; font:inherit; background:transparent; color:var(--text); }
.project-records .decision-row:hover { background:var(--hover); }
.project-records .decision-choice[data-pending] { color:var(--busy); }
.delivery-empty { margin:18px 0 0; }
.delivery-error { color:var(--hot); }
.delivery-error:empty, #delivery-dialog output:empty { display:none; }
.delivery-agent-empty { padding:10px 14px; }
dialog#delivery-dialog { width:min(480px, calc(100vw - 32px)); padding:0; }
#delivery-dialog form { display:grid; gap:14px; padding:20px; }
#delivery-dialog h2 { margin:0; }
#delivery-dialog label { display:grid; gap:6px; }
#delivery-dialog small { color:var(--mute); }
#delivery-dialog :is(input,textarea) { border:1px solid var(--rule); border-radius:6px; background:var(--ink); color:var(--text); font:inherit; padding:8px; }
#delivery-dialog textarea { resize:vertical; min-height:90px; }
#delivery-dialog .delivery-actions { justify-content:flex-end; }
.repo-folder-field { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.repo-folder-field > div { display:grid; gap:4px; min-width:0; color:var(--mute); }
.repo-folder-field code { color:var(--text); overflow-wrap:anywhere; }
.repo-folder-field > button { flex:none; min-height:34px; }
#repo-folder-dialog { width:min(530px,calc(100vw - 24px)); padding:16px; }
#repo-folder-dialog h2 { margin:0 0 14px; font-size:1.2em; }
.repo-folder-location { display:flex; gap:6px; }
.repo-folder-location input { min-width:0; }
.repo-folder-location button { flex:none; min-height:36px; }
.repo-folder-list { list-style:none; margin:10px 0; padding:0; height:min(32dvh,280px); overflow:auto; border:1px solid var(--rule); border-radius:6px; }
.repo-folder-list button { display:flex; justify-content:space-between; align-items:center; gap:8px; width:100%; min-height:39px; padding:6px 10px; border:0; border-bottom:1px solid var(--rule); border-radius:0; text-align:left; overflow-wrap:anywhere; }
.repo-folder-list li:last-child button { border-bottom:0; }
.repo-folder-list p { margin:10px; color:var(--mute); }
.repo-folder-message { display:block; min-height:1.35em; margin-bottom:8px; color:var(--mute); }
.repo-folder-message.bad { color:var(--hot); }
#repo-folder-dialog .delivery-actions { justify-content:flex-end; }
#repo-folder-dialog [data-use-folder] { background:var(--done); color:var(--ink); border-color:transparent; font-weight:600; }
.delivery-artifact-note { max-height:55vh; overflow:auto; overflow-wrap:anywhere; }
.delivery-artifact-image { display:block; max-width:100%; max-height:65vh; object-fit:contain; margin:12px 0; }
.mobile-panes { display:none; }
.agent-tabs { display:flex; flex:none; gap:5px; overflow:auto; padding:8px 12px; border-bottom:1px solid var(--rule); }
.agent-tabs button { flex:none; max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border:1px solid transparent; border-radius:6px; background:none; color:var(--soft); font:inherit; padding:5px 9px; cursor:pointer; }
.agent-tabs button:hover { background:var(--hover); color:var(--text); }
.agent-tabs button[aria-pressed=true] { border-color:var(--rule); background:var(--card); color:var(--text); font-weight:600; }
.agent-tab-indicator { color:var(--done); margin-right:5px; }
.agent-event { border:1px solid var(--rule); border-radius:6px; background:var(--ink); padding:8px 10px; color:var(--soft); }
.agent-event small { display:block; color:var(--mute); }
.agent-event button { display:block; padding:2px 0; border:0; background:none; color:var(--text); font:inherit; text-align:left; text-decoration:underline; text-underline-offset:3px; cursor:pointer; }
.agent-event p { margin:4px 0 0; overflow-wrap:anywhere; }
.agent-turn-activity { display:flex; align-items:center; gap:10px; color:var(--mute); margin:4px 0 7px; }
.agent-turn-activity button { border:0; background:transparent; color:var(--soft); font:inherit; padding:2px 0; cursor:pointer; }
.agent-turn-activity button:hover { color:var(--text); text-decoration:underline; background:transparent; }
.agent-turn-activity time { font-size:.88em; }
.agent-turn-activity button time { color:var(--mute); }
details.earlier { border-bottom:1px solid var(--rule); margin:0 0 12px; padding-bottom:6px; }
details.earlier > summary { cursor:pointer; color:var(--mute); padding:6px 0; list-style:none; }
details.earlier > summary::-webkit-details-marker { display:none; }
details.earlier > summary::before { content:"▸ "; color:var(--dim); } details.earlier[open] > summary::before { content:"▾ "; }
details.earlier > summary:hover { color:var(--text); }
.delivery-layout .chat-log .msg a { color:var(--done); text-underline-offset:3px; }

.delivery-layout .chat > header { min-height:44px; }
.delivery-layout .chat > header .agent-menu-trigger { margin-left:auto; }
.delivery-layout #parallel-log .msg { font-size:max(16px,calc(16px * var(--font-scale))); line-height:1.5; }
.delivery-layout .chat-compose textarea { font-size:max(16px,calc(16px * var(--font-scale))); }
.delivery-layout .chat-title { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.delivery-layout #parallel-meta:empty { display:none; }

.delivery-layout #new-chat { margin-left:auto; border:1px solid var(--rule); border-radius:6px; padding:5px 9px; background:var(--card); color:var(--text); }
.delivery-layout .chat header .chat-usage { margin-left:0; }
.agent-identity { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:4px 12px; }
.agent-identity > :last-child { grid-column:1 / -1; }
.agent-identity label > span small { font-size:inherit; }
#new-chat-dialog .agent-identity input { min-height:38px; }
#new-chat-dialog textarea { resize:vertical; }
.agent-dialog-actions { display:flex; justify-content:flex-end; gap:8px; align-items:center; }
.agent-dialog-actions button[type=submit] { background:var(--done); color:var(--ink); border:0; border-radius:5px; padding:6px 10px; font-weight:600; }
@media (max-width:900px) {
  .delivery-layout.proj { display:flex; flex-direction:column; height:100dvh !important; }
  .delivery-layout .left-pane { flex:1; min-height:0; }

  /* Phone (owner 7 Dec): Project and Chat side by side at the top, the same tabs as the project's own; the chat is
     always one tap away. */
  .delivery-layout .mobile-panes { display:flex; gap:2px; margin-inline-start:auto; flex:none; }
  .mobile-panes button { min-height:36px; padding:6px 8px; border:0; border-bottom:2px solid transparent; border-radius:0; color:var(--mute); }
  .mobile-panes button[aria-pressed=true] { color:var(--text); border-bottom-color:var(--done); }
  .mobile-panes button:hover { color:var(--text); background:transparent; }
  .delivery-layout > .chat { display:none; }
  .delivery-layout.agents-view > .chat { display:flex; flex:1; height:auto; border-top:0; }
  .delivery-layout.agents-view .left-pane { flex:none; }
  .delivery-layout.agents-view :is(.main-pane,.project-nav-row,.workspace-intro) { display:none; }
}
@media(max-width:660px) {
  /* Phone: the brief is two lines of the vision until tapped; the board starts right under it (6 Dec). */
  .workspace-intro { padding:6px 14px; }
  :is(.workspace-intro,.project-context):not(.open) .brief-field + .brief-field { display:none; }
  :is(.workspace-intro,.project-context):not(.open) .brief-field-label { display:none; }
  :is(.workspace-intro,.project-context):not(.open) .brief-field { grid-template-columns:minmax(0,1fr); }
  :is(.workspace-intro,.project-context):not(.open) .brief-field > :last-child { display:block; max-height:2.7em; line-height:1.35; overflow:hidden; color:var(--mute); }
  .delivery-project-nav-row { padding-block:5px; }
  .delivery-project-nav { display:none; }
  .delivery-project-select { display:block; min-width:0; flex:1; min-height:36px; padding:4px; color:var(--text); border:1px solid var(--rule); border-radius:6px; background:var(--ink); font:inherit; text-overflow:ellipsis; }
  .delivery-nav-actions button { min-height:36px; padding-inline:6px; }
  .project-detail-tabs { gap:2px; }
  .project-detail-tabs button { min-height:42px; }
  .task-add textarea { min-height:40px; }
  .delivery-site, .delivery-preview .preview-document { max-height:210px; }
}

`;

export const DELIVERY_DIALOG = `<dialog id="delivery-dialog" aria-labelledby="delivery-title"><form>
<h2 id="delivery-title">New project</h2>
<label>Project name<input name="title" maxlength="160" required autofocus></label>
<label>Objective<textarea name="expectations" rows="2" maxlength="8000" required placeholder="What should this project deliver?"></textarea></label>
<label>Purpose <small>Optional</small><textarea name="purpose" rows="2" maxlength="4000" placeholder="Why does this project matter?"></textarea></label>
<label>Repository<select name="repoKind"><option value="new" selected>New repository</option><option value="folder">Existing folder</option><option value="github">GitHub repository</option></select></label>
<div class="repo-folder-field" data-repo-field="folder" hidden>
<div><span>Folder</span><code id="chosen-repo-folder" data-no-translate hidden></code></div>
<input type="hidden" name="repoPath"><button type="button" id="choose-repo-folder" aria-haspopup="dialog">Choose folder…</button></div>
<label data-repo-field="github" hidden>GitHub<input name="repoUrl" placeholder="owner/name"></label>
<output class="delivery-error" aria-live="polite"></output>
<div class="delivery-actions"><button type="button" data-cancel>Cancel</button><button type="submit">Create project</button></div>
</form></dialog>
<dialog id="repo-folder-dialog" aria-labelledby="repo-folder-title">
<h2 id="repo-folder-title" tabindex="-1" autofocus>Choose a folder on the board host</h2>
<form class="repo-folder-location"><button type="button" data-folder-up disabled aria-label="Parent folder" title="Parent folder">↑</button><input name="folderLocation" aria-label="Folder path" spellcheck="false" autocomplete="off" data-no-translate><button type="submit">Go</button></form>
<ul class="repo-folder-list" aria-label="Folders" tabindex="-1"></ul>
<output class="repo-folder-message" aria-live="polite"></output>
<div class="delivery-actions"><button type="button" data-cancel-folder>Cancel</button><button type="button" data-use-folder disabled>Use this folder</button></div>
</dialog>`;

export const DELIVERY_BOARD_CLIENT = `
const deliveryUrl = "/api/rays/" + encodeURIComponent(RAY) + "/projects";
const deliveryDialog = document.getElementById("delivery-dialog");
const deliveryForm = deliveryDialog.querySelector("form");
const repoFolderDialog = document.getElementById("repo-folder-dialog");
const repoFolderForm = repoFolderDialog.querySelector("form");
const repoFolderPath = repoFolderForm.elements.folderLocation;
const repoFolderList = repoFolderDialog.querySelector("ul");
const repoFolderMessage = repoFolderDialog.querySelector("output");
const repoFolderUp = repoFolderDialog.querySelector("[data-folder-up]");
const repoFolderUse = repoFolderDialog.querySelector("[data-use-folder]");
const chooseRepoFolder = document.getElementById("choose-repo-folder");
const chosenRepoFolder = document.getElementById("chosen-repo-folder");
let repoFolderRequest, repoFolderView;
const deliveryNav = document.getElementById("delivery-nav");
const deliveryTabs = document.getElementById("delivery-tabs");
const workspaceIntro = document.getElementById("workspace-intro");
const workspaceBrief = document.getElementById("workspace-brief");
// Phone: the first tap on the folded brief opens it (instead of starting an edit); a tap outside folds it again.
document.addEventListener("click", event => {
  const box = event.target.closest?.(".workspace-intro, .project-context");
  for (const open of document.querySelectorAll(".workspace-intro.open, .project-context.open")) if (open !== box) open.classList.remove("open");
  if (!box || !matchMedia("(max-width:660px)").matches || box.classList.contains("open")) return;
  event.preventDefault(); event.stopPropagation(); box.classList.add("open");
}, true);
const appSettingsDialog = document.getElementById("app-settings-dialog");
let deliveryData = null, deliveryError = "", deliveryLoading = null, deliveryDraft, deliverySignature = "";
let selectedProject = "";
try { selectedProject = sessionStorage.getItem("board-project-" + RAY) || ""; } catch {}
const taskDrafts = new Map();
const taskErrors = new Map();
function selectBoardProject(id) {
  if (selectedProject !== id) cancelChatDictation();
  if (selectedProject !== id && !activeChat) composerState().text = chatText.value;
  selectedProject = id;
  try { sessionStorage.setItem("board-project-" + RAY, id); } catch {}
  syncProjectChat();
}
function syncRepoFields() {
  const kind = deliveryForm.elements.repoKind.value;
  for (const field of deliveryForm.querySelectorAll("[data-repo-field]")) {
    field.hidden = field.dataset.repoField !== kind;
    const text = field.querySelector("input:not([type=hidden])");
    if (text) text.required = !field.hidden;
  }
  const selected = deliveryForm.elements.repoPath.value;
  chosenRepoFolder.textContent = selected;
  chosenRepoFolder.hidden = !selected;
  chooseRepoFolder.textContent = selected ? "Change folder…" : "Choose folder…";
}
deliveryForm.elements.repoKind.onchange = syncRepoFields;
async function browseRepoFolder(path) {
  repoFolderRequest?.abort();
  const request = new AbortController();
  repoFolderRequest = request;
  repoFolderView = undefined;
  repoFolderUp.disabled = repoFolderUse.disabled = true;
  repoFolderList.replaceChildren();
  repoFolderList.setAttribute("aria-busy", "true");
  repoFolderMessage.classList.remove("bad");
  repoFolderMessage.textContent = "Loading folders…";
  if (path) repoFolderPath.value = path;
  try {
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10000)]);
    const response = await withPageToken("/api/board/repository-folders", JSON.stringify({path}), signal);
    const folder = await response.json();
    if (request.signal.aborted) return;
    if (!response.ok) throw Error(folder.error || "Could not open this folder.");
    repoFolderView = folder;
    repoFolderPath.value = folder.path;
    repoFolderUp.disabled = !folder.parent;
    repoFolderUse.disabled = !!folder.unavailable;
    repoFolderMessage.textContent = folder.unavailable || "";
    const rows = folder.folders.map(item => {
      const row = document.createElement("li"), button = document.createElement("button"), arrow = document.createElement("span");
      button.type = "button";
      button.dataset.repositoryFolder = item.path;
      button.setAttribute("data-no-translate", "");
      button.textContent = item.name;
      arrow.textContent = "›";
      arrow.setAttribute("aria-hidden", "true");
      button.append(arrow);
      row.append(button);
      return row;
    });
    if (!rows.length) {
      const empty = document.createElement("li"), label = document.createElement("p");
      label.textContent = "No subfolders";
      empty.append(label);
      rows.push(empty);
    }
    repoFolderList.replaceChildren(...rows);
    repoFolderList.scrollTop = 0;
  } catch (error) {
    if (request.signal.aborted) return;
    repoFolderMessage.classList.add("bad");
    repoFolderMessage.textContent = error.name === "TimeoutError" ? "This folder took too long to open." : error.message;
  } finally {
    if (!request.signal.aborted) repoFolderList.removeAttribute("aria-busy");
  }
}
chooseRepoFolder.onclick = () => {
  repoFolderPath.value = deliveryForm.elements.repoPath.value;
  repoFolderDialog.showModal();
  void browseRepoFolder(repoFolderPath.value || undefined);
};
repoFolderForm.onsubmit = e => {
  e.preventDefault();
  if (repoFolderPath.value) void browseRepoFolder(repoFolderPath.value);
};
repoFolderPath.oninput = () => { repoFolderUse.disabled = !repoFolderView || !!repoFolderView.unavailable || repoFolderView.path !== repoFolderPath.value; };
repoFolderUp.onclick = () => { if (repoFolderView?.parent) void browseRepoFolder(repoFolderView.parent); };
repoFolderList.onclick = e => {
  const row = e.target.closest("[data-repository-folder]");
  if (row) {
    if (e.detail === 0) repoFolderList.focus();
    void browseRepoFolder(row.dataset.repositoryFolder);
  }
};
repoFolderUse.onclick = () => {
  if (!repoFolderView || repoFolderView.unavailable || repoFolderView.path !== repoFolderPath.value) return;
  deliveryForm.elements.repoPath.value = repoFolderView.path;
  syncRepoFields();
  deliveryForm.querySelector("output").textContent = "";
  repoFolderDialog.close();
};
repoFolderDialog.querySelector("[data-cancel-folder]").onclick = () => repoFolderDialog.close();
repoFolderDialog.onclose = () => repoFolderRequest?.abort();
function showDeliveryForm() {
  deliveryForm.reset();
  deliveryForm.elements.repoPath.value = "";
  syncRepoFields();
  deliveryDraft = crypto.randomUUID();
  deliveryForm.querySelector("output").textContent = "";
  deliveryDialog.showModal();
}
deliveryForm.querySelector("[data-cancel]").onclick = () => deliveryDialog.close();
deliveryDialog.addEventListener("cancel", e => {
  if (deliveryForm.querySelector("[type=submit]").disabled) e.preventDefault();
});
async function projectAction(url, data) {
  const response = await withPageToken(url, JSON.stringify(data), AbortSignal.timeout(45000));
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Could not save the project.");
  return result;
}
deliveryForm.onsubmit = async e => {
  e.preventDefault();
  const form = new FormData(deliveryForm);
  const output = deliveryForm.querySelector("output");
  output.textContent = "";
  const kind = form.get("repoKind") || "new";
  if (kind === "folder" && !form.get("repoPath")) {
    chooseRepoFolder.click();
    return;
  }
  const controls = [...deliveryForm.elements];
  controls.forEach(control => control.disabled = true);
  try {
    const repository = kind === "folder" ? { kind, path:form.get("repoPath") } : kind === "github" ? { kind, url:form.get("repoUrl") } : { kind:"new" };
    const fields = { title:form.get("title"), expectations:form.get("expectations"), purpose:form.get("purpose"), repository };
    const project = await projectAction(deliveryUrl, { id:deliveryDraft, ...fields });
    await loadDeliveryBoard();
    if (!deliveryData?.projects.some(item => item.id === project.id)) await loadDeliveryBoard();
    selectBoardProject(project.id);
    deliveryDialog.close();
    renderDeliveryBoard();
    void loadParallelChats();
    rpm.querySelector(".task-add textarea")?.focus();
  } catch (error) { output.textContent = error.message; }
  finally { controls.forEach(control => control.disabled = false); }
};
function artifactNode(project, artifact) {
  const title = String(artifact.title ?? '');
  if (artifact.kind === 'note' || artifact.kind === 'file' && /[.](png|jpe?g|gif|webp|md|txt|csv)$/i.test(artifact.filename)) {
    return h('li', null, h('button', { type:'button', 'data-open-artifact':artifact.id }, title));
  }
  const href = artifact.kind === 'link' ? artifact.url : deliveryUrl + '/' + project.id + '/artifacts/' + artifact.id;
  return h('li', null, h('a', artifact.kind === 'link' ? { href, target:'_blank', rel:'noopener noreferrer' } : { href, download:'' }, title));
}
function previewOptions(project) {
  const url = deliveryUrl + "/" + project.id;
  const repository = (project.previews || []).map(file => ({
    key:"repo:" + file.name, title:file.name, name:file.name, source:file.source,
    href:url + "/preview/" + file.name.split("/").map(encodeURIComponent).join("/") + "?v=" + file.version,
  }));
  const sources = new Set();
  const artifacts = [...project.artifacts].reverse()
    .filter(item => item.kind === "file" && /\\.(html|md|txt|png|jpe?g|gif|webp)$/i.test(item.filename))
    .map(item => {
      const current = repository.find(file => file.name === item.source);
      const href = current?.href || url + "/artifacts/" + item.id;
      const repeat = sources.has(item.source);
      sources.add(item.source);
      return { key:"file:" + item.id, title:item.title, name:item.source, href, repeat, source:current?.source, repository:!!current };
    });
  // A project's outcome is the thing itself: its named live address (a local one follows the host the board is opened
  // on), else the service the board runs for it.
  const named = project.previewUrl && new URL(project.previewUrl);
  if (named && ["127.0.0.1", "localhost"].includes(named.hostname)) named.hostname = location.hostname;
  const live = named ? [{ key:"live", title:named.host, name:"index.html", href:named.href, named:true }]
    : project.previewPort ? [{ key:"live", title:"Live site", name:"index.html",
      href:"http://" + location.hostname + ":" + project.previewPort + "/", microphone:project.previewMicrophone }] : [];
  const outcome = repository.filter(file => file.key === OUTCOME_KEY).map(file => ({ ...file, title:"Result" }));
  return [...outcome, ...live, ...artifacts, ...repository.filter(file => file.key !== OUTCOME_KEY && !sources.has(file.name))];
}
const OUTCOME_KEY = "repo:.apetown/index.html";
function projectPreview(project) {
  const options = previewOptions(project);
  return options.find(preview => preview.key === OUTCOME_KEY) || options[0];
}
function previewNode(preview, project) {
  if (!preview) return h('section', { class:'delivery-preview', 'data-preview-key':'' });
  const label = String(preview.title ?? ''), href = String(preview.href || '');
  const website = /[.]html$/i.test(preview.name), image = /[.](png|jpe?g|gif|webp)$/i.test(preview.name);
  const microphone = preview.key === 'live' && preview.microphone && new URL(preview.href).origin !== location.origin;
  const summary = preview.key === OUTCOME_KEY;
  // An address the owner named runs as itself (its own origin, its own data requests). The summary page runs no scripts
  // (its own policy), so it is framed as the board's origin: a site that allows only the board as its parent still
  // loads in it, and its file links open in a new tab.
  const sandbox = 'allow-scripts allow-forms' + (microphone ? ' allow-same-origin' : preview.named ? ' allow-same-origin allow-popups' :
    summary ? ' allow-same-origin allow-popups allow-popups-to-escape-sandbox' : '');
  return h('section', { class:'delivery-preview', 'data-preview-key':String(preview.href || preview.key) + (microphone ? ' microphone' : ''), 'data-summary':summary ? '1' : undefined },
    h('div', { class:'delivery-artifact-caption' }, h('span', null, preview.key === 'live' ? label : summary ? 'Result' : String(preview.name)),
      // Owner 7 and 8 Dec: the result page has Refresh, Edit and Open as icon buttons, each named in its tooltip.
      summary && website ? h('button', { type:'button', class:'open-tab', 'data-refresh-preview':'1', 'aria-label':'Refresh the result page', title:'Refresh' }, '↻') : null,
      summary && project && P?.editEnabled ? h('button', { type:'button', class:'open-tab', 'data-edit-summary':project.id, 'aria-label':'Edit the result page', title:'Edit' }, '✎') : null,
      summary ? h('button', { type:'button', class:'open-tab', 'data-open-summary':project?.id || '', 'aria-label':'Open the result page', title:'Open' }, '⤢') : null,
      website || image ? h('a', { class:'open-tab', href, target:'_blank', rel:'noopener noreferrer', 'aria-label':'Open in a new tab', title:'Open in a new tab' }, '↗') : null),
    website ? h('div', { class:'delivery-site' }, h('iframe', { title:label, sandbox, allow:microphone ? 'microphone' : undefined, src:href })) :
      image ? h('img', { alt:label, src:href }) :
      h('div', { class:'preview-document board-document', 'data-document-preview':'1', 'data-document-src':href,
        'data-document-ref':project && preview.key.startsWith('repo:') ? 'repo:' + project.id + '/' + preview.name : undefined, tabindex:'0', 'aria-label':label }, 'Loading preview…'));
}
/** Refresh on the Result panel: reloads only its frame (the board page stays), disabled until the frame has loaded. */
function refreshPreviewFrame(button) {
  const frame = button.closest(".delivery-preview")?.querySelector("iframe");
  if (!frame || button.disabled) return;
  button.disabled = true;
  const done = () => { clearTimeout(limit); button.disabled = false; };
  const limit = setTimeout(done, 15000);
  frame.addEventListener("load", done, { once:true });
  frame.src = frame.src;
}
async function renderProjectMarkdown(element, text, from) {
  try {
    const md = await documentMarkdown();
    // Raw HTML stays off; a line that is only an HTML tag (a README's centred logo) is dropped instead of shown as text.
    markdownInto(element, md.render(text.replace(/^[ \\t]*<\\/?[a-z][^>]*>[ \\t]*$/gim, "")));
    // Embeds show their source's live text; from names the document they are relative to.
    // A repository document's own figures (chapters/img/...) come from its repository's preview.
    const repo = /^repo:([^/]+)\\/(.*)$/.exec(from || "");
    if (repo) for (const img of element.querySelectorAll("img[src]")) {
      const src = img.getAttribute("src");
      if (/^([a-z][\\w+.-]*:|\\/|#)/i.test(src)) continue;
      const parts = repo[2].split("/").slice(0, -1);
      for (const part of src.split("?")[0].split("/")) { if (part === "..") parts.pop(); else if (part && part !== ".") parts.push(part); }
      img.src = deliveryUrl + "/" + encodeURIComponent(repo[1]) + "/preview/" + parts.map(encodeURIComponent).join("/");
    }
    if (from) await finishDocumentMarkdown(element, from, RAY, md);
    else {
      wireDocumentLinks(element);
      for (const embed of element.querySelectorAll("[data-doc-embed]")) embed.textContent = "![[" + embed.dataset.docEmbed + "]]";
    }
  } catch { element.textContent = text; }
}
async function loadPreviewDocument(preview = rpm.querySelector("[data-document-preview]")) {
  if (!preview || !preview.dataset.documentSrc || preview.dataset.loaded) return;
  preview.dataset.loaded = "1";
  try {
    const response = await fetch(preview.dataset.documentSrc);
    if (!response.ok) throw Error("The document preview is unavailable.");
    // A repository document names itself (repo:<project>/<path>): its embeds show live and its links open.
    await renderProjectMarkdown(preview, await response.text(), preview.dataset.documentRef || undefined);
  } catch (error) { preview.textContent = error.message; }
}
function taskNode(task) {
  const writing = task.checking || writingChecks.has(task.id);
  // Owner 8 Dec ("bun test v1.4.3 … after each passing card"): the card shows checkLine's one telling line of its last run
  // (a test count when it passed, the first error when it failed), never the first line of the output.
  const info = writing ? (task.script ? "Running check…" : "Writing check…") :
    task.question || task.error || !task.script || !task.verdict ? taskWord(task) : checkLine(task.verdict.output, task.verdict.exit === 0).replace(/^(PASS|FAIL):\\s*/i, "");
  // Owner 8 Dec: no per-card Write check button, and no words that repeat the lane (an Inbox card has no check). A failing
  // card's line is one muted red line cut with "…"; the whole output is in the card's window.
  const bad = !writing && task.verdict?.exit === 1;
  return h('div', { role:'button', tabindex:'0', class:'board-task-card', 'data-task-id':task.id, 'data-task-project':task.project },
    cardMenuNode({ 'data-task-ref':task.id, 'data-task-project':task.project }, task.text),
    h('span', { class:'task-card-title' }, String(task.text)), info ? h('small', { class:bad ? 'bad' : undefined, 'data-writing':writing ? '1' : undefined }, String(info)) : null);
}
const writingChecks = new Set();
// Every card has one ⋯ menu (owner 7 Dec: "how do i delete it?"). Owner 8 Dec: Delete acts at once, no confirmation, and
// cards have no Archive.
function cardMenuNode(attrs, title) {
  if (!P?.editEnabled) return null;
  return h('details', { class:'row-menu card-menu' }, h('summary', { 'aria-label':'Actions for ' + title.slice(0, 80) }, '⋯'),
    h('div', null, h('button', { type:'button', 'data-card-action':'delete', ...attrs }, 'Delete')));
}
async function cardAction(button) {
  const { taskRef, taskProject } = button.dataset;
  const card = button.closest(".board-task-card");
  // The card leaves its lane at once; it comes back with the error if the delete fails.
  if (card) card.hidden = true;
  try {
    await projectAction(deliveryUrl + "/" + taskProject + "/tasks/" + taskRef, { delete:true });
    const project = deliveryData?.projects.find(item => item.id === taskProject);
    if (project) project.tasks = project.tasks.filter(item => item.id !== taskRef);
    card?.remove();
    renderDeliveryBoard();
    void loadDeliveryBoard();
  } catch (error) {
    if (!card) return;
    card.hidden = false;
    let note = card.querySelector("small");
    if (!note) { note = document.createElement("small"); card.append(note); }
    note.textContent = error.message;
    note.classList.add("bad");
  }
}
function openBoardServices() {
  const session = { allServices:true };
  beginPanel(session);
  panel.classList.add("wide");
  panelRender(h("div", { class:"pcard" }, h("h2", { key:"title" }, "Services"), h("div", { key:"list", "data-all-services":"1" }, "Loading…")));
  showPanel();
  const list = pbody.querySelector("[data-all-services]");
  void fetch("/api/board/shared/services" + (RAY ? "?project=" + encodeURIComponent(RAY) : ""), { cache:"no-store", signal:AbortSignal.timeout(8000) }).then(async response => {
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Services unavailable.");
    if (panelCard !== session) return;
    // Services the board runs, plus others while they run; stopped leftovers are left out, and so is an empty project.
    data.projects = data.projects.map(group => ({ ...group, services:group.services.filter(item => item.managed || item.status !== "stopped") }))
      .filter(group => group.services.length);
    list.replaceChildren(...tradNodes(...(data.projects.length ? data.projects.map(group => h("section", { key:"g:" + group.ray, class:"board-service-group" },
      h("h3", { key:"title" }, String(group.ray)), serviceRowNodes({ projects:[group] }))) : [h("p", { class:"mute" }, "No services.")])));
    list.onclick = e => {
      const row = e.target.closest("[data-svc]");
      if (!row) return;
      const scope = data.projects.find(group => group.ray === row.dataset.ray);
      const service = scope?.services.find(item => item.name === row.dataset.svc);
      if (service) openService(scope.ray, service.name, service);
    };
  }).catch(error => { if (panelCard === session) list.textContent = error.message; });
}
function projectTasksNodes(project) {
  const tasks = project.tasks || [];
  // Lanes come from taskLane (card-lane.ts), the server's own rule: Passing only when the card's check ran and passed.
  const live = tasks.filter(task => !task.archived);
  const laneOf = lane => live.filter(task => taskLane(task) === lane).map(taskNode);
  const inbox = laneOf('inbox'), failing = laneOf('failing'), passing = laneOf('passing');
  const heading = (title, count, extra = null) => h('div', { class:'task-heading' }, h('h3', null, title), extra, h('span', { class:'task-count' }, String(count || '')));
  // One project-level action for every card without a check (owner 8 Dec): the board's check writer for each, a few at
  // a time, never a chat turn. While any is written it reads "Writing checks…" and is disabled; the server's state says
  // so, so it holds across a refresh.
  const missing = live.filter(task => !task.script).length;
  const busy = missingChecksBusy(project);
  const writeAll = P?.editEnabled && (missing || busy) ? h('button', { type:'button', class:'quiet', 'data-write-missing':project.id, disabled:busy ? true : undefined },
    busy ? 'Writing checks…' : 'Write missing checks') : null;
  // Owner 7 Dec: Inbox, Failing and Passing are three columns side by side; an empty lane keeps its heading there (no
  // "None" text) and is left out on a narrow screen, where the lanes stack.
  const lane = (title, list) => h('section', { class:'task-lane ' + title.toLowerCase() + (list.length ? '' : ' empty') }, heading(title, list.length), h('div', { class:'task-items' }, list));
  const error = taskErrors.get(project.id);
  return [h('section', { class:'task-inbox', 'aria-label':'Requirements' }, heading('Inbox', inbox.length, writeAll),
      P?.editEnabled ? h('form', { class:'task-add', 'data-add-task':project.id },
        h('textarea', { rows:'1', name:'text', maxlength:'4000', required:true, 'aria-label':'New requirement', placeholder:'Describe a requirement…', value:taskDrafts.get(project.id)?.text || '' })) : null,
      h('p', { class:'delivery-error task-add-error', role:'alert' }, String(error || '')),
      h('div', { class:'task-items' }, inbox)),
    h('div', { class:'task-lanes' }, lane('Failing', failing), lane('Passing', passing))];
}
/** A check is a bash command (owner 7 Dec): shown and edited with bash highlighting (bash-highlight.ts). */
${bashTokens.toString()}
function bashNodes(text) {
  return bashTokens(text).map(([kind, part]) => {
    if (!kind) return document.createTextNode(part);
    const span = document.createElement('span');
    span.className = 'hljs-' + kind;
    span.textContent = part;
    return span;
  });
}
function highlightBash(pre) {
  if (!pre) return;
  pre.replaceChildren(...bashNodes(pre.textContent));
  pre.classList.add('hl');
}
/** The Edit check box: a textarea over a highlighted copy of its text, kept in step as the owner types and scrolls. */
function bashEditor(textarea) {
  const wrap = document.createElement("div"), shadow = document.createElement("pre");
  wrap.className = "check-editor-wrap";
  shadow.className = "check-editor-hl";
  shadow.setAttribute("aria-hidden", "true");
  textarea.replaceWith(wrap);
  wrap.append(shadow, textarea);
  const paint = () => { shadow.replaceChildren(...bashNodes(textarea.value), document.createTextNode(String.fromCharCode(10))); };
  const follow = () => { shadow.scrollTop = textarea.scrollTop; shadow.scrollLeft = textarea.scrollLeft; };
  textarea.addEventListener("input", () => { paint(); follow(); });
  textarea.addEventListener("scroll", follow);
  paint();
}
// The project whose Write missing checks was just pressed, until the board's list shows its writers.
const missingChecksSent = new Map();
function missingChecksBusy(project) {
  if (!project) return false;
  if ((project.tasks || []).some(task => !task.archived && !task.script && task.checking)) return true;
  const sent = missingChecksSent.get(project.id);
  if (sent && Date.now() - sent < 10000) return true;
  missingChecksSent.delete(project.id);
  return false;
}
// While the check writer works on any card the board reloads every 2 s (the list answers 304 when nothing changed), so
// a card moves from "Writing check…" to Failing or Passing by itself.
setInterval(() => {
  if (TASK_BOARD || document.visibilityState !== "visible") return;
  if (deliveryData?.projects.some(project => missingChecksSent.has(project.id) || (project.tasks || []).some(task => task.checking))) void loadDeliveryBoard();
}, 2000);
async function writeMissingChecks(button) {
  const project = deliveryData?.projects.find(item => item.id === button.dataset.writeMissing);
  if (!project || button.disabled || missingChecksBusy(project)) return;
  button.disabled = true;
  button.textContent = "Writing checks…";
  missingChecksSent.set(project.id, Date.now());
  try {
    await projectAction(deliveryUrl + "/" + project.id + "/tasks", { writeMissing:true });
    await loadDeliveryBoard();
  } catch (error) {
    missingChecksSent.delete(project.id);
    button.disabled = false;
    button.textContent = "Write missing checks";
    const note = rpm.querySelector(".task-add-error");
    if (note) note.textContent = error.message;
  }
}
function renderProjectNav(projects, project) {
  const info = P ? [briefFieldNode("Vision", "vision", P.vision), briefFieldNode("Purpose", "purpose", P.purpose)].filter(Boolean) : [];
  const infoKey = JSON.stringify([!!P, P?.vision, P?.purpose, P?.editEnabled]);
  if (!workspaceBrief.querySelector(".inline-input") && workspaceBrief.rendered !== infoKey) {
    workspaceBrief.replaceChildren(...tradNodes(...info));
    workspaceBrief.rendered = infoKey;
  }
  workspaceIntro.hidden = !info.length;
  if (P?.name) document.getElementById("pick-name").textContent = P.name;
  const navKey = JSON.stringify([projects.map(item => [item.id, item.title]), project?.id, P?.editEnabled]);
  if (deliveryTabs.rendered !== navKey) {
    const scroll = deliveryTabs.querySelector("nav")?.scrollLeft;
    deliveryTabs.replaceChildren(...tradNodes(
      projects.length ? h("nav", { key:"nav", class:"delivery-project-nav", "aria-label":"Projects" }, projects.map(item =>
        h("button", { key:item.id, type:"button", title:item.title, "data-board-project":item.id, "aria-pressed":String(item.id === project?.id) }, String(item.title)))) : null,
      projects.length ? h("select", { key:"select", class:"delivery-project-select", "aria-label":"Project", id:"delivery-project-select" }, projects.map(item =>
        h("option", { key:item.id, value:item.id, "data-picked":item.id === project?.id ? "1" : undefined }, String(item.title)))) : null,
      h("div", { key:"actions", class:"delivery-nav-actions" }, P?.editEnabled ? h("button", { type:"button", "data-new-delivery":"1", "aria-label":"New project", title:"New project" }, "+") : null)));
    const projectSelect = deliveryTabs.querySelector("select");
    if (projectSelect) pickOption(projectSelect);
    deliveryTabs.rendered = navKey;
    if (scroll && projects.length) deliveryTabs.querySelector("nav").scrollLeft = scroll;
  }
  deliveryNav.hidden = !P;
}
function renderDeliveryBoard() {
  const data = deliveryData;
  const projects = data?.projects || [];
  const project = projects.find(item => item.id === selectedProject) || projects[0];
  renderProjectNav(projects, project);
  renderProjectDetails();
  const active = document.activeElement;
  const editing = rpm.contains(active) && active.matches(".task-add textarea");
  const signature = JSON.stringify([data, project?.id, deliveryError, [...taskErrors], P?.editEnabled, P?.results, missingChecksBusy(project)]);
  if (signature === deliverySignature) return;
  deliverySignature = signature;

  const preview = project && projectPreview(project);
  const context = project ? h('div', { class:'project-context' },
    briefFieldNode('Objective', 'expectations', project.expectations.join(String.fromCharCode(10))), briefFieldNode('Purpose', 'purpose', project.purpose)) : null;
  // Owner 7 Dec: the brief and the summary page share the top row, each its own column; the requirement lanes
  // (Inbox, Failing, Passing) fill three columns under it, each list in full.
  const selected = project ? h('article', { class:'delivery-project', id:'delivery-' + project.id },
      h('div', { class:'project-lead' }, h('div', { class:'project-brief' }, h('div', { class:'delivery-heading' }, h('h1', null, inlineBriefNode('Edit project name', 'title', project.title))), context),
        previewNode(preview, project)),
      h('div', { class:'project-work' }, projectTasksNodes(project))) :
    data ? h('p', { class:'delivery-empty' }, 'Create a project to add its first requirement.') : null;
  // The board is drawn aside first; only the parts that changed are swapped in, so an open menu or a box being typed in stays.
  const next = document.createElement('div');
  tradRender(h('section', { class:'delivery-board' }, h('p', { class:'delivery-error', role:'alert' }, String(deliveryError || '')), selected), next);
  if (project && rpm.querySelector('.delivery-project')?.id === 'delivery-' + project.id) {
    const update = selector => {
      const current = rpm.querySelector(selector), fresh = next.querySelector(selector);
      if (current && fresh && !current.querySelector('.inline-input,.row-menu[open]') && !current.isEqualNode(fresh)) current.replaceWith(fresh);
    };
    for (const selector of ['.delivery-heading','.project-context','.delivery-board > .delivery-error','.task-lanes']) update(selector);
    if (editing && P?.editEnabled) {
      for (const selector of ['.task-inbox .task-heading','.task-add-error','.task-inbox .task-items']) update(selector);
    } else update('.task-inbox');
    if (rpm.querySelector('.delivery-preview').dataset.previewKey !== next.querySelector('.delivery-preview').dataset.previewKey) update('.delivery-preview');
  } else rpm.replaceChildren(...next.childNodes);
  growTaskBox(rpm.querySelector(".task-add textarea"));
  void loadPreviewDocument();
}
function loadDeliveryBoard() {
  if (TASK_BOARD) return Promise.resolve();
  deliveryLoading ??= fetchDeliveryBoard().finally(() => { deliveryLoading = null; });
  return deliveryLoading;
}
async function fetchDeliveryBoard() {
  try {
    const response = await pollJson(deliveryUrl);
    if (!response.ok) throw Error("Could not load projects.");
    deliveryData = response.data;
    deliveryError = "";
    if (!deliveryData.projects.some(project => project.id === selectedProject)) selectBoardProject(deliveryData.projects[0]?.id || "");
    else syncProjectChat();
    refreshBoardTaskPanel();
  } catch (error) { deliveryError = error.message; }
  finally { renderDeliveryBoard(); void loadProjectDetail(); if (VIEW === "decisions") renderLibrary(); }
}
rpm.addEventListener("input", e => {
  const form = e.target.closest("form[data-add-task]");
  if (form) { taskDrafts.set(form.dataset.addTask, { text: e.target.value }); growTaskBox(e.target); }
});
/** The requirement box is one line and grows with its text, up to its max height (then it scrolls). */
function growTaskBox(box) {
  if (!box) return;
  box.style.height = "auto";
  const height = box.scrollHeight + 2;
  box.style.height = height + "px";
  box.style.overflowY = height >= 160 ? "auto" : "hidden";
}
rpm.addEventListener("focusout", e => {
  if (e.target.matches(".task-add textarea")) deliverySignature = "";
});
rpm.addEventListener("keydown", e => {
  // Task cards are role=button blocks (they hold their ⋯ menu): Enter and Space open them.
  if (e.target.matches?.(".board-task-card") && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.target.click(); return; }
  if (!e.target.matches(".task-add textarea") || e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  e.target.form.requestSubmit();
});
function changeDeliveryProject(id) {
  selectBoardProject(id);
  if (VIEW !== "project") showView("project", true);
  renderDeliveryBoard();
  rpm.parentElement.scrollTop = 0;
  void loadProjectDetail(true);
}
deliveryNav.onchange = e => {
  if (e.target.id !== "delivery-project-select") return;
  changeDeliveryProject(e.target.value);
  deliveryNav.querySelector("#delivery-project-select")?.focus();
};
deliveryNav.onclick = e => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.hasAttribute("data-new-delivery")) showDeliveryForm();
  else if (button.dataset.boardProject) {
    changeDeliveryProject(button.dataset.boardProject);
    deliveryNav.querySelector("[data-board-project][aria-pressed=true]")?.focus();
  }
};
document.getElementById("open-board-services")?.addEventListener("click", openBoardServices);
pickMenu.addEventListener("click", e => {
  if (!e.target.closest("[data-app-settings]") || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  pickMenu.hidden = true;
  pickBtn.setAttribute("aria-expanded", "false");
  appSettingsDialog.append(settings);
  settings.hidden = false;
  appSettingsDialog.showModal();
  loadSettings();
});
appSettingsDialog.querySelector("[data-close]").onclick = () => appSettingsDialog.close();
appSettingsDialog.onclose = () => {
  settings.hidden = VIEW !== "settings";
  rpm.parentElement.append(settings);
};
function inlineBriefNode(label, field, value, caption = value, editable = P?.editEnabled, attrs = {}) {
  if (!editable) return String(value ?? "");
  return h("span", { class:"inline-brief" }, h("button", { key:"value", type:"button", ...attrs, "data-brief-field":field, "data-value":String(value ?? ""), class:"inline-value", "aria-label":label, "data-empty":value ? undefined : "1" }, String(caption ?? "")),
    h("output", { key:"note", class:"bad", role:"status" }));
}
function briefFieldNode(label, field, value) {
  if (!value && !P?.editEnabled) return null;
  return h("div", { key:"brief:" + field, class:"brief-field" }, h("span", { key:"label", class:"brief-field-label" }, label),
    inlineBriefNode("Edit " + label.toLowerCase(), field, value, value || "Add " + label.toLowerCase()));
}
function briefField(label, field, value) {
  if (!value && !P?.editEnabled) return "";
  return '<div class="brief-field"><span class="brief-field-label">' + label + '</span>' +
    inlineBrief("Edit " + label.toLowerCase(), field, value, value || "Add " + label.toLowerCase()) + '</div>';
}
function inlineBrief(label, field, value, caption = value, editable = P?.editEnabled, attrs = "") {
  if (!editable) return esc(value);
  return '<span class="inline-brief"><button type="button"' + attrs + ' data-brief-field="' + field + '" data-value="' + esc(value) +
    '" class="inline-value" aria-label="' + esc(label) + '"' + (value ? "" : " data-empty") + '>' + esc(caption) +
    '</button><output class="bad" role="status"></output></span>';
}
function editInlineBrief(event) {
  const button = event.target.closest("[data-brief-field]");
  if (!button || TASK_BOARD) return;
  const field = button.dataset.briefField;
  const parent = button.closest(".inline-brief");
  // A task's title in its window edits in place with this same control (owner 7 Dec: no separate Edit task button).
  const taskId = button.dataset.briefTask, taskProject = button.dataset.briefProject, session = panelCard;
  const workspace = !taskId && (workspaceBrief.contains(button) || pickMenu.contains(button));
  const project = workspace ? null : deliveryData?.projects.find(item => item.id === (taskId ? taskProject : selectedProject));
  if (!workspace && !project) return;
  if (taskId && session) session.editing = true;
  const original = button.dataset.value;
  const input = document.createElement(field === "title" && !taskId ? "input" : "textarea");
  input.className = "inline-input";
  input.setAttribute("aria-label", button.getAttribute("aria-label"));
  input.maxLength = taskId ? 4000 : field === "title" ? 160 : field === "expectations" && !project.legacy ? 8000 : 4000;
  if (taskId) input.rows = Math.min(6, Math.max(1, Math.ceil(original.length / 60)));
  else if (field !== "title") input.rows = Math.min(6, Math.max(2, original.split(String.fromCharCode(10)).length));
  input.value = original;
  button.replaceWith(input);
  input.focus();
  input.setSelectionRange(original.length, original.length);
  let cancelled = false;
  input.onkeydown = e => {
    if (e.isComposing) return;
    // Escape cancels the edit only; the window around it stays open.
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancelled = true; input.blur(); }
    if (e.key === "Enter" && (field === "title" || !e.shiftKey)) { e.preventDefault(); input.blur(); }
  };
  if (taskId) {
    input.onblur = async () => {
      const value = input.value.trim(), output = parent.querySelector("output");
      if (cancelled || !value || value === original) {
        input.replaceWith(button);
        if (session) session.editing = false;
        return;
      }
      input.disabled = true;
      output.textContent = "";
      try {
        const next = await projectAction(deliveryUrl + "/" + taskProject + "/tasks/" + taskId, { text:value });
        const tasks = deliveryData?.projects.find(item => item.id === taskProject)?.tasks;
        const index = tasks ? tasks.findIndex(item => item.id === taskId) : -1;
        if (index >= 0) tasks[index] = { ...tasks[index], ...next };
        if (session) session.editing = false;
        if (panelCard === session) inspectBoardTask(index >= 0 ? tasks[index] : next, true);
        deliverySignature = "";
        renderDeliveryBoard();
        void loadDeliveryBoard();
      } catch (error) {
        output.textContent = error.message;
        input.disabled = false;
        input.focus();
      }
    };
    return;
  }
  input.onblur = async () => {
    const value = input.value.trim();
    const output = parent.querySelector("output");
    if (!cancelled && value !== original) {
      input.disabled = true;
      output.textContent = "";
      try {
        if (workspace && field === "title") {
          // The workspace's display name lives in its own settings; the folder name stays (owner 6 Dec).
          await post("/api/rays/" + encodeURIComponent(RAY) + "/settings", { displayName:value });
          P.name = value || RAY;
          void tabs();
        } else if (workspace) {
          await post(API + "/edit", { op:"workspace-brief", [field]:value });
          P[field === "title" ? "name" : field] = value;
          if (field === "title") void tabs();
        } else if (project.legacy) {
          await post(API + "/edit", { op:"project-brief", id:project.id, [field]:value });
          const current = deliveryData?.projects.find(item => item.id === project.id);
          if (current) current[field] = field === "expectations" ? [value].filter(Boolean) : value;
        } else {
          const saved = await projectAction(deliveryUrl + "/" + project.id + "/edit", { [field]:value });
          const current = deliveryData?.projects.find(item => item.id === project.id);
          if (current) Object.assign(current, saved);
        }
      } catch (error) {
        output.textContent = error.message;
        input.disabled = false;
        input.focus();
        return;
      }
    }
    input.replaceWith(button);
    deliverySignature = "";
    renderDeliveryBoard();
  };
}
workspaceBrief.addEventListener("click", editInlineBrief);
pickMenu.addEventListener("click", editInlineBrief);
rpm.addEventListener("click", editInlineBrief);
pbody.addEventListener("click", editInlineBrief);
rpm.addEventListener("submit", async e => {
  const form = e.target.closest("form[data-add-task]");
  if (!form || TASK_BOARD) return;
  e.preventDefault();
  const text = form.elements.text.value.trim(), project = form.dataset.addTask;
  if (!text || form.dataset.saving) return;
  form.dataset.saving = "1";
  const id = taskDrafts.get(project)?.id || crypto.randomUUID();
  taskDrafts.set(project, { id, text });
  form.elements.text.readOnly = true;
  try {
    const task = await projectAction(deliveryUrl + "/" + project + "/tasks", { id, text });
    const row = deliveryData?.projects.find(p => p.id === project);
    if (row && !row.tasks.some(t => t.id === task.id)) row.tasks.push(task);
    if (taskDrafts.get(project)?.id === id) {
      form.elements.text.value = "";
      taskDrafts.delete(project);
    }
    taskErrors.delete(project);
  } catch (error) { taskErrors.set(project, error.message); }
  finally {
    delete form.dataset.saving;
    const refocus = form.elements.text === document.activeElement && !taskDrafts.get(project)?.text;
    if (taskErrors.has(project) || refocus) form.elements.text.blur();
    form.elements.text.readOnly = false;
    renderDeliveryBoard();
    if (refocus) rpm.querySelector(".task-add textarea")?.focus();
  }
});
function refreshBoardTaskPanel() {
  if (!panelCard?.boardTask || panelCard.checking || panelCard.editing) return;
  const task = deliveryData?.projects.find(project => project.id === panelCard.project)?.tasks.find(item => item.id === panelCard.boardTask);
  if (task && JSON.stringify(task) !== panelCard.signature) inspectBoardTask(task, true);
}
// A check's output as printed: ANSI colour codes stripped, line breaks kept, exit code and duration on top, scrolling
// on its own when long (owner 7 Dec).
const ESC = String.fromCharCode(27), CR = String.fromCharCode(13), LF = String.fromCharCode(10);
const BEL = String.fromCharCode(7);
const ANSI_CODES = new RegExp(ESC + "[[][0-?]*[ -/]*[@-~]|" + ESC + "\\\\][^" + BEL + ESC + "]*(?:" + BEL + "|" + ESC + "\\\\\\\\)?|" + ESC + "[@-Z^_]", "g");
function plainCheckOutput(text) {
  // Findings an older check joined with " | " on one line read one per line.
  return String(text || "").replace(ANSI_CODES, "").split(CR + LF).join(LF).split(CR).join(LF).trimEnd()
    .split(LF).map(line => line.split(" | ").join(LF + "  ")).join(LF);
}
function checkDuration(ms) {
  if (!Number.isFinite(ms)) return "";
  return ms < 1000 ? Math.round(ms) + " ms" : ms < 60000 ? (ms / 1000).toFixed(1) + " s" : Math.floor(ms / 60000) + " min " + Math.round(ms % 60000 / 1000) + " s";
}
// How long ago a check ran (owner 8 Dec: the run's own age is the only time the card window shows).
function runAge(at) {
  const t = Date.parse(at || "");
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 45 ? "just now" : s < 3600 ? Math.max(1, Math.round(s / 60)) + " min ago" : s < 86400 ? Math.round(s / 3600) + " h ago" : plainTime(at);
}
function checkOutputNodes(output, exit, ms, heading = "Check output", key = "task-output", at = "") {
  const meta = [Number.isInteger(exit) ? h("span", { class:exit === 0 ? undefined : "fail" }, "Exit " + exit) : null, String(checkDuration(ms) || ""), String(runAge(at) || "")].filter(Boolean);
  const text = plainCheckOutput(output);
  return [h("div", { key:"run", class:"check-run" }, h("h3", { key:"h" }, String(heading)), meta.length ? h("span", { key:"meta", class:"check-run-meta" }, meta.flatMap((part, i) => i ? [" · ", part] : [part])) : null),
    h("pre", { key:"log", class:"check-log", tabindex:"0", "data-scroll-key":key, "aria-label":String(heading) }, String(text || "No output"))];
}
function taskRuns(task) {
  if (task.runs?.length) return task.runs;
  // Tasks checked before runs were kept: their recorded failures and the latest verdict.
  const runs = (task.failures || []).map(failure => ({ at:failure.at, exit:1, output:failure.output }));
  const verdict = task.verdict;
  if (verdict && !runs.some(run => run.at === verdict.at)) runs.push({ at:verdict.at, exit:verdict.exit, ms:verdict.ms, output:verdict.output });
  return runs.sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
/** One line of a card's error (owner 8 Dec): older cards kept a whole run's output as their error; its last line says why. */
const errorLine = text => String(text || "").trim().split(String.fromCharCode(10)).at(-1).trim();
const runWord = exit => exit === 0 ? "Passed" : exit === 1 ? "Failed" : "Could not run";
function runRowNodes(runs, selected) {
  return runs.map((run, index) => ({ run, index })).reverse().map(({ run, index }) =>
    h("button", { key:"run:" + index, type:"button", class:"check-run-row", "data-run-index":String(index), "aria-pressed":String(index === selected) },
      h("span", { key:"word", class:run.exit === 0 ? "pass" : "fail" }, runWord(run.exit)), h("span", { key:"ms", class:"mute" }, String(checkDuration(run.ms) || "")),
      h("time", { key:"at", datetime:String(run.at || "") }, String(plainTime(run.at)))));
}
function inspectBoardTask(task, reopen = false) {
  if (!reopen) beginPanel({ boardTask: task.id, project: task.project });
  panel.classList.toggle("wide", true);
  const session = panelCard;
  session.signature = JSON.stringify(task);
  const verdict = task.verdict;
  const project = deliveryData?.projects.find(item => item.id === task.project);
  const runs = taskRuns(task);
  if (!Number.isInteger(session.run) || session.run >= runs.length || session.runCount !== runs.length) session.run = runs.length - 1;
  session.runCount = runs.length;
  const status = verdict ? (verdict.exit === 0 ? "Passing" : "Failing") : task.checking ? "Writing check" : task.question ? "Needs detail to write a check" : task.error ? (task.script ? "Check could not run" : "Check could not be written") : taskWord(task) || "Inbox";
  // Owner 8 Dec ("Workspace checkout / Ran at 636184c - dont need to say that"): the state word alone; the run's age is in
  // its output heading.
  const result = h("div", { key:"result", class:"task-result" }, h("strong", { class:verdict ? status.toLowerCase() : task.error && !task.question ? "failing" : undefined }, status));
  const rerun = P?.editEnabled && (task.script || task.error && !task.question) ? h("button", { type:"button", "data-rerun-board-task":"1", disabled:task.checking ? true : undefined },
    task.checking ? "Checking…" : task.script ? "Run check" : "Retry") : null;
  // The check writer could not guess what to measure: its one question and a box for the answer, never a wall of text.
  const needsDetail = task.question && !task.checking ? h("section", { key:"detail", class:"task-needs-detail" }, h("p", { key:"q" }, String(task.question)),
    P?.editEnabled ? h("form", { key:"form", "data-task-detail":"1" }, h("textarea", { key:"box", name:"detail", rows:"2", maxlength:"2000", required:true, "aria-label":"Add detail", placeholder:"Add detail" }),
      h("div", { key:"actions", class:"task-detail-actions" }, h("button", { type:"submit" }, "Add detail"))) : null) : null;
  const scriptActions = P?.editEnabled && !task.checking && (task.script || !task.question) ? h("span", { key:"actions", class:"task-detail-actions" },
    task.script ? h("button", { key:"edit", type:"button", class:"quiet", "data-edit-check":"1" }, "Edit") : null,
    task.question ? null : h("button", { key:"regen", type:"button", class:"quiet", "data-regenerate-check":"1" }, task.script ? "Regenerate" : "Write check")) : null;
  const run = runs[session.run];
  // Owner 8 Dec: while a check is written the Check column stays in place and says so, so the output column never moves.
  const writingCheck = task.checking && !task.script;
  const scriptColumn = task.script || scriptActions || task.checking ? h("div", { key:"script", class:"check-col" }, h("div", { key:"head", class:"task-heading" }, h("h3", { key:"h" }, "Check"), scriptActions),
    task.script ? h("pre", { key:"cmd", class:"check-log", tabindex:"0", "data-scroll-key":"task-script", "aria-label":"Check command" }, String(task.script)) :
      writingCheck ? h("pre", { key:"cmd", class:"check-log mute", "aria-label":"Check command" }, "Writing check…") : null) : null;
  const outputLabel = index => index === runs.length - 1 ? "Latest output" : "Output of " + plainTime(runs[index].at);
  const outputColumn = run ? h("div", { key:"output", class:"check-col", "data-run-output":"1" }, checkOutputNodes(run.output, run.exit, run.ms, outputLabel(session.run), undefined, run.at)) : null;
  replaceScrollNodes(pbody, h("div", { class:"pcard task-detail" },
    project ? h("p", { key:"project", class:"mute" }, String(project.title)) : null,
    h("h2", { key:"title" }, inlineBriefNode("Edit task", "title", task.text, task.text, P?.editEnabled && !task.checking, { "data-brief-task":task.id, "data-brief-project":task.project })),
    task.details ? h("p", { key:"details", class:"task-details" }, String(task.details)) : null,
    result, rerun ? h("div", { key:"rerun", class:"task-detail-actions" }, rerun) : null,
    h("output", { key:"error", class:"delivery-error task-error-line", role:"status" }, task.question ? "" : errorLine(task.error)), needsDetail,
    scriptColumn || outputColumn ? h("div", { key:"grid", class:"check-grid" }, scriptColumn, outputColumn) : null,
    runs.length > 1 ? h("h3", { key:"runs-title" }, "Runs") : null,
    runs.length > 1 ? h("div", { key:"runs", class:"check-runs" }, runRowNodes(runs, session.run)) : null));
  highlightBash(pbody.querySelector('[data-scroll-key="task-script"]'));
  for (const row of pbody.querySelectorAll("[data-run-index]")) row.addEventListener("click", () => {
    session.run = Number(row.dataset.runIndex);
    const chosen = runs[session.run], column = pbody.querySelector("[data-run-output]");
    if (column) column.replaceChildren(...tradNodes(...checkOutputNodes(chosen.output, chosen.exit, chosen.ms, outputLabel(session.run), undefined, chosen.at)));
    for (const other of pbody.querySelectorAll("[data-run-index]")) other.setAttribute("aria-pressed", String(other === row));
  });
  pbody.querySelector("[data-task-detail]")?.addEventListener("submit", async e => {
    e.preventDefault();
    const form = e.currentTarget, detail = form.elements.detail.value.trim();
    if (!detail) return;
    for (const control of form.elements) control.disabled = true;
    form.querySelector("[type=submit]").textContent = "Writing check…";
    try {
      const next = await projectAction(deliveryUrl + "/" + task.project + "/tasks/" + task.id, { detail });
      writingChecks.add(task.id);
      setTimeout(() => writingChecks.delete(task.id), 6000);
      if (panelCard === session) inspectBoardTask(next, true);
      void loadDeliveryBoard();
    } catch (error) {
      if (panelCard === session) pbody.querySelector("output").textContent = error.message;
      for (const control of form.elements) control.disabled = false;
      form.querySelector("[type=submit]").textContent = "Add detail";
    }
  });
  pbody.querySelector("[data-edit-check]")?.addEventListener("click", () => {
    session.editing = true;
    const pre = pbody.querySelector('[data-scroll-key="task-script"]');
    pre.closest(".check-grid")?.classList.add("editing");
    const form = document.createElement("form");
    form.className = "task-edit";
    form.replaceChildren(...tradNodes(h("textarea", { key:"box", name:"script", rows:"3", maxlength:"24000", required:true, "aria-label":"Check command", spellcheck:"false", class:"check-editor" }),
      h("div", { key:"actions", class:"task-detail-actions" }, h("button", { key:"save", type:"submit" }, "Save and run"), h("button", { key:"cancel", type:"button", class:"quiet", "data-cancel":"1" }, "Cancel"))));
    pre.replaceWith(form);
    pbody.querySelector("[data-edit-check]").parentElement.hidden = true;
    form.elements.script.value = task.script;
    form.elements.script.rows = Math.min(16, Math.max(3, task.script.split(String.fromCharCode(10)).length + 1));
    bashEditor(form.elements.script);
    form.elements.script.focus();
    form.querySelector("[data-cancel]").onclick = () => { session.editing = false; inspectBoardTask(task, true); };
    form.onsubmit = async e => {
      e.preventDefault();
      const script = form.elements.script.value;
      for (const control of form.elements) control.disabled = true;
      form.querySelector("[type=submit]").textContent = "Running…";
      try {
        const next = await projectAction(deliveryUrl + "/" + task.project + "/tasks/" + task.id, { script });
        session.editing = false;
        if (panelCard === session) inspectBoardTask(next, true);
        void loadDeliveryBoard();
      } catch (error) {
        if (panelCard === session) pbody.querySelector("output").textContent = error.message;
        for (const control of form.elements) control.disabled = false;
        form.querySelector("[type=submit]").textContent = "Save and run";
      }
    };
  });
  pbody.querySelector("[data-regenerate-check]")?.addEventListener("click", async e => {
    const button = e.currentTarget;
    button.disabled = true;
    button.textContent = "Writing check…";
    try {
      const next = await projectAction(deliveryUrl + "/" + task.project + "/tasks/" + task.id, { regenerate:true });
      writingChecks.add(task.id);
      setTimeout(() => writingChecks.delete(task.id), 6000);
      if (panelCard === session) inspectBoardTask(next, true);
      void loadDeliveryBoard();
    } catch (error) {
      button.disabled = false;
      button.textContent = "Regenerate";
      if (panelCard === session) pbody.querySelector("output").textContent = error.message;
    }
  });
  if (!reopen) showPanel();
  for (const link of pbody.querySelectorAll("[data-verification-commit]")) link.addEventListener("click", e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openCommitDiff(e.currentTarget);
  });
  const button = pbody.querySelector("[data-rerun-board-task]");
  // While the check runs, its own button and the check's Edit and Regenerate are disabled (owner 8 Dec).
  const checkControls = () => [button, ...pbody.querySelectorAll("[data-edit-check],[data-regenerate-check]")];
  if (button) button.onclick = async () => {
    session.checking = true;
    for (const control of checkControls()) control.disabled = true;
    button.textContent = "Checking…";
    try {
      const next = await projectAction(deliveryUrl + "/" + task.project + "/tasks/" + task.id, task.script ? {} : { prepare:true });
      if (panelCard === session) inspectBoardTask(next, true);
      void loadDeliveryBoard();
    } catch (error) {
      for (const control of checkControls()) control.disabled = false;
      button.textContent = task.script ? "Run check" : "Retry";
      if (panelCard === session) pbody.querySelector("output").textContent = error.message;
    } finally { session.checking = false; }
  };
}
rpm.addEventListener("click", e => {
  if (TASK_BOARD) return;
  // A document preview opens the document when clicked (no separate Read button); its own links still work.
  // The card's ⋯ menu: its buttons act, the rest of the menu never opens the card.
  const menuButton = e.target.closest("[data-card-action]");
  if (menuButton) { e.stopPropagation(); void cardAction(menuButton); return; }
  if (e.target.closest(".card-menu")) return;
  const control = e.target.closest("button,.board-task-card") || (!e.target.closest("a") && e.target.closest("[data-document-preview]"));
  if (!control) return;
  if (control.dataset.writeMissing) { void writeMissingChecks(control); return; }
  const { taskId, taskProject } = control.dataset;
  if (control.hasAttribute("data-refresh-preview")) { refreshPreviewFrame(control); return; }
  if (control.dataset.editSummary) { void openSummaryEditor(control.dataset.editSummary); return; }
  if (control.dataset.openSummary) { openSummaryReader(control.dataset.openSummary); return; }
  if (control.hasAttribute("data-open-delivery-document") || control.hasAttribute("data-document-preview")) {
    const project = deliveryData?.projects.find(item => item.id === selectedProject);
    const preview = project && projectPreview(project);
    if (preview) void openSidebarDocument(preview);
  } else if (taskId) {
    const task = deliveryData?.projects.find(project => project.id === taskProject)?.tasks.find(item => item.id === taskId);
    if (task) inspectBoardTask(task);
  }
});
`;
