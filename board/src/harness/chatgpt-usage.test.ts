import { expect, test } from "bun:test";
import { parseChatGPTUsage } from "./chatgpt-usage.ts";
import { turnUsd } from "./prices.ts";

test("reads the weekly quota from ChatGPT's usage answer", () => {
  const q = parseChatGPTUsage({ plan_type: "prolite", rate_limit: { allowed: true, limit_reached: false, primary_window: { used_percent: 40, limit_window_seconds: 604800, reset_at: 1796986014 }, secondary_window: null }, credits: { has_credits: false } }, 7)!;
  expect(q.provider).toBe("codex");
  expect(q.plan).toBe("prolite");
  expect(q.fiveHour).toBeNull();
  expect(q.weekly).toEqual({ key: "seven_day", label: "Weekly", percent: 40, resetsAt: 1796986014000, status: "allowed" });
  expect(parseChatGPTUsage({ error: "Unauthorized" })).toBeNull();
});

test("a ChatGPT turn has a price at API rates", () => {
  const usd = turnUsd({ model: "gpt-6.2-sol", provider: "codex", usage: { inputTokens: 1_000_000, cacheReadTokens: 500_000, outputTokens: 100_000 } });
  expect(usd).toBeCloseTo(2.05, 5);
});
