export const DIRECTORY_CSS = `
#workspace-directory { max-width:1440px; margin:0 auto; padding:22px clamp(16px,3vw,46px) 100px; font-size:max(15px,1em); overflow-wrap:anywhere; }
#workspace-directory header, #workspace-directory h2, #workspace-directory h3 { display:flex; flex-wrap:wrap; gap:5px 10px; align-items:center; }
#workspace-directory header { justify-content:space-between; }
#workspace-directory :is(h1,h2,h3,h4,p) { margin:0; line-height:1.35; }
#workspace-directory h1 { font-size:1.8em; letter-spacing:-.025em; }
#workspace-directory :is(small,p,h4) { color:var(--soft); font-size:.94rem; font-weight:400; }
#workspace-directory a { color:inherit; text-decoration:none; text-underline-offset:3px; }
#workspace-directory a:is(:hover,:focus-visible) { text-decoration:underline; }
.directory-tools { display:flex; gap:8px; padding:14px 0; background:var(--ink); position:sticky; top:0; z-index:1; }
.directory-tools :is(button,input) { padding:8px 12px; background:var(--row); color:var(--text); border:1px solid var(--rule); border-radius:8px; font:inherit; }
.directory-tools input { flex:1; min-width:0; font-size:max(16px,1em); }
.directory-tools button:hover { background:var(--hover); }
#workspace-directory section { margin:12px 0 24px; border:1px solid var(--rule); border-radius:12px; background:var(--row); }
#workspace-directory h2 { padding:12px 16px; font-size:1.26em; background:color-mix(in srgb,var(--text) 4%,transparent); border-radius:11px; }
#workspace-directory h2 small:last-child { margin-left:auto; }
#workspace-directory h3 { font-size:1.05em; align-content:start; padding:5px 0; }
#workspace-directory h4 { padding:5px 8px; font-weight:600; }
.directory-project, .directory-compact { padding:10px 16px; border-top:1px solid var(--rule); }
.directory-project { display:grid; grid-template-columns:minmax(0,21%) minmax(0,1fr); column-gap:16px; }
.directory-project h3 small:last-child { width:100%; }
.directory-project h3+div>div+div { margin-top:10px; border-top:1px solid var(--rule); padding-top:8px; }
.directory-tasks { display:grid; grid-template-columns:repeat(auto-fill,minmax(min(100%,215px),1fr)); gap:2px 8px; }
.directory-task { display:flex; align-items:center; gap:8px; padding:6px 8px; border-radius:6px; line-height:1.35; }
.directory-task:hover { background:var(--hover); }
#workspace-directory .dot { flex:none; }
#workspace-directory .directory-new { color:var(--busy); white-space:nowrap; font-weight:600; }
@media (max-width:1050px) {
  .directory-project { display:block; }
  .directory-project h3 small:last-child { width:auto; }
}
@media (max-width:600px) {
  #workspace-directory { padding:16px 12px 80px; }
  #workspace-directory h1 { font-size:1.55em; }
  #workspace-directory h2, .directory-project, .directory-compact { padding:10px 12px; }
  .directory-task { min-height:40px; padding-inline:2px; }
  .directory-tools :is(button,input) { padding:9px 8px; }
}
`;
