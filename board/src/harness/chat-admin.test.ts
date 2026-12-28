import { processBirth } from "../process-identity.ts";
import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createDeliveryProject,
  deliveryProjectFolder,
  projectPreviewFile,
} from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import {
  enableDeliveryAgent,
  ensureWorkspaceAgent,
  prepareProjectCheckout,
} from "./project-chats.ts";
import { projectChatTools } from "./project-chat-agent.tsx";

const connect = {
  testConnection: async () => ({ ok: true, model: "test", detail: "" }),
};
const temp = () =>
  realpathSync(mkdtempSync(path.join(tmpdir(), "apetown-chat-admin-")));

test("a workspace agent starts in a workspace folder without a repository of its own", async () => {
  const root = temp(),
    ws = path.join(root, "velenie");
  try {
    await createNewProject(
      root,
      { name: "velenie", mission: "Bots", provider: "codex" },
      connect,
    );
    rmSync(path.join(ws, ".git"), { recursive: true, force: true });
    writeFileSync(path.join(ws, "secrets.db"), "secret");
    const agent = await ensureWorkspaceAgent(root, "velenie");
    expect(agent.workspace).toBe(true);
    const git = (...a: string[]) =>
      spawnSync("git", a, { cwd: ws, encoding: "utf8" }).stdout.trim();
    expect(git("ls-files")).toBe("");
    expect(git("status", "--porcelain")).toBe("");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("chat_prune removes old messages by author, keeps named people and running turns, and restores", async () => {
  const root = temp();
  try {
    await createNewProject(
      root,
      { name: "velenie", mission: "Bots", provider: "codex" },
      connect,
    );
    const project = createDeliveryProject(root, "velenie", {
      id: randomUUID(),
      title: "Chat",
    });
    const chat = await enableDeliveryAgent(root, "velenie", project);
    const turns = path.join(
      root,
      "velenie",
      ".board",
      "harness",
      "chats",
      chat.id,
      "turns",
    );
    mkdirSync(turns, { recursive: true });
    const add = (by?: string, running = false) => {
      const id = randomUUID();
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({
          id,
          at: "2026-12-01T10:00:00.000Z",
          text: "msg " + (by ?? "none"),
          ...(running
            ? { pid: process.pid, birth: processBirth() }
            : { answer: "done" }),
          ...(by ? { by } : {}),
        }),
      );
      return id;
    };
    const oleg = add("Oleg"),
      ivan = add("Ivan"),
      ivan2 = add("Ivan"),
      none = add(),
      live = add(undefined, true);
    add("Sergey");
    const ws = await ensureWorkspaceAgent(root, "velenie");
    const checkout = await prepareProjectCheckout(root, "velenie", ws);
    const run = projectChatTools(root, "velenie", checkout, undefined, ws, {
      repoFolder: null,
      ownerAccess: true,
    });
    const call = async (args: Record<string, unknown>) =>
      run({
        name: "chat_prune",
        id: "1",
        args: { project: project.id, ...args },
      });
    const dry = JSON.parse(
      String((await call({ keep: "oleg, Sergey" })).content),
    );
    expect([
      dry.total,
      dry.remove,
      dry.running,
      dry.keptUnattributed,
      dry.applied,
    ]).toEqual([6, 2, 1, 1, false]);
    expect(readdirSync(turns).length).toBe(6);
    await call({ keep: "Oleg,Sergey", action: "delete" });
    const left = readdirSync(turns);
    expect(left).toContain(oleg + ".json");
    expect(left).toContain(none + ".json");
    expect(left).toContain(live + ".json");
    expect(left).not.toContain(ivan + ".json");
    expect(left).not.toContain(ivan2 + ".json");
    await call({
      keep: "Oleg,Sergey",
      action: "delete",
      include_unattributed: "true",
    });
    expect(readdirSync(turns)).toContain(live + ".json");
    expect(readdirSync(turns)).not.toContain(none + ".json");
    expect(
      JSON.parse(String((await call({ action: "restore" })).content)).restored,
    ).toBe(3);
    expect(readdirSync(turns).length).toBe(6);
    const other = projectChatTools(root, "velenie", checkout, undefined, ws, {
      repoFolder: null,
    });
    expect(
      (
        await other({
          name: "chat_prune",
          id: "2",
          args: { project: project.id },
        })
      ).isError,
    ).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a project's agent controls only its own declared services", async () => {
  const root = temp();
  try {
    await createNewProject(
      root,
      { name: "velenie", mission: "Bots", provider: "codex" },
      connect,
    );
    const a = createDeliveryProject(root, "velenie", {
      id: randomUUID(),
      title: "A",
    });
    const b = createDeliveryProject(root, "velenie", {
      id: randomUUID(),
      title: "B",
    });
    for (const [project, name] of [
      [a, "bot-a"],
      [b, "bot-b"],
    ] as const) {
      const file = projectPreviewFile(
        deliveryProjectFolder(root, "velenie", project.id),
        name,
      );
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({ name, command: "sleep 1", env: { PORT: "45999" } }),
      );
    }
    const agent = await enableDeliveryAgent(root, "velenie", a);
    const checkout = await prepareProjectCheckout(root, "velenie", agent);
    const run = projectChatTools(root, "velenie", checkout, undefined, agent, {
      repoFolder: null,
    });
    const foreign = await run({
      name: "service_control",
      id: "1",
      args: { name: "bot-b", action: "stop" },
    });
    expect([foreign.isError, String(foreign.content)]).toEqual([
      true,
      "This agent controls only its own project's services: bot-a.",
    ]);
    const own = await run({
      name: "service_control",
      id: "2",
      args: { name: "bot-a", action: "stop" },
    });
    expect([own.isError ?? false, String(own.content)]).toEqual([
      false,
      expect.stringContaining("bot-a"),
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
