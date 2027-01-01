import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  addBoardTask,
  boardTask,
  saveBoardTask,
  taskColumn,
} from "./board-tasks.ts";
import {
  createDeliveryProject,
  projectRepository,
} from "./delivery-projects.ts";
import { projectChatTools } from "./harness/project-chat-agent.tsx";
import {
  enableDeliveryAgent,
  mergeChatProjects,
  openCardTopic,
  prepareProjectCheckout,
} from "./harness/project-chats.ts";
import { createNewProject } from "./new-project.ts";

test("a branch made before the steps goes to the first one when its own agent writes the test", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-branch-stage-")),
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
    const project = createDeliveryProject(root, ray, {
        id: randomUUID(),
        title: "Site",
        purpose: "Show the guide",
      }),
      repo = projectRepository(root, ray, project.id)!,
      agent = await enableDeliveryAgent(root, ray, project);
    const at = new Date().toISOString(),
      card = randomUUID();
    saveBoardTask(root, ray, {
      ...addBoardTask(root, ray, project.id, {
        id: card,
        text: "The site names the moon",
        name: "Moon page",
      }),
      plan: "Two guides exist.",
      proves: "Two guides exist.",
      script: "echo guides",
      verdict: { at, exit: 0, output: "guides" },
      runs: [{ at, exit: 0, output: "guides" }],
      worked: at,
    });
    const now = () => boardTask(root, ray, project.id, card);
    expect(taskColumn(now())).toBe("Works");
    const chat = await openCardTopic(root, ray, project, card, {}),
      checkout = await prepareProjectCheckout(root, ray, chat);
    const call = (
      turnId: string,
      name: string,
      args: Record<string, string>,
      who = chat,
    ) =>
      projectChatTools(root, ray, checkout, undefined, who, {
        turnId,
        compare: async () => undefined,
        repoFolder: null,
      })({ id: randomUUID(), name, args });
    const says = (text: string) => {
      const id = randomUUID(),
        turns = path.join(root, ray, ".board/harness/chats", chat.id, "turns");
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({ id, text, status: "done", at }),
      );
      return id;
    };
    const goal = "Open the page. It names the moon.";
    const target = "workspace:docs/moon.md";
    mkdirSync(path.join(root, ray, "docs"), { recursive: true });
    writeFileSync(path.join(root, ray, "docs/moon.md"), "# Moon");
    expect(
      (await call(randomUUID(), "requirement_edit", { card, target })).isError,
    ).toBe(true);
    const ownerEdit = projectChatTools(root, ray, checkout, undefined, chat, {
      ownerAccess: true,
      turnId: randomUUID(),
      compare: async () => undefined,
      repoFolder: null,
    });
    expect(
      (
        await ownerEdit({
          id: randomUUID(),
          name: "requirement_edit",
          args: { card, target },
        })
      ).isError,
    ).toBeFalsy();
    expect(now()).toMatchObject({ target, script: "echo guides" });
    const { projectChatPrompt } =
      await import("./harness/project-chat-prompt.ts");
    const { readConfig } = await import("./harness/provider.ts");
    const prompt = projectChatPrompt(
      ray,
      chat,
      checkout,
      readConfig(root, ray)!,
      root,
      true,
    );
    expect(prompt.facts).toContain("Responsible for: " + target);
    expect(prompt.system).toContain("maintains one document");
    expect(prompt.system).not.toContain("The branch's page is ");

    // Another chat cannot move the branch, and new words alone keep its check.
    const elsewhere = await call(
      randomUUID(),
      "requirement_edit",
      { card, test: goal },
      agent,
    );
    expect(elsewhere.isError).toBe(true);
    await call(randomUUID(), "requirement_edit", {
      card,
      text: "The site names the moon of today",
    });
    expect(now()).toMatchObject({
      script: "echo guides",
      plan: "Two guides exist.",
    });
    expect(now().branch).toBeUndefined();

    const first = says("Prepare the goal and the test with me"),
      edited = await call(first, "requirement_edit", { card, test: goal });
    expect([edited.isError, String(edited.content)]).toEqual([
      undefined,
      expect.stringContaining("now at its first step"),
    ] as never);
    const waiting = now();
    expect(waiting).toMatchObject({
      name: "Moon page",
      text: "The site names the moon of today",
      plan: goal,
      branch: { stage: "goal", chat: chat.id, asked: first },
    });
    for (const gone of [
      "script",
      "proves",
      "verdict",
      "runs",
      "worked",
    ] as const)
      expect(waiting[gone]).toBeUndefined();
    expect(taskColumn(waiting)).toBe("Not built yet");

    // Nothing is confirmed, checked or merged before the yes, also not at the end of a turn.
    writeFileSync(path.join(checkout, "moon.txt"), "Full\n");
    const inMain = () => existsSync(path.join(repo, "moon.txt"));
    for (const [name, args] of [
      ["branch_confirm", { step: "goal", words: "Prepare the goal" }],
      ["check_save", { card, script: "cat moon.txt", proves: goal }],
      ["merge", { message: "Early" }],
    ] as const)
      expect((await call(first, name, args)).isError).toBe(true);
    await mergeChatProjects(root, ray, chat.id, "End of the turn");
    expect(inMain()).toBe(false);

    const yes = await call(says("Yes, build it"), "branch_confirm", {
      step: "goal",
      words: "Yes, build it",
    });
    expect(yes.isError).toBeFalsy();
    await mergeChatProjects(root, ray, chat.id, "End of the turn");
    expect(inMain()).toBe(false);
    const last = says("Yes, merge it");
    const merged = await call(last, "branch_confirm", {
      step: "merge",
      words: "Yes, merge it",
    });
    expect([!!merged.isError, String(merged.content), inMain()]).toEqual([
      false,
      expect.stringContaining("Merged"),
      true,
    ] as never);

    // The person agreed to this test, so it stays the measure.
    expect(now().branch).toBeUndefined();
    expect(now().agreed).toBe(last);
    const later = await call(says("Go on"), "requirement_edit", {
      card,
      test: "A file exists.",
    });
    expect(later.isError).toBe(true);
    expect(now().plan).toBe(goal);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
