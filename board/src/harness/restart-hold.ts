/** Owner 22 Dec: a board restart waited hours for a moment with no agent working, so finished work never reached the
 * owner. While a restart is pending, running turns finish and new ones wait in their chat; the restarted board starts them.
 * The hold lives in the workspaces folder, which every turn's process is given, so it also works under an older board. */
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export type RestartHold = { at: string; until: string };
const holdFile = (root: string) => path.join(root, ".restart-hold.json");

/** The pending restart, or null. An expired or unreadable hold never blocks a chat. */
export function restartHold(root: string, now = Date.now()): RestartHold | null {
  try {
    const hold = JSON.parse(readFileSync(holdFile(root), "utf8")) as RestartHold;
    return Date.parse(hold.until) > now ? hold : null;
  } catch { return null; }
}
export function holdTurns(root: string, ms: number, now = Date.now()) {
  const file = holdFile(root), temp = file + "." + process.pid + ".tmp";
  writeFileSync(temp, JSON.stringify({ at:new Date(now).toISOString(), until:new Date(now + ms).toISOString() } satisfies RestartHold), { mode:0o600 });
  renameSync(temp, file);
}
export function endHold(root: string) { rmSync(holdFile(root), { force:true }); }
