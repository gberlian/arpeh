import { expect, test } from "bun:test";
import {
  chatEvents,
  turnMergeCommit,
  type ChatEvent,
} from "./project-chats.ts";

const long = "x".repeat(50_000);
const events: ChatEvent[] = [
  { kind: "say", id: "s", step: 0, text: "Reading the code" },
  {
    kind: "start",
    id: "a",
    step: 0,
    name: "run",
    title: "Read files",
    input: { command: long },
  },
  { kind: "end", id: "a", output: long, failed: false, durationMs: 5 },
  {
    kind: "start",
    id: "b",
    step: 1,
    name: "ask_decision",
    title: "Ask",
    input: { title: "T" },
  },
  { kind: "end", id: "b", output: 'Asked "T" (d-1).', failed: false },
];

test("a running turn is sent as short rows, without any tool inputs and outputs", () => {
  const sent = chatEvents(events, true);
  expect(sent.map((e) => e.kind + ":" + e.id)).toEqual([
    "say:s",
    "start:a",
    "end:a",
    "start:b",
    "end:b",
  ]);
  expect(sent[0]).toEqual(events[0]!);
  expect(sent[1]).toMatchObject({ name: "run", title: "Read files", step: 0 });
  expect(sent[2]).toMatchObject({ failed: false, durationMs: 5 });
  expect(sent.some((e) => "input" in e || "output" in e)).toBe(false);
  expect(JSON.stringify(sent).length).toBeLessThan(2000);
});

test("a finished turn is sent with only the steps its reply links to", () => {
  const sent = chatEvents(events, false);
  expect(sent.map((e) => e.kind + ":" + e.id)).toEqual(["start:b", "end:b"]);
  expect(sent.some((e) => "input" in e || "output" in e)).toBe(false);
  const noLinks = chatEvents(events.slice(0, 3), false);
  expect(noLinks.map((e) => e.kind + ":" + e.id)).toEqual(["start:a", "end:a"]);
});

test("interactive rows reveal only which control to mount, not its command or prompts", () => {
  const sent = chatEvents(
    [
      {
        kind: "start",
        id: "s",
        name: "interactive",
        input: { action: "start", command: "not sent" },
      },
      {
        kind: "start",
        id: "r",
        name: "interactive",
        input: { action: "read", session: "not sent" },
      },
      {
        kind: "start",
        id: "x",
        name: "interactive",
        input: { action: "send", input: "not sent" },
      },
      { kind: "end", id: "s", output: "not sent", failed: false },
    ],
    true,
  );
  expect(sent[0]).toMatchObject({ terminalAction: "start" });
  expect(sent[1]).toMatchObject({ terminalAction: "read" });
  expect(sent[2]).not.toHaveProperty("terminalAction");
  expect(JSON.stringify(sent)).not.toContain("not sent");
});

test("the commit link is derived from the last successful merge, not a command's output", () => {
  const mergeEvents: ChatEvent[] = [
    { kind: "start", id: "m", name: "merge", input: { project: "example" } },
    {
      kind: "end",
      id: "m",
      output: "Merged example (abc1234..def5678)",
      failed: false,
    },
    { kind: "start", id: "f", name: "merge", input: {} },
    {
      kind: "end",
      id: "f",
      output: "Merged example (abc1234..abc5678)",
      failed: true,
    },
    { kind: "start", id: "x", name: "run", input: {} },
    {
      kind: "end",
      id: "x",
      output: "Merged example (abc1234..f1f5678)",
      failed: false,
    },
  ];
  expect(turnMergeCommit(mergeEvents)).toBe("def5678");
  expect(JSON.stringify(chatEvents(mergeEvents, false))).not.toContain(
    "def5678",
  );
});
