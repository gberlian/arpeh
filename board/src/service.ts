import { markedProcess, processMark } from "./process-identity.ts";
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  openSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { home, installDir, url, type Settings } from "./config.ts";
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function health(s: Settings): Promise<"owned" | "other" | "down"> {
  try {
    const r = await fetch(`${url(s)}/health`, {
      headers: { authorization: `Bearer ${s.token}` },
      signal: AbortSignal.timeout(3000),
    });
    return r.ok && (await r.json()).owned === true ? "owned" : "other";
  } catch {
    return "down";
  }
}
/** The board's process id, kept next to its log: a board that does not answer (busy machine, hung) is still stopped. */
const pidFile = () => path.join(installDir(), "board.pid");
const alive = (pid: number) => {
  if (!(pid > 0)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
};
function killPid(pid: number) {
  if (!alive(pid)) return;
  if (process.platform === "win32")
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  }
}
function recordedPid(): number {
  try {
    return markedProcess(pidFile());
  } catch {
    return 0;
  }
}
/** Kills the recorded board (and its children) when it is still alive; used when shutdown over HTTP did not work. */
async function killRecorded() {
  const pid = recordedPid();
  if (pid) {
    killPid(pid);
    for (let i = 0; i < 50 && alive(pid); i++) await delay(100);
  }
  rmSync(pidFile(), { force: true });
}
/** Owner 10 Dec: the board runs under bgrun, like every other background process, so it shows in bgrun's list with its
 * logs and can be restarted there. The default install is named arpeh-board; an install in another folder adds its port,
 * so two installs never replace each other. Uses the bgrun on PATH, else `bun x bgrun` for a new user. When bgrun cannot
 * be run at all the board starts as a plain detached process, as before. */
export const boardProcessName = (s: Settings) =>
  process.env.APETOWN_BGRUN_NAME ||
  (installDir() === path.join(home(), ".arpe")
    ? "arpeh-board"
    : `arpeh-board-${s.port}`);
function bgrun(args: string[], fetchIfMissing: boolean): boolean {
  const bun = process.versions.bun ? process.execPath : "bun";
  const tries: [string, string[]][] = [
    ["bgrun", args],
    ...(fetchIfMissing
      ? [[bun, ["x", "bgrun", ...args]] as [string, string[]]]
      : []),
  ];
  for (const [cmd, a] of tries) {
    const r = spawnSync(cmd, a, {
      stdio: "ignore",
      windowsHide: true,
      timeout: 120_000,
    });
    if (!r.error && r.status === 0) return true;
  }
  return false;
}
// The server bundles TSX and uses Bun APIs even when the installer/CLI runs in Node.
function serverCommand(s: Settings, dir: string): [string, ...string[]] {
  return [
    s.runtimeArgs.includes("--experimental-strip-types") ? "bun" : s.runtime,
    path.join(dir, "board", "src", "server.ts"),
  ];
}
function startUnderBgrun(s: Settings, dir: string): boolean {
  if (process.env.NODE_ENV === "test" || process.env.APETOWN_NO_BGRUN)
    return false;
  const q = (v: string) =>
    process.platform === "win32" ? `"${v}"` : `'${v.split("'").join("'\\''")}'`;
  // The data folder travels in the command itself, so a restart from bgrun starts the same board.
  const keep = ["APETOWN_HOME", "APETOWN_TEST_DIR"].filter(
    (k) => process.env[k],
  );
  const envPart =
    process.platform === "win32" || !keep.length
      ? ""
      : "env " + keep.map((k) => q(`${k}=${process.env[k]}`)).join(" ") + " ";
  const command = envPart + serverCommand(s, dir).map(q).join(" ");
  return bgrun(
    [
      "--name",
      boardProcessName(s),
      "--command",
      command,
      "--directory",
      dir,
      "--no-config",
      "--force",
    ],
    true,
  );
}
function lastLines(file: string): string {
  try {
    const lines = readFileSync(file, "utf8").trim().split("\n").slice(-20);
    return "\n" + lines.join("\n");
  } catch {
    return "";
  }
}
/** After uninstalling, the board leaves bgrun's list. A bgrun folder made for this board goes too when nothing else is listed. */
export function forgetBoard(s: Settings) {
  const store = path.join(home(), ".bgr");
  if (process.env.APETOWN_NO_BGRUN || !existsSync(store)) return;
  const name = boardProcessName(s);
  bgrun(["--delete", name], true);
  if (!s.ownsBgrun) return;
  const bun = process.versions.bun ? process.execPath : "bun";
  for (const [cmd, args] of [
    ["bgrun", ["--json"]],
    [bun, ["x", "bgrun", "--json"]],
  ] as [string, string[]][]) {
    const listed = spawnSync(cmd, args, {
      encoding: "utf8",
      windowsHide: true,
      timeout: 60_000,
    });
    if (listed.error || listed.status !== 0) continue;
    try {
      const rows = JSON.parse(listed.stdout) as { name: string }[];
      if (Array.isArray(rows) && rows.every((row) => row.name === name))
        rmSync(store, { recursive: true, force: true, maxRetries: 5 });
    } catch {
      /* An unreadable list is never taken as empty. */
    }
    return;
  }
}
export async function startBoard(s: Settings) {
  const state = await health(s);
  if (state === "owned") return;
  if (state === "other")
    throw new Error(`Port ${s.port} already belongs to another service`);
  const dir = installDir();
  mkdirSync(dir, { recursive: true });
  await killRecorded(); // a board from an earlier start that never answered
  if (startUnderBgrun(s, dir)) {
    for (const until = Date.now() + 30_000; Date.now() < until;) {
      const h = await health(s);
      if (h === "owned") return;
      if (h === "other") break;
      await delay(100);
    }
    bgrun(["--stop", boardProcessName(s)], false);
    throw new Error(
      `Board did not start; see its log with: bgrun ${boardProcessName(s)} --logs`,
    );
  }
  const fd = openSync(path.join(dir, "board.log"), "a");
  let failure: Error | undefined,
    pid = 0;
  try {
    const [cmd, ...args] = serverCommand(s, dir);
    const child = spawn(cmd, args, {
      cwd: dir,
      detached: true,
      windowsHide: true,
      stdio: ["ignore", fd, fd],
    });
    child.on("error", (e) => {
      failure = e;
    });
    child.unref();
    pid = child.pid ?? 0;
    if (pid) writeFileSync(pidFile(), processMark(pid) + "\n");
  } finally {
    closeSync(fd);
  }
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    if (failure) break;
    const h = await health(s);
    if (h === "owned") return;
    if (h === "other") {
      failure = new Error("Port is in use");
      break;
    }
    await delay(100);
  }
  // A board that did not come up must not stay behind (it kept running on every failed start before 2 Dec).
  await killRecorded();
  throw (
    failure ??
    new Error(
      `Board did not start; see ${path.join(dir, "board.log")}` +
        lastLines(path.join(dir, "board.log")),
    )
  );
}
export async function stopBoard(s: Settings) {
  const state = await health(s);
  if (state !== "down") bgrun(["--stop", boardProcessName(s)], false);
  if (state === "owned") {
    try {
      const r = await fetch(`${url(s)}/shutdown`, {
        method: "POST",
        headers: { authorization: `Bearer ${s.token}` },
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok)
        for (const until = Date.now() + 10_000; Date.now() < until;) {
          if ((await health(s)) === "down") break;
          await delay(100);
        }
    } catch {}
  }
  // Not answering is not stopped: whatever the recorded board still runs goes now.
  await killRecorded();
  if (state === "owned" && (await health(s)) !== "down")
    throw new Error("Board did not shut down");
}
