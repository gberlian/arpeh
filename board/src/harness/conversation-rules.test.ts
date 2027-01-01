import { expect, test } from "bun:test";
import { missedRequestReview } from "./conversation-rules.ts";

const mixed =
  "I think notes should stay, maybe in a drawer, so we need a way to save drafts";
const status = "So did you implement saving drafts?";
const review = (text: string, ...tools: string[]) =>
  missedRequestReview(text, 10, () =>
    tools.map((name) => ({ kind: "start", name })),
  );
const draft = { text: "That would keep the note around." };

test("looking up a branch is not sending it the work", () => {
  const check = review(mixed, "cards_find");
  expect(check?.(draft, { step: 1 })).toContain("not a user instruction");
  expect(check?.(draft, { step: 2 })).toBeUndefined();
  expect(review(mixed)?.(draft, { step: 8 })).toBeUndefined();
  expect(review(status)?.(draft, { step: 0 })).toContain("permission");
  expect(review(status, "orders_list")?.(draft, { step: 1 })).toBeUndefined();
});

test("no review after an attempted action or a request to wait", () => {
  for (const tool of [
    "workspace_message",
    "order_edit",
    "order_take_back",
    "letter_send",
  ])
    expect(
      review(mixed, "cards_find", tool)?.(draft, { step: 2 }),
    ).toBeUndefined();
  for (const text of [
    "I keep thinking about the lost drafts.",
    "I need to think",
    mixed + ", hold off",
    status + " Only explain.",
  ])
    expect(review(text)).toBeUndefined();
});
