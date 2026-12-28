import { expect, test } from "bun:test";
import { ago, cardFacts } from "./client/workspace-view.tsx";

test("a project card counts its requirements, documents and last activity", () => {
  const facts = cardFacts({
    id: "p",
    title: "infra",
    previews: [
      { name: ".apetown/index.html" },
      { name: "docs/how-it-works.md" },
    ],
    agent: {
      updatedAt: "2026-12-19T08:00:00.000Z",
      ended: { at: "2026-12-19T08:05:00.000Z", line: "Done." },
    },
    tasks: [
      { text: "a", script: "x", verdict: { exit: 0 } },
      { text: "b", script: "x", verdict: { exit: 1 } },
      { text: "c", plan: "Open it and see the price." },
      {
        text: "stopped",
        script: "x",
        verdict: { exit: 0 },
        error: "The check was stopped.",
      },
    ],
  });
  expect([
    facts.total,
    facts.passing,
    facts.failing.map((t) => t.text),
    facts.unbuilt,
    facts.unknown,
    facts.documents,
    facts.at,
    facts.line,
  ]).toEqual([4, 1, ["b"], 1, 1, 1, "2026-12-19T08:05:00.000Z", "Done."]);
  const now = Date.parse("2026-12-19T10:05:00.000Z");
  expect([
    ago(facts.at, now),
    ago(undefined, now),
    ago("2026-12-17T10:05:00.000Z", now),
  ]).toEqual(["2 h ago", "", "2 d ago"]);
});

import { byActivity } from "./client/workspace-view.tsx";
test("project cards are ordered with a working agent first, then newest activity", () => {
  const order = byActivity([
    {
      id: "old",
      title: "old",
      agent: { updatedAt: "2026-12-01T00:00:00.000Z" },
    },
    { id: "none", title: "none" },
    {
      id: "new",
      title: "new",
      agent: { ended: { at: "2026-12-19T00:00:00.000Z" } },
    },
    {
      id: "busy",
      title: "busy",
      agentWorking: true,
      agent: { updatedAt: "2026-11-01T00:00:00.000Z" },
    },
  ] as any).map((p) => p.id);
  expect(order).toEqual(["busy", "new", "old", "none"]);
});
