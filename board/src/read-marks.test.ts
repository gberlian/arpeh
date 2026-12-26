import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { markRead, readMarks, unseen } from "./read-marks.ts";

test("new messages are counted for each person on their own", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "read-marks-")),
    root = path.join(dir, "workspaces"),
    chat = "chat-1",
    folder = path.join(root, "team", ".board", "harness", "chats", chat),
    ended = ["2025-12-31", "2026-01-02", "2026-01-03"].map(
      (day) => day + "T10:00:00.000Z",
    );
  const count = (person: string) => unseen(readMarks(dir, person), chat, ended);
  const read = (person: string, at: string, id = chat) =>
    markRead(dir, root, "team", person, { chat: id, at }).status;
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "chat.json"), "{}");
    mkdirSync(path.join(dir, "read-marks"));
    for (const person of ["owner", "ann"])
      writeFileSync(
        path.join(dir, "read-marks", person + ".json"),
        JSON.stringify({ since: "2026-01-01T00:00:00.000Z", chats: {} }),
      );
    expect([count("owner"), count("ann")]).toEqual([2, 2]);
    expect(read("owner", ended[1]!)).toBe(200);
    expect([count("owner"), count("ann")]).toEqual([1, 2]);
    // An older page never brings messages back.
    expect(read("owner", ended[0]!)).toBe(200);
    expect(count("owner")).toBe(1);
    // A wrong clock cannot hide replies that are still to come.
    expect(read("owner", "2999-01-01T00:00:00.000Z")).toBe(200);
    expect(
      unseen(readMarks(dir, "owner"), chat, [
        new Date(Date.now() + 60_000).toISOString(),
      ]),
    ).toBe(1);
    // Someone who opens the tree for the first time starts with nothing new.
    expect(count("bob")).toBe(0);
    expect(read("owner", ended[2]!, "no-such-chat")).toBe(404);
    expect(read("owner", "yesterday")).toBe(404);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
