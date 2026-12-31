/** Every requirement is a board card (owner 7 Dec: "many requirements show queued"; plan lines of GOALS.md showed as
 * cards with no actions of their own and "Queued" when opened). Whenever a workspace's GOALS.md changes (its file
 * stamp, the same change detection the board uses for task folders; never a timer), each plan line of each result
 * becomes a requirement card of that numbered project, with the same actions as any other card:
 *  - A line is matched to its card by project and normalised text, so nothing is made twice. A line seen once is
 *    remembered (.board/projects/plan-cards.json), so a card the owner deleted from the board is not made again.
 *  - A line's `check:` line is the card's script, as a bash command run in the workspace folder. When the check line
 *    changes, the script follows, unless the owner or the agent saved a different script from the board.
 *  - A plan line removed from GOALS.md leaves its card alone.
 * GOALS.md itself is never written. Before the first sync of a workspace, GOALS.md and its cards are copied to
 * .board/projects/backup. */
import { checkRefusal } from "./check-rule.ts";
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { boardTasks, type BoardTask } from "./board-tasks.ts";
import { ChangeGate, fingerprint } from "./change-gate.ts";
import { parseCheckDeclaration, type CheckSpec } from "./checks.ts";
import { deliveryProjectFolder, deliveryStore } from "./delivery-projects.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { parseRpm } from "./rpm.ts";

/** What the sync remembers per workspace: for each project, each normalised plan line it has seen and its card. */
export const PLAN_STATE = "plan-cards.json";
type PlanState = {
  version: 1;
  projects: Record<string, Record<string, string>>;
};

/** Matching text: case, spacing, a leading must-star and trailing full stops do not make a different requirement. */
export const normalisePlanText = (text: string) =>
  text
    .replace(/^\s*\*\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/[.\s]+$/, "")
    .trim()
    .toLowerCase();

