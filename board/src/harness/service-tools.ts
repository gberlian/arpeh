/** Harness tools for project services (service_add, service_restart, service_status). The board process owns the
 * services: inside it, the tools call its manager; from another process (the role executor) they write the request to
 * disk and wait for the board's keep-alive loop (every 3 s) to act on it. */
import path from "node:path";
import { ensurePort } from "../project-port.ts";
import {
  requestPreviewControl,
  activeServices,
  killTree,
  serviceAlive,
  readSpecs,
  readState,
  servicesStatus,
  writeSpec,
  type ServiceSpec,
} from "../services.ts";
import { writeFileSync, mkdirSync } from "node:fs";
import { servicesDir } from "../services.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitUp(
  projectDir: string,
  name: string,
  ms = 15_000,
): Promise<string> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const st = readState(projectDir, name);
    if (serviceAlive(st)) break;
    await sleep(500);
  }
  await sleep(1500);
  return statusText(projectDir, name);
}

export async function statusText(
  projectDir: string,
  name?: string,
  lines = 20,
): Promise<string> {
  const s = await servicesStatus(projectDir, lines);
  const rows = s.services.filter((r) => !name || r.name === name);
  if (name && !rows.length)
    throw new Error(
      `no service ${name}; declared: ${s.services.map((r) => r.name).join(", ") || "none"}`,
    );
  if (!rows.length)
    return `no services declared; project port ${s.port ?? "not assigned yet"}`;
  return rows
    .map(
      (r) =>
        `${r.name}: ${r.status}${r.pid ? ` (pid ${r.pid})` : ""}, ${r.url ?? "no port"} ${r.listening ? "answers" : "not listening"}, restarts ${r.restarts}${r.lastExit ? `, last exit: ${r.lastExit}` : ""}\ncommand: ${r.command}\nlog (last ${lines} lines):\n${r.log.join("\n") || "(empty)"}`,
    )
    .join("\n\n");
}

export async function serviceAdd(
  raysRoot: string,
  ray: string,
  a: { name?: unknown; command?: unknown; cwd?: unknown; env?: unknown },
): Promise<string> {
  const dir = path.join(raysRoot, ray);
  const env =
    typeof a.env === "string" && a.env.trim()
      ? JSON.parse(a.env)
      : a.env && typeof a.env === "object"
        ? a.env
        : undefined;
  const spec: ServiceSpec = {
    name: String(a.name ?? ""),
    command: String(a.command ?? ""),
    ...(a.cwd ? { cwd: String(a.cwd) } : {}),
    ...(env ? { env } : {}),
  };
  writeSpec(dir, spec);
  const port = ensurePort(dir);
  const m = activeServices();
  if (m) await m.startService(ray, spec.name);
  return `declared service ${spec.name} (PORT=${spec.env?.PORT ?? port}); the board keeps it running and restarts it after a crash or a board restart.\n${await waitUp(dir, spec.name)}`;
}

export async function serviceRestart(
  raysRoot: string,
  ray: string,
  name: unknown,
): Promise<string> {
  const dir = path.join(raysRoot, ray),
    n = String(name ?? "");
  if (!readSpecs(dir).some((s) => s.name === n))
    throw new Error(`no service ${n}; add it with service_add`);
  const m = activeServices();
  if (m) await m.restart(ray, n);
  else {
    // Not in the board process: kill it; the board's loop starts it again within seconds.
    const st = readState(dir, n);
    if (st?.backend) {
      await requestPreviewControl(dir, n, "restart");
      return waitUp(dir, n);
    }
    mkdirSync(servicesDir(dir), { recursive: true });
    if (st?.wanted === "down")
      writeFileSync(
        path.join(servicesDir(dir), `${n}.json`),
        JSON.stringify({ ...st, wanted: "up" }, null, 2),
      );
    if (st?.pid) (await import("../services.ts")).killTree(st.pid);
    await sleep(1000);
  }
  return waitUp(dir, n);
}

/** Owner 22 Dec: a project's agent restarts, stops (releases) or starts its own declared service. Outside the board
 * process the request is written to disk and the board's keep-alive loop acts on it, as service_restart does. */
export async function serviceControl(
  raysRoot: string,
  ray: string,
  name: string,
  action: "restart" | "stop" | "start",
): Promise<string> {
  if (action === "restart") return serviceRestart(raysRoot, ray, name);
  const dir = path.join(raysRoot, ray),
    m = activeServices();
  if (m) {
    if (action === "stop") await m.stop(ray, name);
    else await m.startService(ray, name);
  } else {
    const st = readState(dir, name);
    if (st?.backend) {
      await requestPreviewControl(dir, name, action);
      return statusText(dir, name);
    }
    mkdirSync(servicesDir(dir), { recursive: true });
    if (st)
      writeFileSync(
        path.join(servicesDir(dir), `${name}.json`),
        JSON.stringify(
          { ...st, wanted: action === "stop" ? "down" : "up" },
          null,
          2,
        ),
      );
    if (action === "stop" && st?.pid) killTree(st.pid);
    await sleep(1000);
  }
  return action === "stop" ? statusText(dir, name) : waitUp(dir, name);
}
