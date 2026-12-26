import { expect, test } from "bun:test";
import { depthKind, depthReview } from "./depth-review.ts";

test("presentations and research are reviewed once before the reply", () => {
  expect(depthKind("lets make this presentation")).toBe("presentation");
  expect(depthKind("i need deep research")).toBe("research");
  expect(depthKind("Подготовь презентацию для инвестора")).toBe("presentation");
  const review = depthReview("i need deep research", 100)!;
  expect(review({ text: "Done" }, { step: 4 })).toContain("weakest source");
  expect(review({ text: "Done" }, { step: 5 })).toBeUndefined();
});
test("a small request and a turn at its limit are left alone", () => {
  expect(depthReview("fix the typo in the README", 100)).toBeUndefined();
  expect(
    depthReview("the main pane slides 48px sideways", 100),
  ).toBeUndefined();
  expect(
    depthReview("i need deep research", 10)!({ text: "Done" }, { step: 8 }),
  ).toBeUndefined();
});

test("checking slides that exist is not making them", () => {
  expect(depthKind("[Workspace agent] Check the slides")).toBeUndefined();
  expect(depthKind("Review the presentation")).toBeUndefined();
  expect(depthKind("Make slides for the investors")).toBe("presentation");
  expect(depthKind("Check competitors and their prices")).toBe("research");
});
