#!/usr/bin/env bun
/** Puts a chat's merged commit live on this computer's board and, when its live check passes, marks it ready for the server.
 *
 *   bun scripts/rollout/start.ts --what "pictures showing in replies" --check /tmp/check.ts
 *
 * Run it from the chat's checkout after merging. It pushes master, then goes on in the background: chats stay open, running
 * ones finish, the board restarts, the check runs, and the result arrives in the chat as a message.
 * --mac-only restarts this computer's board without sending anything to GitHub or the server, for when GitHub refuses the push.
 * The check gets the board's address and a screenshot folder; it exits 0 and prints LIVE CHECK PASSED last when all is well. */
import { spawn, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { installDir, settings } from "../../board/src/config.ts";
import { boardFolder, git, liveCheck, rollout } from "./ready.ts";

type Plan = {
  /** This restart ends only the board process, so it waits for no reply, marked or not. */
  repliesOutlive?: boolean;
  stage: string;
  root: string;
  ray: string;
  chat: string;
  main: string;
  commit: string;
  what: string;
  base: string;
  port: number;
  shots: string;
  macOnly?: boolean;
};
const stop = (text: string): never => {
  console.error(text);
  process.exit(1);
};
if (process.argv[2] === "--run")
  await run(JSON.parse(readFileSync(process.argv[3]!, "utf8")) as Plan);
else start();

function start() {
  const arg = (name: string) => {
    const i = process.argv.indexOf("--" + name);
    return i > 0 ? (process.argv[i + 1] ?? "") : "";
  };
  const what = arg("what"),
    check = arg("check");
  if (!what || !existsSync(check))
    stop(
      'Use: bun scripts/rollout/start.ts --what "<what changed>" --check <live check file>',
    );
  const here = path.resolve(import.meta.dir, "../..");
  const place =
    /^(.+)\/([^/]+)\/\.board\/harness\/chats\/([^/]+)\/checkout$/.exec(here) ??
    stop("Run this from a chat checkout.");
  const [, root, ray, chat] = place as unknown as [
    string,
    string,
    string,
    string,
  ];
  const port = settings().port,
    main = boardFolder(port),
    shared = (dir: string) =>
      git(dir, "rev-parse", "--path-format=absolute", "--git-common-dir").out;
  if (!main)
    stop("No board from a repository folder answers on port " + port + ".");
  if (shared(main) !== shared(here))
    stop(
      "The board on port " + port + " runs from another repository: " + main,
    );
  const commit = git(here, "rev-parse", "HEAD").out;
  for (const [name, dir] of [
    ["This checkout", here],
    ["The board folder " + main, main],
  ] as const) {
    const status = git(dir, "status", "--porcelain");
    if (!status.ok || status.out)
      stop(name + " has uncommitted changes:\n" + (status.out || status.error));
  }
  const live = git(main, "rev-parse", "HEAD").out;
  if (live !== commit)
    stop(
      "Merge first: the board folder is on " +
        live +
        ", this checkout on " +
        commit +
        ".",
    );
  const short = commit.slice(0, 12);
  if (
    spawnSync("pgrep", ["-f", "start[.]ts --run .*arpeh-rollout-" + short])
      .status === 0
  ) {
    console.log("A rollout of " + commit + " is already waiting.");
    return;
  }
  const macOnly = process.argv.includes("--mac-only");
  if (!macOnly) {
    const push = git(here, "push", "origin", commit + ":refs/heads/master");
    if (!push.ok) stop("Not pushed to GitHub: " + push.error);
  }
  const stage = mkdtempSync("/tmp/arpeh-rollout-" + short + "-");
  copyFileSync(check, path.join(stage, "live-check.ts"));
  const plan: Plan = {
    repliesOutlive: process.argv.includes("--replies-outlive"),
    stage,
    root,
    ray,
    chat,
    main,
    commit,
    what,
    port,
    base: "http://127.0.0.1:" + port,
    shots: ".board/scratch/shots/rollout-" + short,
    ...(macOnly ? { macOnly } : {}),
  };
  writeFileSync(path.join(stage, "plan.json"), JSON.stringify(plan, null, 2));
  // The report starts a turn from this process, so it must not carry this turn's own subscription and folders.
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env))
    if (!/^(APETOWN_|BGR|JSX_AI_|CLAUDE|ARPEH_COMMAND)/.test(key))
      env[key] = value;
  // The guard of agent commands lets a release go on after the reply that started it.
  env.ARPEH_RELEASE = short + "-" + process.pid;
  env.APETOWN_TEST_DIR = installDir();
  env.PATH = [
    "/opt/homebrew/bin",
    path.join(homedir(), ".local/bin"),
    path.join(homedir(), ".bun/bin"),
    "/opt/homebrew/sbin",
    "/usr/local/bin",
    "/usr/bin",
    "/bin",
    "/usr/sbin",
    "/sbin",
  ].join(":");
  const log = openSync(path.join(stage, "rollout.log"), "a");
  spawn(
    process.execPath,
    [
      path.join(here, "scripts/rollout/start.ts"),
      "--run",
      path.join(stage, "plan.json"),
    ],
    {
      detached: true,
      stdio: ["ignore", log, log],
      cwd: path.join(main, "board"),
      env,
    },
  ).unref();
  console.log(
    (macOnly ? "Mac only, not sent to GitHub: " : "GitHub master: ") +
      commit +
      "\nRollout queued on " +
      plan.base +
      "; it restarts the board once no running reply would be cut off.\nLog: " +
      stage +
      "/rollout.log\nScreenshots: " +
      plan.shots,
  );
}

