/** A saved process number alone proves nothing: numbers are used again, and inside bgrun's isolation they restart from 1
 * whenever the board restarts. A record therefore also keeps when its program was born, and only that program counts. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";

export type SavedProcess = {
  pid?: number | null;
  /** From processBirth. It names its own process number, so it never vouches for another one. */
  birth?: string;
};
type Seen = { birth: string; started: () => number };
/** null: that program has ended or belongs to another account. undefined: this computer cannot tell. */
type Look = Seen | null | undefined;

const hasProc = process.platform === "linux" && existsSync("/proc/self/stat");
let bootId: string | undefined;
function boot() {
  try {
    bootId ??= readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim();
  } catch {
    bootId = "";
  }
  return bootId;
}
function viaProc(pid: number): Look {
  let line: string;
  try {
    line = readFileSync("/proc/" + pid + "/stat", "latin1");
  } catch {
    return null;
  }
  // The name in brackets may itself hold spaces and brackets.
  const rest = line.slice(line.lastIndexOf(")") + 2).split(" ");
  if (rest[0] === "Z" || rest[0] === "X") return null;
  const ticks = Number(rest[19]);
  return {
    birth: pid + "@" + boot() + ":" + ticks,
    started: () =>
      (Number(
        /^btime ([0-9]+)$/m.exec(readFileSync("/proc/stat", "utf8"))?.[1],
      ) +
        ticks / 100) *
      1000,
  };
}
/** ps costs up to 20 ms and the board asks about every running reply each second. A found program is therefore remembered
 * for 30 s: stillRuns notices its end at once without ps, and macOS gives a number again only after all others. */
const recent = new Map<number, { until: number; look: Look }>();
function viaPs(pid: number): Look {
  const known = recent.get(pid);
  if (known && known.until > performance.now()) return known.look;
  const r = spawnSync("ps", ["-p", String(pid), "-o", "stat=,lstart="], {
    encoding: "utf8",
    timeout: 3000,
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  const [state = "", ...when] = (r.stdout ?? "").trim().split(/ +/),
    at = Date.parse(when.join(" ") + " UTC");
  let look: Look;
  if (state.startsWith("Z") || (!state && r.status === 1)) look = null;
  else if (Number.isFinite(at))
    look = { birth: pid + "@" + at / 1000, started: () => at };
  if (recent.size > 500) recent.clear();
  recent.set(pid, { until: performance.now() + (look ? 30_000 : 1000), look });
  return look;
}
type Ask = (pid: number, into: Uint8Array) => number;
let ask: Ask | null | undefined;
/** Owner 28 Dec: pages stayed empty because the board left requests unanswered since it started ps for this. macOS is
 * asked directly, without starting a program. undefined: it gave no answer, so ps decides. */
function viaKernel(pid: number): Look {
  if (process.platform !== "darwin" || !process.versions.bun) return undefined;
  if (ask === undefined)
    try {
      const { dlopen, ptr } = createRequire(import.meta.url)(
        "bun:ffi",
      ) as typeof import("bun:ffi");
      const lib = dlopen("/usr/lib/libSystem.B.dylib", {
        proc_pidinfo: {
          args: ["i32", "i32", "u64", "ptr", "i32"],
          returns: "i32",
        },
      });
      ask = (id, into) =>
        Number(lib.symbols.proc_pidinfo(id, 3, 0, ptr(into), into.length));
    } catch {
      ask = null;
    }
  // struct proc_bsdinfo: its status at 4, its number at 12, the second it started at 120.
  const info = new Uint8Array(136);
  if (!ask || ask(pid, info) !== info.length) return undefined;
  const view = new DataView(info.buffer);
  if (view.getUint32(12, true) !== pid) return undefined;
  if (view.getUint32(4, true) === 5) return null; // a zombie
  const second = Number(view.getBigUint64(120, true));
  return { birth: pid + "@" + second, started: () => second * 1000 };
}
function viaMac(pid: number): Look {
  const seen = viaKernel(pid);
  return seen === undefined ? viaPs(pid) : seen;
}
const look = (pid: number): Look =>
  hasProc
    ? viaProc(pid)
    : process.platform === "win32"
      ? undefined
      : viaMac(pid);

let own: string | undefined;
/** What to save beside a process number. Undefined where this computer cannot tell (Windows). */
export function processBirth(
  pid: number | null | undefined = process.pid,
): string | undefined {
  if (!pid || pid <= 0) return undefined;
  if (pid === process.pid) return (own ??= look(pid)?.birth);
  return look(pid)?.birth;
}

/** Clocks and ps round to a second, and a record may be stamped just before its program starts. */
const SLACK_MS = 5000;
/** Whether the program a record names is still running. `at` is when the record was made: without a saved birth, a program
 * that started later is another one that got the same number. Where nothing can be read, the number alone decides. */
export function stillRuns(
  saved: SavedProcess | null | undefined,
  at?: string | number,
): boolean {
  const pid = saved?.pid;
  if (!pid || !Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EPERM") return false;
    // The board and everything it starts share one account, and Linux lets an account signal its own programs.
    if (hasProc) return false;
  }
  const seen = look(pid);
  if (seen === null) return false;
  if (!seen) return true;
  if (saved.birth?.startsWith(pid + "@")) return saved.birth === seen.birth;
  const made = typeof at === "string" ? Date.parse(at) : at;
  if (made === undefined || !Number.isFinite(made)) return true;
  const started = seen.started();
  return !(started > made + SLACK_MS);
}

/** For code that is handed its own way to tell whether a process number is alive. */
export type Alive = (
  pid: number,
  saved?: { birth?: string; at?: string | number },
) => boolean;
export const isAlive: Alive = (pid, saved) =>
  stillRuns({ pid, birth: saved?.birth }, saved?.at);

/** The text of a lock file: the birth, which begins with the process number, or the number alone where there is none. */
export const processMark = (pid = process.pid) =>
  processBirth(pid) ?? String(pid);
/** The program a lock file names, or 0 when it has ended. A file without a birth is judged by when it was written.
 * Throws when the file cannot be read. */
export function markedProcess(file: string): number {
  const text = readFileSync(file, "utf8").trim(),
    pid = Number.parseInt(text, 10);
  const birth = text.includes("@") ? text : undefined;
  return stillRuns({ pid, birth }, statSync(file).mtimeMs) ? pid : 0;
}

/** Whether the program that writes a reply still runs. A reply saved without a birth, by an older version, gets an hour
 * between its message and its program: taking a running reply for a dead one would write it twice. */
export const replyRuns = (turn: SavedProcess & { at: string }) =>
  stillRuns(turn, Date.parse(turn.at) + 3_600_000);
