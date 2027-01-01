/** Project services (owner, 2 Dec): long-running servers a project declares in <project>/.board/services.json as
 * [{name, command, cwd?, env?}]. The board starts each with PORT set to the project's port, restarts
 * it when it exits (backoff 1 s doubling to 60 s, reset after a minute up), adopts it again after a board restart (its
 * pid and wanted state live in .board/scratch/services/<name>.json; output goes to <name>.log there, so a restart loses
 * nothing), and stops it when its entry is removed or the owner stops it. Same on Windows, macOS and Linux. */
import { processBirth, stillRuns } from "./process-identity.ts";
import {
  managePreview,
  previewSdk,
  takePreview,
  type PreviewOp,
} from "./local-bgrun.ts";
import { handOver } from "./harness/hand-over.ts";
import { atomicWrite } from "./harness/tasks.ts";
import { randomUUID } from "node:crypto";
import {
  execFile,
  spawn,
  spawnSync,
  type ChildProcess,
} from "node:child_process";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { ensurePort, readPort, LOOPBACK } from "./project-port.ts";
import { tailnetEnabled, tailscaleTailnet, type Tailnet } from "./tailnet.ts";
import type { BoardFeatures } from "./config.ts";
import { rmSync } from "node:fs";
import { deliveryStore, readDeliveryPreviews } from "./delivery-projects.ts";

export type ServiceSpec = {
  name: string;
  label?: string;
  command: string;
  cwd?: string;
  env?: Record<string, string>;
};
export type ServiceState = {
  name: string;
  pid: number | null;
  /** When that program was born (process-identity.ts). */
  birth?: string;
  wanted: "up" | "down";
  status: "running" | "starting" | "crashed" | "stopped";
  restarts: number;
  startedAt: string | null;
  lastExit: string | null;
  signature: string;
  separateLogs?: boolean;
  backend?: "bgrun";
};
export type ServiceRow = {
  backend?: "bgrun";
  name: string;
  status: string;
  pid: number | null;
  port: number | null;
  url: string | null;
  listening: boolean;
  restarts: number;
  startedAt: string | null;
  lastExit: string | null;
  command: string;
  log: string[];
  tailnetUrl: string | null;
  tailnetDetail: string | null;
};

const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
export const servicesFile = (projectDir: string) =>
  path.join(projectDir, ".board", "services.json");
export const servicesDir = (projectDir: string) =>
  path.join(projectDir, ".board", "scratch", "services");
export const logFile = (projectDir: string, name: string) =>
  path.join(servicesDir(projectDir), `${name}.log`);
export const streamFile = (
  projectDir: string,
  name: string,
  stream: "stdout" | "stderr",
) => path.join(servicesDir(projectDir), `${name}.${stream}.log`);
export const serviceCwd = (projectDir: string, spec: ServiceSpec) =>
  spec.cwd ? path.resolve(projectDir, spec.cwd) : projectDir;
const stateFile = (projectDir: string, name: string) =>
  path.join(servicesDir(projectDir), `${name}.json`);
/** Where a service is on the owner's tailnet: {port, url, detail, at}; kept apart from the run state. */
const tailnetFile = (projectDir: string, name: string) =>
  path.join(servicesDir(projectDir), `${name}.tailnet.json`);
export type TailnetState = {
  port: number;
  url: string | null;
  detail: string;
  at: string;
};
export function readTailnet(
  projectDir: string,
  name: string,
): TailnetState | null {
  try {
    return JSON.parse(readFileSync(tailnetFile(projectDir, name), "utf8"));
  } catch {
    return null;
  }
}
const specPort = (projectDir: string, s: ServiceSpec) =>
  s.env?.PORT ? Number(s.env.PORT) : readPort(projectDir);
export const signature = (s: ServiceSpec) =>
  JSON.stringify([s.command, s.cwd ?? "", s.env ?? {}]);

function readWorkspaceSpecs(projectDir: string): ServiceSpec[] {
  const f = servicesFile(projectDir);
  if (!existsSync(f)) return [];
  const raw = JSON.parse(readFileSync(f, "utf8"));
  if (!Array.isArray(raw))
    throw new Error(
      "services.json must be a JSON array of {name, command, cwd, env}",
    );
  return raw.map((s: any, i: number) => {
    if (!s || typeof s.name !== "string" || !NAME.test(s.name))
      throw new Error(`service ${i + 1}: name must be letters, digits, . _ -`);
    if (typeof s.command !== "string" || !s.command.trim())
      throw new Error(`service ${s.name}: command is empty`);
    const env =
      s.env && typeof s.env === "object"
        ? Object.fromEntries(
            Object.entries(s.env).map(([k, v]) => [k, String(v)]),
          )
        : undefined;
    return {
      name: s.name,
      command: s.command,
      ...(typeof s.cwd === "string" && s.cwd ? { cwd: s.cwd } : {}),
      ...(env ? { env } : {}),
    };
  });
}
export function readSpecs(projectDir: string): ServiceSpec[] {
  return [
    ...readWorkspaceSpecs(projectDir),
    ...readDeliveryPreviews(projectDir),
  ];
}

