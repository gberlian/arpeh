/** The Repos tab (owner 30 Nov: "where is Repos tab ... how do I see what repos we are working on and their commits"):
 * the project's own folder plus every repo its README lists, each with branch, uncommitted files and newest commits. */
import { spawnSync } from "node:child_process";
import { gitQueued } from "./git-queue.ts";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.ts";
import { readmeRepoNames, readmeRepos } from "./git-reader.ts";

export type RepoCommit = {
  hash: string;
  at: string;
  subject: string;
  files?: string[];
};
export type RepoRow = {
  name: string;
  path: string;
  branch: string;
  dirty: number;
  commits: RepoCommit[];
  error?: string;
};

const git = (dir: string, args: string[]) =>
  spawnSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 10_000,
    maxBuffer: 1 << 22,
  });

export function repoRow(dir: string, limit = 8): RepoRow {
  const name = path.basename(dir);
  if (!existsSync(path.join(dir, ".git")))
    return {
      name,
      path: dir,
      branch: "",
      dirty: 0,
      commits: [],
      error: "not a git repo",
    };
  const log = git(dir, ["log", `-${limit}`, "--format=%h%x09%cI%x09%s"]);
  const commits = (log.stdout || "")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [hash, at, ...rest] = l.split("\t");
      return { hash, at, subject: rest.join("\t") };
    });
  const branch = (git(dir, ["branch", "--show-current"]).stdout || "").trim();
  const dirty = (git(dir, ["status", "--porcelain"]).stdout || "")
    .split(/\r?\n/)
    .filter(Boolean).length;
  return {
    name,
    path: dir,
    branch,
    dirty,
    commits,
    ...(log.status
      ? { error: (log.stderr || "git log failed").trim().slice(0, 200) }
      : {}),
  };
}

// The project page refreshes often: git runs at most every two minutes per project, off the event loop and one
// process at a time (1 Dec: dozens of git starts at once froze the whole board for seconds). The first call for a
// project returns rows without git data; the background refresh fills them for the next call.
const cache = new Map<string, { at: number; rows: RepoRow[] }>();
const refreshing = new Set<string>();
const TTL_MS = 120_000;
export async function repoRowAsync(dir: string, limit = 8): Promise<RepoRow> {
  const name = path.basename(dir);
  if (!existsSync(path.join(dir, ".git")))
    return {
      name,
      path: dir,
      branch: "",
      dirty: 0,
      commits: [],
      error: "not a git repo",
    };
  const log = await gitQueued(dir, [
    "log",
    `-${limit}`,
    "--format=%h%x09%cI%x09%s",
  ]);
  const st = await gitQueued(dir, ["status", "--porcelain", "--branch"]);
  const commits = log.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [hash, at, ...rest] = l.split("\t");
      return { hash, at, subject: rest.join("\t") };
    });
  const lines = st.stdout.split(/\r?\n/).filter(Boolean),
    head = lines[0]?.startsWith("## ") ? lines.shift()!.slice(3) : "";
  const branch =
    /^(?:No commits yet on |Initial commit on )?(.+?)(?:\.\.\.|$| \[)/
      .exec(head)?.[1]
      ?.replace(/^HEAD \(no branch\)$/, "") ?? "";
  return {
    name,
    path: dir,
    branch,
    dirty: lines.length,
    commits,
    ...(log.status
      ? { error: (log.stderr || "git log failed").trim().slice(0, 200) }
      : {}),
  };
}
/** One Git read, including paths with spaces, tabs and newlines. Empty fields
 * delimit commits; Git adds a newline before the first path, even with -z.
 * A merge is relative to its first parent, just like the full diff. */
async function historyLog(dir: string, args: string[], full = false) {
  const result = await gitQueued(dir, [
    "log",
    "-z",
    "--name-only",
    "--no-renames",
    "--diff-merges=first-parent",
    "--format=%x00" + (full ? "%H" : "%h") + "%x09%cI%x09%s",
    ...args,
    "--",
  ]);
  if (result.status) return null;
  const commits: RepoCommit[] = [];
  for (const entry of result.stdout.slice(1).split("\0\0")) {
    const [head, ...names] = entry.split("\0");
    if (!head) continue;
    const [hash, at, ...subject] = head.split("\t");
    const files = names.filter(Boolean);
    if (files.length) files[0] = files[0]!.replace(/^\n/, "");
    commits.push({ hash: hash!, at: at!, subject: subject.join("\t"), files });
  }
  return commits;
}

