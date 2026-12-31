// Runs one command, keeps the first and last `limit` bytes of its combined output, and kills its whole process tree
// after `timeoutMs`. Used by goal checks, on the spawn worker thread (see off-thread.ts).
import { guardCommand } from "./harness/command-guard.ts";
import { spawn, type ChildProcess } from "node:child_process";

export type Collected = {
  first: Uint8Array;
  last: Uint8Array;
  exitCode: number | null;
  timedOut: boolean;
  spawnError: string | null;
};

export async function killTree(child: ChildProcess): Promise<void> {
  if (!child.pid) return;
  if (process.platform === "win32") {
    // The shell is never used for command invocation or for termination.
    await new Promise<void>((resolve) => {
      const killer = spawn(
        "taskkill",
        ["/PID", String(child.pid), "/T", "/F"],
        { stdio: "ignore", windowsHide: true },
      );
      killer.once("error", () => resolve());
      killer.once("close", () => resolve());
    });
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {}
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {}
}

export async function runCollect(
  argv: string[],
  cwd: string,
  timeoutMs: number,
  limit: number,
): Promise<Collected> {
  let bytes = Buffer.alloc(0),
    first = Buffer.alloc(0),
    timedOut = false,
    spawnError: string | null = null;
  // A browser may start its own process group. Track it by ancestry and the
  // same inherited mark as card checks, not by the name of the program.
  const guard = guardCommand({ title: "A result check" });
  const child = spawn(argv[0]!, argv.slice(1), {
    env: { ...process.env, ...guard.env },
    cwd,
    shell: false,
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const collect = (chunk: Buffer | string) => {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (first.length < limit)
      first = Buffer.concat([first, b.subarray(0, limit - first.length)]);
    bytes = Buffer.concat([bytes, b]).subarray(-limit);
  };
  child.stdout?.on("data", collect);
  child.stderr?.on("data", collect);
  const done = new Promise<number | null>((resolve) => {
    child.once("error", (e) => {
      spawnError = String(e);
    });
    child.once("close", (code) => resolve(code));
  });
  let killing: Promise<void> | undefined;
  const stop = () => {
    if (killing) return;
    killing = killTree(child);
    // Detached descendants can hold the pipes even after the parent exited.
    child.stdout?.destroy();
    child.stderr?.destroy();
  };
  if (child.pid)
    guard.started(child.pid, (error) => {
      spawnError = error.message;
      stop();
    });
  const timer = setTimeout(() => {
    timedOut = true;
    stop();
  }, timeoutMs);
  try {
    const exitCode = await done;
    return {
      first: new Uint8Array(first),
      last: new Uint8Array(bytes),
      exitCode,
      timedOut,
      spawnError,
    };
  } finally {
    clearTimeout(timer);
    await killing;
    await guard.ended(timedOut || child.exitCode !== 0, true);
  }
}