/** Adds or replaces one service entry (by name). */
export function writeSpec(
  projectDir: string,
  spec: ServiceSpec,
): ServiceSpec[] {
  const list = readWorkspaceSpecs(projectDir)
    .filter((s) => s.name !== spec.name)
    .concat([spec]);
  readSpecsCheck(list);
  mkdirSync(path.dirname(servicesFile(projectDir)), { recursive: true });
  writeFileSync(servicesFile(projectDir), JSON.stringify(list, null, 2) + "\n");
  return list;
}
function readSpecsCheck(list: ServiceSpec[]) {
  for (const s of list) {
    if (!NAME.test(s.name)) throw new Error(`bad service name ${s.name}`);
    if (!s.command?.trim())
      throw new Error(`service ${s.name}: command is empty`);
  }
}

export function readState(
  projectDir: string,
  name: string,
): ServiceState | null {
  try {
    return JSON.parse(readFileSync(stateFile(projectDir, name), "utf8"));
  } catch {
    return null;
  }
}
function saveState(projectDir: string, st: ServiceState) {
  mkdirSync(servicesDir(projectDir), { recursive: true });
  atomicWrite(
    stateFile(projectDir, st.name),
    JSON.stringify(st, null, 2) + "\n",
  );
}

export const pidAlive = (pid: number | null | undefined) => {
  if (!pid || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
};

/** Whether the program this record names still runs, and not another one that got its number. */
export const serviceAlive = (st: ServiceState | null | undefined): boolean =>
  !!st && stillRuns(st, st.startedAt ?? undefined);
/** Ends the program a record names, never another one that got its number. */
export const endService = (st: ServiceState | null | undefined) => {
  if (st?.pid && serviceAlive(st)) killTree(st.pid);
};

export function killTree(pid: number): void {
  if (!pidAlive(pid)) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore",
    });
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {}
  }
  const until = Date.now() + 3000;
  while (pidAlive(pid) && Date.now() < until) spawnSync("sleep", ["0.1"]);
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
}

export function logTail(file: string, lines = 20): string[] {
  try {
    const size = statSync(file).size,
      n = Math.min(size, 16_000),
      buf = Buffer.alloc(n),
      fd = openSync(file, "r");
    try {
      readSync(fd, buf, 0, n, size - n);
    } finally {
      closeSync(fd);
    }
    return buf
      .toString("utf8")
      .split(/\r?\n/)
      .filter((l, i, a) => l || i < a.length - 1)
      .slice(-lines);
  } catch {
    return [];
  }
}

/** The process id listening on a local TCP port, or null (OS utilities, off the event loop). */
export async function portOwner(port: number): Promise<number | null> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const run = (exe: string, args: string[]) =>
    new Promise<string>((resolve) => {
      execFile(
        exe,
        args,
        {
          encoding: "utf8",
          windowsHide: true,
          timeout: 15_000,
          maxBuffer: 1 << 24,
        },
        (error, out) => resolve(error ? "" : String(out || "")),
      );
    });
  const local = (address: string) =>
    [LOOPBACK, [0, 0, 0, 0].join("."), "*", "[::]", "[::1]"].some(
      (host) => address === `${host}:${port}`,
    );
  const unique = (values: number[]) => {
    const pids = [
      ...new Set(values.filter((pid) => Number.isInteger(pid) && pid > 0)),
    ];
    return pids.length === 1 ? pids[0]! : null;
  };
  if (process.platform === "win32") {
    const out = await run("netstat", ["-ano", "-p", "TCP"]);
    return unique(
      out.split(/\r?\n/).flatMap((line) => {
        const [proto, address, , state, pid] = line.trim().split(/\s+/);
        return proto === "TCP" &&
          address &&
          local(address) &&
          state === "LISTENING"
          ? [Number(pid)]
          : [];
      }),
    );
  }
  // Field output includes the binding as well as the PID; do not adopt a non-local tailnet listener.
  const out = await run("lsof", [
    "-nP",
    `-iTCP:${port}`,
    "-sTCP:LISTEN",
    "-Fpn",
  ]);
  let pid = 0;
  const owners: number[] = [];
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    if (line.startsWith("n") && local(line.slice(1))) owners.push(pid);
  }
  if (out || process.platform !== "linux") return unique(owners);
  // Many Linux installations have iproute2 but not lsof. No additional package is required.
  const ss = await run("ss", ["-H", "-ltnp", `sport = :${port}`]);
  return unique(
    ss.split(/\r?\n/).flatMap((line) => {
      const parts = line.trim().split(/\s+/);
      if (parts[0] !== "LISTEN" || !parts[3] || !local(parts[3])) return [];
      return [...line.matchAll(/pid=(\d+)/g)].map((m) => Number(m[1]));
    }),
  );
}

