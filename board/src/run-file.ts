// Runs one command to its end. Bun 1.2.21 sometimes never reports that a finished command ended (26 Dec: 3 of 48 test visits
// to a new project's Repo tab), and every git command queued behind it waited forever. So the process itself is watched too.
import { execFile } from "node:child_process";

export type ExecResult = {
  stdout: string;
  stderr: string;
  status: number;
  /** The process is gone, but neither its end nor its output was reported. */
  lost?: true;
};

function gone(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

export function runFile(
  file: string,
  args: string[],
  opts: { cwd?: string; timeout: number; maxBuffer: number },
  start: typeof execFile = execFile,
): Promise<ExecResult> {
  return new Promise((resolve) => {
    let watch: ReturnType<typeof setInterval> | undefined,
      exited = false,
      missing = 0;
    const until = performance.now() + opts.timeout + 2000;
    const end = (result: ExecResult) => {
      clearInterval(watch);
      resolve(result);
    };
    try {
      const child = start(
        file,
        args,
        { ...opts, encoding: "utf8", windowsHide: true },
        (error, stdout, stderr) =>
          end({
            stdout: String(stdout ?? ""),
            stderr: String(stderr ?? "") || (error ? error.message : ""),
            status: !error
              ? 0
              : typeof error.code === "number"
                ? error.code
                : 1,
          }),
      );
      child.once("exit", () => {
        exited = true;
      });
      // Four looks in a row, so an end that is only late is never taken for a lost one.
      watch = setInterval(() => {
        missing =
          !exited && child.pid !== undefined && gone(child.pid)
            ? missing + 1
            : 0;
        if (missing < 4 && performance.now() < until) return;
        end({
          stdout: "",
          stderr: "The command ended without reporting its result.",
          status: 1,
          lost: true,
        });
      }, 250);
    } catch (error) {
      end({ stdout: "", stderr: String(error), status: 1 });
    }
  });
}
