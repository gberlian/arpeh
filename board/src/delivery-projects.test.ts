import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createDeliveryProject,
  deliveryContext,
  deliveryProjectFolder,
  listArtifacts,
  openArtifact,
  publishArtifact,
  readDeliveryPreviews,
} from "./delivery-projects.ts";
import { createNewProject } from "./new-project.ts";
import {
  checkoutPath,
  checkpointChatContext,
  createProjectChat,
  projectChatContext,
  readChatContext,
  readChatMemory,
  resetDeliveryChat,
  saveChatContext,
  writeChatMemory,
} from "./harness/project-chats.ts";
import { handleDeliveryProjects } from "./delivery-project-routes.ts";
import { applyEdit, handleProjects } from "./projects-api.ts";
import { loadConfig } from "./config.ts";
import { parseRpm } from "./rpm.ts";
import { addBoardTask } from "./board-tasks.ts";
import { prepareBoardTask } from "./board-validator.ts";
import { boardStatus } from "./harness/board-status.ts";

test("only the signed-in Serve owner can edit the board over its HTTPS origin", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-serve-"));
  const previousOwner = process.env.APETOWN_OWNER_LOGIN;
  const login = "owner@example.test";
  process.env.APETOWN_OWNER_LOGIN = login;
  try {
    const workspace = path.join(root, "demo");
    mkdirSync(workspace);
    writeFileSync(
      path.join(workspace, "GOALS.md"),
      "# Demo\n\n**Ultimate Vision:** First vision\n**Ultimate Purpose:** First purpose\n",
    );
    const config = { ...loadConfig(), raysRoot: root };
    const origin = "https://demo.example.ts.net";
    const url = origin + "/api/board/project/demo";
    const get = (user: string) =>
      new Request(url, { headers: { "Tailscale-User-Login": user } });
    const call = (req: Request, peer = "127.0.0.1") =>
      handleProjects(req, config, [], peer);
    const change = (headers: Record<string, string>) =>
      new Request(url + "/edit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: origin,
          "Tailscale-User-Login": login,
          ...headers,
        },
        body: JSON.stringify({
          op: "header",
          key: "vision",
          text: "Updated vision",
        }),
      });
    expect((await (await call(get(login)))!.json()).editEnabled).toBe(true);
    expect(
      (await (await call(get("other@example.test")))!.json()).editEnabled,
    ).toBe(false);
    expect(
      (await call(change({ Origin: "https://other.example.test" })))?.status,
    ).toBe(403);
    expect(
      (await call(change({ "Tailscale-Funnel-Request": "true" })))?.status,
    ).toBe(403);
    expect((await call(change({}), "192.0.2.1"))?.status).toBe(403);
    expect((await call(change({})))?.status).toBe(200);
    expect(readFileSync(path.join(workspace, "GOALS.md"), "utf8")).toContain(
      "Updated vision",
    );
  } finally {
    if (previousOwner === undefined) delete process.env.APETOWN_OWNER_LOGIN;
    else process.env.APETOWN_OWNER_LOGIN = previousOwner;
    rmSync(root, { recursive: true, force: true });
  }
});

