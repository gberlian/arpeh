import { test, expect } from "bun:test";
import { followThrough } from "./follow-through.ts";
const draft = {
  text: "I need to fix the automation to handle the actual interface.",
};
const accepted = {
  text: "ok",
  answer:
    "The automation could not find the button and stopped without making changes.",
  ownerAccess: true,
};
const current = { text: "what", ownerAccess: true };
const review = (text: string, answer = accepted.answer) =>
  followThrough({ ...current, text }, [{ ...accepted, answer }], 10);
test("a draft deferring an unfinished job gets one review, not another permission or action", () => {
  const once = review("what");
  expect(once?.(draft, { step: 0 })).toContain("read-only");
  expect(once?.(draft, { step: 1 })).toBeUndefined();
  const next = followThrough(
    { ...current, text: "so" },
    [accepted, { ...current, answer: draft.text }],
    10,
  );
  expect(
    next?.(
      {
        text: "I recommend switching back to the command-line approach and diagnosing the error.",
      },
      { step: 1 },
    ),
  ).toContain("not a user instruction");
});
test("no nudge across boundaries or after a real answer", () => {
  for (const s of [
    "just explain",
    "what time is it?",
    "do not change anything",
    "so, why are lemons yellow?",
  ])
    expect(review(s)).toBeUndefined();
  for (const s of [
    "I need to check but you must sign in",
    "The automation failed. 2FA required",
    "Failed. Waiting for approval.",
    "Check failed. The owner must sign in privately first.",
    "Done.",
  ])
    expect(review("so", s)).toBeUndefined();
  for (const prev of [
    { by: "Ann" },
    { source: "event" },
    { ownerAccess: false },
    { text: "Only explain the failure" },
    { text: "Stop" },
  ])
    expect(
      followThrough(current, [{ ...accepted, ...prev }], 10),
    ).toBeUndefined();
  expect(
    review("what")?.(
      { text: "I checked. The owner must approve 2FA." },
      { step: 0 },
    ),
  ).toBeUndefined();
  expect(review("why")?.(draft, { step: 8 })).toBeUndefined();
  expect(
    review("so")?.(
      { text: "I inspected the failure and corrected the command." },
      { step: 0 },
    ),
  ).toBeUndefined();
});
