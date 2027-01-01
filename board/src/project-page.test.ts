import { expect, test } from "bun:test";
import { groupRequirements, resultType } from "./project-page";
import { treeRows } from "./client/board-tree";

test("200 branches have one home, four independent totals, and no lost unread badges", () => {
  const cards = Array.from({ length: 200 }, (_, i) => ({
    id: String(i),
    text: `Branch #${i}`,
    part: "Part " + (i % 4),
    lane:
      Math.floor(i / 4) < 10 * ((i % 4) + 1)
        ? ("passing" as const)
        : ("failing" as const),
    unread: 1,
  }));
  const groups = groupRequirements(cards);
  expect(groups.map((g) => [g.part, g.passing, g.failing])).toEqual([
    ["Part 0", 10, 40],
    ["Part 1", 20, 30],
    ["Part 2", 30, 20],
    ["Part 3", 40, 10],
  ]);
  expect(groups.flatMap((g) => g.cards).length).toBe(200);
  const list = [
    { ray: "w", name: "W", projects: [{ id: "p", title: "P", cards }] },
  ];
  const rows = treeRows(list, new Set());
  const headings = rows.filter((r) => r.counts);
  expect(headings.map((h) => h.counts)).toEqual([
    "10 work · 40 fail",
    "20 work · 30 fail",
    "30 work · 20 fail",
    "40 work · 10 fail",
  ]);
  const folded = new Set([headings[0]!.key]);
  for (const closed of [folded, new Set(["w/p"]), new Set(["w"])])
    expect(treeRows(list, closed).reduce((n, r) => n + r.unread, 0)).toBe(200);
  expect(treeRows(list, folded, "Part 0").filter((r) => r.lane)).toHaveLength(
    50,
  );
  expect(treeRows(list, folded, "Branch #196").at(-1)?.key).toBe("w/p/196");
});
test("new and unknown branches are not failures or passes, and archived cards stay out", () => {
  expect(
    groupRequirements([
      { lane: "unknown" },
      { lane: "unbuilt" },
      { lane: "passing", archived: true },
    ]),
  ).toMatchObject([
    { part: "Other branches", passing: 0, failing: 0, unknown: 1, unbuilt: 1 },
  ]);
  expect(
    [
      undefined,
      "artifact",
      "document:README.md",
      "note:n",
      "workspace:guide.md",
      "remote:x",
      "service:app",
    ].map(resultType),
  ).toEqual([
    "Artifact",
    "Artifact",
    "Document",
    "Document",
    "Document",
    "Service",
    "Service",
  ]);
});
