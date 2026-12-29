import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { versionHtml } from "./doc-book.ts";
import { documentVersion } from "./doc-history.ts";

const shown = (before: string, after: string, ref = "repo:p/a.md") =>
  versionHtml(ref, { before, after }, () => null).replace(
    / (?:id|data-source-line|data-ref)="[^"]*"/g,
    "",
  );
const parts = (html: string, tag: "del" | "ins") =>
  [
    ...html.matchAll(
      new RegExp(`<([\\w]+)[^>]*class="doc-${tag}[^>]*>(.*?)</\\1>`, "gs"),
    ),
  ].map((m) =>
    m[2]!
      .replace(/<[^>]+>/g, "|")
      .replace(/\s*\n\s*/g, "")
      .trim(),
  );

test("a reworded paragraph marks only its changed words, in place, and the rest stays as it was", () => {
  const html = shown(
    "# Plan\n\nPlant **ten** trees in March.\n\nWater them.\n",
    "# Plan\n\nPlant **twelve** trees in March.\n\nWater them.\n",
  );
  expect(html).toContain(
    'Plant <del class="doc-del"><strong>ten</strong></del><ins class="doc-ins"><strong>twelve</strong></ins>',
  );
  expect(html.match(/doc-(del|ins)/g)).toHaveLength(2);
  expect(html.match(/Water them/g)).toHaveLength(1);
});

test("list items, table rows and code lines change one by one", () => {
  const list = shown("- one\n- two\n- three\n", "- one\n- three\n- four\n");
  expect([parts(list, "del"), parts(list, "ins")]).toEqual([["two"], ["four"]]);
  const head = "| Tree | Count |\n|---|---|\n| Oak | 4 |\n";
  const table = shown(
    head + "| Elm | 5 |\n",
    head + "| Elm | 7 |\n| Fir | 1 |\n",
  );
  expect(parts(table, "del")).toEqual(["5"]);
  expect(parts(table, "ins")).toEqual(["7", "|Fir||1|"]);
  const code = shown(
    "```\nlet a = 1;\nrun(a);\nstop();\n```\n",
    "```\nlet a = 2;\nrun(a);\nstop();\n```\n",
  );
  expect([parts(code, "del"), parts(code, "ins")]).toEqual([
    ["let a = 1;"],
    ["let a = 2;"],
  ]);
  expect(code.match(/run\(a\)/g)).toHaveLength(1);
});

test("a replaced paragraph is crossed out whole before the new one; the text of a document cannot add HTML", () => {
  const html = shown(
    "Buy seeds today.\n",
    "Nothing <img src=x onerror=alert(1)> alike.\n",
  );
  expect(html.indexOf("doc-del")).toBeLessThan(html.indexOf("doc-ins"));
  expect(html).not.toContain("<img");
  const plain = shown("a < b\nkeep\n", "<b>c</b>\nkeep\n", "repo:p/a.txt");
  expect(plain).toContain("&lt;b>c");
});

test("unchanged text has no marks, and moved line numbers are not a change", () => {
  const text =
    "# One\n\nText.\n\n![[../src/a.ts#run]]\n![[../src/a.ts#stop]]\n";
  expect(shown(text, text)).not.toContain("doc-");
  const moved = shown(text, "New first line.\n\n" + text);
  expect(moved.match(/doc-(del|ins)/g)).toEqual(["doc-ins"]);
});

test("every version of a document is read whole, through a rename, a deletion and an uncommitted edit", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "arpeh-doc-version-"));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=T",
        "-c",
        "user.email=t@t",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: repo, encoding: "utf8" },
    ).trim();
  const commit = (message: string) => {
    git("add", "-A");
    git("commit", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const body = "One line that stays.\n\nAnother line that stays.\n\n";
  try {
    git("init", "-q", "-b", "main");
    mkdirSync(path.join(repo, "docs"));
    writeFileSync(path.join(repo, "docs/draft.md"), body + "First.\n");
    const first = commit("Start");
    git("mv", "docs/draft.md", "docs/plan.md");
    writeFileSync(path.join(repo, "docs/plan.md"), body + "Second.\n");
    const second = commit("Rename");
    const file = path.join(repo, "docs/plan.md");
    expect(documentVersion(file, first)).toEqual({
      before: "",
      after: body + "First.\n",
    });
    expect(documentVersion(file, second)).toEqual({
      before: body + "First.\n",
      after: body + "Second.\n",
    });
    writeFileSync(file, body + "Third.\n");
    expect(documentVersion(file, "uncommitted")).toEqual({
      before: body + "Second.\n",
      after: body + "Third.\n",
    });
    git("checkout", "-q", "--", "docs/plan.md");
    git("rm", "-q", "docs/plan.md");
    const gone = commit("Drop");
    expect(documentVersion(file, gone)).toEqual({
      before: body + "Second.\n",
      after: "",
    });
    expect(documentVersion(file, "f".repeat(40))).toBeNull();
    expect(documentVersion(file, "--output=x")).toBeNull();
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
