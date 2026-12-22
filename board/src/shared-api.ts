/** Project pages use a project scope; aggregate callers can omit it. */
import path from "node:path";
import type { BoardConfig } from "./config.ts";
import { appliedMarker, isHiddenProject, projectRays } from "./projects.ts";
import { projectSkills, skillDefaults, folderSkills, skillsDir } from "./project-skills.ts";
import { projectRepos } from "./repos-tab.ts";
import { boardServices, projectServices } from "./services-tab.ts";
import { listTasks } from "./harness/tasks.ts";
import { readRoles } from "./harness/roles.ts";
import { catalog, roleView } from "./harness/roles-api.ts";
import { readLedger } from "./ledger-reader.ts";
import { ledgerRay } from "./goals.ts";
import { publishedServices } from "./published-services.ts";

export const SHARED_PLACES = ["skills", "workers", "code", "services"] as const;
export type SharedPlace = typeof SHARED_PLACES[number];
const json = (d: unknown, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });

/** The projects on the daily board, alphabetical (hidden projects keep their folder but leave the shared pages). */
export function boardProjects(root: string, scope?: string): string[] {
  return projectRays(root).filter((ray) => scope !== undefined ? ray === scope : !isHiddenProject(root, ray));
}

export function sharedSkills(root: string, env = process.env, scope?: string) {
  const defaults = skillDefaults(env), projects = boardProjects(root, scope);
  const own = projects.map((ray) => ({ ray, skills: projectSkills(path.join(root, ray), env).skills }));
  // The folder's skills plus any a project still has on after it left the folder (shown as missing, never dropped).
  const folder = folderSkills(skillsDir(env)), names = new Set(folder.map((s) => s.name));
  const gone = [...new Set(own.flatMap((p) => p.skills.filter((x) => x.missing && x.on && x.source === "project" && !names.has(x.name)).map((x) => x.name)))]
    .map((name) => ({ name, description: "", missing: true }));
  const skills = [...folder, ...gone].map((s) => ({ ...s, on: !!defaults[s.name],
    projects: own.filter((p) => p.skills.some((x) => x.name === s.name && x.on)).map((p) => p.ray) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { skills, projects: own.map((p) => ({ ray: p.ray, on: Object.fromEntries(p.skills.map((x) => [x.name, x.on])) })) };
}

const LIVE = new Set(["running", "validating", "fixing"]);
export async function sharedWorkers(config: BoardConfig, now = Date.now(), scope?: string) {
  const root = config.raysRoot, today = new Date(now).toISOString().slice(0, 10);
  const led = config.integrations.ledger.enabled || process.env.RAY_BOARD_LEDGER_FIXTURE
    ? await readLedger(root, now, config.integrations.ledger.path).catch(() => ({ jobs: [], error: null })) : { jobs: [], error: null };
  const models = await catalog(process.env.RAY_BOARD_MODELS_URL ?? "");
  const projects = boardProjects(root, scope).map((ray) => {
    let roles: ReturnType<typeof roleView> = []; try { roles = roleView(readRoles(path.join(root, ray))); } catch {}
    const tasks = listTasks(root, ray);
    const handoffs = led.jobs.filter((j) => ledgerRay(j)?.toLowerCase() === ray.toLowerCase())
      .filter((j) => String(j.finishedAt ?? j.startedAt ?? today).slice(0, 10) === today)
      .map((j) => ({ name: j.name, state: j.state, minutes: j.minutes ?? null, startedAt: j.startedAt ?? null, finishedAt: j.finishedAt ?? null,
        failureReason: j.failureReason ?? null, applied: j.appliedCommit ?? appliedMarker(root, ray, j.name) ?? null, supersede: j.supersedeReason ?? null }))
      .sort((x, y) => String(y.finishedAt ?? y.startedAt ?? "").localeCompare(String(x.finishedAt ?? x.startedAt ?? ""))).slice(0, 80);
    return { ray, roles, tasks, handoffs, live: tasks.filter((t) => LIVE.has(t.status)).length };
  }).filter((p) => p.roles.length || p.tasks.length || p.handoffs.length);
  return { projects, models, ledgerError: led.error ?? null };
}

export function sharedCode(root: string, scope?: string) {
  return { projects: boardProjects(root, scope).map((ray) => ({ ray, repos: projectRepos(root, ray) })).filter((p) => p.repos.length) };
}

export function sharedServices(root: string, scope?: string) {
  return { projects: boardProjects(root, scope).map((ray) => {
    const managed = new Set(boardServices(path.join(root, ray)).map((s) => s.name));
    return { ray, services: projectServices(root, ray).map((s) => ({ ...s, managed: managed.has(s.name) })) };
  }).filter((p) => p.services.length) };
}

export async function handleSharedApi(req: Request, config: BoardConfig): Promise<Response | null> {
  const url = new URL(req.url);
  const scope = url.searchParams.get("project") ?? undefined;
  const m = /^\/api\/board\/shared\/([a-z]+)$/.exec(url.pathname);
  if (!m) return null;
  if (req.method !== "GET") return json({ error: "GET required" }, 405);
  try {
    if (m[1] === "waiting" && config.features?.lightweightNotifications) return json({ projects: boardProjects(config.raysRoot) });
    if (m[1] === "skills") return json(sharedSkills(config.raysRoot, process.env, scope));
    if (m[1] === "workers") return json(await sharedWorkers(config, Date.now(), scope));
    if (m[1] === "code") return json(sharedCode(config.raysRoot, scope));
    if (m[1] === "services") return json({ ...sharedServices(config.raysRoot, scope), published:scope && boardProjects(config.raysRoot, scope).length ? await publishedServices(config.raysRoot, scope) : [], localHost:process.platform === "darwin" ? "Mac" : "Local" });
  } catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 500); }
  return json({ error: "no such place" }, 404);
}
