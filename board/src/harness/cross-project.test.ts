import { changedCards } from "./requirement-changes.ts";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask, boardTask, boardTasks } from "../board-tasks.ts";
import { boardProjects, createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import {
  enableDeliveryAgent,
  ensureWorkspaceAgent,
  listProjectChats,
  prepareProjectCheckout,
} from "./project-chats.ts";
import { projectChatTools } from "./project-chat-agent.tsx";

// Owner 10 Dec: "whats about access to other projects within workspace? i still dont see such tools".
test("a project's agent reads another project's board, rejects handoffs and creates a project", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-cross-project-")),
  );
  try {
    const ray = "team";
    await createNewProject(
      root,
      { name: ray, mission: "Publish a guide and a site", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const guide = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Guide",
    });
    const site = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Site",
    });
    addBoardTask(root, ray, site.id, {
      id: randomUUID(),
      text: "The site shows the guide",
    });
    const agent = await enableDeliveryAgent(root, ray, guide);
    const checkout = await prepareProjectCheckout(root, ray, agent);
    const run = projectChatTools(root, ray, checkout, undefined, agent, {
      compare: async () => undefined,
      repoFolder: null,
    });
    // Reads the other project's board.
    const status = await run({
      name: "board_status",
      id: "1",
      args: { project: site.id },
    });
    expect(String(status.content)).toContain("Project: Site");
    expect(String(status.content)).toContain("The site shows the guide");
    const before = listProjectChats(root, ray);
    expect(
      (
        await run({
          name: "project_message",
          id: "2",
          args: { project: site.id, text: "Unexpected turn" },
        })
      ).isError,
    ).toBe(true);
    expect(listProjectChats(root, ray)).toEqual(before);
    // Creates a project with its own agent.
    const made = await run({
      name: "project_create",
      id: "4",
      args: { title: "Skills", purpose: "Keep the skills current" },
    });
    expect(made.isError).toBeFalsy();
    const skills = boardProjects(root, ray).find(
      (project) => project.title === "Skills",
    )!;
    expect(skills.purpose).toBe("Keep the skills current");
    expect(
      listProjectChats(root, ray).some((chat) => chat.projectId === skills.id),
    ).toBe(true);
    // Another project's cards stay that project's own.
    const edit = await run({
      name: "board_requirement_add",
      id: "5",
      args: { project: site.id, text: "Anything" },
    });
    expect([edit.isError, edit.content]).toEqual([
      true,
      "This agent works only on its own project.",
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("owner workspace access permits real edits only with the private turn grant", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "owner-grant-")));
  try {
    for (const name of ["first", "second"])
      await createNewProject(
        root,
        { name, mission: "Write a guide", provider: "codex" },
        {
          testConnection: async () => ({ ok: true, model: "test", detail: "" }),
        },
      );
    const project = createDeliveryProject(root, "second", {
      id: randomUUID(),
      title: "Guide",
    });
    const tools = (ownerAccess: boolean) =>
      projectChatTools(
        root,
        "first",
        path.join(root, "first"),
        undefined,
        undefined,
        { compare: async () => undefined, ownerAccess },
      );
    const list = {
      name: "workspace_directory",
      id: "1",
      args: { ownerAccess: true },
    };
    const edit = {
      name: "run",
      id: "2",
      args: {
        cwd: path.join(root, "second"),
        command: "echo verified > note.md && cat note.md",
        ownerAccess: true,
      },
    };
    expect((await tools(false)(list)).isError).toBe(true);
    expect((await tools(false)(edit)).isError).toBe(true);
    expect(await Bun.file(path.join(root, "second", "note.md")).exists()).toBe(
      false,
    );
    expect(String((await tools(true)(list)).content)).not.toContain(project.id);
    expect(String((await tools(true)(list)).content)).toContain(
      '"otherWorkspaces":["second"]',
    );
    expect(
      String(
        (await tools(true)({ ...list, args: { workspace: "second" } })).content,
      ),
    ).toContain(project.id);
    expect(String((await tools(true)(edit)).content)).toContain("verified");
    expect(await Bun.file(path.join(root, "second", "note.md")).text()).toBe(
      "verified\n",
    );
    expect(
      (await tools(true)({ ...edit, args: { ...edit.args, cwd: root } }))
        .isError,
    ).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Owner 20 Dec: "wtf why workspace agent cant create new projects or edit existing ones".
test("workspace agent creates a project and edits an existing one and its requirements", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-workspace-agent-")),
  );
  try {
    const ray = "team";
    await createNewProject(
      root,
      { name: ray, mission: "Publish a guide", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const site = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Site",
      purpose: "Show the guide",
    });
    const card = addBoardTask(root, ray, site.id, {
      id: randomUUID(),
      text: "The site shows the guide",
    });
    const agent = await ensureWorkspaceAgent(root, ray);
    const teammate = projectChatTools(
      root,
      ray,
      path.join(root, ray),
      undefined,
      agent,
      { compare: async () => undefined, repoFolder: null },
    );
    expect(
      (
        await teammate({
          id: "private",
          name: "workspace_rename",
          args: { name: "changed" },
        })
      ).isError,
    ).toBe(true);
    const run = projectChatTools(
      root,
      ray,
      path.join(root, ray),
      undefined,
      agent,
      { compare: async () => undefined, repoFolder: null, ownerAccess: true },
    );
    const made = await run({
      name: "project_create",
      id: "1",
      args: { title: "Charts", purpose: "Read birth charts" },
    });
    expect(made.isError).toBeFalsy();
    const charts = boardProjects(root, ray).find(
      (project) => project.title === "Charts",
    )!;
    expect(charts.purpose).toBe("Read birth charts");
    expect(
      listProjectChats(root, ray).some((chat) => chat.projectId === charts.id),
    ).toBe(true);
    expect(
      (
        await run({
          name: "project_edit",
          id: "2",
          args: {
            project: "site",
            title: "Website",
            purpose: "Show the guide online",
          },
        })
      ).isError,
    ).toBeFalsy();
    expect(
      boardProjects(root, ray).find((project) => project.id === site.id),
    ).toMatchObject({ title: "Website", purpose: "Show the guide online" });
    const added = String(
      (
        await run({
          name: "board_requirement_add",
          id: "3",
          args: { project: "Website", text: "The site loads", script: "true" },
        })
      ).content,
    );
    expect(added).toContain("PASS");
    // The links under a reply read these answers, so they are checked on the tools' own words.
    expect(changedCards("board_requirement_add", {}, added)).toMatchObject([
      { text: "The site loads", change: "added" },
    ]);
    const loads = boardTasks(root, ray, site.id).find(
      (task) => task.text === "The site loads",
    )!;
    expect(
      changedCards(
        "check_save",
        {},
        String(
          (
            await run({
              name: "check_save",
              id: "6",
              args: { project: "Website", card: loads.id, script: "echo ok" },
            })
          ).content,
        ),
      ),
    ).toEqual([{ id: loads.id, text: "The site loads", change: "check" }]);
    expect(
      boardTasks(root, ray, site.id).some(
        (task) => task.text === "The site loads",
      ),
    ).toBe(true);
    expect(
      changedCards(
        "requirement_edit",
        {},
        String(
          (
            await run({
              name: "requirement_edit",
              id: "4",
              args: {
                project: "Website",
                card: card.id,
                text: "The site shows the whole guide",
              },
            })
          ).content,
        ),
      ),
    ).toEqual([
      { id: card.id, text: "The site shows the whole guide", change: "edited" },
    ]);
    expect(boardTask(root, ray, site.id, card.id).text).toBe(
      "The site shows the whole guide",
    );
    expect(
      changedCards(
        "board_card",
        {},
        String(
          (
            await run({
              name: "board_card",
              id: "5",
              args: { project: "Website", card: card.id, action: "delete" },
            })
          ).content,
        ),
      ),
    ).toEqual([
      {
        id: card.id,
        text: "The site shows the whole guide",
        change: "deleted",
      },
    ]);
    expect(
      boardTasks(root, ray, site.id).some((task) => task.id === card.id),
    ).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Owner 21 Dec: a project agent said it could not send Infra messages and handed the owner a list to pass on.
test("in a turn the owner started a project's agent sends another project a request labelled with its own name, once", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-cross-project-")),
  );
  try {
    const ray = "team";
    await createNewProject(
      root,
      { name: ray, mission: "Publish a guide and a site", provider: "codex" },
      { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
    );
    const guide = createDeliveryProject(root, ray, {
      id: randomUUID(),
      title: "Guide",
    });
    createDeliveryProject(root, ray, { id: randomUUID(), title: "Site" });
    const agent = await enableDeliveryAgent(root, ray, guide);
    const checkout = await prepareProjectCheckout(root, ray, agent);
    const sent: any[] = [];
    const start = ((_r: string, _w: string, chat: string, input: any) => {
      sent.push({ chat, ...input });
      return { id: String(input.id) };
    }) as any;
    const owner = projectChatTools(root, ray, checkout, undefined, agent, {
      compare: async () => undefined,
      repoFolder: null,
      ownerAccess: true,
      start,
    });
    const result = await owner({
      name: "project_message",
      id: "1",
      args: {
        project: "Site",
        text: "[Workspace agent] [Workspace agent] Deploy the guide page",
      },
    });
    expect(result.isError).toBeFalsy();
    expect(String(result.content)).toContain("Sent to Site");
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe("[Guide project's agent] Deploy the guide page");
    expect(sent[0].ownerAccess).toBe(true);
    // Never to itself, and never from a turn the owner did not start.
    expect(
      (
        await owner({
          name: "project_message",
          id: "2",
          args: { project: "Guide", text: "x" },
        })
      ).isError,
    ).toBe(true);
    const teammate = projectChatTools(root, ray, checkout, undefined, agent, {
      compare: async () => undefined,
      repoFolder: null,
      start,
    });
    expect(
      (
        await teammate({
          name: "project_message",
          id: "3",
          args: { project: "Site", text: "x" },
        })
      ).isError,
    ).toBe(true);
    expect(sent).toHaveLength(1);
    console.log("Site received:", sent[0].text);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a project's agent corrects the words of its own requirement and of no other project's", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-own-card-")),
  );
  try {
    const ray = "team";
    await createNewProject(
      root,
      { name: ray, mission: "Publish a guide", provider: "codex" },
      {
        testConnection: async () => ({ ok: true, model: "test", detail: "" }),
      },
    );
    const [site, shop] = ["Site", "Shop"].map((title) =>
      createDeliveryProject(root, ray, {
        id: randomUUID(),
        title,
        purpose: "Show the guide",
      }),
    );
    const add = (project: string, text: string) =>
        addBoardTask(root, ray, project, { id: randomUUID(), text }),
      own = add(site!.id, "The site opens in ten seconds"),
      foreign = add(shop!.id, "The shop opens");
    const chat = await enableDeliveryAgent(root, ray, site!),
      run = projectChatTools(root, ray, path.join(root, ray), undefined, chat, {
        compare: async () => undefined,
        repoFolder: null,
      }),
      edit = (args: Record<string, string>) =>
        run({ id: randomUUID(), name: "requirement_edit", args });
    const done = await edit({
      card: own.id,
      text: "The site opens in two seconds",
    });
    expect(done.isError).toBeFalsy();
    expect(boardTask(root, ray, site!.id, own.id).text).toBe(
      "The site opens in two seconds",
    );
    expect(
      changedCards("requirement_edit", {}, String(done.content)),
    ).toMatchObject([{ id: own.id, change: "edited" }]);
    for (const project of [shop!.id, "Shop"])
      expect(
        (await edit({ project, card: foreign.id, text: "The shop is closed" }))
          .isError,
      ).toBe(true);
    const act = (action: string, card = own.id, project = site!.id) =>
      run({
        id: randomUUID(),
        name: "board_card",
        args: { action, card, project },
      });
    const before = boardTask(root, ray, site!.id, own.id);
    expect((await act("archive", foreign.id, shop!.id)).isError).toBe(true);
    expect((await act("unknown")).isError).toBe(true);
    expect((await act("archive")).content).toContain("Archived card " + own.id);
    expect(boardTasks(root, ray, site!.id)).toEqual([]);
    expect((await act("archive")).isError).toBe(true);
    expect((await act("restore")).content).toContain("Restored card " + own.id);
    expect(boardTask(root, ray, site!.id, own.id)).toEqual(before);
    expect(boardTask(root, ray, shop!.id, foreign.id).text).toBe(
      "The shop opens",
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
