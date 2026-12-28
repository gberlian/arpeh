/** The board is the only writer of preview state. The SDK owns the process and crash recovery. */
import { processBirth } from "./process-identity.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { installDir } from "./config.ts";
import { BgrunBackend } from "./service-backend.ts";
import { LOOPBACK } from "./project-port.ts";
import {
  logFile,
  serviceCwd,
  signature,
  streamFile,
  type ServiceSpec,
  type ServiceState,
} from "./services.ts";

type Row = {
  name: string;
  group: string | null;
  pid: number | null;
  /** unknown: bgrun could not read its state. It is never shown as stopped. */
  status: "running" | "stopped" | "unknown";
  ports: number[];
  guarded: boolean;
  adopted: boolean;
  startedAt: string | null;
  cwd: string;
  stdoutPath: string;
  stderrPath: string;
};
type Definition = ReturnType<typeof definition>;
interface LocalSdk {
  get(name: string): Promise<Row | null>;
  adopt(
    options: Definition & {
      pid: number;
      expect: { command: string; cwd: string; port: number };
    },
  ): Promise<Row>;
  release(name: string): Promise<Row>;
  restart(name: string, options: Definition): Promise<Row>;
  start(options: Definition): Promise<Row>;
  stop(name: string): Promise<Row>;
  logs(
    name: string,
    options: { lines: number },
  ): Promise<{ stdout: string; stderr: string }>;
  guardStatus(): Promise<{ running: boolean; pid: number | null }>;
  ensure(options: { name: string; guard: true }): Promise<Row>;
}
export async function previewSdk(
  home = path.join(installDir(), "preview-bgrun"),
): Promise<LocalSdk> {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const { createBgrun } = await import(
    new URL("./src/sdk.ts", import.meta.resolve("bgrun/package.json")).href
  );
  // A board running inside bgrun can inherit an absolute BGRUN_DB for the board itself.
  return createBgrun({ home: realpathSync(home), db: "bgrun.sqlite" });
}

function definition(dir: string, spec: ServiceSpec) {
  const ray = path.basename(dir),
    name = spec.name,
    port = Number(spec.env?.PORT);
  if (
    !/^[\w-]+$/.test(ray) ||
    !/^preview-[\w-]+$/.test(name) ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535
  )
    throw Error("Only a named board preview with its own port can transfer.");
  if (Object.keys(spec.env ?? {}).some((k) => k !== "PORT"))
    throw Error("Review this preview’s private environment before transfer.");
  const stdout = streamFile(dir, name, "stdout"),
    stderr = streamFile(dir, name, "stderr");
  return {
    name: BgrunBackend.id(ray, name),
    group: ray,
    cwd: serviceCwd(dir, spec),
    guard: true,
    detached: true,
    config: "",
    // Retain shell semantics, but let bgrun capture the two streams itself after the first restart.
    argv: ["/bin/bash", "-c", 'set -o posix; eval "$SERVICE_CMD"'],
    stdout,
    stderr,
    env: {
      PORT: String(port),
      BOARD_PROJECT: dir,
      SERVICE_CMD: spec.command,
      SERVICE_STDOUT: stdout,
      SERVICE_STDERR: stderr,
      SERVICE_LOG: logFile(dir, name),
    },
  };
}

async function healthy(port: number) {
  const res = await fetch(`http://${LOOPBACK}:${port}/`, {
    redirect: "manual",
    signal: AbortSignal.timeout(3000),
  });
  await res.body?.cancel();
  if (res.status < 200 || res.status >= 400)
    throw Error(`Preview returned HTTP ${res.status}.`);
}

function owned(row: Row | null, d: Definition): asserts row is Row {
  if (
    !row ||
    row.name !== d.name ||
    row.group !== d.group ||
    row.stdoutPath !== d.stdout ||
    row.stderrPath !== d.stderr
  )
    throw Error(
      "Preview registration missing or changed. No process was started.",
    );
}

