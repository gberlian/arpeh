// execFile on a worker thread, so starting a process never blocks the board's event loop (see spawn-worker.ts).
// Falls back to execFile on this thread when workers are unavailable (tests, other runtimes).
import { runFile, type ExecResult } from "./run-file.ts";
import { runCollect, type Collected } from "./run-collect.ts";

export type { ExecResult };
type Opts = { cwd?: string; timeout?: number; maxBuffer?: number };
let worker: Worker | null = null,
  broken = false,
  seq = 0;
const waiting = new Map<number, (r: any) => void>();

function getWorker(): Worker | null {
  if (
    broken ||
    (process.env.NODE_ENV === "test" &&
      process.env.RAY_BOARD_SPAWN_WORKER !== "1") ||
    typeof Worker === "undefined"
  )
    return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./spawn-worker.ts", import.meta.url).href);
    worker.onmessage = (e: MessageEvent) => {
      const done = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      done?.(e.data);
    };
    worker.onerror = () => {
      broken = true;
      worker = null;
      for (const [id, done] of waiting) {
        waiting.delete(id);
        done({ stdout: "", stderr: "spawn worker failed", status: 1 });
      }
    };
    (worker as any).unref?.();
    return worker;
  } catch {
    broken = true;
    return null;
  }
}

export function execFileOff(
  file: string,
  args: string[],
  opts: Opts = {},
): Promise<ExecResult> {
  const timeout = opts.timeout ?? 15_000,
    maxBuffer = opts.maxBuffer ?? 1 << 22;
  const w = getWorker();
  if (!w) return runFile(file, args, { cwd: opts.cwd, timeout, maxBuffer });
  return new Promise((resolve) => {
    const id = ++seq;
    // A lost answer must not hang its caller forever.
    const guard = setTimeout(() => {
      if (waiting.delete(id))
        resolve({ stdout: "", stderr: "timed out", status: 1 });
    }, timeout + 5_000);
    waiting.set(id, (r) => {
      clearTimeout(guard);
      resolve(r);
    });
    w.postMessage({ id, file, args, cwd: opts.cwd, timeout, maxBuffer });
  });
}

/** Drop-in for promisify(execFile): resolves { stdout, stderr }, rejects when the process fails. */
export async function execOff(
  file: string,
  args: string[],
  opts: Opts & { windowsHide?: boolean; encoding?: string } = {},
): Promise<{ stdout: string; stderr: string }> {
  const r = await execFileOff(file, args, opts);
  if (r.status)
    throw Object.assign(
      new Error(
        `Command failed: ${file} ${args.join(" ").slice(0, 200)}\n${r.stderr.slice(0, 500)}`,
      ),
      { stdout: r.stdout, stderr: r.stderr, code: r.status },
    );
  return { stdout: r.stdout, stderr: r.stderr };
}

/** A goal check's command on the worker thread: first and last `limit` bytes of output, tree killed on timeout. */
export function runCollectOff(
  argv: string[],
  cwd: string,
  timeoutMs: number,
  limit: number,
): Promise<Collected> {
  const w = getWorker();
  if (!w) return runCollect(argv, cwd, timeoutMs, limit);
  return new Promise((resolve) => {
    const id = ++seq;
    const guard = setTimeout(() => {
      if (waiting.delete(id))
        resolve({
          first: new Uint8Array(),
          last: new Uint8Array(),
          exitCode: null,
          timedOut: true,
          spawnError: null,
        });
    }, timeoutMs + 15_000);
    waiting.set(id, (r) => {
      clearTimeout(guard);
      resolve(
        r.stdout !== undefined
          ? {
              first: new Uint8Array(),
              last: new Uint8Array(),
              exitCode: null,
              timedOut: false,
              spawnError: r.stderr,
            }
          : r,
      );
    });
    w.postMessage({
      kind: "collect",
      id,
      argv,
      cwd,
      timeout: timeoutMs,
      limit,
    });
  });
}
