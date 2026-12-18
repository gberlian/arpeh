import { clientEntry } from './client-entry.ts';
import { HEAD } from './projects-page.ts';
import { appHead } from './turn-notify-client.ts';

const CSS = `
body.ws-home { height:100vh; display:flex; flex-direction:column; overflow:hidden; margin:0; }
.ws-top { display:flex; align-items:center; gap:14px; padding:10px 18px; border-bottom:1px solid var(--rule); background:var(--row); }
.ws-top a { color:var(--soft); text-decoration:none; } .ws-top a:hover { color:var(--text); }
.ws-top select, .ws-compose select { font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:4px; padding:3px 6px; max-width:260px; }
.ws-top .grow { flex:1; }
.ws-top #ws-new { border:1px solid var(--rule); border-radius:4px; padding:3px 10px; color:var(--text); }
.ws-layout { flex:1; min-height:0; display:grid; grid-template-columns:minmax(260px,340px) 1fr; }
.ws-side { overflow:auto; padding:16px 18px; border-right:1px solid var(--rule); }
.ws-brief h1 { font-size:1.4em; margin:0 0 4px; } .ws-brief p { margin:0 0 10px; color:var(--soft); }
.ws-side h2 { font-size:.85em; color:var(--mute); text-transform:uppercase; letter-spacing:.06em; margin:16px 0 4px; }
.ws-project { padding:10px 0; border-bottom:1px solid var(--rule); }
.ws-open { display:flex; align-items:center; gap:8px; text-decoration:none; font-size:1.08em; }
.ws-open .dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--dim, #666); flex:none; }
.ws-open .dot.running { background:var(--busy, #e0a030); box-shadow:0 0 6px var(--busy, #e0a030); }
.ws-counts { display:flex; gap:10px; margin-top:3px; font-size:.9em; color:var(--mute); } .ws-counts i { font-style:normal; } .ws-counts .bad { color:var(--bad, #d66); }
.ws-purpose { margin:4px 0 0; color:var(--soft); font-size:.92em; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
.ws-links { display:flex; gap:12px; align-items:center; margin-top:6px; font-size:.92em; } .ws-links a { color:var(--soft); } .ws-links button { padding:1px 8px; }
.ws-chat { min-height:0; display:flex; flex-direction:column; }
.ws-feed { flex:1; overflow:auto; padding:18px max(18px, calc((100% - 820px) / 2)); }
.ws-turn { margin:0 0 24px; }
.ws-ask { margin-left:auto; max-width:82%; width:fit-content; background:var(--row); border:1px solid var(--rule); border-radius:10px; padding:8px 12px; }
.ws-ask header { font-size:.85em; color:var(--mute); } .ws-ask header a { color:var(--soft); } .ws-ask time { margin-left:8px; }
.ws-ask p { margin:4px 0 0; white-space:pre-wrap; overflow-wrap:anywhere; }
.ws-answer { margin-top:10px; overflow-wrap:anywhere; } .ws-answer.working { color:var(--mute); } .ws-answer.bad { color:var(--bad, #d66); }
.ws-answer.md > :first-child { margin-top:0; } .ws-answer.md pre { overflow:auto; } .ws-answer.md table { border-collapse:collapse; } .ws-answer.md :is(td,th) { border:1px solid var(--rule); padding:3px 8px; }
.ws-empty { color:var(--mute); text-align:center; margin-top:20vh; }
.ws-compose { padding:10px max(18px, calc((100% - 820px) / 2)) 16px; border-top:1px solid var(--rule); }
.ws-compose textarea { width:100%; box-sizing:border-box; font:inherit; color:var(--text); background:var(--ink); border:1px solid var(--rule); border-radius:8px; padding:10px; resize:vertical; min-height:64px; }
.ws-compose-row { display:flex; align-items:center; gap:10px; margin-top:8px; } .ws-compose-row output { flex:1; color:var(--mute); font-size:.92em; } .ws-compose-row output.bad { color:var(--bad, #d66); }
@media (max-width:760px) { body.ws-home { height:auto; overflow:auto; } .ws-layout { grid-template-columns:1fr; } .ws-side { border-right:0; } .ws-feed { max-height:60vh; } }
`;

/** Owner 18 Dec: the page a workspace opens on: its projects, New project, and one chat in the middle whose every message goes to the project it is about. */
export function workspaceHomePage(ray: string, token = ''): string {
  const name = ray.replace(/[^a-z0-9.-]/gi, '');
  return `${HEAD(name + ' · workspace', appHead(name))}<body class='ws-home'><style>${CSS}</style>
<header class='ws-top'><a href='/board/projects'>All workspaces</a><select id='ws-switch' aria-label='Switch workspace'><option>${name}</option></select><span class='grow'></span><a id='ws-new' href='/board/p/${name}?new=1'>New project</a></header>
<div class='ws-layout'><aside class='ws-side'><section id='ws-brief' class='ws-brief'></section><h2>Projects</h2><div id='ws-projects'><p class='mute'>Loading…</p></div></aside>
<main class='ws-chat'><div id='ws-feed' class='ws-feed' aria-live='polite'></div>
<form id='ws-compose' class='ws-compose'><textarea id="workspace-chat" name='text' rows='3' placeholder='What should be done? Each message goes to the project it is about.' aria-label='Message'></textarea>
<div class='ws-compose-row'><label>To <select name='target' aria-label='Project'><option value=''>The project it is about</option></select></label><output id='ws-note' aria-live='polite'></output><button type='submit'>Send</button></div></form></main></div>
${clientEntry('workspace-home', { ray: name, token })}</body></html>`;
}
