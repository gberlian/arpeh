import { processBirth, stillRuns } from "../process-identity.ts";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  closeSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { atomicWrite, tsRuntimeArgs } from "./tasks.ts";

export type JobOwner = { taskId: string; attempt: number };
type Job = {
  id: string;
  command: string;
  cwd: string;
  started: string;
  pid?: number;
  birth?: string;
  owner?: JobOwner;
};
const supervisor = fileURLToPath(
  new URL("background-job-cli.ts", import.meta.url),
);
const jobsDir = (root: string) => path.join(root, ".board", "scratch", "jobs");
const fileFor = (dir: string, id: string, extension: string) =>
  path.join(dir, id + "." + extension);

function readJob(dir: string, id: string): Job {
  if (!/^job-[\w-]+$/.test(id)) throw new Error(`No job ${id}`);
  return JSON.parse(readFileSync(fileFor(dir, id, "json"), "utf8"));
}

function jobs(root: string) {
  const dir = jobsDir(root);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort()
    .flatMap((file) => {
      try {
        return [readJob(dir, file.slice(0, -5))];
      } catch {
        return [];
      }
    });
}

function outcome(dir: string, job: Job): string | null {
  try {
    const code = readFileSync(fileFor(dir, job.id, "exit"), "utf8").trim();
    if (code) return `exit ${code}`;
  } catch {}
  if (!job.pid) return "lost before starting";
  return stillRuns(job, job.started) ? null : "lost before reporting an exit";
}

export function runBackground(
  root: string,
  command: string,
  cwd: string,
  owner?: JobOwner,
): string {
  if (!command.trim()) throw new Error("Command must not be empty");
  const started = new Date().toISOString();
  const id = `job-${started.replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-")}-${randomUUID().slice(0, 8)}`;
  const dir = jobsDir(root);
  mkdirSync(dir, { recursive: true });
  const job: Job = { id, command, cwd, started, owner };
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.startsWith("JSX_AI_"),
      ),
    ),
    HARNESS_JOB_LOG: fileFor(dir, id, "log"),
    HARNESS_JOB_EXIT: fileFor(dir, id, "exit"),
    HARNESS_JOB_CMD: command,
  };
  const child = spawn(process.execPath, [...tsRuntimeArgs(), supervisor], {
    cwd,
    env,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.once("error", () => atomicWrite(env.HARNESS_JOB_EXIT, "1\n"));
  atomicWrite(
    fileFor(dir, id, "json"),
    JSON.stringify({
      ...job,
      pid: child.pid,
      birth: processBirth(child.pid ?? null),
    }) + "\n",
  );
  child.unref();
  return `started ${id} (pid ${child.pid}); check it with job_status ${id}`;
}

function tailOf(file: string, lines: number): string {
  try {
    const size = statSync(file).size,
      fd = openSync(file, "r"),
      n = Math.min(size, 16_000),
      buf = Buffer.alloc(n);
    try {
      readSync(fd, buf, 0, n, size - n);
    } finally {
      closeSync(fd);
    }
    return ((size > n ? "…" : "") + buf.toString("utf8"))
      .split(/\r?\n/)
      .slice(-lines)
      .join("\n");
  } catch {
    return "";
  }
}

export function jobStatus(root: string, id?: unknown, lines?: unknown): string {
  const dir = jobsDir(root);
  if (!id)
    return (
      jobs(root)
        .slice(-15)
        .map(
          (job) =>
            `${job.id}: ${outcome(dir, job) ?? "running"}, started ${job.started}: ${job.command.slice(0, 100)}`,
        )
        .join("\n") || "no background jobs"
    );
  const job = readJob(dir, String(id));
  const n = Math.min(Math.max(Number(lines ?? 40) || 40, 1), 400);
  return `${job.id}: ${outcome(dir, job) ?? "running"}\n${tailOf(fileFor(dir, job.id, "log"), n)}`;
}

export async function waitForAttemptJobs(
  root: string,
  taskId: string,
  log: (text: string) => void,
) {
  const dir = jobsDir(root);
  // Include jobs left by an earlier attempt of the same task after a restart.
  const owned = jobs(root).filter((job) => job.owner?.taskId === taskId);
  const running = owned.filter((job) => outcome(dir, job) === null);
  if (running.length)
    log(
      `Waiting for ${running.length === 1 ? running[0]!.id : running.length + " background jobs"} before validation.`,
    );
  while (running.some((job) => outcome(dir, job) === null)) await sleep(1000);
  return owned
    .flatMap((job) => {
      const status = outcome(dir, job);
      if (!status || status === "exit 0") return [];
      return [
        `${job.id}: ${status}\n${tailOf(fileFor(dir, job.id, "log"), 15)}`,
      ];
    })
    .slice(-4)
    .join("\n");
}
