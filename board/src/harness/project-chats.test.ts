import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { handleProjectChats } from "../project-chat-routes.ts";
import { withRepositoryLock } from "./agent-merge.ts";
import {
  checkoutOfRepository,
  checkoutPath,
  createProjectChat,
  projectAgentRepository,
  getProjectChat,
  listProjectChats,
  plainGitError,
  preparingProjects,
  prepareProjectCheckout,
  commitsWithReplies,
  projectReplies,
  projectChatView,
} from "./project-chats.ts";
import { projectChatTools } from "./project-chat-agent.tsx";
import { chatSetup, projectChatPrompt } from "./project-chat-prompt.ts";
import { continuationMessage } from "./project-chats.ts";

test("Continue gives the agent the original request and completed tool results", () => {
  const message = continuationMessage("Complete the catalogue.", [
    {
      kind: "start",
      id: "edit",
      name: "run",
      title: "Write recipes",
      input: {},
    },
    { kind: "end", id: "edit", output: "Saved recipes.json", failed: false },
    {
      kind: "start",
      id: "waiting",
      name: "run",
      title: "Run integration check",
      input: {},
    },
  ]);
  expect(message).toContain("Complete the catalogue.");
  expect(message).toContain("Write recipes\n  Saved recipes.json");
  expect(message).not.toContain("Run integration check");
});

test("a quota-blocked check returns as a proposal, never a command to run blindly", () => {
  const prompt = continuationMessage("Save my check", [
    {
      kind: "start",
      name: "check_save",
      id: "save",
      input: { card: "a", script: "echo proposal" },
    },
    {
      kind: "end",
      id: "save",
      failed: true,
      output:
        "The check was not saved. The authorized reviewers are out of quota. Try again later.",
    },
  ]);
  expect(prompt).toContain("echo proposal");
  expect(prompt).toContain("not been superseded");
});