/** A reply may contain commits older than the current page of Git history. */
export async function withReplyFiles<T extends { commits: { hash: string }[] }>(
  dir: string,
  replies: T[],
) {
  const hashes = [
    ...new Set(replies.flatMap((r) => r.commits.map((c) => c.hash))),
  ].filter((h) => /^[0-9a-f]{40}$/.test(h));
  if (!hashes.length) return replies;
  const rows = await historyLog(
    dir,
    ["--no-walk", "--ignore-missing", ...hashes],
    true,
  );
  const paths = new Map(rows?.map((c) => [c.hash, c.files]));
  return replies.map((r) => ({
    ...r,
    commits: r.commits.map((c) => ({ ...c, files: paths.get(c.hash) })),
  }));
}

/** One page of a repository's history, newest first (the Repo tab's Load more, owner 7 Dec): `more` when older commits remain. */
export const COMMIT_PAGE = 50;
export async function repoCommits(
  dir: string,
  skip = 0,
  count = COMMIT_PAGE,
  ref = "HEAD",
  files = false,
): Promise<{ commits: RepoCommit[]; more: boolean }> {
  const paging = ["--skip=" + Math.max(0, Math.floor(skip)), "-" + (count + 1)];
  if (files) {
    const rows = await historyLog(dir, [...paging, ref]);
    if (rows)
      return { commits: rows.slice(0, count), more: rows.length > count };
    // Keep the subjects and full diffs reachable if a huge import exceeds the buffer.
  }
  const log = await gitQueued(dir, [
    "log",
    ...paging,
    "--format=%h%x09%cI%x09%s",
    ref,
    "--",
  ]);
  const commits = log.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => {
      const [hash, at, ...rest] = l.split("\t");
      return { hash, at, subject: rest.join("\t") };
    });
  return { commits: commits.slice(0, count), more: commits.length > count };
}
/** The workspace's own repository (owner 10 Dec): the private one holding its documents, decisions and plans. */
export const WORKSPACE_REPO_ROUTE =
  /^\/api\/rays\/([a-z0-9][a-z0-9-]{0,63})\/repo$/;
export async function workspaceRepoResponse(
  dir: string,
  skip = 0,
  historyOnly = false,
): Promise<Response> {
  const isRepo = existsSync(path.join(dir, ".git"));
  if (historyOnly)
    return Response.json(
      isRepo
        ? await repoCommits(dir, skip, COMMIT_PAGE, "HEAD", true)
        : { commits: [], more: false },
      { headers: { "cache-control": "no-store" } },
    );
  const [row, page, remote] = await Promise.all([
    repoRowAsync(dir, 1),
    isRepo ? repoCommits(dir, skip) : { commits: [], more: false },
    isRepo
      ? gitQueued(dir, ["remote", "get-url", "origin"]).then(
          (r) => r.stdout.trim(),
          () => "",
        )
      : "",
  ]);
  return Response.json(
    { repo: { ...row, ...page, remote } },
    { headers: { "cache-control": "no-store" } },
  );
}
export function projectRepos(
  raysRoot: string,
  ray: string,
  codeRoot = loadConfig().codeRoot,
  now = Date.now(),
): RepoRow[] {
  if (!/^[\w-]+$/.test(ray)) return [];
  const key = raysRoot + "|" + ray,
    hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.rows;
  if (process.env.NODE_ENV === "test") {
    const rows = readRepos(raysRoot, ray, codeRoot);
    cache.set(key, { at: now, rows });
    return rows;
  }
  if (!refreshing.has(key)) {
    refreshing.add(key);
    Promise.all(
      projectDirs(raysRoot, ray, codeRoot).map((d) => repoRowAsync(d)),
    )
      .then(
        (rows) => cache.set(key, { at: Date.now(), rows }),
        () => {},
      )
      .finally(() => refreshing.delete(key));
  }
  return (
    hit?.rows ??
    projectDirs(raysRoot, ray, codeRoot).map((d) => ({
      name: path.basename(d),
      path: d,
      branch: "",
      dirty: 0,
      commits: [],
    }))
  );
}
function readRepos(raysRoot: string, ray: string, codeRoot: string): RepoRow[] {
  return projectDirs(raysRoot, ray, codeRoot).map((d) => repoRow(d));
}
/** The project's folder plus the repos its README lists (the Services tab uses the same list). */
export function projectDirs(
  raysRoot: string,
  ray: string,
  codeRoot = loadConfig().codeRoot,
): string[] {
  if (!/^[\w-]+$/.test(ray)) return [];
  const own = path.join(raysRoot, ray);
  let md = "";
  try {
    md = readFileSync(path.join(own, "README.md"), "utf8");
  } catch {}
  const dirs = [
    own,
    ...readmeRepos(md),
    ...readmeRepoNames(md).map((n) => path.join(codeRoot, n)),
  ]
    .map((d) => path.resolve(d))
    .filter(
      (d, i, all) =>
        existsSync(d) &&
        all.findIndex((x) => x.toLowerCase() === d.toLowerCase()) === i,
    );
  return dirs;
}

