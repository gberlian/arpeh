/** One git process at a time for the board's background reads (Repos tab, commit evidence).
 * 1 Dec: starting a process on Windows blocks the event loop for tens of milliseconds, and the board started
 * dozens at once (three per repo per project every minute), which froze it for seconds. Here they run one after
 * another with a short pause between. 2 Dec: a start still blocked the loop 50-1400 ms on this machine, so the
 * processes are now started on a worker thread (off-thread.ts) and never block requests. */
import { execFileOff } from "./off-thread.ts";

export type GitResult = { stdout: string; stderr: string; status: number };
type Job = {
  dir: string;
  args: string[];
  maxBuffer: number;
  timeout: number;
  run: typeof execFileOff;
  resolve: (r: GitResult) => void;
};
/** Commands that change nothing, so one whose result was lost is asked once more. */
const READS = new Set([
  "log",
  "rev-parse",
  "rev-list",
  "for-each-ref",
  "ls-files",
  "status",
  "show",
  "diff",
  "merge-base",
]);
const readsOnly = ([name, first]: string[]) =>
  READS.has(name ?? "") ||
  (name === "remote" && (first === "-v" || first === "get-url"));
const queue: Job[] = [];
let busy = false;

export function gitQueued(
  dir: string,
  args: string[],
  opts: { maxBuffer?: number; timeout?: number; run?: typeof execFileOff } = {},
): Promise<GitResult> {
  return new Promise((resolve) => {
    queue.push({
      dir,
      args,
      maxBuffer: opts.maxBuffer ?? 1 << 22,
      timeout: opts.timeout ?? 15_000,
      run: opts.run ?? execFileOff,
      resolve,
    });
    if (!busy) next();
  });
}
export function gitQueueLength(): number {
  return queue.length + (busy ? 1 : 0);
}

function next(): void {
  const job = queue.shift();
  if (!job) {
    busy = false;
    return;
  }
  busy = true;
  const run = () =>
    job.run("git", ["-C", job.dir, ...job.args], {
      timeout: job.timeout,
      maxBuffer: job.maxBuffer,
    });
  void run()
    .then((r) => (r.lost && readsOnly(job.args) ? run() : r))
    .then((r) =>
      job.resolve({
        stdout: r.stdout,
        stderr: r.stderr,
        status: r.status ? 1 : 0,
      }),
    )
    .finally(() => setTimeout(next, 25));
}