function upgradeScript() {
  return path.join(homedir(), "Projects/bgrun/tools/mac-upgrade.sh");
}
/** This Mac still runs the older bgrun and has enough power to change that now. */
function upgradeDue(): boolean {
  const entry = path.join(
    homedir(),
    "Library/LaunchAgents/xyz.arpeh.apetown-board.plist",
  );
  if (
    process.platform !== "darwin" ||
    !existsSync(upgradeScript()) ||
    !existsSync(entry)
  )
    return false;
  const power =
      spawnSync("pmset", ["-g", "batt"], { encoding: "utf8" }).stdout ?? "",
    charge = Number(/([0-9]+)%/.exec(power)?.[1] ?? 100);
  if (!power.includes("Battery Power") || charge >= 40) return true;
  console.log("bgrun is not upgraded now: the battery is at " + charge + "%.");
  return false;
}
/** Owner 26 Dec: after a restart of the Mac every guarded service has to come back, which bgrun 4.3.2 does. Its own script
 * moves this Mac to it once and starts the board itself. It changes nothing while an agent replies, so the release waits
 * for such a moment first; without one the board starts as usual and the next release tries again. */
function upgradeBgrun(start: string, board: string) {
  if (!upgradeDue()) return;
  const done = spawnSync("/bin/sh", [upgradeScript()], {
    encoding: "utf8",
    env: { ...process.env, BOARD_START: start, BOARD_URL: board },
  });
  console.log((done.stdout ?? "") + (done.stderr ?? ""));
  return done.status === 1 && done.stdout.includes("Nothing was changed")
    ? undefined
    : done;
}
/** The other running services and their processes. */
function services(): Map<string, string> {
  const found = new Map<string, string>();
  try {
    const rows = JSON.parse(
      spawnSync("bgrun", ["--json"], { encoding: "utf8" }).stdout,
    ) as { name: string; pid?: number; status?: string }[];
    for (const row of rows)
      if (row.status === "running" && row.name !== "arpeh-board")
        found.set(row.name, String(row.pid));
  } catch {}
  return found;
}
/** What the upgrade left, for the report. */
function upgradeResult(before: Map<string, string>): string {
  const ask = (...args: string[]) =>
    spawnSync("bgrun", args, { encoding: "utf8" }).stdout ?? "";
  const version =
    /[0-9]+[.][0-9.]+/.exec(ask("--version"))?.[0] ?? "of an unknown version";
  // bgrun 3 takes a command it does not know for a service to start.
  const boot = version.startsWith("4") ? ask("boot", "status") : "",
    now = services(),
    changed = [...before]
      .filter(([name, pid]) => now.get(name) !== pid)
      .map(([name]) => name),
    back = [...now.keys()].filter((name) => !before.has(name));
  return (
    [
      "bgrun " +
        version +
        ", login entry " +
        (/boot entry +installed/.test(boot) ? "installed" : "NOT installed") +
        ".",
      changed.length
        ? "Services that stopped or restarted: " + changed.join(", ") + "."
        : "Other services running before, all with the same process now: " +
          before.size +
          ".",
      back.length ? "Services it started: " + back.join(", ") + "." : "",
    ]
      .filter(Boolean)
      .join(" ") + " "
  );
}

