/** The Services tab (owner 30 Nov: "we should probably have a tab for them to track all processes relevant to this
 * project running with bgrun"): every bgrun process whose folder or command lies in the project's folder or its repos,
 * or whose name carries the project's name. */
import {
  answerRequest,
  approvedControl,
  isolated,
  passOnRequests,
  type ApprovedService,
} from "./approved-services.ts";
import { spawnSync } from "node:child_process";
import { execFileOff } from "./off-thread.ts";
import { homedir } from "node:os";
import path from "node:path";
import { loadConfig } from "./config.ts";
import { projectDirs } from "./repos-tab.ts";
import { readPort, LOOPBACK } from "./project-port.ts";
import {
  serviceAlive,
  readSpecs,
  readState,
  readTailnet,
  serviceCwd,
} from "./services.ts";

export type BgProc = {
  name: string;
  status: string;
  pid?: number;
  directory?: string;
  workdir?: string;
  command?: string;
  timestamp?: string;
  env?: Record<string, string>;
  group?: string | null;
  /** bgrun lets this isolated board restart it. */ approved?: true;
};
export type ServiceRow = {
  backend?: "bgrun";
  name: string;
  label?: string;
  status: string;
  pid: number | null;
  since: string | null;
  directory: string;
  command: string;
  address: string | null;
  restarts?: number;
  lastExit?: string | null;
  separateLogs?: boolean;
  approved?: true;
  /** The server port this ssh forward leads to: no app runs here. */ forward?: number;
};

const asProc = (s: ApprovedService): BgProc => ({
  name: s.name,
  status: s.status,
  pid: s.pid ?? undefined,
  directory: s.cwd,
  timestamp: s.startedAt ?? undefined,
  group: s.group,
  approved: true,
  ...(s.ports[0] ? { env: { PORT: String(s.ports[0]) } } : {}),
});
/** In the form of bgrun --json. Without an answer the list the board already has stays. */
const approvedList = () =>
  approvedControl.list().then(
    (rows) => ({ stdout: JSON.stringify(rows.map(asProc)) }),
    (error) => {
      console.error("Approved services:", (error as Error).message);
      return { stdout: "no answer" };
    },
  );
/** A workspace controls the approved services it shows. */
const belongsTo = (root: string, ray: string) => (s: ApprovedService) =>
  servicesFor(ray, projectDirs(root, ray), [asProc(s)]).length > 0;
/** Passes on what replies and their commands ask for. */
export function startApprovedServices(root: string, names: () => string[]) {
  if (!isolated()) return;
  setInterval(() => {
    for (const ray of names())
      void passOnRequests(
        path.join(root, ray),
        approvedControl,
        belongsTo(root, ray),
      ).catch((error) =>
        console.error("Service request:", ray, (error as Error).message),
      );
  }, 500).unref?.();
}
export async function restartApproved(root: string, ray: string, name: string) {
  const answer = await answerRequest(
    approvedControl,
    { action: "restart", name, expires: 0 },
    belongsTo(root, ray),
  );
  listCache = null;
  if (!answer.ok) throw Error(answer.text);
  return answer.text;
}

let listCache: { at: number; rows: BgProc[] } | null = null;
let listing = false;
const bgrunExe = () =>
  process.env.BGRUN_BIN ||
  path.join(
    homedir(),
    ".bun",
    "bin",
    process.platform === "win32" ? "bgrun.exe" : "bgrun",
  );
