/** Owner 1 Jan: pressing "Not merged: 4 uncommitted files" on a branch page shows the diff. It holds everything the branch
 * has and the main branch lacks: its commits, and the files its agent changed or added without committing them.
 * GET /board/diff?ray=<workspace>&project=<id>&card=<branch card> */
import { lstat, readFile, readlink } from "node:fs/promises";
import path from "node:path";
import { branchMerges, mainBranch } from "./branch-merge.ts";
import { projectCodeRepository } from "./delivery-projects.ts";
import {
  parseUnifiedDiff,
  renderDiffHtml,
  type DiffFile,
} from "./diff-view.ts";
import { gitQueued } from "./git-queue.ts";
import { checkoutPath, listProjectChats } from "./harness/project-chats.ts";

const LARGE = 1_000_000,
  MOST = 300;

/** A file Git does not track yet, as a diff that adds all of it. */
async function addedFile(checkout: string, name: string) {
  const at = path.join(checkout, name),
    file: DiffFile = {
      path: name,
      oldPath: null,
      status: "added",
      adds: 0,
      dels: 0,
      hunks: [],
    },
    info = await lstat(at);
  if (info.isSymbolicLink() || info.isFile()) {
    if (info.size > LARGE) return { file, large: true };
    // A link is shown as its target, never as the file it points to.
    const bytes = info.isSymbolicLink()
      ? Buffer.from(await readlink(at))
      : await readFile(at);
    if (bytes.includes(0)) file.status = "binary";
    else if (bytes.length) {
      const lines = bytes.toString("utf8").replaceAll("\r", "").split("\n");
      if (!lines.at(-1)) lines.pop();
      file.adds = lines.length;
      file.hunks.push({
        oldStart: 0,
        newStart: 1,
        head: "",
        lines: lines.map((s, i) => ({ t: "+", s, o: null, n: i + 1 })),
      });
    }
  }
  return { file, large: false };
}

/** What a worktree has and the main branch lacks. It writes nothing there, not even the Git index: its agent may be
 * working in it now. */
export async function unmergedDiff(
  checkout: string,
  main: string,
): Promise<{ files: DiffFile[]; commits: string; notes: string[] } | null> {
  const read = (args: string[]) =>
      gitQueued(
        checkout,
        ["--no-optional-locks", "-c", "core.quotepath=false", ...args],
        { maxBuffer: 1 << 25 },
      ),
    base = await read(["merge-base", "refs/heads/" + main, "HEAD"]);
  if (base.status) return null;
  const tracked = await read([
      "diff",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      "--src-prefix=a/",
      "--dst-prefix=b/",
      "-U3",
      base.stdout.trim(),
      "--",
    ]),
    fresh = await read(["ls-files", "--others", "--exclude-standard", "-z"]),
    log = await read([
      "log",
      "--format=%h %s",
      "-n",
      "20",
      "refs/heads/" + main + "..HEAD",
    ]);
  if (tracked.status || fresh.status || log.status) return null;
  const files = parseUnifiedDiff(tracked.stdout),
    notes: string[] = [],
    names = fresh.stdout.split(String.fromCharCode(0)).filter(Boolean);
  for (const name of names.slice(0, MOST)) {
    try {
      const { file, large } = await addedFile(checkout, name);
      files.push(file);
      if (large) notes.push(name + " is over 1 MB, so its text is not shown.");
    } catch {
      // The agent removed it since it was listed.
    }
  }
  if (names.length > MOST)
    notes.push(names.length - MOST + " more new files are not shown.");
  return { files, commits: log.stdout.trim(), notes };
}

export async function renderBranchDiff(
  url: URL,
  root: string,
): Promise<Response> {
  const [ray, project, card] = ["ray", "project", "card"].map(
    (key) => url.searchParams.get(key) ?? "",
  ) as [string, string, string];
  if (![ray, project, card].every((id) => /^[a-z0-9][a-z0-9-]*$/.test(id)))
    return new Response("bad branch", { status: 400 });
  const repo = projectCodeRepository(root, ray, project),
    merge = repo && (await branchMerges(root, ray, project, card))[0],
    chat =
      merge &&
      listProjectChats(root, ray).find(
        (chat) =>
          chat.projectId === project &&
          chat.topic?.card === card &&
          chat.branch === merge.branch,
      );
  if (!repo || !merge || !chat)
    return new Response("This branch has no worktree yet.", { status: 404 });
  const open = merge.ahead || merge.changed,
    diff =
      merge.state === "unknown"
        ? null
        : open
          ? await unmergedDiff(
              checkoutPath(root, ray, chat.id),
              await mainBranch(root, ray, project, repo),
            )
          : { files: [], commits: "", notes: [] };
  if (!diff)
    return new Response("The worktree could not be read. Open it again.", {
      status: 503,
    });
  return new Response(
    renderDiffHtml({
      title: merge.line,
      meta: [],
      message: diff.commits,
      files: diff.files,
      note: diff.notes.join(" ") || undefined,
      embedded: url.searchParams.get("embed") === "1",
    }),
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
    },
  );
}