async function run(p: Plan) {
  const checkout = path.join(
      p.root,
      p.ray,
      ".board/harness/chats",
      p.chat,
      "checkout",
    ),
    shots = path.join(checkout, p.shots);
  const board = path.join(p.main, "board");
  const bun = (args: string[]) =>
    Bun.spawn([process.execPath, ...args], {
      cwd: p.main,
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    }).exited;
  const get = (url: string) =>
    fetch(p.base + url, { signal: AbortSignal.timeout(20_000) });
  const pid = () => {
    try {
      return String(
        (
          JSON.parse(
            spawnSync("bgrun", ["--json"], { encoding: "utf8", cwd: p.main })
              .stdout,
          ) as { name: string; pid?: number }[]
        ).find((s) => s.name === "arpeh-board")?.pid ?? "",
      );
    } catch {
      return "";
    }
  };
  // Serialize the handoff only. A second plan for a commit included in this restart
  // runs its own check against the same process instead of restarting it again.
  const { withRestartLock } = await import("./restart-lock.ts");
  const release = () =>
    bun(["board/src/wait-idle.ts", "--release", "--root", p.root]);
  let reused = "",
    othersBefore: Map<string, string> | undefined;
  const unlock = await withRestartLock(installDir());
  const receipt = path.join(installDir(), "rollout-running.json");
  const alreadyLive = () => {
    try {
      const old = JSON.parse(readFileSync(receipt, "utf8"));
      return old.commit === git(p.main, "rev-parse", "HEAD").out &&
        old.pid &&
        old.pid === pid()
        ? old.pid
        : "";
    } catch {
      return "";
    }
  };
  await rollout({
    repo: p.main,
    commit: p.commit,
    what: p.what,
    macOnly: p.macOnly,
    async hold() {
      reused = alreadyLive();
      if (reused) return;
      if (upgradeDue()) {
        const waited = await bun([
          "board/src/wait-idle.ts",
          "--port",
          String(p.port),
          "--timeout",
          "2700",
          "--hold",
          "--every-reply",
          "--own-chat",
          p.chat,
          "--hold-for",
          "180",
          "--root",
          p.root,
        ]);
        if (waited === 0) return;
        console.log(
          "bgrun is not upgraded now: there was no moment without a running reply.",
        );
      }
      for (
        const end = Date.now() + 7_200_000;
        Date.now() < end;
        await Bun.sleep(8000)
      ) {
        if (
          await bun([
            "board/src/wait-idle.ts",
            "--port",
            String(p.port),
            "--timeout",
            "7200",
            "--hold",
            ...(p.repliesOutlive ? ["--replies-outlive"] : []),
            "--root",
            p.root,
          ])
        ) {
          unlock(); // a rollout that gives up must not block the next one while it reports
          throw Error("turns were still running after two hours.");
        }

        if (
          await get("/api/board/running-turns")
            .then(
              (r) =>
                r.json() as Promise<{
                  turns: { chat: string; outlives?: boolean }[];
                }>,
            )
            .then(
              (d) =>
                d.turns.every(
                  (turn) =>
                    turn.outlives ||
                    (p.repliesOutlive && turn.chat !== "sign-in"),
                ),
              () => false,
            )
        )
          return;
        await release();
      }
      unlock();
      throw Error("the board never confirmed that no turn was running.");
    },
    async restart() {
      if (reused) {
        unlock();
        return reused;
      }
      const version = git(p.main, "rev-parse", "HEAD").out;
      const before = pid();
      if (!before) throw Error("arpeh-board was not found.");
      const start = path.join(installDir(), "board-bgrun-start.sh");
      const others = services(),
        moved = upgradeBgrun(start, p.base);
      const launch =
        moved ?? spawnSync("/bin/sh", ["-e", start], { stdio: "inherit" });
      if (launch.error) throw launch.error;
      if (launch.status !== 0)
        throw Error(
          "Board launcher failed: " +
            (launch.signal ?? "exit " + launch.status) +
            ".",
        );
      for (let i = 0; i < 60; i++) {
        await Bun.sleep(2000);

        const after = pid();
        if (
          after &&
          after !== before &&
          (await Promise.all([
            get("/health"),
            get("/api/rays/" + p.ray + "/chats/" + p.chat),
          ]).then(
            (all) => all.every((r) => r.ok),
            () => false,
          ))
        ) {
          writeFileSync(
            receipt,
            JSON.stringify({ commit: version, pid: after }),
          );
          unlock();
          console.log("Board PID " + before + " -> " + after);
          if (moved) othersBefore = others;
          return after;
        }
      }
      throw Error("the board did not come up with the new version.");
    },
    check() {
      mkdirSync(shots, { recursive: true });
      return liveCheck(
        path.join(p.stage, "live-check.ts"),
        [p.base, shots],
        board,
      );
    },
    async details() {
      await Bun.sleep(45_000);
      await bun(["scripts/rollout/measure.ts", p.base, p.ray, p.chat]);
      return (
        (othersBefore ? upgradeResult(othersBefore) : "") +
        "Log and page times: " +
        p.stage +
        "/rollout.log, screenshots: " +
        p.shots +
        ". Look at the screenshots and tell the owner the result."
      );
    },
    async release() {
      try {
        if (!reused) await release();
      } finally {
        unlock();
      }
    },
    async report(text) {
      const { queueProjectChat } = (await import(
        path.join(board, "src/harness/project-chats.ts")
      )) as typeof import("../../board/src/harness/project-chats.ts");
      const id = crypto.randomUUID();
      for (let i = 0; i < 360; i++) {
        try {
          queueProjectChat(p.root, p.ray, p.chat, {
            id,
            text,
            source: "event",
          });
          console.log("Reported to the chat: " + id);
          return;
        } catch (error) {
          if ((error as { status?: number }).status !== 409) throw error;
          await Bun.sleep(20_000);
        }
      }
      console.log("The chat stayed busy; not reported.");
    },
  });
  process.exit(0);
}
