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

import { outsideReview } from "./depth-review.ts";

const call = (name: string, input: unknown = {}) => ({
  kind: "start",
  name,
  input,
});
const asked = (text: string, ...ran: ReturnType<typeof call>[]) =>
  !!outsideReview(text, 100, () => ran)?.({ text: "A draft" }, { step: 1 });

test("an outside question answered without an outside source goes back once", () => {
  const nails = "is it good idea to use flexible nails over my body entire day";
  expect(asked(nails, call("message_search"))).toBe(true);
  expect(asked("[Igor] Стоит ли пить магний перед сном каждый день?")).toBe(
    true,
  );
  expect(
    asked(nails, call("run", { command: "bun /x/research/search.ts nails" })),
  ).toBe(false);
  expect(
    asked(nails, call("run", { command: "curl -s https://example.org/a" })),
  ).toBe(false);
  const review = outsideReview(nails, 100, () => [])!;
  expect(review({ text: "" }, { step: 1 })).toContain("research skill");
  expect(review({ text: "" }, { step: 2 })).toBeUndefined();
});

test("questions and requests about our own work are left alone", () => {
  expect(asked("why does our board restart after each release?")).toBe(false);
  expect(asked("where?")).toBe(false);
  expect(asked("Fix the login button and publish it")).toBe(false);
  expect(
    asked(
      "what does the retry function return on a timeout?",
      call("run", { command: "cat src/retry.ts" }),
    ),
  ).toBe(false);
});

test("a request that starts with Do is no question", () => {
  const asks = (text: string) => !!outsideReview(text, 100, () => []);
  expect(
    asks("Do each one, commit it as soon as it works and send the result"),
  ).toBe(false);
  expect(asks("Do the next part first and tell me when it is live")).toBe(
    false,
  );
  expect(asks("do i need a visa for a week in Georgia")).toBe(true);
});
