import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addBoardTask } from "../board-tasks.ts";
import { boardProjects, createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import { enableDeliveryAgent, listProjectChats, prepareProjectCheckout } from "./project-chats.ts";
import { projectChatTools } from "./project-chat-agent.tsx";

// Owner 10 Dec: "whats about access to other projects within workspace? i still dont see such tools".
test("a project's agent reads another project's board, messages its agent and creates a project", async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-cross-project-")));
  try {
    const ray = "team";
    await createNewProject(root, { name: ray, mission: "Publish a guide and a site", provider: "codex" }, {
      testConnection: async () => ({ ok: true, model: "test", detail: "" }),
    });
    const guide = createDeliveryProject(root, ray, { id: randomUUID(), title: "Guide" });
    const site = createDeliveryProject(root, ray, { id: randomUUID(), title: "Site" });
    addBoardTask(root, ray, site.id, { id: randomUUID(), text: "The site shows the guide" });
    const agent = await enableDeliveryAgent(root, ray, guide);
    const checkout = await prepareProjectCheckout(root, ray, agent);
    const sent: { chat: string; text: string }[] = [];
    const run = projectChatTools(root, ray, checkout, undefined, agent, {
      send: (_root, _ray, chat, text) => { sent.push({ chat, text }); return "started"; }, repoFolder: null,
    });
    // Reads the other project's board.
    const status = await run({ name: "board_status", id: "1", args: { project: site.id } });
    expect(String(status.content)).toContain("Project: Site");
    expect(String(status.content)).toContain("The site shows the guide");
    // Messages the other project's agent: the message lands in that project's chat and names the sender.
    const message = await run({ name: "project_message", id: "2", args: { project: site.id, text: "Please link the guide from the home page." } });
    expect(message.isError).toBeFalsy();
    const siteChat = listProjectChats(root, ray).find(chat => chat.projectId === site.id)!;
    expect(sent.map(item => item.chat)).toEqual([siteChat.id]);
    expect(sent[0]!.text).toContain("Message from the agent of project Guide");
    expect(sent[0]!.text).toContain("Please link the guide from the home page.");
    expect((await run({ name: "project_message", id: "3", args: { project: guide.id, text: "to myself" } })).isError).toBe(true);
    // Creates a project with its own agent.
    const made = await run({ name: "project_create", id: "4", args: { title: "Skills", purpose: "Keep the skills current" } });
    expect(made.isError).toBeFalsy();
    const skills = boardProjects(root, ray).find(project => project.title === "Skills")!;
    expect(skills.purpose).toBe("Keep the skills current");
    expect(listProjectChats(root, ray).some(chat => chat.projectId === skills.id)).toBe(true);
    // Another project's cards stay that project's own.
    const edit = await run({ name: "board_requirement_add", id: "5", args: { project: site.id, text: "Anything" } });
    expect([edit.isError, edit.content]).toEqual([true, "This agent works only on its own project."]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
