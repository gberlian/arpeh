import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

/** Added only by the board after authenticating a teammate. */
export const AUTHOR_HEADER = "x-arpeh-author";
export const memberAuthor = (req: Request) =>
  req.headers.get(AUTHOR_HEADER) || undefined;
/** The mark a workspace keeps with a teammate's messages and answers. It differs in every workspace. */
export const authorIn = (workspace: string, id: string) =>
  createHash("sha256")
    .update(workspace + ":" + id)
    .digest("hex")
    .slice(0, 24);
export const MEMBER_HEADER = "x-arpeh-member";
export const PEOPLE_ROUTE = /^\/api\/rays\/([a-z0-9][a-z0-9-]{0,63})\/people$/;

/** What a person may ask for: their own workspace's pages and data, a message to its agents, an answer to its decisions.
 * Everything else (other workspaces, settings, subscriptions, the people list itself) stays the owner's. */
export function memberMay(
  workspace: string,
  method: string,
  p: string,
  query: URLSearchParams,
  fullAccess = false,
): boolean {
  const rays = `/api/rays/${workspace}/`,
    board = `/api/board/project/${workspace}`;
  // Their own personal agent; whose conversation it is comes from who is signed in, never from the address.
  if (p === "/board/personal") return method === "GET";
  // Only the shell. The same scoped tree request supplies both views.
  if (p === "/board/workspaces") return method === "GET";
  if (p === "/api/personal" || p.startsWith("/api/personal/"))
    return method === "GET" || method === "POST";
  if (p === "/api/board/dictation")
    return method === "GET" || method === "POST";
  if (fullAccess && (method === "GET" || method === "POST")) {
    if (p === "/api/board/subscriptions")
      return query.get("workspace") === workspace;
    if (p === rays + "settings" || p === rays + "people") return true;
    if (p === board + "/edit") return method === "POST";
    if (p === "/api/board/subscription-usage")
      return method === "GET" && query.get("workspace") === workspace;
    const service =
      p.startsWith(rays) &&
      /^services\/[a-z0-9][a-z0-9._-]*\/(logs|start|stop|restart)$/i.exec(
        p.slice(rays.length),
      );
    if (service) return (method === "GET") === (service[1] === "logs");
    if (
      p.startsWith(rays) &&
      /^(?:chats\/[a-z0-9-]+\/stop|projects\/[a-z0-9-]+\/(?:edit|decisions|tasks(?:\/[a-z0-9-]+)?))$/.test(
        p.slice(rays.length),
      )
    )
      return true;
  }
  if (method === "GET" || method === "HEAD") {
    if (p === `/board/p/${workspace}` || p === `/board/w/${workspace}`)
      return true;
    if (
      p === board ||
      (p.startsWith(board + "/") &&
        /^(?:chat|usage|artifact|doc|doc-asset|decision|decision-image|card)$/.test(
          p.slice(board.length + 1),
        ))
    )
      return true;
    if (
      p.startsWith(rays) &&
      /^(?:assignments|uploads(?:\/[a-z0-9.-]+)?|feed|reply|agent|theme|route|chat|usage|model|docs|embed|source|book|pdf|history|projects(?:\/[a-z0-9-]+\/(?:artifacts(?:\/[a-z0-9-]+)?|tasks|code(?:\/commits)?|skills|decisions|status|summary|preview\/.+))?|chats(?:\/[a-z0-9-]+(?:\/(?:context|model|turns(?:\/[a-z0-9-]+)?))?)?|chat-images\/[a-z0-9._-]+)$/.test(
        p.slice(rays.length),
      )
    )
      return true;
    if (
      p.startsWith("/board/vendor/") ||
      p.startsWith("/board/client/") ||
      [
        "/board/notifications.js",
        "/board/sw.js",
        "/board/manifest.webmanifest",
        "/board/icon.svg",
        "/api/board/themes",
        "/api/board/projects",
        "/api/board/tree",
        "/api/board/search",
      ].includes(p)
    )
      return true;
    if (p === "/api/board/subscription-usage")
      return query.get("workspace") === workspace && !query.has("account");
    if (p === "/api/decisions/image") return query.get("ray") === workspace;
    if (p === "/api/board/shared/services")
      return query.get("project") === workspace;
    return false;
  }
  if (method !== "POST") return false;
  if (p === "/api/board/page-token" || p === "/api/decisions/answer")
    return true; // the answer's workspace is checked on its body
  return new RegExp(
    "^/api/rays/" +
      workspace +
      "/(?:assignments|read-marks|theme|projects(?:/[a-z0-9-]+/(?:chat|enable|topics))?|chats/[a-z0-9-]+(?:/(?:model|context|turns/[a-z0-9-]+))?)$",
  ).test(p);
}

const addressFile = (dir: string) => path.join(dir, "team-address.json");
export function teamAddress(dir: string): string | null {
  try {
    const v = JSON.parse(readFileSync(addressFile(dir), "utf8")).origin;
    return typeof v === "string" && new URL(v).origin === v ? v : null;
  } catch {
    return null;
  }
}
export function setTeamAddress(dir: string, value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) {
    rmSync(addressFile(dir), { force: true });
    return null;
  }
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z0-9+.-]*:[/][/]/i.test(text) ? text : "https://" + text,
    );
  } catch {
    throw Error("Enter an address such as board.example.org.");
  }
  if (
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw Error(
      "Enter an https address without a path, such as board.example.org.",
    );
  mkdirSync(dir, { recursive: true });
  const tmp = addressFile(dir) + "." + process.pid + ".tmp";
  writeFileSync(tmp, JSON.stringify({ origin: url.origin }, null, 2) + "\n", {
    mode: 0o600,
  });
  renameSync(tmp, addressFile(dir));
  return url.origin;
}

export const memberName = (req: Request) => {
  try {
    return (
      decodeURIComponent(req.headers.get(MEMBER_HEADER) ?? "").slice(0, 60) ||
      undefined
    );
  } catch {
    return undefined;
  }
};
