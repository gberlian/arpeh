// Owner 25 Dec: names of teammates stood on messages they never wrote.
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DecisionService, wakeAskingChat } from "../decisions.ts";
import { askDecision } from "./board-tools.ts";
import { messageSender } from "./message-sender.ts";
import { createProjectChat, projectChatView, resumeHeldTurns, runProjectChatTurn } from "./project-chats.ts";
import { endHold, holdTurns } from "./restart-hold.ts";
import { QuotaOut } from "./turn-routing.ts";

function workspace() {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-sender-")), dir = path.join(root, "museum");
  mkdirSync(path.join(dir, ".board", "harness"), { recursive: true });
  writeFileSync(path.join(dir, ".board", "harness.json"), JSON.stringify({ provider: "claude", auth: "relay", model: "claude-sonnet-5-5" }));
  writeFileSync(path.join(dir, "GOALS.md"), "# Museum\n");
  for (const args of [["init", "-q"], ["config", "user.name", "T"], ["config", "user.email", "t@localhost"], ["add", "."], ["commit", "-qm", "start"]])
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  return { root, dir };
}

test("each kind of message names its real sender", () => {
  expect(messageSender({ text: "how its going?" })).toBeUndefined();
  expect(messageSender({ by: "Oleg", text: "[Workspace agent] quoted" })).toBe("Oleg");
  expect(messageSender({ text: "[from arpeh workspace agent] From the owner" })).toBe("arpeh · workspace agent");
  expect(messageSender({ text: "[from infra workspace, infra project's agent] URGENT" })).toBe("infra · infra project's agent");
  expect(messageSender({ text: "[infra project's agent] done" })).toBe("infra project's agent");
  expect(messageSender({ text: "[Workspace agent] Fix it" })).toBe("Workspace agent");
  expect(messageSender({ text: "see [infra project's agent] below" })).toBeUndefined();
  expect(messageSender({ text: "The owner answered your decision 'Plan': Go" })).toBe("Decision answer · sender not recorded");
  expect(messageSender({ byOwner: true, text: "The owner answered your decision 'Plan': Go" })).toBeUndefined();
  expect(messageSender({ source: "event", text: "Restarted" })).toBe("Board");
});

test("a decision answer carries whoever answered it, and the owner's change does not keep the teammate's name", async () => {
  const { root, dir } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" }), service = new DecisionService(root);
    const options = JSON.stringify([{ key: "go", label: "Go" }, { key: "wait", label: "Wait" }]);
    const id = /\b(d-\S+?)[ )]/.exec(askDecision(dir, { title: "Publish?", question: "?", options }, undefined, chat.id))![1]!;
    const sent: any[] = [], start = ((_r: string, _w: string, _c: string, input: any) => { sent.push(input); return { id: input.id }; }) as any;
    const first = service.record("museum", id, "go", "", false, false, { by: "Oleg", author: "oleg" });
    await wakeAskingChat(root, "museum", id, first.answer, start);
    const second = service.record("museum", id, "wait", "", true, false, { owner: true });
    await wakeAskingChat(root, "museum", id, second.answer, start, second.previous);
    expect(sent[0]).toMatchObject({ by: "Oleg", author: "oleg", text: "Oleg answered your decision 'Publish?': Go" });
    expect(sent[1].by).toBeUndefined(); expect(sent[1].text).toStartWith("The owner changed the answer"); expect(sent[1].byOwner).toBe(true);
    expect(messageSender(sent[1])).toBeUndefined();
    const saved = service.list().find(x => x.id === id)!.answer!;
    expect(saved.by).toBeUndefined(); expect(saved.earlier![0]).toMatchObject({ key: "go", by: "Oleg" });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

for (const why of ["restart", "quota"] as const) test("the owner's words never return under the name of a teammate who pressed Continue: " + why, async () => {
  const { root, dir } = workspace();
  try {
    const chat = await createProjectChat(root, "museum", { title: "Release" }), turns = path.join(dir, ".board", "harness", "chats", chat.id, "turns");
    const asked = crypto.randomUUID(), next = crypto.randomUUID(), save = (t: any) => writeFileSync(path.join(turns, t.id + ".json"), JSON.stringify(t));
    save({ id: asked, at: "2026-12-24T10:00:00.000Z", endedAt: "2026-12-24T10:01:00.000Z", text: "Owner secret plan", error: "Stopped", ownerAccess: true });
    save({ id: next, at: new Date().toISOString(), text: "Continue", by: "Oleg", author: "oleg", continuedFrom: asked, originTurn: asked, pid: process.pid, model: "claude-sonnet-5-5" });
    let told = "";
    if (why === "restart") holdTurns(root, 60_000);
    await runProjectChatTurn(root, "museum", chat.id, next, async ({ record, message }) => {
      told = message;
      record({ kind: "start", id: "s1", name: "run", title: "Build", input: {} }); record({ kind: "end", id: "s1", output: "built", failed: false });
      throw new QuotaOut({ until: Date.now() + 3_600_000, guessed: false });
    });
    const view: any = await projectChatView(root, "museum", chat.id);
    expect(view.waiting).toHaveLength(1);
    expect(view.waiting[0]).toMatchObject({ by: "Oleg", sender: "Oleg", text: "Continue" });
    expect(view.turns.find((t: any) => t.id === asked)).toMatchObject({ text: "Owner secret plan" });
    expect(view.turns.find((t: any) => t.id === asked).sender).toBeUndefined();
    if (why === "quota") expect(told).toContain("Owner secret plan");
    else {
      endHold(root);
      const started: any[] = [];
      resumeHeldTurns(root, "museum", ((_r: string, _w: string, _c: string, input: any) => { started.push(input); return { id: input.id }; }) as any);
      expect(started).toMatchObject([{ id: next, text: "Continue", by: "Oleg", continues: { from: asked, origin: asked } }]);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
