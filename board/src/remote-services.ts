/** Owner-only service links. Both ends are selected in the installation, never by
 * repository files, process discovery, a client URL, a port or a matching project name. */
import { createHash } from "node:crypto";
import { serviceRoutes } from "./service-routes";
import { readFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "./config.ts";
import { boardUpdatePending, changedSinceStart } from "./board-version.ts";
import { legacyStatus } from "./legacy-service-status";
import {
  connectBgrun,
  matchesProcess,
  validAccount,
  type ConnectBgrun,
  type RegisteredProcess,
} from "./remote-bgrun";
import { remoteBoards } from "./remote-boards.ts";

export type ServiceBinding = {
  workspace: string;
  project: string;
  id: string;
  label: string;
  host: "server";
  manager: "arpeh" | "bgrun" | "legacy";
  user?: string;
  transport?: "sdk";
  port?: number;
  scope: string;
  name: string;
  site?: string;
  serverOnly?: boolean;
  dashboardProject?: string;
  /** Set here, never saved: the link uses something this version of the board does not know. */
  unsupported?: true;
  /** Resolved only on the private host, never read from a service binding or sent to the browser. */
  destination?: string;
};
const known = new Set([
  "workspace",
  "project",
  "id",
  "label",
  "host",
  "manager",
  "user",
  "transport",
  "port",
  "scope",
  "name",
  "site",
  "serverOnly",
  "dashboardProject",
]);
const newerLink = (b: ServiceBinding) =>
  Object.keys(b).some((key) => !known.has(key)) ||
  (b.host as string) !== "server" ||
  !["arpeh", "bgrun", "legacy"].includes(b.manager) ||
  (b.transport !== undefined && (b.transport as string) !== "sdk");
const slug = /^[a-z0-9][a-z0-9-]{0,80}$/;
const service = /^[a-zA-Z0-9][\w.-]{0,127}$/;
const valid = (v: unknown, re: RegExp) => typeof v === "string" && re.test(v);
export function serviceBindings(
  workspace: string,
  project?: string,
  dir = installDir(),
): ServiceBinding[] {
  let rows: ServiceBinding[];
  try {
    rows = JSON.parse(
      readFileSync(path.join(dir, "service-bindings.json"), "utf8"),
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw Error("Cannot read service bindings.");
  }
  if (!Array.isArray(rows)) throw Error("Invalid service bindings.");
  const seen = new Set<string>();
  const destination = serviceRoutes(dir);
  return rows
    .filter(
      (b) => b?.workspace === workspace && (!project || b.project === project),
    )
    .map((b) => {
      // A link written for a newer board stays visible, and never hides the links this board can read.
      if (
        b &&
        valid(b.project, slug) &&
        valid(b.id, slug) &&
        !seen.has(b.id) &&
        valid(b.name, service) &&
        valid(b.label, /^[\w .&()-]{1,80}$/) &&
        newerLink(b)
      ) {
        seen.add(b.id);
        return {
          ...b,
          destination: undefined,
          site: undefined,
          unsupported: true as const,
        };
      }
      if (
        !valid(workspace, slug) ||
        !valid(b.project, slug) ||
        !valid(b.id, slug) ||
        seen.has(b.id) ||
        !valid(b.scope, slug) ||
        !valid(b.name, service) ||
        !valid(b.label, /^[\w .&()-]{1,80}$/) ||
        b.host !== "server" ||
        !["arpeh", "bgrun", "legacy"].includes(b.manager) ||
        (b.transport === "sdk"
          ? b.manager !== "bgrun" || !validAccount(b.user)
          : b.transport !== undefined || b.user !== undefined) ||
        (b.port !== undefined &&
          (!Number.isInteger(b.port) || b.port < 1 || b.port > 65535)) ||
        (b.dashboardProject !== undefined &&
          !valid(b.dashboardProject, slug)) ||
        (b.site !== undefined &&
          !valid(b.site, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/?$/))
      )
        throw Error("Invalid service binding.");
      seen.add(b.id);
      return b.transport === "sdk" ? { ...b, destination: destination(b) } : b;
    });
}

// Refuse redirects, credentials and non-loopback hosts. No incoming headers or cookies travel to the bridge.
function bridge(dir: string) {
  const boards = remoteBoards(dir).filter((b) => b.name === "server");
  const url = boards.length === 1 ? boards[0]!.url : "";
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(url)) return null;
  try {
    const settings = JSON.parse(
      readFileSync(path.join(dir, "settings.json"), "utf8"),
    );
    if (
      [settings.port, settings.sharePort, settings.publicBoard?.port].includes(
        Number(new URL(url).port),
      )
    )
      return null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") return null;
  }
  return url;
}
async function read(origin: string | null, route: string) {
  if (!origin) throw Error("No private bridge.");
  const res = await fetch(origin + route, {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(2300),
  });
  if (
    !res.ok ||
    !res.body ||
    !res.headers.get("content-type")?.includes("application/json")
  )
    throw Error("Server unavailable.");
  const reader = res.body.getReader(),
    decoder = new TextDecoder();
  let text = "",
    bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 512 * 1024) throw Error("Oversize server response.");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}