export function portListening(port: number, timeoutMs = 600): Promise<boolean> {
  return new Promise((resolve) => {
    const s = connect({ port, host: LOOPBACK });
    const done = (ok: boolean) => {
      s.destroy();
      resolve(ok);
    };
    s.setTimeout(timeoutMs, () => done(false));
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
  });
}

/** Keep the log writers with the detached service so output continues across a board restart. */
function serviceBash() {
  const bash =
    process.platform === "win32"
      ? process.env.BOARD_SERVICE_SHELL || "C:/Program Files/Git/bin/bash.exe"
      : "/bin/bash";
  return existsSync(bash) ? bash : null;
}
function shellArgs(command: string): [string, string[]] {
  const bash = serviceBash();
  if (bash)
    return [
      bash,
      [
        "-c",
        'exec > >(tee -a "$SERVICE_STDOUT" "$SERVICE_LOG" >/dev/null) 2> >(tee -a "$SERVICE_STDERR" "$SERVICE_LOG" >/dev/null); set -o posix; eval "$SERVICE_CMD"',
      ],
    ];
  if (process.platform !== "win32")
    return [
      "/bin/sh",
      [
        "-c",
        'exec >>"$SERVICE_STDOUT" 2>>"$SERVICE_STDERR"; eval "$SERVICE_CMD"',
      ],
    ];
  return [
    process.env.ComSpec || "cmd.exe",
    [
      "/d",
      "/s",
      "/c",
      `(${command}) >>"%SERVICE_STDOUT%" 2>>"%SERVICE_STDERR%"`,
    ],
  ];
}

export function serviceLogs(
  projectDir: string,
  name: string,
  stream: "stdout" | "stderr" | "history",
  lines = 100,
): string[] {
  if (stream !== "history")
    return logTail(streamFile(projectDir, name, stream), lines);
  const history = logTail(logFile(projectDir, name), lines);
  if (serviceBash() && !readState(projectDir, name)?.backend) return history;
  return [
    ...history,
    ...(["stdout", "stderr"] as const).flatMap((channel) => {
      const output = logTail(streamFile(projectDir, name, channel), lines);
      return output.length ? [`--- ${channel}`, ...output] : [];
    }),
  ];
}

// Out-of-process agents cannot signal an SDK-owned PID or change its desired state directly.
const requestFile = (dir: string, name: string) =>
  path.join(servicesDir(dir), name + ".control");
export async function requestPreviewControl(
  dir: string,
  name: string,
  action: "stop" | "start" | "restart",
) {
  const file = requestFile(dir, name),
    id = randomUUID(),
    reply = file + "." + id;
  writeFileSync(
    file,
    JSON.stringify({ id, action, expires: Date.now() + 12000 }),
    { flag: "wx", mode: 0o600 },
  );
  for (let i = 0; i < 150; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!existsSync(reply)) continue;
    const result = readFileSync(reply, "utf8");
    rmSync(reply, { force: true });
    if (result !== "ok") throw Error(result);
    return;
  }
  throw Error("The board has not confirmed the action. Check preview status.");
}

type Entry = {
  ray: string;
  dir: string;
  spec: ServiceSpec;
  child?: ChildProcess;
  timer?: ReturnType<typeof setTimeout>;
  crashes: number;
  nextRestarts?: number;
};

type ManagerOptions = {
  previewHome?: string;
  pollMs?: number;
  maxBackoffMs?: number;
  baseBackoffMs?: number;
  rays?: () => string[];
  tailnet?: Tailnet | null;
  serializedServices?: boolean;
  adoptServiceOnExit?: boolean;
  probe?: typeof portListening;
  owner?: typeof portOwner;
};

