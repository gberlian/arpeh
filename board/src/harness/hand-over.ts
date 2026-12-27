import { COMMAND_MARK } from "./command-guard.ts";

/** Owner 24 Dec: a board update neither cuts off a running reply nor waits for it. bgrun ends a service together with
 * everything the service started, so a reply starts outside the board's process tree: bash puts it in a process group of
 * its own and ends at once, and bgrun's marks are left out. Only a Mac is known to leave such a reply alone: on Linux a
 * service can be ended with its whole control group, on Windows a reply stays the board's child. There a restart waits. */
export function handOver(
  command: string[],
  options: { env: Record<string, string | undefined>; cwd: string },
): { pid: number; outlives?: true } {
  const cwd = options.cwd,
    env = Object.fromEntries(
      Object.entries(options.env).filter(
        ([key]) => !key.startsWith("BGR_") && key !== COMMAND_MARK,
      ),
    );
  if (process.platform === "win32") {
    const child = Bun.spawn(command, {
      env,
      cwd,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "inherit",
    });
    child.unref();
    return { pid: child.pid };
  }
  const started = Bun.spawnSync(
    [
      "bash",
      "-c",
      'set -m; "$@" </dev/null >/dev/null & echo $!',
      "bash",
      ...command,
    ],
    { env, cwd, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  const pid = Number(started.stdout.toString().trim());
  if (!started.success || !Number.isInteger(pid) || pid <= 0)
    throw Error("Its process did not start.");
  return process.platform === "darwin" ? { pid, outlives: true } : { pid };
}
