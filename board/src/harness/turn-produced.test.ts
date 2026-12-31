import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { turnProduced } from "./turn-produced.ts";
import { keepToolImages, serveChatImage } from "./chat-images.ts";
import type { ChatEvent } from "./project-chats.ts";

test("a turn's decisions, changed documents, Result files and project messages become links", () => {
  const turn = "11111111-2222-4333-8444-555555555555";
  const events: ChatEvent[] = [
    {
      kind: "start",
      id: "a",
      name: "ask_decision",
      input: { title: "Wording" },
    },
    {
      kind: "end",
      id: "a",
      output:
        'Asked "Wording" (d-20261220T100000-abcdef0123). The owner can answer in the project.',
      failed: false,
    },
    {
      kind: "start",
      id: "r",
      name: "decision_answer_read",
      input: { id: "d-20261219T100000-0123456789" },
    },
    {
      kind: "end",
      id: "r",
      output:
        'd-20261219T100000-0123456789 "Layout" answered 2026-12-19T10:00:00Z: a (A)',
      failed: false,
    },
    {
      kind: "start",
      id: "m",
      name: "project_message",
      input: { project: "Landing", text: "Fix the hero" },
    },
    {
      kind: "end",
      id: "m",
      output: "Sent to Landing (turn " + turn + "); its agent started a turn.",
      failed: false,
    },
    {
      kind: "start",
      id: "x",
      name: "project_message",
      input: { project: "Nowhere", text: "x" },
    },
    { kind: "end", id: "x", output: "No project", failed: true },
  ];
  const produced = turnProduced(
    events,
    [
      { project: "p1", files: ["docs/how-it-works.md", "src/app.ts"] },
      { result: ["index.tsx"] },
    ],
    "ws",
    "p1",
    () => [{ id: "l1", title: "Landing" }],
  );
  expect(produced).toEqual([
    { kind: "decision", id: "d-20261220T100000-abcdef0123", title: "Wording" },
    {
      kind: "decision",
      id: "d-20261219T100000-0123456789",
      title: "Layout",
      answered: true,
    },
    {
      kind: "message",
      project: "Landing",
      projectId: "l1",
      turn,
      text: "Fix the hero",
    },
    {
      kind: "document",
      ref: "repo:p1/docs/how-it-works.md",
      name: "docs/how-it-works.md",
    },
    {
      kind: "document",
      ref: "rays:ws/.apetown/results/p1/index.tsx",
      name: "index.tsx",
      result: true,
    },
  ]);
  expect(turnProduced([], [], "ws", "p1", () => [])).toEqual([]);
  const older: ChatEvent[] = [
    {
      kind: "start",
      id: "o",
      name: "project_message",
      input: { project: "l1", text: "Fix the hero " },
    },
    {
      kind: "end",
      id: "o",
      output: "Sent to Landing; its agent started a turn.",
      failed: false,
    },
  ];
  expect(
    turnProduced(
      older,
      [],
      "ws",
      undefined,
      () => [{ id: "l1", title: "Landing" }],
      (p, text) =>
        p === "l1" && text === "[Workspace agent] Fix the hero"
          ? turn
          : undefined,
    ),
  ).toEqual([
    {
      kind: "message",
      project: "Landing",
      projectId: "l1",
      turn,
      text: "Fix the hero",
    },
  ]);
});

test("a picture a tool returned is kept and served for turn details", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "apetown-tool-image-"));
  try {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    const file = path.join(root, "shot.png");
    writeFileSync(file, png);
    const kept = keepToolImages(root, "ws", [
      { type: "image", path: file, mimeType: "image/png" } as any,
    ]);
    expect(kept.map((k) => k.name)).toEqual(["shot.png"]);
    const served = serveChatImage(root, "ws", kept[0]!.file);
    expect(Buffer.from(await served.arrayBuffer()).equals(png)).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a turn whose changes include node_modules never links into them", () => {
  const files = [
    "node_modules/react/README.md",
    "node_modules/a/node_modules/b/LICENSE.txt",
    "web/node_modules/x/CHANGELOG.md",
    ".github/ISSUE.md",
    "dist/notes.md",
    "android/app/build/out.txt",
    "README.md",
    "docs/a.md",
    "docs/b.md",
    "docs/c.md",
    "docs/d.md",
    "docs/e.md",
    "docs/f.md",
    "src/app.ts",
  ];
  const produced = turnProduced(
    [],
    [{ project: "p1", files }],
    "ws",
    "p1",
    () => [],
  );
  expect(produced.map((p) => (p.kind === "document" ? p.name : p))).toEqual([
    "README.md",
    "docs/a.md",
    "docs/b.md",
    "docs/c.md",
    "docs/d.md",
    { kind: "more", count: 2 },
  ]);
  expect(
    JSON.stringify(
      turnProduced(
        [],
        [{ project: "p1", files: files.slice(0, 6) }],
        "ws",
        "p1",
        () => [],
      ),
    ),
  ).toBe("[]");
});

test("a document the workspace agent wrote is linked as a document of the workspace", () => {
  const file = "docs/reports/2026-12-29-overview.md";
  expect(
    turnProduced(
      [],
      [{ workspace: true, files: [file], added: [file], deleted: [] }],
      "ws",
      undefined,
      () => [],
    ),
  ).toEqual([
    { kind: "document", ref: "rays:ws/" + file, name: file, change: "added" },
  ]);
});

test("a reply lists only the branch pages its own steps named", () => {
  const own = "7f50e033-1aaf-4b6d-a898-e8aed8728113",
    short = "9892bada-8fc1-48a2-bec8-13ebaa17cca0",
    other = "7837557d-b9ba-4fcc-a5c2-cfa4bee544c0",
    page = (id: string) => "branches/" + id + "/index.tsx";
  const events: ChatEvent[] = [
    {
      kind: "start",
      id: "w",
      name: "run",
      input: { command: "cp page.tsx " + page(own) },
    },
    {
      kind: "start",
      id: "s",
      name: "run",
      input: { command: "cp page.tsx branches/9892bada-*/index.tsx" },
    },
    // Seeing another branch's page in an output is not writing it.
    { kind: "end", id: "s", output: page(other), failed: false },
  ];
  expect(
    turnProduced(
      events,
      [{ result: ["index.tsx", page(own), page(short), page(other)] }],
      "ws",
      "p1",
      () => [],
    ).map((item) => item.kind === "document" && item.name),
  ).toEqual(["index.tsx", page(own), page(short)]);
});