// The server runs on Bun; the installer and port tools also import this module under Node.
export const independentPreviews =
  process.platform === "darwin" && !!process.versions.bun;

export class ServiceManager {
  private entries = new Map<string, Entry>();
  private tick?: ReturnType<typeof setInterval>;
  readonly raysRoot: string;
  readonly opts: ManagerOptions;
  // Plain fields, not parameter properties: the board also runs under Node with type stripping only.
  constructor(raysRoot: string, opts: ManagerOptions = {}) {
    this.raysRoot = raysRoot;
    this.opts = opts;
  }
  private tailnetBusy = new Set<string>();
  private closed = false;

  private key = (ray: string, name: string) => `${ray}\u0000${name}`;
  projectDir = (ray: string) => path.join(this.raysRoot, ray);

  /** Starts the keep-alive loop over every project that has a services.json. */
  start(): this {
    void this.syncAll();
    this.tick = setInterval(
      () => void this.syncAll(),
      this.opts.pollMs ?? 3000,
    );
    this.tick.unref?.();
    return this;
  }
  /** Stops the loop; with kill, also every service this manager runs (tests). The board leaves them running. */
  close(kill = false) {
    this.closed = true;
    if (this.tick) clearInterval(this.tick);
    for (const e of this.entries.values()) {
      if (e.timer) clearTimeout(e.timer);
      if (kill) {
        const st = readState(e.dir, e.spec.name);
        if (!st?.backend) endService(st);
      }
    }
    this.entries.clear();
  }

  private rays(): string[] {
    if (this.opts.rays) return this.opts.rays();
    try {
      return readdirSync(this.raysRoot).filter((n) => {
        if (n.startsWith(".")) return false;
        const dir = path.join(this.raysRoot, n);
        return (
          existsSync(servicesFile(dir)) ||
          existsSync(servicesDir(dir)) ||
          existsSync(deliveryStore(dir))
        );
      });
    } catch {
      return [];
    }
  }
  async syncAll() {
    for (const ray of this.rays()) {
      try {
        await this.sync(ray);
      } catch {}
    }
  }

