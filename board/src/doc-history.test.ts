import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { documentHistory } from "./doc-history.ts";
import { saveNoteDocument } from "./note-docs.ts";

test("a document's history lists each commit and the edit not committed yet, newest first", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "doc-history-")), file = path.join(dir, "a.md");
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Tester", "-c", "user.email=t@example.com", ...args], { cwd: dir });
  try {
    git("init", "--quiet");
    writeFileSync(file, "one\n"); git("add", "."); git("commit", "--quiet", "-m", "First");
    writeFileSync(file, "one\ntwo\n"); git("commit", "--quiet", "-am", "Second");
    writeFileSync(file, "one\nthree\n");
    const h = documentHistory(file);
    expect(h.map(c => c.subject)).toEqual(["Not committed yet", "Second", "First"]);
    expect(h[0]).toMatchObject({ hash: "uncommitted", added: 1, removed: 1 });
    expect(h[1]).toMatchObject({ author: "Tester", added: 1, removed: 0 });
    expect(h[1]!.diff).toContain("+two");
    expect(h[1]!.hash).toHaveLength(40);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a note is saved as a Markdown document under docs/notes", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "note-docs-"));
  try {
    expect(saveNoteDocument(dir, "Return policy!", "Body text").path).toBe("docs/notes/return-policy.md");
    expect(saveNoteDocument(dir, "Return policy!", "# Own heading\n\nBody").path).toBe("docs/notes/return-policy-2.md");
    expect(require("node:fs").readFileSync(path.join(dir, "docs/notes/return-policy.md"), "utf8")).toBe("# Return policy!\n\nBody text\n");
    expect(require("node:fs").readFileSync(path.join(dir, "docs/notes/return-policy-2.md"), "utf8")).toBe("# Own heading\n\nBody\n");
    expect(() => saveNoteDocument(dir, "", "x")).toThrow();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
