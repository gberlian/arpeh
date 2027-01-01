/** Every project shows a result page from day one (owner 7 Dec; "Result", not "Summary", owner 8 Dec). Until the project's agent writes its own
 * .apetown/index.html, the board serves this starter in its place: the project's title, its result line, the
 * requirement cards with their last check state, a frame for each live app, and the repository's
 * files. It is generated on each request, so it always shows the current states, and nothing is written into the
 * repository (an untracked file there would stop the agent's work from being integrated).
 *
 * The board shows summary pages as its own origin (OUTCOME_POLICY): a framed site that only allows the board as its
 * parent (frame-ancestors), such as apetown.space, then loads inside them. The starter's status line is filled on load
 * from the project's status endpoint (project-status.ts), the same way a project's own page can do it. */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { boardTasks, taskColumn, type BoardTask } from "./board-tasks.ts";
import {
  OUTCOME_PAGE,
  OUTCOME_POLICY,
  getBoardProject,
  projectCodeRepository,
  projectPreviewAddresses,
  repositoryPreviews,
} from "./delivery-projects.ts";
import { compileResultModule, STARTER_RESULT_JSX } from "./result-jsx.ts";

const esc = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );

function state(task: BoardTask & { checking?: boolean }) {
  return taskColumn(task);
}

/** What the starter shows; its hash is the page's version, so the board reloads the frame only when this changes. */
function starterModel(root: string, ray: string, id: string, host: string) {
  const project = getBoardProject(root, ray, id);
  const tasks = boardTasks(root, ray, id);
  const services = projectPreviewAddresses(root, ray, id, host || undefined);
  const repo = projectCodeRepository(root, ray, id);
  const files = repo
    ? repositoryPreviews(repo)
        .map((file) => file.name)
        // Owner 31 Dec: documents belong to the workspace, not to the project.
        .filter(
          (name) =>
            name !== OUTCOME_PAGE && !/[.](md|markdown|txt|csv)$/i.test(name),
        )
    : [];
  return {
    title: project.title,
    result: project.expectations?.[0] ?? "",
    purpose: project.purpose ?? "",
    cards: tasks.map((task) => ({
      text: task.text,
      state: state(task),
      at: (task.runs?.at(-1) ?? task.verdict)?.at,
    })),
    services,
    files,
  };
}

export function starterVersion(
  root: string,
  ray: string,
  id: string,
  host = "",
) {
  return (
    "s" +
    createHash("sha1")
      .update(JSON.stringify(starterModel(root, ray, id, host)))
      .digest("hex")
      .slice(0, 12)
  );
}

let starterModule: string | undefined;
export function starterOutcomeModule() {
  starterModule ??= compileResultModule(STARTER_RESULT_JSX);
  return new Response(starterModule, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Content-Security-Policy": OUTCOME_POLICY,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

/** An existing branch without a custom page gets its own measurements, without creating files or starting an agent. */
let branchModule: string | undefined;
export function starterBranchSource() {
  return readFileSync(
    new URL("./templates/branch.tsx", import.meta.url),
    "utf8",
  );
}
export function branchRunData(task: BoardTask) {
  return (task.runs ?? (task.verdict ? [task.verdict] : [])).map(
    ({ at, exit, ms }) => ({ at, exit, ms }),
  );
}
export function starterBranchModule(task: BoardTask) {
  branchModule ??= compileResultModule(starterBranchSource());
  const runs = branchRunData(task);
  return new Response(
    `const initialRuns = ${JSON.stringify(runs)};\n` + branchModule,
    {
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "Content-Security-Policy": OUTCOME_POLICY,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    },
  );
}

/** The page around an artifact that is only an index.tsx. */
export function artifactShell() {
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><style>:root{color-scheme:light dark}body{margin:0;padding:20px;font:15px/1.5 system-ui,sans-serif}</style></head><body><main id="app"></main><script type="module" src="./index.tsx"></script></body></html>',
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": OUTCOME_POLICY,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
      },
    },
  );
}

export function starterOutcomePage(
  root: string,
  ray: string,
  id: string,
  host = "",
) {
  const m = starterModel(root, ray, id, host);
  const base =
    "/api/rays/" +
    encodeURIComponent(ray) +
    "/projects/" +
    encodeURIComponent(id) +
    "/preview/";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(m.title)}</title>
<style>
:root { color-scheme: light dark; --text:#1b1b1b; --mute:#6b6b6b; --rule:#e2e2e2; --pass:#1f7a3d; --fail:#b3261e; }
@media (prefers-color-scheme: dark) { :root { --text:#e8e8e8; --mute:#9a9a9a; --rule:#333; --pass:#6cc58a; --fail:#ff8a80; } }
body { margin:0; padding:20px clamp(14px,3vw,28px) 32px; font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; color:var(--text); background:transparent; }
h1 { font-size:22px; line-height:1.25; margin:0 0 6px; }
h2 { font-size:15px; margin:22px 0 6px; }
p { margin:0 0 4px; max-width:72ch; }
.mute { color:var(--mute); }
ul { list-style:none; margin:0; padding:0; border-top:1px solid var(--rule); }
li { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:4px 14px; padding:8px 0; border-bottom:1px solid var(--rule); }
li small { color:var(--mute); font-variant-numeric:tabular-nums; }
.pass { color:var(--pass); } .fail { color:var(--fail); } .wait { color:var(--mute); }
a { color:inherit; text-underline-offset:3px; }
dl#status { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:3px 14px; margin:14px 0 0; }
dl#status:empty { display:none; } dl#status dt { color:var(--mute); } dl#status dd { margin:0; min-width:0; overflow-wrap:anywhere; }
</style></head><body><main id="app">
<h1>${esc(m.title)}</h1>
${m.result ? `<p>${esc(m.result)}</p>` : ""}${m.purpose ? `<p class="mute">${esc(m.purpose)}</p>` : ""}
<dl id="status"></dl>

${m.services.length ? `<h2>Services</h2><ul>${m.services.map((service) => `<li><a href="${esc(service.url)}" target="_blank" rel="noopener noreferrer">${esc(service.label)} ↗</a><small>${esc(service.url)}</small></li>`).join("")}</ul>` : ""}
${
  m.files.length
    ? `<h2>Files</h2><ul>${m.files
        .map(
          (name) =>
            `<li><a href="${esc(base + name.split("/").map(encodeURIComponent).join("/"))}" target="_blank" rel="noopener">${esc(name)}</a></li>`,
        )
        .join("")}</ul>`
    : ""
}
</main><script type="module" src="./index.tsx"></script></body></html>
`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": OUTCOME_POLICY,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
