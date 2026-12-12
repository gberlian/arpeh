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
test("a project's agent reads another project's board, rejects handoffs and creates a project", async () => {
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
    const run = projectChatTools(root, ray, checkout, undefined, agent, { repoFolder:null });
    // Reads the other project's board.
    const status = await run({ name: "board_status", id: "1", args: { project: site.id } });
    expect(String(status.content)).toContain("Project: Site");
    expect(String(status.content)).toContain("The site shows the guide");
    const before = listProjectChats(root, ray);
    expect((await run({ name:"project_message", id:"2", args:{ project:site.id, text:"Unexpected turn" } })).isError).toBe(true);
    expect(listProjectChats(root, ray)).toEqual(before);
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

test('owner workspace access permits real edits only with the private turn grant', async () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'owner-grant-')));
  try {
    for (const name of ['first','second']) await createNewProject(root, {name, mission:'Write a guide', provider:'codex'}, {
      testConnection: async () => ({ok:true,model:'test',detail:''}),
    });
    const project = createDeliveryProject(root,'second',{id:randomUUID(),title:'Guide'});
    const tools = (ownerAccess:boolean) => projectChatTools(root,'first',path.join(root,'first'),undefined,undefined,{ownerAccess});
    const list = {name:'workspace_directory',id:'1',args:{ownerAccess:true}};
    const edit = {name:'run',id:'2',args:{cwd:path.join(root,'second'),command:'echo verified > note.md && cat note.md',ownerAccess:true}};
    expect((await tools(false)(list)).isError).toBe(true);
    expect((await tools(false)(edit)).isError).toBe(true);
    expect(await Bun.file(path.join(root,'second','note.md')).exists()).toBe(false);
    expect(String((await tools(true)(list)).content)).toContain(project.id);
    expect(String((await tools(true)(edit)).content)).toContain('verified');
    expect(await Bun.file(path.join(root,'second','note.md')).text()).toBe('verified\n');
    expect((await tools(true)({...edit,args:{...edit.args,cwd:root}})).isError).toBe(true);
  } finally {rmSync(root,{recursive:true,force:true});}
});
