import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Owner 11 Dec: the document window's History tab. Every change of one file, newest first, read from the Git
 * repository the file lies in (the workspace's own, or a project's); an edit not committed yet comes first. */
import type { DocChange } from "./doc-history-types";
export type { DocChange } from "./doc-history-types";
const MAX_DIFF = 200_000;
/** History shows every change; this only bounds a file with a runaway number of commits. */
const MAX_CHANGES = 2000;
const HASH = /^[0-9a-f]{7,40}$/i;

function change(
  hash: string,
  at: string,
  author: string,
  subject: string,
  patch: string,
  selected = false,
): DocChange {
  const lines = patch.split("\n"),
    start = lines.findIndex((line) => line.startsWith("@@"));
  const head = start < 0 ? lines : lines.slice(0, start),
    body = start < 0 ? [] : lines.slice(start);
  const kind = head.some(
    (l) => l.startsWith("new file mode") || l === "--- /dev/null",
  )
    ? ("added" as const)
    : head.some(
          (l) => l.startsWith("deleted file mode") || l === "+++ /dev/null",
        )
      ? ("deleted" as const)
      : ("edited" as const);
  while (body.length && !body.at(-1)) body.pop();
  const text = body.join("\n");
  return {
    hash,
    at,
    author,
    subject,
    kind,
    added: body.filter((line) => line.startsWith("+")).length,
    removed: body.filter((line) => line.startsWith("-")).length,
    diff: text.length > MAX_DIFF ? text.slice(0, MAX_DIFF) + "\n…" : text,
    ...(selected ? { selected: true as const } : {}),
  };
}

/** Git in the nearest folder of the file that still exists, and the file as named from there. */
function gitOf(file: string) {
  let cwd = path.dirname(file);
  while (!existsSync(cwd) && path.dirname(cwd) !== cwd) cwd = path.dirname(cwd);
  const name = path.relative(cwd, file).split(path.sep).join("/");
  const git = (args: string[]) =>
    spawnSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 64_000_000,
      timeout: 20_000,
      windowsHide: true,
    });
  return { git, name };
}

/** range (owner 21 Dec): the commits of one turn (from..to); its changes are marked selected. A deleted file keeps its
 * History, read from the nearest folder that still exists. */
export function documentHistory(
  file: string,
  limit = MAX_CHANGES,
  range?: { from: string; to: string },
): DocChange[] {
  const { git, name } = gitOf(file);
  if (git(["rev-parse", "--is-inside-work-tree"]).stdout?.trim() !== "true")
    return [];
  const out: DocChange[] = [];
  if (existsSync(file)) {
    const now = () => new Date(statSync(file).mtimeMs).toISOString();
    if (git(["ls-files", "--error-unmatch", "--", name]).status !== 0) {
      if (git(["check-ignore", "-q", "--", name]).status !== 0)
        out.push({
          hash: "uncommitted",
          at: now(),
          author: "",
          subject: "Not committed yet",
          kind: "added",
          added: 0,
          removed: 0,
          diff: "",
        });
    } else {
      const pending = git(["diff", "HEAD", "--no-color", "-U2", "--", name]);
      if (pending.status === 0 && pending.stdout.includes("@@"))
        out.push(
          change("uncommitted", now(), "", "Not committed yet", pending.stdout),
        );
    }
  }
  const turn =
    range && HASH.test(range.from) && HASH.test(range.to)
      ? new Set(
          (git(["rev-list", range.from + ".." + range.to]).stdout ?? "")
            .split("\n")
            .filter(Boolean),
        )
      : new Set<string>();
  const log = git([
    "log",
    "--follow",
    "-n",
    String(limit),
    "--format=%x1e%H%x1f%an%x1f%aI%x1f%s",
    "-p",
    "--no-color",
    "-U2",
    "--",
    name,
  ]);
  if (log.status === 0)
    for (const block of log.stdout.split("\x1e").slice(1)) {
      const end = block.indexOf("\n"),
        head = (end < 0 ? block : block.slice(0, end)).split("\x1f");
      out.push(
        change(
          head[0] ?? "",
          head[2] ?? "",
          head[1] ?? "",
          head[3] ?? "",
          end < 0 ? "" : block.slice(end + 1),
          turn.has(head[0] ?? ""),
        ),
      );
    }
  return out;
}

/** Owner 29 Dec: the whole document before and after one of its changes, also under the name it had then. Null when the
 * change is not in its History. */
export function documentVersion(
  file: string,
  hash: string,
  limit = MAX_CHANGES,
): { before: string; after: string } | null {
  const { git, name } = gitOf(file);
  const show = (at: string) => {
    const out = git(["show", at]);
    return out.status === 0 ? out.stdout : "";
  };
  if (hash === "uncommitted")
    return existsSync(file)
      ? { before: show("HEAD:./" + name), after: readFileSync(file, "utf8") }
      : null;
  const log = git([
    "-c",
    "core.quotePath=false",
    "log",
    "--follow",
    "-n",
    String(limit),
    "--format=%x1e%H",
    "--name-status",
    "--",
    name,
  ]);
  if (log.status !== 0) return null;
  let now = (git(["rev-parse", "--show-prefix"]).stdout ?? "").trim() + name;
  for (const block of log.stdout.split("\x1e").slice(1)) {
    const lines = block.split("\n"),
      [status = "", from = now, to = from] = (
        lines.slice(1).find(Boolean) ?? ""
      ).split("\t");
    if (lines[0] === hash) {
      const after = status.startsWith("D") ? "" : show(hash + ":" + to);
      // A merge names no change of its own.
      return {
        before: !status
          ? after
          : status.startsWith("A")
            ? ""
            : show(hash + "^:" + from),
        after,
      };
    }
    now = from;
  }
  return null;
}
