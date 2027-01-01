import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { historyDiff } from "./history-diff";
import { repoCommits, withReplyFiles } from "./repos-tab";

test("File paths remain literal, private and tied to the chosen commit", async () => {
  const root = mkdtempSync(join(tmpdir(), "board-patch-")),
    dir = join(root, "bakery");
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-C",
        dir,
        "-c",
        "user.name=test",
        "-c",
        "user.email=t@example.test",
        ...args,
      ],
      { encoding: "utf8" },
    ).trim();
  try {
    mkdirSync(dir);
    git("init", "-q");
    const file = "oven [1].txt",
      extra = process.platform === "win32" ? "餅.txt" : "\n餅\t.txt";
    writeFileSync(join(dir, file), "hot\n");
    writeFileSync(join(dir, extra), "other\n");
    writeFileSync(join(dir, "oven 1.txt"), "not this file\n");
    git("add", ".");
    git("commit", "-qm", "Start");
    const start = git("rev-parse", "HEAD");
    git("commit", "--allow-empty", "-qm", "Empty");
    git("rm", "-q", "--", ":(literal)" + file);
    git("commit", "-qm", "Remove oven");
    const end = git("rev-parse", "HEAD");
    const page = await repoCommits(dir, 0, 3, "HEAD", true);
    expect(page.commits.map((c) => c.files)).toEqual([
      [file],
      [],
      [extra, "oven 1.txt", file].sort(),
    ]);
    const replies = await withReplyFiles(dir, [
      { commits: [{ hash: start }, { hash: end }] },
    ]);
    expect(
      replies[0]!.commits.map((c) => ("files" in c ? c.files : null)),
    ).toEqual([page.commits[2]!.files, [file]]);
    const url = (hash: string, path = file) =>
      new URL(
        "http://board/board/diff?" +
          new URLSearchParams({
            ray: "bakery",
            repo: "bakery",
            file: path,
            hash,
            preview: "1",
          }),
      );
    expect((await historyDiff(url(end), root, "bakery")).status).toBe(404);
    expect((await historyDiff(url(end, "../file"), root)).status).toBe(400);
    expect((await historyDiff(url("--"), root)).status).toBe(400);
    for (const [hash, line] of [
      [start, "+hot"],
      [end, "-hot"],
    ] as const) {
      const diff = await (await historyDiff(url(hash), root)).text();
      expect(diff).toContain(line);
      expect(diff).not.toContain("not this file");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