  /** Brings one project's running services in line with its services.json. */
  private syncRunning = new Map<string, Promise<void>>();
  private syncQueued = new Map<string, Promise<void>>();
  sync(ray: string): Promise<void> {
    if (!this.opts.serializedServices) return this.syncNow(ray);
    const running = this.syncRunning.get(ray);
    if (running) {
      let queued = this.syncQueued.get(ray);
      if (!queued) {
        queued = running
          .catch(() => {})
          .then(() => {
            this.syncQueued.delete(ray);
            return this.sync(ray);
          });
        this.syncQueued.set(ray, queued);
      }
      return queued;
    }
    const work = this.syncNow(ray).finally(() => this.syncRunning.delete(ray));
    this.syncRunning.set(ray, work);
    return work;
  }
  // Serialize adoption, rollback, periodic status and explicit control for the same preview.
  private busy = new Map<string, Promise<ServiceState>>();
  private operate(
    ray: string,
    spec: ServiceSpec,
    op: PreviewOp | "adopt",
    pid?: number,
  ) {
    const dir = this.projectDir(ray),
      key = this.key(ray, spec.name);
    const work = (this.busy.get(key) ?? Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const st = readState(dir, spec.name);
        if (!st || this.closed) throw Error("No running preview.");
        const sdk = await previewSdk(this.opts.previewHome);
        if (this.closed) throw Error("Service manager closed.");
        if (op === "adopt") {
          const e = this.entries.get(key);
          if (
            st.backend ||
            !pid ||
            pid !== st.pid ||
            !e ||
            e.timer ||
            signature(e.spec) !== signature(spec)
          )
            throw Error("Preview is not ready for transfer.");
          if (await sdk.get(`${ray}.${spec.name}`))
            throw Error("Preview registration conflict.");
          // Detach exit/retry handling and persist the exclusion BEFORE registering the guard.
          e.child = undefined;
          saveState(dir, { ...st, backend: "bgrun" });
          try {
            const next = await takePreview(sdk, dir, spec, st, pid);
            saveState(dir, next);
            return next;
          } catch (error) {
            // Never let the old manager launch while an SDK registration might still exist.
            if (!(await sdk.get(`${ray}.${spec.name}`))) saveState(dir, st);
            throw error;
          }
        }
        if (!st.backend) throw Error("Preview is not managed by bgrun.");
        const next = await managePreview(sdk, dir, spec, st, op, pid);
        if (JSON.stringify(st) !== JSON.stringify(next)) saveState(dir, next);
        return next;
      })
      .finally(() => {
        if (this.busy.get(key) === work) this.busy.delete(key);
      });
    this.busy.set(key, work);
    return work;
  }
  transfer(ray: string, name: string, op: "adopt" | "release", pid: number) {
    const specs = readDeliveryPreviews(this.projectDir(ray)).filter(
      (s) => s.name === name,
    );
    if (specs.length !== 1 || !Number.isSafeInteger(pid) || pid <= 1)
      throw Error("Choose a single running project preview.");
    return this.operate(ray, specs[0]!, op, pid);
  }
  private controlled(
    ray: string,
    name: string,
    op: "stop" | "start" | "restart",
  ) {
    const dir = this.projectDir(ray);
    if (this.busy.has(this.key(ray, name)) || readState(dir, name)?.backend) {
      const spec = readSpecs(dir).find((s) => s.name === name);
      if (!spec) throw Error("No such preview.");
      return this.operate(ray, spec, op);
    }
  }
  private async syncManaged(ray: string, dir: string, spec: ServiceSpec) {
    const file = requestFile(dir, spec.name);
    if (!existsSync(file)) return this.operate(ray, spec, "sync");
    const { action, id, expires } = JSON.parse(readFileSync(file, "utf8"));
    if (
      typeof id !== "string" ||
      !/^[-a-f0-9]{36}$/.test(id) ||
      !["start", "restart", "stop"].includes(action)
    )
      throw Error("Invalid preview request.");
    // Consume before dispatch: a board restart must never replay a lifecycle action.
    rmSync(file);
    if (!(expires > Date.now())) return;
    try {
      await this.operate(ray, spec, action);
      atomicWrite(file + "." + id, "ok");
    } catch (error) {
      atomicWrite(
        file + "." + id,
        "Preview action failed. Check service logs.",
      );
      throw error;
    }
  }
  private current(e: Entry): boolean {
    const state = readState(e.dir, e.spec.name);
    return (
      !this.closed &&
      !state?.backend &&
      !this.busy.has(this.key(e.ray, e.spec.name)) &&
      this.entries.get(this.key(e.ray, e.spec.name)) === e &&
      state?.wanted !== "down"
    );
  }
  private async syncNow(ray: string): Promise<void> {
    if (this.closed) return;
    const dir = this.projectDir(ray);
    const specs = readSpecs(dir);
    const names = new Set(specs.map((s) => s.name));
    for (const [k, e] of this.entries)
      if (e.ray === ray && !names.has(e.spec.name)) {
        if (this.busy.has(k)) continue;
        if (readState(e.dir, e.spec.name)?.backend)
          await this.operate(ray, e.spec, "remove");
        else this.halt(e, "removed");
        this.entries.delete(k);
      }
    if (!specs.length) {
      await this.tailnetSync(ray, dir, specs);
      return;
    }
    ensurePort(dir);
    for (const spec of specs) {
      const k = this.key(ray, spec.name);
      if (this.busy.has(k)) continue;
      let e = this.entries.get(k);
      if (readState(dir, spec.name)?.backend) {
        this.entries.set(k, { ray, dir, spec, crashes: 0 });
        try {
          await this.syncManaged(ray, dir, spec);
        } catch (error) {
          console.error(
            `Cannot refresh bgrun preview ${ray}/${spec.name}:`,
            (error as Error).message,
          );
        }
        continue;
      }
      if (e && signature(e.spec) !== signature(spec)) {
        this.halt(e, "changed");
        this.entries.delete(k);
        e = undefined;
      }
      if (!e) {
        e = { ray, dir, spec, crashes: 0 };
        this.entries.set(k, e);
      }
      const st = readState(dir, spec.name);
      if (st?.wanted === "down") continue;
      if (e.timer) continue; // a restart is scheduled
      if (st && serviceAlive(st) && st.signature === signature(spec)) continue; // running (ours or adopted)
      endService(st); // left running with an old command
      // 2 Dec: after a board restart the old server still held the port, so every launch died with EADDRINUSE and was
      // retried each minute for ever (five demo services, 50+ restarts each, a spawn per minute while memory was short).
      // A port that already answers is adopted: the process listening on it becomes the service's pid.
      const port = specPort(dir, spec);
      // A timer-driven retry checks the port again only when exit adoption is enabled.
      // Ordinary syncs keep the kit's existing startup adoption behavior.
      if (
        port &&
        !e.child &&
        (e.nextRestarts === undefined || this.opts.adoptServiceOnExit) &&
        (await this.adopt(e, port, st))
      )
        continue;
      if (
        !this.current(e) ||
        ((this.opts.serializedServices || this.opts.adoptServiceOnExit) &&
          (e.child || e.timer))
      )
        continue;
      if (st && st.status !== "stopped" && st.startedAt && st.pid && !e.child) {
        // adopted process died while we were not watching it: counts as a crash
        this.scheduleRestart(e, st, `exited (pid ${st.pid} gone)`);
        continue;
      }
      const restarts = e.nextRestarts ?? st?.restarts ?? 0;
      e.nextRestarts = undefined;
      this.launch(e, restarts);
    }
    await this.tailnetSync(ray, dir, specs);
  }

  /** Serves each declared service's port on the tailnet (retried every minute on failure) and takes removed ones off. */
  private async tailnetSync(ray: string, dir: string, specs: ServiceSpec[]) {
    const t = this.opts.tailnet;
    if (!t) return;
    let files: string[] = [];
    try {
      files = readdirSync(servicesDir(dir)).filter((f) =>
        f.endsWith(".tailnet.json"),
      );
    } catch {}
    for (const f of files) {
      const name = f.slice(0, -".tailnet.json".length);
      if (specs.some((s) => s.name === name)) continue;
      const old = readTailnet(dir, name);
      rmSync(path.join(servicesDir(dir), f), { force: true });
      if (old?.url && !this.portInUse(old.port))
        await t.unexpose(old.port).catch(() => "");
    }
    if (!specs.length) return;
    ensurePort(dir);
    for (const s of specs) {
      const port = specPort(dir, s),
        have = readTailnet(dir, s.name),
        key = `${ray}/${s.name}`;
      if (!port || this.tailnetBusy.has(key)) continue;
      if (
        have &&
        have.port === port &&
        (have.url || Date.now() - Date.parse(have.at) < 60_000)
      )
        continue;
      this.tailnetBusy.add(key);
      try {
        const r = await t.expose(port);
        mkdirSync(servicesDir(dir), { recursive: true });
        writeFileSync(
          tailnetFile(dir, s.name),
          JSON.stringify(
            {
              port,
              url: r.url,
              detail: r.detail,
              at: new Date().toISOString(),
            },
            null,
            2,
          ) + "\n",
        );
      } catch {
      } finally {
        this.tailnetBusy.delete(key);
      }
    }
  }
  private portInUse(port: number): boolean {
    for (const ray of this.rays()) {
      const d = this.projectDir(ray);
      try {
        if (readSpecs(d).some((s) => specPort(d, s) === port)) return true;
      } catch {}
    }
    return false;
  }

  private async adopt(
    e: Entry,
    port: number,
    st: ServiceState | null,
  ): Promise<boolean> {
    if (!(await (this.opts.probe ?? portListening)(port))) return false;
    const owner = await (this.opts.owner ?? portOwner)(port);
    if (
      !owner ||
      owner === process.pid ||
      !pidAlive(owner) ||
      !this.current(e) ||
      e.child ||
      e.timer
    )
      return false;
    saveState(e.dir, {
      name: e.spec.name,
      pid: owner,
      birth: processBirth(owner),
      wanted: "up",
      status: "running",
      restarts: this.opts.adoptServiceOnExit ? (st?.restarts ?? 0) : 0,
      startedAt: new Date().toISOString(),
      lastExit: st?.lastExit ?? null,
      signature: signature(e.spec),
    });
    if (this.opts.adoptServiceOnExit) {
      e.crashes = 0;
      e.nextRestarts = undefined;
      try {
        appendFileSync(
          logFile(e.dir, e.spec.name),
          `--- port ${port} already served by pid ${owner}: adopted\n`,
        );
      } catch {}
    }
    return true;
  }
  private launch(e: Entry, restarts: number) {
    if (
      !this.current(e) ||
      ((this.opts.serializedServices || this.opts.adoptServiceOnExit) &&
        e.child)
    )
      return;
    const { dir, spec } = e;
    mkdirSync(servicesDir(dir), { recursive: true });
    const port = readPort(dir);
    const cwd = serviceCwd(dir, spec);
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("JSX_AI_")),
      ),
      ...(port ? { PORT: String(port) } : {}),
      BOARD_PROJECT: dir,
      ...(spec.env ?? {}),
      SERVICE_LOG: logFile(dir, spec.name),
      SERVICE_CMD: spec.command,
      SERVICE_STDOUT: streamFile(dir, spec.name, "stdout"),
      SERVICE_STDERR: streamFile(dir, spec.name, "stderr"),
    } as Record<string, string>;
    const [exe, args] = shellArgs(spec.command);
    const stamp = new Date().toISOString();
    try {
      appendFileSync(
        logFile(dir, spec.name),
        `\n--- ${stamp} start: ${spec.command}${port ? ` (PORT=${env.PORT})` : ""}\n`,
      );
    } catch {}
    let child: ChildProcess | undefined, pid: number | null;
    try {
      // A separate process group alone does not survive bgrun stopping the board's descendants.
      // On a Mac, start like a long reply and watch the saved identity just as after a restart.
      if (independentPreviews && spec.name.startsWith("preview-")) {
        pid = handOver([exe, ...args], { cwd, env }).pid;
      } else {
        child = spawn(exe, args, {
          cwd,
          env,
          stdio: "ignore",
          windowsHide: true,
          detached: process.platform !== "win32",
        });
        pid = child.pid ?? null;
      }
    } catch (err) {
      this.scheduleRestart(
        e,
        readState(dir, spec.name),
        `failed to start: ${err instanceof Error ? err.message : err}`,
      );
      return;
    }
    e.child = child;
    const st: ServiceState = {
      name: spec.name,
      pid,
      birth: processBirth(pid),
      wanted: "up",
      status: "running",
      restarts,
      startedAt: stamp,
      lastExit: readState(dir, spec.name)?.lastExit ?? null,
      signature: signature(spec),
      separateLogs: true,
    };
    saveState(dir, st);
    if (!child) return;
    child.on("error", (err) => {
      try {
        writeFileSync(
          logFile(dir, spec.name),
          `start error: ${err.message}\n`,
          { flag: "a" },
        );
      } catch {}
      if (
        (this.opts.serializedServices || this.opts.adoptServiceOnExit) &&
        this.current(e) &&
        e.child === child
      ) {
        e.child = undefined;
        this.scheduleRestart(
          e,
          readState(dir, spec.name),
          `failed to start: ${err.message}`,
        );
      }
    });
    child.on("exit", (code, signal) => {
      if (this.closed || e.child !== child) return;
      e.child = undefined;
      const now = readState(dir, spec.name);
      if (!now || now.pid !== pid) return;
      if (now.wanted === "down") {
        saveState(dir, {
          ...now,
          pid: null,
          status: "stopped",
          lastExit: `exit ${code ?? signal}`,
        });
        return;
      }
      this.scheduleRestart(e, now, `exit ${code ?? signal}`);
    });
  }

  private scheduleRestart(e: Entry, st: ServiceState | null, why: string) {
    if (!this.current(e)) return;
    const up = st?.startedAt ? Date.now() - Date.parse(st.startedAt) : 0;
    if (up > 60_000) e.crashes = 0;
    e.crashes++;
    const base = this.opts.baseBackoffMs ?? 1000,
      delay = Math.min(
        this.opts.maxBackoffMs ?? 60_000,
        base * 2 ** (e.crashes - 1),
      );
    const restarts = (st?.restarts ?? 0) + 1;
    saveState(e.dir, {
      name: e.spec.name,
      pid: null,
      wanted: "up",
      status: "crashed",
      restarts: st?.restarts ?? 0,
      startedAt: st?.startedAt ?? null,
      lastExit: `${why} at ${new Date().toISOString()}; restart in ${Math.round(delay / 1000)} s`,
      signature: signature(e.spec),
    });
    try {
      writeFileSync(
        logFile(e.dir, e.spec.name),
        `--- ${why}; restart in ${delay} ms\n`,
        { flag: "a" },
      );
    } catch {}
    e.timer = setTimeout(() => {
      e.timer = undefined;
      const now = readState(e.dir, e.spec.name);
      if (now?.wanted !== "down" && this.current(e)) {
        if (this.opts.serializedServices || this.opts.adoptServiceOnExit) {
          e.nextRestarts = restarts;
          void this.sync(e.ray).catch(() => {});
        } else this.launch(e, restarts);
      }
    }, delay);
    e.timer.unref?.();
  }

  private halt(e: Entry, why: string) {
    if (e.timer) {
      clearTimeout(e.timer);
      e.timer = undefined;
    }
    e.nextRestarts = undefined;
    const st = readState(e.dir, e.spec.name);
    e.child = undefined;
    endService(st);
    if (st)
      saveState(e.dir, {
        ...st,
        pid: null,
        status: "stopped",
        lastExit: `${why} at ${new Date().toISOString()}`,
      });
  }

  /** Owner or harness: stop a service and keep it stopped (also across board restarts) until started again. */
  async stop(ray: string, name: string): Promise<ServiceState> {
    const managed = this.controlled(ray, name, "stop");
    if (managed) return managed;
    const dir = this.projectDir(ray);
    if (!readSpecs(dir).some((s) => s.name === name))
      throw new Error(`no service ${name} in ${ray}`);
    const st = readState(dir, name);
    const e = this.entries.get(this.key(ray, name));
    saveState(dir, {
      ...(st ?? {
        name,
        pid: null,
        restarts: 0,
        startedAt: null,
        lastExit: null,
        signature: "",
      }),
      wanted: "down",
    } as ServiceState);
    if (e) this.halt(e, "stopped");
    else endService(st);
    const after = readState(dir, name)!;
    saveState(dir, { ...after, pid: null, wanted: "down", status: "stopped" });
    return readState(dir, name)!;
  }
  async startService(ray: string, name: string): Promise<ServiceState> {
    const managed = this.controlled(ray, name, "start");
    if (managed) return managed;
    const dir = this.projectDir(ray);
    if (!readSpecs(dir).some((s) => s.name === name))
      throw new Error(`no service ${name} in ${ray}`);
    const st = readState(dir, name);
    if (st)
      saveState(dir, {
        ...st,
        wanted: "up",
        ...(serviceAlive(st) ? {} : { status: "stopped", pid: null }),
      });
    const e = this.entries.get(this.key(ray, name));
    if (e) {
      e.crashes = 0;
      e.nextRestarts = undefined;
      if (e.timer) {
        clearTimeout(e.timer);
        e.timer = undefined;
      }
    }
    await this.sync(ray);
    return readState(dir, name)!;
  }
  async restart(ray: string, name: string): Promise<ServiceState> {
    const managed = this.controlled(ray, name, "restart");
    if (managed) return managed;
    const dir = this.projectDir(ray);
    const st = readState(dir, name);
    const e = this.entries.get(this.key(ray, name));
    if (e) this.halt(e, "restarted");
    else endService(st);
    const now = readState(dir, name);
    if (now)
      saveState(dir, { ...now, wanted: "up", pid: null, status: "stopped" });
    return this.startService(ray, name);
  }
}

