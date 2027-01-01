import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  addBoardTask,
  applyBoardVerdict,
  lacksPassedWork,
  boardTask,
  reviseInboxTask,
  taskColumn,
  describedTest,
  provesLine,
} from "./board-tasks.ts";
import { prepareBoardTask } from "./board-validator.ts";
import {
  createDeliveryProject,
  projectRepository,
} from "./delivery-projects.ts";
import {
  getProjectChat,
  prepareProjectCheckout,
} from "./harness/project-chats.ts";
import { createNewProject } from "./new-project.ts";
import {
  projectChatTools,
  scheduleTools,
} from "./harness/project-chat-agent.tsx";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";
import { DecisionService } from "./decisions.ts";

test("a bash check fails by its exit code and records the commit it ran at; a verified commit is not revoked by another checkout's failing run", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-verdicts-")),
  );
  try {
    const ray = "verdict-test";
    await createNewProject(
      root,
      { name: ray, mission: "Build a verified file", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const project = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Brief",
    });
    const dev = { id: randomUUID() },
      review = { id: randomUUID() };
    const task = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Create report.txt",
    });
    expect(taskColumn(task)).toBe("Not known");
    const failing = await prepareBoardTask(
      root,
      ray,
      project.id,
      task.id,
      async () => ({
        script: "test -f report.txt",
      }),
    );
    expect(taskColumn(failing)).toBe("Does not work");
    expect(failing.script).toBe("test -f report.txt");
    expect(failing.verdict?.commit).toBe(
      execFileSync("git", ["rev-parse", "HEAD"], {
        cwd: projectRepository(root, ray, project.id),
        encoding: "utf8",
      }).trim(),
    );
    expect(Object.keys(failing)).not.toContain("requirementCommit");
    const pass = applyBoardVerdict(failing, {
      exit: 0,
      output: "PASS: report exists",
      at: new Date().toISOString(),
      agent: dev.id,
    });
    expect(taskColumn(pass)).toBe("Works");
    expect(
      applyBoardVerdict(
        pass,
        {
          exit: 1,
          output: "FAIL: report missing",
          at: pass.verdict!.at,
          agent: review.id,
        },
        true,
      ),
    ).toEqual(pass);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a project's agent checks, merges and reads documents only for its own project, and nothing starts a turn by itself", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-project-repos-")),
  );
  try {
    const ray = "isolated";
    await createNewProject(
      root,
      { name: ray, mission: "Publish a guide and a site", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const workspaceReadme = path.join(root, ray, "README.md");
    const initialReadme = readFileSync(workspaceReadme, "utf8");
    const projectsUrl = "http://localhost/api/rays/" + ray + "/projects";
    const created = await handleDeliveryProjects(
      new Request(projectsUrl, {
        method: "POST",
        body: JSON.stringify({ id: randomUUID(), title: "Guide" }),
      }),
      root,
      [ray],
      true,
    );
    expect(created.status).toBe(201);
    const project = await created.json();
    const agent = getProjectChat(root, ray, project.id);
    // One agent per project (owner 7 Dec): the chat is the project's own and carries no other projects or documents.
    expect(agent.projectId).toBe(project.id);
    expect(Object.keys(agent).sort()).toEqual([
      "base",
      "branch",
      "createdAt",
      "id",
      "projectId",
      "title",
    ]);
    const sibling = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Site",
    });
    const repo = projectRepository(root, ray, project.id)!;
    const task = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "Make it better",
    });
    await prepareBoardTask(root, ray, project.id, task.id, async () => {
      throw Error("Describe the deliverable.");
    });
    const base = "http://localhost/api/rays/" + ray + "/projects/" + project.id;
    const revise = (text: string) =>
      handleDeliveryProjects(
        new Request(base + "/tasks/" + task.id, {
          method: "POST",
          body: JSON.stringify({ text }),
        }),
        root,
        [ray],
        true,
      );
    expect(
      (await revise("Write README.md with the welcome heading.")).status,
    ).toBe(200);
    expect(boardTask(root, ray, project.id, task.id).error).toBeUndefined();
    await prepareBoardTask(root, ray, project.id, task.id, async () => ({
      script: "grep -qx '# Welcome' README.md",
    }));
    const checkout = await prepareProjectCheckout(root, ray, agent);
    const run = projectChatTools(root, ray, checkout, undefined, agent);
    writeFileSync(path.join(checkout, "README.md"), "# Welcome\n");
    const git = (args: string[]) =>
      execFileSync("git", args, { cwd: checkout, encoding: "utf8" });
    git(["add", "README.md"]);
    git([
      "-c",
      "user.name=Writer",
      "-c",
      "user.email=writer@localhost",
      "commit",
      "-qm",
      "Write the guide",
    ]);
    const checked = await run({
      name: "task_check",
      id: "check",
      args: { task: task.id },
    });
    expect(checked.isError).toBe(false);
    expect(taskColumn(boardTask(root, ray, project.id, task.id))).toBe("Works");
    // Owner 7 Dec: a passing check no longer delivers; the agent's merge (or the end of its turn) brings it into main.
    expect(existsSync(path.join(repo, "README.md"))).toBe(false);
    const merged = await run({
      name: "merge",
      id: "merge",
      args: { message: "Write the guide" },
    });
    expect([merged.isError, String(merged.content)]).toEqual([
      false,
      expect.stringMatching(/^Merged 1 commit into main/),
    ]);
    expect(existsSync(path.join(repo, "README.md"))).toBe(true);
    expect(
      existsSync(
        path.join(projectRepository(root, ray, sibling.id)!, "README.md"),
      ),
    ).toBe(false);
    expect(readFileSync(workspaceReadme, "utf8")).toBe(initialReadme);
    // The agent works only on its own project.
    const other = await run({
      name: "check_save",
      id: "other",
      args: { project: sibling.id, card: "x", script: "true" },
    });
    expect([other.isError, other.content]).toEqual([
      true,
      "This agent works only on its own project.",
    ]);
    // The agent uses its shell to read the workspace's document and saved check.
    mkdirSync(path.join(root, ray, "docs"), { recursive: true });
    const brief = path.join(root, ray, "docs", "brief.md");
    writeFileSync(brief, "# Brief\nWrite for new members.\n");
    const doc = await run({
      name: "run",
      id: "doc",
      args: { command: "cat -- '" + brief.replace(/'/g, "'\\''") + "'" },
    });
    expect(doc.content).toContain("# Brief\nWrite for new members.");
    expect(
      (
        await run({
          name: "document_read",
          id: "old-doc",
          args: { path: "docs/brief.md" },
        })
      ).isError,
    ).toBe(true);
    // Owner 8 Dec: a title edits in place at any time and keeps the card's check, its verdict, its runs and its lane.
    const before = boardTask(root, ray, project.id, task.id);
    expect(before.runs?.at(-1)?.exit).toBe(0);
    expect((await revise("Change the title.")).status).toBe(200);
    const revised = boardTask(root, ray, project.id, task.id);
    expect([
      revised.text,
      revised.verdict,
      revised.script,
      revised.runs,
    ]).toEqual([
      "Change the title.",
      before.verdict,
      before.script,
      before.runs,
    ]);
    expect(taskColumn(revised)).toBe("Works");
    const preview = await handleDeliveryProjects(
      new Request(base + "/preview/README.md"),
      root,
      [ray],
      false,
    );
    expect(await preview.text()).toBe("# Welcome\n");
    expect(
      (
        await handleDeliveryProjects(
          new Request(base + "/preview/%2egit/config"),
          root,
          [ray],
          false,
        )
      ).status,
    ).toBe(404);
    const question = await run({
      name: "ask_decision",
      id: "ask",
      args: {
        title: "Choose a guide format",
        question: "Should the guide use a checklist?",
        options:
          '[{"key":"yes","label":"Use a checklist"},{"key":"no","label":"Keep prose"}]',
      },
    });
    expect(question.isError).toBeUndefined();
    const decisions = new DecisionService(root);
    const asked = decisions
      .list([ray])
      .find((item) => item.decision?.project === project.id)!;
    expect(asked.decision?.title).toBe("Choose a guide format");
    decisions.answer(ray, asked.id, "yes", "");
    // Owner 7 Dec: a turn starts only when the owner sends a message. Creating the project, a failing check and an
    // answered decision start none.
    expect(
      readdirSync(
        path.join(root, ray, ".board", "harness", "chats", agent.id, "turns"),
      ),
    ).toEqual([]);
    const notes = await handleDeliveryProjects(
      new Request(base + "/artifacts", {
        method: "POST",
        body: JSON.stringify({
          title: "Outline",
          text: "Start with preparation.",
        }),
      }),
      root,
      [ray],
      true,
    );
    expect((await notes.json()).path).toBe("docs/notes/outline.md");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("independent reads overlap while writes form a barrier between tool substeps", async () => {
  const started: string[] = [],
    release = new Map<string, () => void>();
  const schedule = scheduleTools(async (tool) => {
    started.push(tool.id);
    await new Promise<void>((resolve) => release.set(tool.id, resolve));
  });
  const run = (id: string, name: string) => schedule({ id, name, args: {} }, 0);
  const yieldTick = () =>
    new Promise<void>((resolve) => setTimeout(resolve, 0));
  const first = run("first", "read_file"),
    second = run("second", "board_status"),
    write = run("write", "write_file"),
    last = run("last", "read_file");
  await yieldTick();
  expect(started).toEqual(["first", "second"]);
  release.get("first")!();
  await yieldTick();
  expect(started).toEqual(["first", "second"]);
  release.get("second")!();
  await yieldTick();
  expect(started).toEqual(["first", "second", "write"]);
  release.get("write")!();
  await yieldTick();
  expect(started).toEqual(["first", "second", "write", "last"]);
  release.get("last")!();
  await Promise.all([first, second, write, last]);
});

test("commands sent in one step run in parallel; a checkpoint waits for them (owner 7 Dec)", async () => {
  const started: string[] = [],
    release = new Map<string, () => void>();
  const schedule = scheduleTools(async (tool) => {
    started.push(tool.id);
    await new Promise<void>((resolve) => release.set(tool.id, resolve));
  });
  const run = (id: string, name: string) => schedule({ id, name, args: {} }, 0);
  const yieldTick = () =>
    new Promise<void>((resolve) => setTimeout(resolve, 0));
  const a = run("a", "run"),
    b = run("b", "run"),
    c = run("c", "board_status"),
    save = run("save", "checkpoint");
  await yieldTick();
  expect(started).toEqual(["a", "b", "c"]);
  for (const id of ["a", "b", "c"]) release.get(id)!();
  await yieldTick();
  expect(started).toEqual(["a", "b", "c", "save"]);
  release.get("save")!();
  await Promise.all([a, b, c, save]);
});

test("editing a card's words keeps its check, its run history and its lane (owner 8 Dec: a typo fix moved a passing card to the Inbox)", () => {
  const task = {
    id: "t",
    project: "p",
    text: "Show the club opning time",
    at: "2026-12-08T00:00:00Z",
    failures: [],
    script: "bun test",
    verdict: { at: "2026-12-08T00:01:00Z", exit: 0, output: " 3 pass" },
    runs: [{ at: "2026-12-08T00:01:00Z", exit: 0, output: " 3 pass" }],
  };
  const fixed = reviseInboxTask(task as any, "Show the club opening time");
  expect(fixed.text).toBe("Show the club opening time");
  expect(fixed.script).toBe("bun test");
  expect(fixed.verdict).toEqual(task.verdict);
  expect(fixed.runs).toEqual(task.runs);
  expect(taskColumn(fixed)).toBe("Works");
});

test("the plain words of a check stay one line and end with a whole sentence", () => {
  expect(provesLine(undefined)).toBeUndefined();
  expect(provesLine("  The   oven heats. ")).toBe("The oven heats.");
  const long = "The oven reaches 200 degrees. ".repeat(40);
  expect(provesLine(long)).toEndWith("200 degrees.");
  expect(provesLine(long)!.length).toBeLessThanOrEqual(700);
});

test("a later failure counts in every checkout that has the work that passed, and only there", async () => {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-passed-")));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=Tests", "-c", "user.email=tests@localhost", ...args],
      { cwd: dir, encoding: "utf8" },
    ).trim();
  const commit = (file: string) => {
    writeFileSync(path.join(dir, file), file);
    git("add", ".");
    git("commit", "-qm", file);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q", "-b", "main");
    commit("start");
    git("checkout", "-qb", "feature");
    const passed = commit("report");
    const at = new Date().toISOString();
    const task = {
      verdict: { exit: 0, output: "", at, agent: "a", commit: passed },
    };
    const lacks = (agent?: string) =>
      lacksPassedWork(task, { exit: 1, output: "", at, agent }, dir);
    git("checkout", "-q", "main");
    commit("other");
    expect(await lacks("b")).toBe(true);
    expect(await lacks()).toBe(true);
    expect(await lacks("a")).toBe(false);
    git("cherry-pick", passed);
    commit("later");
    expect(await lacks()).toBe(false);
    git("checkout", "-q", "feature");
    commit("broken");
    expect(await lacks("b")).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("words the board read from an older check never measure a later check", () => {
  expect(describedTest({ proves: "It heats." })).toBe("It heats.");
  expect(
    describedTest({ proves: "It heats.", explained: true }),
  ).toBeUndefined();
  expect(
    describedTest({
      plan: "It reaches 200 degrees.",
      proves: "It heats.",
      explained: true,
    }),
  ).toBe("It reaches 200 degrees.");
});

test("a card saved without its list of failures reads as one that never failed", () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-no-failures-")),
  );
  try {
    const ray = "garden";
    mkdirSync(path.join(root, ray), { recursive: true });
    const project = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Beds",
    });
    const task = addBoardTask(root, ray, project.id, {
      id: randomUUID(),
      text: "The beds are watered",
    });
    const find = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? find(path.join(dir, entry.name))
          : entry.name === task.id + ".json"
            ? [path.join(dir, entry.name)]
            : [],
      );
    const [file] = find(root);
    const { failures: _, ...saved } = JSON.parse(readFileSync(file!, "utf8"));
    writeFileSync(file!, JSON.stringify(saved));
    expect(boardTask(root, ray, project.id, task.id).failures).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
