import { projectRays, isHiddenProject } from "../projects.ts";
import { listTasks, orphanTasks, servedRoles } from "./tasks.ts";
/** The board state every turn starts from (SPEC "Every message starts from the board"): deterministic text, so the
 * same board gives byte-identical context and the provider's prompt cache hits. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { projectDirs } from "../repos-tab.ts";
import { harnessDir } from "./inbox.ts";
import { readRoles } from "./roles.ts";
import { skillsContext } from "./skills.ts";
import { servicesLine, CHECK_GUIDE } from "./check-context.ts";

function rolesText(root: string): string {
  try { return Object.entries(readRoles(root)).map(([k, v]) => `- ${k}: ${v.provider === "external" ? `external worker (${v.workers.join(", ")})` : `built-in executor, ${v.provider} ${v.model}`}`).join("\n") || "none"; }
  catch (e) { return `roles.json is invalid: ${e instanceof Error ? e.message : e}`; }
}

const read = (f: string, max = 40_000) => { try { const t = readFileSync(f, "utf8"); return t.length > max ? t.slice(0, max) + "\n…(cut)" : t; } catch { return ""; } };

function newest(dir: string, re: RegExp): string | null {
  try { const f = readdirSync(dir).filter((n) => re.test(n)).sort().at(-1); return f ? path.join(dir, f) : null; } catch { return null; }
}

/** The current answer only; a long one says that it is shortened and how to read it. */
function shortAnswer(id: string, saved: Record<string, unknown>): string {
  const { earlier: _earlier, at: _at, ...current } = saved, text = JSON.stringify(current.answers ?? current.answer ?? current);
  return text.length > 200 ? `${text.slice(0, 200)}… (shortened; decision_answer_read ${id} gives it in full)` : text;
}
function pendingDecisions(root: string): string {
  const dir = path.join(root, "decisions", "pending");
  if (!existsSync(dir)) return "none";
  // 2 Dec: a decision whose answer file exists is ANSWERED even while it still sits in pending/ (the owner answered the
  // Ship v1 plan on 1 Dec and the agent kept telling him it was waiting on him).
  const files = readdirSync(dir);
  const rows: string[] = [], answered: string[] = [];
  for (const f of files.filter((f) => f.endsWith(".json") && !f.endsWith(".answer.json")).sort()) {
    const id = f.slice(0, -5), has = files.includes(`${id}.answer.json`);
    let line = `- ${id}`;
    try {
      const d = JSON.parse(readFileSync(path.join(dir, f), "utf8")); line = `- ${d.id ?? id}: ${d.title ?? ""}`;
      if (has) { const a = JSON.parse(readFileSync(path.join(dir, `${id}.answer.json`), "utf8")); line += ` -> answered ${String(a.at ?? "").slice(0, 10)}: ${shortAnswer(id, a)}`; }
    } catch {}
    (has ? answered : rows).push(line);
  }
  const out = [rows.length ? rows.join("\n") : "none waiting on the owner"];
  if (answered.length) out.push(`Already answered by the owner (act on these; never say they wait on him):\n${answered.join("\n")}`);
  return out.join("\n");
}

/** Owner 1 Dec: the harness remembers through one status document it rewrites every turn, not a window of past turns. */
export const statusFile = (raysRoot: string, ray: string) => path.join(raysRoot, ray, ".board", "status.md");

function lastTurns(raysRoot: string, ray: string, n = 5): string {
  const f = path.join(harnessDir(raysRoot, ray), "turns.jsonl");
  if (!existsSync(f)) return "none yet";
  const rows = readFileSync(f, "utf8").split(/\r?\n/).filter(Boolean).slice(-n).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  return rows.map((t) => `- ${String(t.at).slice(0, 16).replace("T", " ")}: ${String(t.message).replace(/\s+/g, " ").slice(0, 160)} -> ${String(t.answer).replace(/\s+/g, " ").slice(0, 200)}`).join("\n") || "none yet";
}

export function boardContext(raysRoot: string, ray: string, roles: readonly string[] = servedRoles(raysRoot, ray), now = Date.now()): string {
  const root = path.join(raysRoot, ray);
  const orphans = orphanTasks(raysRoot, ray, roles, now);
  const planning = roles.length
    ? `## Task planning\nRoles a worker picks up now: ${roles.join(", ")}. Use plan_task for delegated cards in any turn; supply role, card prefix, full message, attachments, order and validate.ts. Validation must exit 0 only when the outcome is right, and must fail before the work. Use validate_task to rerun a completed card check and review the latest verdict. Apply done tasks of external roles with apply_task; built-in roles apply in place.`
    : `## Task planning\nNo worker role is available. Keep implementation cards open and surface the missing role to the owner.`;
  const waiting = orphans.length ? `\n\nNo worker has taken these planned tasks for over 10 minutes; report which role is missing and keep the cards waiting for a worker:\n${orphans.map(t => `- ${t.id}: ${t.title} (card: ${t.card})`).join("\n")}` : "";
  const resume = newest(path.join(root, "plans"), /^\d{4}-\d\d-\d\d-resume\.md$/);
  const repos = projectDirs(raysRoot, ray).map((d) => `- ${d}`).join("\n");
  const workspace = projectRays(raysRoot).filter(name => !isHiddenProject(raysRoot, name)).map(name => {
    const dir = path.join(raysRoot, name);
    const goals = read(path.join(dir, "GOALS.md"));
    const vision = goals.split("\n").find(line => line.startsWith("**Ultimate Vision:**"));
    const tasks = listTasks(raysRoot, name);
    return "- " + name + ": " + (vision?.slice("**Ultimate Vision:**".length).trim() || "No vision recorded")
      + " | roles: " + (servedRoles(raysRoot, name).join(", ") || "none")
      + " | tasks: " + (tasks.map(task => task.title + " (" + task.status + ")").join(", ") || "none");
  }).join("\n");
  return [
    `# Project ${ray}`,
    `## Workspace overview\n${workspace || "No projects"}\nCoordinate work across projects through note_to_project. Assign cards in the current project with plan_task.`,
    `Folder: ${root}\nRepos you may work in:\n${repos}`,
    `## README.md\n${read(path.join(root, "README.md"), 12_000)}`,
    `## GOALS.md\n${read(path.join(root, "GOALS.md"))}`,
    resume ? `## Newest resume note (${path.basename(resume)})\n${read(resume, 12_000)}` : "## Resume note\nnone yet",
    `## Decisions waiting for the owner\n${pendingDecisions(root)}`,
    `## Worker tasks\n${listTasks(raysRoot,ray).map(t=>`${t.id}: ${t.title} (${t.role}, ${t.status}${t.recheck ? ", latest rerun " + (t.recheck.exit === 0 ? "passed" : "failed") : ""}${t.attempts.length ? `, attempt ${t.attempts.length}/${t.maxAttempts}` : ""})`).join("\n") || "none"}`,
    `## Roles\n${rolesText(root)}`,
    planning + waiting,
    `## Checks, port and services
${CHECK_GUIDE}
${servicesLine(root)}`,
    `## Skills (open one with skill_read when a task needs it)
${skillsContext(root)}`,
    `## Status (.board/status.md; you rewrite it at the end of every turn)\n${read(statusFile(raysRoot, ray), 12_000) || "none yet: write it this turn"}`,
  ].join("\n\n");
}