/** bgrun --json, at most once every 30 s for the whole board, off the event loop (1 Dec: the blocking call froze the board 17 s). */
export function bgrunList(now = Date.now()): BgProc[] {
  if (listCache && now - listCache.at < 30_000) return listCache.rows;
  const exe = bgrunExe();
  if (process.env.NODE_ENV === "test" && !isolated()) {
    const r = spawnSync(exe, ["--json"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 20_000,
      maxBuffer: 1 << 26,
    });
    let rows: BgProc[] = [];
    try {
      const j = JSON.parse(r.stdout || "[]");
      if (Array.isArray(j)) rows = j;
    } catch {}
    listCache = { at: now, rows };
    return rows;
  }
  if (!listing) {
    listing = true;
    const asked = isolated()
      ? approvedList()
      : execFileOff(exe, ["--json"], { timeout: 20_000, maxBuffer: 1 << 26 });
    void asked.then(({ stdout: out }) => {
      listing = false;
      let rows: BgProc[] = listCache?.rows ?? [];
      try {
        const j = JSON.parse(String(out || "[]"));
        if (Array.isArray(j)) rows = j;
      } catch {}
      listCache = { at: Date.now(), rows };
    });
  }
  return listCache?.rows ?? [];
}

const norm = (p: string) =>
  path
    .resolve(p)
    .replace(/[\\/]+$/, "")
    .toLowerCase();
const inside = (p: string, dir: string) => {
  const a = norm(p),
    b = norm(dir);
  return a === b || a.startsWith(b + path.sep) || a.startsWith(b + "/");
};

let portCache: { at: number; byPid: Map<number, number[]> } | null = null,
  portListing = false;
/** Listening TCP ports by process id, from netstat, at most once every 30 s and off the event loop. */
export function listeningPorts(now = Date.now()): Map<number, number[]> {
  if (
    process.env.NODE_ENV !== "test" &&
    !portListing &&
    (!portCache || now - portCache.at > 30_000)
  ) {
    portListing = true;
    void execFileOff(
      "netstat",
      process.platform === "win32" ? ["-ano", "-p", "TCP"] : ["-ltnp"],
      { timeout: 15_000, maxBuffer: 1 << 24 },
    ).then(({ stdout: out }) => {
      portListing = false;
      const byPid = new Map<number, number[]>();
      for (const line of String(out || "").split("\n")) {
        const m =
          /^\s*TCP\s+(?:127\.0\.0\.1|0\.0\.0\.0|\[::\]|\[::1\]):(\d+)\s+\S+\s+LISTENING\s+(\d+)/i.exec(
            line,
          );
        if (!m) continue;
        const pid = Number(m[2]),
          port = Number(m[1]),
          list = byPid.get(pid) ?? [];
        if (!list.includes(port)) list.push(port);
        byPid.set(
          pid,
          list.sort((a, b) => a - b),
        );
      }
      portCache = { at: Date.now(), byPid };
    });
  }
  return portCache?.byPid ?? new Map();
}
/** Where a service answers (owner, 2 Dec: Services shows "address, up/down"): its PORT, a --port in its command, or
 * the lowest port its process listens on. */
export function serviceAddress(
  p: BgProc,
  ports: Map<number, number[]> = new Map(),
): string | null {
  const port =
    p.env?.PORT ??
    /(?:--port[ =]|PORT=)(\d{2,5})/.exec(p.command || "")?.[1] ??
    /localhost:(\d{2,5})|127\.0\.0\.1:(\d{2,5})/
      .exec(p.command || "")
      ?.slice(1)
      .find(Boolean);
  const listened =
    port ??
    (p.status === "running" && p.pid ? ports.get(p.pid)?.[0] : undefined);
  return listened && /^\d{2,5}$/.test(String(listened))
    ? `http://${LOOPBACK}:${listened}`
    : null;
}

/** Owner 22 Dec: a port forward to a server app was listed as a Mac preview, as if a second copy ran here. The server
 * port an `ssh -N -L` command leads to; undefined for every other command. */
export function forwardedPort(command = ""): number | undefined {
  if (
    !/^\s*(?:exec\s+)?(?:\S*\/)?ssh\s/.test(command) ||
    !/\s-[A-Za-z]*N[A-Za-z]*\s/.test(command)
  )
    return undefined;
  const port = Number(
    /\s-L\s*["']?(?:[^\s"':]+:)?[^\s"':]+:[^\s"':]+:(\d{1,5})["']?(?=\s|$)/.exec(
      command,
    )?.[1],
  );
  return port > 0 && port <= 65535 ? port : undefined;
}

