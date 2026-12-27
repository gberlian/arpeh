import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { turnNotice } from "./harness/project-chats.ts";
import { BOARD_SW, boardManifest } from "./turn-notify-client.ts";

test("a finished turn gives its reply's first line; a running one gives its request", () => {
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
  expect(
    turnNotice(dir, { id: "t2", at: "2026-12-07T10:02:00.000Z", text: "go" }),
  ).toEqual({
    working: { turn: "t2", at: "2026-12-07T10:02:00.000Z", line: "go" },
  });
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
