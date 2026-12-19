import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { insideRepo, listFolder, readView } from "./repo-files.ts";

test("the file explorer lists and reads only inside the repository, without .git and node_modules", () => {
  const top = mkdtempSync(path.join(tmpdir(), "fx-"));
  const repo = path.join(top, "repo");
  mkdirSync(path.join(repo, ".git"), { recursive: true });
  mkdirSync(path.join(repo, "node_modules", "x"), { recursive: true });
  mkdirSync(path.join(repo, "src"));
  writeFileSync(path.join(repo, "src", "a.ts"), "const a = 1;\n");
  writeFileSync(path.join(repo, "bin.dat"), Buffer.from([1, 0, 2]));
  writeFileSync(path.join(top, "secret.txt"), "secret");
  symlinkSync(path.join(top, "secret.txt"), path.join(repo, "out.txt"));
  expect(listFolder(insideRepo(repo, "")).map(e => e.name)).toEqual(["src", "bin.dat", "out.txt"]);
  expect(readView(insideRepo(repo, "src/a.ts"), "src/a.ts")).toMatchObject({ kind: "text", text: "const a = 1;\n" });
  expect(readView(insideRepo(repo, "bin.dat"), "bin.dat").kind).toBe("binary");
  for (const bad of ["../secret.txt", "out.txt", ".git", "node_modules/x", "/etc/passwd"]) expect(() => insideRepo(repo, bad)).toThrow();
});
