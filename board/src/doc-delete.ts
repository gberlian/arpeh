/** Owner 31 Dec: "i need button in document to be able to delete any". The document window's Delete removes the document's
 * files and commits only that, so an agent's merge never meets it as an uncommitted edit and History keeps the text.
 * What Git may not have (a published file, a note, an edit not committed yet) stays as a copy in
 * <workspace>/.board/deleted-documents. */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { storedArtifact } from "./delivery-projects.ts";
import {
  rootOf,
  SOURCES_DIR,
  sourceTarget,
  workspaceSourceRoots,
} from "./doc-build.ts";
import {
  readSource,
  SourceError,
  sourceFile,
  type Roots,
} from "./doc-embeds.ts";
import { gitQueued } from "./git-queue.ts";
import { withMergeLock } from "./harness/agent-merge.ts";

const MAX_FILES = 500;
type Kept = { file: string; copy: string };

/** The other half of a public document: its source in the workspace, or the copy built from it in the repository. With only
 * one of them deleted, the next build would bring the document back or leave it published. */
export function documentPair(
  roots: Roots,
  ray: string,
  file: string,
): string | undefined {
  const workspace = path.join(roots.rays, ray),
    repos = workspaceSourceRoots(workspace, { codeRoot: roots.code }).filter(
      (root) => root.kind === "repo",
    ),
    target = sourceTarget(workspace, file);
  let pair: string | undefined;
  if (target) {
    const repo = repos.find(
      (root) =>
        path.basename(root.dir).toLowerCase() === target.repoName.toLowerCase(),
    );
    pair = repo && path.join(repo.dir, target.rel);
  } else {
    const repo = rootOf(repos, file);
    pair =
      repo &&
      path.join(
        workspace,
        SOURCES_DIR,
        path.basename(repo.dir),
        path.relative(repo.dir, file),
      );
  }
  return pair && /\.(md|markdown)$/i.test(pair) && existsSync(pair)
    ? pair
    : undefined;
}

/** Removes files of one Git repository and commits only their deletion; when that fails every file is put back. */
async function deleteCommitted(top: string, kept: Kept[]) {
  const names = new Map(
    kept.map(({ file }) => [
      file,
      path
        .relative(
          realpathSync(top),
          path.join(realpathSync(path.dirname(file)), path.basename(file)),
        )
        .split(path.sep)
        .join("/"),
    ]),
  );
  const git = (...args: string[]) =>
    gitQueued(top, ["--literal-pathspecs", ...args]);
  const committed: string[] = [],
    others: string[] = [];
  for (const name of names.values())
    ((await git("cat-file", "-e", "HEAD:" + name)).status
      ? others
      : committed
    ).push(name);
  for (const { file } of kept) rmSync(file, { force: true });
  if (others.length)
    await git("rm", "--cached", "--quiet", "--ignore-unmatch", "--", ...others);
  if (!committed.length) return;
  const subject =
    committed.length === 1
      ? "Delete " + committed[0]
      : "Delete a document of " + committed.length + " files";
  const done = await git(
    "commit",
    "--quiet",
    "-m",
    subject,
    "--only",
    "--",
    ...committed,
  );
  if (!done.status) return;
  for (const { file, copy } of kept) copyFileSync(copy, file);
  throw new SourceError(
    "Not deleted: Git refused the change. " +
      (done.stderr || done.stdout).trim().split("\n")[0],
    409,
  );
}

/** Deletes the document made of these sources: one file, or all chapters of a book. */
export async function deleteDocuments(
  roots: Roots,
  ray: string,
  input: unknown,
) {
  const refs = Array.isArray(input) ? [...new Set(input.map(String))] : [];
  if (!refs.length || refs.length > MAX_FILES)
    throw new SourceError("Choose the document to delete.");
  const files = new Set<string>(),
    published: string[] = [];
  // Every source is checked before the first one is touched.
  for (const ref of refs) {
    if (!readSource(roots, ray, ref).deletable)
      throw new SourceError("Only documents can be deleted here.");
    const artifact = /^artifact:([\w-]+)\/([\w-]+)$/.exec(ref);
    if (artifact) {
      published.push(
        path.dirname(
          storedArtifact(roots.rays, ray, artifact[1]!, artifact[2]!).metadata,
        ),
      );
      continue;
    }
    const file = sourceFile(roots, ray, ref),
      pair = documentPair(roots, ray, file);
    files.add(file);
    if (pair) files.add(pair);
  }
  const bin = path.join(
    roots.rays,
    ray,
    ".board",
    "deleted-documents",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );
  mkdirSync(bin, { recursive: true });
  let count = 0;
  const place = (from: string) =>
    path.join(bin, ++count + "-" + path.basename(from));
  const groups = new Map<string, Kept[]>();
  for (const file of files) {
    const copy = place(file);
    copyFileSync(file, copy);
    const top = await gitQueued(path.dirname(file), [
        "rev-parse",
        "--show-toplevel",
      ]),
      key = top.status ? "" : top.stdout.trim();
    groups.set(key, [...(groups.get(key) ?? []), { file, copy }]);
  }
  for (const [top, kept] of groups) {
    if (!top) for (const { file } of kept) rmSync(file, { force: true });
    else
      try {
        await withMergeLock(top, () => deleteCommitted(top, kept), 30_000);
      } catch (error) {
        if (error instanceof SourceError) throw error;
        throw new SourceError(
          "Not deleted: " +
            (error as Error).message +
            ". Try again in a moment.",
          409,
        );
      }
  }
  for (const dir of published) {
    cpSync(dir, place(dir), { recursive: true });
    rmSync(dir, { recursive: true, force: true });
  }
  return { deleted: refs };
}
