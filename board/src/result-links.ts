import {
  appendFileSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";
import type { ResultNames } from "./result-paths.ts";

const entry = (file: string) => lstatSync(file, { throwIfNoEntry: false });
const isDir = (file: string) => !!entry(file)?.isDirectory();
const hex = (n: number) => "[0-9a-f]".repeat(n);
const BRANCH_LINKS =
  "/results/*/branches/" + [8, 4, 4, 4, 12].map(hex).join("-");

/** Replace only our own link, in one step, so a program writing through it never finds it missing. */
function point(link: string, target: string) {
  const now = entry(link);
  if (now && !now.isSymbolicLink()) {
    console.warn("Old Result path is a real folder, left as it is:", link);
    return;
  }
  if (now && readlinkSync(link) === target) return;
  const next = link + "." + process.pid + ".link";
  rmSync(next, { force: true });
  symlinkSync(target, next, "dir");
  renameSync(next, link);
}

/** The links are local: keep them out of the workspace's commits. */
function keepOutOfGit(ws: string, lines: string[]) {
  if (!isDir(path.join(ws, ".git"))) return;
  const file = path.join(ws, ".git", "info", "exclude");
  mkdirSync(path.dirname(file), { recursive: true });
  const text = entry(file) ? readFileSync(file, "utf8") : "";
  const missing = lines.filter((line) => !text.split(/\r?\n/).includes(line));
  if (missing.length)
    appendFileSync(
      file,
      (text && !text.endsWith("\n") ? "\n" : "") + missing.join("\n") + "\n",
    );
}

/** Programs of other projects save live data under .apetown/results/<project ID>/branches/<branch ID>.
 * Those paths keep leading to the named folders. A workspace that never had that layout gets no links. */
export function linkOldResults(
  ws: string,
  id: string,
  names: ResultNames | undefined,
) {
  const old = path.join(ws, ".apetown", "results"),
    result = names && path.join(ws, "results", names.slug);
  if (!names || !result) return;
  try {
    if (!isDir(path.dirname(old)) || !isDir(old) || !isDir(result)) return;
    keepOutOfGit(ws, ["/.apetown/results/" + id, BRANCH_LINKS]);
    point(path.join(old, id), path.join("..", "..", "results", names.slug));
    const branches = path.join(result, "branches");
    if (!isDir(branches)) return;
    for (const [card, { slug }] of Object.entries(names.cards)) {
      const named = path.join(branches, slug),
        link = path.join(branches, card);
      // A program may have created the folder by its ID before the named one existed.
      if (!entry(named) && isDir(link)) renameSync(link, named);
      if (isDir(named)) point(link, slug);
    }
  } catch (error) {
    console.error("Could not link the old Result paths:", ws, id, error);
  }
}

/** Before a project leaves its workspace. Only links are removed, never a folder. */
export function unlinkOldResults(
  ws: string,
  id: string,
  names: ResultNames | undefined,
) {
  const links = [path.join(ws, ".apetown", "results", id)];
  if (names)
    for (const card of Object.keys(names.cards))
      links.push(path.join(ws, "results", names.slug, "branches", card));
  for (const link of links) if (entry(link)?.isSymbolicLink()) rmSync(link);
}
