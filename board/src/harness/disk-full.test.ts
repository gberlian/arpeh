// Owner 27 Dec: while the disk is full nothing is started or lost.
import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createProjectChat,
  disk,
  projectChatView,
  queueProjectChat,
  resumeHeldTurns,
  resumeInterruptedTurns,
} from "./project-chats.ts";

test("while the disk is full messages and cut-off replies wait, and start once there is room", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "arpeh-disk-")),
    before = { ...disk };
  try {
    const workspace = path.join(root, "museum");
    mkdirSync(path.join(workspace, ".board"), { recursive: true });
    writeFileSync(
      path.join(workspace, ".board", "harness.json"),
      JSON.stringify({
        provider: "claude",
        auth: "relay",
        model: "claude-sonnet-5-5",
      }),
    );
    writeFileSync(path.join(workspace, "GOALS.md"), "# Museum");
    for (const args of [
      ["init", "-q"],
      ["config", "user.name", "T"],
      ["config", "user.email", "t@localhost"],
      ["add", "."],
      ["commit", "-qm", "Start"],
    ])
      execFileSync("git", args, { cwd: workspace, stdio: "pipe" });
    const idle = await createProjectChat(root, "museum", { title: "Idle" }),
      cut = await createProjectChat(root, "museum", { title: "Cut" }),
      stopped = await createProjectChat(root, "museum", { title: "Stopped" });
    const put = (chat: string, turn: object) => {
      const id = crypto.randomUUID(),
        turns = path.join(workspace, ".board/harness/chats", chat, "turns");
      mkdirSync(turns, { recursive: true });
      writeFileSync(
        path.join(turns, id + ".json"),
        JSON.stringify({ id, at: new Date().toISOString(), ...turn }),
      );
      return id;
    };
    put(cut.id, { text: "Fix the sign", pid: Bun.spawnSync(["true"]).pid });
    const ended = put(stopped.id, { text: "Bake", error: "It stopped." });
    const started: string[] = [];
    const start = ((_r: string, _w: string, _c: string, input: any) => {
      started.push(String(input.text));
      return { id: input.id };
    }) as any;
    const view = async () =>
      (await projectChatView(root, "museum", idle.id)) as any;

    Object.assign(disk, { full: true, checked: Infinity });
    expect(
      queueProjectChat(root, "museum", idle.id, {
        id: crypto.randomUUID(),
        text: "Print the menu",
        queue: true,
        ownerAccess: true,
      }),
    ).toMatchObject({ queued: true });
    expect(() =>
      queueProjectChat(root, "museum", stopped.id, {
        id: crypto.randomUUID(),
        resumeTurnId: ended,
        ownerAccess: true,
      }),
    ).toThrow("disk is full");
    // A report the board sends by itself is refused and sent again later.
    expect(() =>
      queueProjectChat(root, "museum", idle.id, {
        id: crypto.randomUUID(),
        text: "The work ended",
        source: "event",
      }),
    ).toThrow("disk is full");
    expect(resumeHeldTurns(root, "museum", start)).toEqual([]);
    // Also right after the board itself restarted.
    expect(resumeInterruptedTurns(root, "museum", { queue: start })).toEqual(
      [],
    );
    expect(started).toEqual([]);
    const full = await view();
    expect(full.diskWait).toBe(true);
    expect(full.turns).toEqual([]);
    expect(full.waiting.map((m: any) => m.text)).toEqual(["Print the menu"]);

    disk.full = false;
    expect(resumeHeldTurns(root, "museum", start)).toEqual([idle.id]);
    expect(started).toEqual(["Print the menu"]);
    expect((await view()).diskWait).toBeUndefined();
    expect(resumeInterruptedTurns(root, "museum", { queue: start })).toEqual([
      cut.id,
    ]);
    expect(started.at(-1)).toEndWith("Fix the sign");
  } finally {
    Object.assign(disk, before);
    rmSync(root, { recursive: true, force: true });
  }
}, 30_000);
