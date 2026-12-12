import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDeliveryProject } from "./delivery-projects.ts";
import { SCOPED_API, ScopedProject } from "./scoped-project.tsx";

test("teammates of one project share one conversation", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "shared-chat-")), state = path.join(root, "state"), ray = "team";
  try {
    mkdirSync(path.join(root, ray, ".board"), { recursive: true });
    writeFileSync(path.join(root, ray, ".board", "harness.json"), JSON.stringify({ provider:"codex", auth:"chatgpt-plan", model:"gpt-6.2-sol", workflow:"delivery" }));
    const project = createDeliveryProject(root, ray, { id: randomUUID(), title: "Staging" });
    // The reply stays in progress until the test lets it end; no provider is contacted.
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const chat = new ScopedProject(root, state, undefined, (() => async () => { await gate; throw Error("no provider in this test"); }) as never);
    const person = (name: string) => ({ id: randomUUID().replaceAll("-", ""), name, username: name.toLowerCase(), workspace: ray, projectId: project.id, mustChange: false });
    const ann = person("Ann"), bob = person("Bob"), url = "https://team.test" + SCOPED_API;
    mkdirSync(path.join(state, "scoped-project-chat"), { recursive: true });
    writeFileSync(path.join(state, "scoped-project-chat", `${project.id}-${ann.id}.json`), JSON.stringify([{ id:"old", at:"2026-12-01T00:00:00.000Z", text:"Earlier question", reply:"Earlier answer" }]));
    const call = (member: ReturnType<typeof person>, text?: string) => chat.handle({ member, url: new URL(url), method: text === undefined ? "GET" : "POST", sameOrigin: true, active: () => true,
      request: async () => new Request(url, { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ text }) }) });
    const read = async (member: ReturnType<typeof person>) => await (await call(member)).json() as { busy:boolean; turns:{ text:string; by?:string }[] };
    const idle = async () => { for (let i = 0; i < 2000 && (await read(ann)).busy; i++) await Bun.sleep(10); };
    expect((await read(bob)).turns.map(turn => turn.text)).toEqual(["Earlier question"]);
    expect((await call(ann, "Is staging up?")).status).toBe(202);
    for (const member of [ann, bob]) {
      const seen = await read(member);
      expect(seen.busy).toBe(true);
      expect(seen.turns.at(-1)).toMatchObject({ text:"Is staging up?", by:"Ann" });
    }
    expect((await call(bob, "Me too")).status).toBe(409);
    release();
    await idle();
    expect((await read(bob)).busy).toBe(false);
    expect((await call(bob, "Which release is live?")).status).toBe(202);
    await idle();
    expect((await read(ann)).turns.map(turn => (turn.by ?? "") + "|" + turn.text)).toEqual(["|Earlier question", "Ann|Is staging up?", "Bob|Which release is live?"]);
    console.log("shared conversation: both teammates see every message with its sender, a second message waits for the reply in progress");
  } finally { rmSync(root, { recursive: true, force: true }); }
}, 35000);