function snapshot(st: ServiceState, row: Row): ServiceState {
  const changed = row.pid && st.pid !== row.pid;
  return {
    ...st,
    backend: "bgrun",
    status:
      row.status === "running"
        ? "running"
        : row.status === "unknown"
          ? st.status
          : st.wanted === "down"
            ? "stopped"
            : "crashed",
    pid: row.pid,
    birth: processBirth(row.pid),
    startedAt: row.startedAt ?? st.startedAt,
    restarts: st.restarts + (changed ? 1 : 0),
  };
}

/** The caller has suspended this preview's old manager. A port alone is not proof of ownership. */
export async function takePreview(
  b: LocalSdk,
  dir: string,
  spec: ServiceSpec,
  st: ServiceState,
  expected: number,
) {
  const d = definition(dir, spec),
    port = Number(d.env.PORT),
    pid = st.pid;
  if (
    !pid ||
    pid !== expected ||
    !st.separateLogs ||
    st.signature !== signature(spec) ||
    st.wanted !== "up" ||
    st.status !== "running" ||
    !st.startedAt
  )
    throw Error(
      "Preview changed or was not launched by this board. Refresh first.",
    );
  const birth = Date.parse(
    execFileSync("ps", ["-p", String(pid), "-o", "lstart="], {
      encoding: "utf8",
      env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
    }).trim() + " UTC",
  );
  if (!(Math.abs(birth - Date.parse(st.startedAt)) < 2500))
    throw Error("Preview PID was reused.");
  if (await b.get(d.name)) throw Error("Preview is already registered.");
  await healthy(port);
  const row = await b.adopt({
    ...d,
    pid,
    expect: { command: 'eval "$SERVICE_CMD"', cwd: d.cwd, port },
  });
  try {
    owned(row, d);
    if (
      row.pid !== pid ||
      !row.adopted ||
      !row.guarded ||
      !row.ports.includes(port) ||
      Date.parse(row.startedAt ?? "") !== birth ||
      !(await b.guardStatus()).running
    )
      throw Error("Takeover did not preserve identity or guard.");
    await b.logs(d.name, { lines: 1 });
    await healthy(port);
    return snapshot(st, row);
  } catch (error) {
    await b.release(d.name);
    throw error;
  }
}

// The guard may still hold the operation lock just after the new PID starts answering.
// Retry only the explicit lock refusal, never an ambiguous failure or a restart.
async function stopPreview(b: LocalSdk, name: string) {
  for (let i = 0; ; i++)
    try {
      return await b.stop(name);
    } catch (error) {
      if (
        i === 15 ||
        !(error instanceof Error) ||
        error.message !== `Process '${name}' operation is already in progress`
      )
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
}

export type PreviewOp =
  "sync" | "start" | "stop" | "restart" | "release" | "remove";
export async function managePreview(
  b: LocalSdk,
  dir: string,
  spec: ServiceSpec,
  st: ServiceState,
  op: PreviewOp,
  expected?: number,
): Promise<ServiceState> {
  const d = definition(dir, spec),
    name = d.name;
  let row = await b.get(name);
  owned(row, d);
  if (op === "release" || op === "remove") {
    if (op === "remove") await stopPreview(b, name);
    else {
      if (
        !expected ||
        row.pid !== expected ||
        st.pid !== expected ||
        !row.adopted ||
        signature(spec) !== st.signature
      )
        throw Error("Only the original running process can be handed back.");
      await healthy(Number(d.env.PORT));
    }
    const released = await b.release(name);
    const next = snapshot(st, released);
    delete next.backend;
    return next;
  }
  if (op === "stop") {
    row = await stopPreview(b, name);
    if (row.status === "unknown")
      throw Error("bgrun could not confirm that the preview stopped.");
    return snapshot({ ...st, wanted: "down" }, row);
  }
  if (op === "sync" && st.wanted === "down") return snapshot(st, row);
  if (op === "restart" || signature(spec) !== st.signature)
    row = await b.restart(name, d);
  else if (op === "start" && row.status === "stopped") row = await b.start(d);
  else if (!(await b.guardStatus()).running)
    row = await b.ensure({ name, guard: true });
  return snapshot({ ...st, wanted: "up", signature: signature(spec) }, row);
}
