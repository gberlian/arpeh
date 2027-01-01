/** Owner 24 Dec: a finished version reached the server board 50 minutes late, because a reply asked the owner to forward
 * it. The rollout itself now marks the version, and the server installs what branch server-ready points at. */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import path from "node:path";

export type Check = "PASSED" | "FAILED" | "SKIPPED" | "NOT FINISHED";
export type Ready = { marked: boolean; note: string };
export const READY_BRANCH = "server-ready";

export function git(repo: string, ...args: string[]) {
  const r = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    timeout: 60_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return {
    ok: r.status === 0,
    out: (r.stdout ?? "").trim(),
    error: (r.stderr ?? "").trim() || (r.error ? String(r.error) : ""),
  };
}

/** The report starts a turn from the rollout's process, and that turn starts the waiting ones. They must not carry the
 * subscription and folders of the turn that asked for the rollout, but need what the board gives every turn: its
 * workspace folder and its address, which requirement checks open. */
export function rolloutEnv(
  from: Record<string, string | undefined>,
  board: { root: string; base: string },
): Record<string, string | undefined> {
  return {
    ...Object.fromEntries(
      Object.entries(from).filter(
        ([key]) => !/^(APETOWN_|BGR|JSX_AI_|CLAUDE|ARPEH_COMMAND)/.test(key),
      ),
    ),
    APETOWN_WORKSPACE_ROOT: board.root,
    APETOWN_BOARD_URL: board.base,
  };
}

/** The repository folder the board listening on this port was started from. One repository can have several folders
 * (git worktrees), so the shared git folder does not tell which one the board runs. */
export function boardFolder(port: number): string {
  const lsof = (...args: string[]) =>
    spawnSync("lsof", args, { encoding: "utf8" }).stdout ?? "";
  const pid = lsof("-nP", "-tiTCP:" + port, "-sTCP:LISTEN")
    .trim()
    .split("\n")[0];
  if (!pid) return "";
  const cwd = lsof("-a", "-p", pid, "-d", "cwd", "-Fn")
    .split("\n")
    .find((line) => line.startsWith("n"))
    ?.slice(1);
  return cwd ? git(cwd, "rev-parse", "--show-toplevel").out : "";
}

/** Passes only when the check exits 0 and its last line is LIVE CHECK PASSED, so an empty or cut-off check never counts. */
export async function liveCheck(
  file: string,
  args: string[],
  cwd: string,
  limitMs = 600_000,
): Promise<Check> {
  if (!existsSync(file)) return "SKIPPED";
  const log = file + ".log";
  const child = Bun.spawn([process.execPath, file, ...args], {
    cwd,
    stdin: "ignore",
    stdout: Bun.file(log),
    stderr: "inherit",
  });
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    child.kill();
    setTimeout(() => child.kill(9), 5000).unref();
  }, limitMs);
  const code = await child.exited;
  clearTimeout(timer);
  const text = (
    await Bun.file(log)
      .text()
      .catch(() => "")
  ).trim();
  if (text) console.log(text);
  if (late) return "NOT FINISHED";
  if (code !== 0) return "FAILED";
  return text.split("\n").at(-1) === "LIVE CHECK PASSED" ? "PASSED" : "SKIPPED";
}

/** Moves server-ready forward to the commit. Never forced: GitHub refuses a commit that does not contain the current one. */
export async function markReady(
  repo: string,
  commit: string,
  retryMs = 10_000,
): Promise<Ready> {
  let problem = "";
  for (let i = 0; i < 3; i++) {
    if (i) await Bun.sleep(retryMs);
    const push = git(
      repo,
      "push",
      "origin",
      commit + ":refs/heads/" + READY_BRANCH,
    );
    const now = git(repo, "ls-remote", "origin", "refs/heads/" + READY_BRANCH);
    if (now.ok && now.out.split("\t")[0] === commit)
      return {
        marked: true,
        note:
          "Marked ready for the server: " +
          READY_BRANCH +
          " points at " +
          commit +
          ".",
      };
    problem = push.error || now.error || "GitHub does not show the new commit";
    if (/\[rejected\]/.test(problem)) break;
  }
  return {
    marked: false,
    note:
      "NOT marked ready for the server, the push of " +
      READY_BRANCH +
      " failed: " +
      problem.slice(0, 600),
  };
}

/** What the folder the board starts from holds now. */
function version(repo: string) {
  const status = git(repo, "status", "--porcelain");
  return (
    git(repo, "rev-parse", "HEAD").out +
    (status.ok && !status.out ? "" : " with uncommitted changes")
  );
}

export type Steps = {
  repo: string;
  commit: string;
  what: string;
  hold(): Promise<void>;
  restart(): Promise<string>;
  check(): Promise<Check>;
  release(): Promise<void>;
  report(text: string): Promise<void>;
  details?(): Promise<string>;
  retryMs?: number;
  /** GitHub does not have this commit: nothing is pushed, so the server never gets it. */ macOnly?: boolean;
};

/** Restart, live check, mark ready, report. Only the exact commit the board was started on and checked on is marked. */
/** Installs what the board's lock file names, right before the restart. A failure keeps the running board as it is. */
export function installPackages(board: string) {
  const done = spawnSync(
    process.execPath,
    ["install", "--frozen-lockfile", "--ignore-scripts"],
    { cwd: board, encoding: "utf8", timeout: 180_000 },
  );
  if (done.status !== 0)
    throw Error(
      "the board's packages could not be installed: " +
        (done.stderr || done.error?.message || "no reason given")
          .trim()
          .slice(-400),
    );
}

export async function rollout(p: Steps): Promise<Ready> {
  const finish = async (check: Check, ready: Ready, text: string) => {
    const file = path.join(
      git(p.repo, "rev-parse", "--path-format=absolute", "--git-common-dir")
        .out,
      "rollouts.jsonl",
    );
    appendFileSync(
      file,
      JSON.stringify({
        at: new Date().toISOString(),
        commit: p.commit,
        check,
        ...ready,
      }) + "\n",
    );
    console.log(ready.note);
    await p.report(text);
    return ready;
  };
  let started = "",
    pid = "";
  try {
    await p.hold();
    started = version(p.repo);
    pid = await p.restart();
  } catch (error) {
    await p.release();
    const ready = {
      marked: false,
      note: "NOT marked ready for the server: the live check did not run.",
    };
    return finish(
      "SKIPPED",
      ready,
      "The Mac board rollout of " +
        p.commit +
        " failed: " +
        (error as Error).message +
        " " +
        ready.note,
    );
  }
  const check = await p.check().catch((error) => {
    console.log(String(error));
    return "NOT FINISHED" as const;
  });
  const moved = [started, version(p.repo)].find((v) => v !== p.commit);
  const ready =
    check !== "PASSED"
      ? {
          marked: false,
          note:
            "NOT marked ready for the server: the live check result is " +
            check +
            ".",
        }
      : moved
        ? {
            marked: false,
            note:
              "NOT marked ready for the server: the board folder held " +
              moved +
              " during the check, not " +
              p.commit +
              ".",
          }
        : p.macOnly
          ? {
              marked: false,
              note: "NOT marked ready for the server: this version is live on the Mac only and was not sent to GitHub.",
            }
          : await markReady(p.repo, p.commit, p.retryMs);
  const details = (await p.details?.().catch((error) => String(error))) ?? "";
  return finish(
    check,
    ready,
    "The Mac board restarted on commit " +
      started +
      " (PID " +
      pid +
      ") with " +
      p.what +
      ". Live Chrome check: " +
      check +
      ". " +
      ready.note +
      (details ? " " + details : ""),
  );
}
