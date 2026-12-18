import { clientEntry } from './client-entry.ts';
import { HEAD } from './projects-page.ts';
import { appHead } from './turn-notify-client.ts';

const CSS = `
body.ws-home { height:100vh; height:100dvh; display:flex; flex-direction:column; overflow:hidden; margin:0; }
nav.ws-top { display:flex; align-items:center; gap:16px; padding:8px 18px; border-bottom:1px solid var(--rule); }
nav.ws-top a { color:var(--soft); text-decoration:none; } nav.ws-top a:hover { color:var(--text); }
nav.ws-top .grow { flex:1; }
#ws-switch { font:inherit; font-weight:600; color:var(--text); background:transparent; border:1px solid var(--rule); border-radius:6px; padding:4px 8px; max-width:240px; }
nav.ws-top #ws-new { border:1px solid var(--rule); border-radius:6px; padding:4px 12px; color:var(--text); }
.ws-layout { flex:1; min-height:0; display:grid; grid-template-columns:300px minmax(0,1fr); }
.ws-side { overflow:auto; padding:18px 16px; border-right:1px solid var(--rule); }
.ws-brief h1 { font-size:1.25em; margin:0 0 4px; } .ws-brief p { margin:0; color:var(--mute); font-size:.9em; }
.ws-label { font-size:.75em; color:var(--mute); text-transform:uppercase; letter-spacing:.08em; margin:20px 0 8px; font-weight:600; }
.ws-project { position:relative; padding:9px 12px; margin:0 0 8px; border:1px solid var(--rule); border-radius:8px; background:var(--row); }
.ws-project:hover { border-color:var(--soft); }
.ws-head { display:flex; align-items:center; gap:8px; }
.ws-open { flex:1; min-width:0; color:var(--text); text-decoration:none; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ws-open::after { content:''; position:absolute; inset:0; }
.ws-result { position:relative; z-index:1; font-size:.8em; color:var(--soft); text-decoration:none; white-space:nowrap; } .ws-result:hover { color:var(--text); }
.dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--rule); flex:none; }
.dot.running { background:var(--busy, #e0a030); box-shadow:0 0 6px var(--busy, #e0a030); }
.ws-counts { display:flex; gap:8px; margin:3px 0 0 16px; font-size:.8em; color:var(--mute); } .ws-counts .bad { color:var(--bad, #d66); }
.ws-purpose { margin:3px 0 0 16px; color:var(--mute); font-size:.84em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ws-mute { color:var(--mute); }
.ws-chat { min-height:0; min-width:0; display:flex; flex-direction:column; }
.ws-feed { flex:1; overflow:auto; padding:22px max(20px, calc((100% - 760px) / 2)) 8px; }
.ws-turn { margin:0 0 30px; }
.ws-meta { display:flex; justify-content:flex-end; gap:8px; font-size:.78em; color:var(--mute); margin:0 4px 4px; }
.ws-meta a { color:var(--soft); text-decoration:none; font-weight:600; } .ws-meta a:hover { color:var(--text); }
.ws-ask { margin-left:auto; max-width:80%; width:fit-content; background:var(--row); border:1px solid var(--rule); border-radius:12px 12px 3px 12px; padding:8px 12px; }
.ws-ask p { margin:0; white-space:pre-wrap; overflow-wrap:anywhere; }
.ws-answer { margin-top:12px; overflow-wrap:anywhere; }
.ws-answer.working { color:var(--mute); font-size:.9em; display:flex; align-items:center; gap:8px; } .ws-answer.working a { color:var(--soft); }
.ws-answer.bad { color:var(--bad, #d66); }
.ws-answer.clip { max-height:10em; overflow:hidden; -webkit-mask-image:linear-gradient(#000 55%, transparent); mask-image:linear-gradient(#000 55%, transparent); }
.ws-answer.md > :first-child { margin-top:0; } .ws-answer.md > :last-child { margin-bottom:0; } .ws-answer.md pre { overflow:auto; } .ws-answer.md table { border-collapse:collapse; } .ws-answer.md :is(td,th) { border:1px solid var(--rule); padding:3px 8px; }
.ws-more { background:none; border:0; padding:4px 0 0; color:var(--soft); cursor:pointer; font:inherit; font-size:.85em; } .ws-more:hover { color:var(--text); }
.ws-empty { color:var(--mute); text-align:center; margin-top:22vh; }
.ws-compose { padding:6px max(20px, calc((100% - 760px) / 2)) 18px; }
.ws-box { border:1px solid var(--rule); border-radius:12px; background:var(--row); padding:8px 10px 6px; } .ws-box:focus-within { border-color:var(--soft); }
.ws-box textarea { display:block; width:100%; box-sizing:border-box; font:inherit; color:var(--text); background:transparent; border:0; outline:0; resize:none; min-height:44px; padding:2px; }
.ws-compose-row { display:flex; align-items:center; gap:10px; margin-top:4px; }
.ws-compose-row select { font:inherit; font-size:.85em; color:var(--soft); background:transparent; border:1px solid var(--rule); border-radius:6px; padding:2px 6px; max-width:240px; }
.ws-compose-row output { flex:1; min-width:0; color:var(--mute); font-size:.85em; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; } .ws-compose-row output.bad { color:var(--bad, #d66); }
.ws-send { font:inherit; font-size:.9em; padding:4px 14px; border-radius:6px; border:1px solid var(--soft); background:transparent; color:var(--text); cursor:pointer; } .ws-send:disabled { opacity:.5; }
@media (max-width:760px) {
  nav.ws-top { padding:8px 12px; gap:10px; } nav.ws-top .ws-stats { display:none; }
  .ws-layout { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); }
  .ws-side { overflow:visible; border-right:0; border-bottom:1px solid var(--rule); padding:10px 12px; }
  .ws-brief, .ws-label { display:none; }
  .ws-list { display:flex; gap:8px; overflow-x:auto; } .ws-project { flex:0 0 170px; margin:0; } .ws-purpose { display:none; }
  .ws-feed { padding:14px 12px 6px; } .ws-compose { padding:6px 12px 12px; } .ws-ask { max-width:90%; }
}
`;

/** Owner 18 Dec: the page a workspace opens on: its projects, New project, and one chat in the middle whose every message goes to the project it is about. */
export function workspaceHomePage(ray: string, token = ''): string {
  const name = ray.replace(/[^a-z0-9.-]/gi, '');
  return `${HEAD(name + ' · workspace', appHead(name))}<body class='ws-home'><style>${CSS}</style>
<nav class='top ws-top'><select id='ws-switch' aria-label='Switch workspace'><option>${name}</option></select><span class='grow'></span><a class='ws-stats' href='/board/stats'>Statistics</a><a id='ws-new' href='/board/p/${name}?new=1'>+ New project</a></nav>
<div class='ws-layout'><aside class='ws-side'><section id='ws-brief' class='ws-brief'></section><h2 class='ws-label'>Projects</h2><div id='ws-projects'><p class='ws-mute'>Loading…</p></div></aside>
<main class='ws-chat'><div id='ws-feed' class='ws-feed' aria-live='polite'></div>
<form id='ws-compose' class='ws-compose'><div class='ws-box'><textarea id="workspace-chat" name='text' rows='2' placeholder='What should be done? It goes to the project it is about.' aria-label='Message'></textarea>
<div class='ws-compose-row'><select name='target' aria-label='Project'><option value=''>Auto: the project it is about</option></select><output id='ws-note' aria-live='polite'></output><button type='submit' class='ws-send'>Send</button></div></div></form></main></div>
${clientEntry('workspace-home', { ray: name, token })}</body></html>`;
}