/** The status of a project's services, for the API, the harness and checks. */
export async function servicesStatus(
  projectDir: string,
  lines = 20,
): Promise<{ port: number | null; services: ServiceRow[] }> {
  const port = readPort(projectDir);
  const specs = readSpecs(projectDir);
  const services = await Promise.all(
    specs.map(async (s): Promise<ServiceRow> => {
      const st = readState(projectDir, s.name);
      const alive = serviceAlive(st);
      const p = s.env?.PORT ? Number(s.env.PORT) : port;
      const status =
        st?.wanted === "down"
          ? "stopped"
          : alive
            ? "running"
            : st?.status === "crashed"
              ? "crashed"
              : st
                ? "starting"
                : "not started";
      return {
        name: s.name,
        backend: st?.backend,
        status,
        pid: alive ? st!.pid : null,
        port: p,
        url: p ? `http://${LOOPBACK}:${p}/` : null,
        listening: !!(p && alive && (await portListening(p))),
        restarts: st?.restarts ?? 0,
        startedAt: st?.startedAt ?? null,
        lastExit: st?.lastExit ?? null,
        command: s.command,
        log: serviceLogs(projectDir, s.name, "history", lines),
        tailnetUrl: readTailnet(projectDir, s.name)?.url ?? null,
        tailnetDetail: readTailnet(projectDir, s.name)?.detail ?? null,
      };
    }),
  );
  return { port, services };
}

/** The manager running in this process (the board), if any; harness tools call it directly when it is here. */
let active: ServiceManager | null = null;
export const activeServices = () => active;
export function startServiceManager(
  raysRoot: string,
  features?: Partial<BoardFeatures>,
): ServiceManager {
  active ??= new ServiceManager(raysRoot, {
    serializedServices: features?.serializedServices,
    adoptServiceOnExit: features?.adoptServiceOnExit,
    tailnet: tailnetEnabled() ? tailscaleTailnet() : null,
  }).start();
  return active;
}
export function setActiveServices(m: ServiceManager | null) {
  active = m;
}
