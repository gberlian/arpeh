import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  commitMessage,
  conflictNote,
  mergeAgentBranch,
  readMerges,
  saveMerge,
} from "./agent-merge.ts";

// Owner 7 Dec: at the end of a turn the board commits the agent's checkout, rebases its branch onto the repository's
// main branch and fast-forwards main; it never touches the owner's uncommitted edits, and a conflict is left for the
// agent to resolve at the start of the next turn.
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@t",
      "-c",
      "core.autocrlf=false",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  ).trim();
function fixture() {
  const base = mkdtempSync(path.join(tmpdir(), "agent-merge-")),
    repo = path.join(base, "repo"),
    checkout = path.join(base, "checkout");
  mkdirSync(repo);
  git(repo, "init", "--quiet", "--initial-branch=master");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "user.email", "t@t");
  git(repo, "config", "core.autocrlf", "false");
  writeFileSync(path.join(repo, "README.md"), "# Tool\n\nTeh first line.\n");
  writeFileSync(path.join(repo, "notes.md"), "notes\n");
  git(repo, "add", "-A");
  git(repo, "commit", "--quiet", "-m", "start");
  git(repo, "worktree", "add", "--quiet", "-b", "apetown-chat/x", checkout);
  return { base, repo, checkout };
}

test("a turn's edits are committed with its summary and fast-forwarded into the owner's main branch", async () => {
  const { base, repo, checkout } = fixture();
  try {
    writeFileSync(
      path.join(checkout, "README.md"),
      "# Tool\n\nThe first line.\n",
    );
    // The owner edits another file meanwhile: that does not block the merge.
    writeFileSync(path.join(repo, "notes.md"), "my notes\n");
    const r = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Fixed the typo in the README.\n\nTeh -> The.",
      project: "2",
    });
    assert.equal(r.status, "merged", r.line);
    assert.match(
      r.line,
      /^Merged 1 commit into master \(\w{7}\.\.\w{7}\), 1 file\.$/,
    );
    assert.equal(
      git(repo, "log", "-1", "--format=%s"),
      "Fixed the typo in the README.",
    );
    assert.equal(
      readFileSync(path.join(repo, "README.md"), "utf8"),
      "# Tool\n\nThe first line.\n",
    );
    assert.equal(
      readFileSync(path.join(repo, "notes.md"), "utf8"),
      "my notes\n",
      "the owner's edit stays",
    );
    assert.equal(
      (await mergeAgentBranch({ repo, checkout, summary: "again" })).status,
      "nothing",
    );

    // The owner's uncommitted edit touches the file the agent changed: not merged, said in one line.
    writeFileSync(path.join(checkout, "notes.md"), "agent notes\n");
    const blocked = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Rewrote the notes",
    });
    assert.equal(blocked.status, "blocked");
    assert.match(
      blocked.line,
      /uncommitted edits in the project folder touch notes\.md/,
    );
    assert.equal(
      readFileSync(path.join(repo, "notes.md"), "utf8"),
      "my notes\n",
    );
    // Once the owner commits a conflicting change, the rebase conflicts: undone, and the next turn is told.
    git(repo, "commit", "--quiet", "-am", "owner notes");
    const conflict = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Rewrote the notes",
    });
    assert.equal(conflict.status, "conflict");
    assert.deepEqual(conflict.files, ["notes.md"]);
    assert.equal(
      git(checkout, "status", "--porcelain"),
      "",
      "the rebase was aborted and the checkout is clean",
    );
    saveMerge(base, "2", conflict);
    assert.match(
      conflictNote(readMerges(base)),
      /conflicts with master of repo in notes\.md\. In your checkout, run git rebase master/,
    );
    // The agent resolves it in its checkout; the next merge lands.
    try {
      git(checkout, "rebase", "master");
    } catch {}
    writeFileSync(path.join(checkout, "notes.md"), "my notes\nagent notes\n");
    git(checkout, "add", "notes.md");
    execFileSync("git", ["-c", "core.editor=true", "rebase", "--continue"], {
      cwd: checkout,
      env: { ...process.env, GIT_EDITOR: "true" },
    });
    const resolved = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Merged the notes",
    });
    assert.equal(resolved.status, "merged", resolved.line);
    assert.equal(
      readFileSync(path.join(repo, "notes.md"), "utf8"),
      "my notes\nagent notes\n",
    );
    saveMerge(base, "2", resolved);
    assert.equal(conflictNote(readMerges(base)), "");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("the build of public documents runs in the checkout before the commit", async () => {
  const { base, repo, checkout } = fixture();
  try {
    const ws = path.join(base, "ws");
    mkdirSync(path.join(ws, "docs", "projects", "repo"), { recursive: true });
    writeFileSync(
      path.join(ws, "docs", "projects", "repo", "README.md"),
      "# Tool\n\n![[@repo/notes.md]]\n",
    );
    const r = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Docs",
      docs: { workspace: ws, repoName: "repo", opts: { codeRoot: base } },
    });
    assert.equal(r.status, "merged", r.line);
    assert.match(r.line, /rebuilt README\.md/);
    assert.match(
      readFileSync(path.join(repo, "README.md"), "utf8"),
      /> repo\/notes\.md\n>\n> notes/,
    );
    assert.equal(existsSync(path.join(repo, "docs")), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("a commit message is the reply's first line, then the reply", () => {
  assert.equal(
    commitMessage("**Fixed** the typo.\n\nDetails here."),
    "Fixed the typo.\n\n**Fixed** the typo.\n\nDetails here.",
  );
  assert.equal(commitMessage("## Done"), "Done");
  assert.equal(commitMessage(""), "Agent turn");
});

test("a branch that adds node_modules is not merged until it is removed and ignored", async () => {
  const { base, repo, checkout } = fixture();
  try {
    mkdirSync(path.join(checkout, "node_modules", "lib"), { recursive: true });
    writeFileSync(
      path.join(checkout, "node_modules", "lib", "README.md"),
      "lib\n",
    );
    writeFileSync(path.join(checkout, "app.md"), "app\n");
    const r = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Add the app",
    });
    assert.equal(r.status, "blocked", r.line);
    assert.match(
      r.line,
      /adds 1 files .* under node_modules\. Remove them from git \(git rm -r --cached node_modules\), add node_modules\/ to \.gitignore/,
    );
    assert.match(
      conflictNote({ x: r }),
      /^Before anything else: your branch was not merged into master of repo because it adds/,
    );
    assert.equal(
      existsSync(path.join(repo, "app.md")),
      false,
      "main is untouched",
    );
    git(checkout, "rm", "-r", "--cached", "--quiet", "node_modules");
    writeFileSync(path.join(checkout, ".gitignore"), "node_modules/\n");
    const ok = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Ignore node_modules",
    });
    assert.equal(ok.status, "merged", ok.line);
    assert.equal(existsSync(path.join(repo, "app.md")), true);
    assert.equal(existsSync(path.join(repo, "node_modules")), false);
    assert.equal(conflictNote({ x: ok }), "");
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// Owner 25 Dec: topics of one project work side by side and their merges run one at a time.
test("two topics that finish together both reach main, and a clash merges only the first", async () => {
  const { base, repo, checkout } = fixture(),
    second = path.join(base, "second");
  try {
    git(repo, "worktree", "add", "--quiet", "-b", "apetown-chat/y", second);
    const both = () =>
      Promise.all(
        [checkout, second].map((dir) =>
          mergeAgentBranch({ repo, checkout: dir, summary: "Topic work" }),
        ),
      );
    writeFileSync(path.join(checkout, "one.md"), "one");
    writeFileSync(path.join(second, "two.md"), "two");
    assert.deepEqual(
      (await both()).map((r) => r.status),
      ["merged", "merged"],
    );
    assert.ok(
      existsSync(path.join(repo, "one.md")) &&
        existsSync(path.join(repo, "two.md")),
    );
    // A lock left by a process that is gone does not hold up the next merge.
    writeFileSync(path.join(repo, ".git", "arpeh-merge.lock"), "99999999");
    writeFileSync(path.join(checkout, "notes.md"), "from one");
    writeFileSync(path.join(second, "notes.md"), "from two");
    const clash = await both(),
      won = clash.findIndex((r) => r.status === "merged");
    assert.deepEqual(clash.map((r) => r.status).sort(), ["conflict", "merged"]);
    assert.equal(
      readFileSync(path.join(repo, "notes.md"), "utf8"),
      won ? "from two" : "from one",
    );
    assert.equal(
      readFileSync(path.join(won ? checkout : second, "notes.md"), "utf8"),
      won ? "from one" : "from two",
    );
    assert.ok(!existsSync(path.join(repo, ".git", "arpeh-merge.lock")));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test("a workspace agent's document is merged alone, also where the repository ignores everything", async () => {
  const { base, repo, checkout } = fixture();
  try {
    writeFileSync(path.join(repo, ".git/info/exclude"), "*\n");
    const nothing = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Answered",
      documentsOnly: true,
    });
    assert.equal(nothing.status, "nothing", nothing.line);
    mkdirSync(path.join(checkout, "docs/reports"), { recursive: true });
    writeFileSync(
      path.join(checkout, "docs/reports/2026-12-29-overview.md"),
      "# Overview\n",
    );
    writeFileSync(path.join(checkout, "secret.txt"), "private\n");
    writeFileSync(path.join(checkout, "notes.md"), "changed by the agent\n");
    const r = await mergeAgentBranch({
      repo,
      checkout,
      summary: "Compared the projects.",
      documentsOnly: true,
    });
    assert.equal(r.status, "merged", r.line);
    assert.deepEqual(r.files, ["docs/reports/2026-12-29-overview.md"]);
    assert.equal(readFileSync(path.join(repo, "notes.md"), "utf8"), "notes\n");
    assert.equal(existsSync(path.join(repo, "secret.txt")), false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
