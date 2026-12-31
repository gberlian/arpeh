export const DELIVERY_BOARD_CSS = `
.delivery-layout .main-pane .rpm { padding:0 !important; }
.delivery-layout, #delivery-dialog { --board-control-size:max(16px,calc(16px * var(--font-scale))); font-size:var(--board-control-size); }
.delivery-layout .project-top, .delivery-layout .delivery-project-nav-row, .delivery-layout .project-detail-tabs { font-size:max(15px,calc(15px * var(--font-scale))); }

.delivery-board { max-width:1240px; margin:0 auto; padding:clamp(14px,2vw,26px) clamp(14px,2vw,26px) 32px; }
.delivery-project { container-type:inline-size; }
.delivery-heading { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.delivery-heading h1 { margin:0; min-width:0; font-size:clamp(21px,2.3vw,27px); line-height:1.2; }
.project-context { display:grid; gap:4px; color:var(--soft); white-space:pre-wrap; overflow-wrap:anywhere; margin:8px 0 16px; max-width:72ch; }
.workspace-intro { padding:16px 26px 0; min-width:0; }
#workspace-brief { display:grid; gap:4px; color:var(--soft); line-height:1.35; }
.brief-field { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:7px; align-items:baseline; }
.brief-field-label { width:4.2em; font-size:.85em; color:var(--mute); }
.project-context .brief-field-label { width:5em; }
.public-sites { display:grid; gap:2px; }
.public-behind { color:#c2410c; font-weight:600; }
.public-publish { margin-left:8px; }
.public-auto { color:var(--soft); }
.workspace-rename { padding:4px 10px; }
.workspace-rename :is(.inline-value,.inline-input) { width:100%; }
.inline-brief { min-width:0; white-space:pre-wrap; overflow-wrap:anywhere; }
:is(#workspace-brief,.delivery-project,#pick-menu,.task-detail) .inline-value { color:inherit; font:inherit; text-align:start; white-space:inherit; overflow-wrap:anywhere; width:fit-content; max-width:100%; padding:0; border:0; background:none; display:block; cursor:text; }
:is(#workspace-brief,.delivery-project,#pick-menu,.task-detail) .inline-value:hover { background:var(--row); text-decoration:underline; text-decoration-style:dotted; text-underline-offset:3px; }
:is(#workspace-brief,.delivery-project) .inline-value[data-empty] { color:var(--mute); font-weight:400; }
.inline-input { display:block; width:100%; min-width:0; color:inherit; font:inherit; background:var(--ink); border:1px solid var(--rule); border-radius:4px; padding:4px 6px; }
.inline-value { -webkit-user-select:text; user-select:text; }
.inline-brief output { display:block; font-size:14px; }
.inline-brief output:empty { display:none; }
.delivery-nav-actions [data-new-delivery] { white-space:nowrap; padding-inline:10px; }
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
.delivery-project-nav button { max-width:260px;overflow-wrap:anywhere; }
:is(.delivery-project-nav,.project-detail-tabs) button[aria-pressed=true] { color:var(--text); border-bottom-color:var(--done); }
:is(.delivery-project-nav,.project-detail-tabs) button:hover { color:var(--text); background:transparent; }
.delivery-project-select { display:none; }
.delivery-nav-actions { display:flex; flex:none; align-items:center; gap:6px; margin-inline-start:auto; }
.delivery-nav-actions button { min-height:32px; white-space:nowrap; }
.project-sidebar-heading { flex:none; min-width:0; }
#sidebar-agent-state { flex:1 1 0; min-width:0; color:var(--mute); font-size:13px; font-variant-numeric:tabular-nums;overflow-wrap:anywhere; }
/* Owner 7 Dec: commit messages are plain text everywhere; hovering shows the full hash. */
:is(a[data-project-commit],a[data-verification-commit],a[data-commit]) { text-decoration:none !important; color:inherit; }
:is(a[data-project-commit],a[data-verification-commit],a[data-commit]):hover { color:var(--text); background:var(--row); }
.turn-fold { margin:4px 0 6px; color:var(--mute); font-size:13px; }
#sidebar-agent-state .working { color:var(--busy); } #sidebar-agent-state .stopped { color:var(--hot); }
.project-sidebar-heading strong { min-width:0; font-size:var(--board-control-size); overflow-wrap:anywhere; }
.delivery-layout .chat > header:not(.project-sidebar-heading) { display:none; }
.project-detail-tabs { flex:none; gap:3px; padding:0 6px; border-bottom:1px solid var(--rule); }
.project-detail-tabs small { color:var(--busy); margin-inline-start:4px; }
.project-details { flex:1; overflow:auto; min-height:0; padding:16px; }
.project-details h3 { color:var(--soft); font-size:1em; margin:14px 0 6px; }
.project-details h3:first-child { margin-top:0; }
.project-details p { margin:4px 0 10px; }
/* Owner 26 Dec: one design for every tab beside the chat: a bar (find, sort, action), quiet headings, rows that open. */
.project-detail-actions { display:flex; justify-content:flex-end; }
.pane-bar { display:flex; flex-wrap:wrap; align-items:center; gap:8px 14px; margin:0 0 8px; }
.pane-bar > .project-detail-actions { margin-inline-start:auto; }
.pane-bar input[type=search] { flex:1 1 180px; min-width:0; height:34px; padding:0 11px; font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:7px; }
.pane-bar .library-tools { margin:0; }
.project-details .pane-heading { display:flex; align-items:baseline; gap:6px; margin:22px 0 2px; color:var(--mute); font-size:calc(13px * var(--font-scale)); font-weight:600; }
.project-details .pane-heading small { font-size:1em; font-weight:400; }
.project-details .pane-bar .pane-heading { margin:0; }
.fold-head { cursor:pointer; list-style:none; } .fold-head::-webkit-details-marker { display:none; }
.fold-head::before { content:"▸"; width:12px; color:var(--mute); } details[open] > .fold-head::before { content:"▾"; }
.uploads input[type=search] { width:100%; margin:0 0 8px; height:34px; padding:0 11px; font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:7px; }
.project-details .ws-group-title { margin:0 0 2px; color:var(--text); font-size:calc(17px * var(--font-scale)); font-weight:600; letter-spacing:0; text-transform:none; }
.project-details .ws-group + .ws-group { margin-top:28px; }
.project-details .pane-bar + .ws-group { margin-top:20px; }
.pane-bar > [data-services-refresh] { margin-inline-start:auto; }
.project-details .repo-history { margin-top:28px; }
.project-details .repo-history + .commit-days section:first-child .pane-heading { margin-top:8px; }
.project-details .project-repo-row button { font:inherit; font-weight:600; color:var(--text); }
.host-name { display:flex; flex-wrap:wrap; align-items:baseline; gap:2px 10px; }
.host-name > :is(a,strong) { color:var(--text); font-weight:600; }
.host-place { color:var(--mute); font-size:calc(13px * var(--font-scale)); }
.skill-row .t { font-weight:600; } .skill-row .t small { font-weight:400; }
.project-document-row, .project-records .decision-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:3px 14px; width:100%; min-width:0; height:auto; padding:11px 0; font:inherit; color:var(--text); text-align:start; white-space:normal; background:none; border:0; border-radius:0; cursor:pointer; }
.project-document-row { border-bottom:1px solid var(--rule); }
.project-document-row:hover, .project-records .decision-entry:hover { background:var(--hover); box-shadow:-10px 0 var(--hover),10px 0 var(--hover); }
.project-document-row[hidden], .project-details .ws-group[hidden] { display:none; }
.project-document-row strong, .project-records .decision-title { min-width:0; font-weight:600; line-height:1.35; overflow-wrap:anywhere; }
.project-document-row time, .project-records .decision-row small { color:var(--mute); font-size:calc(12px * var(--font-scale)); line-height:1.7; white-space:nowrap; }
.project-document-excerpt, .project-records .decision-row .decision-choice { grid-column:1 / -1; min-width:0; color:var(--mute); font-size:calc(14px * var(--font-scale)); line-height:1.45; text-align:start; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.project-records .decision-row .decision-choice:not([data-pending]) { color:var(--done); }
.project-document-excerpt:empty, .project-records .decision-row .decision-choice:empty { display:none; }
.project-records .decision-entry { display:flex; gap:12px; align-items:center; border-bottom:1px solid var(--rule); }
.project-records .decision-entry > .quiet { flex:none; }
.project-details .repo-facts { display:grid; margin:0 0 14px; border:1px solid var(--rule); border-radius:8px; background:var(--ink); }
.project-details .repo-fact { display:grid; grid-template-columns:72px minmax(0,1fr); gap:12px; align-items:baseline; padding:8px 12px; }
.project-details .repo-fact + .repo-fact { border-top:1px solid var(--rule); }
.project-details .repo-fact > span { color:var(--mute); }
.project-details .repo-fact code { min-width:0; font-size:calc(14px * var(--font-scale)); overflow-wrap:anywhere; }
.project-details .repo-branch { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; min-width:0; }
.project-details .repo-branch a { min-width:0; overflow-wrap:anywhere; }
.project-details .repo-branch button { min-height:26px; padding:0 8px; }
.project-details .detail-list { list-style:none; margin:0; padding:0; }
.project-details .detail-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:14px; align-items:baseline; padding:9px 0; border-bottom:1px solid var(--rule); overflow-wrap:anywhere; }
.project-details .detail-row.project-repo-row { grid-template-columns:minmax(80px,8.5em) minmax(0,1fr) auto; }
.project-details .detail-row :is(button,a) { text-align:start; }
.project-details .detail-row button { padding:0; border:0; }
.project-details .detail-row a { color:var(--text); text-decoration:none; }
.project-details .detail-row a:hover { text-decoration:underline; }
.project-details .detail-row small { color:var(--mute); white-space:nowrap; }
.project-details .detail-row small.up { color:var(--done); }
.skill-row .t small { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin-top:2px; font-size:calc(13px * var(--font-scale)); line-height:1.45; }
[data-upload] { display:grid; grid-template-columns:52px minmax(0,1fr); gap:14px; align-items:center; padding:11px 0; border-bottom:1px solid var(--rule); overflow-wrap:anywhere; }
[data-upload] > :is(img,.file-kind) { width:52px; height:52px; border-radius:7px; object-fit:cover; background:var(--card); }
.file-kind { display:grid; place-items:center; color:var(--mute); font-size:12px; font-weight:600; }
.file-kind::before { content:attr(data-kind); }
[data-upload] small { display:block; margin:2px 0 4px; color:var(--mute); }
[data-upload] a { display:inline-block; margin-inline-end:16px; font-size:calc(14px * var(--font-scale)); }
#project-branch-dialog { width:min(440px,calc(100vw - 32px)); }
.branch-options { display:grid; gap:2px; max-height:50vh; overflow:auto; margin:10px 0; }
.branch-option { display:flex; justify-content:space-between; align-items:baseline; gap:12px; padding:7px 10px; border:0; border-radius:6px; background:none; color:var(--text); font:inherit; text-align:start; cursor:pointer; }
.branch-option:hover, .branch-option[aria-pressed=true] { background:var(--row); }
.branch-option[aria-pressed=true] { font-weight:600; }
.agent-turn-activity a[data-turn-commit] { color:var(--mute); font-family:ui-monospace,monospace; font-size:13px; text-decoration:none; }
.agent-turn-activity a[data-turn-commit]:hover { color:var(--text); text-decoration:underline; }
.project-details .repo-path { display:flex; justify-content:space-between; align-items:center; gap:12px; margin:0 0 12px; }
.project-details .repo-path code { min-width:0; overflow:auto; color:var(--mute);overflow-wrap:anywhere; }
.project-details .repo-path button { flex:none; }
.delivery-layout .chat.has-project-details .agent-menu-trigger { display:none !important; }
.delivery-layout .chat.has-project-details > :is(#no-project-agent,#parallel-meta,#parallel-log,#chat-compose,#item-agent) { display:none !important; }
#item-agent { flex:none; display:flex; align-items:center; gap:12px; padding:10px 12px 12px; border-top:1px solid var(--rule); }
#item-agent[hidden], [data-improve][hidden] { display:none !important; }
.item-head { display:flex; flex-wrap:wrap; align-items:center; gap:6px 14px; } .item-head h2 { margin:0; } .item-head small { color:var(--mute); overflow-wrap:anywhere; } .item-head [data-improve] { margin-left:auto; }
[data-improve-error] { color:var(--fail); } [data-improve-error]:empty { display:none; }
.artifact-page { display:flex; flex-direction:column; gap:10px; height:100%; box-sizing:border-box; }
.artifact-page iframe { flex:1; width:100%; min-height:60vh; border:1px solid var(--rule); border-radius:8px; color-scheme:light; background:white; }
/* A document being read keeps to the height of its page, so its text scrolls in it as in the window; past its end the page goes on. */
.item-page:has(> .document-reader:not([hidden]),> .doc-version:not([hidden])) { display:flex; flex-direction:column; height:100%; margin-bottom:0; padding-bottom:0; box-sizing:border-box; }
.item-page .reader-scroll { overscroll-behavior:auto; }
.project-items { grid-column:1 / -1; margin:0 0 18px; } .project-items ul { list-style:none; display:flex; flex-wrap:wrap; gap:6px 18px; margin:0; padding:0; } .project-items a { color:var(--text); overflow-wrap:anywhere; }
.board-service-group + .board-service-group { margin-top:18px; }
.project-lead { display:grid; grid-template-columns:minmax(0,1fr); gap:16px; margin-bottom:22px; }
.project-lead:has(.delivery-preview:not([data-preview-key=""])) .project-context { margin-bottom:0; }
.project-work { display:grid; grid-template-columns:minmax(0,1fr); gap:18px 22px; align-items:start; }
.project-work .task-lanes { display:contents; }
.project-now { display:grid; gap:20px; min-width:0; } .project-now:empty { display:none; } .ws-board > .project-now { margin-bottom:28px; }
.overview-part { min-width:0; } .overview-part h3 { margin:0 0 2px; color:var(--mute); font-size:calc(13px * var(--font-scale)); font-weight:600; } .overview-part h3 small { font-size:1em; font-weight:400; }
.overview-row { border-radius:0; display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 14px; align-items:baseline; width:100%; padding:9px 0; border:0; border-bottom:1px solid var(--rule); background:none; color:var(--text); font:inherit; line-height:1.4; text-align:start; text-decoration:none; cursor:pointer; overflow-wrap:anywhere; }
.overview-row strong { font-weight:600; } .overview-row:is(:hover,:focus-visible) :is(strong,.overview-line) { text-decoration:underline; text-underline-offset:3px; }
.overview-row small { color:var(--mute); font-size:calc(12px * var(--font-scale)); white-space:nowrap; }
.overview-row .overview-meta { grid-column:1 / -1; color:var(--mute); font-size:calc(14px * var(--font-scale)); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; } .overview-meta:empty { display:none; }
.overview-part > .quiet { margin-top:8px; }
.check-proves { margin:0 0 10px; max-width:72ch; line-height:1.45; overflow-wrap:anywhere; }
.overview-state { display:flex; flex-wrap:wrap; gap:4px 16px; width:fit-content; padding:0; border:0; background:none; color:var(--mute); font:inherit; cursor:pointer; } .overview-state .bad { color:var(--fail); font-weight:600; } .overview-state:is(:hover,:focus-visible) span { text-decoration:underline; text-underline-offset:3px; }
.project-details .check-grid { grid-template-columns:minmax(0,1fr); gap:0; } .project-details .check-grid pre.check-log { max-height:min(38dvh,300px); }
.project-details .task-detail > :is(.overview-part,.own-decisions) { margin-top:24px; }
/* Owner 17 Dec: one column at every width: the brief, the Result across the whole row, then Inbox, Failing and Passing. */
.task-lane.empty { display:none; }
.summary-tabs a { margin-inline-start:auto; align-self:center; }
#result-panel-content { min-width:0; }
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
.board-task-card small { display:block; color:var(--mute); margin-top:4px; overflow-wrap:anywhere; }
.board-task-card small.bad { color:color-mix(in srgb, var(--fail) 75%, var(--mute)); }
.board-task-card > .card-menu { float:right; margin:-3px -5px 0 6px; }
.board-task-card > .card-menu summary { border-color:transparent; }
.board-task-card:hover > .card-menu summary, .board-task-card > .card-menu[open] summary { border-color:var(--rule); }
.task-card-title { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden; white-space:pre-wrap; }
.card-hover { position:fixed; z-index:80; width:min(640px,calc(100vw - 16px)); overflow:hidden; padding:10px 12px 2px; background:var(--card, Canvas); border:1px solid var(--mute); border-radius:8px; box-shadow:0 10px 30px rgba(0,0,0,.3); pointer-events:none; }
.card-hover pre.check-log { max-height:none; overflow:hidden; margin:0 0 8px; }
.card-hover.tip-scroll { pointer-events:auto; overflow-y:auto; overscroll-behavior:contain; user-select:text; padding-bottom:10px; } .card-hover.tip-scroll.tip-more { box-shadow:inset 0 -14px 10px -10px var(--mute); }
.card-hover-meta { margin:0 0 4px; color:var(--mute); font-size:calc(12px * var(--font-scale)); }
.card-hover-meta.pass { color:var(--pass); } .card-hover-meta.fail { color:var(--fail); }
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
.task-words { margin:6px 0 0; white-space:pre-wrap; overflow-wrap:anywhere; }
aside.panel .pcard.task-detail .task-words .inline-value { font:inherit; color:inherit; height:auto; padding:0; border:0 !important; border-radius:0; background:none !important; min-height:0; text-align:start; }
.task-card-name { display:block; font-weight:600; overflow-wrap:anywhere; } .task-card-name + .task-card-title { -webkit-line-clamp:2; color:var(--soft); }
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
.note-form { display:grid; gap:10px; border-radius:6px; }
.note-form.drop { outline:2px dashed var(--mute); outline-offset:6px; }
.note-form .note-title { width:100%; box-sizing:border-box; color:var(--text); background:none; border:0; border-bottom:1px solid var(--rule); border-radius:0; padding:6px 0; font:600 calc(18px * var(--font-scale))/1.3 var(--font); outline:none; }
.note-form textarea { width:100%; box-sizing:border-box; min-height:50vh; resize:vertical; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:6px; padding:10px; font:inherit; line-height:1.6; }
.note-actions { display:flex; align-items:center; gap:12px; } .note-actions output { flex:1; color:var(--mute); } .note-actions output.bad { color:var(--hot); }
.note-import { color:var(--soft); cursor:pointer; text-decoration:underline; text-underline-offset:3px; } .note-import:hover { color:var(--text); }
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
.task-detail .task-error-line.not-known { color:var(--soft); }
.task-detail .task-error-line { color:color-mix(in srgb, var(--fail) 75%, var(--mute)); overflow-wrap:anywhere; }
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
[data-project-board] { display:none; }
.board-task-card > .task-topic { display:block; margin-top:6px; padding:2px 8px; border:1px solid var(--rule); border-radius:6px; background:none; color:var(--soft); font:inherit; font-size:13px; cursor:pointer; }
.board-task-card > .task-topic:hover { color:var(--text); background:var(--hover); }
.topic-notes { display:flex; flex-wrap:wrap; gap:4px 12px; }
.turn-topics { display:flex; flex-wrap:wrap; gap:4px 10px; margin:6px 0 0; font-size:13px; color:var(--mute); }
.agent-event { border:1px solid var(--rule); border-radius:6px; background:var(--ink); padding:8px 10px; color:var(--soft); }
.agent-event small { display:block; color:var(--mute); }
.agent-event button { display:block; padding:2px 0; border:0; background:none; color:var(--text); font:inherit; text-align:left; text-decoration:underline; text-underline-offset:3px; cursor:pointer; }
.agent-event p { margin:4px 0 0; overflow-wrap:anywhere; }
.agent-turn-activity { display:flex; align-items:center; gap:10px; color:var(--mute); margin:4px 0 7px; }
.agent-turn-activity button { border:0; background:transparent; color:var(--soft); font:inherit; padding:2px 0; cursor:pointer; }
.agent-turn-activity button:hover { color:var(--text); text-decoration:underline; background:transparent; }
.agent-turn-activity time { font-size:.88em; }
.agent-turn-activity button time { color:var(--mute); }
.agent-turn-activity .turn-menu summary { opacity:0; }
.agent-turn-activity:hover .turn-menu summary, .agent-turn-activity .turn-menu:is([open],:focus-within) summary { opacity:1; }
@media (hover:none) { .agent-turn-activity .turn-menu summary { opacity:1; } }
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
.delivery-layout .chat-title { overflow-wrap:anywhere; }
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

  .delivery-layout nav.top.project-top { flex-wrap:nowrap !important; gap:4px !important; padding:2px 8px !important; }
  .delivery-layout .project-top .pick { min-width:0; }
  .delivery-layout #pick-btn { max-width:100%; padding-inline:4px; gap:4px; }
  .delivery-layout :is(#pick-name,#sidebar-project-title) { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .delivery-layout #pick-dot { flex:none; }
  .delivery-layout .project-top :is(.workspace-home-link span,#workspace-location) { display:none; }
  .delivery-layout nav.top a.workspace-home-link { order:-1; font-size:22px; padding:0 8px; }
  .delivery-layout [data-project-board] { display:block; }
  .delivery-layout .chat-compose .chip-select select { overflow:hidden; text-overflow:ellipsis; font-size:14px !important; padding:5px 6px !important; }
  .delivery-layout .compose-bar output:empty { padding:0; }
  .delivery-layout .agent-menu-trigger > summary { padding:6px 10px; }
  .delivery-layout > .chat { display:none; }
  .delivery-layout.agents-view > .chat { display:flex; flex:1; height:auto; border-top:0; }
  .delivery-layout.agents-view .left-pane { flex:none; }
  .delivery-layout.agents-view :is(.main-pane,.project-nav-row,.workspace-intro) { display:none; }
}
@media(max-width:660px) {
  .delivery-layout .chat-compose { width:calc(100% - 16px); }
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
/* Owner 26 Dec: one tree on the left and one pane on the right, on every screen; on a phone the tree is a drawer. */
.board-shell { display:grid; grid-template-columns:290px minmax(0,1fr); height:100dvh; }
.board-shell.tree-closed { grid-template-columns:minmax(0,1fr); }
.board-shell.tree-closed > .board-tree, .tree-veil { display:none; }
.delivery-layout.proj { display:flex !important; flex-direction:column; min-width:0; height:100dvh !important; }
.delivery-layout .left-pane { flex:1; min-height:0; }
.delivery-layout > .chat { display:none; border:0; }
.delivery-layout.agents-view > .chat { display:flex; flex:1; height:auto; }
.delivery-layout.agents-view .left-pane { flex:none; }
.delivery-layout.agents-view :is(.main-pane,.project-nav-row,.workspace-intro), .delivery-layout .chat-resize { display:none; }
.delivery-layout.details-view .main-pane { display:none; }
.delivery-layout.agents-view.details-view .left-pane { flex:1; }
.delivery-layout.agents-view > .chat.has-project-details { flex:none; height:auto !important; }
.delivery-layout [data-project-board] { display:block; }
.delivery-layout .project-detail-tabs { flex:none; padding:0 12px; border-bottom:1px solid var(--rule); background:var(--row); }
.delivery-layout .project-detail-tabs [hidden] { display:none; }
.delivery-layout nav.top.project-top { flex:none; flex-wrap:nowrap; gap:8px; min-width:0; }
@media (min-width:901px) { .delivery-layout nav.top.project-top { box-sizing:border-box; min-height:50px; } }
.delivery-layout .project-top .workspace-home-link { display:block !important; min-width:0; flex:0 1 auto; overflow:hidden; text-overflow:ellipsis; }
.delivery-layout .project-top > .project-sidebar-heading { display:flex; flex:1 1 0; min-width:0; min-height:0; align-items:center; gap:8px; padding:0; border:0; background:none; }
.delivery-layout .project-top > .project-sidebar-heading[hidden] { display:none; }
.delivery-layout .project-top > .project-sidebar-heading strong { min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:500; }
.delivery-layout .project-top > .project-sidebar-heading strong::before { content:"/"; margin-right:8px; color:var(--mute); font-weight:400; }
.delivery-layout .project-top #workspace-location { flex:0 1 auto; max-width:34%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.delivery-layout :is(#parallel-log,.agent-bar,.project-details,#parallel-meta) { padding-inline:max(14px,calc((100% - 940px) / 2)); }
.delivery-layout .chat-compose { margin-inline:max(12px,calc((100% - 940px) / 2)); }
.delivery-layout .main-pane .rpm { padding-inline:max(18px,calc((100% - 1180px) / 2)); }
.delivery-layout .project-sidebar-heading :is(strong:empty,strong:has(a:empty)) { display:none; }
.delivery-layout .project-sidebar-heading strong:has(a) { flex:0 0 auto; max-width:45%; } #sidebar-project-title { color:inherit; text-decoration:none; } #sidebar-project-title:hover { text-decoration:underline; }
.card-lead { margin:0; font-size:max(17px,calc(17px * var(--font-scale))); line-height:1.5; overflow-wrap:anywhere; }
.board-tree { display:flex; flex-direction:column; min-width:0; min-height:0; background:var(--row); border-right:1px solid var(--rule); font-size:max(14px,calc(14px * var(--font-scale))); }
.tree-find { flex:none; margin:10px 10px 6px; min-width:0; padding:7px 10px; font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:6px; }
.tree-list { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:2px 6px 16px; }
.tree-list .mute { margin:10px; }
.tree-row { display:flex; align-items:center; border-radius:6px; }
.tree-level-2 { padding-left:14px; } .tree-level-3 { padding-left:30px; } .tree-level-4 { padding-left:48px; }
.tree-row:hover { background:var(--hover); } .tree-row.on { background:var(--card); box-shadow:inset 0 0 0 1px var(--rule); }
.tree-row > :is(.tree-arrow,.tree-gap) { flex:none; width:22px; padding:0; border:0; background:none; color:var(--mute); font:inherit; cursor:pointer; align-self:stretch; }
:is(.tree-level-3,.tree-level-4) > .tree-gap { width:4px; }
.tree-row > :is(a,.tree-fold) { flex:1; min-width:0; display:flex; align-items:center; gap:7px; padding:6px 8px 6px 2px; color:var(--soft); font:inherit; text-align:left; text-decoration:none; background:none; border:0; cursor:pointer; }
.tree-level-1 > a { color:var(--text); font-weight:600; } .tree-row.on > a { color:var(--text); }
.tree-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.tree-row small { flex:none; color:var(--hot); } .tree-row .dot { flex:none; }
.tree-row .tree-unread, #pick-btn[data-unread]::after { box-sizing:border-box; min-width:19px; padding:0 5px; border-radius:10px; background:var(--busy); color:var(--ink); font-size:max(11px,calc(11px * var(--font-scale))); font-weight:600; line-height:19px; text-align:center; }
.tree-row .tree-unread { margin-left:auto; } .tree-row.has-new .tree-name { color:var(--text); font-weight:600; }
#pick-btn[data-unread]::after { content:attr(data-unread); display:none; margin-left:5px; vertical-align:middle; }
.board-shell.tree-closed #pick-btn[data-unread]::after { display:inline-block; }
.tree-lane { flex:none; box-sizing:border-box; width:8px; height:8px; border-radius:50%; border:1.5px solid var(--mute); }
.tree-lane.failing { background:var(--hot); border-color:var(--hot); } .tree-lane.passing { background:var(--done); border-color:var(--done); } .tree-lane.unbuilt { border-color:var(--hot); } .tree-lane.unknown { background:linear-gradient(90deg,var(--mute) 50%,transparent 50%); }
.delivery-layout #pick-dot:not(.running) { display:none; }
@media (min-width:901px) { .board-shell:not(.tree-closed) ~ #personal-sidebar-toggle { left:246px; top:auto; bottom:5px; width:34px; height:34px; border:1px solid var(--rule); border-radius:6px; } }
/* On a phone it stands at the foot of the open tree, where it covers no text. */
@media (max-width:900px) {
  .board-shell:not(.tree-open) ~ #personal-sidebar-toggle { display:none; }
  .board-shell.tree-open ~ #personal-sidebar-toggle { left:calc(min(340px,88vw) - 44px); bottom:5px; width:34px; height:34px; border:1px solid var(--rule); border-radius:6px; }
}
.tree-new { flex:none; padding:12px 14px 12px 30px; border-top:1px solid var(--rule); color:var(--soft); text-decoration:none; } .tree-new:hover { color:var(--text); }
@media (max-width:900px) {
  .board-shell { grid-template-columns:minmax(0,1fr) !important; }
  .board-shell > .board-tree { display:flex !important; position:fixed; inset:0 auto 0 0; z-index:58; width:min(340px,88vw); transform:translateX(-102%); visibility:hidden; }
  .board-shell.tree-open > .board-tree { transform:none; visibility:visible; transition:transform .16s ease-out; }
  .board-shell.tree-open > .tree-veil { display:block; position:fixed; inset:0; z-index:57; background:rgb(0 0 0 / .35); }
  .tree-find { font-size:16px; } .tree-row > :is(a,.tree-fold) { padding-block:10px; } .tree-row > .tree-arrow { width:32px; }
  .delivery-layout #pick-btn { font-size:20px; padding:6px 10px; }
  .board-shell #pick-btn[data-unread]::after { display:inline-block; }
  .delivery-layout .project-top .workspace-home-link { max-width:34%; order:0 !important; font-size:inherit !important; padding:0 !important; }
}
@media (max-width:900px) and (prefers-reduced-motion:reduce) { .board-shell.tree-open > .board-tree { transition:none; } }
/* Owner 26 Dec: on a wide screen the chat is a third pane beside the tabs, and its edge can be dragged. */
/* Owner 29 Dec: people write only to their personal agent. A requirement is one scrolling page with its own messages under it;
   a project's artifact fills the page under its purpose and links. */
body.one-chat .delivery-layout .project-detail-tabs { display:none; }
body.one-chat .delivery-layout.card-page:not(.personal-view) { display:flex !important; flex-direction:column; overflow:auto; scroll-padding-bottom:calc(var(--page-box,0px) + 12px); }
.one-chat .card-page:not(.personal-view) > :is(.left-pane,.chat) > * { flex:none; }
.one-chat .card-page:not(.personal-view) > .left-pane { display:contents; }
.one-chat .card-page:not(.personal-view) .project-top { position:sticky; top:0; z-index:6; background:var(--row); }
.one-chat .card-page:not(.personal-view) .project-details { height:auto; max-height:none; overflow:visible; }
/* Owner 31 Dec: people go on chatting with a branch, so its message box stays at the bottom of the screen while the page scrolls. */
.one-chat .delivery-layout.card-page:not(.personal-view) > .chat { display:contents; }
.one-chat .card-page:not(.personal-view) > .chat > * { order:1; } .one-chat .card-page:not(.personal-view) > .chat > .chat-resize { display:none; }
.one-chat .card-page:not(.personal-view) .agent-bar { border-top:1px solid var(--rule); }
.one-chat .card-page:not(.personal-view) > .chat > .chat-compose { order:3; position:sticky; bottom:calc(10px + env(safe-area-inset-bottom)); z-index:5; margin-top:auto; box-shadow:0 0 0 12px var(--ink); }
.one-chat .delivery-layout.card-page.no-chat:not(.personal-view) > .chat { display:none; }
/* The personal agent in the corner stands above that box, never on its Send. */
.board-shell:not(.agent-wide):has(> .personal-open):has(.card-page:not(.personal-view)) > .personal-open { bottom:calc(20px + var(--page-box,0px) + env(safe-area-inset-bottom)); }
.board-shell:not(.agent-wide):has(> .personal-open):has(.card-page:not(.personal-view)) > .agent-news { bottom:calc(88px + var(--page-box,0px) + env(safe-area-inset-bottom)); }
.board-shell:not(.agent-wide):has(> .personal-open):has(.card-page:not(.personal-view)) > .personal-pane { bottom:calc(88px + var(--page-box,0px)); height:min(640px,calc(100dvh - 108px - var(--page-box,0px))); }
.one-chat .card-page .ex { scroll-margin-top:60px; }
.one-chat .card-page .artifact-page { height:auto; } .one-chat .card-page .artifact-page iframe { flex:none; height:max(420px,calc(100dvh - 170px)); }
.one-chat .card-page .item-page:has(> .document-reader:not([hidden]),> .doc-version:not([hidden])) { height:max(420px,calc(100dvh - 82px)); }
.one-chat .delivery-layout.card-page.no-chat:not(.personal-view):has(.item-page > :is(.document-reader,.doc-version):not([hidden]))::after { display:none; }
@media (max-width:1390px) { .one-chat .item-page .reader-bar { padding-inline-end:72px; } }
/* The newest message stands first, right under the requirement. */
.one-chat .card-page:not(.personal-view) #parallel-log:not([hidden]) { order:2; scroll-margin-top:110px; display:flex; flex-direction:column-reverse; justify-content:flex-end; flex:none; height:auto; max-height:none; overflow:visible; }
.one-chat .card-page:not(.personal-view) .jump-latest { display:none; }
.one-chat .project-lead:has(> .delivery-preview:not([data-preview-key=""])) { display:flex; flex-direction:column; }
.one-chat .project-lead > .project-brief { order:-2; } .one-chat .project-lead > .delivery-preview { order:-1; }
.one-chat .delivery-preview :is(.delivery-site,.preview-document) { height:max(420px,calc(100dvh - 300px)); max-height:none; }
/* Owner 31 Dec: a branch has its own chat, beside its page where there is room; otherwise under it, with the message box always in sight. */
.delivery-layout.branch-beside:not(.personal-view) { display:grid !important; grid-template-columns:minmax(0,1fr) clamp(340px,var(--chatw,42%),calc(100% - 400px)) !important; grid-template-rows:minmax(0,1fr); }
.delivery-layout.branch-beside:not(.personal-view) > .chat { display:flex; min-height:0; height:auto !important; border-left:1px solid var(--rule); }
.delivery-layout.branch-beside:not(.personal-view) .chat-resize { display:block; touch-action:none; }
.branch-beside .chat-resize::after { content:""; position:absolute; top:calc(50% - 20px); left:3px; height:40px; width:3px; border-radius:2px; background:var(--mute); opacity:.6; }
.branch-beside .chat-resize:is(:hover,:focus-visible,.on)::after { background:var(--text); opacity:1; }
.branch-artifact:not(:empty) { margin:14px 0 18px; } .branch-artifact iframe { display:block; box-sizing:border-box; width:100%; height:320px; border:1px solid var(--rule); border-radius:8px; color-scheme:light; background:white; }
.branch-artifact a { display:inline-block; margin-top:6px; color:var(--soft); } .branch-worktree code { overflow-wrap:anywhere; }
/* An account of one project has no personal agent, so its chat stays beside the page. */
@media (min-width:1200px) { body:is([data-project-account],.chat-beside) {
  .delivery-layout.proj { display:grid !important; grid-template-columns:minmax(0,1fr) clamp(340px,var(--chatw,42%),calc(100% - 400px)) !important; grid-template-rows:minmax(0,1fr); }
  .delivery-layout.proj > .chat { display:flex; min-height:0; border-left:1px solid var(--rule); }
  .delivery-layout.agents-view:not(.details-view) .main-pane { display:block; }
  body.workspace-view .delivery-layout.agents-view:not(.details-view) .workspace-intro { display:block; }
  .delivery-layout .chat-resize { display:block; touch-action:none; }
  .delivery-layout .chat-resize::after { content:""; position:absolute; top:calc(50% - 20px); left:3px; height:40px; width:3px; border-radius:2px; background:var(--mute); opacity:.6; }
  .delivery-layout .chat-resize:is(:hover,:focus-visible,.on)::after { background:var(--text); opacity:1; }
} }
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