export function servicesFor(
  ray: string,
  dirs: string[],
  list: BgProc[],
): ServiceRow[] {
  if (!/^[\w-]+$/.test(ray)) return [];
  // A ray name is letters, digits, _ and - only, so it needs no regex escaping.
  const word = new RegExp(`(^|[-_.])${ray}([-_.]|$)`, "i");
  const cmdHit = (c: string) =>
    dirs.some(
      (d) =>
        c.toLowerCase().includes(d.toLowerCase()) ||
        c.toLowerCase().includes(d.replaceAll("\\", "/").toLowerCase()),
    );
  const ports = listeningPorts();
  return list
    .filter((p) => {
      const dir = p.directory || p.workdir || "";
      return (
        (p.approved && p.group === ray) ||
        word.test(p.name) ||
        (dir && dirs.some((d) => inside(dir, d))) ||
        cmdHit(p.command || "")
      );
    })
    .map((p) => ({
      name: p.name,
      status: p.status,
      pid: p.pid || null,
      since: p.timestamp || null,
      directory: p.directory || p.workdir || "",
      command: (p.command || "").slice(0, 300),
      address: serviceAddress(p, ports),
      forward: forwardedPort(p.command),
      ...(p.approved ? { approved: true as const } : {}),
    }))
    .sort(
      (a, b) =>
        (a.status === "running" ? 0 : 1) - (b.status === "running" ? 0 : 1) ||
        a.name.localeCompare(b.name),
    );
}

/** The services the board runs for the project (.board/services.json), first, with their tailnet address. */
export function boardServices(projectDir: string): ServiceRow[] {
  let specs: ReturnType<typeof readSpecs>;
  try {
    specs = readSpecs(projectDir);
  } catch {
    return [];
  }
  return specs.map((s) => {
    const st = readState(projectDir, s.name),
      alive = serviceAlive(st),
      port = s.env?.PORT ? Number(s.env.PORT) : readPort(projectDir);
    return {
      name: s.name,
      backend: st?.backend,
      label: s.label,
      status:
        st?.wanted === "down"
          ? "stopped"
          : alive
            ? "running"
            : st?.status === "crashed"
              ? "crashed"
              : "starting",
      pid: alive ? st!.pid : null,
      since: st?.startedAt ?? null,
      directory: serviceCwd(projectDir, s),
      command: s.command,
      address:
        readTailnet(projectDir, s.name)?.url ??
        (port ? `http://${LOOPBACK}:${port}/` : null),
      restarts: st?.restarts ?? 0,
      lastExit: st?.lastExit,
      separateLogs: st?.separateLogs,
      forward: forwardedPort(s.command),
    };
  });
}

export function projectServices(
  raysRoot: string,
  ray: string,
  codeRoot = loadConfig().codeRoot,
): ServiceRow[] {
  const own = boardServices(path.join(raysRoot, ray));
  return [
    ...own,
    ...servicesFor(ray, projectDirs(raysRoot, ray, codeRoot), bgrunList())
      // Owner 11 Dec: the board itself is not one of the workspace services (stopping it would stop the whole board).
      .filter(
        (r) =>
          !own.some((o) => o.name === r.name) &&
          !/^arpeh-board(-\d+)?$/.test(r.name) &&
          r.name !== process.env.APETOWN_BGRUN_NAME,
      ),
  ];
}

export async function bgrunLogs(
  name: string,
  stream: "stdout" | "stderr" | "history",
) {
  if (isolated()) {
    if (stream === "history")
      return "History is kept outside this board. Open Output or Errors.";
    const text = (await approvedControl.logs(name, { lines: 100 }))[stream];
    return text.replace(/\[[0-?]*[ -/]*[@-~]/g, "").trim();
  }
  const flags = stream === "history" ? [] : [`--log-${stream}`];
  const result = await execFileOff(
    bgrunExe(),
    [name, "--logs", ...flags, "--lines", "100"],
    { timeout: 4000, maxBuffer: 256_000 },
  );
  if (result.status)
    throw new Error("The process manager could not read these logs.");
  return result.stdout.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, "").trim();
}
