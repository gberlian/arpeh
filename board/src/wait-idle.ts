#!/usr/bin/env bun
/** Waits until no agent turn is running on the board, so a restart never cuts one off (owner 7 Dec: a restart killed a
 * turn 20 tools in, just before it replied).
 *
 * A turn the board handed over (harness/hand-over.ts) goes on across the restart, so it is not waited for.
 * --replies-outlive says the same of every turn: this restart ends only the board process. Sign-ins always finish first.
 * --every-reply waits for all of them, because bgrun is not moved to a new version while a reply runs. When only the chat
 * named with --own-chat still replies, new turns are held for up to --own-wait seconds (300): its next message would start
 * the moment that reply ends. --hold-for is how long the last hold may last (30 s).
 *
 *   bun C:/Code/arpe/board/src/wait-idle.ts [--port 5195] [--timeout 300] [--hold]
 *   bun C:/Code/arpe/board/src/wait-idle.ts --release
 *
 * Asks the running board for its running turns every 3 s. Exit 0 when none run (or the board does not answer: nothing
 * to cut off), 1 when turns are still running after the timeout (default 300 s), 2 when the board is too old to say.
 *
 * --hold (owner 22 Dec): only after the first idle reading, briefly close admission and verify idle again before the restart gets its
 * turn. The hold stays after exit 0 and the restarted board ends it. Any other exit, or --release when the restart
 * failed, ends it and starts what waited. --root names the workspaces folder (default: this installation's). */
import { settings } from "./config.ts";
import { resumeHeldTurns } from "./harness/project-chats.ts";
import { endHold, holdTurns } from "./harness/restart-hold.ts";
import { projectNames } from "./projects.ts";
const arg = (name: string, fallback: number) => {
  const i = Bun.argv.indexOf("--" + name);
  const v = i > 0 ? Number(Bun.argv[i + 1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
const port = arg("port", 5195),
  timeoutMs = arg("timeout", 300) * 1000;
const url = "http://127.0.0.1:" + port + "/api/board/running-turns";
const hold = Bun.argv.includes("--hold"),
  rootAt = Bun.argv.indexOf("--root");
const root =
  rootAt > 0
    ? Bun.argv[rootAt + 1]!
    : hold || Bun.argv.includes("--release")
      ? settings().root
      : "";
function release() {
  endHold(root);
  const chats = projectNames(root).flatMap((ray) => resumeHeldTurns(root, ray));
  console.log(
    "New turns may start again" +
      (chats.length ? "; started " + chats.length + " that waited." : "."),
  );
}
if (Bun.argv.includes("--release")) {
  release();
  process.exit(0);
}
if (hold) {
  for (const signal of ["SIGTERM", "SIGINT"] as const)
    process.on(signal, () => {
      release();
      process.exit(1);
    });
  console.log("Waiting for idle. Chats remain open.");
}
type Running = {
  ray: string;
  chat: string;
  turn: string;
  at: string;
  outlives?: boolean;
};
let goingOn = 0;
const allOutlive = Bun.argv.includes("--replies-outlive"),
  everyReply = Bun.argv.includes("--every-reply"),
  ownAt = Bun.argv.indexOf("--own-chat"),
  own = ownAt > 0 ? Bun.argv[ownAt + 1] : undefined;
let ownLeft = arg("own-wait", 300) * 1000,
  holding = 0;
const outlives = (turn: Running) =>
  !everyReply && (turn.outlives || (allOutlive && turn.chat !== "sign-in"));

async function running(): Promise<Running[] | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (response.status === 404) {
      console.log(
        "This board does not report running turns yet; check by hand before restarting.",
      );
      if (hold) release();
      process.exit(2);
    }
    if (!response.ok) return null;
    const { turns } = (await response.json()) as { turns: Running[] };
    goingOn = turns.filter(outlives).length;
    return turns.filter((turn) => !outlives(turn));
  } catch {
    return null;
  }
}

const started = Date.now();
let last = "",
  misses = 0;
for (;;) {
  const turns = await running();
  // A busy machine can miss one reading; only five in a row give up the restart.
  misses = turns ? 0 : misses + 1;
  if (!turns && hold) {
    if (misses < 5) {
      await Bun.sleep(3000);
      continue;
    }
    console.error("Cannot confirm idle; refusing restart.");
    process.exit(2);
  }
  if (!turns) {
    console.log(
      "Board not answering on port " + port + ": nothing to wait for.",
    );
    process.exit(0);
  }
  if (!turns.length) {
    if (hold) {
      holdTurns(root, arg("hold-for", 30) * 1000);
      const confirmed = await running();
      if (!confirmed || confirmed.length) {
        release();
        if (Date.now() - started >= timeoutMs) process.exit(1);
        await Bun.sleep(500);
        continue;
      }
    }
    console.log(
      (goingOn
        ? goingOn + " running turn(s) go on across the restart"
        : "No turn running") +
        (Date.now() - started > 1000
          ? " (waited " + Math.round((Date.now() - started) / 1000) + " s)"
          : "") +
        ".",
    );
    process.exit(0);
  }
  if (hold && own && turns.every((turn) => turn.chat === own)) {
    const now = Date.now();
    ownLeft -= holding ? now - holding : 0;
    holding = now;
    if (ownLeft <= 0) {
      console.log(
        "The reply of this chat went on; new turns are not held for it any longer.",
      );
      release();
      process.exit(1);
    }
    holdTurns(root, 30_000);
  } else if (holding) {
    holding = 0;
    release();
  }
  const line = turns
    .map((t) => t.ray + "/" + t.chat.slice(0, 8) + " since " + t.at)
    .join(", ");
  if (line !== last) {
    console.log("Waiting for " + turns.length + " running turn(s): " + line);
    last = line;
  }
  if (Date.now() - started > timeoutMs) {
    console.log(
      "Still running after " +
        Math.round(timeoutMs / 1000) +
        " s; not safe to restart.",
    );
    if (hold) release();
    process.exit(1);
  }
  await Bun.sleep(3000);
}

// A module, so its top-level awaits type-check.
export {};
