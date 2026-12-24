import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { documentHistory } from "./doc-history.ts";
import { changeKinds } from "./harness/project-chats.ts";
import { turnProduced } from "./harness/turn-produced.ts";

test("a turn that added one document and edited another marks both, and History selects that change", () => {
  const repo = mkdtempSync(path.join(tmpdir(), "arpeh-doc-change-"));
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
  try {
    git("init", "-q", "-b", "main");
    mkdirSync(path.join(repo, "docs"));
    writeFileSync(path.join(repo, "docs/plan.md"), "# Plan\n\nOld line\n");
    git("add", ".");
    git("commit", "-qm", "Start the plan");
    const from = git("rev-parse", "HEAD");
    writeFileSync(path.join(repo, "docs/plan.md"), "# Plan\n\nNew line\n");
    writeFileSync(path.join(repo, "docs/schedule.md"), "# Schedule\n");
    writeFileSync(path.join(repo, "server.ts.txt"), "export {}\n");
    git("add", ".");
    git("commit", "-qm", "Add the schedule and reword the plan");
    const to = git("rev-parse", "HEAD");
    const files = git("diff", "--name-only", from, to).split("\n");
    const produced = turnProduced(
      [],
      [{ project: "p1", files, ...changeKinds(repo, from, to) }],
      "ws",
      "p1",
      () => [],
    );
    // Code saved as text (server.ts.txt) is never a document.
    expect(
      produced.map((p) =>
        p.kind === "document" ? [p.name, p.change, p.to] : [],
      ),
    ).toEqual([
      ["docs/plan.md", "edited", to],
      ["docs/schedule.md", "added", to],
    ]);
    const plan = documentHistory(path.join(repo, "docs/plan.md"), 80, {
      from,
      to,
    });
    expect(plan.map((c) => [c.subject, c.kind, !!c.selected])).toEqual([
      ["Add the schedule and reword the plan", "edited", true],
      ["Start the plan", "added", false],
    ]);
    expect(plan[0]!.diff).toContain("+New line");
    expect(plan[0]!.diff).toContain("-Old line");
    git("rm", "-q", "docs/schedule.md");
    git("commit", "-qm", "Drop the schedule");
    const gone = documentHistory(path.join(repo, "docs/schedule.md"), 80, {
      from: to,
      to: git("rev-parse", "HEAD"),
    });
    expect(gone.map((c) => [c.kind, !!c.selected])).toEqual([
      ["deleted", true],
      ["added", false],
    ]);
    expect(gone[0]!.diff).toContain("-# Schedule");
    console.log(
      "marks:",
      produced
        .map((p) => (p.kind === "document" ? p.change + " " + p.name : ""))
        .join(", "),
      "| History opens selected on:",
      plan[0]!.subject,
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