test("parallel chats branch from the same commit, retain their own edits, and stay in their workspace", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-parallel-chats-"));
  const workspace = path.join(root, "museum");
  const git = (dir: string, ...args: string[]) =>
    execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString().trim();
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    writeFileSync(
      path.join(workspace, "GOALS.md"),
      "# Museum\n\n## 1. Open the museum\n- **Plan:**\n  - [ ] Draft a welcome sign\n    acceptance: Include hours.\n",
    );
    writeFileSync(path.join(workspace, "sign.txt"), "Original sign");
    git(workspace, "init", "-q");
    git(workspace, "config", "user.name", "Chat Test");
    git(workspace, "config", "user.email", "test@localhost");
    git(workspace, "add", ".");
    git(workspace, "commit", "-qm", "Start workspace");
    const [first, second] = await Promise.all([
      createProjectChat(root, "museum", {
        title: "Welcome",
        result: "1",
        index: 0,
      }),
      createProjectChat(root, "museum", { title: "Hours" }),
    ]);
    expect(first.card?.acceptance).toBe("Include hours.");
    expect(first.base).toBe(second.base);
    expect(first.branch).not.toBe(second.branch);
    for (const chat of [first, second]) {
      const checkout = checkoutPath(root, "museum", chat.id);
      writeFileSync(path.join(checkout, "sign.txt"), chat.title);
      git(checkout, "commit", "-qam", chat.title);
    }
    const views = await Promise.all(
      [first, second].map((chat) => projectChatView(root, "museum", chat.id)),
    );
    expect(
      views.map((view) =>
        readFileSync(path.join(view.checkout, "sign.txt"), "utf8"),
      ),
    ).toEqual(["Welcome", "Hours"]);
    expect(views[0]!.head).not.toBe(views[1]!.head);
    expect(readFileSync(path.join(workspace, "sign.txt"), "utf8")).toBe(
      "Original sign",
    );
    expect(git(workspace, "status", "--short")).toBe("");
    expect(listProjectChats(root, "other")).toEqual([]);

    const detail = (ray: string) =>
      new Request("http://localhost/api/rays/" + ray + "/chats/" + first.id);
    expect(
      (
        await handleProjectChats(
          detail("other"),
          root,
          ["museum", "other"],
          false,
        )
      ).status,
    ).toBe(404);
    const untrusted = new Request(detail("museum"), {
      method: "POST",
      body: "{}",
    });
    expect(
      (await handleProjectChats(untrusted, root, ["museum"], false)).status,
    ).toBe(403);

    const checkout = checkoutPath(root, "museum", first.id);
    const execute = projectChatTools(root, "museum", checkout);
    const { toolList, system } = projectChatPrompt(
      "museum",
      first,
      checkout,
      { provider: "codex", auth: "oauth", model: "test" },
      root,
    );
    for (const phrase of [
      "short message",
      "without a table",
      "anything not verified stays in it",
      "only when the person asks for it there",
      "docs/reports/<YYYY-MM-DD>-<topic>.md",
      "Replaced on <date> by:",
      "raw preview URL",
    ])
      expect(system).toContain(phrase);
    expect(toolList.map((tool) => tool.name)).toContain("card_add");
    const add = await execute({
      id: "add",
      name: "card_add",
      args: { result: 1, text: "Plan the audio guide", duration: "30m" },
    });
    expect(add.isError).toBeUndefined();
    const shared = await execute({ id: "list", name: "card_list", args: {} });
    expect(shared.content).toContain("Plan the audio guide");
    // Owner 6 Dec: bash covers files; read_file and write_file are gone from chats.
    expect(
      (
        await execute({
          id: "old",
          name: "read_file",
          args: { path: "GOALS.md" },
        })
      ).isError,
    ).toBe(true);
    const file = await execute({
      id: "read",
      name: "run",
      args: { command: "cat GOALS.md" },
    });
    expect(file.content).toContain("Museum");
    expect(file.content).not.toContain("Plan the audio guide");
    const privateWrite = await execute({
      id: "write",
      name: "run",
      args: { command: "printf 'Audio guide draft' > notes.md" },
    });
    expect(privateWrite.isError).toBeUndefined();
    expect(readFileSync(path.join(checkout, "notes.md"), "utf8")).toBe(
      "Audio guide draft",
    );
    expect(() => readFileSync(path.join(workspace, "notes.md"))).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("working copies of one repository are made one at a time, so chats opened together all start", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-chats-together-"));
  const workspace = path.join(root, "museum");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: workspace, stdio: "pipe" }).toString();
  const copies = () =>
    git("worktree", "list", "--porcelain").match(/^worktree /gm)!.length;
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    writeFileSync(path.join(workspace, "sign.txt"), "Original sign");
    git("init", "-q");
    git("config", "user.name", "Chat Test");
    git("config", "user.email", "test@localhost");
    git("add", ".");
    git("commit", "-qm", "Start workspace");
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let taken = () => {};
    const holding = new Promise<void>((resolve) => (taken = resolve));
    const other = withRepositoryLock(
      workspace,
      "worktree",
      Error("busy"),
      async () => {
        taken();
        await held;
      },
      5000,
    );
    await holding;
    const chats = Promise.all(
      Array.from({ length: 7 }, (_, i) =>
        createProjectChat(root, "museum", { title: "Room " + i }),
      ),
    );
    // Settled below; a failure while the lock is held must not go unhandled.
    chats.catch(() => {});
    await Bun.sleep(1000);
    const whileHeld = copies();
    release();
    await other;
    expect(whileHeld).toBe(1);
    expect((await chats).length).toBe(7);
    expect(copies()).toBe(8);
    expect(
      existsSync(path.join(workspace, ".git", "arpeh-worktree.lock")),
    ).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("a numbered project's agent works in the project's own repository and follows it when it changes (7 Dec)", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-project-repo-"));
  const workspace = path.join(root, "museum");
  const git = (dir: string, ...args: string[]) =>
    execFileSync("git", args, { cwd: dir, stdio: "pipe" }).toString().trim();
  const repo = (dir: string, file: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, file), file);
    git(dir, "init", "-q");
    git(dir, "config", "user.name", "T");
    git(dir, "config", "user.email", "t@localhost");
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "start");
  };
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    repo(workspace, "GOALS.md");
    const site = path.join(root, "site"),
      other = path.join(root, "other");
    repo(site, "site.html");
    repo(other, "other.html");
    // An existing chat for project 5 whose checkout was made from the workspace repository (the 7 Dec bug).
    const made = await createProjectChat(root, "museum", { title: "Site" });
    const file = path.join(
      root,
      "museum",
      ".board",
      "harness",
      "chats",
      made.id,
      "chat.json",
    );
    const chat = { ...made, projectId: "5" };
    writeFileSync(file, JSON.stringify(chat));
    const checkout = checkoutPath(root, "museum", made.id);
    const kept = path.join(root, "kept");
    mkdirSync(kept);
    writeFileSync(path.join(kept, "x"), "x");
    symlinkSync(kept, path.join(checkout, "node_modules"), "junction");
    writeFileSync(path.join(checkout, "draft.md"), "unsaved");
    writeFileSync(
      path.join(workspace, ".board", "project-repos.json"),
      JSON.stringify({ "5": site }),
    );

    expect(await prepareProjectCheckout(root, "museum", chat)).toBe(checkout);
    expect(checkoutOfRepository(checkout, site)).toBe(true);
    expect(existsSync(path.join(checkout, "site.html"))).toBe(true);
    expect(git(checkout, "branch", "--show-current")).toBe(chat.branch);
    const aside = readdirSync(path.dirname(checkout)).find((name) =>
      name.startsWith("checkout-old-"),
    )!;
    expect(
      readFileSync(
        path.join(path.dirname(checkout), aside, "draft.md"),
        "utf8",
      ),
    ).toBe("unsaved");
    expect(
      checkoutOfRepository(path.join(path.dirname(checkout), aside), workspace),
    ).toBe(true);
    expect(readFileSync(path.join(kept, "x"), "utf8")).toBe("x");
    const setup = chatSetup(
      "museum",
      getProjectChat(root, "museum", made.id),
      checkout,
      { repository: projectAgentRepository(root, "museum", "5") },
    );
    expect(setup).toContain(
      "Repository: " +
        projectAgentRepository(root, "museum", "5") +
        " · Branch: " +
        chat.branch +
        " · Checkout: " +
        checkout,
    );
    expect(getProjectChat(root, "museum", made.id).base).toBe(
      git(site, "rev-parse", "HEAD"),
    );

    // The project's repository changes: the next turn's checkout comes from the new one, no restart.
    writeFileSync(
      path.join(workspace, ".board", "project-repos.json"),
      JSON.stringify({ "5": other }),
    );
    await prepareProjectCheckout(root, "museum", chat);
    expect(checkoutOfRepository(checkout, other)).toBe(true);
    expect(preparingProjects(root, "museum")).toEqual({});
    expect(existsSync(path.join(checkout, "other.html"))).toBe(true);
    // Unchanged repository: the same checkout is kept.
    writeFileSync(path.join(checkout, "work.md"), "mine");
    await prepareProjectCheckout(root, "museum", chat);
    expect(readFileSync(path.join(checkout, "work.md"), "utf8")).toBe("mine");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("git's raw output never reaches the page: one plain line (owner 7 Dec)", () => {
  const raw =
    "Preparing worktree (new branch 'x')\nUpdating files:  28% (1057/3658)\rUpdating files:  70% (2561/3658)\nfatal: could not create directory 'C:/x'\n";
  expect(plainGitError(raw, "Could not prepare the working copy")).toBe(
    "Could not prepare the working copy: could not create directory 'C:/x'",
  );
  expect(plainGitError("Updating files:  28% (1057/3658)")).toBe(
    "Git command failed.",
  );
});

