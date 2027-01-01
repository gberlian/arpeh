// Owner 1 Jan: "Not merged: 4 uncommitted files" on a branch page opens the diff.
import { expect, test } from "bun:test";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { unmergedDiff } from "./branch-diff.ts";

test("the diff of a branch holds its commits, its edits and its new files, and leaves the worktree as it is", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "branch-diff-")),
    repo = path.join(dir, "repo"),
    tree = path.join(dir, "tree"),
    git = (at: string, ...args: string[]) => {
      const run = Bun.spawnSync([
        "git",
        "-C",
        at,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@localhost",
        ...args,
      ]);
      if (run.exitCode) throw Error(run.stderr.toString());
      return run.stdout.toString().trim();
    },
    put = (at: string, name: string, text: string | Uint8Array) =>
      writeFileSync(path.join(at, name), text);
  try {
    git(dir, "init", "-q", "-b", "main", "repo");
    put(repo, "door.txt", "wood\n");
    put(repo, "old.txt", "gone soon\n");
    put(repo, ".gitignore", "secret.env\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "start");
    git(repo, "worktree", "add", "-qb", "branch", tree);
    put(tree, "lock.txt", "steel\n");
    git(tree, "add", ".");
    git(tree, "commit", "-qm", "Add a lock");
    // Work that reached the main branch since is not a change of this branch.
    put(repo, "roof.txt", "tin\n");
    git(repo, "add", ".");
    git(repo, "commit", "-qm", "roof");
    put(tree, "door.txt", "oak\n");
    rmSync(path.join(tree, "old.txt"));
    put(tree, "дверь 1.txt", "one\ntwo\n");
    put(tree, "photo.png", new Uint8Array([1, 0, 2]));
    put(tree, "secret.env", "KEY=hidden");
    put(tree, "big.txt", "x".repeat(1_000_001));
    put(dir, "outside.txt", "not in the branch");
    symlinkSync("../outside.txt", path.join(tree, "link.txt"));
    const index = path.join(
        git(tree, "rev-parse", "--absolute-git-dir"),
        "index",
      ),
      before = readFileSync(index),
      diff = (await unmergedDiff(tree, "main"))!;
    expect(readFileSync(index).equals(before)).toBe(true);
    expect(diff.commits).toEndWith(" Add a lock");
    expect(diff.notes).toEqual([
      "big.txt is over 1 MB, so its text is not shown.",
    ]);
    expect(
      diff.files
        .map((f) => [f.path, f.status, f.adds, f.dels].join(" | "))
        .sort(),
    ).toEqual(
      [
        "big.txt | added | 0 | 0",
        "door.txt | modified | 1 | 1",
        "link.txt | added | 1 | 0",
        "lock.txt | added | 1 | 0",
        "old.txt | deleted | 0 | 1",
        "photo.png | binary | 0 | 0",
        "дверь 1.txt | added | 2 | 0",
      ].sort(),
    );
    const text = JSON.stringify(diff.files);
    expect(text).toContain("../outside.txt");
    expect(text).not.toContain("not in the branch");
    expect(text).not.toContain("hidden");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
