import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { addBoardTask, boardTasks } from "./board-tasks.ts";
import { boardProjects, createDeliveryProject } from "./delivery-projects.ts";
import { createNewProject } from "./new-project.ts";
import { askDecision } from "./harness/board-tools.ts";
import {
  enableDeliveryAgent,
  ensureWorkspaceAgent,
  listProjectChats,
  checkoutPath,
} from "./harness/project-chats.ts";
import { projectChatTools } from "./harness/project-chat-agent.tsx";
import {
  finishPendingRename,
  moveProject,
  movedProject,
  movedProjectLocation,
  renamedWorkspaceLocation,
  renameWorkspace,
  workspaceAlias,
} from "./workspace-admin.ts";
import { deliveryProjectFolder } from "./delivery-projects.ts";
import { wakeAskingChat } from "./decisions.ts";
import { historyAcross } from "./harness/history-search.ts";
import { sendToWorkspace } from "./harness/workspace-messages.ts";
import { readConfig } from "./harness/provider.ts";
import { newWorkspaceModel } from "./harness/model-defaults.ts";
import { listProjects, projectNames } from "./projects.ts";

const ok = async () => ({ ok: true, model: "test", detail: "" });
const clean = (dir: string) =>
  spawnSync("git", ["status", "--porcelain"], { cwd: dir }).status === 0;

