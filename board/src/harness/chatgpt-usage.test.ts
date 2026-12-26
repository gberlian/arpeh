import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseChatGPTUsage, usageOfHome } from "./chatgpt-usage.ts";
import { turnUsd } from "./prices.ts";

test("reads the weekly quota from ChatGPT's usage answer", () => {
  const q = parseChatGPTUsage(
    {
      plan_type: "prolite",
      rate_limit: {
        allowed: true,
        limit_reached: false,
        primary_window: {
          used_percent: 40,
          limit_window_seconds: 604800,
          reset_at: 1796986014,
        },
        secondary_window: null,
      },
      credits: { has_credits: false },
    },
    7,
  )!;
  expect(q.provider).toBe("codex");
  expect(q.plan).toBe("prolite");
  expect(q.fiveHour).toBeNull();
  expect(q.weekly).toEqual({
    key: "seven_day",
    label: "Weekly",
    percent: 40,
    resetsAt: 1796986014000,
    status: "allowed",
  });
  expect(parseChatGPTUsage({ error: "Unauthorized" })).toBeNull();
});

test("a ChatGPT turn has a price at API rates", () => {
  const usd = turnUsd({
    model: "gpt-6.2-sol",
    provider: "codex",
    usage: {
      inputTokens: 1_000_000,
      cacheReadTokens: 500_000,
      outputTokens: 100_000,
    },
  });
  expect(usd).toBeCloseTo(2.05, 5);
});

test("concurrent expired device logins renew once and read their own quota without a CLI", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "chatgpt-home-"));
  const jwt = (o: object) =>
    "x." + Buffer.from(JSON.stringify(o)).toString("base64url") + ".x";
  try {
    writeFileSync(
      path.join(home, "auth.json"),
      JSON.stringify({
        tokens: {
          access_token: jwt({ client_id: "fixture" }),
          id_token: jwt({ email: "a@test" }),
          refresh_token: "old",
          account_id: "test-account",
        },
      }),
    );
    let asked = 0,
      reads = 0;
    const fetcher = (async (url: string, init: RequestInit) => {
      expect(init.redirect).toBe("error");
      if (url === "https://auth.openai.com/oauth/token") {
        asked++;
        expect(JSON.parse(String(init.body))).toEqual({
          client_id: "fixture",
          grant_type: "refresh_token",
          refresh_token: "old",
        });
        return Response.json({ access_token: "fresh", refresh_token: "new" });
      }
      expect(url).toBe("https://chatgpt.com/backend-api/wham/usage");
      const h = new Headers(init.headers);
      expect(h.get("ChatGPT-Account-Id")).toBe("test-account");
      reads++;
      if (h.get("authorization") !== "Bearer fresh")
        return new Response("", { status: 401 });
      return Response.json({
        plan_type: "prolite",
        rate_limit: {
          limit_reached: true,
          primary_window: {
            used_percent: 100,
            limit_window_seconds: 604800,
            reset_at: 1798323044,
          },
        },
      });
    }) as unknown as typeof fetch;
    expect(await usageOfHome(home, 7, fetcher, "b@test")).toBeNull();
    expect(reads).toBe(0);
    for (const q of await Promise.all([
      usageOfHome(home, 7, fetcher),
      usageOfHome(home, 7, fetcher),
    ]))
      expect(q).toMatchObject({
        at: 7,
        plan: "prolite",
        status: "limit_reached",
        weekly: { percent: 100, resetsAt: 1798323044000 },
      });
    expect(asked).toBe(1);
    expect((await usageOfHome(home, 8, fetcher))?.at).toBe(8);
    expect(asked).toBe(1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
