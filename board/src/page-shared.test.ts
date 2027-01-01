import { expect, test } from "bun:test";
import { ago } from "./client/page-shared.js";

const now = Date.UTC(2027, 0, 1, 12);
const age = (elapsedMs: number) => ago(now - elapsedMs, now);

test("Home counts 60 seconds per minute and rounds to the nearest minute", () => {
  expect(
    [60_000, 89_999, 90_000, 240_000, 2_820_000, 3_599_999].map(age),
  ).toEqual(["1m", "1m", "2m", "4m", "47m", "60m"]);
});

test("Home keeps unknown, future, recent, hour and day labels", () => {
  expect(ago(0, now)).toBe("");
  expect([-1, 0, 59_999, 3_600_000, 5_400_000, 86_400_000].map(age)).toEqual([
    "now",
    "now",
    "now",
    "1h",
    "2h",
    "1d",
  ]);
});
