import { expect, test } from "bun:test";
import { chatEvents, type ChatEvent } from "./project-chats.ts";

const long = "x".repeat(50_000);
const events: ChatEvent[] = [
  { kind: "say", id: "s", step: 0, text: "Reading the code" },
  { kind: "start", id: "a", step: 0, name: "run", title: "Read files", input: { command: long } },
  { kind: "end", id: "a", output: long, failed: false, durationMs: 5 },
  { kind: "start", id: "b", step: 1, name: "ask_decision", title: "Ask", input: { title: "T" } },
  { kind: "end", id: "b", output: 'Asked "T" (d-1).', failed: false },
];

test("a running turn is sent as short rows, without its full inputs and outputs", () => {
  const sent = chatEvents(events, true);
  expect(sent.map(e => e.kind + ":" + e.id)).toEqual(["say:s", "start:a", "end:a", "start:b", "end:b"]);
  expect(JSON.stringify(sent).length).toBeLessThan(2000);
});

test("a finished turn is sent with only the steps its reply links to", () => {
  const sent = chatEvents(events, false);
  expect(sent.map(e => e.kind + ":" + e.id)).toEqual(["start:b", "end:b"]);
  expect(sent[1]).toMatchObject({ output: 'Asked "T" (d-1).' });
});
