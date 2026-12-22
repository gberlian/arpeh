import { readFileSync } from "node:fs";
import path from "node:path";
import { installDir } from "./config.ts";

/** Another board this one reaches (remote-boards.json in the board's data folder), e.g. the server board through the bridge. */
export type RemoteBoard = { name: string; url: string };
export function remoteBoards(dataDir = installDir()): RemoteBoard[] {
  try {
    const list = JSON.parse(readFileSync(path.join(dataDir, "remote-boards.json"), "utf8"));
    return Array.isArray(list) ? list.filter((b): b is RemoteBoard => typeof b?.name === "string" && typeof b?.url === "string" && /^https?:\/\//.test(b.url)) : [];
  } catch { return []; }
}
