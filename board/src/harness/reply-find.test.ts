import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "bun:test";
import { markRead, readMarks } from "../read-marks.ts";
import { linesOf } from "../reply-passage.ts";
import { findReplies, repliesText } from "./reply-find.ts";

test("replies are found by topic and by what the person has not seen, only in the named workspaces", () => {
  const root = mkdtempSync(path.join(tmpdir(), "reply-find-"));
  try {
    const save = (ray: string, chat: string, at: string, answer: string) => {
      const dir = path.join(root, ray, ".board/harness/chats", chat),
        id = randomUUID();
      mkdirSync(path.join(dir, "turns"), { recursive: true });
      writeFileSync(path.join(root, ray, "GOALS.md"), "# Goals");
      writeFileSync(
        path.join(dir, "chat.json"),
        JSON.stringify({ id: chat, workspace: true, title: ray }),
      );
      writeFileSync(
        path.join(dir, "turns", id + ".json"),
        JSON.stringify({ id, text: "?", at, endedAt: at, answer }),
      );
      return id;
    };
    const bakery = randomUUID(),
      marksDir = path.join(root, "marks");
    mkdirSync(path.join(marksDir, "read-marks"), { recursive: true });
    const file = path.join(marksDir, "read-marks", "ann.json");
    writeFileSync(
      file,
      JSON.stringify({ since: "2026-01-01T00:00:00.000Z", chats: {} }),
    );
    save(
      "bakery",
      bakery,
      "2026-02-01T10:00:00.000Z",
      "Hello.\n\nWe bake at 200 degrees.",
    );
    markRead(marksDir, root, "bakery", "ann", {
      chat: bakery,
      at: "2026-02-01T10:00:00.000Z",
    });
    const newer = save(
      "bakery",
      bakery,
      "2026-02-02T10:00:00.000Z",
      "We now bake at 220 degrees.",
    );
    save(
      "secret",
      randomUUID(),
      "2026-02-03T10:00:00.000Z",
      "They bake at 300 degrees.",
    );
    const before = readFileSync(file, "utf8"),
      marks = readMarks(marksDir, "ann"),
      about = findReplies(root, ["bakery"], marks, { pattern: /degrees/i });
    expect(about.map((item) => [item.passages[0]!.text, item.unread])).toEqual([
      ["We now bake at 220 degrees.", true],
      ["We bake at 200 degrees.", false],
    ]);
    const fresh = findReplies(root, ["bakery"], marks, { unread: true });
    expect(fresh.map((item) => item.href)).toEqual([
      "/board/p/bakery#turn-" + newer,
    ]);
    expect(repliesText(fresh, "not read yet")).toContain("UNREAD, 2026-02-02");
    expect(repliesText([], "about rye")).toContain("No saved reply about rye");
    const long = [
      "## Oven",
      "",
      "It is hot.",
      "",
      "- Flour is here",
      "- Lamp is broken",
      "  since Monday",
      "- Salt is here",
    ].join("\n");
    const listed = save("bakery", bakery, "2026-02-04T10:00:00.000Z", long);
    const find = (pattern: RegExp) =>
      findReplies(root, ["bakery"], marks, { pattern })[0]!.passages[0]!;
    expect(find(/lamp/i)).toEqual({
      text: "- Lamp is broken\n  since Monday",
      lines: [6, 7],
    });
    expect(linesOf(long, find(/oven/i).lines)).toBe("## Oven\n\nIt is hot.");
    expect(
      repliesText(
        findReplies(root, ["bakery"], marks, { pattern: /lamp/i }),
        "about lamp",
      ),
    ).toContain("Show: ![[/board/p/bakery#turn-" + listed + "#L6-L7]]");
    // Looking leaves everything unread.
    expect(readFileSync(file, "utf8")).toBe(before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
