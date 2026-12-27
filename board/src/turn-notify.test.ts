import { expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { turnNotice } from "./harness/project-chats.ts";
import { BOARD_SW, boardManifest } from "./turn-notify-client.ts";

test("a finished turn gives its reply's first line; a running one gives what its agent wrote last", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "notify-"));
  const done = {
    id: "t1",
    at: "2026-12-07T10:00:00.000Z",
    endedAt: "2026-12-07T10:01:00.000Z",
    text: "hi",
    answer: "\n## **Done**: the bell works\nmore",
  };
  expect(turnNotice(dir, done)).toEqual({
    ended: {
      turn: "t1",
      at: "2026-12-07T10:01:00.000Z",
      line: "Done: the bell works",
    },
  });
  // Owner 27 Dec: never the message that started it.
  const at = "2026-12-07T10:02:00.000Z",
    running = { id: "t2", at, text: "go" },
    line = () => turnNotice(dir, running).working?.line,
    add = (...events: object[]) =>
      appendFileSync(
        path.join(dir, "turns", "t2.jsonl"),
        events.map((event) => JSON.stringify(event) + "\n").join(""),
      );
  mkdirSync(path.join(dir, "turns"));
  expect(turnNotice(dir, running)).toEqual({
    working: { turn: "t2", at, line: "" },
  });
  add({
    kind: "start",
    id: "s1",
    name: "run",
    title: "Run the clock tests",
    at,
  });
  expect(line()).toBe("Run the clock tests");
  add({ kind: "say", text: "The clock **runs**.\n\nMore", at });
  expect(line()).toBe("The clock runs.");
  add(
    { kind: "end", id: "s1", output: "", failed: false },
    { kind: "start", id: "s2", name: "run", title: "Read the log", at },
  );
  expect(line()).toBe("The clock runs.");
  add({ kind: "say", text: "The log is clean.", at });
  expect(line()).toBe("The log is clean.");
  expect(turnNotice(dir, undefined)).toEqual({});
});

test("the checks after a turn give how many failed", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "notify-"));
  writeFileSync(
    path.join(dir, "turn-checks.json"),
    JSON.stringify({
      checked: "t1",
      at: "x",
      results: [
        { name: "a", pass: false, line: "" },
        { name: "b", pass: false, line: "" },
        { name: "c", pass: true, line: "" },
      ],
    }),
  );
  expect(turnNotice(dir, undefined).checks).toEqual({ turn: "t1", failed: 2 });
  writeFileSync(
    path.join(dir, "turn-checks.json"),
    JSON.stringify({ checked: "t1" }),
  );
  expect(turnNotice(dir, undefined).checks).toBeUndefined();
});

test("the service worker script parses; the manifest starts at the workspace", () => {
  expect(() => new Function(BOARD_SW)).not.toThrow();
  expect(JSON.parse(boardManifest("coordinator")).start_url).toBe(
    "/board/p/coordinator",
  );
  expect(JSON.parse(boardManifest("../x")).start_url).toBe("/board/projects");
});
