/** GET /api/rays/<ray>/services: {ray, port, services: [{name, status, pid, port, url, listening, restarts, startedAt,
 * lastExit, command, log}]}. POST /api/rays/<ray>/services/<name>/start|stop|restart (owner only): {ok, state}. */
import { isolated } from "./approved-services.ts";
import { existsSync } from "node:fs";
import path from "node:path";
import { ensurePort } from "./project-port.ts";
import {
  readSpecs,
  readState,
  serviceLogs,
  servicesStatus,
  type ServiceManager,
} from "./services.ts";
import { bgrunLogs, projectServices, restartApproved } from "./services-tab.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
export const SERVICES_ROUTE =
  /^\/api\/rays\/([\w.-]+)\/services(?:\/([a-z0-9][\w.-]*)\/(start|stop|restart|logs|adopt|release))?$/i;

export async function handleServicesApi(
  req: Request,
  raysRoot: string,
  manager: ServiceManager | null,
  owner: () => boolean,
  privateOwner = false,
): Promise<Response | null> {
  const url = new URL(req.url);
  const m = url.pathname.match(SERVICES_ROUTE);
  if (!m) return null;
  const [, ray, name, action] = m;
  const dir = path.join(raysRoot, ray!);
  if (!existsSync(dir)) return json({ error: "no such project" }, 404);
  if (action === "logs" && req.method === "GET") {
    const stream = url.searchParams.get("stream") ?? "history";
    if (stream !== "history" && stream !== "stdout" && stream !== "stderr")
      return json({ error: "Unknown log stream." }, 400);
    try {
      if (readSpecs(dir).some((s) => s.name === name)) {
        const notice =
          stream !== "history" && !readState(dir, name!)?.separateLogs
            ? "Open History for output captured before separate streams were enabled."
            : undefined;
        return json({
          output: serviceLogs(dir, name!, stream).join("\n"),
          notice,
        });
      }
      if (!projectServices(raysRoot, ray!).some((s) => s.name === name))
        return json({ error: "Service not found." }, 404);
      return json({ output: await bgrunLogs(name!, stream) });
    } catch (error) {
      return json(
        {
          error:
            error instanceof Error ? error.message : "Could not read logs.",
        },
        500,
      );
    }
  }
  if (!action && req.method === "GET") {
    try {
      const s = await servicesStatus(dir, 20);
      return json({
        ray,
        port: s.port ?? ensurePort(dir),
        services: s.services,
      });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  }
  if (action && action !== "logs" && req.method === "POST") {
    if (!owner()) return json({ error: "owner only" }, 403);
    if (!manager)
      return json({ error: "services are not run by this board process" }, 503);
    try {
      if (action === "adopt" || action === "release") {
        if (!privateOwner || !/^[-\w]+$/.test(ray!))
          return json({ error: "private owner only" }, 403);
        const state = await manager.transfer(
          ray!,
          name!,
          action,
          Number(req.headers.get("x-arpeh-preview-pid")),
        );
        return json({
          ok: true,
          pid: state.pid,
          backend: state.backend ?? "manager",
        });
      }
      if (
        action === "restart" &&
        isolated() &&
        !readSpecs(dir).some((s) => s.name === name)
      )
        return json({
          ok: true,
          state: await restartApproved(raysRoot, ray!, name!),
        });
      const state =
        action === "stop"
          ? await manager.stop(ray!, name!)
          : action === "start"
            ? await manager.startService(ray!, name!)
            : await manager.restart(ray!, name!);
      return json({ ok: true, state });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 400);
    }
  }
  return json({ error: "method not allowed" }, 405);
}
