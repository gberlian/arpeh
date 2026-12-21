import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";

/** Owner 11 Dec: the document window's History tab. Every change of one file, newest first, read from the Git
 * repository the file lies in (the workspace's own, or a project's); an edit not committed yet comes first. */
import type { DocChange } from "./doc-history-types";
export type { DocChange } from "./doc-history-types";
const MAX_DIFF = 200_000;
const HASH = /^[0-9a-f]{7,40}$/i;

function change(hash: string, at: string, author: string, subject: string, patch: string, selected = false): DocChange {
  const lines = patch.split("\n"), start = lines.findIndex(line => line.startsWith("@@"));
  const head = start < 0 ? lines : lines.slice(0, start), body = start < 0 ? [] : lines.slice(start);
  const kind = head.some(l => l.startsWith("new file mode") || l === "--- /dev/null") ? "added" as const
    : head.some(l => l.startsWith("deleted file mode") || l === "+++ /dev/null") ? "deleted" as const : "edited" as const;
  while (body.length && !body.at(-1)) body.pop();
  const text = body.join("\n");
  return { hash, at, author, subject, kind, added: body.filter(line => line.startsWith("+")).length, removed: body.filter(line => line.startsWith("-")).length,
    diff: text.length > MAX_DIFF ? text.slice(0, MAX_DIFF) + "\n…" : text, ...(selected ? { selected: true as const } : {}) };
}

/** range (owner 21 Dec): the commits of one turn (from..to); its changes are marked selected. A deleted file keeps its
 * History, read from the nearest folder that still exists. */
export function documentHistory(file: string, limit = 80, range?: { from: string; to: string }): DocChange[] {
  let cwd = path.dirname(file);
  while (!existsSync(cwd) && path.dirname(cwd) !== cwd) cwd = path.dirname(cwd);
  const name = path.relative(cwd, file).split(path.sep).join("/");
  const git = (args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64_000_000, timeout: 20_000, windowsHide: true });
  if (git(["rev-parse", "--is-inside-work-tree"]).stdout?.trim() !== "true") return [];
  const out: DocChange[] = [];
  if (existsSync(file)) {
    const now = () => new Date(statSync(file).mtimeMs).toISOString();
    if (git(["ls-files", "--error-unmatch", "--", name]).status !== 0) {
      if (git(["check-ignore", "-q", "--", name]).status !== 0) out.push({ hash: "uncommitted", at: now(), author: "", subject: "Not committed yet", kind: "added", added: 0, removed: 0, diff: "" });
    } else {
      const pending = git(["diff", "HEAD", "--no-color", "-U2", "--", name]);
      if (pending.status === 0 && pending.stdout.includes("@@")) out.push(change("uncommitted", now(), "", "Not committed yet", pending.stdout));
    }
  }
  const turn = range && HASH.test(range.from) && HASH.test(range.to)
    ? new Set((git(["rev-list", range.from + ".." + range.to]).stdout ?? "").split("\n").filter(Boolean)) : new Set<string>();
  const log = git(["log", "--follow", "-n", String(limit), "--format=%x1e%H%x1f%an%x1f%aI%x1f%s", "-p", "--no-color", "-U2", "--", name]);
  if (log.status === 0) for (const block of log.stdout.split("\x1e").slice(1)) {
    const end = block.indexOf("\n"), head = (end < 0 ? block : block.slice(0, end)).split("\x1f");
    out.push(change(head[0] ?? "", head[2] ?? "", head[1] ?? "", head[3] ?? "", end < 0 ? "" : block.slice(end + 1), turn.has(head[0] ?? "")));
  }
  return out;
}
