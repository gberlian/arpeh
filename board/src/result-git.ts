import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/** Only commit clean tracked files. Never stage a whole directory: a Result can
 * also contain local-only inputs, unrelated edits and ignored assets. */
export function trackedMove(ws: string, from: string) {
  if (!existsSync(path.join(ws, ".git"))) return;
  const git = (args: string[]) =>
    spawnSync("git", ["--literal-pathspecs", ...args], {
      cwd: ws,
      encoding: "utf8",
      timeout: 5000,
    });
  const files = git(["ls-files", "-z", "--", from]);
  if (files.status || !files.stdout) return;
  if (git(["diff", "--quiet", "HEAD", "--", from]).status !== 0) {
    console.warn(
      "Result has local changes; leaving its move uncommitted:",
      from,
    );
    return;
  }
  return (moves: [string, string][]) => {
    const old = files.stdout.split("\0").filter(Boolean);
    const next = old.map((file) => {
      let name = path.join(ws, file);
      for (const [a, b] of moves)
        if (name.startsWith(a + path.sep)) name = b + name.slice(a.length);
      return path.relative(ws, name);
    });
    // The source vanished by rename. Do not include any other staged paths.
    const paths = [...old, ...next];
    const add = git(["add", "-f", "-A", "--", ...paths]);
    const result =
      add.status !== 0
        ? add
        : git([
            "commit",
            "--only",
            "-qm",
            "Move Result to " + path.relative(ws, moves[0]![1]),
            "--",
            ...paths,
          ]);
    if (result.status !== 0)
      console.warn(
        "Result moved but not committed:",
        from,
        result.stderr || result.error,
      );
  };
}
