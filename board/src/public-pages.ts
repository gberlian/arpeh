/** Pages a visitor sees without the board: the invite a person accepts once (owner 11 Dec) and the arpeh.xyz landing page. */
const esc = (s: string) => s.replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const shell = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
:root { color-scheme:dark; } * { box-sizing:border-box; }
body { margin:0; min-height:100dvh; display:grid; place-items:center; padding:24px; background:#0d0f12; color:#e8eaed; font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif; }
main { width:min(680px,100%); } .card { width:min(420px,100%); margin:auto; padding:28px; border:1px solid #2a2f37; border-radius:14px; background:#14171c; text-align:center; }
h1 { margin:0 0 12px; font-size:clamp(30px,6vw,46px); line-height:1.1; letter-spacing:-.02em; } .card h1 { font-size:24px; }
p { margin:0 0 14px; color:#a9b0ba; } .eyebrow { color:#6fd39a; font-weight:600; letter-spacing:.08em; text-transform:uppercase; font-size:13px; }
ul { margin:22px 0; padding:0; list-style:none; display:grid; gap:10px; } li { padding:12px 14px; border:1px solid #2a2f37; border-radius:10px; background:#14171c; color:#c9ced6; } b { color:#e8eaed; }
.go { display:inline-block; border:0; border-radius:9px; padding:11px 22px; background:#6fd39a; color:#0d0f12; font:inherit; font-weight:700; text-decoration:none; cursor:pointer; } .go:hover { background:#8be0b0; }
small { display:block; margin-top:14px; color:#7d8590; }
</style></head><body>${body}</body></html>`;

export function joinPage(invite: { name: string; workspace: string } | null): string {
  if (!invite) return shell("Invite", `<main class="card"><h1>This invite is no longer valid</h1><p>An invite link works once. It was already accepted on another device, or it was replaced or removed.</p><p>Ask the workspace owner for a new link.</p></main>`);
  return shell("Invite to " + invite.workspace, `<main class="card"><p class="eyebrow">ARPEH</p><h1>Join ${esc(invite.workspace)}</h1><p>You are invited as <b>${esc(invite.name)}</b>. You will see this workspace's board, can write to its agents and answer its decisions. Your messages are shown under your name.</p><form method="post"><button class="go" type="submit">Accept invite</button></form><small>The link works once and signs in this browser only.</small></main>`);
}

export const GITHUB_URL = "https://github.com/gberlian/apetown";
export function landingPage(): string {
  return shell("ARPEH: lead AI agents with clarity", `<main><p class="eyebrow">ARPEH</p><h1>Describe the vision. Lead agents to deliver it.</h1><p>ARPEH (Agentic Results-driven Purpose-oriented Execution Harness) is a board that runs on your own computer. You write what a workspace is for; every project in it gets its own agent, repository, requirements and result.</p><ul><li><b>Requirements with checks.</b> Each requirement has a command that proves it, so passing and failing are facts, not claims.</li><li><b>Decisions that never block.</b> Agents take the option they recommend, keep working and record the alternatives for you to answer later.</li><li><b>Your own subscription.</b> Agents run on your Claude or ChatGPT plan, with no API key.</li><li><b>Shared with people.</b> Invite someone by link to read a workspace, write to its agents and answer decisions under their name.</li></ul><a class="go" href="${GITHUB_URL}">View on GitHub</a><small>Open source. Runs locally with Bun.</small></main>`);
}
/** Owner 11 Dec: the board's public address is the host's own board for invited people, never the landing page. */
export function boardGatePage(): string {
  return shell("ARPEH board", `<main class="card"><p class="eyebrow">ARPEH</p><h1>Private board</h1><p>Open your invite link to sign in on this device.</p></main>`);
}
