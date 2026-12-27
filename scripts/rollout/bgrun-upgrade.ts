/** Moves this Mac, as a step of a release, to the bgrun version that brings guarded services back after a restart. */
import { spawnSync } from "node:child_process";
import { existsSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

// The upgrade script of the bgrun project reads the same two names.
const BOARD = process.env.BOARD_NAME ?? "arpeh-board",
  ENTRY = process.env.BOARD_ENTRY ?? "xyz.arpeh.apetown-board";
const script = () =>
    path.join(homedir(), "Projects/bgrun/tools/mac-upgrade.sh"),
  entry = () => path.join(homedir(), "Library/LaunchAgents", ENTRY + ".plist");
const ask = (...args: string[]) =>
  spawnSync("bgrun", args, { encoding: "utf8" }).stdout ?? "";

/** This Mac still runs the older bgrun and has enough power to change that now. */
export function upgradeDue(): boolean {
  if (
    process.platform !== "darwin" ||
    !existsSync(script()) ||
    !existsSync(entry())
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
export function upgradeBgrun(start: string, board: string) {
  if (!upgradeDue()) return;
  const done = spawnSync("/bin/sh", [script()], {
    encoding: "utf8",
    env: { ...process.env, BOARD_START: start, BOARD_URL: board },
  });
  const said = done.stdout ?? "";
  console.log(said + (done.stderr ?? ""));
  if (done.status === 1 && said.includes("Nothing was changed")) return;
  if (said.includes("its login entry could not be installed")) finishUpgrade();
  return done;
}

/** Loading bgrun's login entry starts a guard at once. bgrun, still waiting for the old guard to end, can take the new one
 * for it and give up (once in six rehearsals, 27 Dec); its script then keeps the board's own entry. Asking again is enough.
 * The board's entry goes only when bgrun's is there and its guard runs. */
function finishUpgrade() {
  for (let i = 1; i <= 4; i++) {
    ask("boot", "install");
    const status = ask("boot", "status");
    if (!/boot entry +installed/.test(status) || !/guard +running/.test(status))
      continue;
    spawnSync("launchctl", [
      "bootout",
      "gui/" + process.getuid!() + "/" + ENTRY,
    ]);
    renameSync(entry(), entry() + ".moved-to-bgrun");
    console.log(
      "The login entry of bgrun was installed when asked again (" + i + ").",
    );
    return;
  }
  ask("boot", "remove");
  console.log(
    "The login entry of bgrun could not be installed; the board keeps its own.",
  );
}

/** The other running services and their processes. */
export function services(): Map<string, string> {
  const found = new Map<string, string>();
  try {
    const rows = JSON.parse(ask("--json")) as {
      name: string;
      pid?: number;
      status?: string;
    }[];
    for (const row of rows)
      if (row.status === "running" && row.name !== BOARD)
        found.set(row.name, String(row.pid));
  } catch {}
  return found;
}

/** What the upgrade left, for the report. */
export function upgradeResult(before: Map<string, string>): string {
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
