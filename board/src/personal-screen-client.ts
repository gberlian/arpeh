/** The personal agent's own screen: its heading with the switch between voice and text, and the voice screen. */
export const PERSONAL_SCREEN = `<div class="personal-head" id="personal-head" hidden><strong>Personal agent</strong><button type="button" id="notice-open" aria-label="Notifications" title="Notifications" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10a6 6 0 0 1 12 0c0 4 2 5 2 7H4c0-2 2-3 2-7M10 20a2.5 2.5 0 0 0 4 0"/></svg><b hidden></b></button><div class="personal-switch" role="group" aria-label="Conversation view"><button type="button" data-personal-view="voice" aria-pressed="true">Voice</button><button type="button" data-personal-view="text" aria-pressed="false">Text</button></div><button type="button" class="agent-size" data-agent-size aria-label="Enlarge or shrink" title="Enlarge or shrink"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="size-up" d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/><path class="size-down" d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/></svg></button></div><div id="personal-wait" role="status" hidden>Opening…</div><div class="voice-screen" id="voice-screen" data-mode="off" hidden><div class="voice-shape"><canvas aria-hidden="true"></canvas><button type="button" id="voice-press" aria-label="Start talking" disabled><svg viewBox="0 0 24 24" aria-hidden="true"><g class="voice-mic"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></g><rect class="voice-end" x="7" y="7" width="10" height="10" rx="1.5"/><path class="voice-pause" d="M9 7v10M15 7v10"/></svg></button></div><p class="voice-state" role="status"></p><p class="voice-caption" data-no-translate></p><p class="voice-note"></p><div class="voice-files"><p id="voice-files-note" role="status"></p></div></div>`;

