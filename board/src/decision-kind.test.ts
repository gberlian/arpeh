import { expect, test } from "bun:test";
import { choiceTaken, takenLabels } from "./decision-kind.ts";

test("a choice the agent already took is told from a question that needs an answer", () => {
  const colour = (...options: { label: string; detail?: string }[]) => ({
    title: "Colour",
    options,
  });
  for (const taken of [
    colour({ label: "Red (taken)" }, { label: "Blue" }),
    colour({ label: "Red (recommended, the one I took)" }, { label: "Blue" }),
    colour({ label: "Taken: Red" }, { label: "Blue" }),
    colour(
      { label: "Red", detail: "Taken for now: it is easy to read." },
      { label: "Blue" },
    ),
    colour(
      { label: "Red", detail: "Easy to read. I took this for now." },
      { label: "Blue" },
    ),
  ]) {
    expect(choiceTaken(taken)).toBe(true);
    expect(takenLabels(taken)).toEqual(["Red"]);
  }
  expect(
    choiceTaken({
      title: "Colours: choices I took",
      options: [{ label: "Red" }],
    }),
  ).toBe(true);
  for (const open of [
    colour({ label: "Red (recommended)" }, { label: "Blue (in place now)" }),
    colour(
      { label: "Send it", detail: "A message cannot be taken back." },
      { label: "Wait" },
    ),
    {
      title: "Two",
      questions: [
        { options: [{ label: "Red (taken)" }] },
        { options: [{ label: "Large" }] },
      ],
    },
    {
      title: "In words",
      questions: [{ options: [{ label: "Red (taken)" }] }, {}],
    },
    { title: "Empty" },
    null,
  ])
    expect(choiceTaken(open)).toBe(false);
});