const quote = (arg: string) =>
  /^[\w@%+=:,./-]+$/.test(arg) ? arg : "'" + arg.replace(/'/g, `'\\''`) + "'";
const slash = (p: string) => p.replace(/\\/g, "/");

/** A plan line's check as one bash command, run in the workspace folder: `check: run <exe> <args>` maps directly;
 * http and file checks become the matching curl and find tests. Manual or malformed lines have no script. */
export function planCheckCommand(
  spec: CheckSpec,
  workspace: string,
): string | undefined {
  const cd = "cd " + quote(slash(workspace)) + " && ";
  if (spec.kind === "run") return cd + spec.argv.map(quote).join(" ");
  if (spec.kind === "http")
    return `test "$(curl -s -o /dev/null -w '%{http_code}' --max-time ${Math.ceil(spec.timeoutMs / 1000)} ${quote(spec.url)})" = ${spec.expectedStatus}`;
  if (spec.kind === "file")
    return (
      cd +
      `test -n "$(find ${quote(slash(spec.file))} -mmin -${Math.max(1, Math.round(spec.maxAgeMs / 60_000))} 2>/dev/null)"`
    );
  return undefined;
}
const scriptOf = (declaration: string | undefined, workspace: string) => {
  const spec = declaration ? parseCheckDeclaration(declaration) : null;
  return spec ? planCheckCommand(spec, workspace) : undefined;
};
/** The first import (7 Dec, before the scripts became bash) wrote the check as JavaScript with this first line. */
const FIRST_IMPORT = "// Moved from the plan's own check line (";

function readState(file: string): PlanState | undefined {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** Brings one workspace's cards in line with its GOALS.md plan lines; returns how many cards were made or changed. */
export function syncPlanCards(
  root: string,
  ray: string,
  stamp = new Date().toISOString().replace(/[:.]/g, "-"),
): number {
  const workspace = path.join(root, ray),
    store = deliveryStore(workspace),
    goals = path.join(workspace, "GOALS.md");
  if (!existsSync(goals)) return 0;
  const md = readFileSync(goals, "utf8");
  const results = parseRpm(md, ray).results;
  const stateFile = path.join(store, PLAN_STATE);
  let state = readState(stateFile);
  const before = JSON.stringify(state);
  mkdirSync(store, { recursive: true });
  try {
    writeFileSync(path.join(store, ".gitignore"), "*\n", { flag: "wx" });
  } catch {}
  if (!state) {
    // First sync of this workspace: back up GOALS.md and every numbered project's cards as they are now.
    const backup = path.join(store, "backup", "plan-cards-" + stamp);
    mkdirSync(backup, { recursive: true });
    writeFileSync(path.join(backup, "GOALS.md"), md);
    for (const result of results) {
      const tasks = path.join(
        deliveryProjectFolder(root, ray, result.id),
        "tasks",
      );
      if (existsSync(tasks))
        cpSync(tasks, path.join(backup, result.id, "tasks"), {
          recursive: true,
        });
    }
    state = { version: 1, projects: {} };
  }
  let changed = 0,
    made = 0;
  const base = Date.now();
  for (const result of results) {
    const seen = (state.projects[result.id] ??= {});
    const folder = path.join(
      deliveryProjectFolder(root, ray, result.id),
      "tasks",
    );
    const tasks = boardTasks(root, ray, result.id, true);
    const byId = new Map(tasks.map((task) => [task.id, task]));
    const byText = new Map(
      tasks.map((task) => [normalisePlanText(task.text), task]),
    );
    for (const step of result.steps) {
      const key = normalisePlanText(step.text);
      if (!key) continue;
      const planCheck = step.check?.trim() || undefined,
        lineScript = scriptOf(planCheck, workspace);
      const knownId = seen[key];
      const task = knownId ? byId.get(knownId) : byText.get(key);
      if (knownId && !task) continue; // the owner deleted this card: the line is not made again
      // A plan line follows the same rule as every other check; one its card already had stays until it is replaced.
      const refused =
        lineScript && task?.script !== lineScript
          ? checkRefusal(lineScript, step.text, workspace)
          : undefined;
      const planScript = refused ? undefined : lineScript;
      if (!task) {
        const at = new Date(base + made++).toISOString(),
          id = randomUUID();
        const next: BoardTask = {
          id,
          project: result.id,
          text: step.text.trim(),
          at,
          failures: [],
          ...(planScript
            ? { script: planScript, planCheck }
            : refused
              ? { planCheck, error: refused }
              : {}),
          ...(step.mark === "-" ? { archived: at } : {}),
        };
        mkdirSync(folder, { recursive: true });
        atomicWrite(path.join(folder, id + ".json"), JSON.stringify(next));
        seen[key] = id;
        byText.set(key, next);
        changed++;
        continue;
      }
      seen[key] = task.id;
      // The check line follows the plan only while the card's script is still the plan's own (or there is none).
      const fromPlan =
        !task.script ||
        task.script === scriptOf(task.planCheck, workspace) ||
        task.script.includes(FIRST_IMPORT);
      if (
        !fromPlan ||
        ((task.planCheck ?? undefined) === planCheck &&
          (task.script ?? undefined) === planScript)
      )
        continue;
      if (
        !planScript &&
        !refused &&
        !task.planCheck &&
        !task.script?.includes(FIRST_IMPORT)
      )
        continue; // no check line, nothing to follow
      const next: BoardTask = {
        ...task,
        script: planScript,
        planCheck: planScript || refused ? planCheck : undefined,
        ...(task.script === planScript
          ? {}
          : {
              verdict: undefined,
              error: undefined,
              question: undefined,
              reason: undefined,
            }),
        ...(refused ? { error: refused } : {}),
      };
      atomicWrite(path.join(folder, task.id + ".json"), JSON.stringify(next));
      changed++;
    }
  }
  // Other board processes watch this file and the tree watches its directory.
  // Replacing an identical map makes every reader invalidate every other reader.
  const after = JSON.stringify(state);
  if (after !== before) atomicWrite(stateFile, after);
  return changed;
}

const gate = new ChangeGate(Number.POSITIVE_INFINITY);
/** Syncs a workspace when its GOALS.md changed since the last sync here (and once after the board starts). Cheap
 * otherwise: one file stamp. Every reader of a workspace's requirements calls it first. */
export function syncPlanCardsIfChanged(root: string, ray: string): number {
  const goals = path.join(root, ray, "GOALS.md"),
    state = path.join(deliveryStore(path.join(root, ray)), PLAN_STATE);
  const sig = fingerprint([goals, state]);
  const key = path.join(root, ray);
  if (!gate.changed(key, sig)) return 0;
  try {
    const n = syncPlanCards(root, ray);
    gate.mark(key, fingerprint([goals, state]));
    return n;
  } catch (error) {
    console.error("Plan lines to cards (" + ray + "):", error);
    return 0;
  }
}

/** Every workspace (the board runs it at start). */
export function syncAllPlanCards(root: string, rays: string[]) {
  let total = 0;
  for (const ray of rays) total += syncPlanCardsIfChanged(root, ray);
  return total;
}