export const PERSONAL_SCREEN_CSS = `
.personal-pane { display:none; }
.personal-open { position:fixed; right:calc(20px + env(safe-area-inset-right)); bottom:calc(20px + env(safe-area-inset-bottom)); z-index:20; display:grid; place-items:center; width:56px; height:56px; padding:0; border:0; border-radius:50%; background:var(--done); color:var(--ink); box-shadow:0 4px 18px var(--panel-heavy-shadow); cursor:pointer; }
.personal-open:hover { background:var(--done); color:var(--ink); filter:brightness(1.08); }
.personal-open:focus-visible { outline:3px solid var(--text); outline-offset:3px; }
.personal-open svg { width:28px; height:28px; fill:none; stroke:currentColor; stroke-width:1.9; stroke-linecap:round; stroke-linejoin:round; }
.personal-open[aria-expanded=false] .agent-close, .personal-open[aria-expanded=true] .agent-chat { display:none; }
.personal-open b { position:absolute; top:-4px; right:-4px; box-sizing:border-box; min-width:24px; padding:0 6px; border:2px solid var(--ink); border-radius:13px; background:var(--busy); color:var(--ink); font-size:13px; line-height:20px; text-align:center; } .personal-open b[hidden] { display:none; }
.personal-open[data-talking] { outline:4px solid var(--busy); outline-offset:3px; }
.agent-news { position:fixed; right:calc(20px + env(safe-area-inset-right)); bottom:calc(88px + env(safe-area-inset-bottom)); z-index:20; width:min(360px,calc(100vw - 40px)); border-radius:10px; box-shadow:0 6px 24px var(--panel-heavy-shadow); } .agent-news[hidden] { display:none; }
.agent-news .notice-row { padding:12px 44px 12px 14px; border-radius:10px; background:var(--ink); }
.agent-news .news-hide { position:absolute; top:4px; right:4px; width:36px; height:36px; padding:0; border:0; font-size:20px; line-height:1; }
.board-shell:has(.delivery-layout.personal-view) > :is(.personal-open,.agent-news), .agent-wide > :is(.personal-open,.agent-news) { display:none; }
.one-chat .delivery-layout.card-page:not(.personal-view)::after { content:""; display:block; height:92px; }
.one-chat .delivery-layout:not(.card-page,.personal-view) :is(.project-details,#parallel-log) { padding-bottom:92px; }
/* The chat of a branch ends above the round button, so its Send is never under it. */
.one-chat .delivery-layout.branch-beside:not(.personal-view) #parallel-log { padding-bottom:0; }
.one-chat .delivery-layout.branch-beside:not(.personal-view) .chat-compose { margin-bottom:88px; }
/* The open window and the news stand above the message box of a branch, so people can write in both. */
.board-shell:not(.agent-wide):has(.branch-beside:not(.personal-view)) > .agent-news { bottom:calc(88px + var(--page-box,0px) + env(safe-area-inset-bottom)); }
.board-shell:not(.agent-wide):has(.branch-beside:not(.personal-view)) > .personal-pane { bottom:calc(88px + var(--page-box,0px)); height:min(640px,calc(100dvh - 108px - var(--page-box,0px))); }
.agent-size { display:none; }
.project-top .agent-size { flex:none; place-items:center; width:36px; height:36px; padding:0; border:0; border-radius:8px; }
body[data-beside] .project-top .agent-size { display:grid; }
.agent-size svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
body:not([data-wide]) .size-down, body[data-wide] .size-up { display:none; }
body[data-beside] .project-top > :not(.personal-head) { display:none !important; }
body[data-beside] .delivery-layout nav.top.project-top { box-sizing:border-box; min-height:50px; }
body[data-beside] .delivery-layout .chat-compose { width:auto; }
@media (min-width:901px) {
  .personal-open, .agent-news { z-index:31; }
  .personal-pane { position:fixed; right:20px; bottom:88px; z-index:31; display:flex; box-sizing:border-box; width:400px; height:min(640px,calc(100dvh - 108px)); overflow:hidden; border:1px solid var(--rule); border-radius:14px; background:var(--ink); box-shadow:0 12px 44px var(--panel-heavy-shadow); visibility:hidden; }
  .personal-pane.open { visibility:visible; }
  .agent-start:not([hidden]) { position:absolute; inset:0; background:var(--row); color:var(--mute); font-size:16px; }
  .agent-start strong { display:flex; align-items:center; min-height:50px; padding:0 16px; background:var(--row); color:var(--text); border-bottom:1px solid var(--rule); }
  .agent-start span { display:block; padding:16px; }
  .agent-wide .agent-start strong { min-height:56px; padding:0 18px; }
  .agent-wide .agent-start span { box-sizing:border-box; height:100%; margin-left:clamp(248px,38%,540px); border-left:1px solid var(--rule); }
  .agent-start:not([hidden]) + iframe { visibility:hidden; }
  .personal-pane iframe { flex:1; min-width:0; width:100%; height:100%; border:0; }
  /* The links of a page wrap beside the open window, so none of them is under it. */
  .board-shell:has(> .personal-pane.open) .page-facts { padding-right:400px; }
  .board-shell.agent-wide > #project-layout { display:none !important; }
  .agent-wide > .personal-pane { position:relative; inset:auto; width:auto; height:auto; min-width:0; min-height:0; border:0; border-radius:0; box-shadow:none; visibility:visible; }
}
:is(.personal-head,.voice-screen)[hidden] { display:none !important; }
.personal-head { flex:1; display:flex; align-items:center; gap:12px; min-width:0; }
.personal-head strong { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--text); }
.personal-switch { flex:none; display:flex; gap:2px; padding:2px; border:1px solid var(--rule); border-radius:8px; }
.project-top .personal-switch button { height:auto; padding:5px 14px; border:0; border-radius:6px; background:none; color:var(--mute); font:inherit; cursor:pointer; }
.project-top .personal-switch button[aria-pressed=true] { background:var(--card); color:var(--text); font-weight:600; }
.delivery-layout.proj.personal-view { display:flex !important; flex-direction:column; height:100dvh !important; }
.delivery-layout.personal-view > .left-pane { flex:none; min-height:0; }
.delivery-layout.personal-view :is(.main-pane,.project-details,.project-detail-tabs,.workspace-home-link,.project-sidebar-heading,.workspace-location,.chat-resize,.project-nav-row,.workspace-intro) { display:none !important; }
.delivery-layout.personal-view > .chat { display:flex !important; flex:1; height:auto !important; min-height:0; border:0 !important; }
.delivery-layout.voice-view > .chat > :not(.voice-screen), .delivery-layout.personal-opening:not(.voice-view) > .chat > :not(#personal-wait) { display:none !important; }
#personal-wait:not([hidden]) { display:block; padding:16px; color:var(--mute); }
.board-tree:has(.tree-personal[aria-pressed=true]) .tree-row.on { background:none; box-shadow:none; }
.voice-screen { flex:1; min-height:0; overflow:auto; display:flex; flex-direction:column; align-items:center; padding:12px 20px 20px; background:var(--ink); text-align:center; }
.voice-screen::before, .voice-screen::after { content:""; flex:1; }
.voice-shape { position:relative; flex:none; width:max(200px,min(100%,660px,calc(100dvh - 340px))); aspect-ratio:1; }
.voice-shape canvas { display:block; width:100%; height:100%; }
.voice-shape #voice-press { position:absolute; inset:0; margin:auto; display:grid; place-items:center; width:max(60px,18%); height:auto; min-height:0; aspect-ratio:1; padding:0; border:0; border-radius:50%; background:var(--text); color:var(--ink); cursor:pointer; }
#voice-press:hover { opacity:.88; } #voice-press:disabled { opacity:.45; cursor:default; }
#voice-press:focus-visible { outline:3px solid var(--done); outline-offset:4px; }
#voice-press svg { width:46%; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; }
#voice-press .voice-end { fill:currentColor; }
.voice-screen:not([data-mode=off]) .voice-mic, .voice-screen:not(:is([data-mode=listening],[data-mode=thinking])) .voice-end, .voice-screen:not([data-mode=speaking]) .voice-pause { display:none; }
.voice-screen p { margin:0; max-width:min(100%,680px); overflow-wrap:anywhere; }
.voice-screen .voice-state { font-size:calc(24px * var(--font-scale)); font-weight:600; line-height:1.3; color:var(--text); }
.voice-screen[data-mode=listening] .voice-state { color:var(--done); } .voice-screen[data-mode=speaking] .voice-state { color:var(--busy); }
.voice-screen .voice-caption { min-height:3em; margin-top:8px; font-size:calc(18px * var(--font-scale)); line-height:1.5; color:var(--soft); }
.voice-screen .voice-note { min-height:1.5em; margin-top:6px; font-size:calc(15px * var(--font-scale)); line-height:1.5; color:var(--mute); }
.voice-screen:has(.chat-image-draft) .voice-shape { width:max(180px,min(100%,660px,calc(100dvh - 430px))); }
.voice-files { flex:none; display:flex; flex-direction:column; align-items:center; gap:8px; margin-top:10px; max-width:100%; }
.voice-files .chat-image-drafts { order:-1; justify-content:center; padding:0; }
.voice-files .chat-image-drafts[hidden], .voice-files p:empty { display:none; }
.voice-files p { font-size:calc(15px * var(--font-scale)); line-height:1.5; color:var(--soft); }
.voice-files #chat-attach-image:not([hidden]) { display:grid; place-items:center; width:44px; height:44px; padding:0; border:1px solid var(--rule); border-radius:50%; background:none; color:var(--text); font-size:24px; line-height:1; cursor:pointer; }
.voice-files #chat-attach-image:hover { background:var(--card); }
.voice-files #chat-attach-image:focus-visible { outline:3px solid var(--done); outline-offset:3px; }
.voice-screen.image-drop { outline:2px dashed var(--done); outline-offset:-8px; }
.personal-view #assigned-strip, #notice-strip, #notice-open[hidden], #notice-open b[hidden] { display:none !important; }
.project-top #notice-open { position:relative; flex:none; display:grid; place-items:center; width:36px; height:36px; padding:0; border:0; border-radius:8px; }
#notice-open svg { width:21px; height:21px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
#notice-open b, #notice-strip h2 b { min-width:18px; padding:0 4px; box-sizing:border-box; border-radius:12px; font-size:12px; line-height:18px; text-align:center; background:var(--busy); color:var(--ink); }
#notice-open b { position:absolute; top:0; right:-4px; }
@media (max-width:430px) {
  .personal-head { gap:6px; }
  .project-top .personal-switch button { padding-inline:9px; }
}
/* This is the width of the conversation's own document. In the corner it is only 398px. */
@media (min-width:600px) {
  .delivery-layout.proj.personal-view:has(> #notice-strip:not([hidden])) { display:grid !important; grid-template-columns:clamp(248px,38%,540px) minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); }
  .personal-view > .left-pane { grid-column:1 / -1; }
  .personal-view > #notice-strip:not([hidden]) { display:flex !important; flex-direction:column; min-width:0; overflow:auto; overscroll-behavior:contain; padding:0 14px 16px; border-right:1px solid var(--rule); background:var(--row); }
  .personal-view > .chat { min-width:0; }
  .personal-view #notice-open { display:none; }
}
/* Home puts the column headings over their own content. The phone switches views without replacing either. */
body[data-home] .agent-size, .stream-chat {display:none !important}
body[data-home] #notice-strip {background:var(--row);padding:0 18px 18px;min-height:0;overflow:auto}
body[data-home] #notice-strip header {padding:14px 0;gap:12px}
body[data-home] #notice-strip .notice-items {gap:10px}
body[data-home] #notice-strip .notice-row {position:relative;padding:14px 16px;gap:7px;border-radius:10px}
body[data-home] #notice-strip .notice-row[data-kind=decision],body[data-home] #notice-strip .notice-row[data-kind=assigned]{border-left:3px solid var(--busy)}
body[data-home] #notice-strip .notice-row strong{font-size:.9em;color:var(--soft)}
body[data-home] #notice-strip .notice-row.new strong{color:var(--text)}
body[data-home] #notice-strip .notice-row span {font-size:1.04em;line-height:1.45;color:var(--text)}
body[data-home] #notice-strip .notice-row small{order:1;font-size:.84em}
.stream-filter {display:flex;flex-basis:100%;gap:4px;flex-wrap:wrap}
.stream-filter button, .stream-chat {height:auto;color:var(--soft);font:inherit;border:1px solid transparent;border-radius:7px;padding:5px 9px;background:none;cursor:pointer}
.stream-filter button:is(:hover,[aria-pressed=true]),.stream-chat {background:var(--ink);border-color:var(--rule);color:var(--text)}
@media (min-width:600px) {
  body[data-home] .delivery-layout.proj.personal-view:has(> #notice-strip:not([hidden])) {grid-template-columns:minmax(248px,44%) minmax(0,1fr)}
  body[data-home] .personal-view > .left-pane {grid-column:2;grid-row:1}
  body[data-home] .personal-view > #notice-strip {grid-column:1;grid-row:1 / 3}
  body[data-home] .personal-view > .chat {grid-column:2;grid-row:2}
}
@media (max-width:599px) {
  body[data-home]:not(.stream-chat-open) .personal-view:has(> #notice-strip:not([hidden])) > :is(.left-pane,.chat) {display:none !important}
  body[data-home]:not(.stream-chat-open) .personal-view > #notice-strip:not([hidden]) {display:block !important;flex:1}
  body[data-home] .stream-chat {display:block !important;position:sticky;top:10px;float:right;z-index:2;background:var(--text);color:var(--ink)}
  body[data-home] #notice-strip .notice-all {margin-right:62px}
}
#notice-strip > div { flex:none; min-width:0; }
#notice-strip > div:has(> header) { display:contents; }
#notice-reports .ex { margin-top:10px; padding:12px; border:1px solid var(--rule); border-radius:7px; background:var(--ink); }
#notice-reports .agent-turn-activity button[data-chat-turn] { font-size:.85em; text-align:left; white-space:normal; }
#notice-reports .agent-turn-activity time { white-space:nowrap; }
#notice-reports .board-event .turn-head, #notice-reports .agent-event small { display:none; }
#notice-reports .agent-event { background:none; border:0; padding:0; font-weight:600; }
#notice-strip:has(#notice-reports .ex) .notice-items > p { display:none; }
#notice-strip header { position:sticky; top:0; z-index:1; display:flex; align-items:center; flex-wrap:wrap; gap:4px 10px; padding:12px 0; background:var(--row); }
#notice-strip h2 { display:flex; align-items:center; gap:8px; margin:0; font-size:1.05em; }
#notice-strip p { margin:6px 0; color:var(--mute); }
#notice-strip .notice-row, .agent-news .notice-row { grid-template-columns:minmax(0,1fr); }
#notice-strip .notice-row { background:var(--ink); padding:12px; gap:5px; }
#notice-strip .notice-row:hover, .notice-list .notice-row:hover { border-color:var(--soft); }
#notice-strip .notice-row small, .agent-news .notice-row small { overflow-wrap:anywhere; }
#notice-strip .notice-row span { white-space:normal; overflow-wrap:anywhere; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4; }
#notice-strip .notice-row.asked span, .notice-list .notice-row.asked span { display:block; }
.notice-row { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 12px; padding:8px 10px; border:1px solid var(--rule); border-radius:7px; background:var(--row); color:var(--text); text-decoration:none; }
.notice-row strong { font-weight:500; overflow-wrap:anywhere; } .notice-row.new strong { font-weight:700; } .notice-row small { color:var(--mute); }
.notice-row span { grid-column:1 / -1; color:var(--soft); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.notice-row.asked span { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:5; white-space:normal; overflow-wrap:anywhere; }
.notice-all { margin-left:auto; height:auto; min-height:32px; padding:4px 10px; border:0; background:none; color:var(--soft); font:inherit; text-decoration:underline; text-underline-offset:3px; cursor:pointer; }
.notice-list { width:min(640px,calc(100vw - 24px)); max-height:min(760px,calc(100dvh - 24px)); padding:18px; border:1px solid var(--rule); border-radius:10px; background:var(--ink); color:var(--text); overflow:auto; }
.notice-list header { display:flex; align-items:center; justify-content:space-between; gap:12px; } .notice-list h2 { margin:0; font-size:1.2em; }
.notice-tools { display:flex; flex-wrap:wrap; gap:8px; margin:12px 0; } .notice-items { display:flex; flex-direction:column; gap:6px; }
.notice-list fieldset { margin:18px 0 0; padding:0; border:0; } .notice-list legend { padding:0; font-weight:600; } .notice-list label { display:flex; align-items:center; gap:8px; min-height:36px; } .notice-list fieldset p { margin:6px 0 0; color:var(--soft); }
.notice-list label { justify-content:flex-start; color:var(--text); } .notice-list label input { flex:none; width:18px; min-width:0; height:18px; min-height:0; margin:0; }
@media (max-width:600px) { .notice-row { grid-template-columns:minmax(0,1fr); } }
.letter-items { display:flex; flex-direction:column; gap:8px; margin:14px 0; } .letter { align-self:flex-start; display:flex; flex-direction:column; align-items:flex-start; gap:6px; max-width:88%; box-sizing:border-box; padding:8px 12px; border:1px solid var(--rule); border-radius:10px; overflow-wrap:anywhere; }
.letter.mine { align-self:flex-end; background:var(--row); } .letter small { color:var(--mute); } .letter p { margin:0; white-space:pre-wrap; }
.letter-document { height:auto; min-height:36px; text-align:start; white-space:normal; } .letter-task { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
#mention-list { margin:6px 10px 0; border:1px solid var(--rule); border-radius:7px; background:var(--ink); overflow:auto; max-height:200px; }
#mention-list [role=option] { padding:8px 10px; cursor:pointer; } #mention-list [aria-selected=true] { background:var(--card); font-weight:600; }
`;
