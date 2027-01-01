export const TREE_CSS = `
/* Owner 26 Dec: one tree on the left and one pane on the right, on every screen; on a phone the tree is a drawer. */
.board-shell { display:grid; grid-template-columns:290px minmax(0,1fr); height:100dvh; }
.board-shell.tree-closed { grid-template-columns:minmax(0,1fr); }
.board-shell.tree-closed > .board-tree, .tree-veil { display:none; }
.board-tree { display:flex; flex-direction:column; min-width:0; min-height:0; background:var(--row); border-right:1px solid var(--rule); font-size:max(14px,calc(14px * var(--font-scale))); }
.board-tree .tree-personal { flex:none; height:auto; margin:10px 10px 0; padding:8px 10px; border:1px solid var(--rule); border-radius:7px; background:var(--row); color:var(--text); font:inherit; font-weight:600; text-align:start; cursor:pointer; }
.board-tree .tree-personal[aria-pressed=true] { border-color:var(--text); }
.tree-search { display:flex; flex:none; gap:6px; margin:10px 10px 6px; }
.tree-search button { flex:none; padding:6px 9px; background:var(--card); border:1px solid var(--rule); border-radius:6px; color:var(--text); cursor:pointer; font:inherit; }
.tree-search button:hover { background:var(--hover); }
.tree-find { flex:1; margin:0; min-width:0; padding:7px 10px; font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:6px; }
.tree-list { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; padding:2px 6px 16px; }
/* Without New workspace below it, the list ends above the arrow button, so no unread count is covered. */
.tree-list:last-child { margin-bottom:44px; }
.tree-list .mute { margin:10px; }
.tree-row { display:flex; align-items:center; border-radius:6px; }
.tree-level-2 { padding-left:14px; } .tree-level-3 { padding-left:30px; }
.tree-row:hover { background:var(--hover); } .tree-row.on { background:var(--card); box-shadow:inset 0 0 0 1px var(--rule); }
.tree-row > :is(.tree-arrow,.tree-gap) { flex:none; width:22px; padding:0; border:0; background:none; color:var(--mute); font:inherit; cursor:pointer; align-self:stretch; }
.tree-level-3 > .tree-gap { width:4px; }
.tree-row > a { flex:1; min-width:0; display:flex; align-items:center; gap:7px; padding:6px 8px 6px 2px; color:var(--soft); font:inherit; text-align:left; text-decoration:none; background:none; border:0; cursor:pointer; }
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
  .tree-find { font-size:16px; } .tree-row > a { padding-block:10px; } .tree-row > .tree-arrow { width:32px; }
  .delivery-layout #pick-btn { font-size:20px; padding:6px 10px; }
  .board-shell #pick-btn[data-unread]::after { display:inline-block; }
  .delivery-layout .project-top .workspace-home-link { max-width:34%; order:0 !important; font-size:inherit !important; padding:0 !important; }
}
@media (max-width:900px) and (prefers-reduced-motion:reduce) { .board-shell.tree-open > .board-tree { transition:none; } }
`;