type RemoteRow = {
  name: string;
  managed?: boolean;
  status: string;
  pid?: number | null;
  port?: number;
  address?: string;
  separateLogs?: boolean;
};
async function inventory(
  origin: string | null,
  scope: string,
): Promise<RemoteRow[] | null> {
  try {
    const data = await read(
      origin,
      "/api/board/shared/services?project=" + scope,
    );
    const rows =
      data.projects.find((g: { ray: string }) => g.ray === scope)?.services ??
      [];
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}
const unavailable = "Server unavailable. Check the private bridge.";
const sshUnavailable = "Status unavailable. Check the private SSH connection.";
const sdkUnavailable =
  "Remote bgrun unavailable. Check the SDK and private SSH connection.";
const outdated = "Outdated link. Check the saved service name and manager.";

const accountKey = (b: ServiceBinding) => `${b.destination ?? ""}/${b.user}`;
const identity = (b: ServiceBinding) => {
  const account = `${b.user}/${b.scope}/${b.name}`;
  return b.destination
    ? account +
        "/" +
        createHash("sha256").update(b.destination).digest("hex").slice(0, 16)
    : account;
};
function statusRow(
  b: ServiceBinding,
  row: RemoteRow | null | undefined,
  error = unavailable,
) {
  // null = no trustworthy reply; undefined = successful inventory but no exact match.
  const status =
    row && ["running", "stopped", "crashed", "starting"].includes(row.status)
      ? row.status
      : "unknown";
  const port =
    row?.port ??
    Number(
      /^http:\/\/(?:localhost|127\.0\.0\.1):(\d{1,5})\/?$/.exec(
        row?.address ?? "",
      )?.[1],
    );
  const issue =
    row === undefined
      ? outdated
      : row === null
        ? error
        : status === "unknown"
          ? "Server did not report a state."
          : null;
  return {
    host: b.host,
    binding: b.id,
    project: b.project,
    name: b.name,
    label: b.label,
    status,
    manager: b.manager,
    port:
      row && Number.isInteger(port) && port > 0 && port <= 65535
        ? port
        : row
          ? (b.port ?? null)
          : null,
    pid: Number.isSafeInteger(row?.pid) ? row!.pid : null,
    outdated: row === undefined,
    controls: b.transport === "sdk" && !issue ? identity(b) : null,
    logs: b.manager !== "legacy" && !issue,
    separateLogs: b.manager === "bgrun" || row?.separateLogs !== false,
    address: b.site ?? null,
    checkedAt: new Date().toISOString(),
    issue,
  };
}
/** The board, not the app, is what is out of date: never report the app's own state as unknown. */
function updateRow(b: ServiceBinding, pending: boolean) {
  return {
    ...statusRow(
      b,
      null,
      pending
        ? "This board is older than its saved link. The status appears after the board restarts on the new version."
        : "This link needs a newer version of the board.",
    ),
    status: pending ? "update-pending" : "update-needed",
  };
}
function boardRow(b: ServiceBinding, list: RemoteRow[] | null) {
  const found = list?.filter((r) => r?.name === b.name);
  return statusRow(
    b,
    !found
      ? null
      : found.length === 1 && found[0]?.managed === (b.manager === "arpeh")
        ? found[0]
        : undefined,
  );
}
function sdkRow(b: ServiceBinding, proc: RegisteredProcess | null) {
  return statusRow(
    b,
    matchesProcess(proc, b)
      ? {
          name: proc.name,
          pid: proc.pid,
          status: proc.status,
          port: proc.ports[0],
        }
      : undefined,
  );
}
export async function remoteServices(
  ray: string,
  project?: string,
  dir = installDir(),
  connect: ConnectBgrun = connectBgrun,
  board = { updatePending: boardUpdatePending, changedSinceStart },
) {
  const bindings = serviceBindings(ray, project, dir);
  if (!bindings.length) return [];
  const scopes = new Map<string, ReturnType<typeof inventory>>();
  const names = [
    ...new Set(
      bindings.filter((b) => b.manager === "legacy").map((b) => b.name),
    ),
  ];
  const legacy = names.length
    ? legacyStatus(dir, names).catch(() => null)
    : null;
  // Each server and Linux account owns a different registry. Share one SSH list per pair,
  // never a cross-account name index. One unavailable account cannot hide the others.
  const processes = new Map<string, Promise<RegisteredProcess[] | null>>();
  for (const binding of bindings) {
    const { transport, user, destination, unsupported } = binding,
      key = accountKey(binding);
    if (
      unsupported ||
      transport !== "sdk" ||
      !validAccount(user) ||
      processes.has(key)
    )
      continue;
    processes.set(
      key,
      Promise.resolve()
        .then(async () => (await connect(dir, user, destination)).list())
        .catch(() => null),
    );
  }
  const rows = await Promise.all(
    bindings.map(async (b) => {
      if (b.unsupported)
        return { ...updateRow(b, board.updatePending()), dashboard: null };
      if (b.manager === "legacy") {
        const rows = await legacy;
        return {
          ...statusRow(
            b,
            rows ? rows.find((r) => r.name === b.name) : null,
            sshUnavailable,
          ),
          dashboard: null,
        };
      }
      if (b.transport === "sdk") {
        const rows = await processes.get(accountKey(b));
        const matches = rows?.filter((r) => r.name === b.name);
        const row = matches
          ? sdkRow(b, matches.length === 1 ? matches[0]! : null)
          : statusRow(b, null, sdkUnavailable);
        return { ...row, dashboard: null };
      }
      const origin = bridge(dir);
      if (!scopes.has(b.scope)) scopes.set(b.scope, inventory(origin, b.scope));
      const row = boardRow(b, await scopes.get(b.scope)!);
      const dashboard =
        b.dashboardProject && origin && !row.issue
          ? `${origin}/board/p/${b.scope}?project=${b.dashboardProject}`
          : null;
      return { ...row, dashboard };
    }),
  );
  // A link saved after this board started can also be misread, not only unreadable.
  if (
    !rows.some((r) => r.issue) ||
    !board.changedSinceStart(path.join(dir, "service-bindings.json")) ||
    !board.updatePending()
  )
    return rows;
  return rows.map((row, i) =>
    row.issue ? { ...updateRow(bindings[i]!, true), dashboard: null } : row,
  );
}

// Drop whole credential-bearing lines (including multiline key material), not just the first word of a value.
export function safeLogTail(text: string) {
  const cleaned = text
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(
      /-----BEGIN [^-]+-----[\s\S]*?(?:-----END [^-]+-----|$)/g,
      "[redacted]",
    );
  const sensitive =
    /authorization|bearer\s|cookie|password|passwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session[_-]?id|credential|client[_-]?id|\bBasic\s+|\b(?:pass|jwt|otp|pin)\b["']?\s*[:=]|\b(?:key|pwd|auth|signature|login)\b["']?\s*[:=]|:\/\/[^\s/]+@|[?&][^\s=]+=|\d{6,}:[\w-]{16,}|\b(?:sk-|ghp_|github_pat_|xox[baprs]-)|[\w+\/-]{32,}|\beyJ[\w-]*\./i;
  return cleaned
    .split(/\r\n?|\n/)
    .slice(-100)
    .map((line) => (sensitive.test(line) ? "[redacted]" : line))
    .join("\n")
    .slice(-32768);
}
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
const inFlight = new Set<string>();
export async function remoteServiceResponse(
  req: Request,
  privateOwner: boolean,
  dir = installDir(),
  connect: ConnectBgrun = connectBgrun,
) {
  const url = new URL(req.url);
  if (
    !privateOwner ||
    req.headers.has("x-arpeh-member") ||
    (req.headers.has("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin") ||
    (req.headers.has("origin") && req.headers.get("origin") !== url.origin)
  )
    return json({ error: "Forbidden" }, 403);
  const parts =
    /^\/api\/rays\/([a-z0-9-]+)\/remote-services(?:\/([a-z0-9-]+)\/(logs|start|stop|restart))?$/.exec(
      url.pathname,
    );
  if (!parts) return json({ error: "Not found." }, 404);
  const [, ray, id, action] = parts;
  const control = !!action && action !== "logs";
  if (req.method !== (control ? "POST" : "GET"))
    return json({ error: "Method not allowed." }, 405);
  try {
    if (!id && !url.search)
      return json({
        services: await remoteServices(ray!, undefined, dir, connect),
      });
    const stream = url.searchParams.get("stream");
    if (
      !id ||
      (control
        ? !!url.search
        : [...url.searchParams].length !== 1 ||
          !["stdout", "stderr", "history"].includes(stream ?? ""))
    )
      return json({ error: "Invalid request." }, 400);
    const b = serviceBindings(ray!, undefined, dir).find((x) => x.id === id);
    if (!b) return json({ error: "No such binding." }, 404);
    if (b.unsupported)
      return json({ error: updateRow(b, boardUpdatePending()).issue }, 409);
    if (b.transport === "sdk") {
      // The page confirms the identity it displayed, never supplies a command, host or group.
      if (control && req.headers.get("origin") !== url.origin)
        return json({ error: "Forbidden" }, 403);
      if (
        control &&
        (req.headers.get("x-arpeh-service") !== identity(b) ||
          (await req.text()))
      )
        return json({ error: "Service link changed. Refresh status." }, 409);
      const key = `${accountKey(b)}/${b.name}`;
      if (control && inFlight.has(key))
        return json({ error: "Service action already in progress." }, 409);
      if (control) inFlight.add(key);
      try {
        const sdk = await connect(dir, b.user!, b.destination);
        const state = sdkRow(b, await sdk.get(b.name));
        if (state.issue) return json({ error: state.issue }, 409);
        if (!control) {
          // Never forward history metadata, which can include private command arguments.
          const output =
            stream === "history"
              ? (await sdk.history(b.name, { limit: 100 }))
                  .reverse()
                  .map(
                    ({ at, event, pid }) =>
                      `${at} · ${event}${pid ? " · PID " + pid : ""}`,
                  )
                  .join("\n")
              : (await sdk.logs(b.name, { lines: 100 }))[
                  stream === "stdout" ? "stdout" : "stderr"
                ];
          return json({ output: safeLogTail(output), status: state });
        }
        if ((action === "start") !== (state.status === "stopped"))
          return json({ error: "State changed. Refresh status." }, 409);
        // restart(name) also resumes a stopped registration using its saved settings.
        const proc =
          action === "stop"
            ? await sdk.stop(b.name)
            : await sdk.restart(b.name);
        const updated = sdkRow(b, proc);
        if (updated.status !== (action === "stop" ? "stopped" : "running"))
          return json(
            { error: "Could not confirm service state. Refresh status." },
            502,
          );
        return json({ status: updated });
      } catch {
        return json({ error: sdkUnavailable }, 503);
      } finally {
        if (control) inFlight.delete(key);
      }
    }
    if (control || b.manager === "legacy")
      return json({ error: "Status only until this app moves to bgrun." }, 405);
    const origin = bridge(dir);
    const state = boardRow(b, await inventory(origin, b.scope));
    if (state.issue) return json({ error: state.issue }, 503);
    const data = await read(
      origin,
      `/api/rays/${b.scope}/services/${b.name}/logs?stream=${stream}`,
    );
    if (typeof data.output !== "string") throw Error();
    return json({
      output: safeLogTail(data.output),
      status: state,
      notice: data.notice ? "Earlier output is in History." : "",
    });
  } catch {
    return json({ error: unavailable }, 503);
  }
}

export function remoteServiceHint(
  ray: string,
  project?: string,
  dir = installDir(),
) {
  try {
    const bindings = serviceBindings(ray, project, dir);
    return bindings.length
      ? "Server · live: " +
          bindings
            .map(
              (b) =>
                `${b.label} (${b.project}, ${b.name}${b.serverOnly ? ", server only" : ""})`,
            )
            .join("; ") +
          ". Read board_status for current host status. A missing Mac process or disconnected bridge is not an outage. Never start a duplicate."
      : "";
  } catch {
    return "Service bindings unreadable. Do not start a duplicate.";
  }
}
export async function remoteStatusText(
  ray: string,
  project?: string,
  dir = installDir(),
) {
  try {
    const rows = await remoteServices(ray, project, dir);
    return rows
      .map(
        (r) =>
          `Server · live · ${r.label} (${r.project}, ${r.name}): ${r.outdated ? "outdated link" : r.status}${r.pid ? " PID " + r.pid : ""}${r.issue ? " — " + r.issue : ""}, checked ${r.checkedAt}. Never start a duplicate.\n`,
      )
      .join("");
  } catch {
    return "Server status unknown. Check bindings; never start a duplicate.\n";
  }
}