/** The page a remote opens in a browser (GitHub, GitLab, any host served over HTTPS); empty for a plain path or SSH server. */
export function remoteWebUrl(remote: string): string {
  const s = remote.trim().replace(/\.git\/?$/, "");
  const ssh = /^(?:ssh:\/\/)?git@([\w.-]+)[:/](.+)$/.exec(s);
  if (ssh) return "https://" + ssh[1] + "/" + ssh[2];
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol)
      ? u.protocol + "//" + u.host + u.pathname.replace(/\/$/, "")
      : "";
  } catch {
    return "";
  }
}
export type RepoRemote = { name: string; url: string; web: string };
/** The remote the Repo tab shows and pulls from: origin, else the first one; the address is shown without its user name. */
export async function repoRemote(dir: string): Promise<RepoRemote | null> {
  const rows = (await gitQueued(dir, ["remote", "-v"])).stdout
    .split(/\r?\n/)
    .map((l) => /^(\S+)\s+(\S+)\s+\(fetch\)$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null);
  const m = rows.find((row) => row[1] === "origin") ?? rows[0];
  if (!m) return null;
  return {
    name: m[1],
    url: m[2].replace(/^([a-z+]+:\/\/)[^@/]*@/i, "$1"),
    web: remoteWebUrl(m[2]),
  };
}
/** Commits the branch has that the remote's copy lacks (ahead) and the reverse (behind), as of the last fetch. */
export async function repoSync(
  dir: string,
  remote: string,
  branch: string,
): Promise<{ ahead: number; behind: number } | null> {
  if (!branch) return null;
  const r = await gitQueued(dir, [
    "rev-list",
    "--left-right",
    "--count",
    "refs/heads/" +
      branch +
      "...refs/remotes/" +
      remote +
      "/" +
      (await remoteBranch(dir, remote, branch)),
  ]);
  const m = /^(\d+)\s+(\d+)/.exec(r.stdout.trim());
  return r.status || !m ? null : { ahead: Number(m[1]), behind: Number(m[2]) };
}
/** Pull on the Repo tab: fetches the remote and fast-forwards the branch; a branch with its own commits or changes is left as it is. */
export async function pullRepo(
  dir: string,
  wanted = "",
): Promise<{ updated: boolean; commits: number; note: string }> {
  const remote = await repoRemote(dir);
  if (!remote) throw new Error("This repository has no remote to pull from.");
  const fetched = await gitQueued(dir, ["fetch", "--prune", remote.name], {
    timeout: 60_000,
  });
  if (fetched.status)
    throw new Error(
      "Could not reach the remote: " +
        (
          fetched.stderr.trim().split(/\r?\n/).pop() || "git fetch failed"
        ).slice(0, 200),
    );
  const current = (
      await gitQueued(dir, ["branch", "--show-current"])
    ).stdout.trim(),
    branch = wanted || current;
  const target =
    remote.name + "/" + (await remoteBranch(dir, remote.name, branch));
  if (
    !branch ||
    (
      await gitQueued(dir, [
        "rev-parse",
        "--verify",
        "--quiet",
        "refs/remotes/" + target,
      ])
    ).status
  )
    throw new Error(
      "The remote has no branch " + (branch || "for this folder") + ".",
    );
  const head = async () =>
    (
      await gitQueued(dir, [
        "rev-parse",
        "--verify",
        "--quiet",
        "refs/heads/" + branch,
      ])
    ).stdout.trim();
  const before = await head();
  const moved =
    branch === current
      ? await gitQueued(dir, ["merge", "--ff-only", target])
      : await gitQueued(dir, [
          "fetch",
          ".",
          "refs/remotes/" + target + ":refs/heads/" + branch,
        ]);
  if (moved.status)
    throw new Error(
      "Not pulled: " +
        branch +
        " has commits or uncommitted changes that " +
        target +
        " does not.",
    );
  const after = await head();
  const commits =
    before === after
      ? 0
      : Number(
          (
            await gitQueued(dir, [
              "rev-list",
              "--count",
              (before ? before + ".." : "") + after,
            ])
          ).stdout.trim(),
        ) || 0;
  return {
    updated: before !== after,
    commits,
    note: commits
      ? "Pulled " +
        commits +
        " commit" +
        (commits === 1 ? "" : "s") +
        " from " +
        target +
        "."
      : "Already up to date with " + target + ".",
  };
}