test("manual projects keep their expectations and delivered snapshots when the project chat resets", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-deliveries-")),
  );
  try {
    const ray = "demo";
    await createNewProject(
      root,
      { name: ray, mission: "Publish a club guide", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const id = randomUUID();
    const brief = {
      id,
      title: "Club guide",
      expectations: " Write the guide \n\n Show that the links work ",
    };
    const project = createDeliveryProject(root, ray, brief);
    expect(project.expectations).toEqual([
      "Write the guide",
      "Show that the links work",
    ]);
    expect(createDeliveryProject(root, ray, brief)).toEqual(project);
    expect(() =>
      createDeliveryProject(root, ray, { ...brief, title: "Different" }),
    ).toThrow("already exists");

    const nested = "docs/concepts/requirements.md";
    const repoFile = path.join(
      deliveryProjectFolder(root, ray, id),
      "repo",
      nested,
    );
    const workspaceFile = path.join(root, ray, "docs/projects/repo", nested);
    for (const filename of [repoFile, workspaceFile]) {
      mkdirSync(path.dirname(filename), { recursive: true });
      writeFileSync(filename, "# Requirement Cards\n");
    }
    const listing = await handleDeliveryProjects(
      new Request("http://localhost/api/rays/demo/projects"),
      root,
      [ray],
      true,
    );
    expect((await listing.json()).projects[0].previews).toContainEqual(
      expect.objectContaining({
        name: nested,
        source: "rays:demo/docs/projects/repo/" + nested,
      }),
    );

    const chat = await createProjectChat(root, ray, {}, project);
    const checkout = checkoutPath(root, ray, chat.id);
    writeFileSync(path.join(checkout, "guide.md"), "# Club guide\n");
    const file = publishArtifact(root, ray, id, checkout, {
      title: "Guide",
      expectation: 1,
      kind: "file",
      value: "guide.md",
    });
    publishArtifact(root, ray, id, checkout, {
      title: "Link check",
      expectation: 2,
      kind: "note",
      value: "All links returned HTTP 200.",
    });
    expect(() =>
      publishArtifact(root, ray, id, checkout, {
        title: "Wrong",
        expectation: 3,
        kind: "file",
        value: "guide.md",
      }),
    ).toThrow("expectation");
    expect(() =>
      publishArtifact(root, ray, id, checkout, {
        title: "Other file",
        expectation: 1,
        kind: "file",
        value: "../chat.json",
      }),
    ).toThrow("inside");
    writeFileSync(path.join(checkout, "guide.md"), "next draft");
    expect(await openArtifact(root, ray, id, file.id).text()).toBe(
      "# Club guide\n",
    );

    const turn = {
      id: randomUUID(),
      at: new Date().toISOString(),
      text: "A previous message",
      answer: "The reply",
    };
    const turnDir = path.join(checkout, "..", "turns");
    writeFileSync(path.join(turnDir, turn.id + ".json"), JSON.stringify(turn));
    // The first read writes the context file from the stored turns.
    const seeded = await projectChatContext(root, ray, id);
    expect(seeded.turnRecords).toBe(1);
    expect(seeded.context).toContain("> A previous message");
    expect(seeded.context).toContain("**Reply:**\n> The reply");
    expect(seeded.raw.messages).toHaveLength(1);
    expect(seeded.raw.messages[0]?.content).toStartWith(seeded.context.trim());
    expect(seeded.raw.messages[0]?.content).toContain(
      "# New message from the owner\n\n",
    );
    expect(seeded.raw.messages[0]?.content).toEndWith("(your next message)");
    resetDeliveryChat(root, ray, id);
    const context = await projectChatContext(root, ray, id);
    expect(context.turnRecords).toBe(0);
    // Owner 7 Dec: workspace, project, repository, branch and checkout are system facts; the context file opens with
    // the working memory, and a chat without a card has no Brief.
    expect(context.context).toStartWith("# Working memory");
    expect(context.context).not.toContain("# Brief");
    expect(context.system).toContain(
      "Workspace: demo · Project: Club guide (ID " + id + ") · Chat: ",
    );
    expect(context.system).toContain(
      " · Branch: apetown-chat/" + id + " · Checkout: ",
    );
    expect(context.request.added).toEqual([]);
    expect(context.facts).toContain(deliveryContext(root, ray, id));
    // What changes between turns stands after the context file, so the cache keeps what is before it.
    expect(context.system).not.toContain("## Workspace board");
    expect(context.raw.messages[0]?.content).toContain(
      context.context.trim() +
        "\n\n# The project now (from the board)\n\n" +
        context.facts,
    );
    expect(context.raw.system).toBe(context.system);
    expect(
      context.raw.tools.find((tool) => tool.name === "task_check")?.parameters
        .required,
    ).toEqual(["task"]);
    expect(context.toolList.map((tool) => tool.name)).not.toContain(
      "task_info",
    );
    expect(context.toolList.map((tool) => tool.name)).not.toContain(
      "document_read",
    );
    expect(context.toolList.map((tool) => tool.name)).not.toContain(
      "project_checkout",
    );
    expect(context.facts).toContain("Link check");
    expect(context.toolList.map((tool) => tool.name)).not.toContain(
      "publish_artifact",
    );
    expect(context.facts).toContain("Requirement records (<task ID>.json)");
    expect(context.toolList.map((tool) => tool.name)).not.toContain(
      "plan_task",
    );
    expect(listArtifacts(root, ray, id)).toHaveLength(2);
    expect(readFileSync(path.join(checkout, "guide.md"), "utf8")).toBe(
      "next draft",
    );

    const update = await handleDeliveryProjects(
      new Request("http://localhost/api/rays/demo/projects/" + id + "/edit", {
        method: "POST",
        body: JSON.stringify({
          title: "A better club guide",
          expectations: "Orient new members",
          purpose: "Make their first visit easier.",
          previewSource: "file:" + file.id,
        }),
      }),
      root,
      [ray],
      true,
    );
    expect(update.status).toBe(200);
    expect(await update.json()).toMatchObject({
      id,
      title: "A better club guide",
      purpose: "Make their first visit easier.",
      previewSource: "file:" + file.id,
    });
    expect(listArtifacts(root, ray, id)).toHaveLength(2);
    expect((await projectChatContext(root, ray, id)).facts).toContain(
      "Orient new members",
    );

    const task = addBoardTask(root, ray, id, {
      id: randomUUID(),
      text: "Include the club opening time",
    });
    await prepareBoardTask(root, ray, id, task.id, async () => ({
      script: 'echo "FAIL: opening time is missing"; exit 1',
    }));
    const liveContext = await projectChatContext(root, ray, chat.id);
    expect(liveContext.facts).toContain(
      "Does not work " + task.id + " Include the club opening time",
    );
    expect(liveContext.toolList.map((tool) => tool.name)).toContain(
      "task_check",
    );
    const status = boardStatus(root, ray, id);
    expect(status).toStartWith(
      "Workspace: demo · Project: A better club guide (ID " + id + ")",
    );
    expect(status).toContain(
      "## Does not work (its test ran and failed)\n- " +
        task.id +
        ": Include the club opening time — opening time is missing",
    );
    expect(status).toContain("## Decisions waiting for the owner\nNone.");

    writeFileSync(
      path.join(deliveryProjectFolder(root, ray, id), "preview.json"),
      JSON.stringify({ port: 47758, microphone: true }),
    );
    expect(readDeliveryPreviews(path.join(root, ray))).toEqual([]);
    const listed = await handleDeliveryProjects(
      new Request("http://localhost/api/rays/demo/projects"),
      root,
      [ray],
      true,
    );
    expect((await listed.json()).projects[0]).toMatchObject({
      previewPort: 47758,
      previewMicrophone: true,
    });
    await handleDeliveryProjects(
      new Request("http://localhost/api/rays/demo/projects/" + id + "/edit", {
        method: "POST",
        body: JSON.stringify({ previewSource: "live" }),
      }),
      root,
      [ray],
      true,
    );
    expect((await projectChatContext(root, ray, id)).facts).toContain(
      "Status page: workspace repository .apetown/results/" +
        id +
        "/index.tsx (the project repository Result is a legacy fallback)\nApp service 127.0.0.1:47758: http://127.0.0.1:47758/",
    );

    writeChatMemory(root, ray, id, "The guide uses the main entrance.");
    const withMemory = await projectChatContext(root, ray, id);
    expect(withMemory.toolList.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        "checkpoint",
        "board_status",
        "run",
        "task_check",
      ]),
    );
    expect(withMemory.toolList.map((tool) => tool.name)).not.toContain(
      "list_dir",
    );
    expect(withMemory.system).toContain(
      "Workspace: demo · Project: A better club guide (ID " + id + ")",
    );
    expect(withMemory.context).toContain(
      "# Working memory\n\nThe guide uses the main entrance.",
    );
    expect(withMemory.raw.messages[0]?.content).toContain(
      "The guide uses the main entrance.",
    );
    expect(
      withMemory.raw.tools.find((tool) => tool.name === "run")?.parameters
        .properties?.timeout_seconds?.type,
    ).toBe("number");
    // The owner's edit is what the next request sends.
    saveChatContext(
      root,
      ray,
      id,
      withMemory.context.replace(
        "# Working memory\n\n",
        "# Working memory\n\nAlways answer in one paragraph.\n",
      ),
    );
    expect(
      (await projectChatContext(root, ray, id)).raw.messages[0]?.content,
    ).toContain("Always answer in one paragraph.");
    expect(() => saveChatContext(root, ray, id, 42)).toThrow("text");
    // checkpoint: the agent replaces its memory and compacts older turn records.
    const { summary } = checkpointChatContext(root, ray, id, {
      memory: "Entrance is on the east side.",
      keep_recent_turns: 0,
      turns_summary: "Nothing yet.",
    });
    expect(summary).toContain("working memory saved");
    expect(readChatMemory(root, ray, id)).toBe("Entrance is on the east side.");
    expect(readChatContext(root, ray, id)).toContain(
      "# Earlier\n\nNothing yet.",
    );
    resetDeliveryChat(root, ray, id);
    expect(readChatMemory(root, ray, id)).toBe("");

    const response = await handleDeliveryProjects(
      new Request("http://localhost/api/rays/demo/projects", {
        method: "POST",
        body: JSON.stringify({ ...brief, id: randomUUID() }),
      }),
      root,
      [ray],
      false,
    );
    expect(response.status).toBe(403);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("workspace and older project briefs edit only their own fields", () => {
  const raw =
    "# Workspace\n\n**Ultimate Vision:** Original\n**Ultimate Purpose:** Original purpose\n\n## 1. Project\n\n- **Result:** Original goal\n- **Purpose:** Original project purpose\n- **Plan:**\n  - [ ] A card\n";
  const workspace = applyEdit(raw, {
    op: "workspace-brief",
    title: "Renamed workspace",
    vision: "New vision",
    purpose: "New purpose",
  });
  const project = applyEdit(workspace, {
    op: "project-brief",
    id: "1",
    title: "Renamed project",
    expectations: "New objective",
    purpose: "New project purpose",
  });
  const parsed = parseRpm(project, "demo");
  expect(parsed).toMatchObject({
    name: "Renamed workspace",
    vision: "New vision",
    purpose: "New purpose",
  });
  expect(parsed.results[0]).toMatchObject({
    id: "1",
    title: "Renamed project",
    result: "New objective",
    purpose: "New project purpose",
    steps: [{ text: "A card" }],
  });
});

test("a project can name a live address as its outcome; files stay a second choice", async () => {
  const { projectPreviewUrl, selectProjectPreview } =
    await import("./delivery-projects.ts");
  const root = mkdtempSync(path.join(tmpdir(), "preview-url-"));
  const { mkdirSync } = await import("node:fs");
  mkdirSync(path.join(root, "alpha", ".board"), { recursive: true });
  writeFileSync(
    path.join(root, "alpha", ".board", "project-previews.json"),
    JSON.stringify({
      "5": "https://apetown.space",
      "6": "javascript:alert(1)",
    }),
  );
  expect(projectPreviewUrl(root, "alpha", "5")).toBe("https://apetown.space/");
  expect(projectPreviewUrl(root, "alpha", "6")).toBeUndefined();
  expect(projectPreviewUrl(root, "alpha", "7")).toBeUndefined();
  const project = { id: "5", title: "Site", expectations: [], createdAt: "" };
  const files = [{ name: "README.md", version: 1 }] as never;
  expect(
    selectProjectPreview(
      project,
      [],
      files,
      undefined,
      "https://apetown.space/",
    )?.key,
  ).toBe("live");
  expect(selectProjectPreview(project, [], files)?.key).toBe("repo:README.md");
  rmSync(root, { recursive: true, force: true });
});
