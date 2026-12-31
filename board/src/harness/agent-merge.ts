/** The agent merges its own branch (owner 7 Dec). A project agent works in its own checkout on its own branch; at the end
 * of every turn, and whenever it calls `merge`, the board:
 *   1. builds the repository's public documents from the workspace's sources into the checkout (doc-build.ts),
 *   2. commits whatever is uncommitted in the checkout, with the turn's summary as the message,
 *   3. rebases the branch onto the repository's current main branch (the branch checked out in the owner's folder),
 *   4. fast-forwards main, so the owner sees the work in the folder at once.
 * It never touches the owner's files: when the owner's uncommitted edits touch a file the merge would change, or main
 * cannot fast-forward, it says so in one plain line and tries again at the end of the next turn. A rebase conflict is
 * undone at once and the next turn starts by asking the agent to resolve it in its checkout. */
import { markedProcess, processMark } from "../process-identity.ts";
import {
  existsSync,
  linkSync,
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnAsync } from "./tasks.ts";
import { buildRepoDocs, type BuildOptions } from "../doc-build.ts";
import { generatedDir, isBuildOutput } from "./generated-paths.ts";

export type MergeResult = {
  status: "merged" | "nothing" | "blocked" | "conflict" | "failed";
  /** One plain line for the chat. */
  line: string;
  project?: string;
  repo?: string;
  main?: string;
  from?: string;
  to?: string;
  commits?: number;
  files?: string[];
  at?: string;
  /** Dependency or build folders the branch would add to main: it waits until they are removed and ignored. */
  generated?: string[];
};

async function git(dir: string, args: string[], timeout = 60_000) {
  return spawnAsync("git", args, { cwd: dir, timeout, max: 200_000 });
}
async function out(dir: string, args: string[]) {
  const r = await git(dir, args);
  if (r.status !== 0)
    throw Error(
      r.stderr
        .split(/\r?\n/)
        .find((l) => /^(fatal|error):/i.test(l.trim()))
        ?.replace(/^(fatal|error):\s*/i, "") || "git " + args[0] + " failed",
    );
  return r.stdout.trim();
}
const lines = (text: string) =>
  text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
const norm = (p: string) =>
  process.platform === "win32" ? p.toLowerCase() : p;
const sameDir = (a: string, b: string) =>
  norm(path.resolve(a)) === norm(path.resolve(b));