/** The remote's branch a local branch follows: its configured upstream on that remote, else the branch of the same name. */
async function remoteBranch(
  dir: string,
  remote: string,
  branch: string,
): Promise<string> {
  const up = await gitQueued(dir, [
    "rev-parse",
    "--abbrev-ref",
    "--symbolic-full-name",
    branch + "@{upstream}",
  ]);
  const name = up.status ? "" : up.stdout.trim();
  return name.startsWith(remote + "/") ? name.slice(remote.length + 1) : branch;
}
/** Push on the Repo tab (owner 17 Dec): sends the branch's new commits to the remote; never forces, and refuses when the remote has commits the branch lacks. */
export async function pushRepo(
  dir: string,
  wanted = "",
): Promise<{ pushed: number; note: string }> {
  const remote = await repoRemote(dir);
  if (!remote) throw new Error("This repository has no remote to push to.");
  const branch =
    wanted ||
    (await gitQueued(dir, ["branch", "--show-current"])).stdout.trim();
  if (
    !branch ||
    (
      await gitQueued(dir, [
        "rev-parse",
        "--verify",
        "--quiet",
        "refs/heads/" + branch,
      ])
    ).status
  )
    throw new Error("There is no branch to push.");
  const fetched = await gitQueued(dir, ["fetch", "--prune", remote.name], {
    timeout: 60_000,
  });
  if (fetched.status)
    throw new Error(
      "Could not reach the remote: " +
        (
          fetched.stderr.trim().split(/\r?\n/).pop() || "git fetch failed"
        ).slice(0, 200),
    );
  const onRemote = await remoteBranch(dir, remote.name, branch),
    target = remote.name + "/" + onRemote;
  const sync = await repoSync(dir, remote.name, branch);
  if (sync?.behind)
    throw new Error(
      "Not pushed: " +
        target +
        " has " +
        sync.behind +
        " commit" +
        (sync.behind === 1 ? "" : "s") +
        " that " +
        branch +
        " lacks. Pull first.",
    );
  if (sync && !sync.ahead)
    return {
      pushed: 0,
      note: "Nothing to push: " + target + " is up to date.",
    };
  const count = sync
    ? sync.ahead
    : Number(
        (
          await gitQueued(dir, ["rev-list", "--count", "refs/heads/" + branch])
        ).stdout.trim(),
      ) || 0;
  const sent = await gitQueued(
    dir,
    ["push", remote.name, "refs/heads/" + branch + ":refs/heads/" + onRemote],
    { timeout: 120_000 },
  );
  if (sent.status)
    throw new Error(
      "Not pushed: " +
        (sent.stderr.trim().split(/\r?\n/).pop() || "git push failed").slice(
          0,
          200,
        ),
    );
  return {
    pushed: count,
    note:
      "Pushed " +
      count +
      " commit" +
      (count === 1 ? "" : "s") +
      " to " +
      target +
      ".",
  };
}