test("the workspace agent renames its workspace, moves a project and deletes one only with its confirmed name", async () => {
  const root = realpathSync(
      mkdtempSync(path.join(tmpdir(), "apetown-ws-admin-")),
    ),
    home = path.join(root, ".home");
  const before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = home;
  try {
    for (const name of ["velenia", "other"])
      await createNewProject(
        root,
        { name, mission: "Voice agents", provider: "codex" },
        { testConnection: ok },
      );
    const site = createDeliveryProject(root, "velenia", {
      id: randomUUID(),
      title: "Site",
      purpose: "Show it",
    });
    const old = createDeliveryProject(root, "velenia", {
      id: randomUUID(),
      title: "Old",
    });
    addBoardTask(root, "velenia", site.id, {
      id: randomUUID(),
      text: "The site loads",
    });
    const siteChat = await enableDeliveryAgent(root, "velenia", site);
    askDecision(
      path.join(root, "velenia"),
      {
        title: "Colour",
        question: "Which?",
        options: JSON.stringify([{ key: "a", label: "A" }]),
      },
      site.id,
      siteChat.id,
    );
    const agent = await ensureWorkspaceAgent(root, "velenia");
    const run = projectChatTools(
      root,
      "velenia",
      checkoutPath(root, "velenia", agent.id),
      undefined,
      agent,
      { ownerAccess: true, repoFolder: null },
    );

    // Delete: refused without the confirmed name, done with it.
    expect(
      (
        await run({
          name: "project_delete",
          id: "1",
          args: { project: "Old", confirm: "yes" },
        })
      ).isError,
    ).toBe(true);
    expect(
      (
        await run({
          name: "project_delete",
          id: "2",
          args: { project: "Old", confirm: "Old" },
        })
      ).isError,
    ).toBeFalsy();
    expect(boardProjects(root, "velenia").some((p) => p.id === old.id)).toBe(
      false,
    );

    // Rename: asked during the turn, done when it ends; logins, chats and the old address follow.
    mkdirSync(home, { recursive: true });
    writeFileSync(
      path.join(home, "team-accounts.json"),
      JSON.stringify([
        {
          id: "x",
          name: "Igor",
          username: "igor",
          workspace: "velenia",
          passwordHash: "h",
          mustChange: false,
          sessions: [],
        },
      ]),
    );
    writeFileSync(
      path.join(root, "velenia", ".board", "settings.json"),
      JSON.stringify({ displayName: "velenie" }),
    );
    const asked = await run({
      name: "workspace_rename",
      id: "3",
      args: { name: "voice-agents" },
    });
    expect(asked.isError).toBeFalsy();
    expect(finishPendingRename(root, "velenia")).toBe("voice-agents");
    expect(projectNames(root)).toContain("voice-agents");
    expect(projectNames(root)).not.toContain("velenia");
    expect(workspaceAlias(root, "velenia")).toBe("voice-agents");
    const shown = listProjects(root, []).map((w) => w.name);
    expect(shown).toContain("voice-agents");
    expect(shown).not.toContain("velenie");
    expect(
      JSON.parse(readFileSync(path.join(home, "team-accounts.json"), "utf8"))[0]
        .workspace,
    ).toBe("voice-agents");
    expect((await ensureWorkspaceAgent(root, "voice-agents")).id).toBe(
      agent.id,
    );
    expect(clean(checkoutPath(root, "voice-agents", agent.id))).toBe(true);
    expect(clean(checkoutPath(root, "voice-agents", siteChat.id))).toBe(true);

    // Move: code, cards, chat, decision and Result go to the other workspace.
    const renamed = await ensureWorkspaceAgent(root, "voice-agents");
    const run2 = projectChatTools(
      root,
      "voice-agents",
      checkoutPath(root, "voice-agents", renamed.id),
      undefined,
      renamed,
      { ownerAccess: true, repoFolder: null },
    );
    const moved = await run2({
      name: "project_move",
      id: "4",
      args: { project: "Site", workspace: "other" },
    });
    expect(moved.isError).toBeFalsy();
    expect(String(moved.content)).toContain("1 decisions");
    expect(boardProjects(root, "other").some((p) => p.id === site.id)).toBe(
      true,
    );
    expect(
      boardProjects(root, "voice-agents").some((p) => p.id === site.id),
    ).toBe(false);
    expect(boardTasks(root, "other", site.id).map((t) => t.text)).toEqual([
      "The site loads",
    ]);
    expect(
      listProjectChats(root, "other").some((c) => c.projectId === site.id),
    ).toBe(true);
    expect(clean(checkoutPath(root, "other", siteChat.id))).toBe(true);
    expect(existsSync(path.join(root, "other", "decisions", "pending"))).toBe(
      true,
    );
    expect(
      (
        await run2({
          name: "project_move",
          id: "5",
          args: { project: "Site", workspace: "server" },
        })
      ).isError,
    ).toBe(true);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test("a renamed workspace shows its new name in the board's workspace list, not its old display name", async () => {
  const root = realpathSync(
      mkdtempSync(path.join(tmpdir(), "apetown-ws-rename-")),
    ),
    home = path.join(root, ".home");
  const before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = home;
  try {
    await createNewProject(
      root,
      { name: "velenia", mission: "Voice agents", provider: "codex" },
      { testConnection: ok },
    );
    writeFileSync(
      path.join(root, "velenia", ".board", "settings.json"),
      JSON.stringify({ displayName: "velenie" }),
    );
    renameWorkspace(root, "velenia", "voice-agents");
    const shown = listProjects(root, []).map(
      (w) => w.ray + " shows as " + w.name,
    );
    console.log(shown.join("; "));
    expect(shown).toEqual(["voice-agents shows as voice-agents"]);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

// Owner 22 Dec: the workspace agent creates a workspace as the New workspace form does, and a moved project keeps
// everything and its old links forward.
test("the workspace agent creates a workspace on the default model when asked", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-ws-create-")),
  );
  try {
    await createNewProject(
      root,
      { name: "home", mission: "Home", provider: "claude" },
      { testConnection: ok },
    );
    const agent = await ensureWorkspaceAgent(root, "home");
    const run = projectChatTools(
      root,
      "home",
      checkoutPath(root, "home", agent.id),
      undefined,
      agent,
      {
        ownerAccess: true,
        repoFolder: null,
        newWorkspace: (body) =>
          createNewProject(root, body, {
            testConnection: async () => ({
              ok: true,
              model: newWorkspaceModel("claude").model,
              detail: "",
            }),
          }),
      },
    );
    const made = await run({
      name: "workspace_create",
      id: "1",
      args: {
        name: "infra",
        purpose: "Servers and domains shared by all workspaces",
      },
    });
    expect(made.isError).toBeFalsy();
    expect(projectNames(root)).toContain("infra");
    expect(readConfig(root, "infra")?.model).toBe(
      newWorkspaceModel("claude").model,
    );
    expect(
      (
        await run({
          name: "workspace_create",
          id: "2",
          args: { name: "infra", purpose: "again" },
        })
      ).isError,
    ).toBe(true);
    console.log(String(made.content));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a moved project keeps its cards, chat, decisions, documents and Result, an answer still reaches its agent, and its old links forward", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-ws-move-")),
  );
  try {
    for (const name of ["from", "into", "third"])
      await createNewProject(
        root,
        { name, mission: "Work", provider: "codex" },
        { testConnection: ok },
      );
    const site = createDeliveryProject(root, "from", {
      id: randomUUID(),
      title: "Site",
      purpose: "Show it",
    });
    const taskId = randomUUID();
    addBoardTask(root, "from", site.id, { id: taskId, text: "The site loads" });
    const taskFile = path.join(
      deliveryProjectFolder(root, "from", site.id),
      "tasks",
      taskId + ".json",
    );
    const task = JSON.parse(readFileSync(taskFile, "utf8"));
    writeFileSync(
      taskFile,
      JSON.stringify({
        ...task,
        script:
          "curl -s http://127.0.0.1:5197/api/rays/from/projects/" +
          site.id +
          "/status",
      }),
    );
    const chat = await enableDeliveryAgent(root, "from", site);
    const turns = path.join(
        root,
        "from",
        ".board",
        "harness",
        "chats",
        chat.id,
        "turns",
      ),
      turnId = randomUUID();
    mkdirSync(turns, { recursive: true });
    writeFileSync(
      path.join(turns, turnId + ".json"),
      JSON.stringify({
        id: turnId,
        at: "2026-12-22T01:00:00.000Z",
        endedAt: "2026-12-22T01:01:00.000Z",
        text: "Publish the site",
        answer: "Published SITE-ANSWER",
      }),
    );
    askDecision(
      path.join(root, "from"),
      {
        title: "Colour",
        question: "Which?",
        options: JSON.stringify([{ key: "a", label: "A" }]),
      },
      site.id,
      chat.id,
    );
    const decision = readdirSync(
      path.join(root, "from", "decisions", "pending"),
    )
      .find((f) => f.endsWith(".json"))!
      .replace(/\.json$/, "");
    const repo = path.join(
      deliveryProjectFolder(root, "from", site.id),
      "repo",
    );
    mkdirSync(path.join(repo, "docs"), { recursive: true });
    writeFileSync(path.join(repo, "docs", "how-it-works.md"), "# Site\n");
    const result = path.join(root, "from", ".apetown", "results", site.id);
    mkdirSync(result, { recursive: true });
    writeFileSync(path.join(result, "index.tsx"), "export {}\n");
    spawnSync("git", ["add", "-A"], { cwd: path.join(root, "from") });
    spawnSync("git", ["commit", "-qm", "Result"], {
      cwd: path.join(root, "from"),
    });

    const agent = await ensureWorkspaceAgent(root, "from");
    const run = projectChatTools(
      root,
      "from",
      checkoutPath(root, "from", agent.id),
      undefined,
      agent,
      { ownerAccess: true, repoFolder: null },
    );
    const moved = await run({
      name: "project_move",
      id: "1",
      args: { project: "Site", workspace: "into" },
    });
    expect(moved.isError).toBeFalsy();

    const card = JSON.parse(
      readFileSync(
        path.join(
          deliveryProjectFolder(root, "into", site.id),
          "tasks",
          taskId + ".json",
        ),
        "utf8",
      ),
    );
    expect(card.text).toBe("The site loads");
    expect(card.script).toContain("/api/rays/into/projects/" + site.id);
    expect(listProjectChats(root, "into").some((c) => c.id === chat.id)).toBe(
      true,
    );
    expect(
      historyAcross(
        root,
        "into",
        { chatId: chat.id, projectId: site.id },
        { turn_id: turnId },
        false,
      ),
    ).toContain("SITE-ANSWER");
    expect(
      existsSync(
        path.join(root, "into", "decisions", "pending", decision + ".json"),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(
          deliveryProjectFolder(root, "into", site.id),
          "repo",
          "docs",
          "how-it-works.md",
        ),
      ),
    ).toBe(true);
    expect(
      existsSync(
        path.join(root, "into", ".apetown", "results", site.id, "index.tsx"),
      ),
    ).toBe(true);

    // The owner's answer to the moved decision starts a turn in the project's chat, now in its new workspace.
    const woke: { ray: string; id: string; text: string }[] = [];
    const state = await wakeAskingChat(
      root,
      "into",
      decision,
      { key: "a", note: "", at: new Date().toISOString() },
      ((
        _r: string,
        ray: string,
        id: string,
        input: { text: string; id: string },
      ) => {
        woke.push({ ray, id, text: input.text });
        return { id: input.id };
      }) as never,
    );
    expect(state).toBe("started");
    expect(woke[0]).toMatchObject({ ray: "into", id: chat.id });

    // Old links: the project page, a document, the Result and a pasted turn link open in the new workspace.
    expect(
      movedProjectLocation(root, "/board/p/from", "?project=" + site.id),
    ).toBe("/board/p/into?project=" + site.id);
    expect(
      movedProjectLocation(
        root,
        "/board/p/from",
        "?doc=repo%3A" + site.id + "%2Fdocs%2Fhow-it-works.md",
      ),
    ).toBe("/board/p/into?doc=repo%3A" + site.id + "%2Fdocs%2Fhow-it-works.md");
    expect(
      movedProjectLocation(
        root,
        "/api/rays/from/projects/" + site.id + "/preview/.apetown/index.tsx",
        "",
      ),
    ).toBe(
      "/api/rays/into/projects/" + site.id + "/preview/.apetown/index.tsx",
    );
    expect(movedProjectLocation(root, "/board/p/from", "")).toBeNull();
    expect(
      historyAcross(
        root,
        "third",
        { chatId: "x" },
        { turn_id: "/board/p/from?project=" + site.id + "#turn-" + turnId },
        true,
      ),
    ).toContain("SITE-ANSWER");
    // A message to the project by its old workspace still reaches it.
    const sent: string[] = [];
    const reply = await sendToWorkspace(
      root,
      "third",
      { workspace: "from", project: "Site", text: "Still there?" },
      "workspace agent",
      {
        remotes: [],
        start: ((
          _r: string,
          ray: string,
          _id: string,
          input: { id: string },
        ) => {
          sent.push(ray);
          return { id: input.id };
        }) as never,
      },
    );
    expect(reply).toContain("Sent to into · Site");
    console.log(String(moved.content) + " Old links forward to into.");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Owner 27 Dec: arpeh moves out of stack and stack is renamed right after; nothing waiting is lost and no old link breaks.
test("a project moves with its waiting messages when asked to, and old links still open after its old workspace is renamed too", async () => {
  const root = realpathSync(
      mkdtempSync(path.join(tmpdir(), "apetown-ws-carry-")),
    ),
    home = path.join(root, ".home");
  const before = process.env.APETOWN_HOME;
  process.env.APETOWN_HOME = home;
  try {
    for (const name of ["tools", "shop", "yard"])
      await createNewProject(
        root,
        { name, mission: "Work", provider: "codex" },
        { testConnection: ok },
      );
    const site = createDeliveryProject(root, "tools", {
      id: randomUUID(),
      title: "Site",
      purpose: "Show it",
    });
    const lib = createDeliveryProject(root, "tools", {
      id: randomUUID(),
      title: "Lib",
      purpose: "Share it",
    });
    const task = randomUUID(),
      card = (ray: string) =>
        path.join(
          deliveryProjectFolder(root, ray, lib.id),
          "tasks",
          task + ".json",
        );
    addBoardTask(root, "tools", lib.id, {
      id: task,
      text: "The library answers",
    });
    writeFileSync(
      card("tools"),
      JSON.stringify({
        ...JSON.parse(readFileSync(card("tools"), "utf8")),
        script:
          "curl -s http://127.0.0.1:5197/api/rays/tools/projects/" +
          lib.id +
          "/status; echo /board/p/tools?project=" +
          lib.id,
      }),
    );
    const asked = randomUUID(),
      chat = await enableDeliveryAgent(root, "tools", site),
      other = await enableDeliveryAgent(root, "tools", lib),
      waits = (ray: string) =>
        path.join(root, ray, ".board", "harness", "chats", chat.id, "queued");
    mkdirSync(waits("tools"), { recursive: true });
    writeFileSync(
      path.join(waits("tools"), "2026-12-27T00-00-00-000Z-a.json"),
      JSON.stringify({ id: asked, text: "Still to do" }),
    );

    expect(() => moveProject(root, "tools", site.id, "shop")).toThrow(
      "waiting message",
    );
    moveProject(root, "tools", site.id, "shop", true);
    expect(readdirSync(waits("shop"))).toEqual([
      "2026-12-27T00-00-00-000Z-a.json",
    ]);
    expect(clean(checkoutPath(root, "shop", chat.id))).toBe(true);
    renameWorkspace(root, "tools", "kit");

    const link = "?project=" + site.id;
    for (const old of ["tools", "kit"])
      expect(movedProjectLocation(root, "/board/p/" + old, link)).toBe(
        "/board/p/shop" + link,
      );
    expect(movedProject(root, "tools", "Site")).toEqual({
      id: site.id,
      to: "shop",
    });
    // A link to one message names only its old workspace; the lookup goes where the chat is now.
    const message = "?turn=" + asked + "&state=1";
    for (const old of ["tools", "kit"])
      expect(
        movedProjectLocation(root, "/api/rays/" + old + "/feed", message),
      ).toBe("/api/rays/shop/feed" + message);
    expect(
      movedProjectLocation(root, "/api/rays/shop/feed", message),
    ).toBeNull();
    expect(
      movedProjectLocation(root, "/api/rays/kit/feed", "?turn=" + randomUUID()),
    ).toBeNull();
    const status = "/projects/" + lib.id + "/status";
    expect(
      renamedWorkspaceLocation(root, "/api/rays/tools" + status, "?wait=1"),
    ).toBe("/api/rays/kit" + status + "?wait=1");
    expect(
      renamedWorkspaceLocation(
        root,
        "/board/p/tools",
        "?doc=rays%3Atools%2Fdocs%2Fa.md",
      ),
    ).toBe("/board/p/kit?doc=rays%3Akit%2Fdocs%2Fa.md");
    expect(renamedWorkspaceLocation(root, "/board/p/kit", "")).toBeNull();
    expect(JSON.parse(readFileSync(card("kit"), "utf8")).script).toBe(
      "curl -s http://127.0.0.1:5197/api/rays/kit" +
        status +
        "; echo /board/p/kit?project=" +
        lib.id,
    );

    // Moved once more: every earlier workspace still forwards, and so does a link the moved chat kept to a project that stayed.
    const stayed = randomUUID(),
      turns = path.join(
        root,
        "kit",
        ".board",
        "harness",
        "chats",
        other.id,
        "turns",
      );
    mkdirSync(turns, { recursive: true });
    writeFileSync(
      path.join(turns, stayed + ".json"),
      JSON.stringify({ id: stayed, text: "Share it" }),
    );
    moveProject(root, "shop", site.id, "yard", true);
    for (const old of ["tools", "kit", "shop"]) {
      expect(movedProjectLocation(root, "/board/p/" + old, link)).toBe(
        "/board/p/yard" + link,
      );
      expect(
        movedProjectLocation(root, "/api/rays/" + old + "/feed", message),
      ).toBe("/api/rays/yard/feed" + message);
    }
    expect(
      movedProjectLocation(root, "/api/rays/yard/feed", "?turn=" + stayed),
    ).toBe("/api/rays/kit/feed?turn=" + stayed);
  } finally {
    if (before === undefined) delete process.env.APETOWN_HOME;
    else process.env.APETOWN_HOME = before;
    rmSync(root, { recursive: true, force: true });
  }
});
