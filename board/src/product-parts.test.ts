import { expect, test } from "bun:test";
import type { TreeCard } from "./board-tree-types.ts";
import { treeRows } from "./client/board-tree.tsx";
import { productParts, UNSORTED } from "./product-parts.ts";

const cards = (count: number, area: (i: number) => string | undefined) =>
  Array.from({ length: count }, (_, i): TreeCard => ({
    id: "c" + i,
    text: "Requirement " + i,
    area: area(i),
    lane: i % 2 ? "passing" : "failing",
  }));

test("only a longer list about several parts is grouped, by name, with the unsorted last", () => {
  const two = (i: number) => (i % 2 ? "Chat" : "Billing");
  expect(productParts(cards(12, two))).toEqual([]);
  expect(productParts(cards(20, () => "Chat"))).toEqual([]);
  expect(
    productParts(cards(14, (i) => (i ? two(i) : undefined))).map((part) => [
      part.name,
      part.cards.length,
    ]),
  ).toEqual([
    ["Billing", 6],
    ["Chat", 7],
    [UNSORTED, 1],
  ]);
});

test("the tree shows a large project by part with how many work, and a search shows the requirements themselves", () => {
  const list = [
    {
      ray: "team",
      name: "Team",
      projects: [
        {
          id: "p",
          title: "Shop",
          cards: cards(14, (i) => (i < 4 ? "Card payments" : "Chat")),
        },
      ],
    },
  ];
  const inside = (open: string[], find = "") =>
    treeRows(list, new Set(["team", "team/p", ...open]), find)
      .filter((row) => row.level > 2)
      .map((row) => [row.level, row.label, row.count ?? row.lane]);
  expect(inside([])).toEqual([
    [3, "Card payments", "2 of 4"],
    [3, "Chat", "5 of 10"],
  ]);
  expect(inside(["team/p/part:Card%20payments"]).slice(0, 5)).toEqual([
    [3, "Card payments", "2 of 4"],
    [4, "Requirement 0", "failing"],
    [4, "Requirement 2", "failing"],
    [4, "Requirement 1", "passing"],
    [4, "Requirement 3", "passing"],
  ]);
  expect(inside([], "Requirement 13")).toEqual([
    [3, "Requirement 13", "passing"],
  ]);
});