/** A commit message from the turn's reply: its first line as the subject, the rest (shortened) as the body. */
export function commitMessage(summary: string) {
  const text = summary.replace(/\r\n/g, "\n").trim();
  const raw = text.split("\n").find((l) => l.trim()) ?? "";
  const first = raw
    .replace(/^[#>*\-\s]+/, "")
    .replace(/[*_`]/g, "")
    .trim();
  const subject = (first || "Agent turn").slice(0, 300);
  const body = text !== raw.trim() ? text.slice(0, 2000) : "";
  return body ? subject + "\n\n" + body : subject;
}

/** Paths in `git status --porcelain` (both sides of a rename). */
function dirtyPaths(status: string) {
  return status
    .split(/\r?\n/)
    .filter((l) => l.length > 3)
    .flatMap((l) => l.slice(3).split(" -> "))
    .map((p) => p.replace(/^"|"$/g, "").replace(/\/$/, ""));
}

/** Owner 20 Dec: dependency or build folders the branch adds that main does not track yet (an agent committed
 * node_modules for lack of a .gitignore). A build folder the project keeps on purpose is allowed by a line !<folder>/
 * in the root .gitignore. */
async function addedGeneratedDirs(
  checkout: string,
  mainHead: string,
  head: string,
) {
  const added = lines(
    await out(checkout, [
      "diff",
      "--name-only",
      "--no-renames",
      "--diff-filter=A",
      mainHead,
      head,
    ]),
  );
  let ignore = "";
  try {
    ignore = readFileSync(path.join(checkout, ".gitignore"), "utf8");
  } catch {}
  const kept = new Set(
    lines(ignore)
      .filter((l) => l.startsWith("!"))
      .map((l) => l.slice(1).replace(/^\/|\/$/g, "")),
  );
  const dirs: string[] = [];
  for (const dir of new Set(
    added.map(generatedDir).filter((d): d is string => !!d),
  )) {
    if (
      isBuildOutput(dir) &&
      (kept.has(dir) || kept.has(path.posix.basename(dir)))
    )
      continue;
    if (await out(checkout, ["ls-tree", "--name-only", mainHead, dir]))
      continue;
    dirs.push(dir);
  }
  return {
    dirs,
    files: added.filter((f) => dirs.some((d) => f.startsWith(d + "/"))),
  };
}

/** Whether the checkout is in the middle of a rebase the agent is resolving. */
async function rebasing(checkout: string) {
  for (const name of ["rebase-merge", "rebase-apply"]) {
    const p = (
      await git(checkout, ["rev-parse", "--git-path", name])
    ).stdout.trim();
    if (p && existsSync(path.resolve(checkout, p))) return true;
  }
  return false;
}

async function mergeBranch(input: {
  repo: string;
  checkout: string;
  summary: string;
  project?: string;
  /** Builds the repository's public documents into the checkout first (workspace + repository folder name). */
  docs?: { workspace: string; repoName: string; opts?: BuildOptions };
  mainBranch?: string;
  /** The workspace agent: only its Markdown under docs/ is committed and merged, nothing else in its checkout. */
  documentsOnly?: true;
  /** A new branch nobody agreed to merge yet: its work is committed on the branch and goes no further. */
  hold?: boolean;
}): Promise<MergeResult> {
  const { repo, checkout, project } = input;
  const at = new Date().toISOString(),
    base = { project, repo, at };
  if (!existsSync(path.join(checkout, ".git")) || sameDir(repo, checkout))
    return { ...base, status: "nothing", line: "" };
  try {
    if (await rebasing(checkout)) {
      return {
        ...base,
        status: "conflict",
        line: "Not merged: your checkout is in the middle of a rebase. Finish it (git rebase --continue) or abort it, then merge.",
      };
    }
    let built: string[] = [];
    if (input.docs && !input.hold) {
      try {
        built = buildRepoDocs(
          input.docs.workspace,
          input.docs.repoName,
          checkout,
          input.docs.opts,
        ).written;
      } catch (error) {
        console.error("Building public documents:", (error as Error).message);
      }
    }
    // The private workspace may ignore everything. Never force-add all of docs/:
    // it may contain unrelated drafts, private sources or generated documents.
    const only: string[] = [];
    if (input.documentsOnly) {
      const candidates = await out(checkout, [
        "ls-files",
        "-z",
        "--modified",
        "--others",
        "--cached",
        "--",
        "docs/reports",
        "docs/research",
      ]);
      const reports = [...new Set(candidates.split("\0"))].filter(
        (name) =>
          /^docs\/(reports|research)\/\d{4}-\d{2}-\d{2}-.+\.md$/.test(name) &&
          lstatSync(path.join(checkout, name), {
            throwIfNoEntry: false,
          })?.isFile(),
      );
      if (!reports.length) return { ...base, status: "nothing", line: "" };
      only.push("--", ...reports.map((name) => ":(literal)" + name));
      await out(checkout, ["add", "-f", ...only]);
    }
    const pending = await out(
      checkout,
      input.documentsOnly
        ? ["diff", "--cached", "--name-only", ...only]
        : ["status", "--porcelain"],
    );
    if (pending) {
      if (!input.documentsOnly) await out(checkout, ["add", "-A"]);
      const r = await git(checkout, [
        "commit",
        "--quiet",
        "-m",
        commitMessage(input.summary),
        ...only,
      ]);
      if (r.status !== 0)
        return {
          ...base,
          status: "failed",
          line:
            "Not merged: the commit in the checkout failed (" +
            (lines(r.stderr + "\n" + r.stdout)[0] ?? "git commit failed") +
            ").",
        };
    }
    if (input.hold) return { ...base, status: "nothing", line: "" };
    const checkedOut = await out(repo, [
      "symbolic-ref",
      "--quiet",
      "--short",
      "HEAD",
    ]).catch(() => "");
    const main = input.mainBranch || checkedOut;
    if (!main)
      return {
        ...base,
        status: "blocked",
        line: "Not merged yet: the project folder is not on a branch. It merges at the end of the next turn once it is.",
      };
    const mainHead = await out(repo, ["rev-parse", "refs/heads/" + main]);
    const branchHead = await out(checkout, ["rev-parse", "HEAD"]);
    if (
      (
        await git(checkout, [
          "merge-base",
          "--is-ancestor",
          branchHead,
          mainHead,
        ])
      ).status === 0
    ) {
      return {
        ...base,
        main,
        status: "nothing",
        line: "",
        from: mainHead,
        to: mainHead,
      };
    }
    if (
      (
        await git(checkout, [
          "merge-base",
          "--is-ancestor",
          mainHead,
          branchHead,
        ])
      ).status !== 0
    ) {
      const r = await git(checkout, ["rebase", "--quiet", mainHead], 120_000);
      if (r.status !== 0) {
        const files = lines(
          (await git(checkout, ["diff", "--name-only", "--diff-filter=U"]))
            .stdout,
        );
        await git(checkout, ["rebase", "--abort"]);
        return {
          ...base,
          main,
          status: "conflict",
          files,
          line:
            "Not merged yet: the agent's changes conflict with " +
            main +
            (files.length ? " in " + files.slice(0, 5).join(", ") : "") +
            ". It resolves them in its checkout at the start of the next turn.",
        };
      }
    }
    const head = await out(checkout, ["rev-parse", "HEAD"]);
    const changed = lines(
      await out(checkout, [
        "-c",
        "core.quotePath=false",
        "diff",
        "--no-renames",
        "--name-only",
        mainHead,
        head,
      ]),
    );
    const others = input.documentsOnly
      ? changed.filter(
          (file) =>
            !/^docs\/(reports|research)\/\d{4}-\d{2}-\d{2}-.+\.md$/.test(file),
        )
      : [];
    if (others.length)
      return {
        ...base,
        main,
        status: "blocked",
        files: others.slice(0, 20),
        line:
          "The document is not saved to the workspace yet: this chat's branch also changes " +
          others.slice(0, 5).join(", ") +
          ". Only dated reports and research are merged from here.",
      };
    const generated = await addedGeneratedDirs(checkout, mainHead, head);
    if (generated.dirs.length) {
      const names = [
        ...new Set(generated.dirs.map((d) => path.posix.basename(d) + "/")),
      ];
      return {
        ...base,
        main,
        status: "blocked",
        generated: generated.dirs,
        files: generated.files.slice(0, 20),
        line:
          "Not merged: your branch adds " +
          generated.files.length +
          " files of installed dependencies or build output under " +
          generated.dirs.slice(0, 5).join(", ") +
          (generated.dirs.length > 5
            ? " and " + (generated.dirs.length - 5) + " more folders"
            : "") +
          ". Remove them from git (git rm -r --cached " +
          generated.dirs.join(" ") +
          "), add " +
          names.join(" and ") +
          " to .gitignore, commit, then merge. A build folder the project keeps on purpose is allowed by a line !<folder>/ in .gitignore.",
      };
    }
    // The selected branch can be different from the owner's working branch. Git updates only the selected ref,
    // atomically requiring its old tip and refusing to update another checked-out worktree.
    let ff;
    if (main !== checkedOut) {
      const worktrees = await out(repo, ["worktree", "list", "--porcelain"]);
      if (worktrees.split("\n").includes("branch refs/heads/" + main))
        return {
          ...base,
          main,
          status: "blocked",
          line: "Not merged: " + main + " is checked out in another worktree.",
        };
      ff = await git(repo, [
        "update-ref",
        "refs/heads/" + main,
        head,
        mainHead,
      ]);
    } else {
      const dirty = new Set(
        dirtyPaths(
          (await git(repo, ["status", "--porcelain", "--untracked-files=all"]))
            .stdout,
        ).map(norm),
      );
      const clash = changed.filter(
        (f) =>
          dirty.has(norm(f)) ||
          [...dirty].some((d) => norm(f).startsWith(d + "/")),
      );
      if (clash.length)
        return {
          ...base,
          main,
          status: "blocked",
          files: clash,
          line:
            "Not merged yet: your uncommitted edits in the project folder touch " +
            clash.slice(0, 5).join(", ") +
            ". It merges at the end of the next turn once you commit them.",
        };
      ff = await git(repo, ["merge", "--ff-only", "--quiet", head], 120_000);
    }
    if (ff.status !== 0)
      return {
        ...base,
        main,
        status: "blocked",
        line:
          main +
          " could not fast-forward to the agent's work, so it was not merged. It tries again at the end of the next turn.",
      };
    const commits = Number(
      await out(repo, ["rev-list", "--count", mainHead + ".." + head]).catch(
        () => "0",
      ),
    );
    const docs = built.length ? "; rebuilt " + built.join(", ") : "";
    return {
      ...base,
      main,
      status: "merged",
      from: mainHead,
      to: head,
      commits,
      files: changed,
      line:
        "Merged " +
        commits +
        " commit" +
        (commits === 1 ? "" : "s") +
        " into " +
        main +
        " (" +
        mainHead.slice(0, 7) +
        ".." +
        head.slice(0, 7) +
        "), " +
        changed.length +
        " file" +
        (changed.length === 1 ? "" : "s") +
        docs +
        ".",
    };
  } catch (error) {
    return {
      ...base,
      status: "failed",
      line:
        "Not merged: " +
        (error as Error).message +
        ". It tries again at the end of the next turn.",
    };
  }
}

/** Topics of one project can finish at the same moment, each in its own process. Their merges run one at a time, so each
 * rebases onto the main branch the previous one left. */
export const withMergeLock = <T>(
  repo: string,
  action: () => Promise<T>,
  waitMs = 5 * 60_000,
): Promise<T> =>
  withRepositoryLock(
    repo,
    "merge",
    Error("another chat of this project is still merging"),
    action,
    waitMs,
  );

/** One action of this name at a time in a repository, across processes. The lock file names its process; a dead process's
 * lock is taken over. */
export async function withRepositoryLock<T>(
  repo: string,
  name: string,
  busy: Error,
  action: () => Promise<T>,
  waitMs: number,
): Promise<T> {
  const common = path.resolve(
    repo,
    await out(repo, ["rev-parse", "--git-common-dir"]),
  );
  const lock = path.join(common, "arpeh-" + name + ".lock"),
    mine = lock + "." + randomUUID();
  const deadline = Date.now() + waitMs;
  writeFileSync(mine, processMark());
  try {
    for (;;) {
      try {
        linkSync(mine, lock);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
      let stale = false;
      try {
        stale =
          !markedProcess(lock) ||
          Date.now() - statSync(lock).mtimeMs > 15 * 60_000;
      } catch {}
      if (stale) {
        rmSync(lock, { force: true });
        continue;
      }
      if (Date.now() > deadline) throw busy;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    try {
      return await action();
    } finally {
      rmSync(lock, { force: true });
    }
  } finally {
    rmSync(mine, { force: true });
  }
}

export async function mergeAgentBranch(
  input: Parameters<typeof mergeBranch>[0],
): Promise<MergeResult> {
  const { repo, checkout, project } = input;
  if (!existsSync(path.join(checkout, ".git")) || sameDir(repo, checkout))
    return mergeBranch(input);
  try {
    return await withMergeLock(repo, () => mergeBranch(input));
  } catch (error) {
    return {
      project,
      repo,
      at: new Date().toISOString(),
      status: "failed",
      line:
        "Not merged: " +
        (error as Error).message +
        ". It tries again at the end of the next turn.",
    };
  }
}

/** The chat's last merge outcome per project, in <chat>/merge.json. */
export const mergeFile = (chatDir: string) => path.join(chatDir, "merge.json");
export function readMerges(chatDir: string): Record<string, MergeResult> {
  try {
    return JSON.parse(readFileSync(mergeFile(chatDir), "utf8"));
  } catch {
    return {};
  }
}
export function saveMerge(chatDir: string, key: string, result: MergeResult) {
  const all = { ...readMerges(chatDir), [key]: result };
  const temp = mergeFile(chatDir) + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, JSON.stringify(all));
    renameSync(temp, mergeFile(chatDir));
  } finally {
    rmSync(temp, { force: true });
  }
}

/** The line that starts a turn after a merge conflict: the agent resolves it in its checkout first. */
export function conflictNote(merges: Record<string, MergeResult>) {
  const generated = Object.values(merges)
    .filter((m) => m.status === "blocked" && m.generated?.length)
    .map(
      (m) =>
        "Before anything else: " +
        m.line.replace(
          /^Not merged: your branch/,
          "your branch was not merged into " +
            (m.main ?? "the main branch") +
            " of " +
            (m.repo ? path.basename(m.repo) : "the project") +
            " because it",
        ) +
        "\n",
    )
    .join("");
  const open = Object.values(merges).filter((m) => m.status === "conflict");
  if (!open.length) return generated ? generated + "\n" : "";
  return (
    generated +
    open
      .map(
        (m) =>
          "Before anything else: your branch conflicts with " +
          (m.main ?? "the main branch") +
          " of " +
          (m.repo ? path.basename(m.repo) : "the project") +
          (m.files?.length ? " in " + m.files.join(", ") : "") +
          ". In your checkout, run git rebase " +
          (m.main ?? "main") +
          ", resolve each conflict keeping both sides' intent, git add the files, git rebase --continue, run the tests, then call merge and say in your reply what you resolved.",
      )
      .join("\n") +
    "\n\n"
  );
}
