import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDeliveryProject } from "../delivery-projects.ts";
import { createNewProject } from "../new-project.ts";
import {
  enableDeliveryAgent,
  getProjectChat,
  prepareProjectCheckout,
} from "./project-chats.ts";
import { projectChatTools } from "./project-chat-agent.tsx";

// Owner 22 Dec: a request can carry its own model; the next one without it uses the chat's own.
test("a request sent with a model runs on it and the next one runs on the chat's own model", async () => {
  const root = realpathSync(
    mkdtempSync(path.join(tmpdir(), "apetown-msg-model-")),
  );
  try {
    await createNewProject(
      root,
      { name: "team", mission: "Guide", provider: "codex" },
      { testConnection: async () => ({ ok: true, model: "test", detail: "" }) },
    );
    const list = {
      at: Date.now(),
      models: [
        {
          id: "gpt-6.3-astra",
          name: "GPT-6.3-Astra",
          efforts: ["low", "high"],
        },
      ],
    };
    writeFileSync(
      path.join(root, "team", ".board", "model-catalog.json"),
      JSON.stringify({ codex: list, "chatgpt-plan": list }),
    );
    const a = createDeliveryProject(root, "team", {
        id: randomUUID(),
        title: "A",
      }),
      b = createDeliveryProject(root, "team", { id: randomUUID(), title: "B" });
    const agent = await enableDeliveryAgent(root, "team", a),
      target = await enableDeliveryAgent(root, "team", b);
    const seen: any[] = [];
    const run = projectChatTools(
      root,
      "team",
      await prepareProjectCheckout(root, "team", agent),
      undefined,
      agent,
      {
        ownerAccess: true,
        start: ((_r: string, _y: string, _i: string, input: any) => {
          seen.push(input);
          return { id: input.id };
        }) as any,
      },
    );
    const own = getProjectChat(root, "team", target.id).model;
    const bad = await run({
      name: "project_message",
      id: "1",
      args: { project: b.id, text: "x", model: "claude-nope" },
    });
    expect(bad.isError).toBe(true);
    expect(String(bad.content)).toContain("can use");
    expect(seen.length).toBe(0);
    const ok = await run({
      name: "project_message",
      id: "2",
      args: {
        project: b.id,
        text: "x",
        model: "gpt-6.3-astra",
        effort: "high",
      },
    });
    expect(String(ok.content)).toContain(
      "Requested gpt-6.3-astra with high thinking for this request only",
    );
    expect(seen[0].model).toBe("gpt-6.3-astra");
    expect(seen[0].effort).toBe("high");
    const plain = await run({
      name: "project_message",
      id: "3",
      args: { project: b.id, text: "y" },
    });
    expect(String(plain.content)).toContain("chat's own model");
    expect(seen[1].model).toBeUndefined();
    // A call written before 2 Jan names the effort thinking.
    await run({
      name: "project_message",
      id: "4",
      args: {
        project: b.id,
        text: "z",
        model: "gpt-6.3-astra",
        thinking: "low",
      },
    });
    expect(seen[2].effort).toBe("low");
    expect(getProjectChat(root, "team", target.id).model === own).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