import { deleteChatTurn, readChatContext } from "./project-chats.ts";
test("deleting a message removes it from the chat and from the agent's context", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-delete-turn-"));
  const workspace = path.join(root, "museum");
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
  try {
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({ provider: "codex", auth: "oauth" }),
    );
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum\n");
    git("init", "-q");
    git("config", "user.name", "T");
    git("config", "user.email", "t@localhost");
    git("add", ".");
    git("commit", "-qm", "start");
    const chat = await createProjectChat(root, "museum", { title: "Hours" });
    const dir = path.join(workspace, ".board", "harness", "chats", chat.id);
    const kept = "11111111-1111-4111-8111-111111111111",
      failed = "22222222-2222-4222-8222-222222222222";
    mkdirSync(path.join(dir, "turns"), { recursive: true });
    writeFileSync(
      path.join(dir, "turns", kept + ".json"),
      JSON.stringify({
        id: kept,
        at: "2026-12-10T12:00:00.000Z",
        endedAt: "2026-12-10T12:01:00.000Z",
        text: "Write the opening hours",
        answer: "Hours written.",
        images: [{ name: "both.zip", hash: "b", file: "both.zip" }],
      }),
    );
    writeFileSync(
      path.join(dir, "turns", failed + ".json"),
      JSON.stringify({
        id: failed,
        at: "2026-12-10T12:59:00.000Z",
        endedAt: "2026-12-10T12:59:02.000Z",
        text: "Continue",
        error: "Claude Code could not reply.",
        images: [
          { name: "both.zip", hash: "b", file: "both.zip" },
          { name: "own.zip", hash: "o", file: "own.zip" },
        ],
      }),
    );
    writeFileSync(
      path.join(dir, "turns", failed + ".trace.json"),
      JSON.stringify({
        provider: "claude",
        auth: "oauth",
        model: "m",
        steps: [],
      }),
    );
    rmSync(path.join(dir, "context.md"), { force: true });
    const saved = path.join(root, "museum", ".board", "harness", "chat-images");
    mkdirSync(saved, { recursive: true });
    for (const name of ["both.zip", "own.zip"])
      writeFileSync(path.join(saved, name), name);
    const texts = async () =>
      (await projectChatView(root, "museum", chat.id)).turns.map(
        (turn) => turn.text,
      );
    expect(readChatContext(root, "museum", chat.id)).toContain("> Continue");
    expect(await texts()).toEqual(["Write the opening hours", "Continue"]);
    expect(deleteChatTurn(root, "museum", chat.id, failed)).toEqual({
      deleted: failed,
    });
    expect(await texts()).toEqual(["Write the opening hours"]);
    const context = readChatContext(root, "museum", chat.id);
    expect(context).not.toContain("> Continue");
    expect(context).toContain("Write the opening hours");
    expect(readdirSync(path.join(dir, "deleted")).sort()).toEqual([
      failed + ".facts.json",
      failed + ".json",
      failed + ".trace.json",
    ]);
    // The other message still has one of its files.
    expect(readdirSync(saved)).toEqual(["both.zip"]);
    // The page's own request: POST { delete:true } on the message.
    const res = await handleProjectChats(
      new Request(
        "http://x/api/rays/museum/chats/" + chat.id + "/turns/" + kept,
        { method: "POST", body: JSON.stringify({ delete: true }) },
      ),
      root,
      ["museum"],
      true,
    );
    expect(res.status).toBe(200);
    expect(readdirSync(saved)).toEqual([]);
    expect(await texts()).toEqual([]);
    expect(readChatContext(root, "museum", chat.id)).not.toContain(
      "Write the opening hours",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("recent replies name the requirements, documents and commits they changed, and each commit its reply", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-replies-")),
    project = crypto.randomUUID(),
    card = crypto.randomUUID(),
    hash = "a1b2c3d".padEnd(40, "0"),
    chat = path.join(root, "museum", ".board/harness/chats", project);
  const save = (
    minute: number,
    turn: object,
    files: Record<string, object[]> = {},
  ) => {
    const id = crypto.randomUUID(),
      at = `2026-12-27T04:0${minute}:00.000Z`;
    writeFileSync(
      path.join(chat, "turns", id + ".json"),
      JSON.stringify({ id, at, endedAt: at, text: "Go on", ...turn }),
    );
    for (const [name, lines] of Object.entries(files))
      writeFileSync(
        path.join(chat, "turns", id + name),
        lines.map((line) => JSON.stringify(line) + "\n").join(""),
      );
    return id;
  };
  try {
    mkdirSync(path.join(chat, "turns"), { recursive: true });
    writeFileSync(
      path.join(chat, "chat.json"),
      JSON.stringify({
        id: project,
        projectId: project,
        title: "Demo",
        createdAt: "2026-12-27T04:00:00.000Z",
      }),
    );
    const oven = save(
      1,
      {
        answer:
          "2 commits by others: nothing changed.\n\nWhat I did:\n\nThe oven reaches **200 degrees**.",
      },
      {
        ".jsonl": [
          {
            kind: "start",
            id: "check",
            name: "check_save",
            title: "Save the check",
            input: { card, script: "true" },
          },
          {
            kind: "end",
            id: "check",
            output:
              "Saved the check of card " +
              card +
              ": The oven reaches 200 degrees. It passes.",
            failed: false,
          },
        ],
        ".changed.jsonl": [
          { project, files: ["docs/oven.md", "oven.ts"], commits: [hash] },
        ],
      },
    );
    // Owner 27 Dec: only replies that did something, with the real messages of their commits.
    const repository = path.join(root, "oven"),
      git = (...args: string[]) =>
        execFileSync(
          "git",
          [
            "-C",
            repository,
            "-c",
            "user.name=Tests",
            "-c",
            "user.email=tests@localhost",
            ...args,
          ],
          { encoding: "utf8" },
        ).trim();
    mkdirSync(repository);
    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "Heat the oven faster");
    const faster = git("rev-parse", "HEAD");
    git("checkout", "-q", "-b", "door");
    git("commit", "-q", "--allow-empty", "-m", "Paint the door");
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "Merge door", "door");
    const merge = git("rev-parse", "HEAD"),
      gone = "e".repeat(40);
    const stopped = save(
      2,
      { error: "Stopped by the owner." },
      {
        ".changed.jsonl": [
          { project, files: ["oven.ts"], commits: [faster, merge, gone] },
        ],
      },
    );
    save(3, { answer: "The door is red." });
    const replies = await projectReplies(root, "museum", project, "", {
      repository,
    });
    expect(
      replies.map((reply) => [
        reply.turn,
        reply.commits.map((commit) => commit.subject),
        reply.items.map((item) => item.kind),
      ]),
    ).toEqual([
      [stopped, ["Heat the oven faster"], []],
      [oven, [], ["requirement", "document"]],
    ]);
    // Plain answers do not use up the list.
    expect(
      (
        await projectReplies(root, "museum", project, "", {
          repository,
          limit: 1,
        })
      ).map((reply) => reply.turn),
    ).toEqual([stopped]);
    expect(
      await projectReplies(root, "museum", project, card, { repository }),
    ).toMatchObject([
      { turn: oven, change: "check", documents: ["docs/oven.md"], commits: [] },
    ]);
    expect(
      commitsWithReplies(root, "museum", project, {
        commits: [{ hash: "a1b2c3d" }, { hash: "fffffff" }],
      }).commits.map((commit) => commit.turn),
    ).toEqual([oven, undefined]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
