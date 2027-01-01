// 1 Jan 2027: 58 replies ran at once on a Mac with 8 GB and the board stopped answering.
import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createProjectChat,
  projectChatView,
  queueProjectChat,
  resumeHeldEverywhere,
} from "./project-chats.ts";
import {
  admitReply,
  forgetReply,
  noteReply,
  REPLIES_AT_ONCE,
  repliesRunning,
} from "./reply-limit.ts";
import { endHold, holdTurns } from "./restart-hold.ts";

async function chatIn(root: string, ray: string) {
  const dir = path.join(root, ray);
  mkdirSync(path.join(dir, ".board", "harness"), { recursive: true });
  writeFileSync(
    path.join(dir, ".board", "harness.json"),
    JSON.stringify({
      provider: "claude",
      auth: "relay",
      model: "claude-sonnet-5-5",
    }),
  );
  writeFileSync(path.join(dir, "GOALS.md"), "# " + ray);
  for (const args of [
    ["init", "-q"],
    ["config", "user.name", "T"],
    ["config", "user.email", "t@localhost"],
    ["add", "."],
    ["commit", "-qm", "start"],
  ])
    execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  return (await createProjectChat(root, ray, { title: ray })).id;
}

test("on a full board agents' requests wait, oldest first in any workspace, and a person's message starts", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-full-"));
  try {
    const chats = {
      alpha: await chatIn(root, "alpha"),
      mill: await chatIn(root, "mill"),
      zoo: await chatIn(root, "zoo"),
    };
    type Ray = keyof typeof chats;
    const send = (ray: Ray, text: string) =>
      queueProjectChat(root, ray, chats[ray], {
        id: crypto.randomUUID(),
        text,
        queue: true,
        ownerAccess: true,
      });
    const waits = async (ray: Ray) =>
      ((await projectChatView(root, ray, chats[ray])) as any).boardWait;
    const started: string[] = [];
    const resume = () =>
      resumeHeldEverywhere(
        (Object.keys(chats) as Ray[]).map((ray) => [root, ray] as const),
        ((_root: string, ray: string, _id: string, input: any) => {
          started.push(ray + ": " + input.text);
          noteReply(root, input.id, process.pid);
          return { id: input.id };
        }) as any,
      ).length;

    for (let i = 0; i < REPLIES_AT_ONCE; i++)
      noteReply(root, "busy-" + i, process.pid);
    const ended = spawnSync(process.execPath, ["--version"]).pid;
    noteReply(root, "ended", ended);
    expect(repliesRunning(root)).toBe(REPLIES_AT_ONCE);

    expect(send("zoo", "[Workspace agent] Feed")).toMatchObject({
      queued: true,
    });
    await Bun.sleep(5);
    expect(send("alpha", "[Workspace agent] Count")).toMatchObject({
      queued: true,
    });
    expect([await waits("zoo"), await waits("alpha")]).toEqual([true, true]);
    expect(resume()).toBe(0);

    // One place becomes free: the request that waited longest gets it.
    forgetReply(root, "busy-0");
    expect(resume()).toBe(1);
    expect(started).toEqual(["zoo: [Workspace agent] Feed"]);
    expect(await waits("alpha")).toBe(true);

    // A person's message, kept only by a pending restart, starts although the board is still full.
    holdTurns(root, 60_000);
    expect(send("mill", "Grind the flour")).toMatchObject({ queued: true });
    endHold(root);
    expect(resume()).toBe(1);
    expect(started.at(-1)).toBe("mill: Grind the flour");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);

test("a simultaneous handoff cannot steal the final place; a failed launch releases it", () => {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-admit-"));
  try {
    const first = { text: "[Workspace agent] Sort" };
    for (let n = 1; n < REPLIES_AT_ONCE; n++)
      noteReply(root, "busy-" + n, process.pid);
    expect(() =>
      admitReply(root, first, () => {
        expect(
          admitReply(root, first, () => {
            throw Error("over capacity");
          }),
        ).toBe(false);
        expect(admitReply(root, { ...first, urgent: true }, () => {})).toBe(
          true,
        );
        throw Error("launch failed");
      }),
    ).toThrow("launch failed");
    expect(admitReply(root, first, () => {})).toBe(true);
    expect(repliesRunning(root)).toBe(REPLIES_AT_ONCE - 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
