import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseChatGPTUsage, usageOfHome } from "./chatgpt-usage.ts";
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

test("an expired Codex sign-in still gives the quota: Codex is asked, and an answer keeps it from being asked", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "codex-home-"));
  try {
    writeFileSync(path.join(home, "auth.json"), JSON.stringify({ tokens: { access_token: "expired" } }));
    let asked = 0;
    const answer = (status: number, body: object) => (async () => Response.json(body, { status })) as unknown as typeof fetch;
    const limits = async () => { asked++; return { rateLimits: { primary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: 1798323044 }, secondary: null, credits: { hasCredits: false }, planType: "prolite", rateLimitReachedType: "rate_limit_reached" } }; };
    expect(await usageOfHome(home, 7, answer(401, {}), undefined, limits)).toMatchObject({ at: 7, plan: "prolite", status: "limit_reached", weekly: { percent: 100, resetsAt: 1798323044000 } });
    expect(asked).toBe(1);
    expect(await usageOfHome(home, 8, answer(200, { rate_limit: { limit_reached: false, primary_window: { used_percent: 3, limit_window_seconds: 604800 } } }), undefined, limits)).toMatchObject({ weekly: { percent: 3 } });
    expect(asked).toBe(1);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
